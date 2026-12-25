import React from 'react';
import { AlertCircle } from 'lucide-react';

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
