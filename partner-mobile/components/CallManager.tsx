import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Modal, PermissionsAndroid, Platform, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { Socket } from 'socket.io-client';
import apiClient from '../services/api';
import { getMessengerSocket } from '../services/messengerSocket';
import { CALL_PAGE } from './callPage';
import { useTheme } from '../contexts/ThemeContext';
import { Icon } from './Icon';

/**
 * Messenger voice and video calls. Mounted once in the signed-in layout so that incoming
 * calls ring on every screen. Uses the same socket events as the website's call window.
 */

export interface CallTarget { peerId: string; name: string; video: boolean; conversationId?: string }
type Phase = 'incoming' | 'connecting' | 'ringing' | 'active' | 'ended';
interface Call extends CallTarget { uid: number; phase: Phase; outgoing: boolean; callId?: string; offer?: any; message?: string }

const RING_MS = 45000;
const FALLBACK_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
let begin: ((target: CallTarget) => void) | null = null;
let nextUid = 1;

/** Start a call from anywhere in the signed-in app. */
export const startCall = (target: CallTarget) => {
  if (begin) begin(target); else Alert.alert('Calls unavailable', 'Please try again in a moment.');
};

async function askPermissions(video: boolean): Promise<boolean> {
  if (Platform.OS !== 'android') return true; // iOS asks when the page opens the microphone
  const wanted = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, ...(video ? [PermissionsAndroid.PERMISSIONS.CAMERA] : [])];
  const got = await PermissionsAndroid.requestMultiple(wanted);
  return wanted.every((p) => got[p] === PermissionsAndroid.RESULTS.GRANTED);
}

async function iceServers(): Promise<any[]> {
  try {
    const list = (await apiClient.get('/messenger/turn-credentials')).data?.data?.iceServers;
    return Array.isArray(list) && list.length ? list : FALLBACK_ICE;
  } catch {
    return FALLBACK_ICE;
  }
}

export default function CallManager() {
  const { colors } = useTheme();
  const [call, setCall] = useState<Call | null>(null);
  const [media, setMedia] = useState(false); // WebView mounted
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const callRef = useRef<Call | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const web = useRef<WebView<{}>>(null);
  const pageStarted = useRef(false);
  const localIce = useRef<any[]>([]); // ours, waiting for a call id
  const remoteIce = useRef<any[]>([]); // theirs, waiting for the page
  const ringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const put = useCallback((next: Call | null) => { callRef.current = next; setCall(next); }, []);
  const patch = useCallback((c: Partial<Call>) => { if (callRef.current) put({ ...callRef.current, ...c }); }, [put]);
  const emit = (event: string, data: any) => socketRef.current?.emit(event, data);
  const toPage = (m: any) => web.current?.injectJavaScript(`window.fromApp(${JSON.stringify(m)});true;`);
  const live = () => { const c = callRef.current; return c && c.phase !== 'ended' ? c : null; };

  const stopRinging = useCallback(() => {
    if (ringTimer.current) clearTimeout(ringTimer.current);
    ringTimer.current = null;
    Vibration.cancel();
  }, []);

  /** Ends locally; the caller tells the other side first when that is needed. */
  const finish = useCallback((message: string) => {
    if (!callRef.current || callRef.current.phase === 'ended') return;
    stopRinging();
    setMedia(false);
    patch({ phase: 'ended', message });
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => put(null), 1800);
  }, [patch, put, stopRinging]);

  const open = useCallback((c: Omit<Call, 'uid'>) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    pageStarted.current = false;
    localIce.current = [];
    remoteIce.current = [];
    setMicOn(true); setCameraOn(true); setSeconds(0); setMedia(false);
    put({ ...c, uid: nextUid++ });
  }, [put]);

  const hangUp = useCallback(() => {
    const c = live();
    if (!c) return;
    if (c.callId) {
      if (c.phase === 'incoming') emit('call:reject', { call_id: c.callId, caller_id: c.peerId, reason: 'DECLINED' });
      else if (c.outgoing && c.phase !== 'active') emit('call:cancel', { call_id: c.callId, recipient_id: c.peerId });
      else emit('call:end', { call_id: c.callId, target_user_id: c.peerId });
    }
    finish(c.phase === 'incoming' ? 'Call declined' : 'Call ended');
  }, [finish]);

  // ── Outgoing ──
  useEffect(() => {
    begin = async (target) => {
      if (live()) return;
      open({ ...target, phase: 'connecting', outgoing: true });
      const uid = callRef.current?.uid;
      const [allowed, socket] = await Promise.all([askPermissions(target.video).catch(() => false), getMessengerSocket()]);
      if (callRef.current?.uid !== uid || !live()) return;
      if (!allowed) return finish(`Allow the microphone${target.video ? ' and camera' : ''} in your phone settings to call`);
      if (!socket) return finish('Could not connect. Please try again.');
      socketRef.current = socket;
      setMedia(true);
    };
    return () => { begin = null; };
  }, [finish, open]);

  const accept = async () => {
    const c = live();
    if (!c || c.phase !== 'incoming') return;
    stopRinging();
    patch({ phase: 'connecting' });
    const allowed = await askPermissions(c.video).catch(() => false);
    const now = live();
    if (!now || now.uid !== c.uid) return;
    if (!allowed) {
      emit('call:reject', { call_id: c.callId, caller_id: c.peerId, reason: 'PERMISSION_DENIED' });
      return finish(`Allow the microphone${c.video ? ' and camera' : ''} in your phone settings to answer`);
    }
    setMedia(true);
  };

  const sendOffer = (sdp: any) => {
    const c = live();
    const socket = socketRef.current;
    if (!c || !socket) return;
    socket.timeout(12000).emit('call:initiate', { recipient_id: c.peerId, conversation_id: c.conversationId, call_type: c.video ? 'video' : 'voice', sdp }, (err: any, res: any) => {
      const now = live();
      if (!now || now.uid !== c.uid) {
        // Hung up before the server replied
        if (!err && res?.success) emit('call:cancel', { call_id: res.call_id, recipient_id: res.recipient_id || c.peerId });
        return;
      }
      if (err) return finish('Could not connect. Please try again.');
      if (!res?.success) return finish(res?.reason === 'BUSY' ? 'On another call' : res?.reason === 'RECIPIENT_OFFLINE' ? 'Not online right now' : 'Could not place the call');
      const peerId = res.recipient_id || c.peerId;
      patch({ callId: res.call_id, peerId, ...(now.phase === 'connecting' ? { phase: 'ringing' as Phase } : {}) });
      localIce.current.splice(0).forEach((candidate) => emit('call:ice-candidate', { call_id: res.call_id, target_user_id: peerId, candidate }));
      ringTimer.current = setTimeout(() => {
        const r = live();
        if (r?.uid !== c.uid || r.phase !== 'ringing') return;
        emit('call:cancel', { call_id: r.callId, recipient_id: r.peerId });
        finish('No answer');
      }, RING_MS);
    });
  };

  const onPage = async (raw: string) => {
    let m: any;
    try { m = JSON.parse(raw); } catch { return; }
    const c = live();
    if (!c) return;
    if (m.t === 'ready') {
      const ice = await iceServers();
      const now = live();
      if (!now || now.uid !== c.uid || pageStarted.current) return;
      if (!now.outgoing && !now.offer) {
        emit('call:reject', { call_id: now.callId, caller_id: now.peerId, reason: 'NO_OFFER' });
        return finish('Could not connect the call');
      }
      toPage(now.outgoing ? { t: 'call', ice, video: now.video } : { t: 'accept', ice, video: now.video, sdp: now.offer });
      pageStarted.current = true;
      remoteIce.current.splice(0).forEach((candidate) => toPage({ t: 'ice', candidate }));
    } else if (m.t === 'offer') {
      sendOffer(m.sdp);
    } else if (m.t === 'answer') {
      emit('call:answer', { call_id: c.callId, caller_id: c.peerId, sdp: m.sdp });
    } else if (m.t === 'ice') {
      if (c.callId) emit('call:ice-candidate', { call_id: c.callId, target_user_id: c.peerId, candidate: m.candidate });
      else localIce.current.push(m.candidate);
    } else if (m.t === 'connected') {
      stopRinging();
      patch({ phase: 'active' });
    } else if (m.t === 'lost' || m.t === 'error') {
      if (c.callId) emit('call:end', { call_id: c.callId, target_user_id: c.peerId });
      finish(m.t === 'lost' ? 'Connection lost' : m.name === 'NotAllowedError' ? 'Microphone or camera permission is needed' : m.name === 'Unsupported' ? m.message : 'Could not open the microphone or camera');
    }
  };

  // ── Signals from the other side ──
  useEffect(() => {
    let mounted = true;
    let off = () => {};
    getMessengerSocket().then((socket) => {
      if (!socket || !mounted) return;
      socketRef.current = socket;
      // Every event but the first belongs to the current call; anything else is stale
      const mine = (d: any) => { const c = live(); return c && (!d?.call_id || !c.callId || d.call_id === c.callId) ? c : null; };
      const handlers: Record<string, (d: any) => void> = {
        'call:incoming': (d) => {
          if (!d?.call_id || !d.caller_id) return;
          const current = live();
          if (current) {
            if (current.callId !== d.call_id) socket.emit('call:busy', { call_id: d.call_id, caller_id: d.caller_id });
            return;
          }
          open({ phase: 'incoming', outgoing: false, callId: d.call_id, peerId: d.caller_id, name: d.caller_name || 'User', video: d.call_type === 'video', conversationId: d.conversation_id, offer: d.sdp });
          Vibration.vibrate([0, 900, 1100], true);
          // Close quietly: a "reject" here would drop the call if it was answered on another device
          ringTimer.current = setTimeout(() => { if (callRef.current?.callId === d.call_id && callRef.current?.phase === 'incoming') finish('Missed call'); }, RING_MS);
        },
        'call:offer': (d) => { const c = mine(d); if (c && !c.outgoing && !c.offer && d?.sdp) patch({ offer: d.sdp }); },
        'call:answer': (d) => { const c = mine(d); if (!c?.outgoing || !d?.sdp) return; stopRinging(); if (c.phase === 'ringing') patch({ phase: 'connecting' }); toPage({ t: 'answer', sdp: d.sdp }); },
        'call:ice-candidate': (d) => { if (!mine(d) || !d?.candidate) return; if (pageStarted.current) toPage({ t: 'ice', candidate: d.candidate }); else remoteIce.current.push(d.candidate); },
        'call:rejected': (d) => { if (mine(d)) finish('Call declined'); },
        'call:cancelled': (d) => { if (mine(d)) finish('Missed call'); },
        'call:ended': (d) => { if (mine(d)) finish('Call ended'); },
        'call:busy': (d) => { if (mine(d)?.outgoing) finish('On another call'); },
        'call:unavailable': (d) => { if (mine(d)?.outgoing) finish('Not online right now'); },
        'call:error': (d) => { if (mine(d)) finish(d?.message || 'Call failed'); },
      };
      Object.entries(handlers).forEach(([e, h]) => socket.on(e, h));
      off = () => Object.entries(handlers).forEach(([e, h]) => socket.off(e, h));
    });
    return () => { mounted = false; off(); };
  }, [finish, open, patch, stopRinging]);

  // Signing out or closing the layout must not leave the other person in a dead call
  const hangUpRef = useRef(hangUp);
  hangUpRef.current = hangUp;
  useEffect(() => () => {
    hangUpRef.current();
    if (closeTimer.current) clearTimeout(closeTimer.current);
    Vibration.cancel();
  }, []);

  const active = call?.phase === 'active';
  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [active]);

  if (!call) return null;
  const status = {
    incoming: `Incoming ${call.video ? 'video' : 'voice'} call`,
    connecting: 'Connecting…',
    ringing: 'Ringing…',
    active: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
    ended: call.message || 'Call ended',
  }[call.phase];
  const showVideo = call.video && active;
  const round = (icon: string, label: string, onPress: () => void, color: string) => (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.control}>
      <View style={[styles.circle, { backgroundColor: color }]}><Icon name={icon} size={24} color="#fff" /></View>
      <Text style={styles.controlText}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible animationType="fade" onRequestClose={hangUp} statusBarTranslucent>
      <View style={styles.screen}>
        {media && (
          <WebView<{}>
            ref={web}
            source={{ html: CALL_PAGE, baseUrl: 'https://gharkapaisa.in' }}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mediaCapturePermissionGrantType="grant"
            androidLayerType="hardware"
            onMessage={(e) => onPage(e.nativeEvent.data)}
            style={[StyleSheet.absoluteFill, { backgroundColor: '#0b1220' }]}
          />
        )}
        <View style={styles.overlay} pointerEvents="box-none">
          <View style={showVideo ? styles.topSmall : styles.top}>
            {!showVideo && <View style={[styles.avatar, { backgroundColor: colors.primaryDark }]}><Text style={styles.avatarText}>{call.name.charAt(0).toUpperCase()}</Text></View>}
            <Text style={showVideo ? styles.nameSmall : styles.name} numberOfLines={1}>{call.name}</Text>
            <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>
          </View>
          <View style={styles.controls}>
            {call.phase === 'incoming' && <>{round('x', 'Decline', hangUp, '#DC2626')}{round(call.video ? 'video' : 'phone', 'Accept', accept, '#16A34A')}</>}
            {['connecting', 'ringing', 'active'].includes(call.phase) && (
              <>
                {active && round(micOn ? 'mic' : 'mic-off', micOn ? 'Mute' : 'Unmute', () => { toPage({ t: 'mic', on: !micOn }); setMicOn(!micOn); }, micOn ? '#475569' : '#B45309')}
                {active && call.video && round(cameraOn ? 'video' : 'videocam-off', cameraOn ? 'Camera off' : 'Camera on', () => { toPage({ t: 'camera', on: !cameraOn }); setCameraOn(!cameraOn); }, cameraOn ? '#475569' : '#B45309')}
                {round('x', 'End', hangUp, '#DC2626')}
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0b1220' },
  overlay: { ...StyleSheet.absoluteFill, justifyContent: 'space-between', paddingTop: 90, paddingBottom: 60 },
  top: { alignItems: 'center', gap: 10, paddingHorizontal: 24 },
  topSmall: { position: 'absolute', top: 44, left: 18, right: 130 },
  avatar: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  avatarText: { color: '#fff', fontSize: 42, fontWeight: '800' },
  name: { color: '#fff', fontSize: 25, fontWeight: '800' },
  nameSmall: { color: '#fff', fontSize: 16, fontWeight: '800' },
  status: { color: '#CBD5E1', fontSize: 15, textAlign: 'center' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 34, marginTop: 'auto' },
  control: { alignItems: 'center', gap: 7, minWidth: 66 },
  circle: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center' },
  controlText: { color: '#E2E8F0', fontSize: 12, fontWeight: '600' },
});
