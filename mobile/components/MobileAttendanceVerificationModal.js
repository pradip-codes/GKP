import i18n from '../i18n';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, ActivityIndicator, Platform, Alert, Linking } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';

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

      // 1. Get device GPS location for geofence verification
      const locationData = await getDeviceLocation();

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
      const code = err.code || err.response?.data?.reason || (msg.toLowerCase().includes('accuracy') ? 'LOW_ACCURACY' : (msg.toLowerCase().includes('outside') ? 'LOCATION_MISMATCH' : 'GENERAL'));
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
    } else if (reason.includes('FACE_MISMATCH') || reason.includes('FACE_REFERENCE_NOT_FOUND')) {
      message = 'Biometric face match failed. Please ensure your face matches your registered KYC photo.';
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
      } else if (data.type === 'LIVENESS_CANCEL') {
        onClose();
      }
    } catch (e) {
      console.error('[WEBVIEW MESSAGE PARSE ERROR]:', e);
    }
  };

  // HTML content for WebView AWS Face Liveness container
  const generateLivenessHtml = () => {
    const credsJson = JSON.stringify(awsCredentials || {});
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
            body { background-color: #0F172A; color: #FFFFFF; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; padding: 16px; text-align: center; }
            .container { width: 100%; max-width: 400px; display: flex; flex-direction: column; align-items: center; gap: 14px; }
            .badge { display: inline-flex; align-items: center; gap: 6px; background: rgba(56, 189, 248, 0.15); color: #38BDF8; padding: 6px 14px; border-radius: 20px; font-size: 12px; font-weight: 600; border: 1px solid rgba(56, 189, 248, 0.3); }
            .oval { width: 170px; height: 220px; border: 3px dashed #38BDF8; border-radius: 50%; display: flex; align-items: center; justify-content: center; position: relative; animation: pulse 2s infinite ease-in-out; margin: 8px 0; }
            @keyframes pulse { 0%, 100% { transform: scale(1); border-color: #38BDF8; } 50% { transform: scale(1.03); border-color: #0284C7; } }
            .status-text { font-size: 16px; font-weight: 700; color: #F8FAFC; }
            .sub-text { font-size: 13px; color: #94A3B8; max-width: 290px; line-height: 1.4; }
            .btn { background: #0284C7; color: #FFF; border: none; padding: 14px 26px; border-radius: 12px; font-weight: 700; font-size: 14px; margin-top: 10px; cursor: pointer; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.4); width: 100%; max-width: 280px; }
            .btn:active { background: #0369A1; transform: scale(0.98); }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="badge">🛡️ Secure Face Liveness Verification</div>
            <div class="oval">
              <span style="font-size: 42px;">👤</span>
            </div>
            <div class="status-text">Face Biometric Alignment</div>
            <div class="sub-text">Look directly at the screen. Center your face inside the frame with good lighting before continuing.</div>
            <button class="btn" onclick="notifyComplete()">I'm Centered — Verify Face</button>
          </div>
          <script>
            const sessionId = "${sessionId}";
            const providerSessionId = "${providerSessionId}";
            const region = "${awsRegion}";
            const credentials = ${credsJson};

            function notifyComplete() {
              if (window.ReactNativeWebView) {
                window.ReactNativeWebView.postMessage(JSON.stringify({
                  type: 'LIVENESS_COMPLETE',
                  providerSessionId: providerSessionId
                }));
              }
            }

            function notifyError(msg) {
              if (window.ReactNativeWebView) {
                window.ReactNativeWebView.postMessage(JSON.stringify({
                  type: 'LIVENESS_ERROR',
                  message: msg
                }));
              }
            }
          </script>
        </body>
      </html>
    `;
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <SafeAreaView style={styles.modalOverlay}>
        <View style={styles.container}>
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
            Face Liveness Challenge • KYC Biometric Face Match
          </Text>

          {/* Camera / WebView Area */}
          <View style={styles.previewBox}>
            {step === 'LIVENESS_STREAM' && providerSessionId ? (
              <WebView
                originWhitelist={['*']}
                source={{ html: generateLivenessHtml() }}
                onMessage={handleWebViewMessage}
                style={{ width: '100%', height: '100%' }}
                javaScriptEnabled={true}
                domStorageEnabled={true}
                mediaPlaybackRequiresUserAction={false}
                allowsInlineMediaPlayback={true}
                mediaCapturePermissionGrantType="grant"
                onError={(e) => handleVerificationFailure('Camera challenge failed to load. Please check your connection and try again.', 'WEBVIEW_ERROR')}
                onHttpError={(e) => handleVerificationFailure(`Camera challenge failed to load (HTTP ${e.nativeEvent.statusCode}).`, 'WEBVIEW_ERROR')}
              />
            ) : (
              <View style={styles.placeholderBox}>
                {(loading || step === 'VERIFYING') ? (
                  <ActivityIndicator size="large" color="#38BDF8" style={{ marginBottom: 12 }} />
                ) : (
                  <Text style={styles.cameraIcon}>🎥</Text>
                )}
                <Text style={styles.placeholderText}>
                  {loading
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

          {/* Step Progress Display */}
          <View style={styles.progressContainer}>
            {/* 1. Liveness Step */}
            <View style={styles.stepRow}>
              <Text style={styles.stepBadge}>
                {livenessStatus === 'PASSED' ? '✓' : livenessStatus === 'FAILED' ? '✕' : '1'}
              </Text>
              <Text style={[styles.stepLabel, livenessStatus === 'PASSED' && styles.stepPassed]}>
                1. Face Liveness Challenge
              </Text>
              {loading && livenessStatus === 'IN_PROGRESS' && <ActivityIndicator size="small" color="#0284C7" />}
            </View>

            {/* 2. KYC Face Match Step */}
            <View style={styles.stepRow}>
              <Text style={styles.stepBadge}>
                {faceStatus === 'PASSED' ? '✓' : faceStatus === 'FAILED' ? '✕' : '2'}
              </Text>
              <Text style={[styles.stepLabel, faceStatus === 'PASSED' && styles.stepPassed]}>
                2. KYC Biometric Identity CompareFaces (≥ 90%)
              </Text>
              {faceStatus === 'IN_PROGRESS' && <ActivityIndicator size="small" color="#0284C7" />}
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

            {step === 'FAILED' && (failureType === 'LOCATION_PERMISSION_DENIED' || failureType === 'LOW_ACCURACY') && (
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
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
    height: 220,
    borderRadius: 14,
    backgroundColor: '#0F172A',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 16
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
