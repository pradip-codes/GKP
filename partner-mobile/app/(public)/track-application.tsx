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
} from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import apiClient from '../../services/api';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function TrackApplicationScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [appNumber, setAppNumber] = useState('');
  const [mobile, setMobile] = useState('');
  const [loading, setLoading] = useState(false);
  const [applicationData, setApplicationData] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleTrack = async () => {
    if (!appNumber.trim() || !mobile.trim()) {
      setErrorMsg('Please enter both Application Number and registered Mobile Number');
      return;
    }
    if (mobile.replace(/\D/g, '').length !== 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setApplicationData(null);

    try {
      const res = await apiClient.get('/customer-portal/public/track-application', {
        params: { app_number: appNumber.trim(), mobile: mobile.trim() },
      });

      if (res?.data?.success && res?.data?.data) {
        setApplicationData(res.data.data);
      } else {
        setErrorMsg('No application found with the provided details. Please verify and try again.');
      }
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'Application not found. Please verify your details.');
    } finally {
      setLoading(false);
    }
  };

  const getStatusColor = (status: string) => {
    const s = (status || '').toUpperCase();
    if (['APPROVED', 'DISBURSED', 'CARD_ISSUED', 'SUCCESS'].includes(s)) return '#10B981';
    if (['REJECTED', 'DECLINED', 'CANCELLED'].includes(s)) return '#EF4444';
    if (['IN_REVIEW', 'DOCUMENT_VERIFICATION', 'VKYC_PENDING', 'PROCESSING'].includes(s)) return colors.primary;
    return '#F59E0B';
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { flexGrow: 1 }]} keyboardShouldPersistTaps="handled">
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('track_application.customer_self_service','CUSTOMER SELF-SERVICE')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('track_application.track_application','Track Application')} </Text>
        </View>
      </View>

      {/* Search Card — centered below header */}
      <View style={{ flex: 1, justifyContent: 'center' }}>
      <Card style={[styles.card, { alignSelf: 'center', width: '100%', maxWidth: 480 }]}>
        <Text style={styles.cardTitle}>{i18n.t('track_application.application_status_tracker','Application Status Tracker')} </Text>
        <Text style={styles.inputLabel}>{i18n.t('track_application.application_number','Application Number')} </Text>
        <View style={styles.searchBox}>
          <Icon name="search" size={18} color={colors.textLight} />
          <TextInput
            style={styles.searchInput}
            placeholder={i18n.t('track_application.e_g_app100234','e.g. APP100234')}
            placeholderTextColor={colors.textLight}
            value={appNumber}
            onChangeText={(t) => {
              setAppNumber(t);
              setErrorMsg(null);
            }}
            autoCapitalize="characters"
          />
        </View>

        <Text style={[styles.inputLabel, { marginTop: spacing.sm }]}>{i18n.t('track_application.registered_mobile_number','Registered Mobile Number')} </Text>
        <View style={styles.searchBox}>
          <Icon name="device" size={18} color={colors.textLight} />
          <TextInput
            style={styles.searchInput}
            placeholder={i18n.t('track_application.e_g_9876543210','e.g. 9876543210')}
            placeholderTextColor={colors.textLight}
            value={mobile}
            onChangeText={(t) => {
              setMobile(t.replace(/\D/g, '').slice(0, 10));
              setErrorMsg(null);
            }}
            keyboardType="phone-pad"
            maxLength={10}
          />
        </View>

        {errorMsg && (
          <View style={styles.errorBox}>
            <Icon name="alert-circle" size={16} color="#EF4444" />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        )}

        <Button
          variant="teal"
          title={i18n.t('track_application.track_status','Track Status')}
          onPress={handleTrack}
          loading={loading}
          style={{ marginTop: spacing.md }}
        />
        <TouchableOpacity onPress={() => router.push('/(public)/physical-application' as any)} style={{ paddingVertical: 14, alignItems: 'center' }} accessibilityRole="link">
          <Text style={{ color: colors.teal, fontWeight: '700', fontSize: 13 }}>Received an application form link? Open it here</Text>
        </TouchableOpacity>
      </Card>

      </View>

      {/* Result Card */}
      {applicationData && (
        <Card style={[styles.card, { marginTop: spacing.md }]}>
          <View style={styles.resultHeader}>
            <View>
              <Text style={styles.productName}>
                {applicationData.product_name || applicationData.card_name || 'Credit / Loan Product'}
              </Text>
              <Text style={styles.bankName}>
                {applicationData.bank_name || 'Partnered Bank'} • App ID: {applicationData.app_number || applicationData.id?.substring(0, 8)}
              </Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: `${getStatusColor(applicationData.status)}20` },
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  { color: getStatusColor(applicationData.status) },
                ]}
              >
                {(applicationData.status || 'PROCESSING').toUpperCase()}
              </Text>
            </View>
          </View>

          {/* Details Grid */}
          <View style={styles.detailsGrid}>
            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>{i18n.t('track_application.applicant_name','Applicant Name')} </Text>
              <Text style={styles.detailValue}>
                {applicationData.customer_name_masked || applicationData.customer_name || applicationData.full_name || 'Customer'}
              </Text>
            </View>
            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>{i18n.t('track_application.applied_date','Applied Date')} </Text>
              <Text style={styles.detailValue}>
                {new Date(applicationData.applied_at || applicationData.created_at || Date.now()).toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </Text>
            </View>
          </View>

          {!!(applicationData.rejection_reason || applicationData.remark) && (
            <View style={styles.remarkBox}>
              <Text style={styles.remarkLabel}>{i18n.t('track_application.latest_bank_update','Latest Bank Update')} </Text>
              <Text style={styles.remarkText}>{applicationData.rejection_reason || applicationData.remark}</Text>
            </View>
          )}

          {/* Live Progress Stage */}
          <View style={styles.progressTracker}>
            <View style={styles.progressHeaderRow}>
              <Text style={styles.progressTitle}>{i18n.t('track_application.application_lifecycle','Application Lifecycle')} </Text>
              <Text style={styles.progressStageLabel}>
                {applicationData.stage_status === 'rejected'
                  ? i18n.t('track_application.stage_rejected','Rejected')
                  : applicationData.stage_status === 'completed'
                    ? i18n.t('track_application.stage_completed','Completed')
                    : `Stage ${applicationData.current_stage || 1} of 4`}
              </Text>
            </View>
            {/* Progress bar */}
            <View style={styles.progressBarTrack}>
              <View
                style={[
                  styles.progressBarFill,
                  {
                    width: `${Math.min(100, ((applicationData.current_stage || 1) / 4) * 100)}%`,
                    backgroundColor: applicationData.stage_status === 'rejected' ? '#EF4444' : colors.teal,
                  },
                ]}
              />
            </View>
            <View style={styles.stagesRow}>
              {['Submitted', 'Document Verification', 'Bank Review', 'Final Decision'].map(
                (st, i) => {
                  const reached = (applicationData.current_stage || 1) >= i + 1;
                  const isRejected = applicationData.stage_status === 'rejected';
                  const isCurrent = (applicationData.current_stage || 1) === i + 1 && !isRejected;
                  return (
                    <View key={st} style={styles.stageStep}>
                      <View
                        style={[
                          styles.stageDot,
                          reached && styles.activeDot,
                          isCurrent && { borderWidth: 2, borderColor: colors.teal },
                          reached && isRejected && i + 1 === applicationData.current_stage && styles.rejectedDot,
                        ]}
                      >
                        <Text style={[styles.stageDotText, reached && { color: '#fff' }]}>{i + 1}</Text>
                      </View>
                      <Text style={[styles.stageStepName, isCurrent && { color: colors.teal, fontWeight: '800' }]}>{st}</Text>
                    </View>
                  );
                }
              )}
            </View>
          </View>

          {/* Timeline events from backend */}
          {Array.isArray(applicationData.timeline) && applicationData.timeline.length > 0 && (
            <View style={styles.timelineBox}>
              <Text style={styles.timelineTitle}>{i18n.t('track_application.status_updates','Status Updates')} </Text>
              {applicationData.timeline.slice(-5).reverse().map((ev: any, i: number) => (
                <View key={i} style={styles.timelineItem}>
                  <View style={styles.timelineDot} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.timelineEventTitle}>{ev.title || ev.event_type || 'Update'}</Text>
                    {!!ev.description && <Text style={styles.timelineEventDesc}>{ev.description}</Text>}
                    {!!ev.created_at && (
                      <Text style={styles.timelineEventDate}>
                        {new Date(ev.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </Text>
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}
        </Card>
      )}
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
    fontSize: 22,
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
    lineHeight: 18,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
    padding: 0,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderWidth: 1,
    borderColor: '#EF4444',
    padding: spacing.sm,
    borderRadius: 8,
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: '#EF4444',
    fontWeight: '600',
  },
  resultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: spacing.sm,
  },
  productName: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  bankName: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '800',
  },
  detailsGrid: {
    flexDirection: 'row',
    marginTop: spacing.md,
    gap: spacing.md,
  },
  detailItem: {
    flex: 1,
    backgroundColor: colors.bgSecondary,
    padding: spacing.sm,
    borderRadius: 8,
  },
  detailLabel: {
    fontSize: 10,
    color: colors.textLight,
    fontWeight: '600',
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginTop: 2,
  },
  remarkBox: {
    backgroundColor: colors.bgSecondary,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.sm,
    borderLeftWidth: 3,
    borderLeftColor: colors.teal,
  },
  remarkLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.teal,
  },
  remarkText: {
    fontSize: 12,
    color: colors.textMid,
    marginTop: 2,
  },
  progressTracker: {
    marginTop: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  progressTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textLight,
    marginBottom: spacing.sm,
  },
  stagesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  stageStep: {
    alignItems: 'center',
    flex: 1,
  },
  stageDot: {
    width: 22,
    height: 22,
    borderRadius: 8,
    backgroundColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  activeDot: {
    backgroundColor: colors.teal,
  },
  rejectedDot: {
    backgroundColor: '#EF4444',
  },
  stageDotText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.text,
  },
  stageStepName: {
    fontSize: 9,
    color: colors.textLight,
    textAlign: 'center',
  },
  progressHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  progressStageLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.teal,
  },
  progressBarTrack: {
    height: 6,
    borderRadius: 8,
    backgroundColor: colors.border,
    overflow: 'hidden',
    marginBottom: spacing.sm,
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 8,
  },
  timelineBox: {
    marginTop: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  timelineTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textLight,
    marginBottom: spacing.sm,
  },
  timelineItem: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 8,
    backgroundColor: colors.teal,
    marginTop: 5,
  },
  timelineEventTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.text,
  },
  timelineEventDesc: {
    fontSize: 11.5,
    color: colors.textMid,
    marginTop: 1,
  },
  timelineEventDate: {
    fontSize: 10.5,
    color: colors.textLight,
    marginTop: 2,
  },
});
