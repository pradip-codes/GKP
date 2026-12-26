import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { WEBSITE, isFormPath, isWebsiteLink } from '../../services/sharedLink.service';

/** The customer form from a shared link. It is the website's own form, so every bank shows the same fields in both. */
export default function WebFormScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ path?: string }>();
  const path = String(params.path || '');
  const valid = isFormPath(path);
  const web = useRef<WebView<{}>>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = useCallback(() => {
    // Opened from WhatsApp there is no earlier screen, so go to the app's start screen
    if (router.canGoBack()) router.back();
    else router.replace('/' as any);
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack && !failed) web.current?.goBack();
      else close();
      return true;
    });
    return () => sub.remove();
  }, [canGoBack, failed, close]);

  // Bank pages, phone and WhatsApp links open outside the app
  const openOutside = (url: string) => {
    if (/^(https?|tel|mailto|whatsapp|upi|intent):/i.test(url)) Linking.openURL(url).catch(() => undefined);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['bottom', 'left', 'right']}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={close} accessibilityRole="button" accessibilityLabel="Close form" style={styles.close}>
          <Icon name="arrow-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Application Form</Text>
      </View>
      {!valid || failed ? (
        <View style={styles.center}>
          <Text style={[styles.message, { color: colors.text }]}>
            {valid ? 'The form could not load. Check your internet connection and try again.' : 'This link is not valid. Please ask for a new link.'}
          </Text>
          {valid && (
            <TouchableOpacity onPress={() => setFailed(false)} accessibilityRole="button" style={[styles.button, { backgroundColor: colors.primary }]}>
              <Text style={styles.buttonText}>Try Again</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <WebView<{}>
            key={path}
            ref={web}
            source={{ uri: WEBSITE + path }}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            startInLoadingState
            renderLoading={() => (
              <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: colors.bg }]}>
                <ActivityIndicator size="large" color={colors.primary} />
              </View>
            )}
            onNavigationStateChange={(s) => setCanGoBack(s.canGoBack)}
            onShouldStartLoadWithRequest={(r) => {
              if (r.isTopFrame === false || r.url.startsWith('about:')) return true;
              if (isWebsiteLink(r.url)) {
                // "Back to Home" on the form returns to the app, not to the website inside the app
                if (!/^https:\/\/gharkapaisa\.in\/?$/i.test(r.url)) return true;
                close();
                return false;
              }
              openOutside(r.url);
              return false;
            }}
            onOpenWindow={(e) => openOutside(e.nativeEvent.targetUrl)}
            onError={() => setFailed(true)}
            style={{ flex: 1, backgroundColor: colors.bg }}
          />
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', height: 52, paddingHorizontal: 8, borderBottomWidth: 1 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '700', marginLeft: 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  message: { fontSize: 15, lineHeight: 22, textAlign: 'center', marginBottom: 18 },
  button: { paddingHorizontal: 24, paddingVertical: 13, borderRadius: 10 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
