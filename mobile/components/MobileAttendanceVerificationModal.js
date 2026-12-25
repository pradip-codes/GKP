import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, ActivityIndicator, Linking } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  createVerificationSession,
  createLivenessSession,
  validateLivenessResult
} from '../services/attendance.service';
import { getAttendanceFailure } from '../utils/attendanceMessages';

const MAX_ACCURACY_METERS = 50; // same limit as the server
const MAX_READINGS = 5;
const READING_GAP_MS = 2000;

const fail = (code) => Object.assign(new Error(code), { code });

// Reads the position until one reading is accurate enough. A mocked position is returned as it is, so the server can record it.
const acquireLocation = async (isCurrent) => {
  let gotReading = false;
  for (let i = 0; i < MAX_READINGS && isCurrent(); i++) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, READING_GAP_MS));
    try {
      const { coords, mocked, timestamp } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
      const { latitude, longitude, accuracy } = coords;
      if (![latitude, longitude, accuracy].every(Number.isFinite) || accuracy <= 0) continue;
      gotReading = true;
      if (mocked === true || accuracy <= MAX_ACCURACY_METERS) return { latitude, longitude, accuracy, mocked, timestamp };
    } catch (err) {
      console.warn('[ATTENDANCE] Reading failed:', err.message);
    }
  }
  throw fail(gotReading ? 'LOW_ACCURACY' : 'POSITION_UNAVAILABLE');
};

/**
 * Opens straight into the scan. The location is read in the background at the same time.
 * The employee sees only: scan -> please wait -> marked / a short reason. Keep internal steps out of this UI.
 */
export default function MobileAttendanceVerificationModal({
  visible,
  actionType, // 'CHECK_IN' | 'CHECK_OUT'
  onClose,
  onSuccess
}) {
  const [step, setStep] = useState('WAITING'); // 'WAITING' | 'SCANNING' | 'FAILED'
  const [failureCode, setFailureCode] = useState('GENERAL');
  const [scan, setScan] = useState(null); // { providerSessionId, region, credentials }

  // The attempt in progress: { sessionId, location }. Results of older attempts are ignored.
  const attemptRef = useRef(null);

  const failAttempt = useCallback((attempt, err) => {
    if (!attempt || attemptRef.current !== attempt) return;
    console.warn('[ATTENDANCE] Failed:', err?.message);
    attemptRef.current = null;
    setFailureCode(err?.reason || err?.code || 'GENERAL');
    setStep('FAILED');
  }, []);

  const startAttempt = useCallback(async () => {
    const attempt = {};
    attemptRef.current = attempt;
    const isCurrent = () => attemptRef.current === attempt;
    setScan(null);
    setStep('WAITING');

    try {
      // The phone can show only one permission question at a time
      const locationPermission = await Location.requestForegroundPermissionsAsync();
      if (!isCurrent()) return;
      if (locationPermission.status !== 'granted') throw fail('PERMISSION_DENIED');
      const cameraPermission = await ImagePicker.requestCameraPermissionsAsync();
      if (!isCurrent()) return;
      if (!cameraPermission.granted) throw fail('PERMISSION_DENIED');

      // Runs during the scan. Do not let the person finish the scan when the location has already failed.
      attempt.location = acquireLocation(isCurrent);
      attempt.location.catch((err) => failAttempt(attempt, err));

      const session = await createVerificationSession();
      if (!isCurrent()) return;
      attempt.sessionId = session?.sessionId || session?.session_id;
      if (!attempt.sessionId) throw new Error('No verification session returned');

      const data = await createLivenessSession(attempt.sessionId);
      if (!isCurrent()) return;
      const providerSessionId = data?.providerSessionId || data?.sessionId;
      if (!providerSessionId || data?.status === 'PROVIDER_NOT_CONFIGURED') throw fail('LIVENESS_PROVIDER_NOT_CONFIGURED');

      setScan({ providerSessionId, region: data.region || 'ap-south-1', credentials: data.credentials });
      setStep('SCANNING');
    } catch (err) {
      failAttempt(attempt, err);
    }
  }, [failAttempt]);

  useEffect(() => {
    if (!visible) return undefined;
    startAttempt();
    return () => { attemptRef.current = null; };
  }, [visible, startAttempt]);

  const handleScanComplete = async () => {
    const attempt = attemptRef.current;
    if (!attempt || attempt.submitted) return;
    attempt.submitted = true;
    setStep('WAITING');

    try {
      const location = await attempt.location;
      if (attemptRef.current !== attempt) return;

      if (location.mocked === true) {
        // The server records and rejects it. Never continue, whatever it answers.
        await validateLivenessResult(attempt.sessionId, scan.providerSessionId, location)
          .catch((err) => console.warn('[ATTENDANCE] Report answer:', err?.reason || err?.message));
        throw fail('MOCK_LOCATION_DETECTED');
      }

      await validateLivenessResult(attempt.sessionId, scan.providerSessionId, location);
      if (attemptRef.current !== attempt) return;
      onSuccess?.(attempt.sessionId);
    } catch (err) {
      failAttempt(attempt, err);
    }
  };

  const handleWebViewMessage = (event) => {
    let data;
    try {
      data = JSON.parse(event.nativeEvent.data);
    } catch (e) {
      console.error('[WEBVIEW MESSAGE PARSE ERROR]:', e);
      return;
    }
    if (data.type === 'LIVENESS_COMPLETE') {
      handleScanComplete();
    } else if (data.type === 'LIVENESS_ERROR') {
      const err = new Error(data.message);
      err.code = /camera|permission|notallowed/i.test(data.message || '') ? 'PERMISSION_DENIED' : 'LIVENESS_FAILED';
      failAttempt(attemptRef.current, err);
    } else if (data.type === 'LIVENESS_LOG') {
      console.log('[LIVENESS WEBVIEW]', data.message);
    } else if (data.type === 'LIVENESS_CANCEL') {
      onClose();
    }
  };

  // HTML content for WebView — loads the real AWS FaceLivenessDetector
  // (same @aws-amplify/ui-react-liveness component the website uses) via esm.sh
  const generateLivenessHtml = () => {
    const credsJson = JSON.stringify(scan.credentials || {});
    const pSessionId = String(scan.providerSessionId);
    const regionStr = String(scan.region);
    return `<!DOCTYPE html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
          <link rel="stylesheet" href="https://esm.sh/@aws-amplify/ui-react-liveness@3.6.9/styles.css" />
          <script type="importmap">
            {
              "imports": {
                "react": "https://esm.sh/react@18.3.1",
                "react/": "https://esm.sh/react@18.3.1/",
                "react-dom": "https://esm.sh/react-dom@18.3.1",
                "react-dom/": "https://esm.sh/react-dom@18.3.1/"
              }
            }
          </script>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { background-color: #0F172A; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
            #loading { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: #94A3B8; font-size: 14px; font-weight: 600; z-index: 10; background: #0F172A; }
            .spin { width: 34px; height: 34px; border: 3px solid rgba(56,189,248,0.25); border-top-color: #38BDF8; border-radius: 50%; animation: r 0.8s linear infinite; }
            @keyframes r { to { transform: rotate(360deg); } }
            html, body { height: 100%; width: 100%; }
            #root { width: 100%; height: 100%; min-height: 100vh; }
          </style>
        </head>
        <body>
          <div id="loading"><div class="spin"></div><div>Please wait…</div></div>
          <div id="root"></div>
          <script type="module">
            (async () => {
            const post = (obj) => {
              try { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(obj)); } catch (e) {}
            };
            const fail = (msg) => post({ type: 'LIVENESS_ERROR', message: String(msg || 'Liveness error') });
            window.addEventListener('error', (e) => {
              if (e && e.message && e.message.includes('ResizeObserver')) return;
              fail((e && e.error && e.error.message) || (e && e.message) || 'Unknown error');
            });
            window.addEventListener('unhandledrejection', (e) => fail(e.reason && e.reason.message ? e.reason.message : e.reason));

            const log = (m) => post({ type: 'LIVENESS_LOG', message: String(m) });
            ['log', 'warn', 'error'].forEach((k) => {
              const orig = console[k];
              console[k] = (...a) => { try { log(k + ': ' + a.map((x) => (x && x.message) || (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ')); } catch (e) {} orig.apply(console, a); };
            });

            try {
              // Pre-check camera access inside the WebView so a permission / secure-context
              // problem is reported immediately instead of silently waiting for the session to expire.
              log('isSecureContext=' + window.isSecureContext + ' mediaDevices=' + !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia));
              if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                fail('Camera is not available in this view. Please update Android System WebView / Chrome and try again.');
                return;
              }
              try {
                const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
                s.getTracks().forEach((t) => t.stop());
                log('camera pre-check OK');
              } catch (camErr) {
                fail('Camera access failed: ' + ((camErr && (camErr.name + ' ' + camErr.message)) || camErr) + '. Allow camera permission for the app and retry.');
                return;
              }

              // Use bare specifiers resolved by the importmap, and mark react/react-dom
              // as external so every Amplify sub-package shares ONE React instance.
              // (Mixed React copies cause "Minified React error #31".)
              const React = (await import('react')).default;
              const { createRoot } = await import('react-dom/client');
              const { FaceLivenessDetector } = await import('https://esm.sh/@aws-amplify/ui-react-liveness@3.6.9?external=react,react-dom');
              log('liveness module loaded');

              const credentials = ${credsJson};
              const credentialProvider = async () => ({
                accessKeyId: credentials.accessKeyId,
                secretAccessKey: credentials.secretAccessKey,
                sessionToken: credentials.sessionToken,
                expiration: credentials.expiration ? new Date(credentials.expiration) : undefined,
              });

              const el = React.createElement(FaceLivenessDetector, {
                sessionId: "${pSessionId}",
                region: "${regionStr}",
                config: { credentialProvider },
                // Our own "Start Work" button is the start screen — open the camera immediately.
                disableStartScreen: true,
                onAnalysisComplete: () => post({ type: 'LIVENESS_COMPLETE', providerSessionId: "${pSessionId}" }),
                onError: (e) => { log('onError ' + JSON.stringify({ state: e && e.state, msg: e && e.error && e.error.message })); fail((e && e.error && e.error.message) || (e && e.message) || 'Face liveness error'); },
                onUserCancel: () => post({ type: 'LIVENESS_CANCEL' }),
              });

              // Error boundary: a render crash inside the liveness UI is reported instead of leaving a blank screen
              class LivenessBoundary extends React.Component {
                constructor(p) { super(p); this.state = { err: null }; }
                static getDerivedStateFromError(err) { return { err }; }
                componentDidCatch(err, info) {
                  log('render crash: ' + (err && err.message) + ' | ' + String((info && info.componentStack) || '').slice(0, 300));
                  fail('Face verification screen crashed: ' + ((err && err.message) || err));
                }
                render() { return this.state.err ? null : this.props.children; }
              }

              createRoot(document.getElementById('root')).render(React.createElement(LivenessBoundary, null, el));
              setTimeout(() => { const l = document.getElementById('loading'); if (l) l.style.display = 'none'; }, 800);

              // Diagnostics for ~20s: what the liveness UI is actually showing (text, video state, size)
              let ticks = 0;
              const diag = setInterval(() => {
                ticks++;
                try {
                  const root = document.getElementById('root');
                  const v = document.querySelector('video');
                  const txt = ((root && root.innerText) || '').replace(/\\s+/g, ' ').trim().slice(0, 160);
                  log('ui t=' + (ticks * 2) + 's nodes=' + (root ? root.getElementsByTagName('*').length : 0)
                    + ' root=' + (root ? root.offsetWidth + 'x' + root.offsetHeight : '-')
                    + ' video=' + (v ? (v.videoWidth + 'x' + v.videoHeight + ' rs=' + v.readyState + ' paused=' + v.paused + ' box=' + v.offsetWidth + 'x' + v.offsetHeight) : 'none')
                    + ' text="' + txt + '"');
                } catch (e) { log('diag error ' + e.message); }
                if (ticks >= 10) clearInterval(diag);
              }, 2000);
            } catch (err) {
              fail('Failed to load face verification module: ' + (err && err.message ? err.message : err));
            }
            })();
          </script>
        </body>
      </html>
    `;
  };

  const title = actionType === 'CHECK_IN' ? 'Start Work' : 'End Work';

  // The scan needs the whole screen on phones: inside a small box the camera/oval
  // was not visible, so the user could never fit the face and AWS timed out ("face to match oval").
  if (visible && step === 'SCANNING' && scan) {
    return (
      <Modal visible={visible} animationType="fade" transparent={false} onRequestClose={onClose}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#0F172A' }}>
          <View style={styles.scanHeader}>
            <Text style={styles.scanTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={styles.scanCloseBtn}>
              <Text style={styles.scanCloseText}>Cancel</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.scanHint}>Hold the phone at eye level and move closer until your face fills the oval. The screen may flash coloured lights.</Text>
          <View style={{ flex: 1 }}>
            <WebView
              originWhitelist={['*']}
              source={{ html: generateLivenessHtml(), baseUrl: 'https://gharkapaisa.in' }}
              onMessage={handleWebViewMessage}
              style={{ flex: 1, alignSelf: 'stretch', width: '100%', backgroundColor: '#0F172A' }}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              mediaPlaybackRequiresUserAction={false}
              allowsInlineMediaPlayback={true}
              mediaCapturePermissionGrantType="grant"
              androidLayerType="hardware"
              startInLoadingState={true}
              renderLoading={() => (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0F172A' }}>
                  <ActivityIndicator size="large" color="#38BDF8" />
                  <Text style={{ color: '#94A3B8', marginTop: 10, fontWeight: '600' }}>Please wait…</Text>
                </View>
              )}
              onError={() => failAttempt(attemptRef.current, fail('GENERAL'))}
            />
          </View>
        </SafeAreaView>
      </Modal>
    );
  }

  const failure = step === 'FAILED' ? getAttendanceFailure(failureCode) : null;

  return (
    <Modal visible={visible} animationType="fade" transparent={true} onRequestClose={failure ? onClose : () => {}}>
      <SafeAreaView style={styles.modalOverlay}>
        <View style={styles.container}>
          {failure ? (
            <>
              <Text style={styles.failureTitle}>{failure.title}</Text>
              <Text style={styles.failureText}>{failure.message}</Text>
              <TouchableOpacity style={styles.primaryBtn} onPress={startAttempt}>
                <Text style={styles.primaryBtnText}>Try Again</Text>
              </TouchableOpacity>
              {['PERMISSION_DENIED', 'LOCATION_REQUIRED', 'POSITION_UNAVAILABLE'].includes(failureCode) && (
                <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: '#334155' }]} onPress={() => Linking.openSettings()}>
                  <Text style={styles.primaryBtnText}>Open Settings</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
                <Text style={styles.cancelBtnText}>Go Back</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <ActivityIndicator size="large" color="#0284C7" />
              <Text style={styles.waitText}>Please wait...</Text>
            </>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scanHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  scanTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '800', flex: 1, marginRight: 12 },
  scanCloseBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: '#1E293B' },
  scanCloseText: { color: '#F8FAFC', fontWeight: '700' },
  scanHint: { color: '#94A3B8', fontSize: 12.5, paddingHorizontal: 16, paddingBottom: 8 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.75)', justifyContent: 'center', padding: 24 },
  container: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 24, gap: 10, elevation: 5 },
  waitText: { textAlign: 'center', fontSize: 15, fontWeight: '700', color: '#0F172A', marginTop: 6 },
  failureTitle: { textAlign: 'center', fontSize: 18, fontWeight: '800', color: '#DC2626' },
  failureText: { textAlign: 'center', fontSize: 14, lineHeight: 20, color: '#475569', marginBottom: 8 },
  primaryBtn: { backgroundColor: '#0284C7', paddingVertical: 13, borderRadius: 10, alignItems: 'center' },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  cancelBtn: { paddingVertical: 10, alignItems: 'center' },
  cancelBtnText: { color: '#64748B', fontSize: 13, fontWeight: '700' }
});
