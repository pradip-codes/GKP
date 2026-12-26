import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, Image, Linking, ActivityIndicator } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { enrollMyFace } from '../services/attendance-enrollment.service';

const RULES = ['Good light on your face', 'Remove mask and sunglasses', 'Only you in the photo'];

/** A new employee adds the face photo that every attendance scan is compared with. Camera only, no gallery. */
export function FaceEnrollmentModal({ visible, onClose, onEnrolled }: {
  visible: boolean; onClose: () => void; onEnrolled: () => void;
}) {
  const [photo, setPhoto] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState(false); // camera permission refused
  const [error, setError] = useState('');

  useEffect(() => {
    if (visible) { setPhoto(null); setError(''); setBlocked(false); }
  }, [visible]);

  const takePhoto = async () => {
    setError('');
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      setBlocked(!permission.granted);
      if (!permission.granted) {
        setError('Camera permission is blocked. Allow the camera for this app in your phone settings.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({ cameraType: ImagePicker.CameraType.front, quality: 0.8 });
      const asset = result.canceled ? null : result.assets?.[0];
      if (asset) setPhoto({ uri: asset.uri, name: 'face.jpg', type: asset.mimeType || 'image/jpeg' });
    } catch {
      setError('The camera could not be opened. Close other apps that use the camera and try again.');
    }
  };

  const save = async () => {
    if (!photo || saving) return;
    setSaving(true);
    setError('');
    try {
      await enrollMyFace(photo);
      onEnrolled();
    } catch (err: any) {
      setError(err?.message || 'The photo could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={saving ? () => {} : onClose}>
      <SafeAreaView style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>Add Your Face Photo</Text>
          <Text style={styles.text}>Your attendance scan is matched with this photo. Once saved, only the Super Admin can change it.</Text>
          {photo ? (
            <Image source={{ uri: photo.uri }} style={styles.preview} accessibilityLabel="Your photo" />
          ) : (
            <View style={[styles.preview, styles.empty]}><Icon name="user" size={72} color="#059669" /></View>
          )}
          {RULES.map((rule) => (
            <View key={rule} style={styles.rule}>
              <Icon name="check" size={15} color="#059669" />
              <Text style={styles.ruleText}>{rule}</Text>
            </View>
          ))}
          {!!error && <Text style={styles.error}>{error}</Text>}
          <TouchableOpacity style={styles.primary} onPress={blocked ? () => Linking.openSettings() : photo ? save : takePhoto} disabled={saving} accessibilityRole="button">
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>{blocked ? 'Open Settings' : photo ? 'Save Photo' : 'Open Camera'}</Text>}
          </TouchableOpacity>
          {(photo || blocked) && (
            <TouchableOpacity style={styles.secondary} onPress={takePhoto} disabled={saving} accessibilityRole="button">
              <Text style={styles.secondaryText}>{blocked ? 'Try Again' : 'Retake'}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.secondary} onPress={onClose} disabled={saving} accessibilityRole="button">
            <Text style={styles.secondaryText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.75)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 22, gap: 8 },
  title: { fontSize: 19, fontWeight: '800', color: '#064E3B', textAlign: 'center' },
  text: { fontSize: 13.5, lineHeight: 19, color: '#475569', textAlign: 'center' },
  preview: { alignSelf: 'center', width: 160, height: 160, borderRadius: 80, marginVertical: 10, borderWidth: 3, borderColor: '#10B981' },
  empty: { backgroundColor: '#F0FDF4', alignItems: 'center', justifyContent: 'center' },
  rule: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ruleText: { fontSize: 13, color: '#334155' },
  error: { fontSize: 13, lineHeight: 19, fontWeight: '600', color: '#B91C1C', textAlign: 'center', marginTop: 4 },
  primary: { backgroundColor: '#059669', borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  secondary: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: '#475569', fontSize: 14, fontWeight: '700' },
});
