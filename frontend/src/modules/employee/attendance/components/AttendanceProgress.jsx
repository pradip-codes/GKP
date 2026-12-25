import React from 'react';
import { motion } from 'framer-motion';

export default function AttendanceProgress() {
  return (
    <motion.div
      role="status"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      style={{
        background: '#FFFFFF', borderRadius: '20px', padding: '40px 28px', width: '100%', maxWidth: '360px',
        border: '1px solid #E5E7EB', boxShadow: '0 20px 40px -15px rgba(0, 0, 0, 0.15)', textAlign: 'center'
      }}
    >
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}
        style={{ width: '56px', height: '56px', borderRadius: '50%', border: '4px solid #E5E7EB', borderTopColor: '#10b981', margin: '0 auto 18px' }}
      />
      <div style={{ fontSize: '17px', fontWeight: 700, color: '#111827' }}>Please wait...</div>
    </motion.div>
  );
}
