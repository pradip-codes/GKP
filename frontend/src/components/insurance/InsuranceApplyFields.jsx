import React from 'react';
import {
  CHILD_TYPES, FAMILY_FLOATER, GENDERS, MARITAL_STATUSES, MAX_CHILDREN,
  formatSumInsured, getAllowedPolicyTypes, getSpouseRelation, getSumInsuredOptions, getTenureOptions
} from '../../utils/insuranceConfig';

/** Policy part of the insurance apply form: only options the Super Admin configured on the product. */
export default function InsuranceApplyFields({ product, value, onChange, errors = {}, C, S, isMobile = false }) {
  const policyTypes = getAllowedPolicyTypes(product);
  const amounts = getSumInsuredOptions(product);
  const tenures = getTenureOptions(product);
  const relation = getSpouseRelation(value.gender);
  const isFamily = value.policy_type === FAMILY_FLOATER;

  const set = (patch) => onChange({ ...value, ...patch });
  const setChild = (index, patch) => set({ children: value.children.map((c, i) => (i === index ? { ...c, ...patch } : c)) });

  const fieldStyle = (key) => ({ ...S.input, height: '44px', fontSize: '14px', width: '100%', borderColor: errors[key] ? C.red : C.border });
  const errorText = (key) => errors[key]
    ? <span style={{ fontSize: '11.5px', color: C.red, marginTop: '4px', display: 'block' }}>{errors[key]}</span>
    : null;
  const row = { display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '12px' };
  const digits = (v) => v.replace(/\D/g, '').slice(0, 3);

  const select = (key, label, options, format = (o) => o) => (
    <div>
      <label style={S.label}>{label} *</label>
      <select value={value[key]} onChange={(e) => set({ [key]: e.target.value })} style={fieldStyle(key)}>
        <option value="">Select {label}</option>
        {options.map(o => <option key={o} value={o}>{format(o)}</option>)}
      </select>
      {errorText(key)}
    </div>
  );

  return (
    <>
      <div style={row}>
        {amounts.length > 0 ? select('sum_insured', 'Sum Assured', amounts, formatSumInsured) : (
          <div>
            <label style={S.label}>Sum Assured (₹) *</label>
            <input
              type="text" inputMode="numeric" value={value.sum_insured} placeholder="Enter amount"
              onChange={(e) => set({ sum_insured: e.target.value.replace(/\D/g, '').slice(0, 12) })}
              style={fieldStyle('sum_insured')}
            />
            {errorText('sum_insured')}
          </div>
        )}
        {tenures.length > 0 ? select('policy_tenure', 'Policy Tenure', tenures) : (
          <div>
            <label style={S.label}>Policy Tenure *</label>
            <input
              type="text" value={value.policy_tenure} maxLength={50} placeholder="e.g. 1 Year"
              onChange={(e) => set({ policy_tenure: e.target.value })}
              style={fieldStyle('policy_tenure')}
            />
            {errorText('policy_tenure')}
          </div>
        )}
      </div>

      <div>
        <label style={S.label}>Policy Type *</label>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '6px' }}>
          {policyTypes.map(type => (
            <label key={type} style={{
              display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', borderRadius: '12px', flex: 1, minWidth: '140px',
              border: `2px solid ${value.policy_type === type ? C.primary : C.border}`,
              background: value.policy_type === type ? `${C.primary}0D` : C.card,
              cursor: 'pointer', fontSize: '13.5px', fontWeight: 700, color: C.text
            }}>
              <input type="radio" name="insurance_policy_type" checked={value.policy_type === type} onChange={() => set({ policy_type: type })} />
              {type}
            </label>
          ))}
        </div>
        {policyTypes.length === 0 && !errors.policy_type && (
          <span style={{ fontSize: '12px', color: C.red }}>Policy Type is not configured for this policy. Please contact the administrator.</span>
        )}
        {errorText('policy_type')}
      </div>

      {isFamily && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '14px', borderRadius: '14px', border: `1px solid ${C.border}`, background: C.bgSecondary }}>
          <div style={{ fontSize: '13px', fontWeight: 800, color: C.text }}>Family Details</div>
          <div style={row}>
            {select('gender', 'Gender', GENDERS)}
            {select('marital_status', 'Marital Status', MARITAL_STATUSES)}
          </div>

          {value.marital_status === 'Married' && (
            <div style={row}>
              <div>
                <label style={S.label}>{relation} Name *</label>
                <input type="text" value={value.spouse_name} maxLength={100} onChange={(e) => set({ spouse_name: e.target.value })} style={fieldStyle('spouse_name')} />
                {errorText('spouse_name')}
              </div>
              <div>
                <label style={S.label}>{relation} Age *</label>
                <input type="text" inputMode="numeric" value={value.spouse_age} onChange={(e) => set({ spouse_age: digits(e.target.value) })} style={fieldStyle('spouse_age')} />
                {errorText('spouse_age')}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 700, color: C.textMid }}>Children ({value.children.length}/{MAX_CHILDREN})</span>
            {value.children.length < MAX_CHILDREN && (
              <button
                type="button"
                onClick={() => set({ children: [...value.children, { type: '', name: '', age: '' }] })}
                style={{ ...S.btn('outline'), padding: '7px 14px', fontSize: '12.5px', borderRadius: '10px', cursor: 'pointer', fontWeight: 700 }}
              >
                + Add Child
              </button>
            )}
          </div>

          {value.children.map((child, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : '1fr 1.6fr 0.7fr auto', gap: '10px', alignItems: 'start' }}>
              <div>
                <label style={S.label}>Child {i + 1} *</label>
                <select value={child.type} onChange={(e) => setChild(i, { type: e.target.value })} style={fieldStyle(`child_${i}_type`)}>
                  <option value="">Select</option>
                  {CHILD_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                {errorText(`child_${i}_type`)}
              </div>
              <div>
                <label style={S.label}>Name *</label>
                <input type="text" value={child.name} maxLength={100} onChange={(e) => setChild(i, { name: e.target.value })} style={fieldStyle(`child_${i}_name`)} />
                {errorText(`child_${i}_name`)}
              </div>
              <div>
                <label style={S.label}>Age *</label>
                <input type="text" inputMode="numeric" value={child.age} onChange={(e) => setChild(i, { age: digits(e.target.value) })} style={fieldStyle(`child_${i}_age`)} />
                {errorText(`child_${i}_age`)}
              </div>
              <button
                type="button"
                aria-label={`Remove child ${i + 1}`}
                onClick={() => set({ children: value.children.filter((_, idx) => idx !== i) })}
                style={{ marginTop: '24px', height: '40px', padding: '0 12px', borderRadius: '10px', border: 'none', background: `${C.red}15`, color: C.red, fontWeight: 800, cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
