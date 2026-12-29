import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, Alert, ActivityIndicator, RefreshControl, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePickerVideo from 'expo-image-picker';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { BankPicker } from '../../components/BankPicker';
import { AadhaarVerify } from '../../components/AadhaarVerify';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import apiClient from '../../services/api';
import {
  fetchPartnerKycDetails,
  fetchPartnerKycStatus,
  submitPartnerKycPan,
  submitPartnerKycCheque,
  submitPartnerKycFinal,
} from '../../services/partner.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';


export default function PartnerKycScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const router = useRouter();

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [kycData, setKycData] = useState<any>(null);

  // Form states
  const [panNumber, setPanNumber] = useState<string>('');
  const [panImageUri, setPanImageUri] = useState<string | null>(null);

  const [aadhaarNumber, setAadhaarNumber] = useState<string>('');
  const [aadhaarError, setAadhaarError] = useState<string | null>(null);

  const [accountNumber, setAccountNumber] = useState<string>('');
  const [ifscCode, setIfscCode] = useState<string>('');
  const [bankName, setBankName] = useState<string>('');
  const [accountHolderName, setAccountHolderName] = useState<string>('');
  const [chequeImageUri, setChequeImageUri] = useState<string | null>(null);
  const [videoUri, setVideoUri] = useState<string | null>(null);
  const [uploadingVideo, setUploadingVideo] = useState<boolean>(false);

  const loadKyc = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const res = await fetchPartnerKycDetails();
      if (res?.success && res.data) {
        setKycData(res.data);
        const panDoc = res.data.documents?.find((d: any) => d.doc_type === 'pan');
        setPanNumber(panDoc?.doc_number || res.data.partner?.pan_number || '');
        const bank = res.data.bank_details;
        if (bank) {
          setAccountHolderName(bank.account_holder_name || '');
          setAccountNumber(bank.account_number || '');
          setIfscCode(bank.ifsc_code || '');
          setBankName(bank.bank_name || '');
        }
      }
    } catch (e) {
      // Fallback
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadKyc();
  }, [loadKyc]);

  // Only the statuses, so details typed in the other steps are kept
  const refreshStatus = async () => {
    const res = await fetchPartnerKycDetails().catch(() => null);
    if (res?.success && res.data) setKycData(res.data);
  };

  const showResult = (res: any, label: string) => {
    const status = res?.data?.verification_status;
    const title = status === 'approved' ? `${label} Verified` : status === 'rejected' ? `${label} Rejected` : `${label} Saved`;
    Alert.alert(title, res?.message || 'Details saved successfully.');
  };

  const handlePickImage = async (type: 'pan' | 'cheque') => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(i18n.t('app_app_partner_kyc.alert_permission_denied','Permission Denied'), i18n.t('app_app_partner_kyc.alertmsg_storage_permission_is_required','Storage permission is required to upload documents.'));
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        if (type === 'pan') {
          setPanImageUri(result.assets[0].uri);
        } else {
          setChequeImageUri(result.assets[0].uri);
        }
      }
    } catch (err) {
      Alert.alert(i18n.t('app_app_partner_kyc.alert_error','Error'), i18n.t('app_app_partner_kyc.alertmsg_failed_to_select_image','Failed to select image'));
    }
  };

  const handlePickVideo = async () => {
    try {
      const permission = await ImagePickerVideo.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(i18n.t('app_app_partner_kyc.alert_permission_denied','Permission Denied'), i18n.t('app_app_partner_kyc.alertmsg_storage_permission_is_required','Storage permission is required to upload video.'));
        return;
      }

      const result = await ImagePickerVideo.launchImageLibraryAsync({
        mediaTypes: ImagePickerVideo.MediaTypeOptions.Videos,
        allowsEditing: false,
        quality: 1,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        setVideoUri(result.assets[0].uri);
      }
    } catch (err) {
      Alert.alert(i18n.t('app_app_partner_kyc.alert_error','Error'), i18n.t('app_app_partner_kyc.alertmsg_failed_to_select_video','Failed to select video'));
    }
  };

  const handleUploadVideo = async () => {
    if (!videoUri) {
      Alert.alert(i18n.t('app_app_partner_kyc.alert_no_video_selected','No Video Selected'), i18n.t('app_app_partner_kyc.alertmsg_please_select_a_video_first','Please select a video first.'));
      return;
    }

    try {
      setUploadingVideo(true);
      const formData = new FormData();
      formData.append('video', {
        uri: videoUri,
        type: 'video/mp4',
        name: 'kyc_verification_video.mp4',
      } as any);

      await apiClient.post('/partner/kyc/upload-video', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      Alert.alert(i18n.t('app_app_partner_kyc.alert_success','Success'), i18n.t('app_app_partner_kyc.alertmsg_video_uploaded_successfully_fo','Video uploaded successfully for face verification.'));
      loadKyc();
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to upload video');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleSavePan = async () => {
    if (!panNumber.trim() || panNumber.trim().length !== 10) {
      Alert.alert(i18n.t('app_app_partner_kyc.alert_invalid_pan','Invalid PAN'), i18n.t('app_app_partner_kyc.alertmsg_please_enter_a_valid_10_charac','Please enter a valid 10-character PAN number.'));
      return;
    }

    try {
      setSubmitting(true);
      const res = await submitPartnerKycPan(panNumber.trim().toUpperCase(), panImageUri || undefined);
      showResult(res, 'PAN');
      loadKyc();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to save PAN details');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveBank = async () => {
    if (!accountNumber.trim() || !ifscCode.trim()) {
      Alert.alert(i18n.t('app_app_partner_kyc.alert_required_fields','Required Fields'), i18n.t('app_app_partner_kyc.alertmsg_account_number_and_ifsc_code_a','Account number and IFSC code are required.'));
      return;
    }

    try {
      setSubmitting(true);
      const res = await submitPartnerKycCheque({
        account_number: accountNumber.trim(),
        ifsc_code: ifscCode.trim().toUpperCase(),
        bank_name: bankName.trim() || undefined,
        account_holder_name: accountHolderName.trim() || undefined,
        chequeImageUri: chequeImageUri || undefined,
      });
      showResult(res, 'Bank Account');
      loadKyc();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to save bank details');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinalSubmit = async () => {
    if (uploadedCount < 4) {
      Alert.alert(i18n.t('app_app_partner_kyc.alert_incomplete_kyc','Incomplete KYC'), 'Please complete all 4 steps first: PAN Card, Bank Proof, Aadhaar OTP and Verification Video.');
      return;
    }
    try {
      setSubmitting(true);
      const res = await submitPartnerKycFinal();
      Alert.alert('KYC Submitted! 🎉', res.message || 'Your KYC has been submitted for review by the compliance team.');
      loadKyc();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to submit KYC for review');
      refreshStatus();
    } finally {
      setSubmitting(false);
    }
  };

  const kycStatus = (kycData?.kyc_status || 'draft').toLowerCase();
  const isApproved = kycStatus === 'approved';
  const isUnderReview = kycStatus === 'under_review';
  const isRejected = kycStatus === 'rejected';
  const rejectionReason = kycData?.rejection_reason;

  const getDoc = (type: string) => kycData?.documents?.find((d: any) => d.doc_type === type);
  const docStatus = (type: string) => {
    const doc = getDoc(type);
    if (!doc) return 'missing';
    return doc.verification_status || 'pending';
  };
  const videoUploaded = !!kycData?.video;
  const videoStatus = kycData?.video?.verification_status || (videoUploaded ? 'pending' : 'missing');
  const aadhaarStatus = aadhaarError ? 'rejected' : kycData?.aadhaar?.status || 'missing';
  const uploadedCount = [docStatus('pan'), docStatus('cancelled_cheque'), videoStatus].filter((s) => s !== 'missing').length
    + (['approved', 'pending'].includes(aadhaarStatus) ? 1 : 0); // a failed Aadhaar OTP is still to do

  const progressPct = Math.round((uploadedCount / 4) * 100);
  const steps = [
    { key: 'pan', num: 1, label: 'PAN', status: docStatus('pan'), icon: 'credit-card' },
    { key: 'bank', num: 2, label: 'Bank', status: docStatus('cancelled_cheque'), icon: 'building' },
    { key: 'aadhaar', num: 3, label: 'Aadhaar', status: aadhaarStatus, icon: 'user' },
    { key: 'video', num: 4, label: 'Video', status: videoStatus, icon: 'video' },
  ];

  const statusMeta: Record<string, { label: string; bg: string; fg: string; border: string }> = {
    approved: { label: 'Verified', bg: isDark ? 'rgba(16,185,129,0.18)' : '#DCFCE7', fg: isDark ? '#34D399' : '#047857', border: isDark ? 'rgba(16,185,129,0.35)' : '#86EFAC' },
    pending: { label: 'Under Review', bg: isDark ? 'rgba(245,158,11,0.18)' : '#FEF3C7', fg: isDark ? '#FBBF24' : '#B45309', border: isDark ? 'rgba(245,158,11,0.35)' : '#FCD34D' },
    rejected: { label: 'Rejected', bg: isDark ? 'rgba(239,68,68,0.18)' : '#FEE2E2', fg: isDark ? '#F87171' : '#B91C1C', border: isDark ? 'rgba(239,68,68,0.35)' : '#FCA5A5' },
    missing: { label: 'Required', bg: isDark ? 'rgba(148,163,184,0.14)' : '#F1F5F9', fg: isDark ? '#94A3B8' : '#475569', border: isDark ? 'rgba(148,163,184,0.25)' : '#CBD5E1' },
  };
  const StatusReason = ({ text }: { text?: string | null }) => (text ? (
    <Text style={{ fontSize: 12, lineHeight: 17, fontWeight: '600', color: statusMeta.rejected.fg }}>{text}</Text>
  ) : null);
  const StatusChip = ({ status }: { status: string }) => {
    const meta = statusMeta[status] || statusMeta.missing;
    return (
      <View style={[styles.chip, { backgroundColor: meta.bg, borderColor: meta.border }]}>
        <View style={[styles.chipDot, { backgroundColor: meta.fg }]} />
        <Text style={[styles.chipText, { color: meta.fg }]}>{meta.label}</Text>
      </View>
    );
  };

  if (loading && !kycData) {
    return (
      <View style={styles.safe}>
        <View style={styles.loadingWrap}>
          <View style={styles.loadingIconCircle}>
            <ActivityIndicator size="large" color="#FFFFFF" />
          </View>
          <Text style={styles.loadingTitle}>Loading KYC Centre...</Text>
          <Text style={styles.loadingSub}>Fetching your verification status</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.safe}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadKyc(true)} colors={[colors.primary]} tintColor={colors.primary} />
        }
      >
        {/* Top Bar */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} activeOpacity={0.75}>
            <Icon name="arrow-left" size={18} color={colors.text} />
          </TouchableOpacity>
          <View style={styles.headerTextCol}>
            <Text style={styles.title}>{i18n.t('partner_kyc.partner_kyc_centre', 'Partner KYC Centre')}</Text>
            <Text style={styles.subtitle}>{i18n.t('partner_kyc.verify_identity_for_instant_commission_settlemen', 'Verify identity for instant commission settlements')}</Text>
          </View>
          <View style={styles.secureBadge}>
            <Icon name="shield" size={14} color="#0D5CAB" />
            <Text style={styles.secureBadgeText}>SSL</Text>
          </View>
        </View>

        {/* Hero Status & Progress Card */}
        <View
          style={[
            styles.heroCard,
            isApproved ? styles.heroApproved : isRejected ? styles.heroRejected : styles.heroDefault,
          ]}
        >
          <View style={styles.heroTopRow}>
            <View style={styles.heroIconWrap}>
              <Icon
                name={isApproved ? 'check-circle' : isRejected ? 'alert-circle' : 'shield'}
                size={24}
                color="#FFFFFF"
              />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <View style={styles.heroTitleRow}>
                <Text style={styles.heroTitle}>
                  {isApproved ? 'KYC Verified & Active' : isUnderReview ? 'KYC Under Review' : isRejected ? 'Action Required' : 'Complete Your KYC'}
                </Text>
                <View style={styles.heroPctBadge}>
                  <Text style={styles.heroPctText}>{progressPct}%</Text>
                </View>
              </View>
              <Text style={styles.heroDesc}>
                {isApproved
                  ? 'Full access enabled for instant withdrawals & commission payouts.'
                  : isUnderReview
                  ? 'Our compliance team is reviewing your uploaded documents.'
                  : isRejected
                  ? `Reason: ${rejectionReason || 'Please correct and re-upload rejected documents.'}`
                  : `${uploadedCount} of 4 steps completed. Finish all to unlock payouts.`}
              </Text>
            </View>
          </View>

          {/* Progress Track */}
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
          </View>

          {/* 3-Step Mini Indicator Row */}
          <View style={styles.stepPillRow}>
            {steps.map((st) => {
              const done = st.status !== 'missing';
              const ok = st.status === 'approved';
              const bad = st.status === 'rejected';
              return (
                <View
                  key={st.key}
                  style={[
                    styles.stepPill,
                    ok ? styles.stepPillDone : bad ? styles.stepPillBad : done ? styles.stepPillUploaded : styles.stepPillIdle,
                  ]}
                >
                  <Icon
                    name={ok ? 'check-circle' : bad ? 'alert-circle' : done ? 'clock' : (st.icon as any)}
                    size={13}
                    color="#FFFFFF"
                  />
                  <Text style={styles.stepPillText} numberOfLines={1}>{st.label}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Step 1: PAN Card */}
        <View style={[styles.sectionCard, docStatus('pan') === 'approved' && styles.cardDoneBorder]}>
          <View style={styles.sectionHeader}>
            <View style={[styles.stepNum, docStatus('pan') === 'approved' && styles.stepNumDone]}>
              {docStatus('pan') === 'approved' ? (
                <Icon name="check" size={13} color="#FFFFFF" />
              ) : (
                <Text style={styles.stepNumText}>1</Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>{i18n.t('partner_kyc.pan_card_verification', 'PAN Card Verification')}</Text>
              <Text style={styles.sectionSub}>Government ID & TDS payout verification</Text>
            </View>
            <StatusChip status={docStatus('pan')} />
          </View>
          {docStatus('pan') === 'rejected' && <StatusReason text={getDoc('pan')?.rejection_reason} />}

          <View style={styles.inputGroup}>
            <View style={styles.labelRow}>
              <Text style={styles.inputLabel}>{i18n.t('partner_kyc.10_digit_pan_number', '10-Digit PAN Number *')}</Text>
              <Text style={styles.charCount}>{panNumber.trim().length}/10</Text>
            </View>
            <TextInput
              style={[styles.input, styles.monoInput]}
              placeholder={i18n.t('partner_kyc.e_g_abcde1234f', 'e.g. ABCDE1234F')}
              placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
              autoCapitalize="characters"
              maxLength={10}
              value={panNumber}
              onChangeText={setPanNumber}
            />
          </View>

          <TouchableOpacity
            style={[styles.uploadBox, panImageUri && styles.uploadBoxActive]}
            onPress={() => handlePickImage('pan')}
            activeOpacity={0.8}
          >
            {panImageUri ? (
              <View style={styles.previewRow}>
                <Image source={{ uri: panImageUri }} style={styles.thumbPreview} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.previewTitle}>PAN Card Photo Attached</Text>
                  <Text style={styles.previewSub}>Tap to replace image</Text>
                </View>
                <Icon name="check-circle" size={20} color="#0D5CAB" />
              </View>
            ) : (
              <View style={styles.uploadEmptyRow}>
                <View style={styles.uploadIconCircle}>
                  <Icon name="camera" size={18} color="#0D5CAB" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.uploadTitle}>Upload PAN Card Photo</Text>
                  <Text style={styles.uploadSub}>Clear JPG or PNG showing name & PAN number</Text>
                </View>
                <Icon name="upload" size={16} color="#0D5CAB" />
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.saveBtn, submitting && styles.btnDisabled]}
            onPress={handleSavePan}
            disabled={submitting}
            activeOpacity={0.85}
          >
            <Icon name="check" size={15} color="#FFFFFF" />
            <Text style={styles.saveBtnText}>{i18n.t('partner_kyc.save_pan_details', 'Save PAN Details')}</Text>
          </TouchableOpacity>
        </View>

        {/* Step 2: Bank Account & Cancelled Cheque */}
        <View style={[styles.sectionCard, docStatus('cancelled_cheque') === 'approved' && styles.cardDoneBorder]}>
          <View style={styles.sectionHeader}>
            <View style={[styles.stepNum, docStatus('cancelled_cheque') === 'approved' && styles.stepNumDone]}>
              {docStatus('cancelled_cheque') === 'approved' ? (
                <Icon name="check" size={13} color="#FFFFFF" />
              ) : (
                <Text style={styles.stepNumText}>2</Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>{i18n.t('partner_kyc.bank_account_payout_details', 'Bank Account & Payout Details')}</Text>
              <Text style={styles.sectionSub}>Where your commissions will be settled</Text>
            </View>
            <StatusChip status={docStatus('cancelled_cheque')} />
          </View>
          {docStatus('cancelled_cheque') === 'rejected' && <StatusReason text={getDoc('cancelled_cheque')?.rejection_reason} />}

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>{i18n.t('partner_kyc.account_holder_name', 'Account Holder Name')}</Text>
            <TextInput
              style={styles.input}
              placeholder={i18n.t('partner_kyc.name_as_per_bank_passbook', 'Name as per bank passbook')}
              placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
              value={accountHolderName}
              onChangeText={setAccountHolderName}
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>{i18n.t('partner_kyc.bank_account_number', 'Bank Account Number *')}</Text>
            <TextInput
              style={[styles.input, styles.monoInput]}
              placeholder={i18n.t('partner_kyc.enter_account_number', 'Enter account number')}
              placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
              keyboardType="numeric"
              value={accountNumber}
              onChangeText={setAccountNumber}
            />
          </View>

          <View style={styles.twoColRow}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.inputLabel}>{i18n.t('partner_kyc.ifsc_code', 'IFSC Code *')}</Text>
              <TextInput
                style={[styles.input, styles.monoInput]}
                placeholder={i18n.t('partner_kyc.e_g_hdfc0000123', 'HDFC0000123')}
                placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
                autoCapitalize="characters"
                maxLength={11}
                value={ifscCode}
                onChangeText={setIfscCode}
              />
            </View>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.inputLabel}>{i18n.t('partner_kyc.bank_name', 'Bank Name')}</Text>
              <BankPicker value={bankName} onChange={setBankName} />
            </View>
          </View>

          <TouchableOpacity
            style={[styles.uploadBox, chequeImageUri && styles.uploadBoxActive]}
            onPress={() => handlePickImage('cheque')}
            activeOpacity={0.8}
          >
            {chequeImageUri ? (
              <View style={styles.previewRow}>
                <Image source={{ uri: chequeImageUri }} style={styles.thumbPreview} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.previewTitle}>Bank Proof Attached</Text>
                  <Text style={styles.previewSub}>Tap to replace cheque/passbook</Text>
                </View>
                <Icon name="check-circle" size={20} color="#0D5CAB" />
              </View>
            ) : (
              <View style={styles.uploadEmptyRow}>
                <View style={styles.uploadIconCircle}>
                  <Icon name="file-text" size={18} color="#0D5CAB" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.uploadTitle}>Upload Cancelled Cheque / Passbook</Text>
                  <Text style={styles.uploadSub}>Account number & IFSC must be clearly visible</Text>
                </View>
                <Icon name="upload" size={16} color="#0D5CAB" />
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.saveBtn, submitting && styles.btnDisabled]}
            onPress={handleSaveBank}
            disabled={submitting}
            activeOpacity={0.85}
          >
            <Icon name="check" size={15} color="#FFFFFF" />
            <Text style={styles.saveBtnText}>{i18n.t('partner_kyc.save_bank_details', 'Save Bank Details')}</Text>
          </TouchableOpacity>
        </View>

        {/* Step 3: Aadhaar by OTP */}
        <View style={[styles.sectionCard, aadhaarStatus === 'approved' && styles.cardDoneBorder]}>
          <View style={styles.sectionHeader}>
            <View style={[styles.stepNum, aadhaarStatus === 'approved' && styles.stepNumDone]}>
              {aadhaarStatus === 'approved' ? (
                <Icon name="check" size={13} color="#FFFFFF" />
              ) : (
                <Text style={styles.stepNumText}>3</Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Aadhaar Verification</Text>
              <Text style={styles.sectionSub}>
                {kycData?.aadhaar?.last4 ? `Aadhaar ending ${kycData.aadhaar.last4}` : 'With an OTP to your Aadhaar-linked mobile'}
              </Text>
            </View>
            <StatusChip status={aadhaarStatus} />
          </View>
          {aadhaarStatus === 'rejected' && !aadhaarError && <StatusReason text={kycData?.aadhaar?.message} />}
          {aadhaarStatus === 'pending' && !!kycData?.aadhaar?.message && (
            <Text style={styles.sectionSub}>{kycData.aadhaar.message}</Text>
          )}

          {(aadhaarStatus === 'missing' || aadhaarStatus === 'rejected') && (
            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.inputLabel}>12-Digit Aadhaar Number *</Text>
                <Text style={styles.charCount}>{aadhaarNumber.length}/12</Text>
              </View>
              <TextInput
                style={[styles.input, styles.monoInput]}
                placeholder="Enter Aadhaar number"
                placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
                keyboardType="number-pad"
                maxLength={12}
                value={aadhaarNumber}
                onChangeText={(v) => { setAadhaarNumber(v.replace(/\D/g, '')); setAadhaarError(null); }}
              />
              <AadhaarVerify
                key={aadhaarNumber}
                aadhaar={aadhaarNumber}
                verifyUrl="/partner/kyc/verify-aadhaar"
                onDone={() => { setAadhaarError(null); setAadhaarNumber(''); refreshStatus(); }}
                onFailed={setAadhaarError}
              />
            </View>
          )}
        </View>

        {/* Step 4: Face Verification Video */}
        <View style={[styles.sectionCard, videoStatus === 'approved' && styles.cardDoneBorder]}>
          <View style={styles.sectionHeader}>
            <View style={[styles.stepNum, videoStatus === 'approved' && styles.stepNumDone]}>
              {videoStatus === 'approved' ? (
                <Icon name="check" size={13} color="#FFFFFF" />
              ) : (
                <Text style={styles.stepNumText}>4</Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>{i18n.t('partner_kyc.face_verification_video', 'Face Verification Video')}</Text>
              <Text style={styles.sectionSub}>Short selfie clip holding your PAN card</Text>
            </View>
            <StatusChip status={videoStatus} />
          </View>

          <View style={styles.tipsChipRow}>
            <View style={styles.tipPill}><Text style={styles.tipPillText}>Good Light</Text></View>
            <View style={styles.tipPill}><Text style={styles.tipPillText}>Hold PAN</Text></View>
            <View style={styles.tipPill}><Text style={styles.tipPillText}>Max 30 sec</Text></View>
          </View>

          {videoUploaded && !videoUri && (
            <View style={styles.videoUploadedNote}>
              <Icon name="check-circle" size={16} color="#059669" />
              <Text style={styles.videoUploadedText}>
                Video uploaded{kycData?.video?.video_duration ? ` (${kycData.video.video_duration}s)` : ''} • Status: {videoStatus}
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.uploadBox, videoUri && styles.uploadBoxActive]}
            onPress={handlePickVideo}
            activeOpacity={0.8}
          >
            <View style={styles.uploadEmptyRow}>
              <View style={[styles.uploadIconCircle, videoUri && { backgroundColor: '#0D5CAB' }]}>
                <Icon name="video" size={18} color={videoUri ? '#FFFFFF' : '#0D5CAB'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.uploadTitle}>
                  {videoUri ? 'Verification Video Selected' : 'Select Verification Video'}
                </Text>
                <Text style={styles.uploadSub}>
                  {videoUri ? 'Tap Save below to upload your clip' : 'MP4 / MOV format, clear face & voice'}
                </Text>
              </View>
              <Icon name={videoUri ? 'check-circle' : 'upload'} size={18} color="#0D5CAB" />
            </View>
          </TouchableOpacity>

          {videoUri && (
            <TouchableOpacity
              style={[styles.saveBtn, uploadingVideo && styles.btnDisabled]}
              onPress={handleUploadVideo}
              disabled={uploadingVideo}
              activeOpacity={0.85}
            >
              {uploadingVideo ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Icon name="upload" size={15} color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>{i18n.t('partner_kyc.upload_video', 'Upload Video')}</Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>

        {/* Final Submit Card */}
        {!isApproved && (
          <View style={styles.submitCard}>
            <View style={styles.submitMetaRow}>
              <Text style={styles.submitMetaTitle}>Ready to Submit?</Text>
              <Text style={styles.submitMetaCount}>{uploadedCount}/4 Completed</Text>
            </View>
            <TouchableOpacity
              style={[
                styles.finalSubmitBtn,
                (submitting || uploadedCount < 4) && styles.finalSubmitMuted,
              ]}
              onPress={handleFinalSubmit}
              disabled={submitting}
              activeOpacity={0.88}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Icon name="send" size={16} color="#FFFFFF" />
                  <Text style={styles.finalSubmitBtnText}>
                    {i18n.t('partner_kyc.submit_complete_kyc_for_approval', 'Submit Complete KYC for Approval')}
                  </Text>
                </>
              )}
            </TouchableOpacity>
            {uploadedCount < 4 && (
              <Text style={styles.submitHint}>
                Complete all 4 steps above to submit.
              </Text>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: isDark ? '#0B1220' : '#F4F7FB',
  },
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 28,
    gap: 12,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    padding: 24,
  },
  loadingIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#0D5CAB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  loadingSub: {
    fontSize: 12.5,
    color: colors.textLight,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 11.5,
    color: colors.textLight,
    marginTop: 1,
  },
  secureBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: isDark ? 'rgba(13,92,171,0.22)' : '#EFF6FF',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(96,165,250,0.38)' : '#BFDBFE',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
  },
  secureBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#0D5CAB',
  },
  heroCard: {
    borderRadius: 18,
    padding: 16,
    shadowColor: '#083E7A',
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  heroDefault: {
    backgroundColor: '#0D5CAB',
  },
  heroApproved: {
    backgroundColor: '#0D5CAB',
  },
  heroRejected: {
    backgroundColor: '#991B1B',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#FFFFFF',
    flex: 1,
  },
  heroPctBadge: {
    backgroundColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  heroPctText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
  },
  heroDesc: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.88)',
    marginTop: 3,
    lineHeight: 16,
  },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
    marginTop: 14,
    marginBottom: 12,
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: '#93C5FD',
  },
  stepPillRow: {
    flexDirection: 'row',
    gap: 8,
  },
  stepPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  stepPillIdle: {
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  stepPillUploaded: {
    backgroundColor: 'rgba(251,191,36,0.32)',
  },
  stepPillDone: {
    backgroundColor: 'rgba(52,211,153,0.35)',
  },
  stepPillBad: {
    backgroundColor: 'rgba(248,113,113,0.4)',
  },
  stepPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  sectionCard: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    shadowColor: '#0F172A',
    shadowOpacity: isDark ? 0 : 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: isDark ? 0 : 1,
  },
  cardDoneBorder: {
    borderColor: isDark ? 'rgba(16,185,129,0.5)' : '#86EFAC',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 10,
  },
  stepNum: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: '#0D5CAB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumDone: {
    backgroundColor: '#047857',
  },
  stepNumText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
  },
  sectionSub: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 1,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  chipText: {
    fontSize: 10,
    fontWeight: '800',
  },
  inputGroup: {
    marginBottom: 10,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  charCount: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textLight,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  inputLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  input: {
    backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
    borderWidth: 1,
    borderColor: isDark ? '#1E3A5F' : '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    color: colors.text,
  },
  monoInput: {
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  uploadBox: {
    borderWidth: 1.5,
    borderColor: isDark ? '#3B82F6' : '#93C5FD',
    borderStyle: 'dashed',
    borderRadius: 12,
    padding: 11,
    backgroundColor: isDark ? 'rgba(13,92,171,0.12)' : '#EFF6FF',
    marginTop: 2,
    marginBottom: 10,
  },
  uploadBoxActive: {
    borderStyle: 'solid',
    borderColor: '#0D5CAB',
    backgroundColor: isDark ? 'rgba(13,92,171,0.22)' : '#DBEAFE',
  },
  uploadEmptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  uploadIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: isDark ? 'rgba(59,130,246,0.22)' : '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.text,
  },
  uploadSub: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 1,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thumbPreview: {
    width: 52,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  previewTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0D5CAB',
  },
  previewSub: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 1,
  },
  tipsChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  tipPill: {
    backgroundColor: isDark ? 'rgba(13,92,171,0.2)' : '#EFF6FF',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(96,165,250,0.35)' : '#BFDBFE',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  tipPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: isDark ? '#93C5FD' : '#0D5CAB',
  },
  saveBtn: {
    backgroundColor: '#0D5CAB',
    borderRadius: 11,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  submitCard: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  submitMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  submitMetaTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.text,
  },
  submitMetaCount: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0D5CAB',
  },
  finalSubmitBtn: {
    backgroundColor: '#0D5CAB',
    borderRadius: 12,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    elevation: 3,
    shadowColor: '#083E7A',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  finalSubmitMuted: {
    backgroundColor: isDark ? '#334155' : '#94A3B8',
    shadowOpacity: 0,
    elevation: 0,
  },
  finalSubmitBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  submitHint: {
    fontSize: 11,
    color: colors.textLight,
    textAlign: 'center',
    marginTop: 8,
  },
  videoUploadedNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: isDark ? 'rgba(5,150,105,0.16)' : '#ECFDF5',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(5,150,105,0.35)' : '#A7F3D0',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  videoUploadedText: {
    flex: 1,
    fontSize: 12,
    color: isDark ? '#34D399' : '#047857',
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.6,
  },
});
