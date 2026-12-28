import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTheme } from '../../contexts/ThemeContext';
import { searchBanks } from '../../utils/bankSearch';

/**
 * Bank name field: search and select from all Indian banks. A bank that is not listed can still be typed.
 * `as` is the input to draw (a plain input by default); other props go to it.
 */
export default function BankSelect({ value, onChange, as: Input = 'input', disabled, wrapStyle, ...props }) {
  const { C } = useTheme();
  const listId = useId();
  const list = useRef(null);
  const [query, setQuery] = useState(null); // null while closed
  const [active, setActive] = useState(0);
  const open = query !== null;
  const typed = (query || '').trim().replace(/\s+/g, ' ');
  const options = useMemo(() => {
    if (!open) return [];
    const found = searchBanks(typed);
    const rows = found.map((name) => ({ name, label: name }));
    if (typed.length >= 3 && !found.some((name) => name.toLowerCase() === typed.toLowerCase())) rows.push({ name: typed, label: `Not in the list? Use “${typed}”` });
    return rows;
  }, [open, typed]);

  useEffect(() => { list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' }); }, [active]);

  const close = () => { setQuery(null); setActive(0); };
  const choose = (option) => { onChange(option.name); close(); };
  const show = () => { if (!disabled && !open) { setQuery(''); setActive(0); } };
  // Leaving the field keeps the last selected bank, unless a full bank name was typed
  const leave = () => {
    const exact = typed && options.find((o) => o.name === o.label && o.name.toLowerCase() === typed.toLowerCase());
    if (exact) onChange(exact.name);
    close();
  };
  const onKeyDown = (e) => {
    if (!open) { if (e.key === 'ArrowDown') { e.preventDefault(); show(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, Math.min(options.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))); }
    else if (e.key === 'Enter') { e.preventDefault(); if (options[active]) choose(options[active]); }
    else if (e.key === 'Escape') { e.stopPropagation(); close(); }
  };

  return (
    <div style={{ position: 'relative', ...wrapStyle }}>
      <Input {...props} type="text" role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        autoComplete="off" maxLength={100} disabled={disabled} value={open && query ? query : value || ''} placeholder={props.placeholder || 'Search and select your bank'}
        onFocus={(e) => { e.target.select(); show(); }} onClick={show} onBlur={leave} onKeyDown={onKeyDown}
        onChange={(e) => { setQuery(e.target.value); setActive(0); }} />
      {open && (
        <div id={listId} ref={list} role="listbox" onMouseDown={(e) => e.preventDefault()}
          style={{ position: 'absolute', zIndex: 50, top: 'calc(100% + 4px)', left: 0, right: 0, maxHeight: '240px', overflowY: 'auto', background: C.card, border: `1px solid ${C.border}`, borderRadius: '10px', boxShadow: '0 10px 28px rgba(0,0,0,0.18)' }}>
          {options.map((option, i) => (
            <div key={option.label} id={`${listId}-${i}`} role="option" aria-selected={option.name === value} onClick={() => choose(option)} onMouseMove={() => { if (i !== active) setActive(i); }}
              style={{ padding: '10px 12px', fontSize: '13px', cursor: 'pointer', color: option.name === value ? C.primary : C.text, fontWeight: option.name === value || option.label !== option.name ? 700 : 500, background: i === active ? C.bgSecondary : 'transparent' }}>
              {option.label}
            </div>
          ))}
          {!options.length && <div style={{ padding: '10px 12px', fontSize: '13px', color: C.textMid }}>No bank found.</div>}
        </div>
      )}
    </div>
  );
}
