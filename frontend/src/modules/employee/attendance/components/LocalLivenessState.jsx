import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Camera, ScanFace, ZoomIn } from 'lucide-react';

// Shown in a mirrored preview, so the person's own left is on the left of the screen
const GUIDE = {
  CENTER: { text: 'Look straight at the screen', Icon: ScanFace },
  LEFT: { text: 'Slowly turn your head to your left', Icon: ArrowLeft },
  RIGHT: { text: 'Slowly turn your head to your right', Icon: ArrowRight },
  CLOSER: { text: 'Look straight and move closer', Icon: ZoomIn },
};

const REACTION_MS = 1100; // time to read the instruction and start moving
const FRAMES_PER_STEP = 5;
const FRAME_GAP_MS = 350;
const MAX_SIDE = 640;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const grabFrame = (video) => new Promise((resolve, reject) => {
  const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  // Not mirrored: the server needs the true left and right
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not read a camera frame'))), 'image/jpeg', 0.85);
});

/**
 * Records the head movements chosen by the server and hands the frames to onComplete.
 * It makes no decision itself; the backend checks everything.
 */
export default function LocalLivenessState({ steps, onComplete, onError, onUserCancel, isMobile }) {
  const videoRef = useRef(null);
  const aliveRef = useRef(true);
  const [ready, setReady] = useState(false);
  const [stepIndex, setStepIndex] = useState(-1); // -1 = not started

  // The callbacks change identity when the parent renders; the camera must not restart because of that
  const onErrorRef = useRef(onError);
  useEffect(() => { onErrorRef.current = onError; }, [onError]);

  useEffect(() => {
    let stream = null;
    aliveRef.current = true;
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera is not available in this browser');
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (!aliveRef.current) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        if (aliveRef.current) setReady(true);
      } catch (err) {
        if (aliveRef.current) onErrorRef.current(new Error(`Camera could not start: ${err.message}`));
      }
    };
    start();
    return () => {
      aliveRef.current = false;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const record = useCallback(async () => {
    try {
      const frames = [];
      for (let step = 0; step < steps.length; step++) {
        setStepIndex(step);
        await wait(REACTION_MS);
        for (let i = 0; i < FRAMES_PER_STEP; i++) {
          if (!aliveRef.current) return;
          frames.push({ step, blob: await grabFrame(videoRef.current) });
          await wait(FRAME_GAP_MS);
        }
      }
      if (aliveRef.current) onComplete(frames);
    } catch (err) {
      if (aliveRef.current) onErrorRef.current(err);
    }
  }, [steps, onComplete]);

  const running = stepIndex >= 0;
  const guide = running ? GUIDE[steps[stepIndex]] : null;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96, y: 10 }}
      transition={{ duration: 0.28, ease: 'easeOut' }}
      style={{
        background: '#FFFFFF', borderRadius: '24px', padding: isMobile ? '16px 14px' : '24px', width: '100%', maxWidth: '520px',
        maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', border: '1px solid #E5E7EB',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
        <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: '#ecfdf5', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Camera size={18} />
        </div>
        <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#111827', flex: 1 }}>Face Liveness Check</h2>
        <span style={{ fontSize: '12px', fontWeight: 800, color: '#10b981', background: '#ecfdf5', border: '1px solid #d1fae5', padding: '3px 10px', borderRadius: '12px' }}>1 of 4</span>
      </div>

      <div style={{ position: 'relative', width: '100%', aspectRatio: isMobile ? '3 / 4' : '4 / 3', maxHeight: '58vh', borderRadius: '16px', overflow: 'hidden', background: '#0F172A' }}>
        <video ref={videoRef} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
        <div style={{
          position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', height: '74%', aspectRatio: '3 / 4', borderRadius: '50%',
          border: `4px solid ${running ? '#16C784' : '#FFFFFF'}`, boxShadow: '0 0 0 999px rgba(15, 23, 42, 0.45)', pointerEvents: 'none',
        }} />
        {guide && (
          <div role="status" aria-live="assertive" style={{
            position: 'absolute', left: '12px', right: '12px', top: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
            background: 'rgba(17, 24, 39, 0.88)', color: '#FFFFFF', borderRadius: '14px', padding: '12px 14px', fontSize: '16px', fontWeight: 700,
          }}>
            <guide.Icon size={24} style={{ flexShrink: 0 }} />
            <span>{guide.text}</span>
          </div>
        )}
      </div>

      <div aria-hidden="true" style={{ display: 'flex', gap: '6px', margin: '14px 0' }}>
        {steps.map((step, i) => (
          <span key={`${step}-${i}`} style={{ flex: 1, height: '6px', borderRadius: '3px', background: i <= stepIndex ? '#10b981' : '#E5E7EB' }} />
        ))}
      </div>

      {!running && (
        <>
          <p style={{ margin: '0 0 14px', fontSize: '13.5px', color: '#475569', lineHeight: 1.5 }}>
            Fit your face inside the oval in good light, then press Start. Follow each instruction on the screen. It takes about 12 seconds.
          </p>
          <button
            type="button"
            onClick={record}
            disabled={!ready}
            style={{
              width: '100%', padding: '14px 20px', border: 'none', borderRadius: '14px', fontSize: '15px', fontWeight: 700, color: '#FFFFFF',
              background: ready ? '#059669' : '#94A3B8', cursor: ready ? 'pointer' : 'wait',
            }}
          >
            {ready ? 'Start' : 'Starting camera...'}
          </button>
        </>
      )}
      <button
        type="button"
        onClick={onUserCancel}
        style={{ display: 'block', margin: '10px auto 0', background: 'transparent', border: 'none', color: '#6B7280', fontSize: '13.5px', fontWeight: 600, cursor: 'pointer', padding: '8px 12px' }}
      >
        Cancel
      </button>
    </motion.div>
  );
}
