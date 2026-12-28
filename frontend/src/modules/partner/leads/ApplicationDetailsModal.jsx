import React, { useState, useEffect } from 'react';
import { ArrowUpRight, Copy, RefreshCw, Share2, UserCheck, X } from 'lucide-react';
import api from '../../../services/api';
import { useTheme } from '../../../contexts/ThemeContext';
import { useAuthStore } from '../../../app/store/authStore';
import { HDFC_DUMP_FIELDS, resolveDumpValues, formatDateTime as formatDumpDateTime } from '../../../components/Admin/HdfcBankDumpDetails';
import { SBI_DUMP_FIELDS, isSbiBankApplication, resolveSbiDumpValues, formatSbiDumpValue } from '../../../components/Admin/SbiBankDumpDetails';
import { AXIS_DUMP_FIELDS, isAxisBankApplication, resolveAxisDumpValues, formatAxisDumpValue } from '../../../components/Admin/AxisBankDumpDetails';
import { getProcessByBadge, getStatusBadge, maskMobileNumber, maskPanNumber } from './applicationDisplay';

/**
 * Read-only application details, used by My Applications and the employee dashboard.
 * `app` is a list row; the full application is loaded by its id. Render with key={app.id}.
 */
export default function ApplicationDetailsModal({ app, onClose }) {
  const { C, isDark } = useTheme();
  const userRole = useAuthStore((state) => state.user?.role || '').toUpperCase();
  const isEmployeeRole = userRole === 'EMPLOYEE' || window.location.pathname.startsWith('/employee');

  const border = isDark ? '#1f1f1f' : C.border;
  const cardBg = isDark ? '#0f0f0f' : '#ffffff';
  const textPrimary = C.text;
  const textMuted = C.textMid;
  const accent = C.primary;

  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api.get(`/applications/${app.id}`)
      .then((res) => { if (active) setDetails(res.data?.success ? res.data.data : app); })
      .catch(() => { if (active) setDetails(app); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // Loaded once per application, not again when its list row is refreshed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id]);

  const HDFC_BANK_ID = 'f0b5742d-f04d-4a91-b162-6009ddf6e345';
  const d = details || app || {};
  const pd = d.physical_details || {};

  const bankId = d.bank_id || app.bank_id || '';
  const bankName = d.bank_name || app.bank_name || d.bank_code || 'Bank';
  const productName = d.product_name || app.product_name || 'Application';

  const isHdfcBank = (bankId === HDFC_BANK_ID) || 
    (String(bankName).toLowerCase().includes('hdfc') && !String(productName).toLowerCase().includes('tata'));

  const categoryStr = `${d.category || app.category || ''} ${d.sub_category || app.sub_category || ''} ${d.product_type || app.product_type || ''} ${d.product_category || app.product_category || ''} ${d.lead_type || app.lead_type || ''} ${d.card_name || app.card_name || ''} ${d.product_name || app.product_name || ''} ${productName}`.toLowerCase();

  const isSmartEmi = categoryStr.includes('smart_emi') || categoryStr.includes('smart emi') || categoryStr.includes('eoc') || categoryStr.includes('emi_on_credit_card') || categoryStr.includes('emi on credit card');
  const isLoanOnCreditCard = !isSmartEmi && (
    categoryStr.includes('loan_on_credit_card') || 
    categoryStr.includes('loan on credit card') || 
    categoryStr.includes('card_loan') || 
    categoryStr.includes('card loan') ||
    categoryStr.includes('loan_on_card') ||
    categoryStr.includes('loan on card') ||
    categoryStr.includes('loc_eoc') ||
    categoryStr.includes('loc/eoc') ||
    /\bloc\b/.test(categoryStr)
  );

  const rawProcess = String(d.process_type || d.process_by || app.process_type || app.process_by || 'lead_punching').trim().toLowerCase();
  const procBadge = getProcessByBadge(rawProcess, d.process_type);
  const stBadge = getStatusBadge(d.status || app.status);

  // Fields extraction
  const customerName = d.customer_name || d.full_name || pd.full_name || app.customer_name || 'N/A';
  const customerMobile = d.customer_mobile || d.mobile || pd.mobile || app.customer_mobile || 'N/A';
  const customerEmail = d.customer_email || d.email || pd.email || 'N/A';
  const dob = d.dob || pd.dob || 'N/A';
  const panNumber = d.pan_number || d.pan || pd.pan_number || app.pan_number || 'N/A';
  const companyName = d.company_name || pd.company_name || d.employer || 'N/A';
  const designation = d.designation || pd.designation || 'N/A';
  const currentAddress = d.address || pd.address || pd.residence_address || 'N/A';
  const addressLine1 = pd.address_line1 || d.address_line1 || 'N/A';
  const addressLine2 = pd.address_line2 || d.address_line2 || 'N/A';
  const landmark = pd.landmark || d.landmark || 'N/A';
  const pincode = d.pincode || pd.pincode || 'N/A';
  const city = d.city || pd.city || 'N/A';
  const state = d.state || pd.state || 'N/A';
  const companyAddress = pd.company_address || d.company_address || pd.office_address || d.office_address || 'N/A';
  const motherName = d.mother_name || pd.mother_name || 'N/A';
  const employmentType = d.employment_type || d.occupation || pd.employment_type || 'N/A';
  const monthlyIncome = d.monthly_income || pd.monthly_income || null;

  // Remarks & Stage tracking
  const rawUserRem = d.user_remark || d.notes || pd.user_remark || pd.notes || d.operational_remarks || d.remarks || app.user_remark || app.notes || '';
  const cleanUserRem = String(rawUserRem).trim();
  const userRemarkVal = (cleanUserRem !== '' && cleanUserRem.toUpperCase() !== 'NA' && cleanUserRem.toUpperCase() !== 'N/A') ? cleanUserRem : 'NA';
  const rawBankRem = d.bank_remark || pd.bank_remark || app.bank_remark || '';
  const cleanBankRem = String(rawBankRem).trim();
  const bankRemarkVal = (cleanUserRem !== '' && cleanUserRem.toUpperCase() !== 'NA' && cleanUserRem.toUpperCase() !== 'N/A')
    ? cleanUserRem
    : ((cleanBankRem !== '' && cleanBankRem.toUpperCase() !== 'NA' && cleanBankRem.toUpperCase() !== 'N/A') ? cleanBankRem : 'NA');
  const declineReasonVal = d.decline_reason || d.rejection_reason || pd.decline_reason || '';

  const rawNum = d.bank_application_number || d.bank_ref_number || pd.bank_application_number || app.bank_ref_number || '';
  const sysNum = d.app_number || app.app_number || '';
  const displayBankAppNum = (!rawNum || rawNum === sysNum || rawNum.toUpperCase() === 'NA' || rawNum.toUpperCase() === 'N/A' || rawNum === 'Pending') ? 'NA' : rawNum;
  const hasValidBankNum = displayBankAppNum !== 'NA';

  // Bank dump fields shown under "Operational Stage & Remarks".
  const dumpValues = resolveDumpValues({ ...pd, ...d });

  // SBI bank dump fields: internal employees only, never external partners
  // (the server also leaves sbi_dump out for partners).
  const showSbiDump = isEmployeeRole && userRole !== 'PARTNER' && !isHdfcBank && (!!d.sbi_dump || isSbiBankApplication(d));
  const sbiDumpValues = showSbiDump ? resolveSbiDumpValues(d) : {};
  // Axis Bank dump: internal employees only, never external partners
  const showAxisDump = isEmployeeRole && userRole !== 'PARTNER' && !isHdfcBank && (!!d.axis_dump || isAxisBankApplication(d));
  const axisDumpValues = showAxisDump ? resolveAxisDumpValues(d) : {};

  // HDFC Bank MIS details (populated by bulk MIS upload) — shown below Bank Remark
  const hdfcMis = (isHdfcBank && d.hdfc_mis_details && typeof d.hdfc_mis_details === 'object') ? d.hdfc_mis_details : null;
  const MIS_LABELS = [
    ['arn_number', 'ARN No'],
    ['final_decision_status', 'Final Decision'],
    ['current_lead_status_update_at', 'Last Status Update'],
    ['current_lead_stage', 'Current Lead Stage'],
    ['ipa_status', 'IPA Status'],
    ['vkyc_status', 'VKYC Status'],
    ['bkyc_status', 'BKYC Status'],
    ['ekyc_status', 'EKYC Status'],
    ['idcom_status', 'IDCOM Status'],
    ['final_dap_status', 'Final DAP Status'],
    ['auth_type', 'Auth Type'],
    ['customer_type', 'Customer Type'],
    ['customer_name', 'Customer Name (MIS)'],
    ['card_name', 'Card Name'],
    ['promo_code', 'Promo Code'],
    ['journey_type', 'Journey Type'],
    ['lead_type', 'Lead Type'],
    ['decline_category', 'Decline Category'],
    ['communication_text', 'Communication / Bank Text'],
    ['dsa_name', 'DSA Name'],
    ['dsa_code', 'DSA Code'],
    ['office_name', 'Office Name'],
    ['office_code', 'Office Code'],
    ['sales_manager_name', 'Sales Manager'],
    ['cluster_head_name', 'Cluster Head'],
    ['channel_source', 'Channel Source'],
    ['source_code', 'Source Code'],
    ['co_brand_name', 'Co-Brand Name'],
    ['is_offer_available', 'Offer Available'],
    ['add_on_card', 'Add-on Card'],
    ['ltf_selected', 'LTF Selected']
  ];
  const misRows = hdfcMis
    ? MIS_LABELS.map(([key, label]) => {
        const raw = hdfcMis[key];
        const val = (raw === null || raw === undefined) ? '' : String(raw).trim();
        return val ? { label, value: val } : null;
      }).filter(Boolean)
    : [];
  const hdfcMisSection = misRows.length ? (
    <div style={{ gridColumn: 'span 2' }}>
      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700, marginBottom: 6 }}>HDFC BANK STATUS &amp; MIS DETAILS</div>
      <div style={{
        background: isDark ? '#172554' : '#eff6ff',
        border: `1px solid ${isDark ? '#1e3a8a' : '#bfdbfe'}`,
        borderRadius: '10px',
        padding: '10px 12px',
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '8px 14px'
      }}>
        {misRows.map(row => (
          <div key={row.label}>
            <div style={{ color: textMuted, fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>{row.label}</div>
            <div style={{ fontWeight: 700, color: textPrimary, fontSize: 12, marginTop: 2, wordBreak: 'break-word' }}>{row.value}</div>
          </div>
        ))}
      </div>
    </div>
  ) : null;

  const finalStatusVal = d.final_status || pd.final_status || d.status || app.status || 'In Process';
  const lowerFinalSt = String(finalStatusVal).toLowerCase();
  let finalStatusColor = '#10b981';
  if (lowerFinalSt.includes('approve') || lowerFinalSt.includes('disburs')) finalStatusColor = '#10b981';
  else if (lowerFinalSt.includes('decline') || lowerFinalSt.includes('reject')) finalStatusColor = '#ef4444';
  else if (lowerFinalSt.includes('etq') || lowerFinalSt.includes('error') || lowerFinalSt.includes('pending')) finalStatusColor = '#f59e0b';

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 640, maxHeight: '90vh', overflowY: 'auto', background: cardBg, border: `1px solid ${border}`, borderRadius: 24, padding: 24, boxShadow: '0 24px 80px rgba(0,0,0,0.5)', animation: 'fadeIn 0.3s ease' }}>
        
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16, borderBottom: `1px solid ${border}`, paddingBottom: 14 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: textPrimary }}>APPLICATION DETAILS</h3>
              {isHdfcBank && (
                <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 12, background: '#14532d20', color: '#059669', border: '1px solid #05966940' }}>
                  HDFC BANK
                </span>
              )}
            </div>
            <div style={{ fontSize: 11, color: textMuted, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 800, color: accent }}>App #{app.app_number}</span>
              <span>•</span>
              <span>Bank: <strong>{bankName}</strong></span>
              <span>•</span>
              <span>Product: <strong>{productName}</strong></span>
            </div>
          </div>
          <button onClick={() => onClose()} style={{ background: 'none', border: 'none', cursor: 'pointer', color: textMuted }}><X size={18} /></button>
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: textMuted }}>
            <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 10px', color: accent }} />
            <p style={{ fontSize: 12, fontWeight: 700 }}>Loading Application Details...</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

            {/* Top Badges & Meta Banner */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', background: isDark ? '#141414' : '#f1f5f9', padding: '10px 14px', borderRadius: 12, border: `1px solid ${border}` }}>
              <div style={{ fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 8, background: procBadge.bg, color: procBadge.color, border: `1px solid ${procBadge.border}` }}>
                Process: {procBadge.label}
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 8, background: stBadge.bg, color: stBadge.color, border: `1px solid ${stBadge.border}`, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                Status: {stBadge.label}
              </div>
            </div>

            {/* Employee Assignment Details (if assigned) */}
            {(app.assigned_to_name || details?.assigned_to_name) && (
              <div style={{ background: isDark ? '#1e1b4b25' : '#f5f3ff', borderRadius: 14, padding: 14, border: '1.5px solid #818cf850' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <UserCheck size={16} style={{ color: '#6366f1' }} />
                    <h4 style={{ margin: 0, fontSize: 12, fontWeight: 800, color: '#6366f1', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Employee Assignment Details
                    </h4>
                  </div>
                  <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: '#e0e7ff', color: '#4338ca' }}>
                    Assigned Application
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12 }}>
                  <div>
                    <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>ASSIGNED TO EMPLOYEE</div>
                    <div style={{ fontWeight: 800, color: textPrimary, marginTop: 2 }}>
                      {app.assigned_to_name || details?.assigned_to_name}
                      {(app.assigned_to_code || details?.assigned_to_code) && (
                        <span style={{ marginLeft: 6, fontSize: 10.5, color: '#6366f1', fontWeight: 800, background: '#e0e7ff', padding: '1px 6px', borderRadius: 4 }}>
                          {app.assigned_to_code || details?.assigned_to_code}
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>ASSIGNED BY</div>
                    <div style={{ fontWeight: 800, color: textPrimary, marginTop: 2 }}>
                      {app.assigned_by_name || details?.assigned_by_name || 'Staff User'}
                      {(app.assigned_by_code || details?.assigned_by_code) && (
                        <span style={{ marginLeft: 6, fontSize: 10.5, color: '#6366f1', fontWeight: 800, background: '#e0e7ff', padding: '1px 6px', borderRadius: 4 }}>
                          {app.assigned_by_code || details?.assigned_by_code}
                        </span>
                      )}
                    </div>
                  </div>
                  {(app.assigned_at || details?.assigned_at) && (
                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>ASSIGNED DATE & TIME</div>
                      <div style={{ fontWeight: 700, color: textPrimary, marginTop: 2 }}>
                        {new Date(app.assigned_at || details?.assigned_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  )}
                  {(app.assignment_notes || details?.assignment_notes) && (
                    <div style={{ gridColumn: 'span 2' }}>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>HANDOVER REMARKS / NOTES</div>
                      <div style={{ fontWeight: 600, color: textPrimary, marginTop: 3, background: isDark ? '#141414' : '#fff', padding: '6px 10px', borderRadius: 8, border: `1px solid ${border}` }}>
                        {app.assignment_notes || details?.assignment_notes}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Section 1: Bank & Process-Dependent Customer Form Details */}
            <div style={{ background: isDark ? '#161616' : '#f8fafc', borderRadius: 14, padding: 14, border: `1px solid ${border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <h4 style={{ margin: 0, fontSize: 12, fontWeight: 800, color: accent, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {isHdfcBank ? 'HDFC Customer Details (Adobe / QD Form)' : 'Customer & Application Form Details'}
                </h4>
                <span style={{ fontSize: 10, fontWeight: 700, color: textMuted }}>Bank: {bankName}</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12 }}>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>AADHAAR LINK CONTACT NUMBER</div>
                  <div style={{ fontWeight: 800, color: textPrimary }}>{isEmployeeRole ? maskMobileNumber(customerMobile) : customerMobile}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>NAME AS PER PAN CARD</div>
                  <div style={{ fontWeight: 800, color: textPrimary }}>{customerName}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>DOB AS PER PAN CARD</div>
                  <div style={{ fontWeight: 700, color: textPrimary }}>{dob}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>PERSONAL EMAIL ID</div>
                  <div style={{ fontWeight: 700, color: textPrimary }}>{customerEmail}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>PAN CARD NUMBER</div>
                  <div style={{ fontWeight: 800, color: textPrimary, fontFamily: 'monospace' }}>{isEmployeeRole ? maskPanNumber(panNumber) : panNumber}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>MOTHER NAME</div>
                  <div style={{ fontWeight: 800, color: textPrimary }}>{motherName}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>AS PER SALARY SLIP COMPANY NAME</div>
                  <div style={{ fontWeight: 800, color: textPrimary }}>{companyName}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>DESIGNATION</div>
                  <div style={{ fontWeight: 800, color: textPrimary }}>{designation}</div>
                </div>

                {/* Address Fields */}
                <div style={{ gridColumn: 'span 2' }}>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>CURRENT HOME ADDRESS / RESIDENCE</div>
                  <div style={{ fontWeight: 700, color: textPrimary, marginTop: 2 }}>{currentAddress}</div>
                </div>

                {addressLine1 !== 'N/A' && (
                  <div>
                    <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>ADDRESS LINE 1</div>
                    <div style={{ fontWeight: 700, color: textPrimary }}>{addressLine1}</div>
                  </div>
                )}
                {addressLine2 !== 'N/A' && (
                  <div>
                    <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>ADDRESS LINE 2</div>
                    <div style={{ fontWeight: 700, color: textPrimary }}>{addressLine2}</div>
                  </div>
                )}

                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>LANDMARK</div>
                  <div style={{ fontWeight: 700, color: textPrimary }}>{landmark}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>PINCODE</div>
                  <div style={{ fontWeight: 800, color: textPrimary }}>{pincode}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>CITY</div>
                  <div style={{ fontWeight: 700, color: textPrimary }}>{city}</div>
                </div>
                <div>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>STATE</div>
                  <div style={{ fontWeight: 700, color: textPrimary }}>{state}</div>
                </div>

                <div style={{ gridColumn: 'span 2' }}>
                  <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>FULL COMPANY ADDRESS</div>
                  <div style={{ fontWeight: 700, color: textPrimary, marginTop: 2 }}>{companyAddress}</div>
                </div>

                {!isHdfcBank && (
                  <>
                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>EMPLOYMENT TYPE</div>
                      <div style={{ fontWeight: 700, color: textPrimary }}>{employmentType}</div>
                    </div>
                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>MONTHLY INCOME</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>
                        {monthlyIncome ? `₹${Number(monthlyIncome).toLocaleString('en-IN')}` : 'N/A'}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Section 2: Operational Stage & Remarks */}
            <div style={{ background: isDark ? '#1a2234' : '#ecfdf5', borderRadius: 14, padding: 14, border: '1px solid #10b98140' }}>
              <h4 style={{ margin: '0 0 10px', fontSize: 12, fontWeight: 800, color: '#059669', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {isSmartEmi ? 'Smart EMI Operational Stage & Remarks' : isLoanOnCreditCard ? 'Loan on Credit Card Operational Stage & Remarks' : 'Operational Stage & Remarks'}
              </h4>
              
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12 }}>
                {isSmartEmi ? (
                  <>
                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>BANK APPLICATION NUMBER / LOS NO.</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                        <div style={{ fontWeight: 800, color: textPrimary, fontFamily: 'monospace' }}>{displayBankAppNum}</div>
                        {hasValidBankNum && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(displayBankAppNum);
                              alert(`📋 Copied Bank Application Number: ${displayBankAppNum}`);
                            }}
                            title="Copy Bank Application Number"
                            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#059669', padding: '2px 4px', display: 'inline-flex', alignItems: 'center' }}
                          >
                            <Copy size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>FINAL STATUS FROM BANK</div>
                      <div style={{ fontWeight: 800, color: finalStatusColor, textTransform: 'capitalize' }}>
                        {String(finalStatusVal).replace(/_/g, ' ')}
                      </div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>BANK SMART EMI OFFER</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.bank_smart_emi_offer || pd.bank_smart_emi_offer || 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>BANK SMART EMI TENURE</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.bank_smart_emi_tenure || pd.bank_smart_emi_tenure || 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>DISBURSED SMART EMI</div>
                      <div style={{ fontWeight: 800, color: '#10b981' }}>{d.disbursed_smart_emi || pd.disbursed_smart_emi ? `₹${Number(d.disbursed_smart_emi || pd.disbursed_smart_emi).toLocaleString('en-IN')}` : 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>DISBURSED SMART EMI TENURE</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.disbursed_smart_emi_tenure || pd.disbursed_smart_emi_tenure || 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>SMART EMI OFFER STATUS</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.smart_emi_offer_status || pd.smart_emi_offer_status || 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>FINAL SMART EMI DISBURSE</div>
                      <div style={{ fontWeight: 800, color: '#10b981' }}>{d.final_smart_emi_disburse || pd.final_smart_emi_disburse ? `₹${Number(d.final_smart_emi_disburse || pd.final_smart_emi_disburse).toLocaleString('en-IN')}` : 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>FINAL TENURE</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.final_tenure || pd.final_tenure || 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>ELIGIBLE FOR INCENTIVE</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.eligible_for_incentive || pd.eligible_for_incentive || 'N/A'}</div>
                    </div>

                    {/* Remarks */}
                    <div style={{ gridColumn: 'span 2' }}>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>OPERATION / USER REMARK</div>
                      <div style={{ fontWeight: 700, color: '#14532d', background: isDark ? '#1e293b' : '#ecfdf5', padding: '6px 10px', borderRadius: '6px', marginTop: 4 }}>
                        {userRemarkVal}
                      </div>
                    </div>

                    <div style={{ gridColumn: 'span 2' }}>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>BANK REMARK</div>
                      <div style={{ fontWeight: 700, color: textPrimary, marginTop: 4 }}>
                        {bankRemarkVal}
                      </div>
                    </div>

                    {hdfcMisSection}

                    {(d.offer_decline_reason || pd.offer_decline_reason || declineReasonVal) && (
                      <div style={{ gridColumn: 'span 2' }}>
                        <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>OFFER / DECLINE REASON</div>
                        <div style={{ fontWeight: 700, color: '#ef4444', background: isDark ? '#2a1215' : '#fef2f2', padding: '6px 10px', borderRadius: '6px', marginTop: 4 }}>
                          {d.offer_decline_reason || pd.offer_decline_reason || declineReasonVal}
                        </div>
                      </div>
                    )}
                  </>
                ) : isLoanOnCreditCard ? (
                  <>
                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>BANK APPLICATION NUMBER / LOS NO.</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                        <div style={{ fontWeight: 800, color: textPrimary, fontFamily: 'monospace' }}>{displayBankAppNum}</div>
                        {hasValidBankNum && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(displayBankAppNum);
                              alert(`📋 Copied Bank Application Number: ${displayBankAppNum}`);
                            }}
                            title="Copy Bank Application Number"
                            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#059669', padding: '2px 4px', display: 'inline-flex', alignItems: 'center' }}
                          >
                            <Copy size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>FINAL STATUS FROM BANK</div>
                      <div style={{ fontWeight: 800, color: finalStatusColor, textTransform: 'capitalize' }}>
                        {String(finalStatusVal).replace(/_/g, ' ')}
                      </div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>INSTA / JUMBO OFFER</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.insta_jumbo_offer || pd.insta_jumbo_offer || 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>CUSTOMER LOAN OFFER</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.customer_loan_offer || pd.customer_loan_offer || 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>OFFER TENURE</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.offer_tenure || pd.offer_tenure || 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>DISBURSED AMOUNT</div>
                      <div style={{ fontWeight: 800, color: '#10b981' }}>{d.disbursed_amount || pd.disbursed_amount ? `₹${Number(d.disbursed_amount || pd.disbursed_amount).toLocaleString('en-IN')}` : 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>DISBURSED TENURE</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.disbursed_tenure || pd.disbursed_tenure || 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>FINAL LOAN DISBURSED</div>
                      <div style={{ fontWeight: 800, color: '#10b981' }}>{d.final_loan_disbursed || pd.final_loan_disbursed ? `₹${Number(d.final_loan_disbursed || pd.final_loan_disbursed).toLocaleString('en-IN')}` : 'N/A'}</div>
                    </div>

                    <div>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>FINAL LOAN TENURE</div>
                      <div style={{ fontWeight: 800, color: textPrimary }}>{d.final_loan_tenure || pd.final_loan_tenure || 'N/A'}</div>
                    </div>

                    {/* Remarks */}
                    <div style={{ gridColumn: 'span 2' }}>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>OPERATION / USER REMARK</div>
                      <div style={{ fontWeight: 700, color: '#14532d', background: isDark ? '#1e293b' : '#ecfdf5', padding: '6px 10px', borderRadius: '6px', marginTop: 4 }}>
                        {userRemarkVal}
                      </div>
                    </div>

                    <div style={{ gridColumn: 'span 2' }}>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>BANK REMARK</div>
                      <div style={{ fontWeight: 700, color: textPrimary, marginTop: 4 }}>
                        {bankRemarkVal}
                      </div>
                    </div>

                    {hdfcMisSection}

                    {declineReasonVal && (
                      <div style={{ gridColumn: 'span 2' }}>
                        <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>DECLINE REASON</div>
                        <div style={{ fontWeight: 700, color: '#ef4444', background: isDark ? '#2a1215' : '#fef2f2', padding: '6px 10px', borderRadius: '6px', marginTop: 4 }}>
                          {declineReasonVal}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {isHdfcBank ? HDFC_DUMP_FIELDS.map(([key, label, type]) => {
                      const raw = dumpValues[key];
                      const empty = raw == null || String(raw).trim() === '';
                      const value = empty ? 'NA' : (type === 'datetime' ? formatDumpDateTime(raw) : String(raw));
                      const isLink = !empty && type === 'url' && /^https?:\/\//i.test(value);
                      const isLong = key === 'decline_description' || key === 'merged_defect_codes' || key === 'reason' || key === 'capture_link';
                      return (
                        <div key={key} style={{ gridColumn: isLong ? 'span 2' : undefined, minWidth: 0 }}>
                          <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>{label}</div>
                          {isLink ? (
                            <a href={value} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 800, color: '#2563eb', wordBreak: 'break-all' }}>Open link</a>
                          ) : (
                            <div style={{ fontWeight: 800, color: empty ? textMuted : textPrimary, wordBreak: 'break-word', fontFamily: key === 'application_reference_number' ? 'monospace' : undefined }}>{value}</div>
                          )}
                        </div>
                      );
                    }) : (
                      <>
                        {showSbiDump && (
                          <div style={{ gridColumn: 'span 2' }}>
                            <div style={{ color: textMuted, fontSize: 10, fontWeight: 700, marginBottom: 6 }}>SBI BANK DUMP DETAILS</div>
                            <div style={{
                              background: isDark ? '#0c2a3f' : '#f0f9ff',
                              border: `1px solid ${isDark ? '#075985' : '#bae6fd'}`,
                              borderRadius: '10px',
                              padding: '10px 12px',
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                              gap: '8px 14px'
                            }}>
                              {SBI_DUMP_FIELDS.map(([key, label, type]) => {
                                const value = formatSbiDumpValue(sbiDumpValues[key], type) || 'NA';
                                return (
                                  <div key={key} style={{ minWidth: 0 }}>
                                    <div style={{ color: textMuted, fontSize: 9.5, fontWeight: 700, letterSpacing: '0.03em' }}>{label}</div>
                                    <div style={{ fontWeight: 800, color: value === 'NA' ? textMuted : textPrimary, fontSize: 12, marginTop: 2, wordBreak: 'break-word', fontFamily: key === 'application_number' ? 'monospace' : undefined }}>{value}</div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        {showAxisDump && (
                          <div style={{ gridColumn: 'span 2' }}>
                            <div style={{ color: textMuted, fontSize: 10, fontWeight: 700, marginBottom: 6 }}>AXIS BANK DUMP DETAILS</div>
                            <div style={{
                              background: isDark ? '#3b0a24' : '#fdf2f8',
                              border: `1px solid ${isDark ? '#9d174d' : '#fbcfe8'}`,
                              borderRadius: '10px',
                              padding: '10px 12px',
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                              gap: '8px 14px'
                            }}>
                              {AXIS_DUMP_FIELDS.map(([key, label, type]) => {
                                const value = formatAxisDumpValue(axisDumpValues[key], type) || 'NA';
                                return (
                                  <div key={key} style={{ minWidth: 0 }}>
                                    <div style={{ color: textMuted, fontSize: 9.5, fontWeight: 700, letterSpacing: '0.03em' }}>{label}</div>
                                    <div style={{ fontWeight: 800, color: value === 'NA' ? textMuted : textPrimary, fontSize: 12, marginTop: 2, wordBreak: 'break-word', fontFamily: key === 'application_no' ? 'monospace' : undefined }}>{value}</div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        <div>
                          <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>BANK APPLICATION NUMBER</div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                            <div style={{ fontWeight: 800, color: textPrimary, fontFamily: 'monospace' }}>{displayBankAppNum}</div>
                            {hasValidBankNum && (
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(displayBankAppNum);
                                  alert(`📋 Copied Bank Application Number: ${displayBankAppNum}`);
                                }}
                                title="Copy Bank Application Number"
                                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#059669', padding: '2px 4px', display: 'inline-flex', alignItems: 'center' }}
                              >
                                <Copy size={13} />
                              </button>
                            )}
                          </div>
                        </div>

                        <div>
                          <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>FINAL STATUS FROM BANK</div>
                          <div style={{ fontWeight: 800, color: finalStatusColor, textTransform: 'capitalize' }}>
                            {String(finalStatusVal).replace(/_/g, ' ')}
                          </div>
                        </div>

                        <div>
                          <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>IPA STAGE</div>
                          <div style={{ fontWeight: 800, color: textPrimary }}>{d.ipa_stage || pd.ipa_stage || 'None'}</div>
                        </div>

                        <div>
                          <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>KYC STAGE</div>
                          <div style={{ fontWeight: 800, color: textPrimary }}>{d.kyc_stage || pd.kyc_stage || 'None'}</div>
                        </div>

                        <div>
                          <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>SOFT APPROVAL STAGE</div>
                          <div style={{ fontWeight: 800, color: textPrimary }}>{d.soft_approval_status || pd.soft_approval_status || 'N/A'}</div>
                        </div>

                        <div>
                          <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>VKYC STAGE</div>
                          <div style={{ fontWeight: 800, color: textPrimary }}>{d.vkyc_stage || d.vkyc_status || pd.vkyc_stage || 'Pending'}</div>
                        </div>

                        <div>
                          <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>IQA STAGE</div>
                          <div style={{ fontWeight: 800, color: textPrimary }}>{d.iqa_stage || pd.iqa_stage || 'N/A'}</div>
                        </div>

                        <div>
                          <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>DISPATCH STATUS</div>
                          <div style={{ fontWeight: 800, color: textPrimary }}>{d.dispatch_status || pd.dispatch_status || 'N/A'}</div>
                        </div>
                      </>
                    )}

                    {/* Remarks */}
                    <div style={{ gridColumn: 'span 2' }}>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>OPERATION / USER REMARK</div>
                      <div style={{ fontWeight: 700, color: '#14532d', background: isDark ? '#1e293b' : '#ecfdf5', padding: '6px 10px', borderRadius: '6px', marginTop: 4 }}>
                        {userRemarkVal}
                      </div>
                    </div>

                    <div style={{ gridColumn: 'span 2' }}>
                      <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>BANK REMARK</div>
                      <div style={{ fontWeight: 700, color: textPrimary, marginTop: 4 }}>
                        {bankRemarkVal}
                      </div>
                    </div>

                    {hdfcMisSection}

                    {!isHdfcBank && declineReasonVal && (
                      <div style={{ gridColumn: 'span 2' }}>
                        <div style={{ color: textMuted, fontSize: 10, fontWeight: 700 }}>DECLINE REASON</div>
                        <div style={{ fontWeight: 700, color: '#ef4444', background: isDark ? '#2a1215' : '#fef2f2', padding: '6px 10px', borderRadius: '6px', marginTop: 4 }}>
                          {declineReasonVal}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* Process Actions & Direct Redirect Links */}
                <div style={{ gridColumn: 'span 2', display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap', borderTop: `1px solid ${border}`, paddingTop: 10 }}>
                  {isHdfcBank && (rawProcess.includes('cobrowsing') || rawProcess.includes('co-browsing')) && (
                    <button
                      type="button"
                      onClick={() => window.open('https://agentapp.ddp.hdfcbank.com/dsa-agent-portal/welcome', '_blank')}
                      style={{
                        padding: '7px 14px', borderRadius: 10, border: '1px solid #05966940',
                        background: '#05966915', color: '#059669', fontSize: 11, fontWeight: 800,
                        cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6
                      }}
                    >
                      <ArrowUpRight size={13} /> Open HDFC Co-Browsing Portal
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const shareUrl = d.vkyc_url || (d.app_number ? `https://gharkapaisa.in/track/${d.app_number}` : 'https://gharkapaisa.in');
                      if (navigator.share) {
                        navigator.share({ title: 'VKYC Link', text: `VKYC Link for Application #${d.app_number || app.app_number}:`, url: shareUrl }).catch(() => {});
                      } else {
                        navigator.clipboard.writeText(shareUrl);
                        alert('📋 VKYC Link copied to clipboard!');
                      }
                    }}
                    style={{
                      padding: '7px 14px', borderRadius: 10, border: '1px solid #05966940',
                      background: '#05966915', color: '#059669', fontSize: 11, fontWeight: 800,
                      cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6
                    }}
                  >
                    <Share2 size={13} /> VKYC Share Link
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const bName = d.bank_name || app.bank_name || d.product_name || app.product_name || '';
                      const lower = String(bName).toLowerCase();
                      let targetUrl = 'https://www.sbicard.com/en/eapply/track-credit-card-application.page';
                      if (lower.includes('hdfc')) targetUrl = 'https://track.hdfcbank.com/';
                      else if (lower.includes('icici')) targetUrl = 'https://www.icicibank.com/Personal-Banking/cards/credit-card/track-application.page';
                      else if (lower.includes('axis')) targetUrl = 'https://www.axisbank.com/retail/cards/credit-card/track-your-application';
                      
                      window.open(targetUrl, '_blank');
                    }}
                    style={{
                      padding: '7px 14px', borderRadius: 10, border: '1px solid #ea580c40',
                      background: '#ea580c15', color: '#ea580c', fontSize: 11, fontWeight: 800,
                      cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6
                    }}
                  >
                    <ArrowUpRight size={13} /> Digital Track / Restart
                  </button>
                </div>
              </div>
            </div>

          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18, borderTop: `1px solid ${border}`, paddingTop: 14 }}>
          <button type="button" onClick={() => onClose()} style={{ padding: '9px 24px', borderRadius: 12, border: 'none', background: `linear-gradient(135deg,${accent},${C.primaryDark})`, color: '#fff', fontWeight: 800, fontSize: 12, cursor: 'pointer' }}>
            Close
          </button>
        </div>

      </div>
    </div>
  );
}
