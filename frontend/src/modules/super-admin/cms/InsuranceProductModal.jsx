import React, { useEffect, useState } from 'react';
import { MdClose, MdPictureAsPdf } from 'react-icons/md';
import api from '../../../services/api';
import {
  INSURANCE_TYPES, POLICY_TENURES, POLICY_TYPES, PRODUCT_FIELDS, SUM_INSURED_AMOUNTS,
  formatSumInsured, getAllowedPolicyTypes, getInsuranceTypeSlug, getInsuranceTypeTitle, getSumInsuredOptions, getTenureOptions, parseList
} from '../../../utils/insuranceConfig';

const asObject = (value) => {
  if (typeof value === 'string') { try { return asObject(JSON.parse(value)); } catch { return {}; } }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
};
const toLines = (value) => {
  let list = value;
  if (typeof value === 'string') { try { list = JSON.parse(value); } catch { return value; } }
  return (Array.isArray(list) ? list : []).map(v => (typeof v === 'string' ? v : v?.title || v?.description || '')).filter(Boolean).join('\n');
};
const MAX_BROCHURE_MB = 5; // same limit as the server
const fromLines = (value) => value.split('\n').map(s => s.trim()).filter(Boolean);

const buildForm = (item) => {
  const eligibility = asObject(item?.eligibility);
  return {
    name: item?.name || '',
    type: item ? getInsuranceTypeSlug(item) : 'health-insurance',
    insurance_provider: item?.insurance_provider || '',
    status: item?.status || (item?.is_active === false ? 'Inactive' : 'Active'),
    description: item?.description || '',
    image_url: item?.image_url || '',
    brochure_url: item?.brochure_url || '',
    brochure_name: item?.brochure_name || '',
    policy_type: getAllowedPolicyTypes(item),
    policy_tenure: getTenureOptions(item),
    sum_insured_options: getSumInsuredOptions(item),
    premium_amount: item?.premium_amount ?? '',
    commission_value: item?.commission_value ?? '',
    min_age: item?.min_age ?? eligibility.min_age ?? '',
    max_age: item?.max_age ?? eligibility.max_age ?? '',
    features: toLines(item?.features_list?.length ? item.features_list : item?.features),
    benefits: toLines(item?.benefits_list),
    documents_required: toLines(item?.documents_required),
    details: eligibility
  };
};

/** Add / Edit Insurance form of the Super Admin (cards and loans keep their own form). */
export default function InsuranceProductModal({ item, onClose, onSaved, notify, C, S, isMobile }) {
  const [form, setForm] = useState(() => buildForm(item));
  const [imageFile, setImageFile] = useState(null);
  const [brochureFile, setBrochureFile] = useState(null);
  const [brochureError, setBrochureError] = useState('');
  const [removeBrochure, setRemoveBrochure] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [customTenure, setCustomTenure] = useState('');
  const [customAmount, setCustomAmount] = useState('');

  // The list row may be shortened: load the full product before editing
  useEffect(() => {
    if (!item?.id) return undefined;
    let active = true;
    api.get(`/products/${item.id}`).then(res => {
      if (active && res.data?.data) setForm(buildForm({ ...item, ...res.data.data }));
    }).catch(() => {});
    return () => { active = false; };
  }, [item]);

  const set = (patch) => setForm(prev => ({ ...prev, ...patch }));
  const setDetail = (key, value) => setForm(prev => ({ ...prev, details: { ...prev.details, [key]: value } }));
  const toggle = (list, value) => (list.includes(value) ? list.filter(v => v !== value) : [...list, value]);

  const fields = PRODUCT_FIELDS[form.type] || [];
  const tenureOptions = [...new Set([...POLICY_TENURES, ...form.policy_tenure])];
  const amountOptions = [...new Set([...SUM_INSURED_AMOUNTS, ...form.sum_insured_options])].sort((a, b) => a - b);

  const input = { ...S.input, height: '42px', width: '100%' };
  const grid = { display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '14px' };
  const section = { fontSize: '14px', fontWeight: 900, color: C.teal, margin: '6px 0 0', paddingTop: '14px', borderTop: `1px solid ${C.border}` };

  const chips = (options, selected, onToggle, format = (o) => o) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
      {options.map(o => {
        const active = selected.includes(o);
        return (
          <button
            key={o} type="button" aria-pressed={active} onClick={() => onToggle(o)}
            style={{
              padding: '7px 12px', borderRadius: '10px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer',
              border: `1.5px solid ${active ? C.teal : C.border}`, background: active ? `${C.teal}18` : 'transparent', color: active ? C.teal : C.text
            }}
          >
            {active ? '✓ ' : ''}{format(o)}
          </button>
        );
      })}
    </div>
  );

  const renderField = (f) => {
    const value = form.details[f.key];
    const wide = f.type === 'multi' || f.type === 'textarea';
    return (
      <div key={f.key} style={wide ? { gridColumn: '1 / -1' } : undefined}>
        <label style={S.label}>{f.label}</label>
        {f.type === 'select' && (
          <select value={value || ''} onChange={(e) => setDetail(f.key, e.target.value)} style={input}>
            <option value="">Select</option>
            {f.options.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        )}
        {f.type === 'multi' && chips(f.options, parseList(value), (o) => setDetail(f.key, toggle(parseList(value), o)))}
        {f.type === 'textarea' && (
          <textarea rows={3} value={value || ''} onChange={(e) => setDetail(f.key, e.target.value)} style={{ ...S.input, width: '100%', resize: 'vertical' }} />
        )}
        {(f.type === 'text' || f.type === 'number') && (
          <input type={f.type} min={f.type === 'number' ? 0 : undefined} placeholder={f.placeholder} value={value ?? ''} onChange={(e) => setDetail(f.key, e.target.value)} style={input} />
        )}
      </div>
    );
  };

  const addTenure = () => {
    const value = customTenure.trim();
    if (value && !form.policy_tenure.includes(value)) set({ policy_tenure: [...form.policy_tenure, value] });
    setCustomTenure('');
  };
  const addAmount = () => {
    const value = Number(customAmount);
    if (value > 0 && !form.sum_insured_options.includes(value)) set({ sum_insured_options: [...form.sum_insured_options, value] });
    setCustomAmount('');
  };

  const chooseBrochure = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be chosen again after Remove
    if (!file) return;
    if (!/\.pdf$/i.test(file.name)) return setBrochureError('Please choose a PDF file.');
    if (file.size > MAX_BROCHURE_MB * 1024 * 1024) return setBrochureError(`The PDF must be ${MAX_BROCHURE_MB} MB or smaller.`);
    setBrochureError('');
    setBrochureFile(file);
  };
  const previewBrochure = () => {
    if (!brochureFile) return window.open(form.brochure_url, '_blank', 'noopener,noreferrer');
    const url = URL.createObjectURL(brochureFile);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  // A newly chosen file is dropped first; the saved brochure is removed on save
  const clearBrochure = () => {
    setBrochureError('');
    if (brochureFile) setBrochureFile(null);
    else setRemoveBrochure(true);
  };
  const savedBrochure = !removeBrochure && (form.brochure_name || form.brochure_url);
  const brochureLabel = brochureFile?.name || (savedBrochure ? form.brochure_name || 'Brochure.pdf' : '');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Policy Name is required.');
    if (!form.insurance_provider.trim()) return setError('Insurance Provider is required.');
    if (form.policy_type.length === 0) return setError('Select at least one Policy Type (Individual or Family Floater).');
    if (form.policy_tenure.length === 0) return setError('Select at least one Policy Tenure.');
    if (form.sum_insured_options.length === 0) return setError('Select at least one Sum Assured.');

    // Only the fields of the selected type are saved
    const eligibility = Object.fromEntries(fields.map(f => [f.key, form.details[f.key]]).filter(([, v]) => v !== undefined && v !== '' && v !== null));
    if (form.min_age !== '') eligibility.min_age = Number(form.min_age);
    if (form.max_age !== '') eligibility.max_age = Number(form.max_age);

    const payout = Number(form.commission_value) || 0;
    const payload = {
      name: form.name.trim(),
      category: 'insurance',
      sub_category: getInsuranceTypeTitle(form.type),
      insurance_provider: form.insurance_provider.trim(),
      description: form.description,
      image_url: form.image_url,
      status: form.status,
      is_active: form.status === 'Active',
      policy_type: form.policy_type,
      policy_tenure: form.policy_tenure,
      sum_insured_options: [...form.sum_insured_options].sort((a, b) => a - b),
      premium_amount: form.premium_amount === '' ? 0 : Number(form.premium_amount),
      commission_type: 'fixed',
      commission_value: payout,
      commission_amount: payout,
      min_age: form.min_age === '' ? null : Number(form.min_age),
      max_age: form.max_age === '' ? null : Number(form.max_age),
      eligibility,
      features: fromLines(form.features),
      benefits_list: fromLines(form.benefits),
      documents_required: form.documents_required
    };
    if (removeBrochure && !brochureFile) payload.remove_brochure = true;

    let body = payload;
    const hasFile = !!(imageFile || brochureFile);
    if (hasFile) {
      body = new FormData();
      if (imageFile) body.append('image', imageFile);
      if (brochureFile) body.append('brochure', brochureFile);
      Object.entries(payload).forEach(([key, value]) => {
        if (value === null || value === undefined) return;
        body.append(key, typeof value === 'object' ? JSON.stringify(value) : value);
      });
    }
    const config = hasFile ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined;

    setSaving(true);
    try {
      const res = item ? await api.put(`/products/${item.id}`, body, config) : await api.post('/products', body, config);
      if (!res.data?.success) throw new Error(res.data?.message || 'Failed to save the policy.');
      notify(item ? 'Insurance policy updated successfully!' : 'Insurance policy created successfully!', 'success');
      onSaved();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to save the policy.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <div style={{ background: C.card, borderRadius: '24px', padding: isMobile ? '18px' : '28px', maxWidth: '850px', width: '100%', maxHeight: '90vh', overflowY: 'auto', border: `1px solid ${C.border}`, boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h3 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: 0 }}>{item ? `Edit ${item.name}` : 'Add New Insurance'}</h3>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'transparent', border: 'none', color: C.textLight, cursor: 'pointer' }}><MdClose size={24} /></button>
        </div>

        <form onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={grid}>
            <div>
              <label style={S.label}>Insurance Type *</label>
              <select value={form.type} onChange={(e) => set({ type: e.target.value })} style={{ ...input, fontWeight: 700 }}>
                {INSURANCE_TYPES.map(t => <option key={t.slug} value={t.slug}>{t.title}</option>)}
              </select>
            </div>
            <div>
              <label style={S.label}>Policy Name *</label>
              <input type="text" value={form.name} onChange={(e) => set({ name: e.target.value })} style={input} />
            </div>
            <div>
              <label style={S.label}>Insurance Provider *</label>
              <input type="text" placeholder="e.g. Star Health" value={form.insurance_provider} onChange={(e) => set({ insurance_provider: e.target.value })} style={input} />
            </div>
            <div>
              <label style={S.label}>Status *</label>
              <select value={form.status} onChange={(e) => set({ status: e.target.value })} style={{ ...input, fontWeight: 700 }}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <h4 style={section}>Policy Settings</h4>
          <div>
            <label style={S.label}>Policy Type * (select one or both)</label>
            {chips(POLICY_TYPES, form.policy_type, (o) => set({ policy_type: toggle(form.policy_type, o) }))}
          </div>
          <div>
            <label style={S.label}>Sum Assured Options *</label>
            {chips(amountOptions, form.sum_insured_options, (o) => set({ sum_insured_options: toggle(form.sum_insured_options, o) }), formatSumInsured)}
            <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
              <input type="number" min={0} placeholder="Other amount (₹)" value={customAmount} onChange={(e) => setCustomAmount(e.target.value)} style={{ ...input, maxWidth: '220px' }} />
              <button type="button" onClick={addAmount} style={{ ...S.btn('outline'), padding: '0 16px', cursor: 'pointer' }}>Add</button>
            </div>
          </div>
          <div>
            <label style={S.label}>Policy Tenure Options *</label>
            {chips(tenureOptions, form.policy_tenure, (o) => set({ policy_tenure: toggle(form.policy_tenure, o) }))}
            <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
              <input type="text" maxLength={50} placeholder="Other tenure, e.g. 6 Months" value={customTenure} onChange={(e) => setCustomTenure(e.target.value)} style={{ ...input, maxWidth: '220px' }} />
              <button type="button" onClick={addTenure} style={{ ...S.btn('outline'), padding: '0 16px', cursor: 'pointer' }}>Add</button>
            </div>
          </div>
          <div style={grid}>
            <div>
              <label style={S.label}>Starting Premium (₹)</label>
              <input type="number" min={0} value={form.premium_amount} onChange={(e) => set({ premium_amount: e.target.value })} style={input} />
            </div>
            <div>
              <label style={S.label}>Payout / Incentive per Policy (₹)</label>
              <input type="number" min={0} value={form.commission_value} onChange={(e) => set({ commission_value: e.target.value })} style={input} />
              <span style={{ fontSize: '11.5px', color: C.textLight }}>Partners and employees see this amount.</span>
            </div>
            <div>
              <label style={S.label}>Minimum Entry Age</label>
              <input type="number" min={0} value={form.min_age} onChange={(e) => set({ min_age: e.target.value })} style={input} />
            </div>
            <div>
              <label style={S.label}>Maximum Entry Age</label>
              <input type="number" min={0} value={form.max_age} onChange={(e) => set({ max_age: e.target.value })} style={input} />
            </div>
          </div>

          <h4 style={section}>{getInsuranceTypeTitle(form.type)} Details</h4>
          <div style={grid}>{fields.map(renderField)}</div>

          <h4 style={section}>Description</h4>
          <div style={grid}>
            {[['features', 'Key Features (one per line)'], ['benefits', 'Benefits (one per line)'], ['documents_required', 'Documents Required (one per line)'], ['description', 'Description']].map(([key, label]) => (
              <div key={key}>
                <label style={S.label}>{label}</label>
                <textarea rows={4} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} style={{ ...S.input, width: '100%', resize: 'vertical' }} />
              </div>
            ))}
            <div>
              <label style={S.label}>Image URL</label>
              <input type="text" value={form.image_url} onChange={(e) => set({ image_url: e.target.value })} style={input} />
            </div>
            <div>
              <label style={S.label}>Or Upload Image</label>
              <input type="file" accept="image/*" onChange={(e) => setImageFile(e.target.files?.[0] || null)} style={{ ...input, padding: '8px' }} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="insurance-brochure" style={S.label}>Upload Brochure (PDF)</label>
              <input id="insurance-brochure" type="file" accept=".pdf,application/pdf" onChange={chooseBrochure} style={{ ...input, padding: '8px' }} />
              {brochureLabel ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '8px', padding: '8px 12px', borderRadius: '10px', border: `1px solid ${C.border}` }}>
                  <MdPictureAsPdf size={20} color="#EF4444" style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0, fontSize: '13px', fontWeight: 700, color: C.text, overflowWrap: 'anywhere' }}>
                    {brochureLabel}{brochureFile ? ' (saved when you submit)' : ''}
                  </span>
                  {(brochureFile || form.brochure_url) && <button type="button" onClick={previewBrochure} style={{ background: 'none', border: 'none', color: C.teal, fontSize: '13px', fontWeight: 800, cursor: 'pointer' }}>Preview</button>}
                  <button type="button" onClick={clearBrochure} style={{ background: 'none', border: 'none', color: '#EF4444', fontSize: '13px', fontWeight: 800, cursor: 'pointer' }}>Remove</button>
                </div>
              ) : (
                <span style={{ fontSize: '11.5px', color: C.textLight }}>
                  {removeBrochure ? 'The brochure is removed when you save.' : `PDF only, up to ${MAX_BROCHURE_MB} MB.`}
                </span>
              )}
              {brochureError && <div role="alert" style={{ marginTop: '6px', fontSize: '12.5px', fontWeight: 700, color: '#EF4444' }}>{brochureError}</div>}
            </div>
          </div>

          {error && <div role="alert" style={{ padding: '10px 14px', borderRadius: '10px', background: '#EF444415', color: '#EF4444', fontSize: '13px', fontWeight: 700 }}>{error}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button type="button" onClick={onClose} style={{ ...S.btn('outline'), padding: '10px 20px', cursor: 'pointer' }}>Cancel</button>
            <button type="submit" disabled={saving} style={{ padding: '10px 24px', borderRadius: '10px', border: 'none', background: C.teal, color: '#FFF', fontWeight: 800, cursor: saving ? 'not-allowed' : 'pointer' }}>
              {saving ? 'Saving...' : item ? 'Save Changes' : 'Create Policy'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
