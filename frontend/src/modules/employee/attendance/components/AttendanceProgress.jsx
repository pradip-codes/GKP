import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ScanFace, ShieldCheck, MapPin, Sparkles } from 'lucide-react';

const PREPARING_STEPS = [
  { label: 'Preparing face scan', sub: 'Setting up a secure check', Icon: ScanFace },
  { label: 'Finding your location', sub: 'Please allow camera and location', Icon: MapPin },
];
const CHECKING_STEPS = [
  { label: 'Verifying your identity', sub: 'Matching your live photo', Icon: ShieldCheck },
  { label: 'Confirming your location', sub: 'Checking office zone', Icon: MapPin },
  { label: 'Almost done', sub: 'Finalizing your attendance', Icon: Sparkles },
];

/** checking = the scan is done and the server is judging it. */
export default function AttendanceProgress({ checking = false }) {
  const steps = checking ? CHECKING_STEPS : PREPARING_STEPS;
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setStepIdx((prev) => Math.min(prev + 1, steps.length - 1));
    }, 1800);
    return () => clearInterval(timer);
  }, [steps]);

  const current = steps[stepIdx];
  const StepIcon = current.Icon;

  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 0, scale: 0.94, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, y: -8 }}
      transition={{ duration: 0.28, ease: 'easeOut' }}
      style={{
        background: 'linear-gradient(180deg, #FFFFFF 0%, #F0FDF4 100%)',
        borderRadius: '26px',
        padding: '38px 28px 32px',
        width: '100%',
        maxWidth: '360px',
        border: '1px solid #BBF7D0',
        boxShadow: '0 24px 48px -14px rgba(5, 150, 105, 0.24), 0 8px 20px -6px rgba(15, 23, 42, 0.12)',
        textAlign: 'center',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      {/* Animated Radar + Face Scan Emblem */}
      <div style={{ position: 'relative', width: '124px', height: '124px', margin: '0 auto 22px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {/* Expanding pulse ring 1 */}
        <motion.div
          animate={{ scale: [0.85, 1.38], opacity: [0.55, 0] }}
          transition={{ duration: 2, repeat: Infinity, ease: 'easeOut' }}
          style={{ position: 'absolute', inset: '10px', borderRadius: '50%', border: '2px solid #10B981' }}
        />
        {/* Expanding pulse ring 2 */}
        <motion.div
          animate={{ scale: [0.85, 1.38], opacity: [0.45, 0] }}
          transition={{ duration: 2, repeat: Infinity, ease: 'easeOut', delay: 1 }}
          style={{ position: 'absolute', inset: '10px', borderRadius: '50%', border: '2px solid #34D399' }}
        />
        {/* Rotating orbital arc */}
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 1.5, repeat: Infinity, ease: 'linear' }}
          style={{
            position: 'absolute',
            inset: '14px',
            borderRadius: '50%',
            border: '3px solid rgba(16, 185, 129, 0.16)',
            borderTopColor: '#059669',
            borderRightColor: '#10B981',
          }}
        />
        {/* Glowing inner orb with scan beam */}
        <div
          style={{
            position: 'relative',
            width: '76px',
            height: '76px',
            borderRadius: '50%',
            background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
            boxShadow: '0 10px 24px -4px rgba(5, 150, 105, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <motion.div
            animate={{ y: [-38, 38, -38] }}
            transition={{ duration: 1.9, repeat: Infinity, ease: 'easeInOut' }}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              height: '3px',
              background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.95), transparent)',
              boxShadow: '0 0 10px rgba(255,255,255,0.9)',
            }}
          />
          <AnimatePresence mode="wait">
            <motion.div
              key={stepIdx}
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.22 }}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF' }}
            >
              <StepIcon size={34} strokeWidth={2} />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Animated Status Text */}
      <div style={{ minHeight: '50px' }}>
        <AnimatePresence mode="wait">
          <motion.div
            key={stepIdx}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.24 }}
          >
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#064E3B', letterSpacing: '-0.01em' }}>
              {current.label}
            </div>
            <div style={{ fontSize: '13.5px', color: '#4B5563', marginTop: '4px', fontWeight: 500 }}>
              {current.sub}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Shimmer Progress Bar */}
      <div style={{ height: '6px', borderRadius: '999px', background: '#DCFCE7', overflow: 'hidden', marginTop: '20px', position: 'relative' }}>
        <motion.div
          animate={{ x: ['-100%', '220%'] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            width: '45%',
            height: '100%',
            borderRadius: '999px',
            background: 'linear-gradient(90deg, #10B981, #059669, #34D399)',
          }}
        />
      </div>

      {/* Subtle Bouncing Dots */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', marginTop: '14px' }}>
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            animate={{ y: [0, -5, 0], opacity: [0.4, 1, 0.4] }}
            transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.16, ease: 'easeInOut' }}
            style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#059669', display: 'inline-block' }}
          />
        ))}
      </div>
    </motion.div>
  );
}
