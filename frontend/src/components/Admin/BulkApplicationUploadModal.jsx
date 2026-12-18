import React, { useMemo, useRef, useState } from 'react';
import { Upload, FileSpreadsheet, X, CheckCircle2, AlertTriangle, Loader2, Download } from 'lucide-react';
import api from '../../services/api';

const MAX_BYTES = 15 * 1024 * 1024;

const TEMPLATE_HEADERS = [
  'Application ID', 'Bank Application Number', 'IPA Stage', 'KYC Stage', 'VKYC Link', 'Dispatch Status',
  'Final Status', 'Card Approval Stage', 'Card Activation Stage', 'Current Stage', 'Digital Card Issued',
  'Bank Current Lead Status', 'User Remark', 'Bank Remark', 'Primary Decline Code', 'Secondary Decline Code',
  'Decline Reason'
];

const STATUS_META = {
  update: { label: 'Will update', bg: '#DBEAFE', color: '#1E40AF' },
  updated: { label: 'Updated', bg: '#D1FAE5', color: '#065F46' },
  no_change: { label: 'No change', bg: '#F2F4F7', color: '#475467' },
  not_found: { label: 'Not found', bg: '#FEF3C7', color: '#92400E' },
  missing_id: { label: 'No Application ID', bg: '#FEF3C7', color: '#92400E' },
  duplicate: { label: 'Duplicate row', bg: '#FEF3C7', color: '#92400E' },
  ambiguous: { label: 'Bank no. on many apps', bg: '#FEE2E2', color: '#991B1B' },
  failed: { label: 'Failed', bg: '#FEE2E2', color: '#991B1B' }
};

/**
 * BulkApplicationUploadModal — update applications in bulk from an Excel / CSV file.
 * Rows are matched by the "Application ID" column; only non-empty cells are written.
 * Step 1: Preview (nothing saved, shows old → new per field). Step 2: Apply.
 */
export default function BulkApplicationUploadModal({ isOpen, onClose, onUploaded, onOpenHdfcMis }) {
  const fileInputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [rowFilter, setRowFilter] = useState('all');

  const report = result || preview;
  const visibleRows = useMemo(() => {
    const rows = report?.rows || [];
    if (rowFilter === 'all') return rows;
    if (rowFilter === 'changes') return rows.filter(r => r.status === 'update' || r.status === 'updated');
    if (rowFilter === 'problems') return rows.filter(r => !['update', 'updated', 'no_change'].includes(r.status) || (r.errors || []).length);
    return rows;
  }, [report, rowFilter]);

  if (!isOpen) return null;

  const reset = () => {
    setFile(null); setBusy(false); setProgress(0); setPreview(null); setResult(null); setErrorMsg(''); setRowFilter('all');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };
  const handleClose = () => { if (busy) return; reset(); onClose && onClose(); };

  const handleFileChange = (e) => {
    const f = e.target.files?.[0];
    setErrorMsg(''); setPreview(null); setResult(null);
    if (!f) { setFile(null); return; }
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) {
      setErrorMsg('Only Excel (.xlsx, .xls) and CSV (.csv) files are allowed.');
      setFile(null); if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (f.size > MAX_BYTES) {
      setErrorMsg('File is too large. Maximum allowed size is 15 MB.');
      setFile(null); if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setFile(f);
  };

  const send = async (mode) => {
    if (!file || busy) return;
    setBusy(true); setProgress(0); setErrorMsg('');
    const formData = new FormData();
    formData.append('mode', mode);
    formData.append('file', file);
    try {
      const res = await api.post('/admin/applications/bulk-upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 300000,
        onUploadProgress: (evt) => { if (evt.total) setProgress(Math.round((evt.loaded / evt.total) * 100)); }
      });
      const data = { ...(res.data?.data || {}), message: res.data?.message || '' };
      if (mode === 'apply') {
        setResult(data);
        setRowFilter('all');
        onUploaded && onUploaded(data);
      } else {
        setPreview(data);
        setRowFilter(data.to_update ? 'changes' : 'all');
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || err.response?.data?.error || err.message || 'Upload failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const csv = `${TEMPLATE_HEADERS.join(',')}\nAPP2026121500000,,,,,,,,,,,,,,,,\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'bulk_application_update_template.csv';
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const stat = (label, value, color) => (
    <div style={{ flex: '1 1 90px', background: '#F9FAFB', border: '1px solid #EAECF0', borderRadius: 10, padding: '8px 10px' }}>
      <div style={{ fontSize: 11, color: '#667085', fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 800, color: color || '#101828' }}>{value ?? 0}</div>
    </div>
  );

  return (
    <div onClick={handleClose} style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: report ? 900 : 560, maxHeight: '92vh', overflowY: 'auto', background: '#fff', borderRadius: 16, boxShadow: '0 24px 60px rgba(0,0,0,0.35)', padding: 24, fontFamily: "'Inter', sans-serif" }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#101828' }}>Upload Bulk Application</h3>
            <p style={{ margin: '6px 0 0', fontSize: 12.5, color: '#667085', lineHeight: 1.5 }}>
              Upload an Excel (.xlsx, .xls) or CSV file with an <strong>Application ID</strong> column, or the bank
              <strong> application dump</strong> with its <strong>APPLICATION_REFERENCE_NUMBER</strong> column (matched to the
              Bank Application Number / Bank Ref Number). Only the cells that have a value are updated — <strong>empty / NA cells never change anything</strong>.
            </p>
          </div>
          <button onClick={handleClose} disabled={busy} style={{ background: 'none', border: 'none', cursor: busy ? 'not-allowed' : 'pointer', color: '#667085', padding: 4 }} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        {!result && (
          <>
            <label style={{ display: 'block', border: '2px dashed #D0D5DD', borderRadius: 12, padding: '20px 16px', textAlign: 'center', cursor: busy ? 'not-allowed' : 'pointer', background: '#F9FAFB' }}>
              <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} disabled={busy} style={{ display: 'none' }} />
              {file ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#101828', fontSize: 13.5, fontWeight: 700 }}>
                  <FileSpreadsheet size={20} color="#0E9384" /> {file.name}
                  <span style={{ color: '#98A2B3', fontWeight: 500 }}>({(file.size / 1024).toFixed(1)} KB)</span>
                </div>
              ) : (
                <div style={{ color: '#475467', fontSize: 13 }}>
                  <Upload size={22} style={{ marginBottom: 6 }} />
                  <div style={{ fontWeight: 700 }}>Click to choose a file</div>
                  <div style={{ fontSize: 11, marginTop: 4, color: '#98A2B3' }}>.xlsx, .xls, .csv — max 15 MB, 5,000 rows</div>
                </div>
              )}
            </label>

            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 10, fontSize: 12 }}>
              <button type="button" onClick={downloadTemplate} style={{ background: 'none', border: 'none', padding: 0, color: '#0E9384', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
                <Download size={14} /> Download sample template
              </button>
              {onOpenHdfcMis && (
                <button type="button" onClick={() => { reset(); onOpenHdfcMis(); }} style={{ background: 'none', border: 'none', padding: 0, color: '#475467', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}>
                  Uploading an HDFC MIS file? Use HDFC MIS upload
                </button>
              )}
            </div>
            <div style={{ fontSize: 11.5, color: '#667085', marginTop: 8, lineHeight: 1.5 }}>
              Tip: export the applications, edit the stage / remark columns and upload the same file. With the Application ID
              file, customer details, product/bank, Status and amounts are never changed. With the bank dump, only the dump
              columns (customer name, state, pin code, IPA / VKYC / KYC status, final decision, decline code, ...) are updated.
            </div>
          </>
        )}

        {busy && (
          <div style={{ marginTop: 14 }}>
            <div style={{ height: 6, background: '#EAECF0', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{ width: `${progress < 100 ? progress : 100}%`, height: '100%', background: '#0E9384', transition: 'width .2s' }} />
            </div>
            <div style={{ fontSize: 12, color: '#667085', marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={14} style={{ animation: 'spin 0.8s linear infinite' }} />
              {progress < 100 ? `Uploading… ${progress}%` : 'Checking rows against the database…'}
            </div>
          </div>
        )}

        {errorMsg && (
          <div style={{ marginTop: 14, padding: '10px 12px', background: '#FEF3F2', border: '1px solid #FECDCA', borderRadius: 10, color: '#B42318', fontSize: 13, display: 'flex', gap: 8 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} /> {errorMsg}
          </div>
        )}

        {report && (
          <div style={{ marginTop: 16 }}>
            <div style={{ padding: '10px 12px', borderRadius: 10, fontSize: 13, fontWeight: 700, display: 'flex', gap: 8, alignItems: 'center', background: result ? '#ECFDF3' : '#EFF8FF', border: `1px solid ${result ? '#ABEFC6' : '#B2DDFF'}`, color: result ? '#067647' : '#175CD3' }}>
              {result ? <CheckCircle2 size={16} /> : <FileSpreadsheet size={16} />}
              {report.message}{!result && ' Nothing has been saved yet.'}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              {stat('Rows in file', report.total_rows)}
              {stat('Matched', report.matched, '#0E9384')}
              {result ? stat('Updated', report.updated, '#067647') : stat('Will update', report.to_update, '#175CD3')}
              {stat('No change', report.no_change)}
              {stat('Not found', report.not_found, report.not_found ? '#B54708' : undefined)}
              {report.ambiguous ? stat('Ambiguous', report.ambiguous, '#B42318') : null}
              {result && report.failed ? stat('Failed', report.failed, '#B42318') : null}
            </div>

            <div style={{ fontSize: 12, color: '#475467', marginTop: 10, lineHeight: 1.6 }}>
              <div><strong>Matched on:</strong> {report.id_column}{report.match_mode === 'bank_reference' ? ' → Bank Application Number / Bank Ref Number' : ''}</div>
              <div><strong>Columns that update the application:</strong> {(report.recognised_columns || []).map(c => c.header).join(', ') || '—'}</div>
              {(report.ignored_columns || []).length > 0 && (
                <div><strong>Ignored columns</strong> (read-only or not recognised): {report.ignored_columns.join(', ')}</div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
              {[['changes', result ? 'Updated' : 'Will update'], ['problems', 'Problems'], ['all', 'All rows']].map(([k, label]) => (
                <button key={k} type="button" onClick={() => setRowFilter(k)} style={{ padding: '5px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: 'pointer', border: `1px solid ${rowFilter === k ? '#0E9384' : '#D0D5DD'}`, background: rowFilter === k ? '#0E9384' : '#fff', color: rowFilter === k ? '#fff' : '#344054' }}>
                  {label}
                </button>
              ))}
            </div>

            <div style={{ marginTop: 8, border: '1px solid #EAECF0', borderRadius: 10, maxHeight: 320, overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#F9FAFB', position: 'sticky', top: 0 }}>
                    {['Row', report.match_mode === 'bank_reference' ? 'Bank Ref → Application' : 'Application ID', 'Result', 'Changes (old → new)'].map(h => (
                      <th key={h} style={{ textAlign: 'left', padding: '8px 10px', color: '#475467', fontWeight: 700, borderBottom: '1px solid #EAECF0' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.length === 0 ? (
                    <tr><td colSpan={4} style={{ padding: 16, textAlign: 'center', color: '#98A2B3' }}>No rows in this view.</td></tr>
                  ) : visibleRows.map(r => {
                    const meta = STATUS_META[r.status] || STATUS_META.no_change;
                    return (
                      <tr key={r.row} style={{ borderBottom: '1px solid #F2F4F7', verticalAlign: 'top' }}>
                        <td style={{ padding: '8px 10px', color: '#667085' }}>{r.row}</td>
                        <td style={{ padding: '8px 10px', fontWeight: 700, color: '#101828', whiteSpace: 'nowrap' }}>
                          {r.reference_number && r.reference_number !== r.application_id && (
                            <div style={{ fontWeight: 500, color: '#667085', fontSize: 11 }}>{r.reference_number}</div>
                          )}
                          {r.application_id || '—'}
                        </td>
                        <td style={{ padding: '8px 10px' }}>
                          <span style={{ padding: '3px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: meta.bg, color: meta.color, whiteSpace: 'nowrap' }}>{meta.label}</span>
                        </td>
                        <td style={{ padding: '8px 10px', color: '#344054' }}>
                          {(r.changes || []).map((c, i) => (
                            <div key={i}>
                              <strong>{c.field}:</strong>{' '}
                              <span style={{ color: '#B42318', textDecoration: 'line-through' }}>{c.old || '(empty)'}</span>{' → '}
                              <span style={{ color: '#067647', fontWeight: 700 }}>{c.new}</span>
                            </div>
                          ))}
                          {(r.errors || []).map((e, i) => <div key={`e${i}`} style={{ color: '#B54708' }}>⚠ {e}</div>)}
                          {!(r.changes || []).length && !(r.errors || []).length && <span style={{ color: '#98A2B3' }}>—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {report.rows_truncated && <div style={{ fontSize: 11, color: '#98A2B3', marginTop: 6 }}>Showing the first 2,000 rows of the report.</div>}
          </div>
        )}

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
          {result ? (
            <>
              <button type="button" onClick={reset} style={{ padding: '9px 16px', borderRadius: 10, border: '1px solid #D0D5DD', background: '#fff', color: '#344054', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Upload another file</button>
              <button type="button" onClick={handleClose} style={{ padding: '9px 16px', borderRadius: 10, border: 'none', background: '#0E9384', color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}>Done</button>
            </>
          ) : (
            <>
              <button type="button" onClick={handleClose} disabled={busy} style={{ padding: '9px 16px', borderRadius: 10, border: '1px solid #D0D5DD', background: '#fff', color: '#344054', fontSize: 13, fontWeight: 700, cursor: busy ? 'not-allowed' : 'pointer' }}>Cancel</button>
              {!preview ? (
                <button type="button" onClick={() => send('preview')} disabled={!file || busy} style={{ padding: '9px 16px', borderRadius: 10, border: 'none', background: !file || busy ? '#98A2B3' : '#0E9384', color: '#fff', fontSize: 13, fontWeight: 800, cursor: !file || busy ? 'not-allowed' : 'pointer' }}>
                  Preview Changes
                </button>
              ) : (
                <button type="button" onClick={() => send('apply')} disabled={busy || !preview.to_update} style={{ padding: '9px 16px', borderRadius: 10, border: 'none', background: busy || !preview.to_update ? '#98A2B3' : '#0E9384', color: '#fff', fontSize: 13, fontWeight: 800, cursor: busy || !preview.to_update ? 'not-allowed' : 'pointer' }}>
                  {preview.to_update ? `Apply ${preview.to_update} Update${preview.to_update === 1 ? '' : 's'}` : 'Nothing to update'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
