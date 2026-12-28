import React, { useState, useEffect, useMemo, useCallback } from 'react';
import api from '../../../services/api';
import { useTheme } from '../../../contexts/ThemeContext';
import { Search, Trash2, X } from 'lucide-react';

const NO_BANK = 'no-bank'; // insurance policies and other products without a bank
const MAX_PARTNER_ROWS = 200;
const ALL_PARTNERS = 'all-partners'; // rates that are not for one partner

const rowsOf = (res) => {
  const data = res.data?.data;
  return Array.isArray(data) ? data : (data?.items || data?.rows || []);
};

// The API returns at most 1000 rows per page
const fetchAll = async (url, params) => {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const batch = rowsOf(await api.get(url, { params: { ...params, page, limit: 1000 } }));
    rows.push(...batch);
    if (batch.length < 1000) return rows;
  }
};

const partnerName = (p) => `${p.first_name || ''} ${p.last_name || ''}`.trim() || p.partner_code || 'Partner';
const bankKey = (row) => String(row.bank_id || NO_BANK);
const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;
const rateText = (r) => (r.commission_type === 'percentage' ? `${Number(r.commission_value)}%` : money(r.commission_value));
const matches = (text, search) => text.toLowerCase().includes(search.trim().toLowerCase());

/** Checkbox list with search. Enter ticks the first result that is not ticked yet. */
function MultiSelect({ step, title, options, selected, onChange, placeholder, emptyText, ui }) {
  const [search, setSearch] = useState('');
  const chosen = useMemo(() => new Set(selected), [selected]);
  const visible = useMemo(
    () => options.filter(o => matches(`${o.label} ${o.hint || ''}`, search)),
    [options, search]
  );
  const allVisibleChosen = visible.length > 0 && visible.every(o => chosen.has(o.id));

  const toggle = (id) => onChange(chosen.has(id) ? selected.filter(x => x !== id) : [...selected, id]);
  const toggleAll = () => {
    const ids = new Set(visible.map(o => o.id));
    onChange(allVisibleChosen ? selected.filter(id => !ids.has(id)) : [...new Set([...selected, ...ids])]);
  };
  const handleEnter = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const next = search.trim() && visible.find(o => !chosen.has(o.id));
    if (next) {
      onChange([...selected, next.id]);
      setSearch('');
    }
  };

  return (
    <div style={{ ...ui.card, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: 14, color: ui.text }}>{step}. {title}</strong>
        <span style={{ fontSize: 12, fontWeight: 700, color: selected.length ? ui.accent : ui.muted }}>{selected.length} selected</span>
      </div>
      <div style={{ ...ui.field, display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px' }}>
        <Search size={15} color={ui.muted} />
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          onKeyDown={handleEnter}
          placeholder={placeholder}
          aria-label={placeholder}
          style={{ border: 'none', background: 'transparent', padding: '10px 0', color: ui.text, fontSize: 13, width: '100%', outline: 'none' }}
        />
      </div>
      {visible.length > 0 && (
        <label style={{ ...ui.option, fontWeight: 800, borderBottom: `1px solid ${ui.border}` }}>
          <input type="checkbox" checked={allVisibleChosen} onChange={toggleAll} />
          Select all{search.trim() ? ' results' : ''} ({visible.length})
        </label>
      )}
      <div style={{ height: 240, overflowY: 'auto' }}>
        {visible.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', fontSize: 13, color: ui.muted }}>
            {options.length ? 'No match found.' : emptyText}
          </div>
        ) : visible.map(o => (
          <label key={o.id} style={ui.option}>
            <input type="checkbox" checked={chosen.has(o.id)} onChange={() => toggle(o.id)} />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontWeight: 700 }}>{o.label}</span>
              {o.hint && <span style={{ fontSize: 11, color: ui.muted }}>{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** Every commission of one partner, listed under its bank. */
function PartnerCommissions({ group, notice, onRemove, onClose, ui }) {
  const [bank, setBank] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const banks = new Map();
  group.rates.forEach(r => {
    const entry = banks.get(bankKey(r)) || { id: bankKey(r), name: r.bank_name || 'Insurance / Other (no bank)', rates: [] };
    entry.rates.push(r);
    banks.set(entry.id, entry);
  });
  const bankList = [...banks.values()].sort((a, b) => a.name.localeCompare(b.name));
  const chosen = banks.has(bank) ? bank : ''; // the chosen bank may have lost its last commission
  const shown = bankList
    .filter(b => !chosen || b.id === chosen)
    .map(b => ({ ...b, rates: b.rates.filter(r => matches(`${b.name} ${r.product_name}`, search)) }))
    .filter(b => b.rates.length);
  const field = { ...ui.field, padding: '10px 14px', color: ui.text, fontSize: 13, minWidth: 0 };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, zIndex: 9999 }}>
      <div role="dialog" aria-modal="true" aria-label={`Commissions of ${group.name}`} onClick={e => e.stopPropagation()}
        style={{ ...ui.card, width: '100%', maxWidth: 640, maxHeight: '88vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', color: ui.text }}>
        <div style={{ padding: 16, display: 'flex', justifyContent: 'space-between', gap: 12, borderBottom: `1px solid ${ui.border}` }}>
          <div>
            <strong style={{ fontSize: 16 }}>{group.name}</strong>
            <div style={{ fontSize: 12, color: ui.muted }}>{[group.code, `${group.rates.length} commission${group.rates.length === 1 ? '' : 's'}`].filter(Boolean).join(' • ')}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ border: 'none', background: 'transparent', color: ui.muted, cursor: 'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ padding: '12px 16px', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <select value={chosen} onChange={e => setBank(e.target.value)} aria-label="Bank" style={{ ...field, flex: '1 1 180px' }}>
            <option value="">All banks ({bankList.length})</option>
            {bankList.map(b => <option key={b.id} value={b.id}>{b.name} ({b.rates.length})</option>)}
          </select>
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search bank or product" aria-label="Search bank or product" style={{ ...field, flex: '1 1 200px' }} />
        </div>
        {notice && !notice.ok && <div role="alert" style={{ padding: '0 16px 12px', color: '#ef4444', fontSize: 13, fontWeight: 700 }}>{notice.text}</div>}
        <div style={{ overflowY: 'auto', padding: '0 16px 16px' }}>
          {shown.length === 0 && <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: ui.muted }}>No match found.</div>}
          {shown.map(b => (
            <section key={b.id} style={{ marginBottom: 12 }}>
              <div style={{ ...ui.field, borderRadius: 8, padding: '8px 12px', fontSize: 13, fontWeight: 800 }}>{b.name} ({b.rates.length})</div>
              {b.rates.map(r => (
                <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 12px', borderBottom: `1px solid ${ui.border}`, fontSize: 13 }}>
                  <span style={{ flex: 1, minWidth: 0 }}>{r.product_name}</span>
                  <strong style={{ color: '#10b981' }}>{rateText(r)}</strong>
                  <button type="button" onClick={() => onRemove(r)} title="Remove" aria-label={`Remove commission on ${r.product_name}`}
                    style={{ padding: '6px 9px', borderRadius: 8, border: 'none', background: '#ef444415', color: '#ef4444', cursor: 'pointer' }}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function AssignCommission() {
  const { C, isDark } = useTheme();
  const [partners, setPartners] = useState([]);
  const [products, setProducts] = useState([]);
  const [rates, setRates] = useState([]);
  const [partnerIds, setPartnerIds] = useState([]);
  const [bankIds, setBankIds] = useState([]);
  const [productIds, setProductIds] = useState([]);
  const [amount, setAmount] = useState('');
  const [rateSearch, setRateSearch] = useState('');
  const [openPartner, setOpenPartner] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const border = isDark ? '#1f1f1f' : C.border;
  const ui = {
    border,
    text: C.text,
    muted: C.textMid,
    accent: C.primary,
    card: { background: isDark ? '#0f0f0f' : '#ffffff', border: `1px solid ${border}`, borderRadius: 16 },
    field: { background: isDark ? '#161616' : '#f8fafc', border: `1px solid ${border}`, borderRadius: 12 },
    option: { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 4px', fontSize: 13, color: C.text, cursor: 'pointer' }
  };

  const showError = (err, fallback) => setNotice({ ok: false, text: err.response?.data?.message || fallback });

  const loadRates = useCallback(async () => {
    setRates(rowsOf(await api.get('/admin/commission-rules')));
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [partnerRows, productRows] = await Promise.all([
          fetchAll('/admin/partners'),
          fetchAll('/products', { is_active: 'true' }),
          loadRates()
        ]);
        setPartners(partnerRows);
        setProducts(productRows);
      } catch (err) {
        showError(err, 'Could not load partners and products. Please refresh the page.');
      } finally {
        setLoading(false);
      }
    })();
  }, [loadRates]);

  const partnerOptions = useMemo(() => partners.map(p => ({
    id: p.id, label: partnerName(p), hint: [p.partner_code, p.mobile].filter(Boolean).join(' • ')
  })), [partners]);

  // Banks come from the products, so every bank listed has something to assign
  const bankOptions = useMemo(() => {
    const banks = new Map();
    products.forEach(p => {
      const id = bankKey(p);
      const bank = banks.get(id) || { id, label: p.bank_id ? (p.bank_name || 'Bank') : 'Insurance / Other (no bank)', count: 0 };
      bank.count += 1;
      banks.set(id, bank);
    });
    return [...banks.values()]
      .sort((a, b) => a.label.localeCompare(b.label))
      .map(b => ({ id: b.id, label: b.label, hint: `${b.count} product${b.count === 1 ? '' : 's'}` }));
  }, [products]);

  const productOptions = useMemo(() => products
    .filter(p => bankIds.includes(bankKey(p)))
    .map(p => ({
      id: p.id, label: p.name, hint: [p.bank_name, String(p.category || '').replace(/_/g, ' ')].filter(Boolean).join(' • ')
    })), [products, bankIds]);

  const handleBanks = (ids) => {
    setBankIds(ids);
    // Never keep a hidden product ticked after its bank is removed
    const allowed = new Set(products.filter(p => ids.includes(bankKey(p))).map(p => p.id));
    setProductIds(prev => prev.filter(id => allowed.has(id)));
  };

  const validAmount = amount !== '' && Number.isFinite(Number(amount)) && Number(amount) >= 0;
  const canSave = !saving && partnerIds.length > 0 && productIds.length > 0 && validAmount;

  const handleAssign = async (e) => {
    e.preventDefault();
    if (!canSave) return;
    const summary = `${money(amount)} for ${productIds.length} product(s) to ${partnerIds.length} partner(s)`;
    if (partnerIds.length * productIds.length > 1
      && !window.confirm(`Assign ${summary}? This replaces any commission already set for them.`)) return;

    setSaving(true);
    setNotice(null);
    try {
      await api.post('/admin/commission-rules/bulk', {
        partner_ids: partnerIds,
        product_ids: productIds,
        commission_type: 'fixed',
        commission_value: Number(amount)
      });
      setNotice({ ok: true, text: `Assigned ${summary}.` });
      setProductIds([]);
      setAmount('');
      await loadRates();
    } catch (err) {
      showError(err, 'Could not assign the commission.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (rate) => {
    if (!window.confirm(`Remove the commission on ${rate.product_name}? The partner payout goes back to the default.`)) return;
    setNotice(null);
    try {
      await api.delete(`/admin/commission-rules/${rate.id}`);
      setRates(prev => prev.filter(r => r.id !== rate.id));
    } catch (err) {
      showError(err, 'Could not remove the commission.');
    }
  };

  // One row per partner; its commissions open in a popup
  const partnerGroups = useMemo(() => {
    const groups = new Map();
    rates.forEach(r => {
      const id = r.partner_id || ALL_PARTNERS;
      const group = groups.get(id) || { id, name: r.partner_id ? partnerName(r) : 'All partners', code: r.partner_code || '', rates: [], banks: new Set() };
      group.rates.push(r);
      group.banks.add(bankKey(r));
      groups.set(id, group);
    });
    return [...groups.values()].sort((x, y) => x.name.localeCompare(y.name));
  }, [rates]);
  const shownGroups = useMemo(() => partnerGroups.filter(g => matches(
    `${g.name} ${g.code} ${g.rates.map(r => `${r.bank_name || ''} ${r.product_name}`).join(' ')}`, rateSearch
  )), [partnerGroups, rateSearch]);
  const openGroup = partnerGroups.find(g => g.id === openPartner);
  const closePartner = useCallback(() => setOpenPartner(null), []);
  const openCommissions = (id) => { setNotice(null); setOpenPartner(id); };

  if (loading) return <div style={{ ...ui.card, padding: 40, textAlign: 'center', color: ui.muted }}>Loading partners and products...</div>;

  const cell = { padding: '12px 16px' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {notice && (
        <div role="status" style={{ background: notice.ok ? '#10b98115' : '#ef444415', border: `1px solid ${notice.ok ? '#10b98140' : '#ef444440'}`, color: notice.ok ? '#10b981' : '#ef4444', padding: '12px 16px', borderRadius: 12, fontSize: 13, fontWeight: 700 }}>
          {notice.text}
        </div>
      )}

      <form onSubmit={handleAssign} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
          <MultiSelect ui={ui} step={1} title="Partners" options={partnerOptions} selected={partnerIds} onChange={setPartnerIds}
            placeholder="Search name, code or mobile" emptyText="No partners found." />
          <MultiSelect ui={ui} step={2} title="Banks" options={bankOptions} selected={bankIds} onChange={handleBanks}
            placeholder="Search bank" emptyText="No banks found." />
          <MultiSelect ui={ui} step={3} title="Products" options={productOptions} selected={productIds} onChange={setProductIds}
            placeholder="Search product" emptyText="Select a bank first." />
        </div>
        <div style={{ ...ui.card, padding: 16, display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label style={{ fontSize: 14, fontWeight: 800, color: ui.text, display: 'flex', flexDirection: 'column', gap: 8, flex: '1 1 220px' }}>
            4. Commission amount (₹)
            <input
              type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="e.g. 200"
              style={{ ...ui.field, padding: '11px 14px', color: ui.text, fontSize: 14 }}
            />
          </label>
          <button type="submit" disabled={!canSave}
            style={{ padding: '12px 24px', borderRadius: 12, border: 'none', background: ui.accent, color: '#fff', fontWeight: 800, fontSize: 13, cursor: canSave ? 'pointer' : 'not-allowed', opacity: canSave ? 1 : 0.5 }}>
            {saving ? 'Assigning...' : 'Assign Commission'}
          </button>
        </div>
      </form>

      <div style={{ ...ui.card, overflow: 'hidden' }}>
        <div style={{ padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 15, color: ui.text }}>Assigned commissions ({shownGroups.length} partner{shownGroups.length === 1 ? '' : 's'})</strong>
          <input
            type="text" value={rateSearch} onChange={e => setRateSearch(e.target.value)}
            placeholder="Search partner, bank or product" aria-label="Search assigned commissions"
            style={{ ...ui.field, padding: '10px 14px', color: ui.text, fontSize: 13, minWidth: 260 }}
          />
        </div>
        {shownGroups.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', fontSize: 13, color: ui.muted }}>
            {rates.length ? 'No match found.' : 'No commission assigned yet. Partners see ₹0.'}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13, color: ui.text }}>
              <thead>
                <tr style={{ borderTop: `1px solid ${border}`, borderBottom: `1px solid ${border}`, color: ui.muted, fontSize: 11, textTransform: 'uppercase' }}>
                  <th style={cell}>Partner</th>
                  <th style={cell}>Banks</th>
                  <th style={cell}>Products</th>
                  <th style={{ ...cell, textAlign: 'right' }}>Commissions</th>
                </tr>
              </thead>
              <tbody>
                {shownGroups.slice(0, MAX_PARTNER_ROWS).map(g => (
                  <tr key={g.id} onClick={() => openCommissions(g.id)} style={{ borderBottom: `1px solid ${border}`, cursor: 'pointer' }}>
                    <td style={cell}>
                      <div style={{ fontWeight: 700 }}>{g.name}</div>
                      <div style={{ fontSize: 11, color: ui.muted }}>{g.code}</div>
                    </td>
                    <td style={cell}>{g.banks.size}</td>
                    <td style={cell}>{g.rates.length}</td>
                    <td style={{ ...cell, textAlign: 'right' }}>
                      <button type="button" aria-label={`View commissions of ${g.name}`} onClick={e => { e.stopPropagation(); openCommissions(g.id); }}
                        style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${ui.accent}`, background: 'transparent', color: ui.accent, fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shownGroups.length > MAX_PARTNER_ROWS && (
              <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: ui.muted }}>
                Showing the first {MAX_PARTNER_ROWS}. Search to find the rest.
              </div>
            )}
          </div>
        )}
      </div>
      {openGroup && <PartnerCommissions key={openGroup.id} group={openGroup} notice={notice} onRemove={handleRemove} onClose={closePartner} ui={ui} />}
    </div>
  );
}
