import React, { useCallback, useEffect, useState } from 'react';
import { X, Save, ShieldCheck } from 'lucide-react';
import api from '../../../services/api';
import { useAuthStore } from '../../../app/store/authStore';
import {
  CUSTOMER_FIELDS, POLICY_TYPES, formatRupees, formatSumInsured, getAllowedPolicyTypes, getInsuranceTypeSlug,
  getInsuranceTypeTitle, getSumInsuredOptions, getTenureOptions
} from '../../../utils/insuranceConfig';

const LOCKED = ['approved', 'super_admin_approved', 'sanctioned', 'commission_processing', 'commission_released', 'commission_received', 'disbursed', 'rejected', 'cancelled'];
const APPROVERS = ['SUPER_ADMIN', 'SUB_ADMIN', 'ADMIN', 'OPERATIONS_HEAD', 'OPERATIONAL_HEAD'];
const clean = (v) => (v === null || v === undefined || ['null', 'undefined', 'NA', 'N/A'].includes(String(v).trim()) ? '' : String(v));
const dateOnly = (v) => clean(v).slice(0, 10);
const statusLabel = (v) => clean(v).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

const label = { fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '6px', color: '#334155' };
const inputStyle = { width: '100%', height: '42px', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '7px', background: '#fff', color: '#0f172a', fontSize: '13.5px', boxSizing: 'border-box' };
const card = { border: '1px solid #e2e8f0', borderRadius: '12px', padding: '16px' };
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' };
const heading = { margin: '0 0 12px', fontSize: '14px', fontWeight: 800, color: '#0f766e' };

/** Remark form of insurance applications. AdminDocumentVerificationModal opens it for insurance rows. */
export default function InsuranceVerificationModal({ application, onClose, onRefresh }) {
  const user = useAuthStore(state => state.user);
  const role = String(user?.role || '').toUpperCase().trim().replace(/\s+/g, '_');
  const designation = String(user?.designation || '').toUpperCase().trim().replace(/_/g, ' ');
  const isSalesExec = designation === 'ADMINISTRATIVE SALES EXECUTIVE';
  // The server checks the same rules again
  const canApprove = APPROVERS.includes(role) && !isSalesExec;
  const canVerify = canApprove || designation === 'ADMINISTRATIVE OPERATOR';

  const [app, setApp] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [policy, setPolicy] = useState({});
  const [details, setDetails] = useState({});
  const [remark, setRemark] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    try {
      const [detailRes, timelineRes] = await Promise.all([
        api.get(`/applications/${application.id}`),
        api.get(`/applications/${application.id}/timeline`).catch(() => ({ data: { data: [] } }))
      ]);
      const data = detailRes.data?.data;
      if (!data) throw new Error('Application details not found');
      const ins = data.insurance_application || {};
      setApp(data);
      setTimeline(Array.isArray(timelineRes.data?.data) ? timelineRes.data.data : []);
      setPolicy({
        policy_type: clean(ins.policy_type),
        sum_insured: Number(ins.sum_insured) > 0 ? String(Number(ins.sum_insured)) : '',
        policy_tenure: clean(ins.policy_tenure),
        policy_number: clean(ins.policy_number),
        policy_start_date: dateOnly(ins.policy_start_date),
        policy_end_date: dateOnly(ins.policy_end_date)
      });
      setDetails(data.insurance_details && typeof data.insurance_details === 'object' ? data.insurance_details : {});
      setRemark(clean(data.user_remark) || clean(data.bank_remark) || clean(ins.remarks));
      setStatus('');
      setLoadError('');
    } catch (err) {
      setLoadError(err.response?.data?.message || err.message || 'Failed to load the application.');
    }
  }, [application.id]);

  useEffect(() => { load(); }, [load]);

  const product = app?.insurance_product || {};
  const slug = app?.insurance_type_slug || getInsuranceTypeSlug(app || application);
  const currentStatus = app?.status || application.status || '';
  const locked = LOCKED.includes(String(currentStatus).toLowerCase());
  const disabled = locked || saving;
  const customer = app?.customer || {};
  const family = app?.insurance_application?.family_members || null;

  // A saved value stays visible even when the policy settings changed later
  const withSaved = (options, saved) => (saved && !options.map(String).includes(String(saved)) ? [...options, saved] : options);
  const configuredTypes = getAllowedPolicyTypes(product);
  const typeOptions = configuredTypes.length > 0 ? configuredTypes : POLICY_TYPES;
  const amounts = getSumInsuredOptions(product);
  const tenures = getTenureOptions(product);
  const fields = (CUSTOMER_FIELDS[slug] || []).filter(f => !f.showFor || f.showFor.includes(details.general_subcategory) || details[f.key]);

  const statusOptions = [
    ...(canVerify ? ['operational_verified'] : []),
    ...(canApprove ? ['approved', 'rejected'] : [])
  ].filter(s => s !== currentStatus);

  const setPolicyField = (key, value) => setPolicy(prev => ({ ...prev, [key]: value }));
  const setDetail = (key, value) => setDetails(prev => ({ ...prev, [key]: value }));

  const handleSave = async (e) => {
    e.preventDefault();
    if (policy.policy_start_date && policy.policy_end_date && policy.policy_start_date > policy.policy_end_date) {
      setMessage({ type: 'error', text: 'Policy end date must be on or after the policy start date.' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const text = remark.trim();
      const res = await api.put(`/applications/${application.id}/verification`, {
        ...policy,
        insurance_details: details,
        ...(text ? { user_remark: text, bank_remark: text, notes: text } : {}),
        ...(status ? { status } : {})
      });
      if (!res.data?.success) throw new Error(res.data?.message || 'Failed to save.');
      const newStatus = status;
      await load();
      setMessage({ type: 'success', text: 'Insurance details saved successfully.' });
      onRefresh?.(newStatus || undefined);
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || err.message || 'Failed to save.' });
    } finally {
      setSaving(false);
    }
  };

  const style = { ...inputStyle, background: disabled ? '#f8fafc' : '#fff' };
  const info = (title, value) => (
    <div key={title}>
      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{title}</div>
      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a', marginTop: '3px', wordBreak: 'break-word' }}>{value || '—'}</div>
    </div>
  );
  const select = (title, value, options, onChange, format = (o) => o) => (
    <div key={title}>
      <label style={label}>{title}</label>
      <select disabled={disabled} value={value || ''} onChange={(e) => onChange(e.target.value)} style={style}>
        <option value="">Select</option>
        {options.map(o => <option key={o} value={o}>{format(o)}</option>)}
      </select>
    </div>
  );
  const input = (title, value, onChange, props = {}) => (
    <div key={title}>
      <label style={label}>{title}</label>
      <input type="text" maxLength={500} disabled={disabled} value={value || ''} onChange={(e) => onChange(e.target.value)} style={style} {...props} />
    </div>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <div role="dialog" aria-modal="true" aria-label="Insurance application" style={{ background: '#fff', borderRadius: '16px', width: '100%', maxWidth: '980px', maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', color: '#0f172a' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <ShieldCheck size={24} color="#0f766e" />
            <div>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>{getInsuranceTypeTitle(slug)} – Remark Form</h3>
              <div style={{ fontSize: '12.5px', color: '#64748b' }}>#{app?.app_number || application.app_number || application.id} · {statusLabel(currentStatus) || 'Submitted'}</div>
            </div>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', padding: '8px', cursor: 'pointer', display: 'flex' }}><X size={18} /></button>
        </div>

        {!app ? (
          <div style={{ padding: '40px', textAlign: 'center', color: loadError ? '#dc2626' : '#64748b', fontWeight: 600 }}>{loadError || 'Loading application...'}</div>
        ) : (
          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1 }}>
            <div style={{ padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <section style={card}>
                <h4 style={heading}>Customer &amp; Policy</h4>
                <div style={grid}>
                  {info('Customer', customer.full_name || app.customer_name)}
                  {info('Mobile', customer.mobile || app.customer_mobile)}
                  {info('PAN', app.insurance_application?.pan_number || app.pan_number || customer.pan_number)}
                  {info('Policy', app.product_name || app.product?.name || application.product_name)}
                  {info('Insurance Provider', product.insurance_provider)}
                  {info('Starting Premium', Number(product.premium_amount) > 0 ? formatRupees(product.premium_amount) : '')}
                </div>
              </section>

              {(app.insurance_application?.gender || family) && (
                <section style={card}>
                  <h4 style={heading}>Family Details</h4>
                  <div style={grid}>
                    {info('Gender', app.insurance_application?.gender)}
                    {info('Marital Status', app.insurance_application?.marital_status)}
                    {family?.spouse && info(family.spouse.relation || 'Spouse', `${family.spouse.name}, ${family.spouse.age} years`)}
                    {(family?.children || []).map((c, i) => info(`Child ${i + 1} (${c.type})`, `${c.name}, ${c.age} years`))}
                  </div>
                </section>
              )}

              <section style={card}>
                <h4 style={heading}>Policy Details</h4>
                <div style={grid}>
                  {select('Policy Type', policy.policy_type, withSaved(typeOptions, policy.policy_type), v => setPolicyField('policy_type', v))}
                  {amounts.length > 0
                    ? select('Sum Assured', policy.sum_insured, withSaved(amounts, policy.sum_insured), v => setPolicyField('sum_insured', v), formatSumInsured)
                    : input('Sum Assured (₹)', policy.sum_insured, v => setPolicyField('sum_insured', v), { type: 'number', min: 0 })}
                  {tenures.length > 0
                    ? select('Policy Tenure', policy.policy_tenure, withSaved(tenures, policy.policy_tenure), v => setPolicyField('policy_tenure', v))
                    : input('Policy Tenure', policy.policy_tenure, v => setPolicyField('policy_tenure', v), { maxLength: 100 })}
                  {input('Policy Number', policy.policy_number, v => setPolicyField('policy_number', v), { maxLength: 100 })}
                  {input('Policy Start Date', policy.policy_start_date, v => setPolicyField('policy_start_date', v), { type: 'date' })}
                  {input('Policy End Date', policy.policy_end_date, v => setPolicyField('policy_end_date', v), { type: 'date' })}
                </div>
              </section>

              <section style={card}>
                <h4 style={heading}>{getInsuranceTypeTitle(slug)} – Customer Details</h4>
                <div style={grid}>
                  {fields.map(f => {
                    if (f.type === 'select') return select(f.label, details[f.key], withSaved(f.options, details[f.key]), v => setDetail(f.key, v));
                    if (f.type === 'textarea') {
                      return (
                        <div key={f.key} style={{ gridColumn: '1 / -1' }}>
                          <label style={label}>{f.label}</label>
                          <textarea rows={3} maxLength={500} disabled={disabled} value={details[f.key] || ''} onChange={(e) => setDetail(f.key, e.target.value)} style={{ ...style, height: 'auto', resize: 'vertical' }} />
                        </div>
                      );
                    }
                    return input(f.label, details[f.key], v => setDetail(f.key, v), { type: f.type, placeholder: f.placeholder, ...(f.type === 'number' ? { min: 0 } : {}) });
                  })}
                </div>
              </section>

              <section style={card}>
                <h4 style={heading}>Remark &amp; Status</h4>
                <div style={grid}>
                  {statusOptions.length > 0 && select('Change Status', status, statusOptions, setStatus, statusLabel)}
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={label}>Remark</label>
                    <textarea rows={3} disabled={disabled} value={remark} onChange={(e) => setRemark(e.target.value)} style={{ ...style, height: 'auto', resize: 'vertical' }} />
                  </div>
                </div>
                {locked && <div style={{ fontSize: '12.5px', color: '#b45309', fontWeight: 600, marginTop: '8px' }}>This application is {statusLabel(currentStatus)}, so its details can no longer be changed here.</div>}
              </section>

              {timeline.length > 0 && (
                <section style={card}>
                  <h4 style={heading}>Timeline</h4>
                  {timeline.map((t, i) => (
                    <div key={t.id || i} style={{ padding: '8px 0', borderTop: i ? '1px solid #f1f5f9' : 'none', fontSize: '13px' }}>
                      <strong>{t.title || t.activity || statusLabel(t.status)}</strong>
                      {(t.description || t.remarks) && <div style={{ color: '#475569' }}>{t.description || t.remarks}</div>}
                      {t.created_at && <div style={{ color: '#94a3b8', fontSize: '11.5px' }}>{new Date(t.created_at).toLocaleString('en-IN')}</div>}
                    </div>
                  ))}
                </section>
              )}
            </div>

            <div style={{ padding: '14px 20px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              {message && <span role="status" style={{ marginRight: 'auto', fontSize: '13px', fontWeight: 700, color: message.type === 'error' ? '#dc2626' : '#15803d' }}>{message.text}</span>}
              <button type="button" onClick={onClose} style={{ padding: '10px 18px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: 700, cursor: 'pointer' }}>Close</button>
              {!locked && (
                <button type="submit" disabled={saving} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: '#0f766e', color: '#fff', fontWeight: 800, cursor: saving ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Save size={16} /> {saving ? 'Saving...' : 'Save Remark Form'}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
