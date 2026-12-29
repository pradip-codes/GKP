import i18n from '../i18n';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, ActivityIndicator, Platform, Alert, Linking, ScrollView } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';

import {
  createVerificationSession,
  createLivenessSession,
  getLivenessCredentials,
  validateLivenessResult
} from '../services/attendance.service';

export default function MobileAttendanceVerificationModal({
  visible,
  actionType, // 'CHECK_IN' | 'CHECK_OUT'
  onClose,
  onSuccess
}) {
  const { user } = useAuth();
  const accountName = user?.full_name || user?.name || 'this account';
  const accountCode = user?.employee_code || user?.employee_id || '';
  const [step, setStep] = useState('INIT'); // 'INIT' | 'LIVENESS_STREAM' | 'VERIFYING' | 'SUCCESS' | 'FAILED'
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [failureType, setFailureType] = useState('GENERAL');

  // Session & Credential States
  const [sessionId, setSessionId] = useState(null);
  const [providerSessionId, setProviderSessionId] = useState(null);
  const [awsRegion, setAwsRegion] = useState('ap-south-1');
  const [awsCredentials, setAwsCredentials] = useState(null);

  // Verification step statuses
  const [livenessStatus, setLivenessStatus] = useState('PENDING'); // 'PENDING' | 'IN_PROGRESS' | 'PASSED' | 'FAILED'
  const [faceStatus, setFaceStatus] = useState('PENDING'); // 'PENDING' | 'IN_PROGRESS' | 'PASSED' | 'FAILED'
  const [cameraStatus, setCameraStatus] = useState('PENDING'); // 'PENDING' | 'PASSED' | 'FAILED'
  const verifiedLocationRef = useRef(null); // GPS captured during GPS_ACQUIRE step (website parity)

  const resetModalState = useCallback(() => {
    setStep('INIT');
    setLoading(false);
    setErrorMsg('');
    setFailureType('GENERAL');
    setSessionId(null);
    setProviderSessionId(null);
    setAwsCredentials(null);
    setLivenessStatus('PENDING');
    setFaceStatus('PENDING');
    setCameraStatus('PENDING');
    verifiedLocationRef.current = null;
  }, []);

  // Helper to fetch device GPS coordinates with high accuracy
  // Strictly bounds acquisition, tracks bestAccuracy, and fails safely if accuracy > 50m
  const getDeviceLocation = useCallback(async () => {
    console.log('[ATTENDANCE GPS] Acquisition started');

    // 1. Request foreground location permission
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      const permErr = new Error('Location permission is required for attendance. Please allow location access and try again.');
      permErr.code = 'LOCATION_PERMISSION_DENIED';
      throw permErr;
    }

    const MAX_ACCURACY_THRESHOLD = 50; // meters - STRICT BUSINESS RULE
    let bestAccuracy = Infinity;
    let bestLat = null;
    let bestLng = null;
    let bestTimestamp = null;
    let bestMocked = null;
    let readingCount = 0;

    // Bounded acquisition: perform up to 5 discrete high-accuracy readings within a bounded window
    const maxReadings = 5;
    for (let i = 0; i < maxReadings; i++) {
      try {
        const location = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Highest,
          maximumAge: 0, // Fresh reading, no cache
        });

        const lat = location?.coords?.latitude;
        const lng = location?.coords?.longitude;
        const accuracy = location?.coords?.accuracy;
        const timestamp = location?.timestamp;

        if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(accuracy) || accuracy <= 0) {
          continue;
        }

        if (location.mocked === true) {
          return {
            latitude: lat,
            longitude: lng,
            accuracy,
            mocked: true,
            timestamp,
          };
        }

        readingCount++;
        const roundedAcc = Math.round(accuracy);
        console.log(`[ATTENDANCE GPS] Reading #${readingCount}:\nlat=${lat.toFixed(6)},\nlng=${lng.toFixed(6)},\naccuracy=${roundedAcc}m`);

        if (accuracy < bestAccuracy) {
          console.log(`[ATTENDANCE GPS] Best accuracy updated:\n${bestAccuracy === Infinity ? 'Initial' : Math.round(bestAccuracy) + 'm'} -> ${roundedAcc}m`);
          bestAccuracy = accuracy;
          bestLat = lat;
          bestLng = lng;
          bestTimestamp = timestamp;
          bestMocked = location.mocked;
        }

        // If threshold satisfied (<= 50m), immediately accept!
        if (accuracy <= MAX_ACCURACY_THRESHOLD) {
          console.log('[ATTENDANCE GPS] Acquisition completed');
          console.log(`[ATTENDANCE GPS] Best accuracy: ${roundedAcc}m`);
          return {
            latitude: lat,
            longitude: lng,
            accuracy: accuracy,
            mocked: location.mocked,
            timestamp,
          };
        }

        // Short bounded delay before next sample if accuracy > 50m
        if (i < maxReadings - 1) {
          await new Promise(r => setTimeout(r, 2000));
        }
      } catch (err) {
        console.warn(`[ATTENDANCE GPS] Sample #${i + 1} query error:`, err.message);
      }
    }

    console.log('[ATTENDANCE GPS] Acquisition completed');
    console.log(`[ATTENDANCE GPS] Best accuracy: ${bestAccuracy === Infinity ? 'None' : Math.round(bestAccuracy) + 'm'}`);

    if (bestAccuracy <= MAX_ACCURACY_THRESHOLD && bestLat !== null && bestLng !== null) {
      return {
        latitude: bestLat,
        longitude: bestLng,
        accuracy: bestAccuracy,
        mocked: bestMocked,
        timestamp: bestTimestamp,
      };
    }

    if (bestAccuracy !== Infinity) {
      const roundedBest = Math.round(bestAccuracy);
      console.log(`[ATTENDANCE GPS] LOW_ACCURACY:\nbestAccuracy=${roundedBest}m\nthreshold=${MAX_ACCURACY_THRESHOLD}m`);
      console.warn('[ATTENDANCE GEOFENCE] Aborting /liveness/result due to LOW_ACCURACY');
      const lowAccErr = new Error(`Your GPS accuracy is currently ${roundedBest}m. Please enable Precise Location and try again from an open area or near a window.`);
      lowAccErr.code = 'LOW_ACCURACY';
      lowAccErr.accuracy = roundedBest;
      throw lowAccErr;
    }

    console.warn('[ATTENDANCE GEOFENCE] Aborting /liveness/result due to GPS_TIMEOUT');
    const timeoutErr = new Error('Unable to obtain sufficiently accurate GPS. Please ensure Location/GPS is enabled and try again.');
    timeoutErr.code = 'GPS_TIMEOUT';
    throw timeoutErr;
  }, []);

  useEffect(() => {
    if (visible) {
      resetModalState();
    }
  }, [visible, resetModalState]);

  // Initiate AWS Rekognition Face Liveness Verification
  const handleStartVerification = async () => {
    try {
      setLoading(true);
      setErrorMsg('');
      setLivenessStatus('IN_PROGRESS');

      // Request camera + location permissions upfront (website parity: location checked first, then camera/liveness)
      const locPerm = await Location.requestForegroundPermissionsAsync();
      if (locPerm.status !== 'granted') {
        setLoading(false);
        setLivenessStatus('PENDING');
        Alert.alert(
          'Location Permission Required',
          'Location access is required to verify you are inside office premises during attendance.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() }
          ]
        );
        return;
      }

      const camPerm = await ImagePicker.requestCameraPermissionsAsync();
      if (!camPerm.granted) {
        setLoading(false);
        setLivenessStatus('PENDING');
        Alert.alert(
          'Camera Permission Required',
          'Camera access is required for face verification during attendance. Please enable it in Settings.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() }
          ]
        );
        return;
      }

      // Step 0 (website parity): Bounded precise GPS acquisition BEFORE liveness
      setStep('GPS_ACQUIRE');
      try {
        const gpsData = await getDeviceLocation();
        verifiedLocationRef.current = gpsData;
      } catch (gpsErr) {
        const code = gpsErr.code || 'GPS_TIMEOUT';
        const msg = gpsErr.message || 'Unable to obtain GPS location.';
        handleVerificationFailure(msg, code === 'LOCATION_PERMISSION_DENIED' ? 'LOCATION_PERMISSION_DENIED' : (msg.toLowerCase().includes('accuracy') ? 'LOW_ACCURACY' : code));
        setLoading(false);
        return;
      }

      // Step 1: Create Server-Side Verification Session
      const sessionRes = await createVerificationSession().catch((err) => {
        throw new Error(err.response?.data?.message || 'Failed to initialize verification session');
      });

      const newSessionId = sessionRes?.data?.sessionId || sessionRes?.sessionId || sessionRes?.data?.session_id || sessionRes?.session_id;

      if (!newSessionId) {
        throw new Error('Invalid verification session generated by server');
      }

      setSessionId(newSessionId);

      // Step 2: Initiate Provider Liveness Session (AWS Rekognition Face Liveness)
      const livenessRes = await createLivenessSession(newSessionId).catch((err) => {
        throw new Error(err.response?.data?.message || err.message || 'Liveness check initialization failed');
      });

      const data = livenessRes?.data || livenessRes;
      const pId = data?.providerSessionId || data?.sessionId;
      const region = data?.region || 'ap-south-1';
      const tempCreds = data?.credentials;

      // Fail-Closed Check for Provider Status
      if (!pId || data?.status === 'PROVIDER_NOT_CONFIGURED') {
        setLivenessStatus('FAILED');
        setStep('FAILED');
        setFailureType('SERVICE_UNAVAILABLE');
        setErrorMsg('Face attendance verification is currently unavailable in production environment.');
        setLoading(false);
        return;
      }

      setProviderSessionId(pId);
      setAwsRegion(region);
      setAwsCredentials(tempCreds);
      setCameraStatus('PASSED');
      setStep('LIVENESS_STREAM');
    } catch (err) {
      console.error('[MOBILE ATTENDANCE VERIFICATION ERROR]:', err.message);
      handleVerificationFailure(err.message, err.code);
    } finally {
      setLoading(false);
    }
  };

  // Called when WebView Face Liveness challenge finishes streaming
  const handleLivenessStreamComplete = async (pSessionId) => {
    try {
      setStep('VERIFYING');
      setLivenessStatus('PASSED');
      setFaceStatus('IN_PROGRESS');

      const targetProviderSessionId = pSessionId || providerSessionId;

      // 1. Use GPS captured during GPS_ACQUIRE step (website parity: acquired before liveness)
      const locationData = verifiedLocationRef.current || await getDeviceLocation();
      verifiedLocationRef.current = locationData;

      if (locationData?.mocked === true) {
        let reportMessage = 'Mock location detected. Turn off location simulation and try attendance again.';
        try {
          await validateLivenessResult(sessionId, targetProviderSessionId, locationData);
        } catch (reportError) {
          console.error('[ATTENDANCE MOCK LOCATION] Failed to report detection to server:', reportError);
          reportMessage += ' The detection could not be reported to the server; attendance was not marked.';
        }
        handleVerificationFailure(reportMessage, 'MOCK_LOCATION_DETECTED');
        return;
      }

      // Guard: never call validateLivenessResult if accuracy > 50m
      if (!locationData || locationData.accuracy > 50) {
        console.warn('[ATTENDANCE GEOFENCE] Aborting /liveness/result due to LOW_ACCURACY');
        const rounded = locationData?.accuracy ? Math.round(locationData.accuracy) : 82;
        handleVerificationFailure(`Your GPS accuracy is currently ${rounded}m. Please enable Precise Location and try again from an open area or near a window.`, 'LOW_ACCURACY');
        return;
      }

      // 2. Validate Liveness Result + Execute Server-Side KYC CompareFaces + Geofence Verification
      await validateLivenessResult(sessionId, targetProviderSessionId, locationData);

      setFaceStatus('PASSED');
      setStep('SUCCESS');

      if (onSuccess) {
        onSuccess(sessionId);
      }
    } catch (err) {
      console.error('[MOBILE LIVENESS ANALYSIS ERROR]:', err);
      const msg = err.response?.data?.message || err.message || 'Face liveness or KYC face match failed.';
      const code = err.code || err.reason || err.response?.data?.reason || (msg.toLowerCase().includes('accuracy') ? 'LOW_ACCURACY' : (msg.toLowerCase().includes('outside') ? 'LOCATION_MISMATCH' : 'GENERAL'));
      handleVerificationFailure(msg, code);
    }
  };

  const handleVerificationFailure = (reason, code = 'GENERAL') => {
    setStep('FAILED');
    let message = 'Face attendance verification failed.';
    let resolvedType = code;

    if (reason.includes('PROVIDER_NOT_CONFIGURED') || reason.includes('unavailable')) {
      message = 'Face attendance verification is currently unavailable in production environment.';
      resolvedType = 'SERVICE_UNAVAILABLE';
      setLivenessStatus('FAILED');
    } else if (code === 'LOCATION_PERMISSION_DENIED' || reason.includes('Location permission is required')) {
      message = 'Location permission is required for attendance. Please allow location access and try again.';
      resolvedType = 'LOCATION_PERMISSION_DENIED';
      setLivenessStatus('FAILED');
    } else if (code === 'MOCK_LOCATION_DETECTED' || reason.toLowerCase().includes('mock location')) {
      message = 'Location simulation detected. Turn off mock location or simulated location and try again.';
      resolvedType = 'MOCK_LOCATION_DETECTED';
      setLivenessStatus('FAILED');
    } else if (code === 'LOW_ACCURACY' || reason.includes('accuracy') || reason.includes('Precise Location')) {
      message = reason;
      resolvedType = 'LOW_ACCURACY';
      setLivenessStatus('FAILED');
    } else if (code === 'LOCATION_MISMATCH' || reason.includes('outside') || reason.includes('Location does not match')) {
      message = "Location doesn't match. You must be inside the office building.";
      resolvedType = 'LOCATION_MISMATCH';
      setLivenessStatus('PASSED');
    } else if (code === 'FACE_MISMATCH' || reason.includes('FACE_MISMATCH') || reason.includes('FACE_REFERENCE_NOT_FOUND')) {
      message = `This face does not match ${accountName}. Attendance was not marked. If this is not your account, log out and use your own.`;
      resolvedType = 'FACE_MISMATCH';
      setLivenessStatus('PASSED');
      setFaceStatus('FAILED');
    } else if (reason.includes('EXPIRED')) {
      message = 'Verification session expired. Please tap Retry to start a fresh session.';
      resolvedType = 'EXPIRED';
    } else {
      message = reason || 'Attendance verification process failed. Please try again.';
      setLivenessStatus('FAILED');
    }

    setFailureType(resolvedType);
    setErrorMsg(message);
  };

  const openSystemSettings = () => {
    try {
      Linking.openSettings();
    } catch (e) {
      console.warn('Cannot open settings:', e);
    }
  };

  // WebView PostMessage Listener
  const handleWebViewMessage = (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'LIVENESS_COMPLETE') {
        handleLivenessStreamComplete(data.providerSessionId);
      } else if (data.type === 'LIVENESS_ERROR') {
        handleVerificationFailure(data.message || 'Liveness verification error occurred');
      } else if (data.type === 'LIVENESS_LOG') {
        console.log('[LIVENESS WEBVIEW]', data.message);
      } else if (data.type === 'LIVENESS_CANCEL') {
        onClose();
      }
    } catch (e) {
      console.error('[WEBVIEW MESSAGE PARSE ERROR]:', e);
    }
  };

  // HTML content for WebView — loads the real AWS FaceLivenessDetector
  // (same @aws-amplify/ui-react-liveness component the website uses) via esm.sh
  const generateLivenessHtml = () => {
    const credsJson = JSON.stringify(awsCredentials || {});
    const pSessionId = String(providerSessionId || '');
    const regionStr = String(awsRegion || 'ap-south-1');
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
          <div id="loading"><div class="spin"></div><div>Loading secure face verification…</div></div>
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

  // Face liveness needs the whole screen on phones: inside the small 420px box the camera/oval
  // was not visible, so the user could never fit the face and AWS timed out ("face to match oval").
  if (visible && step === 'LIVENESS_STREAM' && providerSessionId) {
    return (
      <Modal visible={visible} animationType="fade" transparent={false} onRequestClose={onClose}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#0F172A' }}>
          <View style={styles.livenessHeader}>
            <Text style={styles.livenessTitle}>
              {actionType === 'CHECK_IN' ? 'Face Verification to Start Work' : 'Face Verification to End Work'}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.livenessCloseBtn}>
              <Text style={styles.livenessCloseText}>Cancel</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.livenessHint}>Hold the phone at eye level and move closer until your face fills the oval.</Text>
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
                    <Text style={{ color: '#94A3B8', marginTop: 10, fontWeight: '600' }}>Loading secure face verification…</Text>
                  </View>
                )}
                onError={(e) => handleVerificationFailure('Camera challenge failed to load. Please check your connection and try again.', 'WEBVIEW_ERROR')}
              />
          </View>
        </SafeAreaView>
      </Modal>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <SafeAreaView style={styles.modalOverlay}>
        <View style={styles.container}>
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ flexGrow: 1 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.title}>
              {actionType === 'CHECK_IN' ? 'Face Verification to Start Work' : 'Face Verification to End Work'}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Subtitle */}
          <Text style={styles.subtitle}>
            Attendance for <Text style={{ fontWeight: '800', color: '#0F172A' }}>{accountName}{accountCode && !/^[0-9a-f-]{36}$/i.test(accountCode) ? ` (${accountCode})` : ''}</Text>. Only this person's face is accepted.
          </Text>

          {/* Camera / WebView Area */}
          <View style={styles.previewBox}>
            {(
              <View style={styles.placeholderBox}>
                {(loading || step === 'VERIFYING') ? (
                  <ActivityIndicator size="large" color="#38BDF8" style={{ marginBottom: 12 }} />
                ) : (
                  <Text style={styles.cameraIcon}>🎥</Text>
                )}
                <Text style={styles.placeholderText}>
                  {step === 'GPS_ACQUIRE'
                    ? 'Acquiring precise GPS location for office geofence…'
                    : loading
                    ? 'Creating Verification Session...'
                    : step === 'VERIFYING'
                    ? 'Verifying face & location... This can take up to 30 seconds.'
                    : step === 'FAILED'
                    ? 'Verification Failed'
                    : step === 'SUCCESS'
                    ? 'Verification Passed!'
                    : 'Biometric Face Verification'}
                </Text>
              </View>
            )}
          </View>

          {/* Step Progress Display — same 4 steps as website */}
          <View style={styles.progressContainer}>
            {/* 1. Camera */}
            <View style={styles.stepRow}>
              <Text style={styles.stepBadge}>
                {cameraStatus === 'PASSED' ? '✓' : cameraStatus === 'FAILED' ? '✕' : '1'}
              </Text>
              <Text style={[styles.stepLabel, cameraStatus === 'PASSED' && styles.stepPassed]}>
                1. Camera
              </Text>
              {loading && step === 'GPS_ACQUIRE' && <ActivityIndicator size="small" color="#0284C7" />}
            </View>

            {/* 2. Live Verification (Face Liveness) */}
            <View style={styles.stepRow}>
              <Text style={styles.stepBadge}>
                {livenessStatus === 'PASSED' ? '✓' : livenessStatus === 'FAILED' ? '✕' : '2'}
              </Text>
              <Text style={[styles.stepLabel, livenessStatus === 'PASSED' && styles.stepPassed]}>
                2. Live Verification
              </Text>
              {livenessStatus === 'IN_PROGRESS' && step !== 'LIVENESS_STREAM' && <ActivityIndicator size="small" color="#0284C7" />}
            </View>

            {/* 3. Face Matching (KYC CompareFaces) */}
            <View style={styles.stepRow}>
              <Text style={styles.stepBadge}>
                {faceStatus === 'PASSED' ? '✓' : faceStatus === 'FAILED' ? '✕' : '3'}
              </Text>
              <Text style={[styles.stepLabel, faceStatus === 'PASSED' && styles.stepPassed]}>
                3. Face Matching
              </Text>
              {faceStatus === 'IN_PROGRESS' && <ActivityIndicator size="small" color="#0284C7" />}
            </View>

            {/* 4. Attendance */}
            <View style={styles.stepRow}>
              <Text style={styles.stepBadge}>
                {step === 'SUCCESS' ? '✓' : step === 'FAILED' ? '✕' : '4'}
              </Text>
              <Text style={[styles.stepLabel, step === 'SUCCESS' && styles.stepPassed]}>
                4. Attendance
              </Text>
              {step === 'VERIFYING' && faceStatus !== 'IN_PROGRESS' && <ActivityIndicator size="small" color="#0284C7" />}
            </View>
          </View>

          {/* Error Banner */}
          {errorMsg ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorTitle}>Verification Failed</Text>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {/* Success Banner */}
          {step === 'SUCCESS' ? (
            <View style={styles.successCard}>
              <Text style={styles.successText}>✓ Biometric Verification Passed!</Text>
              <Text style={styles.successSub}>Submitting {actionType === 'CHECK_IN' ? 'Start Work' : 'End Work'}...</Text>
            </View>
          ) : null}

          {/* Action Buttons */}
          <View style={styles.actionsRow}>
            {step === 'INIT' || step === 'FAILED' ? (
              <TouchableOpacity
                style={[styles.primaryBtn, loading && { opacity: 0.6 }]}
                onPress={handleStartVerification}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {step === 'FAILED' ? 'Retry Verification 🔄' : actionType === 'CHECK_IN' ? 'Start Work 🎥' : 'End Work 🎥'}
                  </Text>
                )}
              </TouchableOpacity>
            ) : null}

            {step === 'FAILED' && ['LOCATION_PERMISSION_DENIED', 'LOW_ACCURACY', 'GPS_TIMEOUT', 'MOCK_LOCATION_DETECTED', 'LOCATION_MISMATCH'].includes(failureType) && (
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: '#334155' }]}
                onPress={openSystemSettings}
              >
                <Text style={styles.primaryBtnText}>Open Location Settings ⚙️</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={loading || step === 'VERIFYING'}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  livenessHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12
  },
  livenessTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
    flex: 1,
    marginRight: 12
  },
  livenessCloseBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#1E293B'
  },
  livenessCloseText: {
    color: '#F8FAFC',
    fontWeight: '700'
  },
  livenessHint: {
    color: '#94A3B8',
    fontSize: 12.5,
    paddingHorizontal: 16,
    paddingBottom: 8
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'center',
    padding: 16
  },
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    maxHeight: '92%',
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    flex: 1
  },
  closeBtn: {
    padding: 6
  },
  closeText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#64748B'
  },
  subtitle: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 16
  },
  previewBox: {
    height: 420,
    borderRadius: 14,
    backgroundColor: '#0F172A',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 16,
    paddingVertical: 16
  },
  livenessChallenge: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    gap: 10
  },
  livenessBadge: {
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    borderColor: 'rgba(56, 189, 248, 0.3)',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6
  },
  livenessBadgeText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700'
  },
  livenessOval: {
    width: 150,
    height: 190,
    borderWidth: 3,
    borderColor: '#38BDF8',
    borderStyle: 'dashed',
    borderRadius: 75,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 6
  },
  livenessStatusText: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800'
  },
  livenessSubText: {
    color: '#94A3B8',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
    maxWidth: 290
  },
  livenessVerifyBtn: {
    backgroundColor: '#0284C7',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 24,
    width: '100%',
    maxWidth: 280,
    alignItems: 'center',
    marginTop: 6
  },
  livenessVerifyBtnText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '800'
  },
  placeholderBox: {
    alignItems: 'center',
    paddingHorizontal: 20
  },
  cameraIcon: {
    fontSize: 36,
    marginBottom: 8
  },
  placeholderText: {
    fontSize: 13,
    color: '#94A3B8',
    textAlign: 'center',
    fontWeight: '600'
  },
  progressContainer: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 16,
    gap: 10
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  stepBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#E2E8F0',
    textAlign: 'center',
    lineHeight: 22,
    fontSize: 11,
    fontWeight: '800',
    color: '#475569'
  },
  stepLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
    flex: 1
  },
  stepPassed: {
    color: '#059669',
    fontWeight: '700'
  },
  errorCard: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 16
  },
  errorTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#DC2626',
    marginBottom: 2
  },
  errorText: {
    fontSize: 12,
    color: '#B91C1C'
  },
  successCard: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
    marginBottom: 16
  },
  successText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#059669'
  },
  successSub: {
    fontSize: 12,
    color: '#047857',
    marginTop: 2
  },
  actionsRow: {
    gap: 10
  },
  primaryBtn: {
    backgroundColor: '#0284C7',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center'
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800'
  },
  cancelBtn: {
    paddingVertical: 10,
    alignItems: 'center'
  },
  cancelBtnText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '700'
  }
});
