import React, { useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  ScrollView,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useTheme } from '../contexts/ThemeContext';
import { Icon } from './Icon';
import apiClient from '../services/api';

const MAX_BYTES = 15 * 1024 * 1024;

interface HdfcMisUploadModalProps {
  visible: boolean;
  onClose: () => void;
  onUploaded?: (data: any) => void;
}

export function canUserUploadHdfcMis(user: any): boolean {
  if (!user) return false;
  const role = String(user?.actual_role || user?.role || '').toUpperCase();
  const desg = String(user?.designation || '').trim().toUpperCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
  return (role === 'SUPER_ADMIN' && user?.is_sub_admin !== true) || desg === 'ADMINISTRATIVE OPERATOR';
}

/**
 * HdfcMisUploadModal — Bulk HDFC Bank MIS upload (.xlsx/.xls/.csv).
 * Posts multipart 'file' to POST /admin/applications/bulk-upload-hdfc.
 * Restricted to SUPER_ADMIN role and Administrative Operator designation.
 */
export default function HdfcMisUploadModal({ visible, onClose, onUploaded }: HdfcMisUploadModalProps) {
  const { colors, isDark } = useTheme();
  const [file, setFile] = useState<{ uri: string; name: string; mimeType?: string; size?: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const reset = () => {
    setFile(null);
    setUploading(false);
    setProgress(0);
    setResult(null);
    setErrorMsg('');
  };

  const handleClose = () => {
    if (uploading) return;
    reset();
    onClose();
  };

  const handlePickFile = async () => {
    if (uploading) return;
    setErrorMsg('');
    setResult(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
          'text/comma-separated-values',
          '*/*',
        ],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return;
      const asset = picked.assets[0];
      if (!/\.(xlsx|xls|csv)$/i.test(asset.name || '')) {
        setErrorMsg('Only Excel (.xlsx, .xls) and CSV (.csv) files are allowed.');
        return;
      }
      if (asset.size && asset.size > MAX_BYTES) {
        setErrorMsg('File is too large. Maximum allowed size is 15 MB.');
        return;
      }
      setFile({
        uri: asset.uri,
        name: asset.name || 'hdfc_mis.xlsx',
        mimeType: asset.mimeType || 'application/octet-stream',
        size: asset.size,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not select file.');
    }
  };

  const handleUpload = async () => {
    if (!file || uploading) return;
    setUploading(true);
    setProgress(0);
    setErrorMsg('');
    setResult(null);

    const formData = new FormData();
    formData.append('file', {
      uri: file.uri,
      name: file.name,
      type: file.mimeType || 'application/octet-stream',
    } as any);

    try {
      const res = await apiClient.post('/admin/applications/bulk-upload-hdfc', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 60000,
        onUploadProgress: (evt) => {
          if (evt.total) setProgress(Math.round((evt.loaded / evt.total) * 100));
        },
      });
      const data = res.data?.data || {};
      setResult({
        total_rows: data.total_rows ?? 0,
        matched_updated: data.matched_updated ?? 0,
        unmatched_or_non_hdfc_skipped: data.unmatched_or_non_hdfc_skipped ?? 0,
        skipped_app_numbers: data.skipped_app_numbers || [],
        message: res.data?.message || 'Upload complete',
      });
      setProgress(100);
      onUploaded?.(data);
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          err?.message ||
          'Upload failed. Please try again.'
      );
    } finally {
      setUploading(false);
    }
  };

  const cardBg = isDark ? '#1E293B' : '#FFFFFF';
  const dropBg = file ? (isDark ? '#064E3B30' : '#F0FDF4') : (isDark ? '#0F172A' : '#F9FAFB');

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: cardBg }]}>
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={[styles.title, { color: colors.text }]}>Upload Bulk Application — HDFC MIS</Text>
              <Text style={[styles.subtitle, { color: colors.textLight }]}>
                Select the HDFC MIS file (.xlsx, .xls, .csv). Rows match by APP No and only non-empty cells are updated.
              </Text>
            </View>
            <TouchableOpacity onPress={handleClose} disabled={uploading}>
              <Icon name="close" size={20} color={colors.textLight} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <TouchableOpacity
              onPress={handlePickFile}
              disabled={uploading}
              style={[
                styles.dropZone,
                {
                  backgroundColor: dropBg,
                  borderColor: file ? '#12B76A' : colors.border,
                },
              ]}
            >
              <Icon name="file-text" size={30} color={file ? '#12B76A' : colors.textLight} />
              {file ? (
                <View style={{ alignItems: 'center', marginTop: 8 }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#027A48' }}>{file.name}</Text>
                  {file.size != null && (
                    <Text style={{ fontSize: 11, color: colors.textLight, marginTop: 3 }}>
                      {(file.size / 1024).toFixed(1)} KB
                    </Text>
                  )}
                </View>
              ) : (
                <View style={{ alignItems: 'center', marginTop: 8 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textMid }}>
                    Tap to select .xlsx, .xls, or .csv file
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textLight, marginTop: 3 }}>Maximum allowed size: 15 MB</Text>
                </View>
              )}
            </TouchableOpacity>

            {!!errorMsg && (
              <View style={styles.errorBox}>
                <Icon name="alert-triangle" size={15} color="#B42318" />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            )}

            {uploading && (
              <View style={{ marginTop: 14 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.textMid }}>Uploading MIS...</Text>
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#0D9488' }}>{progress}%</Text>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progress}%` }]} />
                </View>
              </View>
            )}

            {result && (
              <View style={styles.resultBox}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
                  <Icon name="check-circle" size={16} color="#027A48" />
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#027A48', flex: 1 }}>{result.message}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {[
                    { label: 'Total Rows', value: result.total_rows, color: '#101828' },
                    { label: 'Matched & Updated', value: result.matched_updated, color: '#027A48' },
                    { label: 'Skipped / Non-HDFC', value: result.unmatched_or_non_hdfc_skipped, color: '#B54708' },
                  ].map((s) => (
                    <View key={s.label} style={styles.statCell}>
                      <Text style={{ fontSize: 17, fontWeight: '900', color: s.color }}>{s.value}</Text>
                      <Text style={{ fontSize: 10, fontWeight: '700', color: '#667085', marginTop: 2, textAlign: 'center' }}>
                        {s.label}
                      </Text>
                    </View>
                  ))}
                </View>
                {result.skipped_app_numbers?.length > 0 && (
                  <Text style={{ marginTop: 8, fontSize: 11, color: '#B54708' }}>
                    Skipped APP No(s): {result.skipped_app_numbers.slice(0, 10).join(', ')}
                    {result.skipped_app_numbers.length > 10 ? ` +${result.skipped_app_numbers.length - 10} more` : ''}
                  </Text>
                )}
              </View>
            )}
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity
              onPress={handleClose}
              disabled={uploading}
              style={[styles.cancelBtn, { borderColor: colors.border }]}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                {result ? 'Close' : 'Cancel'}
              </Text>
            </TouchableOpacity>

            {!result ? (
              <TouchableOpacity
                onPress={handleUpload}
                disabled={!file || uploading}
                style={[styles.uploadBtn, { opacity: !file || uploading ? 0.5 : 1 }]}
              >
                {uploading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#fff' }}>Upload & Update</Text>
                )}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity onPress={reset} style={styles.uploadBtn}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#fff' }}>Upload Another</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 460, borderRadius: 16, padding: 18, maxHeight: '88%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 },
  title: { fontSize: 16.5, fontWeight: '800' },
  subtitle: { fontSize: 12, marginTop: 4, lineHeight: 17 },
  dropZone: { borderWidth: 2, borderStyle: 'dashed', borderRadius: 12, paddingVertical: 24, paddingHorizontal: 14, alignItems: 'center' },
  errorBox: { marginTop: 12, flexDirection: 'row', gap: 8, backgroundColor: '#FEF3F2', borderColor: '#FDA29B', borderWidth: 1, borderRadius: 10, padding: 10 },
  errorText: { color: '#B42318', fontSize: 12, fontWeight: '600', flex: 1 },
  progressTrack: { height: 8, borderRadius: 99, backgroundColor: '#EAECF0', overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#0D9488' },
  resultBox: { marginTop: 14, borderWidth: 1, borderColor: '#A6F4C5', backgroundColor: '#ECFDF3', borderRadius: 12, padding: 12 },
  statCell: { flex: 1, backgroundColor: '#fff', borderColor: '#D1FADF', borderWidth: 1, borderRadius: 10, padding: 8, alignItems: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 },
  cancelBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  uploadBtn: { backgroundColor: '#0D9488', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
});
