import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import { uploadCustomerDocument } from '../../services/application.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

interface PickedFile {
  uri: string;
  name: string;
  size: number;
  type: string;
}

// Helper function to format file size
const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
};

export default function CustomerUploadScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const params = useLocalSearchParams<{ token?: string }>();
  const [tokenInput, setTokenInput] = useState(params.token || '');
  const [docType, setDocType] = useState('PAN_CARD');
  const [selectedFile, setSelectedFile] = useState<PickedFile | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadedDocs, setUploadedDocs] = useState<string[]>([]);
  const [showSourceModal, setShowSourceModal] = useState(false);

  const processSelectedFile = async (uri: string, name?: string, mimeType?: string, fileSize?: number) => {
    try {
      let resolvedSize = fileSize;
      if (!resolvedSize) {
        const fileInfo = await FileSystem.getInfoAsync(uri);
        resolvedSize = fileInfo.exists ? fileInfo.size : 0;
      }

      const MAX_SIZE = 5 * 1024 * 1024; // 5MB (server-side portal controller limit)
      if (resolvedSize > MAX_SIZE) {
        Alert.alert(i18n.t('app_public_customer_upload.alert_file_too_large','File Too Large'), i18n.t('app_public_customer_upload.alertmsg_maximum_file_size_is_5mb_plea','Maximum file size is 5MB. Please select a smaller file.'));
        return;
      }

      const fileName = name || uri.split('/').pop() || `${docType.toLowerCase()}_${Date.now()}.jpg`;
      const detectedType = mimeType || (fileName.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

      setSelectedFile({
        uri,
        name: fileName,
        size: resolvedSize,
        type: detectedType,
      });
    } catch (err: any) {
      console.error('File processing error:', err);
      Alert.alert(i18n.t('app_public_customer_upload.alert_file_error','File Error'), i18n.t('app_public_customer_upload.alertmsg_could_not_read_selected_file','Could not read selected file.'));
    }
  };

  const handlePickDocument = async () => {
    setShowSourceModal(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      await processSelectedFile(asset.uri, asset.name, asset.mimeType, asset.size);
    } catch (err: any) {
      console.error('Document picker error:', err);
      Alert.alert(i18n.t('app_public_customer_upload.alert_error','Error'), i18n.t('app_public_customer_upload.alertmsg_failed_to_pick_document_pleas','Failed to pick document. Please try again.'));
    }
  };

  const handleTakePhoto = async () => {
    setShowSourceModal(false);
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(i18n.t('app_public_customer_upload.alert_permission_required','Permission Required'), i18n.t('app_public_customer_upload.alertmsg_camera_access_is_required_to_t','Camera access is required to take photo proofs.'));
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.85,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      const fileName = `${docType.toLowerCase()}_${Date.now()}.jpg`;
      await processSelectedFile(asset.uri, fileName, 'image/jpeg', asset.fileSize);
    } catch (err: any) {
      console.error('Camera error:', err);
      Alert.alert(i18n.t('app_public_customer_upload.alert_error','Error'), i18n.t('app_public_customer_upload.alertmsg_failed_to_capture_photo_with_c','Failed to capture photo with camera.'));
    }
  };

  const handlePickFromGallery = async () => {
    setShowSourceModal(false);
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(i18n.t('app_public_customer_upload.alert_permission_required','Permission Required'), i18n.t('app_public_customer_upload.alertmsg_photo_library_access_is_requir','Photo library access is required to choose photos.'));
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.85,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      const fileName = asset.fileName || `${docType.toLowerCase()}_${Date.now()}.jpg`;
      await processSelectedFile(asset.uri, fileName, asset.mimeType || 'image/jpeg', asset.fileSize);
    } catch (err: any) {
      console.error('Gallery picker error:', err);
      Alert.alert(i18n.t('app_public_customer_upload.alert_error','Error'), i18n.t('app_public_customer_upload.alertmsg_failed_to_select_image_from_ph','Failed to select image from photo library.'));
    }
  };

  const handleUpload = async () => {
    if (!tokenInput.trim()) {
      Alert.alert(i18n.t('app_public_customer_upload.alert_required','Required'), i18n.t('app_public_customer_upload.alertmsg_please_enter_your_upload_token','Please enter your Upload Token or Application Reference ID.'));
      return;
    }
    if (!selectedFile) {
      Alert.alert(i18n.t('app_public_customer_upload.alert_required','Required'), i18n.t('app_public_customer_upload.alertmsg_please_select_a_document_or_ca','Please select a document or capture a photo first.'));
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('document_type', docType);
      formData.append('document', {
        uri: selectedFile.uri,
        name: selectedFile.name,
        type: selectedFile.type,
      } as any);

      await uploadCustomerDocument(tokenInput.trim(), formData);

      setUploadedDocs((prev) => [...prev, docType]);
      const uploadedName = selectedFile.name;
      setSelectedFile(null);
      Alert.alert('Uploaded Successfully', `${docType.replace('_', ' ')} (${uploadedName}) uploaded for verification.`);
    } catch (err: any) {
      Alert.alert('Upload Failed', err.message || 'Could not upload document.');
      console.error('Upload error:', err);
    } finally {
      setUploading(false);
    }
  };

  const docOptions = [
    { key: 'PAN_CARD', label: 'PAN Card Copy' },
    { key: 'AADHAAR_CARD', label: 'Aadhaar Card (Front/Back)' },
    { key: 'SALARY_SLIP', label: 'Latest 3 Months Salary Slip' },
    { key: 'BANK_STATEMENT', label: '6 Months Bank Statement' },
    { key: 'ELECTRICITY_BILL', label: 'Utility Bill (Address Proof)' },
  ];

  return (
    <ScrollView contentContainerStyle={[styles.container, { flexGrow: 1 }]} keyboardShouldPersistTaps="handled">
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('customer_upload.customer_self_service','CUSTOMER SELF-SERVICE')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('customer_upload.document_upload_desk','Document Upload Desk')} </Text>
        </View>
      </View>

      {/* Main Card — centered below header */}
      <View style={{ flex: 1, justifyContent: 'center' }}>
      <Card style={[styles.card, { alignSelf: 'center', width: '100%', maxWidth: 480 }]}>
        <Text style={styles.cardTitle}>{i18n.t('customer_upload.upload_verification_proofs','Upload Verification Proofs')} </Text>
        <Text style={styles.inputLabel}>{i18n.t('customer_upload.upload_token_application_reference_id','Upload Token / Application Reference ID *')} </Text>
        <TextInput
          style={styles.textInput}
          placeholder={i18n.t('customer_upload.e_g_app100293_or_token_xyz','e.g. APP100293 or token_xyz')}
          placeholderTextColor={colors.textLight}
          value={tokenInput}
          onChangeText={setTokenInput}
          autoCapitalize="characters"
        />

        <Text style={[styles.inputLabel, { marginTop: spacing.md }]}>{i18n.t('customer_upload.select_document_type','Select Document Type *')} </Text>
        <View style={styles.docTypeGrid}>
          {docOptions.map((opt) => (
            <TouchableOpacity
              key={opt.key}
              style={[
                styles.docTypeBtn,
                docType === opt.key && styles.activeDocTypeBtn,
              ]}
              onPress={() => setDocType(opt.key)}
            >
              <Text
                style={[
                  styles.docTypeBtnText,
                  docType === opt.key && styles.activeDocTypeBtnText,
                ]}
              >
                {opt.label}
              </Text>
              {uploadedDocs.includes(opt.key) && (
                <Icon name="check-circle" size={14} color="#10B981" />
              )}
            </TouchableOpacity>
          ))}
        </View>

        {/* File Picker Box */}
        <TouchableOpacity style={styles.pickerBox} onPress={() => setShowSourceModal(true)}>
          <Icon name="upload-cloud" size={32} color={colors.teal} />
          <Text style={styles.pickerTitle}>
            {selectedFile ? selectedFile.name : 'Tap to Choose / Capture Document'}
          </Text>
          {selectedFile ? (
            <Text style={styles.pickerInfo}>
              {formatFileSize(selectedFile.size)} • {selectedFile.type}
            </Text>
          ) : (
            <Text style={styles.pickerSubtitle}>{i18n.t('customer_upload.camera_photo_pdf_jpg_png_max_10mb','Camera Photo • PDF • JPG • PNG (Max 10MB)')} </Text>
          )}
        </TouchableOpacity>

        <Button
          title={i18n.t('customer_upload.upload_document','Upload Document')}
          onPress={handleUpload}
          loading={uploading}
          style={{ marginTop: spacing.md }}
        />
      </Card>

      {/* Document Source Modal */}
      <Modal visible={showSourceModal} transparent animationType="fade" onRequestClose={() => setShowSourceModal(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setShowSourceModal(false)}>
          <View style={styles.sourceModalContent}>
            <Text style={styles.sourceModalTitle}>{i18n.t('customer_upload.select_document_source','Select Document Source')} </Text>
            <Text style={styles.sourceModalSubtitle}>Upload {docType.replace('_', ' ')}</Text>

            <TouchableOpacity style={styles.sourceOptionBtn} onPress={handleTakePhoto}>
              <View style={[styles.sourceIconWrap, { backgroundColor: '#008A6020' }]}>
                <Icon name="camera" size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sourceOptionTitle}>{i18n.t('customer_upload.take_photo','Take Photo')} </Text>
                <Text style={styles.sourceOptionDesc}>{i18n.t('customer_upload.capture_clear_photo_with_device_camera','Capture clear photo with device camera')} </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sourceOptionBtn} onPress={handlePickFromGallery}>
              <View style={[styles.sourceIconWrap, { backgroundColor: '#10B98120' }]}>
                <Icon name="image" size={20} color="#10B981" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sourceOptionTitle}>{i18n.t('customer_upload.choose_from_gallery','Choose from Gallery')} </Text>
                <Text style={styles.sourceOptionDesc}>{i18n.t('customer_upload.select_an_existing_image_from_photos','Select an existing image from photos')} </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sourceOptionBtn} onPress={handlePickDocument}>
              <View style={[styles.sourceIconWrap, { backgroundColor: '#8B5CF620' }]}>
                <Icon name="file-text" size={20} color="#8B5CF6" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sourceOptionTitle}>{i18n.t('customer_upload.browse_file_pdf','Browse File / PDF')} </Text>
                <Text style={styles.sourceOptionDesc}>{i18n.t('customer_upload.pick_pdf_document_or_scan_from_storage','Pick PDF document or scan from storage')} </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.cancelSourceBtn} onPress={() => setShowSourceModal(false)}>
              <Text style={styles.cancelSourceBtnText}>{i18n.t('customer_upload.cancel','Cancel')} </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
          </View>

</ScrollView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: spacing.md,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textLight,
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
  },
  card: {
    padding: spacing.lg,
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 12,
    color: colors.textLight,
    marginBottom: spacing.md,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  textInput: {
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 13,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  docTypeGrid: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  docTypeBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    padding: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  activeDocTypeBtn: {
    borderColor: colors.teal,
    backgroundColor: `${colors.teal}15`,
  },
  docTypeBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textLight,
  },
  activeDocTypeBtnText: {
    color: colors.text,
    fontWeight: '700',
  },
  pickerBox: {
    backgroundColor: colors.bgSecondary,
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: 'center',
    marginVertical: spacing.xs,
  },
  pickerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  pickerInfo: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  pickerSubtitle: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'flex-end',
  },
  sourceModalContent: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    paddingBottom: Platform.OS === 'ios' ? 36 : spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sourceModalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 2,
  },
  sourceModalSubtitle: {
    fontSize: 12,
    color: colors.textLight,
    marginBottom: spacing.md,
  },
  sourceOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  sourceIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sourceOptionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 2,
  },
  sourceOptionDesc: {
    fontSize: 11,
    color: colors.textLight,
  },
  cancelSourceBtn: {
    backgroundColor: colors.border,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  cancelSourceBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
});
