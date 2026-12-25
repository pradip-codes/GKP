import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { formatNumber } from './seniorHr.api';

const SEARCH_DELAY_MS = 300;

/** Status chip: colour plus text, never colour alone. */
export function StatusChip({ map, value }) {
  const { label, tone } = map[value] || { label: value || 'Unknown', tone: 'none' };
  return <span className={`shr-chip is-${tone}`}>{label}</span>;
}

export function LoadError({ message, onRetry }) {
  return (
    <div className="shr-error" role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      <span>{message}</span>
      <button type="button" className="shr-btn" onClick={onRetry}>Try again</button>
    </div>
  );
}

export function Select({ label, value, onChange, options }) {
  return (
    <label className="shr-field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        {/* A value from the address bar that is not in the list stays visible */}
        {value && !options.some((o) => o.value === value) && <option value={value}>{value}</option>}
      </select>
    </label>
  );
}

/** Search box that reports the text shortly after typing stops. Give it a new key to empty it from outside. */
export function SearchField({ value, onSearch, placeholder }) {
  const [term, setTerm] = useState(value);
  const sent = useRef(value);
  useEffect(() => {
    const text = term.trim();
    if (text === sent.current) return undefined;
    const timer = setTimeout(() => { sent.current = text; onSearch(text); }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [term, onSearch]);
  return (
    <label className="shr-field shr-search">
      <span>Search</span>
      <Search size={16} aria-hidden="true" />
      <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder={placeholder} maxLength={80} />
    </label>
  );
}

/** data: { rows, total, page, limit, total_pages } */
export function Pager({ data, page, onPage }) {
  const first = (data.page - 1) * data.limit + 1;
  return (
    <div className="shr-pager">
      <span className="shr-muted" role="status">
        {data.rows.length > 0 ? `${formatNumber(first)}–${formatNumber(first + data.rows.length - 1)} of ${formatNumber(data.total)}` : `${formatNumber(data.total)} found`}
      </span>
      <button type="button" className="shr-icon-btn" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
      <button type="button" className="shr-icon-btn" disabled={page >= data.total_pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
    </div>
  );
}

/** Page tabs for an element with id shr-tab-panel. Arrow keys move between them. */
export function Tabs({ label, tabs, value, onChange }) {
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = tabs[(tabs.findIndex((t) => t.key === value) + step + tabs.length) % tabs.length].key;
    onChange(next);
    document.getElementById(`shr-tab-${next}`)?.focus();
  };
  return (
    <div className="shr-tabs shr-page-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" id={`shr-tab-${t.key}`} aria-selected={value === t.key} aria-controls="shr-tab-panel" tabIndex={value === t.key ? 0 : -1} onClick={() => onChange(t.key)}>{t.label}</button>
      ))}
    </div>
  );
}

/** Native modal dialog: keeps the focus inside, closes with Escape unless busy. */
export function Modal({ title, subtitle, busy = false, onClose, onSubmit, footer, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el.open) el.showModal();
    return () => el.close();
  }, []);
  const Body = onSubmit ? 'form' : 'div';
  return (
    <dialog ref={dialog} className="shr-dialog" aria-label={title} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
      <Body onSubmit={onSubmit}>
        <header className="shr-drawer-head">
          <div><h2>{title}</h2>{subtitle && <p className="shr-muted">{subtitle}</p>}</div>
          <button type="button" className="shr-icon-btn" onClick={onClose} disabled={busy} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="shr-dialog-body">{children}</div>
        {footer && <footer className="shr-dialog-foot">{footer}</footer>}
      </Body>
    </dialog>
  );
}

/** Modal form. onSubmit may throw an Error; its message is shown and the form stays open. */
export function FormDialog({ title, subtitle, submitLabel, busyLabel = 'Saving…', danger = false, onSubmit, onClose, children }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title} subtitle={subtitle} busy={busy} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" className="shr-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className={`shr-btn ${danger ? 'is-danger' : 'is-primary'}`} disabled={busy}>{busy ? busyLabel : submitLabel}</button>
        </>
      )}
    >
      {children}
      {error && <p className="shr-form-error" role="alert">{error}</p>}
    </Modal>
  );
}
