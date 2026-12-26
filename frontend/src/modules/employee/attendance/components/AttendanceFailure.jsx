import React from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, Camera, Lightbulb, RefreshCw } from 'lucide-react';
import { getAttendanceFailure, needsFacePhoto } from '../attendanceMessages';

export default function AttendanceFailure({ code, detail, onRetry, onEnroll, onClose }) {
  const addPhoto = onEnroll && needsFacePhoto(code);
  const { title, message, tip, detail: safeDetail } = getAttendanceFailure(code, detail);

  return (
    <motion.div
      role="alert"
      initial={{ opacity: 0, scale: 0.94, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, y: 10 }}
      transition={{ duration: 0.28, ease: 'easeOut' }}
      style={{
        background: '#FFFFFF', borderRadius: '24px', padding: '32px 26px 24px', width: '100%', maxWidth: '420px',
        border: '1px solid #FECACA', boxShadow: '0 24px 48px -15px rgba(220, 38, 38, 0.2)', textAlign: 'center'
      }}
    >
      <motion.div
        animate={{ scale: [1, 1.08, 1] }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        style={{ width: '72px', height: '72px', borderRadius: '50%', background: '#FEE2E2', color: '#DC2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '16px', boxShadow: '0 8px 18px -6px rgba(220, 38, 38, 0.35)' }}
      >
        <AlertCircle size={38} />
      </motion.div>
      <h2 style={{ margin: '0 0 8px', fontSize: '21px', fontWeight: 800, color: '#111827' }}>{title}</h2>
      <p style={{ margin: '0 0 14px', fontSize: '14.5px', color: '#475569', lineHeight: 1.5 }}>{message}</p>

      {/* Specific failure reason */}
      {safeDetail && (
        <div
          style={{
            margin: '0 0 14px',
            padding: '10px 14px',
            borderRadius: '12px',
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#991B1B',
            fontSize: '13px',
            fontWeight: 600,
            lineHeight: 1.45,
            textAlign: 'left',
          }}
        >
          <span style={{ fontWeight: 800 }}>Reason: </span>{safeDetail}
        </div>
      )}

      {/* Actionable tip */}
      {tip && (
        <div
          style={{
            margin: '0 0 22px',
            padding: '10px 14px',
            borderRadius: '12px',
            background: '#F0FDF4',
            border: '1px solid #BBF7D0',
            color: '#166534',
            fontSize: '12.5px',
            fontWeight: 500,
            lineHeight: 1.45,
            display: 'flex',
            alignItems: 'flex-start',
            gap: '8px',
            textAlign: 'left',
          }}
        >
          <Lightbulb size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#059669' }} />
          <span>{tip}</span>
        </div>
      )}

      <button
        type="button"
        onClick={addPhoto ? onEnroll : onRetry}
        style={{
          width: '100%', height: '50px', borderRadius: '14px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '15px',
          fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginBottom: '10px',
          boxShadow: '0 8px 16px -6px rgba(5, 150, 105, 0.4)'
        }}
      >
        {addPhoto ? <><Camera size={18} /> Add Face Photo</> : <><RefreshCw size={18} /> Try Again</>}
      </button>
      <button
        type="button"
        onClick={onClose}
        style={{ width: '100%', height: '44px', borderRadius: '14px', border: '1px solid #E5E7EB', background: '#FFFFFF', color: '#374151', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
      >
        Go Back
      </button>
    </motion.div>
  );
}
