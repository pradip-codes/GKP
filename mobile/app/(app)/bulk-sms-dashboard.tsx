import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { colors as lightColors, darkColors, type ThemeColors } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import apiClient from '../../services/api';
import { buildCsvString, exportCsvFile } from '../../utils/csvExport';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

interface Campaign {
  id: string;
  campaign_name: string;
  template_id?: string;
  sender_id?: string;
  status: string;
  total_recipients?: number;
  valid_recipients?: number;
  sent_count?: number;
  delivered_count?: number;
  failed_count?: number;
  pending_count?: number;
  scheduled_at?: string;
  created_at?: string;
}

interface Template {
  id: string;
  name: string;
  provider?: string;
  provider_template_id?: string;
  sender_id?: string;
  content?: string;
  template_type?: string;
  approval_status?: string;
  variables?: unknown;
  preview_url?: string;
}

interface ManualRecipient {
  id: number;
  mobile_number: string;
  name: string;
  status: 'Valid';
}

const validateMobileNumber = (raw: string): string | false => {
  const cleaned = raw.replace(/\D/g, '');
  if (cleaned.length !== 10 || !/^[6-9]/.test(cleaned)) return false;
  return cleaned;
};

export default function BulkSmsDashboardScreen() {
  useTranslation();
  const router = useRouter();
  const { isDark, colors: themeC } = useTheme();
  const styles = React.useMemo(() => createStyles(themeC, isDark), [themeC, isDark]);

  const [activeTab, setActiveTab] = useState<'create' | 'campaigns' | 'templates'>('campaigns');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Top KPI Stats
  const [stats, setStats] = useState({
    total_campaigns: 0,
    messages_sent: 0,
    delivered: 0,
    failed: 0,
  });

  // Campaigns & Templates
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Create Campaign State (Manual Entry + Template + Variables + Schedule)
  const [campaignName, setCampaignName] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [manualNumbers, setManualNumbers] = useState<ManualRecipient[]>([]);
  const [manualError, setManualError] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [var1Value, setVar1Value] = useState('GharKaPaisa');
  const [var2Value, setVar2Value] = useState('https://gharkapaisa.com/apply');
  const [scheduleType, setScheduleType] = useState<'SEND_NOW' | 'SCHEDULE_LATER'>('SEND_NOW');
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [complianceConfirmed, setComplianceConfirmed] = useState(false);
  const [submittingCampaign, setSubmittingCampaign] = useState(false);

  // Delivery Report Modal
  const [reportModalCampaign, setReportModalCampaign] = useState<Campaign | null>(null);
  const [reportBreakdown, setReportBreakdown] = useState<any>(null);
  const [reportRecipients, setReportRecipients] = useState<any[]>([]);
  const [reportLoading, setReportLoading] = useState(false);

  // Template Preview Modal
  const [previewTemplate, setPreviewTemplate] = useState<Template | null>(null);

  const loadAll = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const [statsRes, campaignsRes, templatesRes] = await Promise.allSettled([
        apiClient.get('/admin/bulk-sms/stats'),
        apiClient.get('/admin/bulk-sms/campaigns', { params: { limit: 200 } }),
        apiClient.get('/admin/bulk-sms/templates'),
      ]);

      if (statsRes.status === 'fulfilled' && statsRes.value?.data?.data) {
        setStats(statsRes.value.data.data);
      }
      if (campaignsRes.status === 'fulfilled') {
        const list = campaignsRes.value?.data?.data || [];
        setCampaigns(Array.isArray(list) ? list : []);
      }
      if (templatesRes.status === 'fulfilled') {
        const tList = templatesRes.value?.data?.data || [];
        setTemplates(Array.isArray(tList) ? tList : []);
      }
    } catch (error) {
      console.error('Failed to fetch Bulk SMS data:', error);
      Alert.alert(
        i18n.t('app_app_bulk_sms_dashboard.alert_error', 'Error'),
        i18n.t('app_app_bulk_sms_dashboard.alertmsg_failed_to_load_data', 'Failed to load data')
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, searchQuery, statusFilter, pageSize]);

  const handleAddManualNumbers = () => {
    setManualError('');
    const parts = manualInput
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (parts.length === 0) {
      setManualError('Enter one or more 10-digit Indian mobile numbers (starting with 6-9).');
      return;
    }

    const next = [...manualNumbers];
    let added = 0;
    let invalid = 0;

    parts.forEach((raw) => {
      const valid = validateMobileNumber(raw);
      if (!valid) {
        invalid += 1;
        return;
      }
      if (!next.some((item) => item.mobile_number === valid)) {
        next.push({
          id: next.length + 1,
          mobile_number: valid,
          name: `Recipient ${next.length + 1}`,
          status: 'Valid',
        });
        added += 1;
      }
    });

    setManualNumbers(next);
    setManualInput('');
    if (invalid > 0) {
      setManualError(`${added} added. ${invalid} invalid number(s) skipped.`);
    }
  };

  const handleSubmitCampaign = async () => {
    if (!campaignName.trim()) {
      Alert.alert('Validation', 'Please enter a campaign name.');
      return;
    }
    if (manualNumbers.length === 0) {
      Alert.alert('Validation', 'Please add at least one valid recipient mobile number.');
      return;
    }
    const tpl = templates.find((t) => t.id === selectedTemplateId);
    if (!tpl) {
      Alert.alert('Validation', 'Please select an approved SMS template.');
      return;
    }
    if (scheduleType === 'SCHEDULE_LATER' && (!scheduleDate.trim() || !scheduleTime.trim())) {
      Alert.alert('Validation', 'Please enter schedule date (YYYY-MM-DD) and time (HH:MM).');
      return;
    }
    if (!complianceConfirmed) {
      Alert.alert('Compliance', 'Please confirm DLT & opt-in compliance before launching.');
      return;
    }

    let scheduledIso: string | null = null;
    if (scheduleType === 'SCHEDULE_LATER') {
      const parsed = new Date(`${scheduleDate.trim()}T${scheduleTime.trim()}:00`);
      if (isNaN(parsed.getTime())) {
        Alert.alert('Validation', 'Invalid schedule date/time format. Use YYYY-MM-DD and HH:MM.');
        return;
      }
      scheduledIso = parsed.toISOString();
    }

    setSubmittingCampaign(true);
    try {
      const payload = {
        campaign_name: campaignName.trim(),
        template_id: tpl.id,
        sender_id: tpl.sender_id || 'GHARKP',
        schedule_type: scheduleType,
        scheduled_at: scheduledIso,
        recipients: manualNumbers.map((r) => ({
          ...r,
          variables: {
            var1: var1Value.trim(),
            var2: var2Value.trim(),
            '##var1##': var1Value.trim(),
            '##var2##': var2Value.trim(),
          },
        })),
        custom_variables: {
          var1: var1Value.trim(),
          var2: var2Value.trim(),
        },
        input_mode: 'manual',
        compliance_confirmed: true,
      };

      const res = await apiClient.post('/admin/bulk-sms/campaigns', payload);
      if (res.data?.success) {
        Alert.alert('Success', 'Bulk SMS campaign created successfully!');
        setCampaignName('');
        setManualNumbers([]);
        setComplianceConfirmed(false);
        setActiveTab('campaigns');
        loadAll(true);
      } else {
        Alert.alert('Error', res.data?.message || 'Failed to create campaign.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Campaign creation failed.');
    } finally {
      setSubmittingCampaign(false);
    }
  };

  const handleSendCampaign = (campaignId: string) => {
    Alert.alert('Send Campaign', 'Are you sure you want to send this campaign now?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Send',
        onPress: async () => {
          try {
            await apiClient.post(`/admin/bulk-sms/campaigns/${campaignId}/send`);
            loadAll(true);
            Alert.alert(
              i18n.t('app_app_bulk_sms_dashboard.alert_success', 'Success'),
              i18n.t('app_app_bulk_sms_dashboard.alertmsg_campaign_triggered_successfull', 'Campaign triggered successfully')
            );
          } catch (error) {
            console.error('Failed to send campaign:', error);
            Alert.alert(
              i18n.t('app_app_bulk_sms_dashboard.alert_error', 'Error'),
              i18n.t('app_app_bulk_sms_dashboard.alertmsg_failed_to_send_campaign', 'Failed to send campaign')
            );
          }
        },
      },
    ]);
  };

  const openDeliveryReport = async (campaign: Campaign) => {
    setReportModalCampaign(campaign);
    setReportBreakdown(null);
    setReportRecipients([]);
    setReportLoading(true);
    try {
      const [repRes, recRes] = await Promise.allSettled([
        apiClient.get(`/admin/bulk-sms/campaigns/${campaign.id}/report`),
        apiClient.get(`/admin/bulk-sms/campaigns/${campaign.id}/recipients`, { params: { page: 1, limit: 30 } }),
      ]);
      if (repRes.status === 'fulfilled') {
        setReportBreakdown(repRes.value?.data?.data || repRes.value?.data || null);
      }
      if (recRes.status === 'fulfilled') {
        const recs = recRes.value?.data?.data || recRes.value?.data?.recipients || [];
        setReportRecipients(Array.isArray(recs) ? recs : []);
      }
    } catch {}
    finally {
      setReportLoading(false);
    }
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredCampaigns = campaigns.filter((c) => {
    const stMatch = statusFilter === 'ALL' || String(c.status || '').toUpperCase() === statusFilter;
    if (!stMatch) return false;
    if (!q) return true;
    return (
      String(c.campaign_name || '').toLowerCase().includes(q) ||
      String(c.sender_id || '').toLowerCase().includes(q)
    );
  });

  const filteredTemplates = templates.filter((t) => {
    if (!q) return true;
    return (
      String(t.name || '').toLowerCase().includes(q) ||
      String(t.content || '').toLowerCase().includes(q) ||
      String(t.provider_template_id || '').toLowerCase().includes(q)
    );
  });

  const paginate = (list: any[]) => {
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    const safePage = Math.min(page, totalPages);
    return {
      items: list.slice((safePage - 1) * pageSize, safePage * pageSize),
      totalPages,
      safePage,
      total: list.length,
    };
  };

  const renderPagination = (total: number, totalPages: number, safePage: number) => {
    if (total === 0) return null;
    return (
      <View style={styles.paginationBox}>
        <View style={styles.limitRow}>
          <Text style={styles.limitLabel}>Show:</Text>
          {[10, 20, 50].map((sz) => (
            <TouchableOpacity
              key={sz}
              style={[styles.limitPill, pageSize === sz && styles.limitPillActive]}
              onPress={() => {
                setPageSize(sz);
                setPage(1);
              }}
            >
              <Text style={[styles.limitPillText, pageSize === sz && styles.limitPillTextActive]}>{sz}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {totalPages > 1 && (
          <View style={styles.pageNavRow}>
            <TouchableOpacity
              disabled={safePage <= 1}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
              style={[styles.pageBtn, safePage <= 1 && styles.pageBtnDisabled]}
            >
              <Text style={styles.pageBtnText}>Previous</Text>
            </TouchableOpacity>
            <Text style={styles.pageInfo}>
              Page {safePage} of {totalPages} ({total})
            </Text>
            <TouchableOpacity
              disabled={safePage >= totalPages}
              onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              style={[styles.pageBtn, safePage >= totalPages && styles.pageBtnDisabled]}
            >
              <Text style={styles.pageBtnText}>Next</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  const campaignsPaged = paginate(filteredCampaigns);
  const templatesPaged = paginate(filteredTemplates);
  const selectedTpl = templates.find((t) => t.id === selectedTemplateId);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Icon name="chevron-left" size={24} color={themeC.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{i18n.t('bulk_sms_dashboard.bulk_sms_dashboard', 'Bulk SMS Dashboard')}</Text>
            <Text style={styles.subtitle}>Campaigns, DLT templates & delivery analytics</Text>
          </View>
          <TouchableOpacity onPress={() => loadAll(true)} style={styles.refreshBtn}>
            <Icon name="refresh-cw" size={16} color={'#EA580C'} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.flex1}
          contentContainerStyle={styles.mainScrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAll(true)} tintColor={'#EA580C'} />}
        >
          {/* 4 KPI Cards (Website Parity) */}
          <View style={styles.kpiGrid}>
            {[
              { label: 'Total Campaigns', value: stats.total_campaigns || campaigns.length, color: '#EA580C' },
              { label: 'Messages Sent', value: stats.messages_sent || 0, color: '#8B5CF6' },
              { label: 'Delivered', value: stats.delivered || 0, color: '#EA580C' },
              { label: 'Failed', value: stats.failed || 0, color: '#EF4444' },
            ].map((k) => (
              <View key={k.label} style={[styles.kpiCard, { borderLeftColor: k.color }]}>
                <Text style={styles.kpiLabel}>{k.label}</Text>
                <Text style={[styles.kpiValue, { color: k.color }]}>{Number(k.value).toLocaleString('en-IN')}</Text>
              </View>
            ))}
          </View>

          {/* Tabs */}
          <View style={styles.tabContainer}>
            {([
              ['create', 'Create Campaign'],
              ['campaigns', 'Campaigns'],
              ['templates', 'Templates'],
            ] as const).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                style={[styles.tab, activeTab === key && styles.tabActive]}
                onPress={() => setActiveTab(key)}
              >
                <Text style={[styles.tabText, activeTab === key && styles.tabTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={'#EA580C'} />
              <Text style={styles.loadingText}>{i18n.t('bulk_sms_dashboard.loading', 'Loading Bulk SMS...')}</Text>
            </View>
          ) : activeTab === 'create' ? (
            <View style={styles.sectionWrap}>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>1. Campaign & Recipients</Text>
                <Text style={styles.fieldLabel}>Campaign Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. HDFC Festive Card Promo"
                  placeholderTextColor={themeC.textLight}
                  value={campaignName}
                  onChangeText={setCampaignName}
                />

                <Text style={styles.fieldLabel}>Add Mobile Numbers (comma, space or newline separated)</Text>
                <View style={styles.inlineInputRow}>
                  <TextInput
                    style={[styles.input, { flex: 1, marginBottom: 0 }]}
                    placeholder="9876543210, 9123456789"
                    placeholderTextColor={themeC.textLight}
                    value={manualInput}
                    onChangeText={setManualInput}
                    keyboardType="phone-pad"
                  />
                  <TouchableOpacity style={styles.primaryBtn} onPress={handleAddManualNumbers}>
                    <Text style={styles.primaryBtnText}>Add</Text>
                  </TouchableOpacity>
                </View>
                {!!manualError && <Text style={styles.errorText}>{manualError}</Text>}

                {manualNumbers.length > 0 && (
                  <View style={styles.recipientsBox}>
                    <View style={styles.recipientsHeader}>
                      <Text style={styles.recipientsCount}>{manualNumbers.length} Valid Recipient(s)</Text>
                      <TouchableOpacity onPress={() => setManualNumbers([])}>
                        <Text style={styles.clearText}>Clear All</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={styles.chipWrap}>
                      {manualNumbers.slice(0, 12).map((n) => (
                        <TouchableOpacity
                          key={n.mobile_number}
                          style={styles.numberChip}
                          onPress={() =>
                            setManualNumbers((prev) => prev.filter((x) => x.mobile_number !== n.mobile_number))
                          }
                        >
                          <Text style={styles.numberChipText}>{n.mobile_number} ×</Text>
                        </TouchableOpacity>
                      ))}
                      {manualNumbers.length > 12 && (
                        <Text style={styles.moreText}>+{manualNumbers.length - 12} more</Text>
                      )}
                    </View>
                  </View>
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>2. DLT Template & Variables</Text>
                {templates.length === 0 ? (
                  <Text style={styles.cardSubtitle}>No templates available.</Text>
                ) : (
                  templates.map((tpl) => {
                    const active = selectedTemplateId === tpl.id;
                    return (
                      <TouchableOpacity
                        key={tpl.id}
                        style={[styles.tplSelectCard, active && styles.tplSelectCardActive]}
                        onPress={() => setSelectedTemplateId(tpl.id)}
                      >
                        <View style={styles.cardHeader}>
                          <Text style={[styles.tplSelectTitle, active && { color: '#EA580C' }]}>{tpl.name}</Text>
                          <Text style={styles.cardSubtitle}>{tpl.sender_id || 'GHARKP'}</Text>
                        </View>
                        <Text style={styles.templateText} numberOfLines={2}>
                          {tpl.content || ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}

                {selectedTpl && (
                  <View style={{ marginTop: 10 }}>
                    <Text style={styles.fieldLabel}>Variable 1 (##var1##)</Text>
                    <TextInput
                      style={styles.input}
                      value={var1Value}
                      onChangeText={setVar1Value}
                      placeholder="GharKaPaisa"
                      placeholderTextColor={themeC.textLight}
                    />
                    <Text style={styles.fieldLabel}>Variable 2 (##var2##)</Text>
                    <TextInput
                      style={styles.input}
                      value={var2Value}
                      onChangeText={setVar2Value}
                      placeholder="https://gharkapaisa.com/apply"
                      placeholderTextColor={themeC.textLight}
                    />
                  </View>
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>3. Schedule & Launch</Text>
                <View style={styles.chipRow}>
                  {([
                    ['SEND_NOW', 'Send Immediately'],
                    ['SCHEDULE_LATER', 'Schedule Later'],
                  ] as const).map(([key, label]) => (
                    <TouchableOpacity
                      key={key}
                      style={[styles.filterChip, scheduleType === key && styles.filterChipActive]}
                      onPress={() => setScheduleType(key)}
                    >
                      <Text style={[styles.filterChipText, scheduleType === key && styles.filterChipTextActive]}>
                        {label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {scheduleType === 'SCHEDULE_LATER' && (
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Date (YYYY-MM-DD)</Text>
                      <TextInput
                        style={styles.input}
                        placeholder="2026-12-10"
                        placeholderTextColor={themeC.textLight}
                        value={scheduleDate}
                        onChangeText={setScheduleDate}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Time (HH:MM)</Text>
                      <TextInput
                        style={styles.input}
                        placeholder="14:30"
                        placeholderTextColor={themeC.textLight}
                        value={scheduleTime}
                        onChangeText={setScheduleTime}
                      />
                    </View>
                  </View>
                )}

                <TouchableOpacity
                  style={styles.complianceRow}
                  onPress={() => setComplianceConfirmed((v) => !v)}
                >
                  <View style={[styles.checkbox, complianceConfirmed && styles.checkboxActive]}>
                    {complianceConfirmed && <Icon name="check" size={12} color="#FFFFFF" />}
                  </View>
                  <Text style={styles.complianceText}>
                    I confirm recipients are opted-in and this campaign complies with TRAI DLT guidelines.
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.sendButton, submittingCampaign && { opacity: 0.6 }]}
                  disabled={submittingCampaign}
                  onPress={handleSubmitCampaign}
                >
                  {submittingCampaign ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.sendButtonText}>
                      {scheduleType === 'SEND_NOW' ? 'Create & Launch Campaign' : 'Schedule Campaign'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          ) : activeTab === 'campaigns' ? (
            <View style={styles.sectionWrap}>
              {/* Search & Status Filters */}
              <View style={styles.searchRow}>
                <Icon name="search" size={16} color={themeC.textLight} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search campaigns by name or sender..."
                  placeholderTextColor={themeC.textLight}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchQuery('')}>
                    <Icon name="x" size={16} color={themeC.textLight} />
                  </TouchableOpacity>
                )}
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {['ALL', 'COMPLETED', 'SCHEDULED', 'SENDING', 'DRAFT', 'FAILED'].map((st) => (
                  <TouchableOpacity
                    key={st}
                    style={[styles.filterChip, statusFilter === st && styles.filterChipActive]}
                    onPress={() => setStatusFilter(st)}
                  >
                    <Text style={[styles.filterChipText, statusFilter === st && styles.filterChipTextActive]}>{st}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {campaignsPaged.items.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <Icon name="message-square" size={36} color={themeC.textLight} />
                  <Text style={styles.emptyText}>{i18n.t('bulk_sms_dashboard.no_campaigns_found', 'No campaigns found')}</Text>
                </View>
              ) : (
                <>
                  {campaignsPaged.items.map((campaign) => (
                    <View key={campaign.id} style={styles.card}>
                      <View style={styles.cardHeader}>
                        <View style={styles.cardInfo}>
                          <Text style={styles.cardTitle}>{campaign.campaign_name}</Text>
                          <Text style={styles.cardSubtitle}>
                            {campaign.total_recipients ?? 0} recipients · {campaign.sender_id || 'GHARKP'}
                          </Text>
                        </View>
                        <View style={[styles.statusBadge, { backgroundColor: getStatusColor(campaign.status) }]}>
                          <Text style={styles.statusText}>
                            {(campaign.status || 'DRAFT').toUpperCase()}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.statsGrid}>
                        <View style={styles.statItem}>
                          <Text style={styles.statValue}>{campaign.sent_count ?? 0}</Text>
                          <Text style={styles.statLabel}>{i18n.t('bulk_sms_dashboard.sent', 'Sent')}</Text>
                        </View>
                        <View style={styles.statItem}>
                          <Text style={[styles.statValue, { color: '#EA580C' }]}>{campaign.delivered_count ?? 0}</Text>
                          <Text style={styles.statLabel}>{i18n.t('bulk_sms_dashboard.delivered', 'Delivered')}</Text>
                        </View>
                        <View style={styles.statItem}>
                          <Text style={[styles.statValue, { color: '#EF4444' }]}>{campaign.failed_count ?? 0}</Text>
                          <Text style={styles.statLabel}>{i18n.t('bulk_sms_dashboard.failed', 'Failed')}</Text>
                        </View>
                      </View>

                      {!!campaign.scheduled_at && (
                        <Text style={styles.scheduledText}>
                          Scheduled: {new Date(campaign.scheduled_at).toLocaleString()}
                        </Text>
                      )}

                      <View style={[styles.cardActionsRow, { flexWrap: 'wrap' }]}>
                        <TouchableOpacity
                          style={styles.reportButton}
                          onPress={() => openDeliveryReport(campaign)}
                        >
                          <Icon name="bar-chart-2" size={14} color={'#EA580C'} />
                          <Text style={styles.reportButtonText}>Delivery Report</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.reportButton, { flex: 0, paddingHorizontal: 12 }]}
                          onPress={async () => {
                            try {
                              const res = await apiClient.get(`/admin/bulk-sms/campaigns/${campaign.id}/export`, { responseType: 'text' });
                              const csv = typeof res.data === 'string' ? res.data : buildCsvString(
                                ['Campaign', 'Sender', 'Status', 'Total', 'Sent', 'Delivered', 'Failed'],
                                [[campaign.campaign_name, campaign.sender_id || 'GHARKP', campaign.status, campaign.total_recipients ?? 0, campaign.sent_count ?? 0, campaign.delivered_count ?? 0, campaign.failed_count ?? 0]]
                              );
                              await exportCsvFile(`campaign_${campaign.id}_report.csv`, csv, 'Export Campaign CSV');
                            } catch (e: any) {
                              Alert.alert('Export Failed', e?.response?.data?.message || e?.message || 'Failed to export delivery report');
                            }
                          }}
                        >
                          <Icon name="download" size={14} color={'#EA580C'} />
                          <Text style={[styles.reportButtonText, { color: '#EA580C' }]}>CSV</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.sendButton, { flex: 1, marginTop: 0 }]}
                          onPress={() => handleSendCampaign(campaign.id)}
                        >
                          <Text style={styles.sendButtonText}>{i18n.t('bulk_sms_dashboard.send_now', 'Send Now')}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                  {renderPagination(campaignsPaged.total, campaignsPaged.totalPages, campaignsPaged.safePage)}
                </>
              )}
            </View>
          ) : (
            <View style={styles.sectionWrap}>
              <View style={styles.searchRow}>
                <Icon name="search" size={16} color={themeC.textLight} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search DLT templates..."
                  placeholderTextColor={themeC.textLight}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchQuery('')}>
                    <Icon name="x" size={16} color={themeC.textLight} />
                  </TouchableOpacity>
                )}
              </View>

              {templatesPaged.items.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <Icon name="file-text" size={36} color={themeC.textLight} />
                  <Text style={styles.emptyText}>{i18n.t('bulk_sms_dashboard.no_templates_found', 'No templates found')}</Text>
                </View>
              ) : (
                <>
                  {templatesPaged.items.map((template) => (
                    <View key={template.id} style={styles.card}>
                      <View style={styles.cardHeader}>
                        <View style={styles.cardInfo}>
                          <Text style={styles.cardTitle}>{template.name}</Text>
                          <Text style={styles.cardSubtitle}>DLT ID: {template.provider_template_id || '—'}</Text>
                        </View>
                        <View style={[styles.statusBadge, { backgroundColor: getApprovalColor(template.approval_status) }]}>
                          <Text style={styles.statusText}>{(template.approval_status || 'pending').toUpperCase()}</Text>
                        </View>
                      </View>

                      <View style={styles.templateContent}>
                        <Text style={styles.templateText} numberOfLines={3}>
                          {template.content || ''}
                        </Text>
                      </View>

                      <View style={[styles.cardActionsRow, { marginTop: 10 }]}>
                        <Text style={[styles.scheduledText, { marginBottom: 0, flex: 1 }]}>
                          {template.provider || 'MSG91'} · {template.sender_id || 'GHARKP'}
                        </Text>
                        <TouchableOpacity style={styles.reportButton} onPress={() => setPreviewTemplate(template)}>
                          <Icon name="eye" size={14} color={'#EA580C'} />
                          <Text style={styles.reportButtonText}>Preview</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                  {renderPagination(templatesPaged.total, templatesPaged.totalPages, templatesPaged.safePage)}
                </>
              )}
            </View>
          )}
        </ScrollView>

        {/* Delivery Report Modal */}
        <Modal
          visible={!!reportModalCampaign}
          transparent
          animationType="slide"
          onRequestClose={() => setReportModalCampaign(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.cardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>Delivery Report</Text>
                  <Text style={styles.cardSubtitle}>{reportModalCampaign?.campaign_name}</Text>
                </View>
                <TouchableOpacity onPress={() => setReportModalCampaign(null)}>
                  <Icon name="x" size={22} color={themeC.textMid} />
                </TouchableOpacity>
              </View>

              {reportLoading ? (
                <ActivityIndicator size="large" color={'#EA580C'} style={{ marginVertical: 30 }} />
              ) : (
                <ScrollView style={{ maxHeight: 420 }}>
                  <View style={styles.statsGrid}>
                    <View style={styles.statItem}>
                      <Text style={styles.statValue}>
                        {reportBreakdown?.sent_count ?? reportModalCampaign?.sent_count ?? 0}
                      </Text>
                      <Text style={styles.statLabel}>Sent</Text>
                    </View>
                    <View style={styles.statItem}>
                      <Text style={[styles.statValue, { color: '#EA580C' }]}>
                        {reportBreakdown?.delivered_count ?? reportModalCampaign?.delivered_count ?? 0}
                      </Text>
                      <Text style={styles.statLabel}>Delivered</Text>
                    </View>
                    <View style={styles.statItem}>
                      <Text style={[styles.statValue, { color: '#EF4444' }]}>
                        {reportBreakdown?.failed_count ?? reportModalCampaign?.failed_count ?? 0}
                      </Text>
                      <Text style={styles.statLabel}>Failed</Text>
                    </View>
                  </View>

                  <Text style={[styles.fieldLabel, { marginTop: 8 }]}>
                    Recipients ({reportRecipients.length})
                  </Text>
                  {reportRecipients.length === 0 ? (
                    <Text style={styles.cardSubtitle}>No recipient delivery logs recorded yet.</Text>
                  ) : (
                    reportRecipients.map((r: any, idx: number) => (
                      <View key={String(r.id || idx)} style={styles.recipientLogRow}>
                        <Text style={styles.recipientLogNum}>{r.mobile_number || r.phone || '—'}</Text>
                        <Text style={[styles.recipientLogStatus, { color: getStatusColor(r.status) }]}>
                          {String(r.status || 'PENDING').toUpperCase()}
                        </Text>
                      </View>
                    ))
                  )}
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>

        {/* Template Preview Modal */}
        <Modal
          visible={!!previewTemplate}
          transparent
          animationType="fade"
          onRequestClose={() => setPreviewTemplate(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.cardHeader}>
                <Text style={styles.modalTitle}>{previewTemplate?.name}</Text>
                <TouchableOpacity onPress={() => setPreviewTemplate(null)}>
                  <Icon name="x" size={22} color={themeC.textMid} />
                </TouchableOpacity>
              </View>
              <Text style={styles.cardSubtitle}>
                {previewTemplate?.provider || 'MSG91'} · Sender: {previewTemplate?.sender_id || 'GHARKP'}
              </Text>
              <View style={[styles.templateContent, { marginTop: 12 }]}>
                <Text style={styles.templateText}>{previewTemplate?.content || ''}</Text>
              </View>
              <TouchableOpacity
                style={[styles.sendButton, { marginTop: 14, backgroundColor: '#EA580C' }]}
                onPress={() => {
                  if (previewTemplate) {
                    setSelectedTemplateId(previewTemplate.id);
                    setPreviewTemplate(null);
                    setActiveTab('create');
                  }
                }}
              >
                <Text style={styles.sendButtonText}>Use This Template</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    </SafeAreaView>
  );
}

const getStatusColor = (status?: string) => {
  switch ((status || '').toUpperCase()) {
    case 'COMPLETED':
    case 'DELIVERED':
      return '#EA580C';
    case 'SCHEDULED':
      return '#EA580C';
    case 'SENDING':
    case 'PROCESSING':
      return '#F59E0B';
    case 'FAILED':
    case 'REJECTED':
      return '#EF4444';
    default:
      return '#64748B';
  }
};

const getApprovalColor = (status?: string) => {
  switch ((status || '').toLowerCase()) {
    case 'approved':
      return '#EA580C';
    case 'pending':
      return '#F59E0B';
    case 'rejected':
      return '#EF4444';
    default:
      return '#64748B';
  }
};

const createStyles = (C: ThemeColors, isDark: boolean) => {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: C.bg },
    container: { flex: 1, backgroundColor: C.bg },
    flex1: { flex: 1 },
    mainScrollContent: { padding: spacing.md, paddingBottom: 48 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingTop: 10,
      paddingBottom: spacing.sm,
      backgroundColor: C.bg,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      gap: 8,
    },
    backBtn: { padding: 4 },
    title: { fontSize: 19, fontWeight: '800', color: C.text },
    subtitle: { fontSize: 12, color: C.textMid, marginTop: 1 },
    refreshBtn: {
      width: 36,
      height: 36,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
    kpiCard: {
      flexGrow: 1,
      flexBasis: '47%',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderLeftWidth: 4,
      borderRadius: 8,
      padding: 12,
    },
    kpiLabel: { fontSize: 10.5, fontWeight: '700', color: C.textLight, textTransform: 'uppercase' },
    kpiValue: { fontSize: 20, fontWeight: '900', marginTop: 4 },
    tabContainer: {
      flexDirection: 'row',
      backgroundColor: C.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      marginBottom: 12,
      overflow: 'hidden',
    },
    tab: {
      flex: 1,
      paddingVertical: 11,
      alignItems: 'center',
      borderBottomWidth: 3,
      borderBottomColor: 'transparent',
    },
    tabActive: { borderBottomColor: '#EA580C', backgroundColor: '#EA580C10' },
    tabText: { fontSize: 12.5, color: C.textMid, fontWeight: '700' },
    tabTextActive: { color: '#EA580C', fontWeight: '800' },
    loadingContainer: { paddingVertical: 60, justifyContent: 'center', alignItems: 'center' },
    loadingText: { marginTop: 10, color: C.textMid, fontSize: 13 },
    sectionWrap: { gap: 10 },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
      gap: 8,
    },
    searchInput: { flex: 1, fontSize: 13.5, color: C.text, padding: 0 },
    chipRow: { gap: 8, paddingVertical: 2, flexDirection: 'row' },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
    filterChip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
    },
    filterChipActive: { backgroundColor: '#EA580C', borderColor: '#EA580C' },
    filterChipText: { fontSize: 11.5, fontWeight: '700', color: C.textMid },
    filterChipTextActive: { color: '#FFFFFF' },
    emptyContainer: {
      padding: 40,
      alignItems: 'center',
      backgroundColor: C.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
    },
    emptyText: { fontSize: 14, color: C.textMid, marginTop: 8, fontWeight: '600' },
    card: {
      backgroundColor: C.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      padding: 14,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 10,
      gap: 8,
    },
    cardInfo: { flex: 1 },
    cardTitle: { fontSize: 15.5, fontWeight: '800', color: C.text, marginBottom: 3 },
    cardSubtitle: { fontSize: 12, color: C.textLight },
    statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
    statusText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' },
    statsGrid: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      marginBottom: 10,
      paddingVertical: 10,
      backgroundColor: C.bgTertiary,
      borderRadius: 8,
    },
    statItem: { alignItems: 'center' },
    statValue: { fontSize: 16, fontWeight: '800', color: C.text },
    statLabel: { fontSize: 11, color: C.textMid, marginTop: 2 },
    scheduledText: { fontSize: 11.5, color: C.textLight, marginBottom: 10 },
    cardActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    reportButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: '#EA580C',
      backgroundColor: '#EA580C12',
    },
    reportButtonText: { fontSize: 12.5, fontWeight: '700', color: '#EA580C' },
    sendButton: {
      backgroundColor: '#EA580C',
      paddingVertical: 10,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sendButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
    templateContent: {
      backgroundColor: C.bgTertiary,
      padding: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
    },
    templateText: { fontSize: 13, color: C.text, lineHeight: 19 },
    fieldLabel: { fontSize: 12, fontWeight: '700', color: C.textMid, marginBottom: 5, marginTop: 6 },
    input: {
      backgroundColor: C.bg,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 13.5,
      color: C.text,
      marginBottom: 8,
    },
    inlineInputRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 6 },
    primaryBtn: {
      backgroundColor: '#EA580C',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 8,
    },
    primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
    errorText: { fontSize: 11.5, color: '#EF4444', marginTop: 4 },
    recipientsBox: {
      marginTop: 8,
      padding: 10,
      backgroundColor: C.bgTertiary,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
    },
    recipientsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    recipientsCount: { fontSize: 12, fontWeight: '800', color: '#EA580C' },
    clearText: { fontSize: 12, fontWeight: '700', color: '#EF4444' },
    numberChip: {
      backgroundColor: '#EA580C18',
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    numberChipText: { fontSize: 11.5, fontWeight: '700', color: '#EA580C' },
    moreText: { fontSize: 11.5, color: C.textMid, alignSelf: 'center', marginLeft: 4 },
    tplSelectCard: {
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
      borderRadius: 8,
      padding: 10,
      marginTop: 8,
    },
    tplSelectCardActive: { borderColor: '#EA580C', backgroundColor: '#EA580C10' },
    tplSelectTitle: { fontSize: 13.5, fontWeight: '800', color: C.text },
    complianceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 12 },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: C.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxActive: { backgroundColor: '#EA580C', borderColor: '#EA580C' },
    complianceText: { flex: 1, fontSize: 12, color: C.textMid, lineHeight: 17 },
    paginationBox: {
      marginTop: 4,
      padding: 12,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      gap: 10,
    },
    limitRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    limitLabel: { fontSize: 12, fontWeight: '600', color: C.textMid },
    limitPill: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
    },
    limitPillActive: { backgroundColor: '#EA580C', borderColor: '#EA580C' },
    limitPillText: { fontSize: 12, fontWeight: '700', color: C.textMid },
    limitPillTextActive: { color: '#FFFFFF' },
    pageNavRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    pageBtn: { backgroundColor: '#EA580C', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
    pageBtnDisabled: { opacity: 0.45 },
    pageBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
    pageInfo: { fontSize: 12, fontWeight: '600', color: C.textMid },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'center',
      padding: spacing.md,
    },
    modalCard: {
      backgroundColor: C.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      padding: spacing.lg,
    },
    modalTitle: { fontSize: 17, fontWeight: '800', color: C.text },
    recipientLogRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: C.border,
    },
    recipientLogNum: { fontSize: 13, fontWeight: '600', color: C.text },
    recipientLogStatus: { fontSize: 11.5, fontWeight: '800' },
  });
};
