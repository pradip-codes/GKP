import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, User, ZoomIn } from 'lucide-react';

// Shown in a mirrored preview, so the person's own left is on the left of the screen
const GUIDE = {
  CENTER: { text: 'Look straight at the screen', Icon: User },
  LEFT: { text: 'Slowly turn your head to your left', Icon: ArrowLeft },
  RIGHT: { text: 'Slowly turn your head to your right', Icon: ArrowRight },
  CLOSER: { text: 'Look straight and move closer', Icon: ZoomIn },
};

const GET_READY_MS = 1500; // time to fit the face in the oval before the first instruction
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
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not read a frame'))), 'image/jpeg', 0.85);
});

/**
 * Records the head movements chosen by the server and hands the frames to onComplete.
 * Starts by itself when the camera is ready. It makes no decision itself; the backend checks everything.
 */
export default function LocalLivenessState({ steps, onComplete, onError, onUserCancel, isMobile }) {
  const videoRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [stepIndex, setStepIndex] = useState(-1); // -1 = getting ready

  // The callbacks change identity when the parent renders; the camera and recording must not restart because of that
  const onErrorRef = useRef(onError);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onErrorRef.current = onError;
    onCompleteRef.current = onComplete;
  }, [onError, onComplete]);

  useEffect(() => {
    let alive = true;
    let stream = null;

    const record = async () => {
      const frames = [];
      await wait(GET_READY_MS);
      for (let step = 0; step < steps.length; step++) {
        if (!alive) return;
        setStepIndex(step);
        await wait(REACTION_MS);
        for (let i = 0; i < FRAMES_PER_STEP; i++) {
          if (!alive) return;
          frames.push({ step, blob: await grabFrame(videoRef.current) });
          await wait(FRAME_GAP_MS);
        }
      }
      if (alive) onCompleteRef.current(frames);
    };

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera is not available in this browser');
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (!alive) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      } catch (err) {
        if (alive) onErrorRef.current(new Error(`Camera could not start: ${err.message}`));
        return;
      }
      if (!alive) return;
      setReady(true);
      try {
        await record();
      } catch (err) {
        if (alive) onErrorRef.current(new Error(`Recording failed: ${err.message}`));
      }
    };
    start();

    return () => {
      alive = false;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [steps]);

  const running = stepIndex >= 0;
  const guide = ready ? GUIDE[running ? steps[stepIndex] : 'CENTER'] : null;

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
