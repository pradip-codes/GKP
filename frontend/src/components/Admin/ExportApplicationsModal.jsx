import React, { useState } from 'react';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuthStore } from '../../app/store/authStore';
import { Download, Calendar, Filter, X, Check, FileText, Clock, History, CalendarDays, BarChart2, Edit3, Globe } from 'lucide-react';
import api from '../../services/api';
import { HDFC_DUMP_FIELDS, resolveDumpValues, formatDateTime as formatDumpDateTime } from './HdfcBankDumpDetails';
import { SBI_DUMP_FIELDS, formatSbiDumpValue } from './SbiBankDumpDetails';
import { AXIS_DUMP_FIELDS, formatAxisDumpValue } from './AxisBankDumpDetails';
import { HDFC_DECLINE_CODES, CURING_DESIGNATIONS } from '../../constants/hdfcDeclineCodes';

// ── Curable Operator export (Physical / Digital; Email Curable codes are Digital) ──
// Code key: upper case, leading zeros removed, so Excel-trimmed "6A" / "08" match "06A" / "8".
const curableCodeKey = (code) => String(code ?? '').trim().toUpperCase().replace(/^0+/, '');
const codeKeysFor = (designation) => new Set(HDFC_DECLINE_CODES.filter(c => c.designation === designation).map(c => curableCodeKey(c.code)));
const PHYSICAL_CODES = codeKeysFor(CURING_DESIGNATIONS.PHYSICAL_CURABLE); // 27 system codes
const DIGITAL_CODES = codeKeysFor(CURING_DESIGNATIONS.DIGITAL_CURABLE);   // 25 system codes (incl. former Email Curable)
const CURABLE_EXPORT_APPROVED_STATES = ['approve', 'approved', 'super_admin_approved', 'sanctioned', 'disbursed', 'commission_released', 'commission_received'];
const EMPTY_CODE_VALUES = ['', 'NA', 'N/A', 'NONE', 'NULL'];
// DECLINE_CODE: HDFC dump value, then the application, then the Final form (never primary_decline_code).
const curableExportDeclineCode = (app) => [
  app?.hdfc_dump?.decline_code,
  app?.decline_code,
  app?.physical_details?.decline_code
].map(v => String(v ?? '').trim().toUpperCase()).find(v => !EMPTY_CODE_VALUES.includes(v)) || '';
const isCurableExportApproved = (app) => [
  app?.status,
  app?.final_status,
  app?.final_card_approve_status,
  app?.hdfc_dump?.final_decision,
  app?.physical_details?.final_status
].some(v => CURABLE_EXPORT_APPROVED_STATES.includes(String(v ?? '').trim().toLowerCase().replace(/\s+/g, '_')));
const isCurableExportRow = (app, teamCodes) => {
  if (isCurableExportApproved(app)) return false;
  const code = curableExportDeclineCode(app);
  return code !== '' && teamCodes.has(curableCodeKey(code));
};

// KYC Operator exports only these CURRENT STAGE values (letters/digits only, lower case):
// "Pending for Bio KYC" / "Pending for Biokyc", "Pending for VKYC/SVKYC" / "Pending for VKYC / SVKYC", "EMAIL_VAL".
const KYC_EXPORT_STAGE_KEYS = ['pendingforbiokyc', 'pendingforvkycsvkyc', 'emailval'];
const stageKey = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
// CURRENT STAGE: HDFC dump value first, then the Final form's in_process_stage.
const isKycExportStageApp = (app) => {
  const value = [
    app?.hdfc_dump?.CURRENT_STAGE,
    app?.hdfc_dump?.current_stage,
    app?.current_stage,
    app?.in_process_stage,
    app?.physical_details?.in_process_stage
  ].find((v) => stageKey(v) !== '');
  return KYC_EXPORT_STAGE_KEYS.includes(stageKey(value));
};

export default function ExportApplicationsModal({ isOpen, onClose, defaultApplications = [], initialBank = 'all', banksList = [], selectedIds = null }) {
  // "Export Selected": when the parent passes the ids ticked in the table, the
  // file contains exactly those applications (period / status filters skipped).
  const selectionIdSet = React.useMemo(
    () => (Array.isArray(selectedIds) && selectedIds.length ? new Set(selectedIds.map(String)) : null),
    [selectedIds]
  );
  const isSelectionMode = Boolean(selectionIdSet);
  const selectionBasis = React.useMemo(
    () => (isSelectionMode
      ? (Array.isArray(defaultApplications) ? defaultApplications : []).filter(a => selectionIdSet.has(String(a.id)))
      : defaultApplications),
    [isSelectionMode, selectionIdSet, defaultApplications]
  );
  const { C, isDark } = useTheme();
  const user = useAuthStore((state) => state.user);
  const userRole = (user?.role || user?.user_role || '').toUpperCase();
  const userDesignation = (user?.designation || '').toUpperCase();
  // Same KYC Operator check as ManageApplications.jsx
  const isKycOperatorUser = ['KYC OPERATOR', 'KYC_OPERATOR'].includes(userDesignation) || ['KYC OPERATOR', 'KYC_OPERATOR'].includes(userRole);
  // Privacy: exports mask mobile & PAN to last 4 digits for all roles EXCEPT SUPER_ADMIN panel
  const isSuperAdminExport = ['SUPER_ADMIN', 'SUPERADMIN'].includes(userRole) ||
    (typeof window !== 'undefined' && window.location.pathname.startsWith('/super-admin'));

  const maskMobileLast4 = (mobile) => {
    if (isSuperAdminExport) return mobile ? String(mobile).trim() : 'N/A';
    if (!mobile) return 'N/A';
    const digits = String(mobile).replace(/\D/g, '');
    if (!digits) return 'N/A';
    return digits.length >= 4 ? `XXXXXX${digits.slice(-4)}` : `XXXXXX${digits}`;
  };

  const maskPanLast4 = (pan) => {
    if (!pan || String(pan).trim() === '' || String(pan).toUpperCase() === 'N/A' || String(pan).toUpperCase() === 'NA') return 'NA';
    const cleanPan = String(pan).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanPan) return 'NA';
    if (isSuperAdminExport) return cleanPan;
    return cleanPan.length >= 4 ? `XXXXXX${cleanPan.slice(-4)}` : `XXXX${cleanPan}`;
  };

  const getTodayStr = () => new Date().toISOString().split('T')[0];

  const [period, setPeriod] = useState('all'); // 'today', 'yesterday', '7days', '30days', 'this_month', 'custom', 'all'
  const [fromDate, setFromDate] = useState(getTodayStr());
  const [toDate, setToDate] = useState(getTodayStr());
  const [statusFilter, setStatusFilter] = useState('all');
  // HDFC dump export: append the HDFC bank dump fields (same values as "Form 2: Remark")
  const [includeBankDumpCols, setIncludeBankDumpCols] = useState(true);
  const KNOWN_HDFC_UUIDS = [
    'f0b5742d-f04d-4a91-b162-6009ddf6e345',
    '1eacfa67-1187-48c7-adde-8a6edcfe9969'
  ];

  const ALL_PLATFORM_BANKS = [
    { id: 'hdfc', code: 'HDFC', name: 'HDFC Bank', isHdfc: true },
    { id: 'sbi', code: 'SBI', name: 'State Bank of India (SBI)', matchKeys: ['sbi', 'state bank'] },
    { id: 'icici', code: 'ICICI', name: 'ICICI Bank', matchKeys: ['icici'] },
    { id: 'axis', code: 'AXIS', name: 'Axis Bank', matchKeys: ['axis'] },
    { id: 'kotak', code: 'KOTAK', name: 'Kotak Mahindra Bank', matchKeys: ['kotak'] },
    { id: 'idfc', code: 'IDFC', name: 'IDFC FIRST Bank', matchKeys: ['idfc'] },
    { id: 'indusind', code: 'INDUSIND', name: 'IndusInd Bank', matchKeys: ['indusind'] },
    { id: 'yes', code: 'YES', name: 'YES Bank', matchKeys: ['yes'] },
    { id: 'federal', code: 'FEDERAL', name: 'Federal Bank', matchKeys: ['federal'] },
    { id: 'bob', code: 'BOB', name: 'Bank of Baroda (BOB)', matchKeys: ['bob', 'baroda'] },
    { id: 'rbl', code: 'RBL', name: 'RBL Bank', matchKeys: ['rbl'] },
    { id: 'au', code: 'AU', name: 'AU Small Finance Bank', matchKeys: ['au small', 'au bank', 'au_bank'] },
    { id: 'equitas', code: 'EQUITAS', name: 'Equitas Small Finance Bank', matchKeys: ['equitas'] },
    { id: 'dcb', code: 'DCB', name: 'DCB Bank', matchKeys: ['dcb'] },
    { id: 'sbm', code: 'SBM', name: 'SBM Bank', matchKeys: ['sbm'] },
    { id: 'scb', code: 'SCB', name: 'Standard Chartered Bank', matchKeys: ['standard chartered', 'scb'] },
    { id: 'hsbc', code: 'HSBC', name: 'HSBC Bank', matchKeys: ['hsbc'] },
    { id: 'pnb', code: 'PNB', name: 'Punjab National Bank (PNB)', matchKeys: ['pnb', 'punjab'] },
    { id: 'canara', code: 'CANARA', name: 'Canara Bank', matchKeys: ['canara'] },
    { id: 'union', code: 'UNION', name: 'Union Bank of India', matchKeys: ['union'] },
    { id: 'boi', code: 'BOI', name: 'Bank of India (BOI)', matchKeys: ['bank of india', 'boi'] },
    { id: 'tata', code: 'TATA', name: 'Tata Capital / Tata Neu', matchKeys: ['tata'] },
    { id: 'bajaj', code: 'BAJAJ', name: 'Bajaj Finance', matchKeys: ['bajaj'] },
    { id: 'kreditbee', code: 'KREDITBEE', name: 'KreditBee', matchKeys: ['kreditbee', 'kredit bee'] },
    { id: 'moneyview', code: 'MONEYVIEW', name: 'MoneyView', matchKeys: ['moneyview', 'money view'] },
    { id: 'navi', code: 'NAVI', name: 'Navi', matchKeys: ['navi'] },
    { id: 'paysense', code: 'PAYSENSE', name: 'PaySense', matchKeys: ['paysense'] },
    { id: 'poonawalla', code: 'POONAWALLA', name: 'Poonawalla Fincorp', matchKeys: ['poonawalla', 'punawalla'] },
    { id: 'finable', code: 'FINABLE', name: 'Finable / Prefr', matchKeys: ['finable', 'prefr'] },
    { id: 'unity', code: 'UNITY', name: 'Unity Small Finance Bank', matchKeys: ['unity'] },
    { id: 'ramfincorp', code: 'RAMFINCORP', name: 'Ram Fincorp', matchKeys: ['ram fincorp', 'ram_fincorp', 'ramfin'] },
    { id: 'scapia', code: 'SCAPIA', name: 'Scapia', matchKeys: ['scapia'] },
    { id: 'starhealth', code: 'STARHEALTH', name: 'Star Health Insurance', matchKeys: ['star health', 'starhealth'] },
    { id: 'hdfcergo', code: 'HDFCERGO', name: 'HDFC ERGO', matchKeys: ['hdfcergo', 'hdfc ergo'] },
    { id: 'icicilombard', code: 'ICICILOMBARD', name: 'ICICI Lombard', matchKeys: ['icicilombard', 'icici lombard'] },
    { id: 'loc_eoc', code: 'LOC_EOC', name: 'LOC/EOC (Loan on Card & Smart EMI)', matchKeys: ['loc_eoc', 'loc', 'eoc', 'loan on card', 'smart emi', 'jumbo'] }
  ];

  const isHdfcApp = (app) => {
    if (!app) return false;
    const bId = String(app.bank_id || '').toLowerCase();
    if (KNOWN_HDFC_UUIDS.includes(bId)) return true;
    const bName = `${app.bank_name || ''} ${app.bank || ''} ${app.bank_code || ''} ${app.product_name || ''} ${app.product || ''}`.toLowerCase();
    return bName.includes('hdfc');
  };

  const checkIsAllHdfcApplications = (list) => {
    if (!Array.isArray(list) || list.length === 0) return false;
    return list.every(isHdfcApp);
  };

  const isHdfcCurableOperator = ['PHYSICAL CURABLE', 'PHYSICAL_CURABLE', 'DIGITAL CURABLE', 'DIGITAL_CURABLE', 'EMAIL CURABLE', 'EMAIL_CURABLE'].some(r =>
    userRole.includes(r) || userDesignation.includes(r)
  );
  // Team for the curable export filter: Physical, else Digital (Email Curable = Digital)
  const curableExportCodes = ['PHYSICAL CURABLE', 'PHYSICAL_CURABLE'].some(r => userRole.includes(r) || userDesignation.includes(r))
    ? PHYSICAL_CODES
    : (['DIGITAL CURABLE', 'DIGITAL_CURABLE', 'EMAIL CURABLE', 'EMAIL_CURABLE'].some(r => userRole.includes(r) || userDesignation.includes(r))
      ? DIGITAL_CODES
      : null);
  const isCardActivationOperator = ['CARD ACTIVATION', 'CARD_ACTIVATION', 'CARD ACTIVATION OPERATOR', 'CARD_ACTIVATION_OPERATOR'].some(r =>
    userRole.includes(r) || userDesignation.includes(r)
  );

  const resolveIsHdfc = (bVal) => {
    if (!bVal || bVal === 'all') return false;
    const lower = String(bVal).toLowerCase().trim();
    if (lower === 'hdfc' || lower.includes('hdfc') || KNOWN_HDFC_UUIDS.includes(lower)) return true;
    if (Array.isArray(banksList) && banksList.length > 0) {
      const match = banksList.find(b => {
        const id = String(b.id || b.bank_id || b._id || '').toLowerCase();
        return id === lower;
      });
      if (match && `${match.name || ''} ${match.bank_name || ''} ${match.short_code || ''}`.toLowerCase().includes('hdfc')) {
        return true;
      }
    }
    if (Array.isArray(defaultApplications) && defaultApplications.length > 0) {
      const match = defaultApplications.find(a => {
        const bId = String(a.bank_id || a.bank || '').toLowerCase();
        return bId === lower;
      });
      if (match && isHdfcApp(match)) {
        return true;
      }
    }
    return false;
  };

  const [dbBanks, setDbBanks] = useState([]);

  React.useEffect(() => {
    let isMounted = true;
    const fetchBanksFromApi = async () => {
      try {
        const res = await api.get('/banks', { params: { status: 'all', limit: 100 } });
        let list = res.data?.data || res.data || [];
        if (!Array.isArray(list) && typeof list === 'object') {
          list = list.banks || list.rows || [];
        }
        if (isMounted && Array.isArray(list) && list.length > 0) {
          setDbBanks(list);
          return;
        }
      } catch (e) {
        // Fallback to /banks/active
      }
      try {
        const resActive = await api.get('/banks/active');
        if (isMounted && resActive.data?.data && Array.isArray(resActive.data.data)) {
          setDbBanks(resActive.data.data);
        }
      } catch (e) {}
    };
    if (isOpen) {
      fetchBanksFromApi();
    }
    return () => { isMounted = false; };
  }, [isOpen]);

  const availableBanks = React.useMemo(() => {
    const list = [];
    const seenKeys = new Set();

    const addBank = (b) => {
      if (!b) return;
      const rawCode = b.code || b.short_code || '';
      const rawName = b.name || b.bank_name || b.label || '';
      const rawId = b.id || b.bank_id || b._id || rawCode.toLowerCase() || rawName.toLowerCase();

      const normKey = (rawCode ? rawCode.toUpperCase() : rawName.toLowerCase().replace(/[^a-z0-9]/g, ''));
      if (!normKey || seenKeys.has(normKey)) return;
      seenKeys.add(normKey);

      const isHdfc = resolveIsHdfc(rawId) || resolveIsHdfc(rawCode) || resolveIsHdfc(rawName);

      // Tata Co-brand HDFC keeps its own id so it can be selected separately from HDFC Bank
      const isTataCobrand = isHdfc && `${rawName} ${rawCode}`.toLowerCase().includes('tata');
      list.push({
        id: isHdfc && !isTataCobrand ? 'hdfc' : String(rawId),
        code: rawCode ? rawCode.toUpperCase() : (isHdfc ? 'HDFC' : ''),
        name: rawName || rawCode || 'Bank',
        isHdfc,
        matchKeys: b.matchKeys || [normKey.toLowerCase(), rawName.toLowerCase()]
      });
    };

    // 1. Add standard platform banks
    ALL_PLATFORM_BANKS.forEach(addBank);

    // 2. Add banks passed via props
    if (Array.isArray(banksList)) {
      banksList.forEach(b => {
        if (typeof b === 'string') {
          addBank({ id: b.toLowerCase(), name: b, code: b.toUpperCase() });
        } else if (b && typeof b === 'object') {
          addBank(b);
        }
      });
    }

    // 3. Add banks fetched from DB
    if (Array.isArray(dbBanks)) {
      dbBanks.forEach(addBank);
    }

    // 4. Add dynamic banks from applications if any
    (Array.isArray(defaultApplications) ? defaultApplications : []).forEach(a => {
      const bName = a.bank_name || a.bank || '';
      const bCode = a.bank_code || '';
      const bId = a.bank_id || '';
      if (bName || bCode) {
        addBank({ id: bId || bCode.toLowerCase() || bName.toLowerCase(), name: bName || bCode, code: bCode });
      }
    });

    // Sort: HDFC first, then others alphabetically
    return list.sort((a, b) => {
      if (a.isHdfc) return -1;
      if (b.isHdfc) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [banksList, dbBanks, defaultApplications]);

  // Multi-bank selection: [] = all banks, one id = that bank's format, several ids = combined per-bank columns
  const getInitialBankIds = () => {
    if (initialBank && initialBank !== 'all') return [resolveIsHdfc(initialBank) ? 'hdfc' : initialBank];
    if (isHdfcCurableOperator || isCardActivationOperator || checkIsAllHdfcApplications(selectionBasis)) return ['hdfc'];
    return [];
  };
  const [selectedBankIds, setSelectedBankIds] = useState(getInitialBankIds);
  const [bankSearch, setBankSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  // Card Activation / curable operators work on HDFC only — their bank choice stays locked
  const isBankLocked = isCardActivationOperator || isHdfcCurableOperator;

  React.useEffect(() => {
    if (isOpen) {
      setSelectedBankIds(getInitialBankIds());
      setBankSearch('');
    }
  }, [isOpen, initialBank, selectionBasis]);

  const isMultiBank = selectedBankIds.length > 1;
  const bankFilter = selectedBankIds.length === 1 ? selectedBankIds[0] : 'all';
  const toggleBank = (id) => setSelectedBankIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const isHdfcSelected = bankFilter === 'hdfc' || resolveIsHdfc(bankFilter);

  const selectedBankObj = React.useMemo(() => {
    if (!bankFilter || bankFilter === 'all') return null;
    if (isHdfcSelected || bankFilter === 'hdfc') {
      return availableBanks.find(b => b.isHdfc) || { id: 'hdfc', code: 'HDFC', name: 'HDFC Bank', isHdfc: true };
    }
    const filterLower = String(bankFilter).toLowerCase().trim();
    return availableBanks.find(b => 
      String(b.id).toLowerCase() === filterLower ||
      String(b.code).toLowerCase() === filterLower ||
      String(b.name).toLowerCase() === filterLower ||
      (Array.isArray(b.matchKeys) && b.matchKeys.some(k => k.toLowerCase() === filterLower))
    ) || { id: bankFilter, code: bankFilter.toUpperCase(), name: bankFilter };
  }, [bankFilter, isHdfcSelected, availableBanks]);

  const selectedBankObjs = selectedBankIds
    .map(id => availableBanks.find(b => String(b.id) === String(id)) || (id === 'hdfc' ? { id: 'hdfc', code: 'HDFC', name: 'HDFC Bank', isHdfc: true } : { id, code: String(id).toUpperCase(), name: String(id) }));

  const matchesBank = (app, bVal, bObj) => {
    if (!app || !bVal || bVal === 'all') return true;
    if (bVal === 'hdfc' || bObj?.isHdfc) return isHdfcApp(app);

    const bValLower = String(bVal).toLowerCase().trim();
    const appBankId = String(app.bank_id || '').toLowerCase().trim();
    const objId = String(bObj?.id || '').toLowerCase().trim();
    const objCode = String(bObj?.code || bObj?.short_code || '').toLowerCase().trim();
    const objName = String(bObj?.name || '').toLowerCase().trim();

    // 1. Direct ID match
    if (appBankId && (appBankId === bValLower || (objId && appBankId === objId))) {
      return true;
    }

    // 2. Direct code match
    const appBankCode = String(app.bank_code || '').toLowerCase().trim();
    if (appBankCode && (appBankCode === bValLower || (objCode && appBankCode === objCode))) {
      return true;
    }

    // 3. Name or product text match
    const textToSearch = `${app.bank_name || ''} ${app.bank || ''} ${app.bank_code || ''} ${app.product_name || ''} ${app.product || ''}`.toLowerCase();

    if (objCode && textToSearch.includes(objCode)) return true;
    if (objName && textToSearch.includes(objName)) return true;
    if (textToSearch.includes(bValLower)) return true;

    // 4. Custom matchKeys (e.g. for SBI, match 'sbi' or 'state bank')
    if (Array.isArray(bObj?.matchKeys)) {
      return bObj.matchKeys.some(k => textToSearch.includes(k.toLowerCase()));
    }

    return false;
  };

  if (!isOpen) return null;

  const handlePeriodChange = (val) => {
    setPeriod(val);
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    if (val === 'today') {
      setFromDate(todayStr);
      setToDate(todayStr);
    } else if (val === 'yesterday') {
      const yest = new Date(today);
      yest.setDate(yest.getDate() - 1);
      const yestStr = yest.toISOString().split('T')[0];
      setFromDate(yestStr);
      setToDate(yestStr);
    } else if (val === '7days') {
      const d = new Date(today);
      d.setDate(d.getDate() - 7);
      setFromDate(d.toISOString().split('T')[0]);
      setToDate(todayStr);
    } else if (val === '30days') {
      const d = new Date(today);
      d.setDate(d.getDate() - 30);
      setFromDate(d.toISOString().split('T')[0]);
      setToDate(todayStr);
    } else if (val === 'this_month') {
      const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
      setFromDate(firstDay.toISOString().split('T')[0]);
      setToDate(todayStr);
    }
  };

  const handleExportDownload = async () => {
    setExporting(true);
    try {
      let filtered = [];
      let isTruncated = false;
      let totalAvailable = 0;

      try {
        const queryParams = {
          page: 1,
          limit: 10000,
          export: 'true'
        };

        if (period !== 'all' && !isSelectionMode) {
          queryParams.from_date = fromDate;
          queryParams.to_date = toDate;
          queryParams.period = period;
        }

        if (statusFilter !== 'all' && !isSelectionMode) {
          queryParams.status = statusFilter;
        }

        if (isCardActivationOperator) {
          queryParams.bank_id = 'f0b5742d-f04d-4a91-b162-6009ddf6e345';
          queryParams.bank = 'hdfc';
        } else if (isHdfcSelected) {
          queryParams.bank = 'hdfc';
        } else if (bankFilter !== 'all') {
          queryParams.bank = selectedBankObj?.code || selectedBankObj?.id || bankFilter;
        }
        // (multi-bank: no bank param — rows are narrowed to the selected banks below)

        const res = await api.get('/applications', { params: queryParams });
        if (res.data?.success && Array.isArray(res.data?.data)) {
          filtered = res.data.data;
          totalAvailable = res.data?.pagination?.total_matching || res.data?.pagination?.total || 0;

          // The server returns at most one page per request: keep fetching
          // further pages until every matching record is in the file.
          const pageSize = res.data?.pagination?.limit || queryParams.limit;
          const seenIds = new Set(filtered.map((a) => String(a.id)));
          let nextPage = 2;
          while (filtered.length < totalAvailable && pageSize > 0 && nextPage <= Math.ceil(totalAvailable / pageSize) + 1) {
            const more = await api.get('/applications', { params: { ...queryParams, page: nextPage } });
            const batch = Array.isArray(more.data?.data) ? more.data.data : [];
            if (batch.length === 0) break;
            batch.forEach((a) => {
              const key = String(a.id);
              if (!seenIds.has(key)) { seenIds.add(key); filtered.push(a); }
            });
            nextPage += 1;
          }
          isTruncated = totalAvailable > filtered.length;
        } else if (Array.isArray(res.data)) {
          filtered = res.data;
        } else {
          filtered = [...defaultApplications];
        }
      } catch (fetchErr) {
        console.warn('Backend full export fetch failed, falling back to loaded records:', fetchErr);
        filtered = [...defaultApplications];
      }

      if (isSelectionMode) {
        // Keep only the ticked applications. Any selected row the export query
        // did not return (e.g. beyond the cap) falls back to the loaded table row.
        const picked = (Array.isArray(filtered) ? filtered : []).filter(app => selectionIdSet.has(String(app.id)));
        const pickedIds = new Set(picked.map(app => String(app.id)));
        const fromTable = (Array.isArray(defaultApplications) ? defaultApplications : [])
          .filter(app => selectionIdSet.has(String(app.id)) && !pickedIds.has(String(app.id)));
        filtered = [...picked, ...fromTable];
        isTruncated = false;
      }

      if (!isSelectionMode && period !== 'all' && filtered.length > 0 && !filtered[0]._fromBackendFiltered) {
        const from = new Date(fromDate + 'T00:00:00');
        const to = new Date(toDate + 'T23:59:59');

        filtered = (Array.isArray(filtered) ? filtered : []).filter(app => {
          const appDate = new Date(app.created_at || app.application_date || app.createdAt);
          return appDate >= from && appDate <= to;
        });
      }

      if (!isSelectionMode && statusFilter !== 'all' && filtered.length > 0) {
        filtered = (Array.isArray(filtered) ? filtered : []).filter(app => {
          const stat = (app.status || '').toLowerCase();
          if (statusFilter === 'approved') {
            return ['approved', 'disbursed', 'commission_released', 'commission_received'].includes(stat);
          } else if (statusFilter === 'pending') {
            return ['pending', 'details_submitted', 'submitted', 'under_review', 'operational_verified'].includes(stat);
          } else if (statusFilter === 'rejected') {
            return ['rejected', 'cancelled', 'declined'].includes(stat);
          }
          return true;
        });
      }

      if (isCardActivationOperator && filtered.length > 0) {
        filtered = (Array.isArray(filtered) ? filtered : []).filter(app =>
          String(app.bank_id || '').toLowerCase() === 'f0b5742d-f04d-4a91-b162-6009ddf6e345'
        );
      } else if (isMultiBank && filtered.length > 0) {
        filtered = filtered.filter(app => selectedBankObjs.some(b => matchesBank(app, b.id, b)));
      } else if (bankFilter !== 'all' && filtered.length > 0) {
        if (isHdfcSelected) {
          filtered = (Array.isArray(filtered) ? filtered : []).filter(isHdfcApp);
        } else {
          filtered = (Array.isArray(filtered) ? filtered : []).filter(app => matchesBank(app, bankFilter, selectedBankObj));
        }
      }

      // KYC Operator export: only CURRENT STAGE Pending for Bio KYC / Pending for VKYC/SVKYC / EMAIL_VAL
      if (isKycOperatorUser && filtered.length > 0) {
        filtered = filtered.filter(isKycExportStageApp);
        if (filtered.length === 0) {
          alert('No applications with Current Stage "Pending for Bio KYC", "Pending for VKYC / SVKYC" or "EMAIL_VAL" found for the selected filters.');
          setExporting(false);
          return;
        }
      }

      // Curable Operator export (also "Export Selected"): never approved cases, and only rows whose
      // DECLINE_CODE is one of the operator's system curable codes (27 Physical / 25 Digital).
      if (curableExportCodes) {
        const hadRows = filtered.length > 0;
        filtered = filtered.filter(app => isCurableExportRow(app, curableExportCodes));
        if (hadRows && filtered.length === 0) {
          const teamLabel = curableExportCodes === PHYSICAL_CODES ? 'Physical Curable' : 'Digital Curable';
          alert(`No applications to export: none of the selected applications are open (not approved) with a ${teamLabel} decline code.`);
          setExporting(false);
          return;
        }
      }

      if (filtered.length === 0) {
        const bankNameNotice = isMultiBank ? selectedBankObjs.map(b => b.name).join(', ') : (selectedBankObj?.name || (bankFilter !== 'all' ? bankFilter.toUpperCase() : ''));
        alert(`No applications found${bankNameNotice ? ` for ${bankNameNotice}` : ''} for the selected period (${period === 'custom' ? `${fromDate} to ${toDate}` : period}).`);
        setExporting(false);
        return;
      }

      // Determine relevant bank names for assigned banks and exported applications
      const userAssignedBanks = [
        ...(Array.isArray(user?.assigned_banks) ? user.assigned_banks : []),
        ...(Array.isArray(user?.permissions?.assigned_banks) ? user.permissions.assigned_banks : []),
        ...(Array.isArray(user?.permissions?.bank_codes) ? user.permissions.bank_codes : []),
        ...(Array.isArray(user?.assigned_bank_ids) ? user.assigned_bank_ids : [])
      ].map(b => typeof b === 'string' ? b.toLowerCase() : (b?.name || b?.bank_name || b?.short_code || b?.code || '').toLowerCase());

      const exportedBankNames = filtered.map(a => `${a.bank_name || ''} ${a.bank_code || ''} ${a.bank || ''} ${a.product_name || ''}`.toLowerCase());
      const allRelevantBanks = [...userAssignedBanks, ...exportedBankNames];

      const hasSbiData = filtered.some(a => 
        (a.appcode_status && a.appcode_status !== 'NA') ||
        (a.soft_approval_status && a.soft_approval_status !== 'NA') ||
        (a.iqa_stage && a.iqa_stage !== 'NA') ||
        (a.dispatch_status && a.dispatch_status !== 'NA') ||
        (a.app_file_generated && a.app_file_generated !== 'NA') ||
        a.physical_details?.appcode_status ||
        a.physical_details?.soft_approval_status ||
        a.physical_details?.iqa_stage ||
        a.physical_details?.dispatch_status ||
        a.physical_details?.app_file_generated
      );

      const hasHdfcData = filtered.some(a => 
        (a.bank_current_lead_status && a.bank_current_lead_status !== 'NA') ||
        (a.eligible_reqd && a.eligible_reqd !== 'NA') ||
        a.physical_details?.bank_current_lead_status ||
        a.physical_details?.eligible_reqd
      );

      const isSuperAdminOrGlobal = (userRole === 'SUPER_ADMIN' || userRole === 'SUPERADMIN') && userAssignedBanks.length === 0;
      const hasSbi = hasSbiData || isSuperAdminOrGlobal || allRelevantBanks.some(b => b.includes('sbi') || b.includes('state bank'));
      const hasHdfc = hasHdfcData || isSuperAdminOrGlobal || allRelevantBanks.some(b => b.includes('hdfc') || b.includes('tata'));

      const isSuperAdminPanel = (userRole === 'SUPER_ADMIN' || userRole === 'SUPERADMIN') || (typeof window !== 'undefined' && window.location.pathname.startsWith('/super-admin'));

      const getApprovedByAdminId = (a) => {
        const stat = String(a.status || '').toLowerCase();
        const isAppr = ['approved', 'disbursed', 'sanctioned', 'super_admin_approved', 'commission_released', 'commission_received'].includes(stat) || a.approved_at;
        if (!isAppr) return 'NA';
        if (a.approved_by_admin_id && String(a.approved_by_admin_id).trim()) return String(a.approved_by_admin_id).trim();
        if (a.approved_by_code && String(a.approved_by_code).trim()) return String(a.approved_by_code).trim();
        if (a.approved_by_emp_code && String(a.approved_by_emp_code).trim()) return String(a.approved_by_emp_code).trim();
        if (a.approved_by_name && String(a.approved_by_name).trim()) return String(a.approved_by_name).trim();
        if (a.approved_by && String(a.approved_by).trim()) return String(a.approved_by).trim();

        if (Array.isArray(a.status_history)) {
          const apprEntry = a.status_history.find(h => ['approved', 'super_admin_approved', 'disbursed', 'sanctioned'].includes(String(h.status || '').toLowerCase()) && (h.by || h.user_id || h.admin_id));
          if (apprEntry) {
            return String(apprEntry.by || apprEntry.user_id || apprEntry.admin_id).trim();
          }
        }
        return 'NA';
      };

      const colDefs = [
        { header: 'Application No', getVal: a => a.app_number || a.application_no || a.id || '' },
        { header: 'Customer Name', getVal: a => a.customer_name || a.full_name || 'N/A' },
        { header: 'Mobile Number', getVal: a => maskMobileLast4(a.customer_mobile || a.mobile || a.phone || '')
        },
        { header: 'Email', getVal: a => a.customer_email || a.email || 'N/A' },
        { header: 'PAN Number', getVal: a => maskPanLast4(a.pan_number || a.pan || '')
        },
        { header: 'City', getVal: a => a.city || 'N/A' },
        { header: 'State', getVal: a => a.state || 'N/A' },
        { header: 'Pincode', getVal: a => a.pincode || 'N/A' },
        { header: 'Product Name', getVal: a => a.product_name || 'N/A' },
        { header: 'Bank Name', getVal: a => a.bank_name || 'N/A' },
        { header: 'Process Type', getVal: a => (a.process_type || a.process_by || 'Direct Link').replace(/_/g, ' ') },
        { header: 'Referrer / Code', getVal: a => a.emp_code || a.Partner_code || a.partner_code || a.referrer_code || 'N/A' },
        { header: 'Status', getVal: a => (a.status || 'pending').replace(/_/g, ' ') }
      ];

      if (isSuperAdminPanel) {
        colDefs.push({
          header: 'Approved By Admin ID',
          getVal: a => getApprovedByAdminId(a)
        });
      }

      colDefs.push(
        { header: 'Commission Amount', getVal: a => a.commission_amount || 0 }
      );

      // SBI-exclusive bank form fields
      if (hasSbi || isSuperAdminOrGlobal) {
        colDefs.push(
          { header: 'APPCODE Status', getVal: a => a.appcode_status || a.physical_details?.appcode_status || 'NA' },
          { header: 'Soft Approval Status', getVal: a => a.soft_approval_status || a.physical_details?.soft_approval_status || 'NA' },
          { header: 'IQA Stage', getVal: a => a.iqa_stage || a.physical_details?.iqa_stage || 'NA' }
        );
      }

      // Bank Reference No & VKYC
      colDefs.push(
        { header: 'Bank Application Number', getVal: a => {
            const raw = a.bank_application_number || a.bank_ref_number || a.physical_details?.bank_application_number || a.physical_details?.bank_ref_number || '';
            const sysAppNo = a.app_number || '';
            return (!raw || String(raw).trim() === '' || String(raw).trim() === String(sysAppNo).trim() || String(raw).toUpperCase() === 'N/A' || String(raw).toUpperCase() === 'NA') ? 'NA' : String(raw).trim();
          }
        },
        { header: 'VKYC Stage', getVal: a => a.vkyc_stage || a.kyc_stage || a.vkyc_status || a.physical_details?.vkyc_stage || 'NA' },
        { header: 'VKYC Link', getVal: a => {
            const rawUrl = a.vkyc_url || a.physical_details?.vkyc_url || '';
            return (rawUrl && String(rawUrl).trim() !== '' && String(rawUrl).toUpperCase() !== 'N/A') ? String(rawUrl).trim() : 'NA';
          }
        }
      );

      if (hasSbi || isSuperAdminOrGlobal) {
        colDefs.push(
          { header: 'Dispatch Status', getVal: a => a.dispatch_status || a.physical_details?.dispatch_status || 'NA' }
        );
      }

      // HDFC / Tata HDFC bank form fields
      if (hasHdfc || isSuperAdminOrGlobal) {
        colDefs.push(
          { header: 'Bank Current Lead Status', getVal: a => a.bank_current_lead_status || a.physical_details?.bank_current_lead_status || 'NA' }
        );
      }

      // Bank Final Status
      colDefs.push(
        { header: 'Final Status', getVal: a => {
            const raw = a.final_status || a.physical_details?.final_status || '';
            return (raw && String(raw).trim() !== '' && String(raw).toUpperCase() !== 'N/A') ? String(raw).replace(/"/g, '""') : 'NA';
          }
        }
      );

      if (hasSbi || isSuperAdminOrGlobal) {
        colDefs.push(
          { header: 'App File Generated', getVal: a => a.app_file_generated || a.appfile_generated || a.physical_details?.app_file_generated || 'NA' }
        );
      }

      // Bank Remarks & Decline Reason
      colDefs.push(
        { header: 'Bank Remark', getVal: a => {
            const rawUser = a.user_remark || a.notes || a.user_notes || a.operational_remarks || a.physical_details?.user_remark || a.physical_details?.notes || '';
            const cleanUser = String(rawUser).trim();
            if (cleanUser !== '' && cleanUser.toUpperCase() !== 'NA' && cleanUser.toUpperCase() !== 'N/A') {
              return cleanUser.replace(/"/g, '""');
            }
            const rawBank = a.bank_remark || a.physical_details?.bank_remark || '';
            const cleanBank = String(rawBank).trim();
            return (cleanBank !== '' && cleanBank.toUpperCase() !== 'NA' && cleanBank.toUpperCase() !== 'N/A') ? cleanBank.replace(/"/g, '""') : 'NA';
          }
        },
        { header: 'Decline Reason', getVal: a => {
            const raw = a.decline_reason || a.physical_details?.decline_reason || '';
            return (raw && String(raw).trim() !== '' && String(raw).toUpperCase() !== 'N/A') ? String(raw).replace(/"/g, '""') : 'NA';
          }
        }
      );

      if (hasHdfc || isSuperAdminOrGlobal) {
        colDefs.push(
          { header: 'Eligible Re-QD', getVal: a => {
              const raw = a.eligible_reqd || a.physical_details?.eligible_reqd || '';
              return (raw && String(raw).trim() !== '' && String(raw).toUpperCase() !== 'N/A') ? String(raw).replace(/"/g, '""') : 'NA';
            }
          }
        );
      }

      const isAuthorizedForOpCodesAndReQd = ['SUPER_ADMIN', 'ADMIN', 'OPERATIONAL_HEAD', 'OPERATIONAL HEAD', 'OPERATIONS_HEAD', 'OPERATIONS HEAD', 'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR'].includes(userRole) || ['ADMINISTRATIVE OPERATOR', 'ADMINISTRATIVE_OPERATOR', 'OPERATIONAL HEAD', 'OPERATIONAL_HEAD'].includes(userDesignation);

      if (isAuthorizedForOpCodesAndReQd) {
        colDefs.push(
          { header: 'Re-QD Date', getVal: a => a.requery_date || a.re_query_date || a.physical_details?.requery_date || 'NA' },
          { header: 'Sales Operator Code', getVal: a => a.sales_operator_code || a.physical_details?.sales_operator_code || 'NA' },
          { header: 'PAN Checker Code', getVal: a => a.pan_checker_code || a.physical_details?.pan_checker_code || 'NA' },
          { header: 'Remark Operator Code', getVal: a => a.remark_operator_code || a.physical_details?.remark_operator_code || 'NA' }
        );
      }

      colDefs.push(
        { header: 'Approved Amount', getVal: a => a.approved_amount || a.physical_details?.approved_amount || 0 },
        { header: 'Created Date', getVal: a => a.created_at ? new Date(a.created_at).toLocaleDateString('en-IN') : 'N/A' }
      );

      // Helper to resolve the first non-empty, non-NA value for remark columns
      const pickCleanDumpVal = (...candidates) => {
        for (const val of candidates) {
          if (val !== undefined && val !== null) {
            const clean = String(val).trim();
            if (clean !== '' && clean.toUpperCase() !== 'NA' && clean.toUpperCase() !== 'N/A') {
              return clean;
            }
          }
        }
        return 'NA';
      };

      // 33-column HDFC GharKaPaisa dump format
      // Treat blank / None / NA as empty so the export never mixes in an unrelated fallback field
      const cleanStage = (v) => { const s = String(v ?? '').trim(); return (!s || ['none', 'na', 'n/a', 'null'].includes(s.toLowerCase())) ? '' : s; };
      const HDFC_COL_DEFS = [
        { header: 'Application no', getVal: a => a.app_number || a.application_no || a.id || '' },
        { header: 'Customer name', getVal: a => a.customer_name || a.full_name || a.pan_name || 'N/A' },
        { header: 'Mobile number', getVal: a => maskMobileLast4(a.customer_mobile || a.mobile || a.phone || a.aadhaar_linked_mobile || '')
        },
        { header: 'Email ID', getVal: a => a.customer_email || a.email || a.personal_email || 'N/A' },
        { header: 'Pan no', getVal: a => maskPanLast4(a.pan_number || a.pan || '')
        },
        { header: 'City', getVal: a => a.city || a.physical_details?.city || 'N/A' },
        { header: 'State', getVal: a => a.state || a.physical_details?.state || 'N/A' },
        { header: 'Pincode', getVal: a => a.pincode || a.physical_details?.pincode || 'N/A' },
        { header: 'Product name', getVal: a => a.product_name || a.product || 'N/A' },
        { header: 'Bank name', getVal: a => a.bank_name || a.bank || 'HDFC Bank' },
        { header: 'Process type', getVal: a => (a.process_type || a.process_by || 'Direct Link').replace(/_/g, ' ') },
        { header: 'Reference/ code', getVal: a => a.emp_code || a.Partner_code || a.partner_code || a.referrer_code || a.submitted_by_name || 'N/A' },
        { header: 'Status', getVal: a => (a.status || 'pending').replace(/_/g, ' ') },
        { header: 'Incentive amount', getVal: a => a.incentive_amount ?? a.commission_amount ?? 0 },
        { header: 'Bank application no', getVal: a => {
            const raw = a.bank_application_number || a.bank_ref_number || a.physical_details?.bank_application_number || a.physical_details?.bank_ref_number || '';
            const sysAppNo = a.app_number || '';
            return (!raw || String(raw).trim() === '' || String(raw).trim() === String(sysAppNo).trim() || String(raw).toUpperCase() === 'N/A' || String(raw).toUpperCase() === 'NA') ? 'NA' : String(raw).trim();
          }
        },
        { header: 'IPA STAGE', getVal: a => a.ipa_stage || a.physical_details?.ipa_stage || a.iqa_stage || a.physical_details?.iqa_stage || 'NA' },
        { header: 'Soft approval stage', getVal: a => a.soft_approval_stage || a.soft_approval_status || a.physical_details?.soft_approval_stage || a.physical_details?.soft_approval_status || 'NA' },
        { header: 'KYC stage', getVal: a => a.kyc_stage || a.vkyc_stage || a.vkyc_status || a.physical_details?.kyc_stage || a.physical_details?.vkyc_stage || 'NA' },
        { header: 'KYC link', getVal: a => {
            const rawUrl = a.vkyc_url || a.physical_details?.vkyc_url || a.kyc_link || a.physical_details?.kyc_link || '';
            return (rawUrl && String(rawUrl).trim() !== '' && String(rawUrl).toUpperCase() !== 'N/A') ? String(rawUrl).trim() : 'NA';
          }
        },
        { header: 'Dispatch status', getVal: a => a.dispatch_status || a.physical_details?.dispatch_status || 'NA' },
        { header: 'Final status form bank', getVal: a => cleanStage(a.final_card_approve_status) || cleanStage(a.physical_details?.final_status) || cleanStage(a.final_status) || 'NA' }, // Final form → FINAL CARD APPROVE (the KYC and Card Activation panels filter on this)
        { header: 'Final card approval', getVal: a => cleanStage(a.card_approval_stage) || cleanStage(a.physical_details?.card_approval_stage) || 'None' }, // Application Remark & Stage Tracking → Card Approval stage only
        { header: 'User remark', getVal: a => {
            const raw = a.user_remark || a.notes || a.user_notes || a.operational_remarks || a.physical_details?.user_remark || '';
            const clean = String(raw).trim();
            return (clean !== '' && clean.toUpperCase() !== 'NA' && clean.toUpperCase() !== 'N/A') ? clean : 'NA';
          }
        },
        { header: 'Bank remark', getVal: a => {
            const rawUser = a.user_remark || a.notes || a.user_notes || a.operational_remarks || a.physical_details?.user_remark || a.physical_details?.notes || '';
            const cleanUser = String(rawUser).trim();
            if (cleanUser !== '' && cleanUser.toUpperCase() !== 'NA' && cleanUser.toUpperCase() !== 'N/A') {
              return cleanUser;
            }
            const rawBank = a.bank_remark || a.physical_details?.bank_remark || '';
            const cleanBank = String(rawBank).trim();
            return (cleanBank !== '' && cleanBank.toUpperCase() !== 'NA' && cleanBank.toUpperCase() !== 'N/A') ? cleanBank : 'NA';
          }
        },
        { header: 'Curable Remark', getVal: a => pickCleanDumpVal(a.queryable_remark, a.curable_remark, a.physical_details?.queryable_remark, a.physical_details?.curable_remark, a.curable_stage) },
        { header: 'Primary code', getVal: a => a.primary_code || a.decline_code || a.physical_details?.primary_code || a.physical_details?.decline_code || 'NA' },
        { header: 'Secondary code', getVal: a => a.secondary_code || a.physical_details?.secondary_code || 'NA' },
        { header: 'Cureble type', getVal: a => a.cureble_type || a.curable_type || a.digital_remark || a.physical_details?.cureble_type || a.physical_details?.digital_remark || 'NA' },
        { header: 'Cureble operator code', getVal: a => a.cureble_operator_code || a.curable_operator_code || a.curable_executive || a.physical_details?.cureble_operator_code || 'NA' },
        { header: 'Curable Sales Remark', getVal: a => pickCleanDumpVal(a.queryable_sales_remark, a.curable_sales_remark, a.physical_details?.queryable_sales_remark, a.physical_details?.curable_sales_remark) },
        { header: 'Remark opretor code', getVal: a => a.remark_opretor_code || a.remark_operator_code || a.last_operator_code || a.physical_details?.remark_operator_code || a.physical_details?.remark_opretor_code || 'NA' },
        { header: 'Decline reason', getVal: a => a.decline_reason || a.decline_remark || a.offer_decline_reason || a.physical_details?.decline_reason || a.physical_details?.decline_remark || 'NA' },
        { header: 'Created date', getVal: a => (a.created_at || a.createdAt || a.application_date) ? new Date(a.created_at || a.createdAt || a.application_date).toLocaleDateString('en-IN') : 'N/A' },
        { header: 'VKYC Calling Remark', getVal: a => pickCleanDumpVal(a.vkyc_calling_remark, a.physical_details?.vkyc_calling_remark) }
      ];

      // HDFC bank dump fields, in the bank file's order and names. Values come from the same
      // resolveDumpValues + formatting as "Form 2: Remark", so the file shows what the form shows.
      const dumpValuesCache = new WeakMap();
      const dumpValuesOf = (a) => {
        if (!a || typeof a !== 'object') return {};
        if (!dumpValuesCache.has(a)) dumpValuesCache.set(a, resolveDumpValues(a));
        return dumpValuesCache.get(a);
      };
      const HDFC_BANK_DUMP_COL_DEFS = HDFC_DUMP_FIELDS.map(([key, label, type]) => ({
        header: label,
        getVal: a => {
          const raw = dumpValuesOf(a)[key];
          if (raw == null || String(raw).trim() === '') return 'NA';
          return type === 'datetime' ? formatDumpDateTime(raw) : String(raw).trim();
        }
      }));

      // ── Bank-wise columns: each selected bank gets the fields of its own
      //    "Application Remark & Stage Tracking" form and "Final" form (same fields as AdminDocumentVerificationModal) ──
      const pickField = (a, ...keys) => {
        for (const k of keys) {
          const val = cleanStage(a?.[k]) || cleanStage(a?.physical_details?.[k]);
          if (val) return val;
        }
        return '';
      };
      const bankFamilyOf = (b) => {
        const t = `${b?.name || ''} ${b?.code || ''} ${b?.id || ''}`.toLowerCase();
        if (t.includes('ergo')) return 'other';
        if (t.includes('sbi') || t.includes('state bank') || t.includes('e7c2c604-139d-4fcf-a87c-695633535a02')) return 'sbi';
        if ((t.includes('tata') && t.includes('hdfc')) || t.includes('1eacfa67-1187-48c7-adde-8a6edcfe9969')) return 'tata_hdfc';
        if (b?.isHdfc || t.includes('hdfc')) return 'hdfc';
        if (t.includes('axis')) return 'axis';
        return 'other';
      };
      const appFamilyOf = (a) => {
        const bId = String(a?.bank_id || '').toLowerCase();
        const t = `${a?.bank_name || ''} ${a?.bank || ''} ${a?.bank_code || ''}`.toLowerCase();
        if (bId === 'e7c2c604-139d-4fcf-a87c-695633535a02' || t.includes('sbi') || t.includes('state bank')) return 'sbi';
        if (bId === '1eacfa67-1187-48c7-adde-8a6edcfe9969' || (t.includes('tata') && t.includes('hdfc'))) return 'tata_hdfc';
        if (bId === 'f0b5742d-f04d-4a91-b162-6009ddf6e345' || (t.includes('hdfc') && !t.includes('ergo'))) return 'hdfc';
        if (t.includes('axis')) return 'axis';
        return 'other';
      };
      const finalStatusOf = (a) => pickField(a, 'final_card_approve_status', 'final_status');
      const BANK_FORM_FIELDS = {
        sbi: {
          remark: [
            ['Appcode Status', a => pickField(a, 'appcode_status')],
            ['Soft Approval Status', a => pickField(a, 'soft_approval_status')],
            ['Bank Application Number', a => pickField(a, 'bank_application_number', 'bank_ref_number')],
            ['VKYC Link', a => pickField(a, 'vkyc_url', 'vkyc_link')],
            ['VKYC Status', a => pickField(a, 'vkyc_status', 'kyc_stage', 'vkyc_stage')],
            ['IQA Stage', a => pickField(a, 'iqa_stage')],
            ['Dispatch Status', a => pickField(a, 'dispatch_status')],
          ],
          final: [
            ['Final Bank Stage', finalStatusOf],
            ['App File Generated', a => pickField(a, 'app_file_generated', 'appfile_generated')],
            ['In Process Stage', a => pickField(a, 'in_process_stage')],
            ['Rejection Reason', a => pickField(a, 'decline_reason', 'decline_remark')],
          ],
        },
        hdfc: {
          remark: [
            ['IPA Stage', a => pickField(a, 'ipa_stage')],
            ['VKYC Link', a => pickField(a, 'vkyc_url', 'vkyc_link')],
            ['KYC Stage', a => pickField(a, 'kyc_stage', 'vkyc_stage')],
            ['Income Details / Mail Status', a => pickField(a, 'income_details', 'mail_status')],
            ['Dispatch Stage', a => pickField(a, 'dispatch_status')],
            ['Bank Application Number', a => pickField(a, 'bank_application_number', 'bank_ref_number')],
            ['Card Approval', a => pickField(a, 'card_approval_stage')],
            ['Card Activation Stage', a => pickField(a, 'card_activation_stage')],
            ['VKYC Executive Code', a => pickField(a, 'vkyc_executive_code')],
            ['VKYC Calling Remark', a => pickField(a, 'vkyc_calling_remark')],
          ],
          final: [
            ['Final Card Approve', finalStatusOf],
            ['Digital Card Issued', a => pickField(a, 'digital_card_issued')],
            ['Current Stage', a => pickField(a, 'in_process_stage')],
            ['Bank Current Lead Status', a => pickField(a, 'bank_current_lead_status', 'bank_lead_status')],
            ['Primary Decline Code', a => pickField(a, 'primary_decline_code', 'decline_code')],
            ['Secondary Decline Code', a => pickField(a, 'secondary_decline_code')],
            ['Decline Reason', a => pickField(a, 'decline_reason', 'decline_remark')],
          ],
        },
        tata_hdfc: {
          remark: [
            ['IPA Stage', a => pickField(a, 'ipa_stage')],
            ['KYC Stage', a => pickField(a, 'kyc_stage', 'vkyc_stage')],
            ['Bank Application Number', a => pickField(a, 'bank_application_number', 'bank_ref_number')],
            ['VKYC Link', a => pickField(a, 'vkyc_url', 'vkyc_link')],
            ['Card Approval', a => pickField(a, 'card_approval_stage')],
            ['Digital Card Issued', a => pickField(a, 'digital_card_issued')],
          ],
          final: [
            ['Final Card Approve', finalStatusOf],
            ['Digital Card Issued (Final)', a => pickField(a, 'digital_card_issued')],
            ['Bank Current Lead Status', a => pickField(a, 'bank_current_lead_status', 'bank_lead_status')],
          ],
        },
        other: {
          remark: [
            ['Bank Application Number', a => pickField(a, 'bank_application_number', 'bank_ref_number')],
            ['VKYC Link', a => pickField(a, 'vkyc_url', 'vkyc_link')],
            ['KYC Stage', a => pickField(a, 'kyc_stage', 'vkyc_stage')],
            ['Card Approval Stage', a => pickField(a, 'card_approval_stage')],
            ['Card Activation Stage', a => pickField(a, 'card_activation_stage')],
          ],
          final: [
            ['Final Status', finalStatusOf],
            ['Digital Card Issued', a => pickField(a, 'digital_card_issued')],
          ],
        },
      };
      // Axis Bank uses the general bank form (same Remark / Final fields); it is its own family for the Axis dump columns
      BANK_FORM_FIELDS.axis = BANK_FORM_FIELDS.other;

      const buildBankWiseColDefs = (banks) => {
        const base = colDefs.slice(0, 13); // Application No … Status (common identity columns)
        const bankCols = [];
        const seenGroups = new Set();
        banks.forEach(b => {
          const fam = bankFamilyOf(b);
          // SBI / HDFC / Tata HDFC / Axis have one shared form each; other banks get a group per bank
          const groupKey = fam === 'other' ? `other:${b.id}` : fam;
          if (seenGroups.has(groupKey)) return;
          seenGroups.add(groupKey);
          const label = fam === 'sbi' ? 'SBI' : fam === 'hdfc' ? 'HDFC' : fam === 'tata_hdfc' ? 'TATA HDFC' : fam === 'axis' ? 'Axis' : (b.code || b.name);
          const belongs = (a) => (fam === 'other' ? (appFamilyOf(a) === 'other' && matchesBank(a, b.id, b)) : appFamilyOf(a) === fam);
          const fields = BANK_FORM_FIELDS[fam];
          // SBI / Axis: that bank's dump fields too (internal users only; the server never sends sbi_dump / axis_dump to partners)
          const dumpList = userRole === 'PARTNER' ? []
            : fam === 'sbi' ? SBI_DUMP_FIELDS.map(([key, dumpLabel, type]) => [dumpLabel, a => formatSbiDumpValue(a?.sbi_dump?.[key], type)])
            : fam === 'axis' ? AXIS_DUMP_FIELDS.map(([key, dumpLabel, type]) => [dumpLabel, a => formatAxisDumpValue(a?.axis_dump?.[key], type)])
            : [];
          [['Remark', fields.remark], ['Final', fields.final], ['Dump', dumpList]].forEach(([formName, list]) => {
            list.forEach(([header, getter]) => {
              bankCols.push({ header: `${label} ${formName} - ${header}`, getVal: a => (belongs(a) ? (getter(a) || 'NA') : '') });
            });
          });
        });
        const tail = [
          colDefs.find(c => c.header === 'Bank Remark'),
          ...colDefs.filter(c => ['Re-QD Date', 'Sales Operator Code', 'PAN Checker Code', 'Remark Operator Code', 'Approved Amount', 'Created Date'].includes(c.header)),
        ].filter(Boolean);
        return [...base, ...bankCols, ...tail];
      };

      // A single HDFC bank keeps the agreed 33-column HDFC dump; any other explicit bank selection uses bank-wise columns
      const isFinalHdfcDump = !isMultiBank && (isHdfcSelected ||
        resolveIsHdfc(bankFilter) ||
        (selectedBankIds.length === 0 && filtered.length > 0 && checkIsAllHdfcApplications(filtered)));

      const activeColDefs = isFinalHdfcDump
        ? (includeBankDumpCols ? [...HDFC_COL_DEFS, ...HDFC_BANK_DUMP_COL_DEFS] : HDFC_COL_DEFS)
        : (selectedBankIds.length > 0 ? buildBankWiseColDefs(selectedBankObjs) : colDefs);
      const datePart = period === 'all' ? 'all_time' : (period === 'custom' ? `${fromDate}_to_${toDate}` : period);
      const bankSlug = isFinalHdfcDump
        ? 'hdfc_gharkapaisa_dump'
        : isMultiBank
          ? `${selectedBankObjs.map(b => String(b.code || b.id).toLowerCase().replace(/[^a-z0-9]/g, '_')).join('_')}_applications_report`
          : (bankFilter !== 'all' ? `${String(selectedBankObj?.code || selectedBankObj?.id || bankFilter).toLowerCase().replace(/[^a-z0-9]/g, '_')}_applications_report` : 'applications_report');
      const downloadFileName = `${bankSlug}_${datePart}.csv`;

      const formatCsvVal = (val) => {
        if (val === null || val === undefined) return '""';
        const str = String(val).replace(/[\r\n]+/g, ' ').replace(/"/g, '""');
        return `"${str}"`;
      };

      // Generate CSV string with UTF-8 BOM
      const csvLines = [activeColDefs.map(c => `"${c.header.replace(/"/g, '""')}"`).join(',')];

      filtered.forEach(a => {
        const rowVals = activeColDefs.map(c => formatCsvVal(c.getVal(a)));
        csvLines.push(rowVals.join(','));
      });

      const csvString = '\uFEFF' + csvLines.join('\n');
      const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', downloadFileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 100);

      if (isTruncated) {
        setTimeout(() => {
          alert(`⚠️ Export Limit Notice:\n\nShowing the most recent ${filtered.length.toLocaleString('en-IN')} records out of ${totalAvailable.toLocaleString('en-IN')} matching applications.\n\nTo export all records, please select a narrower date range or filter.`);
        }, 150);
      }

      onClose();
    } catch (err) {
      console.error(err);
      alert('Failed to generate export file.');
    } finally {
      setExporting(false);
    }
  };

  const PERIOD_OPTIONS = [
    { id: 'today', label: 'Today', icon: <Calendar size={14} /> },
    { id: 'yesterday', label: 'Yesterday', icon: <History size={14} /> },
    { id: '7days', label: 'Last 7 Days', icon: <Clock size={14} /> },
    { id: '30days', label: 'Last 30 Days', icon: <CalendarDays size={14} /> },
    { id: 'this_month', label: 'This Month', icon: <BarChart2 size={14} /> },
    { id: 'custom', label: 'Custom Range', icon: <Edit3 size={14} /> },
    { id: 'all', label: 'All Time', icon: <Globe size={14} /> }
  ];

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', zIndex: 10000,
      background: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(6px)',
      display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '16px',
      fontFamily: "'Inter', sans-serif"
    }}>
      <div style={{
        background: C.card, borderRadius: '24px', border: `1px solid ${C.border}`,
        width: '100%', maxWidth: '540px', padding: '24px', position: 'relative',
        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)'
      }}>
        {/* Close Button */}
        <button
          onClick={onClose}
          style={{ position: 'absolute', top: '20px', right: '20px', background: 'none', border: 'none', color: C.textLight, cursor: 'pointer' }}
        >
          <X size={20} />
        </button>

        {/* Header */}
        <div style={{ marginBottom: '20px' }}>
          <h3 style={{ fontSize: '20px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Download size={22} color={C.primary} /> Export Applications Report
          </h3>
          <p style={{ fontSize: '13px', color: C.textLight, margin: '4px 0 0 0' }}>
            {isSelectionMode
              ? `Download the ${selectionIdSet.size} application(s) you selected in the table.`
              : 'Download application records filtered by date period and status.'}
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {isSelectionMode && (
            <div style={{ padding: '10px 14px', borderRadius: '10px', border: `1px solid ${C.primary}`, background: `${C.primary}10`, color: C.text, fontSize: '13px', fontWeight: 700 }}>
              Exporting {selectionIdSet.size} selected application(s). Date and status filters are not applied.
            </div>
          )}

          {/* Quick Period Buttons */}
          {!isSelectionMode && (
          <div>
            <label style={{ fontSize: '12px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase', display: 'block', marginBottom: '8px' }}>
              Select Application Period
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
              {PERIOD_OPTIONS.map(item => (
                <button
                  key={item.id}
                  onClick={() => handlePeriodChange(item.id)}
                  style={{
                    padding: '9px 10px',
                    borderRadius: '10px',
                    border: `1px solid ${period === item.id ? C.primary : C.border}`,
                    background: period === item.id ? `${C.primary}15` : C.bg,
                    color: period === item.id ? C.primary : C.text,
                    fontSize: '12.5px',
                    fontWeight: period === item.id ? 800 : 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justify: 'center',
                    gap: '6px',
                    transition: 'all 0.2s ease'
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          )}

          {/* Date Pickers for Custom / Active Period */}
          {!isSelectionMode && (period === 'custom' || period === 'today' || period === 'yesterday' || period === '7days' || period === '30days' || period === 'this_month') && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', background: C.bg, padding: '12px', borderRadius: '12px', border: `1px solid ${C.border}` }}>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, display: 'block', marginBottom: '4px' }}>From Date</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => { setPeriod('custom'); setFromDate(e.target.value); }}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: '13px' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, display: 'block', marginBottom: '4px' }}>To Date</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => { setPeriod('custom'); setToDate(e.target.value); }}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: '13px' }}
                />
              </div>
            </div>
          )}

          {/* Bank Filter — select one or many banks; the file gets each bank's Remark & Final form columns */}
          <div>
            <label style={{ fontSize: '12px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span>Select Bank(s)</span>
              {isHdfcSelected && !isMultiBank ? (
                <span style={{ color: '#2563eb', fontSize: '11px', fontWeight: 900, textTransform: 'none', background: '#dbeafe', padding: '2px 8px', borderRadius: '6px' }}>
                  HDFC 33-Column Dump
                </span>
              ) : selectedBankIds.length > 0 ? (
                <span style={{ color: C.primary, fontSize: '11px', fontWeight: 900, textTransform: 'none', background: `${C.primary}15`, padding: '2px 8px', borderRadius: '6px' }}>
                  {selectedBankIds.length} bank{selectedBankIds.length > 1 ? 's' : ''} · Remark & Final form columns
                </span>
              ) : (
                <span style={{ color: C.textLight, fontSize: '11px', fontWeight: 700, textTransform: 'none' }}>
                  Standard Dump (All Banks)
                </span>
              )}
            </label>
            {isBankLocked ? (
              <div style={{ padding: '10px 14px', borderRadius: '10px', border: '1px solid #3b82f6', background: isDark ? '#1e293b' : '#f0f9ff', color: C.text, fontSize: '13px', fontWeight: 700 }}>
                HDFC Bank (fixed for your role)
              </div>
            ) : (
              <div style={{ border: `1px solid ${selectedBankIds.length ? C.primary : C.border}`, borderRadius: '10px', background: C.bg, overflow: 'hidden' }}>
                <div style={{ display: 'flex', gap: '8px', padding: '8px', borderBottom: `1px solid ${C.border}` }}>
                  <input
                    type="text"
                    value={bankSearch}
                    onChange={(e) => setBankSearch(e.target.value)}
                    placeholder="Search banks…"
                    style={{ flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: '12.5px' }}
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedBankIds([])}
                    style={{ padding: '7px 10px', borderRadius: '8px', border: `1px solid ${C.border}`, background: selectedBankIds.length === 0 ? `${C.primary}15` : C.card, color: selectedBankIds.length === 0 ? C.primary : C.text, fontSize: '12px', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}
                  >
                    All Banks
                  </button>
                </div>
                <div style={{ maxHeight: '170px', overflowY: 'auto', padding: '4px 0' }}>
                  {availableBanks
                    .filter(b => !bankSearch.trim() || `${b.name} ${b.code}`.toLowerCase().includes(bankSearch.trim().toLowerCase()))
                    .map(b => {
                      const checked = selectedBankIds.includes(b.id);
                      return (
                        <label key={`${b.id}-${b.code || b.name}`} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '7px 12px', cursor: 'pointer', fontSize: '13px', fontWeight: checked ? 800 : 600, color: C.text, background: checked ? `${C.primary}10` : 'transparent' }}>
                          <input type="checkbox" checked={checked} onChange={() => toggleBank(b.id)} />
                          <span>{b.name}{b.code ? ` (${b.code})` : ''}</span>
                        </label>
                      );
                    })}
                </div>
              </div>
            )}
          </div>

          {/* HDFC dump: optionally append the bank dump fields shown in "Form 2: Remark" */}
          {isHdfcSelected && !isMultiBank && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12.5px', fontWeight: 700, color: C.text, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeBankDumpCols}
                onChange={(e) => setIncludeBankDumpCols(e.target.checked)}
              />
              <span>Include HDFC bank dump columns ({HDFC_DUMP_FIELDS.length}, same values as Form 2: Remark)</span>
            </label>
          )}

          {/* Status Filter */}
          {!isSelectionMode && (
          <div>
            <label style={{ fontSize: '12px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase', display: 'block', marginBottom: '8px' }}>
              Application Status Filter
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: '13px', fontWeight: 700 }}
            >
              <option value="all">All Application Statuses</option>
              <option value="approved">Approved & Disbursed Only</option>
              <option value="pending">Pending & Under Review Only</option>
              <option value="rejected">Rejected & Cancelled Only</option>
            </select>
          </div>
          )}

          {/* Action Buttons */}
          <div style={{ display: 'flex', gap: '12px', marginTop: '10px' }}>
            <button
              onClick={onClose}
              style={{ flex: 1, padding: '12px', borderRadius: '12px', border: `1px solid ${C.border}`, background: 'transparent', color: C.text, fontWeight: 800, cursor: 'pointer' }}
            >
              Cancel
            </button>
            <button
              onClick={handleExportDownload}
              disabled={exporting}
              style={{
                flex: 2, padding: '12px', borderRadius: '12px', border: 'none',
                background: isHdfcSelected ? '#2563eb' : C.primary, color: '#fff', fontWeight: 900, fontSize: '14px',
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                boxShadow: isHdfcSelected ? '0 4px 14px rgba(37, 99, 235, 0.4)' : `0 4px 14px ${C.primary}40`
              }}
            >
              <Download size={16} /> {
                exporting
                  ? 'Generating CSV...'
                  : isMultiBank
                    ? `Download ${selectedBankIds.length} Banks CSV`
                  : isHdfcSelected
                    ? (includeBankDumpCols
                      ? `Download HDFC Dump CSV (33 Cols + ${HDFC_DUMP_FIELDS.length} Bank Dump Cols)`
                      : 'Download HDFC Dump CSV (33 Cols)')
                    : bankFilter !== 'all'
                      ? `Download ${selectedBankObj?.name || bankFilter.toUpperCase()} CSV`
                      : isSelectionMode
                        ? `Download ${selectionIdSet.size} Selected CSV`
                        : 'Download CSV Report'
              }
            </button>
          </div>

          {/* Export Limit Safety Notice */}
          <div style={{ textAlign: 'center', marginTop: '6px', fontSize: '11px', color: C.textLight, lineHeight: '1.4' }}>
            <span>ℹ️ Exports are safely capped at 10,000 records per file. Narrow the date range if your dataset exceeds 10,000 applications.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
