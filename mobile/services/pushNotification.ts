import { Alert, Platform, NativeModules, PermissionsAndroid } from 'react-native';
import notificationService from './notification.service';
import { parseDeepLinkUrl } from './deeplink.service';

/**
 * Firebase Cloud Messaging (FCM) for every panel.
 *
 * - registerPushNotifications(): ask permission, get the FCM token, register it with the backend
 *   (POST /notifications/device-token), keep it fresh, and show foreground messages.
 * - unregisterPushNotifications(): on logout, deactivate this device's token on the backend.
 * - resolvePushTarget(): map a push's data payload to an app route for tap-to-open.
 *
 * Every helper is a no-op when the Firebase native module is not in the build
 * (Expo Go, or a build made without google-services.json).
 */

const getMessaging = (): any | null => {
  if (Platform.OS === 'web' || !NativeModules.RNFBAppModule) return null;
  try {
    const mod = require('@react-native-firebase/messaging');
    return mod.default || mod;
  } catch {
    return null;
  }
};

export const isPushAvailable = (): boolean => getMessaging() !== null;

let currentToken: string | null = null;
let unsubscribeTokenRefresh: (() => void) | null = null;
let unsubscribeForeground: (() => void) | null = null;
let foregroundOpenHandler: ((target: string) => void) | null = null;

/** Called by the root navigator so a foreground alert's "View" button can open the screen. */
export const setForegroundOpenHandler = (handler: ((target: string) => void) | null) => {
  foregroundOpenHandler = handler;
};

/**
 * Calls `onOpen` with the app route when the user taps a push, both while the app is in the
 * background and when the tap starts the app. Returns a function that stops listening.
 */
export const listenForPushOpens = (onOpen: (target: string) => void): (() => void) => {
  const messaging = getMessaging();
  if (!messaging) return () => {};
  let active = true;
  try {
    // Firebase returns the message that started the app only once.
    messaging().getInitialNotification()
      .then((message: any) => { if (active && message) onOpen(resolvePushTarget(message.data)); })
      .catch(() => {});
    const unsubscribe = messaging().onNotificationOpenedApp((message: any) => {
      onOpen(resolvePushTarget(message?.data));
    });
    return () => { active = false; unsubscribe(); };
  } catch (error) {
    console.warn('[PushNotifications] Could not listen for notification taps:', error);
    return () => {};
  }
};

const requestAndroidNotificationPermission = async (): Promise<boolean> => {
  // Android 13+ (API 33) needs the runtime POST_NOTIFICATIONS permission.
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return true;
  const permission = (PermissionsAndroid.PERMISSIONS as any).POST_NOTIFICATIONS || 'android.permission.POST_NOTIFICATIONS';
  const result = await PermissionsAndroid.request(permission);
  return result === PermissionsAndroid.RESULTS.GRANTED;
};

/** Route for a push's data payload: entity id first, then its link, else the Notifications screen. */
export const resolvePushTarget = (data: Record<string, any> | undefined | null): string => {
  const d = data || {};
  const clean = (v: any) => {
    const s = String(v ?? '').trim();
    return /^[a-zA-Z0-9\-_]{1,64}$/.test(s) ? s : '';
  };
  const appId = clean(d.application_id);
  if (appId) return `/(app)/application-details?id=${appId}`;
  const leadId = clean(d.lead_id);
  if (leadId) return `/(app)/lead-details?id=${leadId}`;
  const custId = clean(d.customer_id);
  if (custId) return `/(app)/customer-details?id=${custId}`;

  const link = String(d.redirect_url || d.link || '').trim();
  if (link) {
    // Web links carry a panel prefix (/partner/wallet, /employee/attendance): try with and without it.
    const path = link.replace(/^https?:\/\/[^/]+/i, '');
    const withoutPanel = path.replace(/^\/(partner|employee|admin|super-admin|superadmin|hr|operations|operator)(?=\/)/i, '');
    for (const candidate of [path, withoutPanel]) {
      const route = parseDeepLinkUrl(candidate);
      const needsId = /(application|lead|customer)-details$/.test(route?.path || '');
      // These screens stay open in the background: `opened` makes them load the new state
      if (route && /(travel|recharge|service-desk)$/.test(route.path)) return `${route.path}?opened=${Date.now()}`;
      if (route && (!needsId || route.params?.id)) return route.fullTarget;
    }
  }
  return '/(app)/notifications';
};

/**
 * Initializes and registers the device push token. Safe to call on every login / session restore:
 * listeners are attached once.
 */
export const registerPushNotifications = async (): Promise<string | null> => {
  const messaging = getMessaging();
  if (!messaging) return null;

  try {
    // 1. Permission (Android 13+ runtime prompt, then FCM / iOS authorization)
    const androidGranted = await requestAndroidNotificationPermission();
    const authStatus = await messaging().requestPermission();
    const isAuthorized =
      androidGranted &&
      (authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
        authStatus === messaging.AuthorizationStatus.PROVISIONAL);

    if (!isAuthorized) {
      console.log('[PushNotifications] User denied push notification permissions.');
      return null;
    }

    // 2. FCM token → backend
    const fcmToken = await messaging().getToken();
    if (fcmToken) {
      currentToken = fcmToken;
      await notificationService.registerDevicePushToken(fcmToken, Platform.OS);
    }

    // 3. Token refresh (attach once)
    if (!unsubscribeTokenRefresh) {
      unsubscribeTokenRefresh = messaging().onTokenRefresh(async (newToken: string) => {
        currentToken = newToken;
        await notificationService.registerDevicePushToken(newToken, Platform.OS);
      });
    }

    // 4. Foreground messages: FCM does not show a system notification while the app is open.
    if (!unsubscribeForeground) {
      unsubscribeForeground = messaging().onMessage(async (remoteMessage: any) => {
        notificationService.fetchUnreadCount().catch(() => {}); // updates the bell
        const title = remoteMessage?.notification?.title || remoteMessage?.data?.title || 'Notification';
        const body = remoteMessage?.notification?.body || remoteMessage?.data?.body || '';
        const target = resolvePushTarget(remoteMessage?.data);
        Alert.alert(title, body, [
          { text: 'Dismiss', style: 'cancel' },
          { text: 'View', onPress: () => foregroundOpenHandler?.(target) },
        ]);
      });
    }

    return fcmToken;
  } catch (error) {
    console.warn('[PushNotifications] Firebase Messaging unavailable or not configured:', error);
    return null;
  }
};

/** On logout: stop pushes to this device for the user who is leaving. Call before the session is cleared. */
export const unregisterPushNotifications = async (): Promise<void> => {
  const messaging = getMessaging();
  try {
    const token = currentToken || (messaging ? await messaging().getToken() : null);
    if (token) await notificationService.unregisterDevicePushToken(token);
  } catch (error) {
    console.warn('[PushNotifications] Token unregister failed:', error);
  } finally {
    currentToken = null;
  }
};
