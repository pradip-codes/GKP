import React from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { getAttendanceFailure } from '../attendanceMessages';

export default function AttendanceFailure({ code, onRetry, onClose }) {
  const { title, message } = getAttendanceFailure(code);

  return (
    <motion.div
      role="alert"
      initial={{ opacity: 0, scale: 0.96, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96, y: 10 }}
      transition={{ duration: 0.28, ease: 'easeOut' }}
      style={{
        background: '#FFFFFF', borderRadius: '24px', padding: '32px 28px 24px', width: '100%', maxWidth: '420px',
        border: '1px solid #E7EAF0', boxShadow: '0 20px 40px -15px rgba(0, 0, 0, 0.15)', textAlign: 'center'
      }}
    >
      <div style={{ width: '72px', height: '72px', borderRadius: '50%', background: '#FEE2E2', color: '#DC2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '18px' }}>
        <AlertCircle size={38} />
      </div>
      <h2 style={{ margin: '0 0 8px', fontSize: '21px', fontWeight: 800, color: '#111827' }}>{title}</h2>
      <p style={{ margin: '0 0 24px', fontSize: '14.5px', color: '#64748B', lineHeight: 1.5 }}>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        style={{
          width: '100%', height: '50px', borderRadius: '14px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '15px',
          fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginBottom: '10px'
        }}
      >
        <RefreshCw size={18} /> Try Again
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
