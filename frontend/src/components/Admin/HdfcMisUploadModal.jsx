import React, { useRef, useState } from 'react';
import { Upload, FileSpreadsheet, X, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import api from '../../services/api';

const MAX_BYTES = 15 * 1024 * 1024;

/**
 * HdfcMisUploadModal — Bulk HDFC Bank MIS upload (.xlsx/.xls/.csv).
 * Posts multipart 'file' to POST /admin/applications/bulk-upload-hdfc and
 * renders the Total / Matched / Skipped summary returned by the backend.
 */
export default function HdfcMisUploadModal({ isOpen, onClose, onUploaded }) {
  const fileInputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const reset = () => {
    setFile(null);
    setUploading(false);
    setProgress(0);
    setResult(null);
    setErrorMsg('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    if (uploading) return;
    reset();
    onClose && onClose();
  };

  const handleFileChange = (e) => {
    const f = e.target.files?.[0];
    setErrorMsg('');
    setResult(null);
    if (!f) { setFile(null); return; }
    const okExt = /\.(xlsx|xls|csv)$/i.test(f.name);
    if (!okExt) {
      setErrorMsg('Only Excel (.xlsx, .xls) and CSV (.csv) files are allowed.');
      setFile(null);
      return;
    }
    if (f.size > MAX_BYTES) {
      setErrorMsg('File is too large. Maximum allowed size is 15 MB.');
      setFile(null);
      return;
    }
    setFile(f);
  };

  const handleUpload = async () => {
    if (!file || uploading) return;
    setUploading(true);
    setProgress(0);
    setErrorMsg('');
    setResult(null);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await api.post('/admin/applications/bulk-upload-hdfc', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (evt.total) setProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      });
      const data = res.data?.data || {};
      setResult({
        total_rows: data.total_rows ?? 0,
        matched_updated: data.matched_updated ?? 0,
        unmatched_or_non_hdfc_skipped: data.unmatched_or_non_hdfc_skipped ?? 0,
        skipped_app_numbers: data.skipped_app_numbers || [],
        message: res.data?.message || 'Upload complete'
      });
      setUploading(false);
      setProgress(100);
      onUploaded && onUploaded(data);
    } catch (err) {
      setUploading(false);
      setErrorMsg(
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        'Upload failed. Please try again.'
      );
    }
  };

  return (
    <div
      onClick={handleClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 10000,
        background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 520,
          background: '#fff', borderRadius: 16,
          boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
          padding: '24px', fontFamily: "'Inter', sans-serif"
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#101828' }}>
              Upload Bulk Application — HDFC MIS
            </h3>
            <p style={{ margin: '6px 0 0', fontSize: 12, color: '#667085' }}>
              Upload the HDFC MIS file (.xlsx, .xls, .csv). Rows are matched by <strong>APP No</strong> and only non-empty cells are updated.
            </p>
          </div>
          <button onClick={handleClose} disabled={uploading} style={{ background: 'none', border: 'none', cursor: uploading ? 'wait' : 'pointer', color: '#667085', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        {/* File picker */}
        <div
          onClick={() => !uploading && fileInputRef.current?.click()}
          style={{
            border: '2px dashed #D0D5DD', borderRadius: 12, padding: '28px 16px',
            textAlign: 'center', cursor: uploading ? 'wait' : 'pointer',
            background: file ? '#F0FDF4' : '#F9FAFB',
            borderColor: file ? '#12B76A' : '#D0D5DD',
            transition: 'all 0.15s ease'
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />
          <FileSpreadsheet size={28} color={file ? '#12B76A' : '#98A2B3'} style={{ marginBottom: 8 }} />
          {file ? (
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#027A48' }}>{file.name}</div>
              <div style={{ fontSize: 11, color: '#667085', marginTop: 4 }}>{(file.size / 1024).toFixed(1)} KB</div>
            </div>
          ) : (
            <div style={{ fontSize: 13, color: '#667085' }}>
              Click to select file or drag it here
              <div style={{ fontSize: 11, marginTop: 4, color: '#98A2B3' }}>.xlsx, .xls, .csv — max 15 MB</div>
            </div>
          )}
        </div>

        {errorMsg && (
          <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'flex-start', background: '#FEF3F2', border: '1px solid #FDA29B', borderRadius: 10, padding: '10px 12px', color: '#B42318', fontSize: 12, fontWeight: 600 }}>
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Progress */}
        {uploading && (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: '#475467', marginBottom: 5 }}>
              <span className="inline-flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> Uploading…</span>
              <span>{progress}%</span>
            </div>
            <div style={{ height: 8, borderRadius: 99, background: '#EAECF0', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${progress}%`, background: 'linear-gradient(90deg,#0d9488,#14b8a6)', transition: 'width 0.2s ease' }} />
            </div>
          </div>
        )}

        {/* Result summary */}
        {result && (
          <div style={{ marginTop: 14, border: '1px solid #A6F4C5', background: '#ECFDF3', borderRadius: 12, padding: '14px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <CheckCircle2 size={17} color="#027A48" />
              <span style={{ fontSize: 13, fontWeight: 800, color: '#027A48' }}>{result.message}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {[
                { label: 'Total Rows', value: result.total_rows, color: '#101828' },
                { label: 'Matched & Updated', value: result.matched_updated, color: '#027A48' },
                { label: 'Unmatched / Non-HDFC Skipped', value: result.unmatched_or_non_hdfc_skipped, color: '#B54708' }
              ].map(s => (
                <div key={s.label} style={{ background: '#fff', border: '1px solid #D1FADF', borderRadius: 10, padding: '10px 8px', textAlign: 'center' }}>
                  <div style={{ fontSize: 18, fontWeight: 900, color: s.color }}>{s.value}</div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: '#667085', marginTop: 2 }}>{s.label}</div>
                </div>
              ))}
            </div>
            {result.skipped_app_numbers?.length > 0 && (
              <div style={{ marginTop: 10, fontSize: 11, color: '#B54708' }}>
                Skipped APP No(s): {result.skipped_app_numbers.slice(0, 10).join(', ')}
                {result.skipped_app_numbers.length > 10 ? ` +${result.skipped_app_numbers.length - 10} more` : ''}
              </div>
            )}
          </div>
        )}

        {/* Actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button
            onClick={handleClose}
            disabled={uploading}
            style={{ padding: '9px 18px', borderRadius: 10, border: '1px solid #D0D5DD', background: '#fff', color: '#344054', fontSize: 13, fontWeight: 700, cursor: uploading ? 'wait' : 'pointer' }}
          >
            {result ? 'Close' : 'Cancel'}
          </button>
          {!result && (
            <button
              onClick={handleUpload}
              disabled={!file || uploading}
              style={{
                padding: '9px 20px', borderRadius: 10, border: 'none',
                background: file && !uploading ? '#0d9488' : '#98A2B3',
                color: '#fff', fontSize: 13, fontWeight: 800,
                cursor: file && !uploading ? 'pointer' : 'not-allowed',
                display: 'inline-flex', alignItems: 'center', gap: 7
              }}
            >
              <Upload size={14} /> {uploading ? 'Uploading…' : 'Upload & Update'}
            </button>
          )}
          {result && (
            <button
              onClick={() => { reset(); }}
              style={{ padding: '9px 18px', borderRadius: 10, border: 'none', background: '#0d9488', color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}
            >
              Upload Another
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
