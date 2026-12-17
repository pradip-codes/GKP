import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, TextInput,
  ActivityIndicator, Alert, Clipboard, Modal, RefreshControl, Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { canExportData } from '../../utils/subAdminUtils';
import { typography } from '../../theme/typography';

// ─────────────────────────────────────────────────────────────────────────────
// Super Admin palette — mirrors website frontend/src/contexts/ThemeContext.jsx
// (LIGHT / DARK tokens) so this page matches the super admin panel theme exactly.
// ─────────────────────────────────────────────────────────────────────────────
const getSAColors = (isDark: boolean) => ({
  bg: isDark ? '#0F172A' : '#F8FAFC',
  bgSecondary: isDark ? '#1E293B' : '#EFF6FF',
  card: isDark ? '#1E293B' : '#FFFFFF',
  text: isDark ? '#F1F5F9' : '#101828',
  textMid: isDark ? '#CBD5E1' : '#475569',
  textLight: isDark ? '#94A3B8' : '#64748B',
  primary: '#008A60',
  primaryDark: '#008A60',
  primaryLight: '#008A60',
  green: isDark ? '#10B981' : '#008A60',
  successSoft: isDark ? 'rgba(16,185,129,0.15)' : '#DDF8EA',
  red: isDark ? '#F87171' : '#F04444',
  errorSoft: isDark ? 'rgba(248,113,113,0.15)' : '#FEE2E2',
  amber: isDark ? '#FBBF24' : '#F59E0B',
  amberSoft: isDark ? 'rgba(245,158,11,0.15)' : '#FEF3C7',
  blue: isDark ? '#008A60' : '#008A60',
  blueSoft: isDark ? 'rgba(96,165,250,0.15)' : '#EAF2FF',
  cyan: isDark ? '#22D3EE' : '#0891B2',
  cyanSoft: isDark ? 'rgba(34,211,238,0.15)' : '#CFFAFE',
  border: isDark ? '#334155' : '#E2E8F0',
  borderLight: isDark ? '#334155' : '#F1F5F9',
  inputBg: isDark ? '#0F172A' : '#FFFFFF',
  overlay: 'rgba(3,10,8,0.65)',
});

type SAColors = ReturnType<typeof getSAColors>;

const CATEGORIES = [
  { id: 'credit_card', label: 'Credit Card' },
  { id: 'personal_loan', label: 'Personal Loan' },
  { id: 'business_loan', label: 'Business Loan' },
  { id: 'home_loan', label: 'Home Loan' },
  { id: 'car_loan', label: 'Car Loan' },
  { id: 'bike_loan', label: 'Bike Loan' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'demat', label: 'Demat Account' },
  { id: 'savings_account', label: 'Savings Account' },
  { id: 'travel', label: 'Travel' },
  { id: 'utility', label: 'Utility Services' },
  { id: 'recharge', label: 'Recharge' },
  { id: 'bill_payment', label: 'Bill Payment' },
  { id: 'gold_loan', label: 'Gold Loan' },
  { id: 'education_loan', label: 'Education Loan' },
  { id: 'mutual_funds', label: 'Mutual Funds' },
  { id: 'fd_rd', label: 'FD/RD' },
];

interface ProductLink {
  id: string;
  name: string;
  category?: string;
  bank_id?: string;
  bank_name?: string;
  is_active?: boolean;
  public_url?: string;
  partner_url?: string;
  tracking_enabled?: boolean;
  button_text?: string;
  redirect_type?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  priority?: number;
  updated_by?: string;
  last_updated_at?: string;
}

interface Bank {
  id: string;
  name: string;
  short_code?: string;
  logo_url?: string;
  logo?: string;
  products_count?: number;
  direct_process_url?: string;
  direct_process_enabled?: boolean;
  dsa_code?: string;
  channel_code?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  direct_process_notes?: string;
}

interface AssignedLink {
  id: string;
  employee_id?: string;
  employee_name?: string;
  emp_code?: string;
  employee_mobile?: string;
  product_name?: string;
  product_category?: string;
  bank_name?: string;
  employee_referral_url?: string;
  incentive_amount?: number;
  status?: string;
  assigned_by_name?: string;
  updated_at?: string;
  created_at?: string;
}

interface Employee {
  id: string;
  full_name?: string;
  employee_id?: string;
  designation?: string;
  mobile_number?: string;
}

type TabKey = 'global' | 'bank_direct_links' | 'employee_links';

export default function ProductLinksScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const canExport = canExportData(user);
  const { isDark } = useTheme();
  const C = useMemo(() => getSAColors(isDark), [isDark]);
  const styles = useMemo(() => createStyles(C), [C]);

  const [activeTab, setActiveTab] = useState<TabKey>('global');
  const [globalPage, setGlobalPage] = useState(1);
  const [globalPageSize, setGlobalPageSize] = useState<number | 'ALL'>(15);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' as 'success' | 'error' });

  // Global product links state
  const [products, setProducts] = useState<ProductLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [bankFilter, setBankFilter] = useState('');

  // Banks (shared across tabs)
  const [banks, setBanks] = useState<Bank[]>([]);

  // Edit / duplicate modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<ProductLink | null>(null);
  const [reason, setReason] = useState('Link configuration updated');
  const [isDuplicate, setIsDuplicate] = useState(false);
  const [form, setForm] = useState<Partial<ProductLink>>({});
  const [actionLoading, setActionLoading] = useState(false);

  // History modal state
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyList, setHistoryList] = useState<any[]>([]);
  const [historyProductName, setHistoryProductName] = useState('');

  // Bank direct process links state
  const [bankSearchQuery, setBankSearchQuery] = useState('');
  const [bankFilterStatus, setBankFilterStatus] = useState<'all' | 'configured' | 'missing' | 'enabled' | 'disabled'>('all');
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [editingBank, setEditingBank] = useState<Bank | null>(null);
  const [bankForm, setBankForm] = useState({
    bank_id: '',
    direct_process_url: '',
    direct_process_enabled: true,
    dsa_code: '',
    channel_code: '',
    utm_source: 'gharkapaisa',
    utm_medium: 'direct_bank',
    utm_campaign: '',
    direct_process_notes: '',
  });

  // Employee custom links state
  const [assignedLinks, setAssignedLinks] = useState<AssignedLink[]>([]);
  const [empLinksLoading, setEmpLinksLoading] = useState(false);
  const [empSearchQuery, setEmpSearchQuery] = useState('');
  const [empBankFilterVal, setEmpBankFilterVal] = useState('');
  const [viewEmpCardsModal, setViewEmpCardsModal] = useState<{ open: boolean; employee: any | null }>({ open: false, employee: null });

  // Assign modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [selectAllEmps, setSelectAllEmps] = useState(false);
  const [selectedBankId, setSelectedBankId] = useState('');
  const [availableProducts, setAvailableProducts] = useState<ProductLink[]>([]);
  const [selectedProdIds, setSelectedProdIds] = useState<string[]>([]);
  const [selectAllProds, setSelectAllProds] = useState(false);
  const [customUrl, setCustomUrl] = useState('');
  const [incentiveAmount, setIncentiveAmount] = useState('500');
  const [assignError, setAssignError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Generic picker modal
  const [picker, setPicker] = useState<{
    visible: boolean;
    title: string;
    options: { label: string; value: string }[];
    value: string;
    onSelect: (v: string) => void;
  }>({ visible: false, title: '', options: [], value: '', onSelect: () => {} });

  const openPicker = (title: string, options: { label: string; value: string }[], value: string, onSelect: (v: string) => void) => {
    setPicker({ visible: true, title, options, value, onSelect });
  };

  const triggerToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: '', type: 'success' }), 2600);
  };

  const handleCopy = (text?: string) => {
    if (!text) return;
    Clipboard.setString(text);
    triggerToast('Copied to clipboard!');
  };

  // ── Data loaders ────────────────────────────────────────────────────────────
  const fetchBanksOnly = useCallback(async () => {
    try {
      const res = await apiClient.get('/banks', { params: { limit: 250, status: 'all' } });
      if (res.data?.success) {
        const list = Array.isArray(res.data.data) ? res.data.data : res.data.data?.data || [];
        setBanks(list);
      }
    } catch (err) {
      console.error('Failed to load banks:', err);
    }
  }, []);

  const fetchData = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const [linksRes, banksRes] = await Promise.all([
        apiClient.get('/products/links', {
          params: {
            search: search.trim() || undefined,
            category: categoryFilter || undefined,
            bank_id: bankFilter || undefined,
            page: 1,
            limit: 200,
          },
        }),
        apiClient.get('/banks', { params: { limit: 250, status: 'all' } }),
      ]);
      if (linksRes.data?.success) {
        setProducts(linksRes.data.data?.data || []);
      }
      if (banksRes.data?.success) {
        const bankList = Array.isArray(banksRes.data.data) ? banksRes.data.data : banksRes.data.data?.data || [];
        setBanks(bankList);
      }
      setErrorMsg('');
    } catch (err) {
      console.error(err);
      setErrorMsg('Failed to fetch product links list.');
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, bankFilter]);

  const fetchAssignedEmployeeLinks = useCallback(async () => {
    setEmpLinksLoading(true);
    try {
      const res = await apiClient.get('/employees/assigned-product-links', {
        params: {
          search: empSearchQuery.trim() || undefined,
          bank_id: empBankFilterVal || undefined,
        },
      });
      if (res.data?.success) setAssignedLinks(res.data.data || []);
    } catch (err) {
      console.error('Failed to load assigned employee links:', err);
    } finally {
      setEmpLinksLoading(false);
    }
  }, [empSearchQuery, empBankFilterVal]);

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeTab === 'employee_links') fetchAssignedEmployeeLinks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const onRefresh = async () => {
    setRefreshing(true);
    if (activeTab === 'employee_links') await fetchAssignedEmployeeLinks();
    else await fetchData({ silent: true });
    setRefreshing(false);
  };

  const groupedAssignedLinks = useMemo(() => {
    const map = new Map<string, any>();
    (assignedLinks || []).forEach((link) => {
      const empId = link.employee_id || link.emp_code || link.employee_name || link.id;
      if (!map.has(empId)) {
        map.set(empId, {
          employee_id: link.employee_id,
          employee_name: link.employee_name,
          emp_code: link.emp_code,
          employee_mobile: link.employee_mobile,
          assigned_by_name: link.assigned_by_name,
          updated_at: link.updated_at || link.created_at,
          links: [],
        });
      }
      map.get(empId).links.push(link);
    });
    return Array.from(map.values());
  }, [assignedLinks]);

  // ── Global link actions ─────────────────────────────────────────────────────
  const openEditModal = (product: ProductLink) => {
    setSelectedProduct(product);
    setIsDuplicate(false);
    setReason('Link configuration updated');
    setForm({
      public_url: product.public_url || '',
      partner_url: product.partner_url || '',
      tracking_enabled: product.tracking_enabled ?? true,
      button_text: product.button_text || 'Apply Now',
      redirect_type: product.redirect_type || 'new_tab',
      utm_source: product.utm_source || '',
      utm_medium: product.utm_medium || 'affiliate',
      utm_campaign: product.utm_campaign || '',
      priority: product.priority || 0,
    });
    setModalOpen(true);
  };

  const handleDuplicate = (product: ProductLink) => {
    Alert.alert(
      'Duplicate Link Settings',
      `Duplicate link configuration from "${product.name}"? You will pick a target product next.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          onPress: () => {
            setSelectedProduct({ ...product, id: '' });
            setIsDuplicate(true);
            setReason(`Configuration duplicated from ${product.name}`);
            setForm({
              public_url: product.public_url || '',
              partner_url: product.partner_url || '',
              tracking_enabled: product.tracking_enabled ?? true,
              button_text: product.button_text || 'Apply Now',
              redirect_type: product.redirect_type || 'new_tab',
              utm_source: product.utm_source || '',
              utm_medium: product.utm_medium || 'affiliate',
              utm_campaign: product.utm_campaign || '',
              priority: product.priority || 0,
            });
            setModalOpen(true);
          },
        },
      ]
    );
  };

  const handleSave = async () => {
    if (!selectedProduct?.id) {
      Alert.alert('Select Product', 'Please select a target product for the duplicated settings.');
      return;
    }
    setActionLoading(true);
    try {
      const res = await apiClient.put(`/products/link/${selectedProduct.id}`, { ...form, reason });
      if (res.data?.success) {
        triggerToast('Product link updated successfully!');
        setModalOpen(false);
        fetchData({ silent: true });
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to save product link settings');
    } finally {
      setActionLoading(false);
    }
  };

  const handleStatusToggle = (product: ProductLink) => {
    const enable = !product.tracking_enabled;
    Alert.alert(
      'Confirm',
      `Are you sure you want to ${enable ? 'enable' : 'disable'} tracking for ${product.name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: enable ? 'Enable' : 'Disable',
          onPress: async () => {
            setActionLoading(true);
            try {
              const res = await apiClient.put(`/products/link/${product.id}`, {
                public_url: product.public_url,
                partner_url: product.partner_url,
                tracking_enabled: enable,
                reason: `${enable ? 'Enabled' : 'Disabled'} tracking`,
              });
              if (res.data?.success) {
                triggerToast(`Tracking ${enable ? 'enabled' : 'disabled'} successfully!`);
                fetchData({ silent: true });
              }
            } catch (err) {
              Alert.alert('Error', 'Failed to toggle tracking status.');
            } finally {
              setActionLoading(false);
            }
          },
        },
      ]
    );
  };

  const openHistory = async (product: ProductLink) => {
    try {
      const res = await apiClient.get(`/products/link/${product.id}`);
      if (res.data?.success) {
        setHistoryList(res.data.data.history || []);
        setHistoryProductName(product.name);
        setHistoryModalOpen(true);
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to load change history.');
    }
  };

  // ── Bank direct process actions ─────────────────────────────────────────────
  const configuredBankCount = useMemo(
    () => (banks || []).filter((b) => b.direct_process_url && String(b.direct_process_url).trim().length > 0).length,
    [banks]
  );

  const filteredBankLinks = useMemo(() => {
    let list = banks || [];
    if (bankSearchQuery.trim()) {
      const q = bankSearchQuery.trim().toLowerCase();
      list = list.filter(
        (b) =>
          (b.name && b.name.toLowerCase().includes(q)) ||
          (b.short_code && b.short_code.toLowerCase().includes(q)) ||
          (b.dsa_code && b.dsa_code.toLowerCase().includes(q)) ||
          (b.direct_process_url && b.direct_process_url.toLowerCase().includes(q))
      );
    }
    if (bankFilterStatus === 'configured') list = list.filter((b) => b.direct_process_url && String(b.direct_process_url).trim().length > 0);
    else if (bankFilterStatus === 'missing') list = list.filter((b) => !b.direct_process_url || String(b.direct_process_url).trim().length === 0);
    else if (bankFilterStatus === 'enabled') list = list.filter((b) => b.direct_process_enabled !== false);
    else if (bankFilterStatus === 'disabled') list = list.filter((b) => b.direct_process_enabled === false);
    return list;
  }, [banks, bankSearchQuery, bankFilterStatus]);

  const buildFullBankUrl = (bank: Bank) => {
    if (!bank?.direct_process_url) return '';
    try {
      const raw = bank.direct_process_url.trim();
      const hasProtocol = raw.startsWith('http://') || raw.startsWith('https://');
      const urlObj = new URL(hasProtocol ? raw : `https://${raw}`);
      if (bank.utm_source && !urlObj.searchParams.has('utm_source')) urlObj.searchParams.set('utm_source', bank.utm_source);
      if (bank.utm_medium && !urlObj.searchParams.has('utm_medium')) urlObj.searchParams.set('utm_medium', bank.utm_medium);
      if (bank.utm_campaign && !urlObj.searchParams.has('utm_campaign')) urlObj.searchParams.set('utm_campaign', bank.utm_campaign);
      if (bank.dsa_code && !urlObj.searchParams.has('dsa_code')) urlObj.searchParams.set('dsa_code', bank.dsa_code);
      return urlObj.toString();
    } catch (err) {
      return bank.direct_process_url;
    }
  };

  const openBankEditModal = (bank: Bank | null) => {
    setEditingBank(bank);
    setBankForm({
      bank_id: bank?.id || (banks.length > 0 ? banks[0].id : ''),
      direct_process_url: bank?.direct_process_url || '',
      direct_process_enabled: bank?.direct_process_enabled ?? true,
      dsa_code: bank?.dsa_code || '',
      channel_code: bank?.channel_code || '',
      utm_source: bank?.utm_source || 'gharkapaisa',
      utm_medium: bank?.utm_medium || 'direct_bank',
      utm_campaign: bank?.utm_campaign || '',
      direct_process_notes: bank?.direct_process_notes || '',
    });
    setBankModalOpen(true);
  };

  const handleSaveBankDirectLink = async () => {
    const targetBankId = editingBank?.id || bankForm.bank_id;
    if (!targetBankId) {
      Alert.alert('Select Bank', 'Please select a bank to configure.');
      return;
    }
    setActionLoading(true);
    try {
      const res = await apiClient.put(`/banks/${targetBankId}/direct-link`, {
        direct_process_url: bankForm.direct_process_url.trim(),
        direct_process_enabled: bankForm.direct_process_enabled,
        dsa_code: bankForm.dsa_code.trim(),
        channel_code: bankForm.channel_code.trim(),
        utm_source: bankForm.utm_source.trim(),
        utm_medium: bankForm.utm_medium.trim(),
        utm_campaign: bankForm.utm_campaign.trim(),
        direct_process_notes: bankForm.direct_process_notes.trim(),
      });
      if (res.data?.success) {
        triggerToast('Bank direct process link saved successfully!');
        setBankModalOpen(false);
        fetchBanksOnly();
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to update bank direct process link.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleBankDirectProcess = async (bank: Bank) => {
    const nextState = !bank.direct_process_enabled;
    setBanks((prev) => prev.map((b) => (b.id === bank.id ? { ...b, direct_process_enabled: nextState } : b)));
    try {
      const res = await apiClient.put(`/banks/${bank.id}/direct-link`, { direct_process_enabled: nextState });
      if (res.data?.success) triggerToast(`Direct process for ${bank.name} ${nextState ? 'enabled' : 'disabled'}!`);
    } catch (err) {
      setBanks((prev) => prev.map((b) => (b.id === bank.id ? { ...b, direct_process_enabled: !nextState } : b)));
      Alert.alert('Error', 'Failed to toggle direct process status.');
    }
  };

  const handleClearBankDirectLink = (bank: Bank) => {
    Alert.alert('Clear Direct Link', `Remove the direct process link for ${bank.name}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await apiClient.put(`/banks/${bank.id}/direct-link`, {
              direct_process_url: '',
              dsa_code: '',
              channel_code: '',
              direct_process_notes: '',
            });
            if (res.data?.success) {
              triggerToast(`Direct process link cleared for ${bank.name}!`);
              fetchBanksOnly();
            }
          } catch (err) {
            Alert.alert('Error', 'Failed to clear bank direct process link.');
          }
        },
      },
    ]);
  };

  // ── Employee links actions ──────────────────────────────────────────────────
  const handleDeleteAssignedLink = (id: string, empName?: string, prodName?: string) => {
    Alert.alert('Unassign Link', `Unassign custom bank link for ${empName || 'employee'} (${prodName || 'product'})?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unassign',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await apiClient.delete(`/employees/assigned-product-links/${id}`);
            if (res.data?.success) {
              triggerToast('Employee custom bank link unassigned successfully!');
              fetchAssignedEmployeeLinks();
              setViewEmpCardsModal((prev) => {
                if (!prev.open || !prev.employee) return prev;
                const updatedLinks = (prev.employee.links || []).filter((l: any) => l.id !== id);
                if (updatedLinks.length === 0) return { open: false, employee: null };
                return { ...prev, employee: { ...prev.employee, links: updatedLinks } };
              });
            }
          } catch (err: any) {
            Alert.alert('Error', err.response?.data?.message || 'Failed to unassign product link.');
          }
        },
      },
    ]);
  };

  // Assign modal helpers
  const fetchEmployees = async () => {
    setLoadingEmployees(true);
    try {
      const res = await apiClient.get('/employees', { params: { limit: 500 } });
      if (res.data?.success) setEmployees(res.data.data || []);
    } catch (err) {
      console.error('Failed to load employees for assignment:', err);
    } finally {
      setLoadingEmployees(false);
    }
  };

  const openAssignModal = () => {
    setSelectedEmpIds([]);
    setSelectAllEmps(false);
    setEmpSearch('');
    setSelectedBankId('');
    setSelectedProdIds([]);
    setSelectAllProds(false);
    setCustomUrl('');
    setIncentiveAmount('500');
    setAssignError('');
    setAssignModalOpen(true);
    fetchEmployees();
  };

  // Filter available products when bank selection changes (mirrors website logic)
  useEffect(() => {
    if (selectedBankId) {
      const selectedBankObj = banks.find((b) => String(b.id) === String(selectedBankId));
      const selectedBankName = String(selectedBankObj?.name || '').toLowerCase().trim();
      const filtered = (products || []).filter((p) => {
        const pBankId = String(p.bank_id || '').trim();
        const pBankName = String(p.bank_name || '').toLowerCase().trim();
        const pProdName = String(p.name || '').toLowerCase().trim();
        const isSelTata = selectedBankName.includes('tata');
        const isPTata = pBankName.includes('tata') || pProdName.includes('tata');
        if (isSelTata !== isPTata) return false;
        if (pBankId && pBankId === String(selectedBankId).trim()) return true;
        if (selectedBankName && pBankName) {
          const cleanSel = selectedBankName.replace(/bank/gi, '').trim();
          const cleanP = pBankName.replace(/bank/gi, '').trim();
          if (cleanSel && cleanP && (cleanP.includes(cleanSel) || cleanSel.includes(cleanP))) return true;
        }
        return false;
      });
      setAvailableProducts(filtered);
    } else {
      setAvailableProducts(products || []);
    }
    setSelectedProdIds([]);
    setSelectAllProds(false);
  }, [selectedBankId, products, banks]);

  const filteredEmployeesList = useMemo(
    () =>
      (employees || []).filter((e) => {
        if (!empSearch.trim()) return true;
        const q = empSearch.toLowerCase().trim();
        return (
          e.full_name?.toLowerCase().includes(q) ||
          e.employee_id?.toLowerCase().includes(q) ||
          e.mobile_number?.includes(q)
        );
      }),
    [employees, empSearch]
  );

  const handleSubmitAssign = async () => {
    setAssignError('');
    if (selectedEmpIds.length === 0) return setAssignError('Please select at least one employee');
    if (selectedProdIds.length === 0) return setAssignError('Please select at least one product');
    if (!customUrl.trim()) return setAssignError('Please enter the custom bank referral link URL');

    setSubmitting(true);
    try {
      const payload = {
        employee_ids: selectAllEmps && selectedEmpIds.length === employees.length ? 'ALL' : selectedEmpIds,
        bank_id: selectedBankId || undefined,
        product_ids: selectedProdIds,
        custom_bank_url: customUrl.trim(),
        incentive_amount: parseFloat(incentiveAmount) || 0,
        status: 'ACTIVE',
      };
      const res = await apiClient.post('/employees/assign-custom-product-links', payload);
      if (res.data?.success) {
        triggerToast(res.data.message || 'Custom bank links assigned successfully!');
        setAssignModalOpen(false);
        fetchAssignedEmployeeLinks();
      } else {
        setAssignError(res.data?.message || 'Failed to assign custom product links.');
      }
    } catch (err: any) {
      setAssignError(err.response?.data?.message || 'Failed to assign product links.');
    } finally {
      setSubmitting(false);
    }
  };

  // ── Export ──────────────────────────────────────────────────────────────────
  const escapeCsv = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  const exportCSV = async () => {
    try {
      let filename = 'Global_Product_Links_Export.csv';
      let headers: string[] = [];
      let rows: any[][] = [];

      if (activeTab === 'bank_direct_links') {
        filename = 'Bank_Direct_Process_Links_Export.csv';
        headers = ['Bank Name', 'Short Code', 'Direct Process Status', 'Direct Process URL', 'DSA Code', 'Channel Code', 'UTM Source', 'UTM Medium', 'UTM Campaign', 'Total Products', 'Notes'];
        rows = (filteredBankLinks || []).map((b) => [
          b.name, b.short_code, b.direct_process_enabled !== false ? 'Enabled' : 'Disabled',
          buildFullBankUrl(b) || b.direct_process_url || 'Not Set', b.dsa_code, b.channel_code,
          b.utm_source, b.utm_medium, b.utm_campaign, b.products_count || 0, b.direct_process_notes,
        ]);
      } else if (activeTab === 'employee_links') {
        filename = 'Employee_Custom_Bank_Links_Export.csv';
        headers = ['Employee Name', 'Employee Code', 'Employee Mobile', 'Product Name', 'Category', 'Bank Partner', 'Assigned Custom Bank URL', 'Incentive Amount', 'Status', 'Assigned By', 'Assigned Date'];
        rows = (assignedLinks || []).map((l) => [
          l.employee_name, l.emp_code, l.employee_mobile, l.product_name,
          (l.product_category || '').replace(/_/g, ' '), l.bank_name, l.employee_referral_url,
          `₹${l.incentive_amount || 0}`, l.status || 'ACTIVE', l.assigned_by_name || 'Super Admin',
          l.updated_at ? new Date(l.updated_at).toLocaleDateString() : '',
        ]);
      } else {
        headers = ['Product Name', 'Category', 'Bank Partner', 'Public URL', 'Partner URL', 'Tracking Status', 'Priority'];
        rows = (products || []).map((p) => [
          p.name, (p.category || '').replace(/_/g, ' '), p.bank_name, p.public_url, p.partner_url,
          p.tracking_enabled ? 'Active' : 'Disabled', p.priority || 0,
        ]);
      }

      const csv = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
      const uri = `${(FileSystem as any).cacheDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(uri, '\ufeff' + csv, { encoding: (FileSystem as any).EncodingType?.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: 'Export Product & Bank Links' });
      } else {
        Alert.alert('Exported', `Saved to ${uri}`);
      }
    } catch (err: any) {
      Alert.alert('Export Failed', err.message || 'Could not export links');
    }
  };

  // ── Derived helpers ─────────────────────────────────────────────────────────
  const loadingForTab = activeTab === 'employee_links' ? empLinksLoading : loading;

  const categoryOptions = [{ label: 'All Categories', value: '' }, ...CATEGORIES.map((c) => ({ label: c.label, value: c.id }))];
  const bankOptions = [{ label: 'All Banks', value: '' }, ...banks.map((b) => ({ label: b.name, value: b.id }))];
  const bankFilterOptions = [{ label: 'All Banks', value: '' }, ...banks.map((b) => ({ label: b.name, value: b.id }))];

  const bankStatusOptions = [
    { key: 'all', label: `All (${banks.length})` },
    { key: 'configured', label: `Configured (${configuredBankCount})` },
    { key: 'missing', label: `Missing (${Math.max(0, banks.length - configuredBankCount)})` },
    { key: 'enabled', label: 'Enabled' },
    { key: 'disabled', label: 'Disabled' },
  ];

  const assignBankOptions = [{ label: '-- All Banks / Filter Products --', value: '' }, ...banks.map((b) => ({ label: b.name, value: b.id }))];

  return (
    <View style={styles.container}>
      {/* Toast */}
      {toast.show && (
        <View style={[styles.toast, { backgroundColor: toast.type === 'success' ? C.green : C.red }]}>
          <Ionicons name={toast.type === 'success' ? 'checkmark-circle' : 'close-circle'} size={16} color="#fff" />
          <Text style={styles.toastText}>{toast.message}</Text>
        </View>
      )}

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} />}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TouchableOpacity onPress={() => router.back()} style={{ padding: 4 }}>
              <Ionicons name="chevron-back" size={24} color={C.text} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>Product & Bank Link Management</Text>
              <Text style={styles.headerSubtitle}>
                Manage global product links, bank direct process links, and employee referral links
              </Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            {activeTab === 'bank_direct_links' && (
              <>
                <TouchableOpacity style={styles.primaryBtn} onPress={() => openBankEditModal(null)}>
                  <Ionicons name="add" size={16} color="#fff" />
                  <Text style={styles.primaryBtnText}>Configure Bank Direct Link</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.outlineBtn} onPress={fetchBanksOnly}>
                  <Ionicons name="refresh" size={15} color={C.primary} />
                  <Text style={styles.outlineBtnText}>Refresh</Text>
                </TouchableOpacity>
              </>
            )}
            {activeTab === 'employee_links' && (
              <TouchableOpacity style={styles.primaryBtn} onPress={openAssignModal}>
                <Ionicons name="add" size={16} color="#fff" />
                <Text style={styles.primaryBtnText}>Assign Bank Link to Employee(s)</Text>
              </TouchableOpacity>
            )}
            {canExport && (
              <TouchableOpacity style={styles.outlineBtn} onPress={exportCSV}>
                <Ionicons name="download-outline" size={15} color={C.primary} />
                <Text style={styles.outlineBtnText}>Export CSV</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsRow}>
          <TabButton
            label="Global Product Links"
            active={activeTab === 'global'}
            onPress={() => setActiveTab('global')}
            C={C}
            styles={styles}
          />
          <TabButton
            label="Bank Direct Process Links"
            badge={`${configuredBankCount} / ${banks.length}`}
            active={activeTab === 'bank_direct_links'}
            onPress={() => setActiveTab('bank_direct_links')}
            C={C}
            styles={styles}
          />
          <TabButton
            label="Employee Custom Bank Links"
            badge={`${groupedAssignedLinks.length}`}
            active={activeTab === 'employee_links'}
            onPress={() => setActiveTab('employee_links')}
            C={C}
            styles={styles}
          />
        </ScrollView>

        {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

        {/* ─────────────── GLOBAL PRODUCT LINKS ─────────────── */}
        {activeTab === 'global' && (
          <View>
            {/* Filters */}
            <View style={styles.card}>
              <Text style={styles.inputLabel}>Search Products</Text>
              <TextInput
                style={styles.input}
                placeholder="Search name or bank..."
                placeholderTextColor={C.textLight}
                value={search}
                onChangeText={setSearch}
              />

              <View style={styles.row2}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.inputLabel}>Category</Text>
                  <TouchableOpacity
                    style={styles.selectField}
                    onPress={() =>
                      openPicker(
                        'Select Category',
                        categoryOptions,
                        categoryFilter,
                        (v) => setCategoryFilter(v)
                      )
                    }
                  >
                    <Text style={styles.selectFieldText} numberOfLines={1}>
                      {CATEGORIES.find((c) => c.id === categoryFilter)?.label || 'All Categories'}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color={C.textLight} />
                  </TouchableOpacity>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Bank Partner</Text>
                  <TouchableOpacity
                    style={styles.selectField}
                    onPress={() => openPicker('Select Bank', bankOptions, bankFilter, (v) => setBankFilter(v))}
                  >
                    <Text style={styles.selectFieldText} numberOfLines={1}>
                      {banks.find((b) => String(b.id) === String(bankFilter))?.name || 'All Banks'}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color={C.textLight} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.filterActions}>
                <TouchableOpacity style={styles.primaryBtnFlex} onPress={() => fetchData()}>
                  <Ionicons name="search" size={15} color="#fff" />
                  <Text style={styles.primaryBtnText}>Search</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.outlineBtnFlex}
                  onPress={() => {
                    setSearch('');
                    setCategoryFilter('');
                    setBankFilter('');
                  }}
                >
                  <Text style={styles.outlineBtnText}>Reset</Text>
                </TouchableOpacity>
              </View>
            </View>

            {loading ? (
              <LoadingCard label="Loading dynamic product links..." C={C} styles={styles} />
            ) : products.length === 0 ? (
              <EmptyCard
                title="No link configurations found"
                subtitle="Configure a product link by editing a product or adjust filter settings."
                C={C}
                styles={styles}
              />
            ) : (() => {
              const totalProds = products.length;
              const effSize = globalPageSize === 'ALL' ? Math.max(totalProds, 1) : globalPageSize;
              const totalPages = Math.max(1, Math.ceil(totalProds / effSize));
              const safePage = Math.min(globalPage, totalPages);
              const pagedProducts = globalPageSize === 'ALL'
                ? products
                : products.slice((safePage - 1) * effSize, safePage * effSize);

              return (
              <>
              {pagedProducts.map((p) => {
                return (
                  <View key={p.id} style={styles.card}>
                    <View style={styles.cardHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>{p.name}</Text>
                        <Text style={styles.cardSubtitle}>
                          {(p.category || '').replace(/_/g, ' ')} • {p.bank_name || '—'}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statusPill,
                          { backgroundColor: p.tracking_enabled ? C.successSoft : C.errorSoft },
                        ]}
                      >
                        <Text style={[styles.statusPillText, { color: p.tracking_enabled ? C.green : C.red }]}>
                          {p.tracking_enabled ? 'Tracking Active' : 'Tracking Disabled'}
                        </Text>
                      </View>
                    </View>

                    {/* Dynamic URLs */}
                    <View style={styles.urlBlock}>
                      <UrlRow label="Public" tagColor={C.green} tagBg={C.successSoft} url={p.public_url} onCopy={handleCopy} C={C} />
                      <UrlRow label="Partner" tagColor={C.primary} tagBg={`${C.primary}22`} url={p.partner_url} onCopy={handleCopy} C={C} />
                    </View>

                    <View style={styles.metaRow}>
                      <Text style={styles.metaText}>
                        Priority: <Text style={styles.metaStrong}>{p.priority ?? 0}</Text>
                      </Text>
                      <Text style={styles.metaText}>
                        Updated: <Text style={styles.metaStrong}>{p.updated_by || 'System Default'}</Text>
                      </Text>
                    </View>

                    <View style={styles.actionRow}>
                      <TouchableOpacity style={styles.smallBtn} onPress={() => openEditModal(p)}>
                        <Ionicons name="create-outline" size={14} color={C.text} />
                        <Text style={styles.smallBtnText}>Edit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.smallBtn, { borderColor: `${p.tracking_enabled ? C.red : C.green}55` }]}
                        onPress={() => handleStatusToggle(p)}
                      >
                        <Ionicons
                          name={p.tracking_enabled ? 'ban-outline' : 'checkmark-circle-outline'}
                          size={14}
                          color={p.tracking_enabled ? C.red : C.green}
                        />
                        <Text style={[styles.smallBtnText, { color: p.tracking_enabled ? C.red : C.green }]}>
                          {p.tracking_enabled ? 'Disable' : 'Enable'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.smallBtn} onPress={() => openHistory(p)}>
                        <Ionicons name="time-outline" size={14} color={C.text} />
                        <Text style={styles.smallBtnText}>History</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.smallBtn} onPress={() => handleDuplicate(p)}>
                        <Ionicons name="copy-outline" size={14} color={C.text} />
                        <Text style={styles.smallBtnText}>Duplicate</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}

              {/* Pagination */}
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingHorizontal: 14, paddingVertical: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: C.textLight }}>Show:</Text>
                  {([10, 15, 25, 50, 'ALL'] as const).map((n) => (
                    <TouchableOpacity
                      key={String(n)}
                      onPress={() => { setGlobalPageSize(n); setGlobalPage(1); }}
                      style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: globalPageSize === n ? C.primary : C.card, borderWidth: 1, borderColor: globalPageSize === n ? C.primary : C.border }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: globalPageSize === n ? '#fff' : C.text }}>{n === 'ALL' ? 'All' : n}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={{ fontSize: 12, fontWeight: '700', color: C.text }}>Page {safePage} of {totalPages} • {totalProds} links</Text>
                {globalPageSize !== 'ALL' && totalPages > 1 && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      disabled={safePage <= 1}
                      onPress={() => setGlobalPage((p) => Math.max(1, p - 1))}
                      style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: safePage <= 1 ? C.border : C.primary }}
                    >
                      <Text style={{ color: safePage <= 1 ? C.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Previous</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={safePage >= totalPages}
                      onPress={() => setGlobalPage((p) => Math.min(totalPages, p + 1))}
                      style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: safePage >= totalPages ? C.border : C.primary }}
                    >
                      <Text style={{ color: safePage >= totalPages ? C.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
              </>
              );
            })()}
          </View>
        )}

        {/* ─────────────── BANK DIRECT PROCESS LINKS ─────────────── */}
        {activeTab === 'bank_direct_links' && (
          <View>
            {/* KPI cards */}
            <View style={styles.kpiGrid}>
              <KpiCard label="Total Partner Banks" value={banks.length} icon="business" color={C.primary} bg={`${C.primary}22`} borderColor={C.primary} C={C} styles={styles} />
              <KpiCard label="Direct Link Configured" value={configuredBankCount} icon="checkmark-circle" color={C.green} bg={C.successSoft} borderColor={C.green} C={C} styles={styles} />
              <KpiCard label="Missing Direct Link" value={Math.max(0, banks.length - configuredBankCount)} icon="link-outline" color={C.amber} bg={C.amberSoft} borderColor={C.amber} C={C} styles={styles} />
              <KpiCard
                label="Direct Apply Enabled"
                value={banks.filter((b) => b.direct_process_enabled !== false && b.direct_process_url).length}
                icon="link"
                color={C.cyan}
                bg={C.cyanSoft}
                borderColor={C.cyan}
                C={C}
                styles={styles}
              />
            </View>

            {/* Search & filter */}
            <View style={styles.card}>
              <TextInput
                style={styles.input}
                placeholder="Search bank name, code (HDFC, SBI, TATA), DSA code..."
                placeholderTextColor={C.textLight}
                value={bankSearchQuery}
                onChangeText={setBankSearchQuery}
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {bankStatusOptions.map((opt) => {
                  const active = bankFilterStatus === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      style={[styles.chip, active && { backgroundColor: C.primary, borderColor: C.primary }]}
                      onPress={() => setBankFilterStatus(opt.key as any)}
                    >
                      <Text style={[styles.chipText, active && { color: '#fff', fontWeight: '800' }]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <TouchableOpacity
                style={styles.outlineBtnFlex}
                onPress={() => {
                  setBankSearchQuery('');
                  setBankFilterStatus('all');
                }}
              >
                <Text style={styles.outlineBtnText}>Reset Filters</Text>
              </TouchableOpacity>
            </View>

            {loading ? (
              <LoadingCard label="Loading partner banks..." C={C} styles={styles} />
            ) : filteredBankLinks.length === 0 ? (
              <EmptyCard
                title="No banks matching your filter"
                subtitle="Try resetting your search query or status filter."
                actionLabel="Clear Filters"
                onAction={() => {
                  setBankSearchQuery('');
                  setBankFilterStatus('all');
                }}
                C={C}
                styles={styles}
              />
            ) : (
              filteredBankLinks.map((bank) => {
                const hasLink = !!(bank.direct_process_url && String(bank.direct_process_url).trim().length > 0);
                const isEnabled = bank.direct_process_enabled !== false;
                return (
                  <View key={bank.id} style={styles.card}>
                    <View style={styles.cardHeaderRow}>
                      <View style={styles.bankLogoWrap}>
                        <Text style={[styles.bankLogoText, { color: C.primary }]}>
                          {bank.short_code ? bank.short_code.slice(0, 3) : 'BNK'}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>{bank.name}</Text>
                        <Text style={styles.cardSubtitle}>
                          {bank.short_code || 'CODE'}
                          {bank.products_count !== undefined ? ` • ${bank.products_count} product${bank.products_count === 1 ? '' : 's'}` : ''}
                        </Text>
                      </View>
                    </View>

                    {hasLink ? (
                      <View style={styles.urlBlock}>
                        <View style={styles.inlineTagRow}>
                          <View style={[styles.tag, { backgroundColor: C.successSoft }]}>
                            <Ionicons name="checkmark-circle" size={12} color={C.green} />
                            <Text style={[styles.tagText, { color: C.green }]}>Configured</Text>
                          </View>
                          {bank.channel_code ? (
                            <View style={[styles.tag, { backgroundColor: C.bgSecondary, borderWidth: 1, borderColor: C.border }]}>
                              <Text style={[styles.tagText, { color: C.textLight }]}>Channel: {bank.channel_code}</Text>
                            </View>
                          ) : null}
                        </View>
                        <View style={styles.urlRow}>
                          <Text style={styles.urlText} numberOfLines={1}>
                            {bank.direct_process_url}
                          </Text>
                          <TouchableOpacity onPress={() => handleCopy(buildFullBankUrl(bank) || bank.direct_process_url)}>
                            <Ionicons name="copy-outline" size={16} color={C.primary} />
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => Linking.openURL(buildFullBankUrl(bank) || bank.direct_process_url || '')}>
                            <Ionicons name="open-outline" size={16} color={C.textLight} />
                          </TouchableOpacity>
                        </View>
                        {bank.direct_process_notes ? <Text style={styles.noteText}>Note: {bank.direct_process_notes}</Text> : null}
                      </View>
                    ) : (
                      <View style={styles.inlineTagRow}>
                        <View style={[styles.tag, { backgroundColor: C.amberSoft }]}>
                          <Ionicons name="link-outline" size={12} color={C.amber} />
                          <Text style={[styles.tagText, { color: C.amber }]}>No Link Set</Text>
                        </View>
                        <TouchableOpacity
                          style={[styles.tag, { backgroundColor: `${C.primary}22` }]}
                          onPress={() => openBankEditModal(bank)}
                        >
                          <Text style={[styles.tagText, { color: C.primary }]}>+ Set Link</Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    <View style={styles.metaRow}>
                      <Text style={styles.metaText}>
                        DSA Code: <Text style={[styles.metaStrong, { color: bank.dsa_code ? C.primary : C.textLight }]}>{bank.dsa_code || 'None'}</Text>
                      </Text>
                      {bank.utm_source ? (
                        <Text style={styles.metaText}>
                          UTM: <Text style={styles.metaStrong}>{bank.utm_source}</Text> / {bank.utm_medium || 'direct'}
                        </Text>
                      ) : null}
                    </View>

                    <TouchableOpacity
                      style={[
                        styles.statusToggle,
                        { backgroundColor: `${isEnabled ? C.green : C.red}22`, borderColor: `${isEnabled ? C.green : C.red}66` },
                      ]}
                      onPress={() => handleToggleBankDirectProcess(bank)}
                    >
                      <View style={[styles.dot, { backgroundColor: isEnabled ? C.green : C.red }]} />
                      <Text style={[styles.statusToggleText, { color: isEnabled ? C.green : C.red }]}>
                        {isEnabled ? 'Direct Apply Active' : 'Direct Apply Disabled'}
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.actionRow}>
                      <TouchableOpacity style={styles.smallBtn} onPress={() => openBankEditModal(bank)}>
                        <Ionicons name="create-outline" size={14} color={C.primary} />
                        <Text style={[styles.smallBtnText, { color: C.primary }]}>Configure</Text>
                      </TouchableOpacity>
                      {hasLink && (
                        <>
                          <TouchableOpacity style={styles.smallBtn} onPress={() => Linking.openURL(buildFullBankUrl(bank) || bank.direct_process_url || '')}>
                            <Ionicons name="open-outline" size={14} color={C.text} />
                            <Text style={styles.smallBtnText}>Test</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.smallBtn, { borderColor: `${C.red}55` }]}
                            onPress={() => handleClearBankDirectLink(bank)}
                          >
                            <Ionicons name="trash-outline" size={14} color={C.red} />
                            <Text style={[styles.smallBtnText, { color: C.red }]}>Clear</Text>
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* ─────────────── EMPLOYEE CUSTOM BANK LINKS ─────────────── */}
        {activeTab === 'employee_links' && (
          <View>
            <View style={styles.card}>
              <TextInput
                style={styles.input}
                placeholder="Search employee name, code, bank, or product..."
                placeholderTextColor={C.textLight}
                value={empSearchQuery}
                onChangeText={setEmpSearchQuery}
              />
              <TouchableOpacity
                style={[styles.selectField, { marginTop: 10 }]}
                onPress={() => openPicker('Filter by Bank', bankFilterOptions, empBankFilterVal, (v) => setEmpBankFilterVal(v))}
              >
                <Text style={styles.selectFieldText} numberOfLines={1}>
                  {banks.find((b) => String(b.id) === String(empBankFilterVal))?.name || 'All Banks'}
                </Text>
                <Ionicons name="chevron-down" size={16} color={C.textLight} />
              </TouchableOpacity>
              <View style={styles.filterActions}>
                <TouchableOpacity style={styles.primaryBtnFlex} onPress={fetchAssignedEmployeeLinks}>
                  <Ionicons name="search" size={15} color="#fff" />
                  <Text style={styles.primaryBtnText}>Search</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.outlineBtnFlex}
                  onPress={() => {
                    setEmpSearchQuery('');
                    setEmpBankFilterVal('');
                    setTimeout(fetchAssignedEmployeeLinks, 0);
                  }}
                >
                  <Text style={styles.outlineBtnText}>Reset</Text>
                </TouchableOpacity>
              </View>
            </View>

            {empLinksLoading ? (
              <LoadingCard label="Loading assigned employee links..." C={C} styles={styles} />
            ) : groupedAssignedLinks.length === 0 ? (
              <EmptyCard
                title="No employee custom bank links assigned yet"
                subtitle={`Tap "Assign Bank Link to Employee(s)" above to assign direct bank referral URLs to specific employees.`}
                actionLabel="Assign Custom Bank Link"
                onAction={openAssignModal}
                C={C}
                styles={styles}
              />
            ) : (
              groupedAssignedLinks.map((empGroup) => {
                const bankNames = Array.from(new Set(empGroup.links.map((l: AssignedLink) => l.bank_name).filter(Boolean)));
                return (
                  <View key={empGroup.employee_id || empGroup.emp_code} style={styles.card}>
                    <View style={styles.cardHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>{empGroup.employee_name}</Text>
                        <Text style={[styles.cardSubtitle, { color: C.primary, fontWeight: '700' }]}>
                          {empGroup.emp_code || 'EMP'}
                        </Text>
                        {empGroup.employee_mobile ? <Text style={styles.cardSubtitle}>{empGroup.employee_mobile}</Text> : null}
                      </View>
                    </View>

                    <View style={[styles.tag, { backgroundColor: `${C.primary}22`, alignSelf: 'flex-start', marginBottom: 8 }]}>
                      <Text style={[styles.tagText, { color: C.primary }]}>{empGroup.links.length} Card(s) Assigned</Text>
                    </View>
                    <Text style={styles.metaText}>
                      Banks: <Text style={styles.metaStrong}>{bankNames.length > 0 ? bankNames.join(', ') : 'Partner Banks'}</Text>
                    </Text>
                    <Text style={[styles.metaText, { marginTop: 4 }]}>
                      By {empGroup.assigned_by_name || 'Super Admin'}
                      {empGroup.updated_at ? ` • ${new Date(empGroup.updated_at).toLocaleDateString()}` : ''}
                    </Text>

                    <TouchableOpacity
                      style={[styles.primaryBtn, { marginTop: 12, justifyContent: 'center' }]}
                      onPress={() => setViewEmpCardsModal({ open: true, employee: empGroup })}
                    >
                      <Ionicons name="open-outline" size={15} color="#fff" />
                      <Text style={styles.primaryBtnText}>View Assigned Cards ({empGroup.links.length})</Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* ─────────── EDIT / DUPLICATE LINK MODAL ─────────── */}
      <Modal visible={modalOpen} animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <View style={[styles.modalContainer, { backgroundColor: C.bg }]}>
          <View style={[styles.modalHeader, { backgroundColor: C.card, borderBottomColor: C.border }]}>
            <Text style={[styles.modalTitle, { color: C.text }]}>
              {isDuplicate ? 'Duplicate Link Settings' : 'Edit Link Config'}
            </Text>
            <TouchableOpacity onPress={() => setModalOpen(false)}>
              <Ionicons name="close" size={24} color={C.text} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
            <Text style={styles.modalSubtitle}>{selectedProduct?.name}</Text>

            {isDuplicate && (
              <>
                <Text style={styles.inputLabel}>Target Product *</Text>
                <TouchableOpacity
                  style={styles.selectField}
                  onPress={() =>
                    openPicker(
                      'Select Target Product',
                      products.map((p) => ({ label: p.name, value: p.id })),
                      selectedProduct?.id || '',
                      (v) => {
                        const matched = products.find((p) => p.id === v);
                        if (matched) setSelectedProduct(matched);
                      }
                    )
                  }
                >
                  <Text style={styles.selectFieldText} numberOfLines={1}>
                    {selectedProduct?.id ? selectedProduct.name : 'Select target product...'}
                  </Text>
                  <Ionicons name="chevron-down" size={16} color={C.textLight} />
                </TouchableOpacity>
              </>
            )}

            <Text style={styles.inputLabel}>Public Direct URL (Customers)</Text>
            <TextInput
              style={styles.input}
              placeholder="https://bank.com/apply/public-form"
              placeholderTextColor={C.textLight}
              value={form.public_url as string}
              onChangeText={(t) => setForm({ ...form, public_url: t })}
              autoCapitalize="none"
            />

            <Text style={styles.inputLabel}>Partner Affiliate URL</Text>
            <TextInput
              style={styles.input}
              placeholder="https://bank.com/apply/partner-tracking"
              placeholderTextColor={C.textLight}
              value={form.partner_url as string}
              onChangeText={(t) => setForm({ ...form, partner_url: t })}
              autoCapitalize="none"
            />

            <View style={styles.row2}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.inputLabel}>Button Display Text</Text>
                <TextInput
                  style={styles.input}
                  value={form.button_text as string}
                  onChangeText={(t) => setForm({ ...form, button_text: t })}
                  placeholderTextColor={C.textLight}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Priority Order</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  value={String(form.priority ?? 0)}
                  onChangeText={(t) => setForm({ ...form, priority: parseInt(t) || 0 })}
                  placeholderTextColor={C.textLight}
                />
              </View>
            </View>

            <Text style={styles.inputLabel}>Redirect Target</Text>
            <View style={styles.segmentRow}>
              {[
                { key: 'new_tab', label: 'New Tab' },
                { key: 'same_tab', label: 'Same Tab' },
              ].map((opt) => {
                const active = form.redirect_type === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.segment, active && { backgroundColor: C.primary, borderColor: C.primary }]}
                    onPress={() => setForm({ ...form, redirect_type: opt.key })}
                  >
                    <Text style={[styles.segmentText, active && { color: '#fff' }]}>{opt.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.utmBox}>
              <View style={styles.utmHeader}>
                <Text style={styles.utmTitle}>UTM Tracking Parameters</Text>
                <TouchableOpacity
                  style={[styles.toggle, form.tracking_enabled ? { backgroundColor: C.primary, borderColor: C.primary } : { borderColor: C.border }]}
                  onPress={() => setForm({ ...form, tracking_enabled: !form.tracking_enabled })}
                >
                  <Text style={[styles.toggleText, form.tracking_enabled && { color: '#fff' }]}>
                    {form.tracking_enabled ? 'Tracking ON' : 'Tracking OFF'}
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.inputLabel}>UTM Source</Text>
              <TextInput style={styles.input} placeholder="e.g. gkp_portal" placeholderTextColor={C.textLight} value={form.utm_source as string} onChangeText={(t) => setForm({ ...form, utm_source: t })} autoCapitalize="none" />
              <Text style={styles.inputLabel}>UTM Medium</Text>
              <TextInput style={styles.input} placeholder="e.g. affiliate" placeholderTextColor={C.textLight} value={form.utm_medium as string} onChangeText={(t) => setForm({ ...form, utm_medium: t })} autoCapitalize="none" />
              <Text style={styles.inputLabel}>UTM Campaign Name</Text>
              <TextInput style={styles.input} placeholder="e.g. cc_june_offer" placeholderTextColor={C.textLight} value={form.utm_campaign as string} onChangeText={(t) => setForm({ ...form, utm_campaign: t })} autoCapitalize="none" />
            </View>

            <Text style={styles.inputLabel}>Reason for Link Update *</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              multiline
              value={reason}
              onChangeText={setReason}
              placeholder="Describe why this link is being changed..."
              placeholderTextColor={C.textLight}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.outlineBtnFlex} onPress={() => setModalOpen(false)}>
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryBtnFlex} onPress={handleSave} disabled={actionLoading}>
                {actionLoading ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.primaryBtnText}>Save Configuration</Text>}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* ─────────── HISTORY MODAL ─────────── */}
      <Modal visible={historyModalOpen} animationType="slide" onRequestClose={() => setHistoryModalOpen(false)}>
        <View style={[styles.modalContainer, { backgroundColor: C.bg }]}>
          <View style={[styles.modalHeader, { backgroundColor: C.card, borderBottomColor: C.border }]}>
            <Text style={[styles.modalTitle, { color: C.text }]}>Link Update History</Text>
            <TouchableOpacity onPress={() => setHistoryModalOpen(false)}>
              <Ionicons name="close" size={24} color={C.text} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
            <Text style={styles.modalSubtitle}>Audit log trail for {historyProductName}</Text>
            {historyList.length === 0 ? (
              <Text style={[styles.metaText, { textAlign: 'center', marginTop: 24 }]}>
                No links update history logs found for this product.
              </Text>
            ) : (
              historyList.map((h, i) => (
                <View key={h.id || i} style={[styles.historyItem, { backgroundColor: C.bgSecondary, borderColor: C.border }]}>
                  <View style={styles.historyHeader}>
                    <Text style={styles.metaStrong}>Updated by: {h.updated_by_name || 'Admin'}</Text>
                    <Text style={styles.metaText}>{h.updated_at ? new Date(h.updated_at).toLocaleString() : ''}</Text>
                  </View>
                  <Text style={[styles.historyUrl, { color: C.red }]} numberOfLines={2}>- Old: {h.old_url || 'N/A'}</Text>
                  <Text style={[styles.historyUrl, { color: C.green }]} numberOfLines={2}>+ New: {h.new_url || 'N/A'}</Text>
                  <Text style={[styles.metaText, { marginTop: 6 }]}>
                    <Text style={styles.metaStrong}>Reason: </Text>
                    {h.reason || 'None specified'}
                  </Text>
                  {h.ip_address ? <Text style={styles.metaText}>IP: {h.ip_address}</Text> : null}
                </View>
              ))
            )}
            <TouchableOpacity style={[styles.outlineBtnFlex, { marginTop: 16 }]} onPress={() => setHistoryModalOpen(false)}>
              <Text style={styles.outlineBtnText}>Close History</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>

      {/* ─────────── BANK DIRECT LINK CONFIG MODAL ─────────── */}
      <Modal visible={bankModalOpen} animationType="slide" onRequestClose={() => setBankModalOpen(false)}>
        <View style={[styles.modalContainer, { backgroundColor: C.bg }]}>
          <View style={[styles.modalHeader, { backgroundColor: C.card, borderBottomColor: C.border }]}>
            <Text style={[styles.modalTitle, { color: C.text }]}>
              {editingBank ? `Direct Link — ${editingBank.name}` : 'Configure Bank Direct Link'}
            </Text>
            <TouchableOpacity onPress={() => setBankModalOpen(false)}>
              <Ionicons name="close" size={24} color={C.text} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
            <Text style={styles.modalSubtitle}>
              Configure the official bank portal application URL used for direct bank lead routing
            </Text>

            {!editingBank && (
              <>
                <Text style={styles.inputLabel}>Select Bank Partner *</Text>
                <TouchableOpacity
                  style={styles.selectField}
                  onPress={() =>
                    openPicker(
                      'Select Bank Partner',
                      banks.map((b) => ({
                        label: `${b.name} (${b.short_code || ''}) ${b.direct_process_url ? '✓' : '—'}`,
                        value: b.id,
                      })),
                      bankForm.bank_id,
                      (v) => {
                        const sel = banks.find((b) => b.id === v);
                        setBankForm((prev) => ({
                          ...prev,
                          bank_id: v,
                          direct_process_url: sel?.direct_process_url || prev.direct_process_url,
                          dsa_code: sel?.dsa_code || prev.dsa_code,
                          channel_code: sel?.channel_code || prev.channel_code,
                          utm_source: sel?.utm_source || prev.utm_source,
                          utm_medium: sel?.utm_medium || prev.utm_medium,
                          utm_campaign: sel?.utm_campaign || prev.utm_campaign,
                          direct_process_notes: sel?.direct_process_notes || prev.direct_process_notes,
                          direct_process_enabled: sel?.direct_process_enabled ?? true,
                        }));
                      }
                    )
                  }
                >
                  <Text style={styles.selectFieldText} numberOfLines={1}>
                    {banks.find((b) => b.id === bankForm.bank_id)?.name || '-- Choose a Bank Partner --'}
                  </Text>
                  <Ionicons name="chevron-down" size={16} color={C.textLight} />
                </TouchableOpacity>
              </>
            )}

            <Text style={styles.inputLabel}>Official Direct Process Application URL *</Text>
            <TextInput
              style={styles.input}
              placeholder="https://applyonline.bank.com/cards/apply-now"
              placeholderTextColor={C.textLight}
              value={bankForm.direct_process_url}
              onChangeText={(t) => setBankForm({ ...bankForm, direct_process_url: t })}
              autoCapitalize="none"
            />

            <Text style={styles.inputLabel}>DSA Code / Partner Agent Code</Text>
            <TextInput style={styles.input} placeholder="e.g. XYOH, PUP00228" placeholderTextColor={C.textLight} value={bankForm.dsa_code} onChangeText={(t) => setBankForm({ ...bankForm, dsa_code: t })} autoCapitalize="characters" />

            <Text style={styles.inputLabel}>Channel Code / Source Tag</Text>
            <TextInput style={styles.input} placeholder="e.g. TDCC, DSA_AGENT" placeholderTextColor={C.textLight} value={bankForm.channel_code} onChangeText={(t) => setBankForm({ ...bankForm, channel_code: t })} autoCapitalize="characters" />

            <View style={[styles.switchRow, { backgroundColor: C.bgSecondary, borderColor: C.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.metaStrong}>Direct Process Status</Text>
                <Text style={styles.metaText}>Enable or disable direct bank process for this bank</Text>
              </View>
              <TouchableOpacity
                style={[styles.toggle, bankForm.direct_process_enabled ? { backgroundColor: C.primary, borderColor: C.primary } : { borderColor: C.border }]}
                onPress={() => setBankForm({ ...bankForm, direct_process_enabled: !bankForm.direct_process_enabled })}
              >
                <Text style={[styles.toggleText, bankForm.direct_process_enabled && { color: '#fff' }]}>
                  {bankForm.direct_process_enabled ? 'Active' : 'Disabled'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.utmBox}>
              <Text style={styles.utmTitle}>UTM Tracking Parameters (Optional)</Text>
              <Text style={styles.inputLabel}>UTM Source</Text>
              <TextInput style={styles.input} placeholder="gharkapaisa" placeholderTextColor={C.textLight} value={bankForm.utm_source} onChangeText={(t) => setBankForm({ ...bankForm, utm_source: t })} autoCapitalize="none" />
              <Text style={styles.inputLabel}>UTM Medium</Text>
              <TextInput style={styles.input} placeholder="direct_bank" placeholderTextColor={C.textLight} value={bankForm.utm_medium} onChangeText={(t) => setBankForm({ ...bankForm, utm_medium: t })} autoCapitalize="none" />
              <Text style={styles.inputLabel}>UTM Campaign</Text>
              <TextInput style={styles.input} placeholder="partner_lead" placeholderTextColor={C.textLight} value={bankForm.utm_campaign} onChangeText={(t) => setBankForm({ ...bankForm, utm_campaign: t })} autoCapitalize="none" />
            </View>

            <Text style={styles.inputLabel}>Internal Notes / Processing Guidelines</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              multiline
              placeholder="e.g. Adobe digital KYC journey..."
              placeholderTextColor={C.textLight}
              value={bankForm.direct_process_notes}
              onChangeText={(t) => setBankForm({ ...bankForm, direct_process_notes: t })}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.outlineBtnFlex} onPress={() => setBankModalOpen(false)}>
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryBtnFlex} onPress={handleSaveBankDirectLink} disabled={actionLoading}>
                {actionLoading ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.primaryBtnText}>Save Bank Direct Link</Text>}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* ─────────── VIEW EMPLOYEE ASSIGNED CARDS MODAL ─────────── */}
      <Modal visible={viewEmpCardsModal.open} animationType="slide" onRequestClose={() => setViewEmpCardsModal({ open: false, employee: null })}>
        <View style={[styles.modalContainer, { backgroundColor: C.bg }]}>
          <View style={[styles.modalHeader, { backgroundColor: C.card, borderBottomColor: C.border }]}>
            <Text style={[styles.modalTitle, { color: C.text }]}>Assigned Cards & Custom Links</Text>
            <TouchableOpacity onPress={() => setViewEmpCardsModal({ open: false, employee: null })}>
              <Ionicons name="close" size={24} color={C.text} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
            {viewEmpCardsModal.employee && (
              <>
                <Text style={styles.modalSubtitle}>
                  Employee: <Text style={styles.metaStrong}>{viewEmpCardsModal.employee.employee_name}</Text>
                  {' '}({viewEmpCardsModal.employee.emp_code || 'EMP'}) • {viewEmpCardsModal.employee.links.length} Assigned Card(s)
                </Text>

                {viewEmpCardsModal.employee.links.map((link: AssignedLink) => (
                  <View key={link.id} style={[styles.assignedCard, { backgroundColor: C.bgSecondary, borderColor: C.border }]}>
                    <Text style={styles.cardTitle}>{link.product_name}</Text>
                    <Text style={[styles.cardSubtitle, { color: C.primary, fontWeight: '700' }]}>
                      Bank: {link.bank_name || 'Partner Bank'} • {(link.product_category || '').replace(/_/g, ' ')}
                    </Text>

                    <View style={styles.assignedCardFooter}>
                      <View style={[styles.tag, { backgroundColor: C.successSoft }]}>
                        <Text style={[styles.tagText, { color: C.green }]}>Incentive: ₹{link.incentive_amount || 0}</Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.tag, { backgroundColor: C.errorSoft }]}
                        onPress={() => handleDeleteAssignedLink(link.id, link.employee_name, link.product_name)}
                      >
                        <Ionicons name="trash-outline" size={12} color={C.red} />
                        <Text style={[styles.tagText, { color: C.red }]}>Unassign</Text>
                      </TouchableOpacity>
                    </View>

                    <View style={styles.urlRow}>
                      <Text style={styles.urlLabel}>Link:</Text>
                      <Text style={styles.urlText} numberOfLines={1}>{link.employee_referral_url}</Text>
                      <TouchableOpacity onPress={() => handleCopy(link.employee_referral_url)}>
                        <Ionicons name="copy-outline" size={16} color={C.primary} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => link.employee_referral_url && Linking.openURL(link.employee_referral_url)}>
                        <Ionicons name="open-outline" size={16} color={C.textLight} />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </>
            )}
            <TouchableOpacity style={[styles.outlineBtnFlex, { marginTop: 16 }]} onPress={() => setViewEmpCardsModal({ open: false, employee: null })}>
              <Text style={styles.outlineBtnText}>Close</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>

      {/* ─────────── ASSIGN EMPLOYEE LINKS MODAL ─────────── */}
      <Modal visible={assignModalOpen} animationType="slide" onRequestClose={() => setAssignModalOpen(false)}>
        <View style={[styles.modalContainer, { backgroundColor: C.bg }]}>
          <View style={[styles.modalHeader, { backgroundColor: C.card, borderBottomColor: C.border }]}>
            <Text style={[styles.modalTitle, { color: C.text }]}>Assign Custom Bank Link</Text>
            <TouchableOpacity onPress={() => setAssignModalOpen(false)}>
              <Ionicons name="close" size={24} color={C.text} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
            <Text style={styles.modalSubtitle}>
              Select employees, bank partner, products, and specify a custom referral link for each employee product card.
            </Text>

            {assignError ? (
              <View style={[styles.errorBanner, { backgroundColor: C.errorSoft }]}>
                <Text style={{ color: C.red, fontWeight: '700', fontSize: 12.5 }}>{assignError}</Text>
              </View>
            ) : null}

            {/* STEP 1: Employees */}
            <View style={[styles.stepBox, { backgroundColor: C.bgSecondary, borderColor: C.border }]}>
              <View style={styles.stepHeaderRow}>
                <Text style={styles.stepTitle}>1. Select Employee(s) *</Text>
                <TouchableOpacity
                  onPress={() => {
                    if (selectAllEmps) {
                      setSelectedEmpIds([]);
                      setSelectAllEmps(false);
                    } else {
                      setSelectedEmpIds(filteredEmployeesList.map((e) => e.id));
                      setSelectAllEmps(true);
                    }
                  }}
                >
                  <Text style={styles.linkBtnText}>{selectAllEmps ? 'Deselect All' : 'Select All Employees'}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.metaText}>{selectedEmpIds.length} Selected</Text>

              <TextInput
                style={[styles.input, { marginTop: 8 }]}
                placeholder="Search employee name or code (e.g. EMP10001)..."
                placeholderTextColor={C.textLight}
                value={empSearch}
                onChangeText={setEmpSearch}
              />

              <View style={[styles.listBox, { backgroundColor: C.card, borderColor: C.border }]}>
                {loadingEmployees ? (
                  <ActivityIndicator color={C.primary} style={{ padding: 16 }} />
                ) : filteredEmployeesList.length === 0 ? (
                  <Text style={[styles.metaText, { padding: 16, textAlign: 'center' }]}>No matching employees found</Text>
                ) : (
                  <ScrollView style={{ maxHeight: 200 }} nestedScrollEnabled>
                    {filteredEmployeesList.map((emp) => {
                      const isChecked = selectedEmpIds.includes(emp.id);
                      return (
                        <TouchableOpacity
                          key={emp.id}
                          style={[
                            styles.empRow,
                            { backgroundColor: isChecked ? `${C.primary}22` : 'transparent', borderColor: isChecked ? C.primary : C.border },
                          ]}
                          onPress={() => {
                            if (isChecked) {
                              setSelectedEmpIds((prev) => prev.filter((id) => id !== emp.id));
                              setSelectAllEmps(false);
                            } else {
                              setSelectedEmpIds((prev) => [...prev, emp.id]);
                            }
                          }}
                        >
                          <Ionicons
                            name={isChecked ? 'checkbox' : 'square-outline'}
                            size={20}
                            color={isChecked ? C.primary : C.textLight}
                          />
                          <View style={{ flex: 1, marginLeft: 8 }}>
                            <Text style={styles.metaStrong} numberOfLines={1}>{emp.full_name}</Text>
                            <Text style={styles.metaText} numberOfLines={1}>
                              {emp.employee_id || 'EMP'} • {emp.designation || 'Staff'}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            </View>

            {/* STEP 2 & 3: Bank + Products */}
            <View style={[styles.stepBox, { backgroundColor: C.bgSecondary, borderColor: C.border }]}>
              <Text style={styles.stepTitle}>2. Select Bank Partner</Text>
              <TouchableOpacity
                style={styles.selectField}
                onPress={() => openPicker('Select Bank Partner', assignBankOptions, selectedBankId, (v) => setSelectedBankId(v))}
              >
                <Text style={styles.selectFieldText} numberOfLines={1}>
                  {banks.find((b) => b.id === selectedBankId)?.name || '-- All Banks / Filter Products --'}
                </Text>
                <Ionicons name="chevron-down" size={16} color={C.textLight} />
              </TouchableOpacity>

              <View style={styles.stepHeaderRow}>
                <Text style={[styles.stepTitle, { marginTop: 14 }]}>3. Select Product(s) *</Text>
                <TouchableOpacity
                  onPress={() => {
                    if (selectAllProds) {
                      setSelectedProdIds([]);
                      setSelectAllProds(false);
                    } else {
                      setSelectedProdIds(availableProducts.map((p) => p.id));
                      setSelectAllProds(true);
                    }
                  }}
                >
                  <Text style={styles.linkBtnText}>{selectAllProds ? 'Deselect All' : 'Select All Products'}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.metaText}>{selectedProdIds.length} Selected</Text>

              <View style={[styles.listBox, { backgroundColor: C.card, borderColor: C.border }]}>
                {availableProducts.length === 0 ? (
                  <Text style={[styles.metaText, { padding: 16, textAlign: 'center' }]}>No products available for selected bank</Text>
                ) : (
                  <ScrollView style={{ maxHeight: 200 }} nestedScrollEnabled>
                    {availableProducts.map((p) => {
                      const isChecked = selectedProdIds.includes(p.id);
                      return (
                        <TouchableOpacity
                          key={p.id}
                          style={[
                            styles.empRow,
                            { backgroundColor: isChecked ? `${C.primary}22` : 'transparent', borderColor: isChecked ? C.primary : C.border },
                          ]}
                          onPress={() => {
                            if (isChecked) {
                              setSelectedProdIds((prev) => prev.filter((id) => id !== p.id));
                              setSelectAllProds(false);
                            } else {
                              setSelectedProdIds((prev) => [...prev, p.id]);
                            }
                          }}
                        >
                          <Ionicons name={isChecked ? 'checkbox' : 'square-outline'} size={20} color={isChecked ? C.primary : C.textLight} />
                          <View style={{ flex: 1, marginLeft: 8 }}>
                            <Text style={styles.metaStrong} numberOfLines={1}>{p.name}</Text>
                            <Text style={[styles.metaText, { textTransform: 'capitalize' }]} numberOfLines={1}>
                              {(p.category || '').replace(/_/g, ' ')} • {p.bank_name || 'Bank'}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            </View>

            {/* STEP 4: Custom URL + Incentive */}
            <View style={[styles.stepBox, { backgroundColor: C.bgSecondary, borderColor: C.border }]}>
              <Text style={styles.stepTitle}>4. Custom Bank Application URL *</Text>
              <TextInput
                style={[styles.input, { fontFamily: 'monospace' }]}
                placeholder="https://bank.com/apply/regalia?ref={emp_code}"
                placeholderTextColor={C.textLight}
                value={customUrl}
                onChangeText={setCustomUrl}
                autoCapitalize="none"
              />
              <Text style={styles.metaText}>
                Tip: use {'{emp_code}'} placeholder to inject employee code per link.
              </Text>

              <Text style={[styles.stepTitle, { marginTop: 14 }]}>Per-Lead Incentive (₹)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={incentiveAmount}
                onChangeText={setIncentiveAmount}
                placeholderTextColor={C.textLight}
              />
              <Text style={styles.metaText}>Default: ₹500</Text>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.outlineBtnFlex} onPress={() => setAssignModalOpen(false)}>
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryBtnFlex} onPress={handleSubmitAssign} disabled={submitting}>
                {submitting ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.primaryBtnText}>Assign Custom Link(s)</Text>}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* ─────────── GENERIC OPTION PICKER ─────────── */}
      <Modal visible={picker.visible} transparent animationType="fade" onRequestClose={() => setPicker((p) => ({ ...p, visible: false }))}>
        <TouchableOpacity style={styles.pickerOverlay} activeOpacity={1} onPress={() => setPicker((p) => ({ ...p, visible: false }))}>
          <View style={[styles.pickerSheet, { backgroundColor: C.card, borderColor: C.border }]}>
            <Text style={[styles.pickerTitle, { color: C.text }]}>{picker.title}</Text>
            <ScrollView style={{ maxHeight: 380 }}>
              {picker.options.map((opt) => {
                const selected = String(opt.value) === String(picker.value);
                return (
                  <TouchableOpacity
                    key={String(opt.value)}
                    style={[styles.pickerOption, { borderBottomColor: C.border }]}
                    onPress={() => {
                      picker.onSelect(opt.value);
                      setPicker((p) => ({ ...p, visible: false }));
                    }}
                  >
                    <Text style={[styles.pickerOptionText, { color: selected ? C.primary : C.text, fontWeight: selected ? '800' : '500' }]}>
                      {opt.label}
                    </Text>
                    {selected ? <Ionicons name="checkmark" size={18} color={C.primary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

// ── Small presentational components ──────────────────────────────────────────
function TabButton({ label, badge, active, onPress, C, styles }: any) {
  return (
    <TouchableOpacity
      style={[styles.tabBtn, active ? { backgroundColor: C.primary } : { backgroundColor: C.bgSecondary }]}
      onPress={onPress}
    >
      <Text style={[styles.tabBtnText, { color: active ? '#fff' : C.textMid }]}>{label}</Text>
      {badge ? (
        <View style={[styles.tabBadge, { backgroundColor: active ? 'rgba(255,255,255,0.25)' : `${C.primary}22` }]}>
          <Text style={[styles.tabBadgeText, { color: active ? '#fff' : C.primary }]}>{badge}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

function KpiCard({ label, value, icon, color, bg, borderColor, styles }: any) {
  return (
    <View style={[styles.kpiCard, { borderLeftColor: borderColor }]}>
      <View style={[styles.kpiIcon, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.kpiLabel}>{label}</Text>
        <Text style={[styles.kpiValue, { color }]}>{value}</Text>
      </View>
    </View>
  );
}

function UrlRow({ label, tagColor, tagBg, url, onCopy, C, styles }: any) {
  return (
    <View style={{ marginBottom: 8 }}>
      <View style={styles.inlineTagRow}>
        <View style={[styles.tag, { backgroundColor: tagBg }]}>
          <Text style={[styles.tagText, { color: tagColor }]}>{label}</Text>
        </View>
        <TouchableOpacity onPress={() => onCopy(url)} disabled={!url}>
          <Ionicons name="copy-outline" size={14} color={C.primary} />
        </TouchableOpacity>
      </View>
      <Text style={styles.urlText} numberOfLines={2}>{url || 'Not Configured'}</Text>
    </View>
  );
}

function LoadingCard({ label, C, styles }: any) {
  return (
    <View style={styles.stateCard}>
      <ActivityIndicator color={C.primary} />
      <Text style={[styles.metaText, { marginTop: 10 }]}>{label}</Text>
    </View>
  );
}

function EmptyCard({ title, subtitle, actionLabel, onAction, styles }: any) {
  return (
    <View style={styles.stateCard}>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={[styles.metaText, { textAlign: 'center', marginTop: 6 }]}>{subtitle}</Text>
      {actionLabel ? (
        <TouchableOpacity style={[styles.primaryBtn, { marginTop: 14, justifyContent: 'center' }]} onPress={onAction}>
          <Text style={styles.primaryBtnText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

// ── Styles (built from the Super Admin palette) ──────────────────────────────
const createStyles = (C: SAColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.bg },

    toast: {
      position: 'absolute', top: 14, left: 16, right: 16, zIndex: 1000,
      flexDirection: 'row', alignItems: 'center', gap: 8,
      paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10,
      shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 6,
    },
    toastText: { color: '#fff', fontWeight: '700', fontSize: 13, flex: 1 },

    header: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 12 },
    headerTitle: { fontSize: 22, fontWeight: '800', color: C.text },
    headerSubtitle: { fontSize: 12.5, color: C.textLight, marginTop: 4, lineHeight: 18 },
    headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },

    primaryBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      backgroundColor: C.primary, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10,
    },
    primaryBtnFlex: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
      backgroundColor: C.primary, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 10,
    },
    primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
    outlineBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      borderWidth: 1.5, borderColor: C.primary, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10,
    },
    outlineBtnFlex: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
      borderWidth: 1.5, borderColor: C.primary, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 10,
    },
    outlineBtnText: { color: C.primary, fontWeight: '800', fontSize: 13 },

    tabsRow: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
    tabBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 8,
      paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10,
    },
    tabBtnText: { fontWeight: '800', fontSize: 13 },
    tabBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
    tabBadgeText: { fontSize: 11, fontWeight: '800' },

    errorText: { color: C.red, paddingHorizontal: 16, marginBottom: 8, fontWeight: '600' },

    card: {
      backgroundColor: C.card, borderRadius: 14, padding: 16, marginHorizontal: 16, marginTop: 12,
      borderWidth: 1, borderColor: C.border,
      shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 6, elevation: 2,
    },
    cardHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
    cardTitle: { fontSize: 15.5, fontWeight: '800', color: C.text },
    cardSubtitle: { fontSize: 12, color: C.textLight, marginTop: 3, textTransform: 'capitalize' },

    statusPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
    statusPillText: { fontSize: 10.5, fontWeight: '800' },

    urlBlock: { backgroundColor: C.bgSecondary, borderRadius: 10, padding: 12, marginBottom: 10 },
    urlRow: {
      flexDirection: 'row', alignItems: 'center', gap: 8,
      backgroundColor: C.card, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10,
      borderWidth: 1, borderColor: C.border,
    },
    urlLabel: { fontSize: 11, fontWeight: '700', color: C.textLight },
    urlText: { fontFamily: 'monospace', fontSize: 11.5, color: C.text, flex: 1 },
    noteText: { fontSize: 11, color: C.textLight, fontStyle: 'italic', marginTop: 6 },

    inlineTagRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' },
    tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    tagText: { fontSize: 11, fontWeight: '700' },

    metaRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
    metaText: { fontSize: 11.5, color: C.textLight },
    metaStrong: { fontSize: 12, fontWeight: '700', color: C.text },

    actionRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    smallBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 5,
      borderWidth: 1, borderColor: C.border, backgroundColor: C.bgSecondary,
      paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8,
    },
    smallBtnText: { fontSize: 12, fontWeight: '700', color: C.text },

    statusToggle: {
      flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start',
      paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1, marginBottom: 10,
    },
    statusToggleText: { fontSize: 11.5, fontWeight: '700' },
    dot: { width: 7, height: 7, borderRadius: 4 },

    bankLogoWrap: {
      width: 44, height: 44, borderRadius: 10, backgroundColor: `${C.primary}22`,
      alignItems: 'center', justifyContent: 'center',
    },
    bankLogoText: { fontSize: 13, fontWeight: '800' },

    kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, marginTop: 4 },
    kpiCard: {
      width: '46%', margin: '2%', flexDirection: 'row', alignItems: 'center', gap: 10,
      backgroundColor: C.card, borderRadius: 12, padding: 12, borderLeftWidth: 4,
      borderWidth: 1, borderColor: C.border,
    },
    kpiIcon: { width: 38, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    kpiLabel: { fontSize: 10.5, color: C.textLight, fontWeight: '700' },
    kpiValue: { fontSize: 19, fontWeight: '900', marginTop: 2 },

    chipRow: { gap: 8, paddingVertical: 10 },
    chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: C.bgSecondary, borderWidth: 1, borderColor: C.border },
    chipText: { fontSize: 12, color: C.text, fontWeight: '600' },

    inputLabel: { fontSize: 11.5, fontWeight: '700', color: C.textLight, marginBottom: 5, marginTop: 10 },
    input: {
      backgroundColor: C.inputBg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11,
      fontSize: 13.5, color: C.text, borderWidth: 1, borderColor: C.border,
    },
    textArea: { minHeight: 76, textAlignVertical: 'top' },
    row2: { flexDirection: 'row', marginTop: 4 },
    filterActions: { flexDirection: 'row', gap: 10, marginTop: 14 },
    selectField: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      backgroundColor: C.inputBg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12,
      borderWidth: 1, borderColor: C.border,
    },
    selectFieldText: { fontSize: 13.5, color: C.text, flex: 1, marginRight: 6, textTransform: 'capitalize' },

    segmentRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
    segment: {
      flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10,
      borderWidth: 1, borderColor: C.border, backgroundColor: C.bgSecondary,
    },
    segmentText: { fontSize: 12.5, fontWeight: '700', color: C.text },

    utmBox: { borderWidth: 1, borderStyle: 'dashed', borderColor: C.border, borderRadius: 12, padding: 12, marginTop: 14 },
    utmHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    utmTitle: { fontSize: 12.5, fontWeight: '800', color: C.text },

    toggle: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: C.border, backgroundColor: C.bgSecondary },
    toggleText: { fontSize: 12, fontWeight: '800', color: C.text },

    switchRow: {
      flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14,
      padding: 12, borderRadius: 12, borderWidth: 1,
    },

    stateCard: {
      alignItems: 'center', justifyContent: 'center', padding: 32,
      backgroundColor: C.card, borderRadius: 14, marginHorizontal: 16, marginTop: 12,
      borderWidth: 1, borderColor: C.border,
    },

    historyItem: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 },
    historyHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
    historyUrl: { fontSize: 11.5, fontFamily: 'monospace', marginBottom: 3 },

    assignedCard: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 12 },
    assignedCardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 10 },

    modalContainer: { flex: 1 },
    modalHeader: {
      flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
      paddingHorizontal: 16, paddingVertical: 16, borderBottomWidth: 1,
    },
    modalTitle: { fontSize: 17, fontWeight: '800', flex: 1, marginRight: 8 },
    modalSubtitle: { fontSize: 12.5, color: C.textLight, marginBottom: 12, lineHeight: 18 },
    modalActions: { flexDirection: 'row', gap: 10, marginTop: 20, marginBottom: 24 },

    errorBanner: { padding: 12, borderRadius: 10, marginBottom: 14 },

    stepBox: { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 14 },
    stepHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    stepTitle: { fontSize: 13, fontWeight: '800', color: C.text },
    linkBtnText: { fontSize: 12, fontWeight: '800', color: C.primary },

    listBox: { borderWidth: 1, borderRadius: 10, marginTop: 10, overflow: 'hidden' },
    empRow: {
      flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 10,
      borderBottomWidth: 1,
    },

    pickerOverlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'center', padding: 24 },
    pickerSheet: { borderRadius: 16, borderWidth: 1, padding: 16, maxHeight: '70%' },
    pickerTitle: { fontSize: 15, fontWeight: '800', marginBottom: 10 },
    pickerOption: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingVertical: 12, borderBottomWidth: 1,
    },
    pickerOptionText: { fontSize: 13.5, flex: 1, marginRight: 8 },
  });
