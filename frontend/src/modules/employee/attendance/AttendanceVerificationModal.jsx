import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import attendanceService from '../../../services/attendance.service';
import acquireLocation from './acquireLocation';
import { scanErrorCode } from './attendanceMessages';

import AttendanceProgress from './components/AttendanceProgress';
import LocalLivenessState from './components/LocalLivenessState';
import AttendanceSuccess from './components/AttendanceSuccess';
import AttendanceFailure from './components/AttendanceFailure';

const LivenessState = React.lazy(() => import('./components/LivenessState'));

const failureCodeOf = (err) => {
  const { reason, message, code, errors } = err?.response?.data || {};
  if (reason) return reason;
  if (code) return code;
  if (typeof errors === 'string') return errors; // check-in and check-out send their code here
  if (/already been started/i.test(message || '')) return 'ALREADY_MARKED';
  if (/not checked in/i.test(message || '')) return 'CHECK_IN_REQUIRED';
  if (/outside/i.test(message || '')) return 'OUTSIDE_BUILDING';
  if (/no face/i.test(message || '')) return 'NO_FACE_DETECTED';
  if (/multiple face/i.test(message || '')) return 'MULTIPLE_FACES';
  if (/spoof|live face/i.test(message || '')) return 'SPOOF_DETECTED';
  if (/network|unreachable/i.test(err?.message || '') || err?.isNetworkError) return 'NETWORK_ERROR';
  if (err?.response?.status === 410) return 'SESSION_EXPIRED';
  if (err?.response?.status === 503) return 'LIVENESS_PROVIDER_ERROR';
  return err?.code || 'GENERAL';
};

const failureDetailOf = (err) => {
  const data = err?.response?.data || {};
  return data.message || data.detail || data.error || err?.message || '';
};

/**
 * Opens straight into the scan. The location is read in the background at the same time.
 * The employee sees only: scan -> animated wait -> marked / why it failed. Keep technical details out of this UI.
 */
export default function AttendanceVerificationModal({
  isOpen,
  onClose,
  onSuccess,
  onEnroll, // opens the face photo step when the employee has no face photo yet
  actionType = 'CHECK_IN', // 'CHECK_IN' | 'CHECK_OUT' | 'VERIFY_CHECK_OUT'
  user
}) {
  const [view, setView] = useState('WAITING'); // 'WAITING' | 'SCANNING' | 'SUCCESS' | 'FAILURE'
  const [failureCode, setFailureCode] = useState('GENERAL');
  const [failureDetail, setFailureDetail] = useState('');
  const [scan, setScan] = useState(null); // { providerSessionId, region, steps }; steps is null when the server uses AWS
  const [verificationResult, setVerificationResult] = useState(null);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 768 : false);

  // The attempt in progress: { sessionId, providerSessionId, credentials, location }. Results of older attempts are ignored.
  const attemptRef = useRef(null);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const stopAttempt = useCallback(() => {
    attemptRef.current?.location.cancel();
    attemptRef.current = null;
  }, []);

  const failAttempt = useCallback((attempt, err) => {
    if (!attempt || attemptRef.current !== attempt) return;
    console.error('Attendance failed:', err);
    stopAttempt();
    setFailureCode(failureCodeOf(err));
    setFailureDetail(failureDetailOf(err));
    setView('FAILURE');
  }, [stopAttempt]);

  const startAttempt = useCallback(async () => {
    stopAttempt();
    const attempt = { location: acquireLocation() };
    attemptRef.current = attempt;
    setVerificationResult(null);
    setScan(null);
    setView('WAITING');

    // Do not let the person finish the scan when the location has already failed
    attempt.location.promise.catch((err) => failAttempt(attempt, err));

    try {
      const sessionRes = await attendanceService.createVerificationSession();
      if (attemptRef.current !== attempt) return;
      const session = sessionRes?.data || sessionRes;
      attempt.sessionId = session?.sessionId || session?.session_id;
      if (!attempt.sessionId) throw new Error('No verification session returned');

      const scanRes = await attendanceService.initiateLivenessSession(attempt.sessionId);
      if (attemptRef.current !== attempt) return;
      const data = scanRes?.data || scanRes;
      const providerSessionId = String(data?.providerSessionId || data?.provider_session_id || '').trim();
      if (providerSessionId.length < 36) throw new Error('No scan session returned');

      attempt.providerSessionId = providerSessionId;
      attempt.credentials = data.credentials;
      setScan({
        providerSessionId,
        region: data.region || import.meta.env.VITE_AWS_REGION || 'ap-south-1',
        steps: data.engine === 'local' ? data.steps : null
      });
      setView('SCANNING');
    } catch (err) {
      failAttempt(attempt, err);
    }
  }, [stopAttempt, failAttempt]);

  useEffect(() => {
    if (!isOpen) return undefined;
    startAttempt();
    return stopAttempt;
  }, [isOpen, startAttempt, stopAttempt]);

  // Credentials for the AWS widget
  const livenessConfig = useMemo(() => ({
    credentialProvider: async () => {
      const attempt = attemptRef.current;
      if (!attempt?.sessionId) throw new Error('Verification session lost');
      if (!attempt.credentials?.accessKeyId) {
        const res = await attendanceService.getLivenessCredentials(attempt.sessionId);
        attempt.credentials = res?.data?.credentials || res?.credentials;
      }
      const creds = attempt.credentials;
      if (!creds?.accessKeyId) throw new Error('No scan credentials returned');
      return {
        accessKeyId: creds.accessKeyId,
        secretAccessKey: creds.secretAccessKey,
        sessionToken: creds.sessionToken,
        expiration: creds.expiration ? new Date(creds.expiration) : undefined
      };
    }
  }), []);

  // Our own recorder passes its frames; the AWS widget passes nothing
  const handleScanComplete = useCallback(async (frames) => {
    const attempt = attemptRef.current;
    if (!attempt) return;
    setView('WAITING');

    try {
      const location = await attempt.location.promise;
      if (attemptRef.current !== attempt) return;

      if (Array.isArray(frames)) {
        await attendanceService.submitLivenessFrames(attempt.sessionId, attempt.providerSessionId, location, frames);
      } else {
        await attendanceService.validateLivenessResult(attempt.sessionId, attempt.providerSessionId, location);
      }
      if (attemptRef.current !== attempt) return;

      const result = { sessionId: attempt.sessionId, action: actionType, timestamp: new Date().toISOString() };
      if (actionType === 'VERIFY_CHECK_OUT') {
        result.status = 'VERIFIED';
      } else {
        const res = actionType === 'CHECK_OUT'
          ? await attendanceService.checkOut(attempt.sessionId)
          : await attendanceService.checkIn(attempt.sessionId);
        const data = res?.data || res;
        result.checkInTime = data?.check_in_time;
        result.checkOutTime = data?.check_out_time;
        result.status = data?.status || 'PRESENT';
      }

      setVerificationResult(result);
      setView('SUCCESS');
      onSuccess?.(result);
    } catch (err) {
      failAttempt(attempt, err);
    }
  }, [actionType, onSuccess, failAttempt]);

  const handleScanError = useCallback((scanError) => {
    const message = scanError?.error?.message || scanError?.message || '';
    failAttempt(attemptRef.current, Object.assign(new Error(message), { code: scanErrorCode(scanError?.state, message) }));
  }, [failAttempt]);

  const handleModalClose = useCallback(() => {
    stopAttempt();
    onClose();
  }, [stopAttempt, onClose]);

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(17, 24, 39, 0.65)',
        backdropFilter: 'blur(6px)',
        padding: isMobile ? '16px' : '24px'
      }}
      aria-live="polite"
    >
      <AnimatePresence mode="wait">
        {view === 'WAITING' && <AttendanceProgress key="waiting" checking={!!scan} />}

        {view === 'SCANNING' && scan?.steps && (
          <LocalLivenessState
            key="scan"
            steps={scan.steps}
            onComplete={handleScanComplete}
            onError={handleScanError}
            onUserCancel={handleModalClose}
            isMobile={isMobile}
          />
        )}
        {view === 'SCANNING' && scan && !scan.steps && (
          <React.Suspense key="scan_aws" fallback={<AttendanceProgress />}>
            <LivenessState
              sessionId={scan.providerSessionId}
              region={scan.region}
              livenessConfig={livenessConfig}
              onAnalysisComplete={handleScanComplete}
              onError={handleScanError}
              onUserCancel={handleModalClose}
              isMobile={isMobile}
            />
          </React.Suspense>
        )}

        {view === 'SUCCESS' && (
          <AttendanceSuccess key="success" verResult={verificationResult} user={user} onClose={handleModalClose} />
        )}

        {view === 'FAILURE' && (
          <AttendanceFailure key="failure" code={failureCode} detail={failureDetail} onRetry={startAttempt} onEnroll={onEnroll} onClose={handleModalClose} />
        )}
      </AnimatePresence>
    </div>
  );
}
