import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Linking,
  Clipboard,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors as lightThemeColors, darkColors, ThemeColors } from '../../../theme/colors';
import { spacing } from '../../../theme/spacing';
import { Icon } from '../../../components/Icon';
import apiClient from '../../../services/api';

const BRAND_BLUE = '#1B74BB';
const BRAND_DEEP_BLUE = '#0851A1';

/**
 * Validates that a Direct Process link is a non-empty, well-formed HTTP/HTTPS URL.
 * Mirrors validateDirectProcessUrlClient in website ManageLinks.jsx.
 */
function validateDirectProcessUrlClient(rawUrl: string): { valid: boolean; message?: string; url?: string } {
  if (typeof rawUrl !== 'string') return { valid: false, message: 'Please enter a valid Direct Process Link.' };
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: false, message: 'Direct Process Link is required.' };
  if (/\s/.test(trimmed)) return { valid: false, message: 'Direct Process Link cannot contain spaces.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (_) {
    return { valid: false, message: 'Please enter a valid URL (e.g. https://bank.example.com/apply).' };
  }
  const protocol = String(parsed.protocol || '').toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') {
    return { valid: false, message: 'Only http:// and https:// URLs are supported.' };
  }
  const hostname = String(parsed.hostname || '').trim().toLowerCase();
  if (!hostname || (!hostname.includes('.') && hostname !== 'localhost')) {
    return { valid: false, message: 'Please enter a valid URL with a complete domain name.' };
  }
  return { valid: true, url: trimmed };
}

// Default Quick Action links — mirrors initial state in website ManageLinks.jsx
const DEFAULT_LINK_SETTINGS: Record<string, string> = {
  sbi_cc_digital_journey_link: 'https://www.sbicard.com/sprint/',
  hdfc_fd_wes_cc_link: 'https://applyonline.hdfcbank.com/credit-cards.html',
  digital_journey_link: 'https://www.sbicard.com/sprint/',
  hdfc_tata_neu_adobe_support_link:
    'https://applyonline.hdfc.bank.in/cards/credit-cards.html?CHANNELSOURCE=TDCC&DEDUPE=N&DSACode=XYOH&LGcode=YOH5&LCcode=YOH5&LC2=A222&SMcode=S54558',
  tata_cobrand_hdfc_adobe_support_link:
    'https://applyonline.hdfc.bank.in/cards/credit-cards.html?CHANNELSOURCE=TDCC&DEDUPE=N&DSACode=XYOH&LGcode=YOH5&LCcode=YOH5&LC2=A222&SMcode=S54558',
};

// Existing Quick Action homepage links — mirrors linkConfigs in website ManageLinks.jsx
const LINK_CONFIGS = [
  {
    key: 'sbi_cc_digital_journey_link',
    title: '1. SBI CC Digital Journey Link',
    description:
      'External destination URL opened when users click the "SBI CC Digital Journey" quick-action card on the Home Page.',
    placeholder: 'https://www.sbicard.com/sprint/',
  },
  {
    key: 'hdfc_fd_wes_cc_link',
    title: '2. HDFC FD-WES CC Link',
    description:
      'External destination URL opened when users click the "HDFC FD-WES CC" quick-action card on the Home Page.',
    placeholder: 'https://applyonline.hdfcbank.com/credit-cards.html',
  },
  {
    key: 'hdfc_tata_neu_adobe_support_link',
    title: '3. TATA CO-BRAND HDFC / Tata Neu — Adobe Support Link 1 (SWCC)',
    description:
      'Destination URL opened when clicking the "Adobe Support (SWCC)" button in the Apply form for TATA CO-BRAND HDFC BANK and Tata Neu products.',
    placeholder:
      'https://applyonline.hdfc.bank.in/cards/credit-cards?CHANNELSOURCE=SWCC&CHANNEL=DSA&DSACode=XSPY&LGcode=PTY01&LCcode=PTY01&LC2=PTY01&SMcode=S54558',
  },
  {
    key: 'tata_cobrand_hdfc_adobe_support_link',
    title: '4. TATA CO-BRAND HDFC BANK — Adobe Support Link 2 (TDCC)',
    description:
      'Destination URL opened when clicking the "Adobe Support (TDCC)" button in the Apply form for TATA CO-BRAND HDFC BANK products.',
    placeholder:
      'https://applyonline.hdfc.bank.in/cards/credit-cards.html?CHANNELSOURCE=TDCC&DEDUPE=N&DSACode=XYOH&LGcode=YOH5&LCcode=YOH5&LC2=A222&SMcode=S54558',
  },
] as const;

interface BankRow {
  id?: string;
  bank_id: string;
  bank_name?: string;
  bank_short_code?: string;
  direct_process_link: string;
  updated_at?: string;
}

interface BankOption {
  id: string;
  name?: string;
  bank_name?: string;
  short_code?: string;
  is_active?: boolean;
  status?: string;
}

export default function ManageLinksScreen() {
  const router = useRouter();
  const { isDark } = useTheme();
  const C = useMemo(() => (isDark ? darkColors : lightThemeColors), [isDark]);
  const styles = useMemo(() => createThemedStyles(isDark, C), [isDark, C]);

  // Toast
  const [toast, setToast] = useState<{ show: boolean; type: 'success' | 'error'; msg: string }>({
    show: false,
    type: 'success',
    msg: '',
  });
  const showToast = useCallback((type: 'success' | 'error', msg: string) => {
    setToast({ show: true, type, msg });
    setTimeout(() => setToast((t) => ({ ...t, show: false })), 4000);
  }, []);

  // Existing System Settings Links state
  const [settings, setSettings] = useState<Record<string, string>>(DEFAULT_LINK_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Bank-Specific Direct Process Link Management state
  const [banks, setBanks] = useState<BankOption[]>([]);
  const [banksLoading, setBanksLoading] = useState(true);
  const [banksError, setBanksError] = useState('');
  const [configuredBankLinks, setConfiguredBankLinks] = useState<BankRow[]>([]);
  const [linksLoading, setLinksLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [bankLinkSearch, setBankLinkSearch] = useState('');

  // Modal / Form state for Bank-Specific Direct Process Link
  const [showBankLinkForm, setShowBankLinkForm] = useState(false);
  const [selectedBankId, setSelectedBankId] = useState('');
  const [directProcessLink, setDirectProcessLink] = useState('');
  const [fetchingBankConfig, setFetchingBankConfig] = useState(false);
  const [savingBankLink, setSavingBankLink] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [bankPickerVisible, setBankPickerVisible] = useState(false);
  const [bankPickerSearch, setBankPickerSearch] = useState('');

  // ── Loaders ────────────────────────────────────────────────────────────────
  const fetchSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/settings');
      const data = res.data?.data || res.data || {};
      setSettings((prev) => ({
        ...prev,
        sbi_cc_digital_journey_link:
          data.sbi_cc_digital_journey_link || data.digital_journey_link || prev.sbi_cc_digital_journey_link,
        hdfc_fd_wes_cc_link: data.hdfc_fd_wes_cc_link || prev.hdfc_fd_wes_cc_link,
        digital_journey_link: data.digital_journey_link || prev.digital_journey_link,
        hdfc_tata_neu_adobe_support_link:
          data.hdfc_tata_neu_adobe_support_link || prev.hdfc_tata_neu_adobe_support_link,
        tata_cobrand_hdfc_adobe_support_link:
          data.tata_cobrand_hdfc_adobe_support_link || prev.tata_cobrand_hdfc_adobe_support_link,
      }));
    } catch (err) {
      console.error('Failed to fetch settings:', err);
      showToast('error', 'Failed to load link settings');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const fetchActiveBanks = useCallback(async () => {
    setBanksLoading(true);
    setBanksError('');
    try {
      const res = await apiClient.get('/banks', { params: { status: 'Active', limit: 200 } });
      const rawList = res.data?.data || res.data?.items || (Array.isArray(res.data) ? res.data : []);
      const activeList = (Array.isArray(rawList) ? rawList : []).filter(
        (b: any) => b && b.id && b.is_active !== false && String(b.status || 'Active').toLowerCase() !== 'inactive'
      );
      setBanks(activeList);
    } catch (err) {
      try {
        const fallbackRes = await apiClient.get('/banks/active');
        const fallbackList = fallbackRes.data?.data || [];
        setBanks(
          (Array.isArray(fallbackList) ? fallbackList : []).map((b: any) => ({
            ...b,
            name: b.name || b.bank_name,
          }))
        );
      } catch (fallbackErr: any) {
        console.error('Failed to load active banks:', fallbackErr);
        setBanksError(fallbackErr.response?.data?.message || 'Failed to load active banks from server.');
      }
    } finally {
      setBanksLoading(false);
    }
  }, []);

  const fetchConfiguredBankLinks = useCallback(async () => {
    setLinksLoading(true);
    try {
      const res = await apiClient.get('/settings/bank-direct-links');
      const list = res.data?.data || [];
      setConfiguredBankLinks(Array.isArray(list) ? list : []);
    } catch (err) {
      console.error('Failed to fetch configured bank direct process links:', err);
    } finally {
      setLinksLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
    fetchActiveBanks();
    fetchConfiguredBankLinks();
  }, [fetchSettings, fetchActiveBanks, fetchConfiguredBankLinks]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchSettings(), fetchActiveBanks(), fetchConfiguredBankLinks()]);
    setRefreshing(false);
  };

  // ── Handlers ───────────────────────────────────────────────────────────────
  const handleSelectBankChange = async (newBankId: string) => {
    setSelectedBankId(newBankId);
    setFormError('');
    setFormSuccess('');

    if (!newBankId) {
      setDirectProcessLink('');
      return;
    }

    const existingLocal = configuredBankLinks.find((item) => String(item.bank_id) === String(newBankId));
    setDirectProcessLink(existingLocal?.direct_process_link || '');

    // Authoritative check from backend for the selected bank
    setFetchingBankConfig(true);
    try {
      const res = await apiClient.get(`/settings/bank-direct-links/${newBankId}`);
      const serverLink = res.data?.data?.direct_process_link || '';
      setDirectProcessLink(serverLink);
    } catch (_) {
      // Keep local state if endpoint check fails transiently
    } finally {
      setFetchingBankConfig(false);
    }
  };

  const openBankLinkModal = (prefillBankId = '', prefillUrl = '') => {
    setFormError('');
    setFormSuccess('');
    setShowBankLinkForm(true);
    if (prefillBankId) {
      setSelectedBankId(prefillBankId);
      setDirectProcessLink(prefillUrl || '');
    } else {
      setSelectedBankId('');
      setDirectProcessLink('');
    }
  };

  const closeBankLinkModal = () => {
    if (savingBankLink) return;
    setShowBankLinkForm(false);
    setSelectedBankId('');
    setDirectProcessLink('');
    setFormError('');
    setFormSuccess('');
  };

  const handleSaveBankDirectLink = async () => {
    if (savingBankLink) return;
    setFormError('');
    setFormSuccess('');

    const cleanBankId = String(selectedBankId || '').trim();
    if (!cleanBankId) {
      setFormError('Please select a bank from the dropdown.');
      return;
    }

    const urlValidation = validateDirectProcessUrlClient(directProcessLink);
    if (!urlValidation.valid) {
      setFormError(urlValidation.message || 'Please enter a valid Direct Process Link.');
      return;
    }

    setSavingBankLink(true);
    try {
      const isExisting = configuredBankLinks.some((item) => String(item.bank_id) === cleanBankId);
      const res = isExisting
        ? await apiClient.put(`/settings/bank-direct-links/${cleanBankId}`, {
            bank_id: cleanBankId,
            direct_process_link: urlValidation.url,
          })
        : await apiClient.post('/settings/bank-direct-links', {
            bank_id: cleanBankId,
            direct_process_link: urlValidation.url,
          });

      const savedMsg = res.data?.message || 'Bank Direct Process link saved successfully!';
      setDirectProcessLink(urlValidation.url || '');
      setFormSuccess(savedMsg);
      showToast('success', savedMsg);

      await Promise.all([fetchConfiguredBankLinks(), fetchActiveBanks()]);
    } catch (err: any) {
      const errMsg = err.response?.data?.message || 'Failed to save Direct Process link. Please try again.';
      setFormError(errMsg);
      showToast('error', errMsg);
    } finally {
      setSavingBankLink(false);
    }
  };

  const handleSaveSettings = async () => {
    // Validate all 4 required URL fields (mirrors HTML5 required + type="url" in ManageLinks.jsx)
    for (const item of LINK_CONFIGS) {
      const rawVal = settings[item.key] || '';
      const check = validateDirectProcessUrlClient(rawVal);
      if (!check.valid) {
        showToast('error', `${item.title}: ${check.message}`);
        return;
      }
    }

    setSaving(true);
    try {
      const cleanedSbi = (settings.sbi_cc_digital_journey_link || '').trim();
      const payload = {
        ...settings,
        sbi_cc_digital_journey_link: cleanedSbi,
        hdfc_fd_wes_cc_link: (settings.hdfc_fd_wes_cc_link || '').trim(),
        hdfc_tata_neu_adobe_support_link: (settings.hdfc_tata_neu_adobe_support_link || '').trim(),
        tata_cobrand_hdfc_adobe_support_link: (settings.tata_cobrand_hdfc_adobe_support_link || '').trim(),
        digital_journey_link: cleanedSbi,
      };
      await apiClient.post('/settings', { settings: payload });
      setSettings(payload);
      showToast('success', 'All link settings updated successfully!');
    } catch (err: any) {
      console.error('Failed to save link settings:', err);
      showToast('error', err.response?.data?.message || 'Failed to save link settings');
    } finally {
      setSaving(false);
    }
  };

  const openUrl = async (url?: string) => {
    const trimmed = (url || '').trim();
    if (!trimmed) return;
    try {
      await Linking.openURL(trimmed);
    } catch (err) {
      console.warn('Failed to open URL:', err);
      Alert.alert('Cannot Open Link', 'Unable to open this URL on your device.');
    }
  };

  const copyUrl = (url?: string, label = 'Link') => {
    const trimmed = (url || '').trim();
    if (!trimmed) return;
    Clipboard.setString(trimmed);
    showToast('success', `${label} copied to clipboard`);
  };

  const selectedBankHasExistingLink = Boolean(
    selectedBankId && configuredBankLinks.some((item) => String(item.bank_id) === String(selectedBankId))
  );

  const selectedBankLabel = useMemo(() => {
    const b = banks.find((bk) => String(bk.id) === String(selectedBankId));
    if (!b) {
      const fromConfigured = configuredBankLinks.find((item) => String(item.bank_id) === String(selectedBankId));
      return fromConfigured?.bank_name || '';
    }
    return b.name || b.bank_name || b.short_code || 'Bank';
  }, [banks, configuredBankLinks, selectedBankId]);

  const filteredConfiguredLinks = useMemo(() => {
    const q = bankLinkSearch.trim().toLowerCase();
    if (!q) return configuredBankLinks;
    return configuredBankLinks.filter((row) =>
      [row.bank_name, row.bank_short_code, row.direct_process_link]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [configuredBankLinks, bankLinkSearch]);

  const filteredBankOptions = useMemo(() => {
    const q = bankPickerSearch.trim().toLowerCase();
    if (!q) return banks;
    return banks.filter((b) =>
      [b.name, b.bank_name, b.short_code]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [banks, bankPickerSearch]);

  const isDirectLinkValid = validateDirectProcessUrlClient(directProcessLink).valid;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right', 'bottom']}>
      {/* Standard Super Admin Header Bar */}
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={C.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.topHeaderTitle} numberOfLines={1}>
            Manage Links
          </Text>
          <Text style={styles.topHeaderSub} numberOfLines={1}>
            Quick Action &amp; Bank Direct Process Links
          </Text>
        </View>
        <TouchableOpacity style={styles.refreshIconBtn} onPress={onRefresh} disabled={refreshing}>
          <Icon name="refresh-cw" size={16} color={BRAND_BLUE} />
        </TouchableOpacity>
      </View>

      {/* Toast */}
      {toast.show && (
        <View
          style={[
            styles.toast,
            {
              backgroundColor: toast.type === 'success' ? C.successSoft : C.errorSoft,
              borderColor: toast.type === 'success' ? C.success : C.error,
            },
          ]}
        >
          <Ionicons
            name={toast.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
            size={18}
            color={toast.type === 'success' ? C.success : C.error}
          />
          <Text style={[styles.toastText, { color: toast.type === 'success' ? C.success : C.error }]}>
            {toast.msg}
          </Text>
        </View>
      )}

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BRAND_BLUE]} tintColor={BRAND_BLUE} />
        }
        keyboardShouldPersistTaps="handled"
      >
        {/* Page Title & Primary CTA (mirrors ManageLinks.jsx header) */}
        <View style={styles.heroCard}>
          <View style={styles.headerTitleRow}>
            <View style={styles.headerIconBox}>
              <Ionicons name="link" size={20} color={BRAND_BLUE} />
            </View>
            <Text style={styles.headerTitle}>Manage Quick Action &amp; Bank Direct Process Links</Text>
          </View>
          <Text style={styles.headerSubtitle}>
            Configure bank-specific Direct Process application URLs and homepage quick-action redirect links.
          </Text>

          {/* KPI Summary Row */}
          <View style={styles.kpiRow}>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiLabel}>Configured Banks</Text>
              <Text style={[styles.kpiValue, { color: BRAND_BLUE }]}>{configuredBankLinks.length}</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiLabel}>Active Banks</Text>
              <Text style={[styles.kpiValue, { color: C.success }]}>{banks.length}</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiLabel}>Quick Links</Text>
              <Text style={[styles.kpiValue, { color: C.accentDark }]}>{LINK_CONFIGS.length}</Text>
            </View>
          </View>

          <TouchableOpacity style={styles.primaryBtn} onPress={() => openBankLinkModal()} activeOpacity={0.85}>
            <Ionicons name="add" size={18} color="#fff" />
            <Text style={styles.primaryBtnText}>Configure Bank Direct Process Link</Text>
          </TouchableOpacity>
        </View>

        {/* Bank-Specific Direct Process Links Section */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <View style={{ flex: 1 }}>
              <View style={styles.sectionTitleRow}>
                <View style={styles.sectionIconBox}>
                  <Ionicons name="business" size={17} color={BRAND_BLUE} />
                </View>
                <Text style={styles.sectionTitle}>Bank-Specific Direct Process Links</Text>
              </View>
              <Text style={styles.sectionSubtitle}>
                Assign a Direct Process URL to a bank so all products under that bank open the configured link when
                Direct Process is chosen.
              </Text>
            </View>
          </View>

          <TouchableOpacity style={styles.outlineBtn} onPress={() => openBankLinkModal()} activeOpacity={0.85}>
            <Ionicons name="add" size={16} color={BRAND_BLUE} />
            <Text style={styles.outlineBtnText}>Select Bank &amp; Assign Link</Text>
          </TouchableOpacity>

          {configuredBankLinks.length > 0 && (
            <View style={styles.searchWrap}>
              <Ionicons name="search" size={16} color={C.textLight} />
              <TextInput
                style={styles.searchInput}
                value={bankLinkSearch}
                onChangeText={setBankLinkSearch}
                placeholder="Search configured bank or URL..."
                placeholderTextColor={C.textLight}
              />
              {bankLinkSearch.length > 0 && (
                <TouchableOpacity onPress={() => setBankLinkSearch('')}>
                  <Ionicons name="close-circle" size={16} color={C.textLight} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {linksLoading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={BRAND_BLUE} />
              <Text style={styles.subtleText}>Loading configured bank Direct Process links...</Text>
            </View>
          ) : configuredBankLinks.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>
                No bank-specific Direct Process links configured yet. Tap{' '}
                <Text style={styles.emptyStrong}>Configure Bank Direct Process Link</Text> above to assign one.
              </Text>
            </View>
          ) : filteredConfiguredLinks.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>No configured bank links match "{bankLinkSearch}".</Text>
            </View>
          ) : (
            filteredConfiguredLinks.map((row) => (
              <View key={row.id || row.bank_id} style={styles.bankRow}>
                <View style={styles.bankRowTop}>
                  <Text style={styles.bankRowName}>{row.bank_name || 'Bank'}</Text>
                  {row.bank_short_code ? (
                    <View style={styles.bankBadge}>
                      <Text style={styles.bankBadgeText}>{row.bank_short_code}</Text>
                    </View>
                  ) : null}
                </View>

                <TouchableOpacity onPress={() => openUrl(row.direct_process_link)} activeOpacity={0.8}>
                  <Text style={styles.bankLinkUrl} numberOfLines={2}>
                    {row.direct_process_link}
                  </Text>
                </TouchableOpacity>

                <Text style={styles.bankMeta}>
                  Last Updated: {row.updated_at ? new Date(row.updated_at).toLocaleString() : '—'}
                </Text>

                <View style={styles.bankActions}>
                  <TouchableOpacity
                    style={styles.chipBtn}
                    onPress={() => openUrl(row.direct_process_link)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="open-outline" size={14} color={BRAND_BLUE} />
                    <Text style={styles.chipBtnText}>Open</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.chipBtn}
                    onPress={() => copyUrl(row.direct_process_link, `${row.bank_name || 'Bank'} link`)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="copy-outline" size={14} color={C.textMid} />
                    <Text style={[styles.chipBtnText, { color: C.text }]}>Copy</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.chipBtnOutline}
                    onPress={() => openBankLinkModal(row.bank_id, row.direct_process_link)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="create-outline" size={14} color={C.text} />
                    <Text style={[styles.chipBtnText, { color: C.text }]}>Edit</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Existing Quick Action Links Form */}
        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={BRAND_BLUE} />
            <Text style={styles.subtleText}>Loading link configurations...</Text>
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <Text style={styles.formSectionHeading}>Quick Action &amp; Adobe Support Links</Text>
            {LINK_CONFIGS.map((item) => {
              const value = settings[item.key] || '';
              const testable = validateDirectProcessUrlClient(value).valid;
              return (
                <View key={item.key} style={styles.linkConfigCard}>
                  <Text style={styles.linkConfigTitle}>{item.title}</Text>
                  <Text style={styles.linkConfigDesc}>{item.description}</Text>

                  <View style={styles.inputRow}>
                    <TextInput
                      style={[
                        styles.input,
                        { flex: 1 },
                        value.trim().length > 0 && !testable && { borderColor: C.error },
                      ]}
                      value={value}
                      onChangeText={(t) => setSettings((prev) => ({ ...prev, [item.key]: t }))}
                      placeholder={item.placeholder}
                      placeholderTextColor={C.textLight}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                    />
                    {value ? (
                      <TouchableOpacity
                        style={[styles.testBtn, !testable && { opacity: 0.45 }]}
                        onPress={() => openUrl(value)}
                        activeOpacity={0.85}
                        disabled={!testable}
                      >
                        <Ionicons name="open-outline" size={16} color={BRAND_BLUE} />
                        <Text style={styles.testBtnText}>Test</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  {value.trim().length > 0 && !testable && (
                    <Text style={styles.inlineErrorText}>Please enter a valid http:// or https:// URL.</Text>
                  )}
                </View>
              );
            })}

            <View style={styles.saveLinksRow}>
              <TouchableOpacity
                style={[styles.primaryBtn, styles.saveLinksBtn, saving && { opacity: 0.7 }]}
                onPress={handleSaveSettings}
                disabled={saving}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="save" size={18} color="#fff" />
                    <Text style={styles.primaryBtnText}>Save Links</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Bank Direct Process Link Modal */}
      <Modal visible={showBankLinkForm} transparent animationType="fade" onRequestClose={closeBankLinkModal}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalHeaderLeft}>
                <View style={styles.modalIconBox}>
                  <Ionicons name="business" size={22} color={BRAND_BLUE} />
                </View>
                <Text style={styles.modalTitle}>
                  {selectedBankHasExistingLink ? 'Update Bank Direct Process Link' : 'Assign Bank Direct Process Link'}
                </Text>
              </View>
              <TouchableOpacity onPress={closeBankLinkModal} disabled={savingBankLink} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={22} color={C.textLight} />
              </TouchableOpacity>
            </View>

            {formError ? (
              <View style={[styles.banner, { backgroundColor: C.errorSoft, borderColor: C.error }]}>
                <Ionicons name="alert-circle" size={18} color={C.error} />
                <Text style={[styles.bannerText, { color: C.error }]}>{formError}</Text>
              </View>
            ) : null}

            {formSuccess ? (
              <View style={[styles.banner, { backgroundColor: C.successSoft, borderColor: C.success }]}>
                <Ionicons name="checkmark-circle" size={18} color={C.success} />
                <Text style={[styles.bannerText, { color: C.success }]}>{formSuccess}</Text>
              </View>
            ) : null}

            {/* Field 1: Select Bank */}
            <Text style={styles.fieldLabel}>Select Bank *</Text>
            {banksLoading ? (
              <View style={styles.fieldPlaceholder}>
                <Text style={styles.fieldPlaceholderText}>Loading active banks...</Text>
              </View>
            ) : banksError ? (
              <View
                style={[
                  styles.fieldPlaceholder,
                  {
                    borderColor: C.error,
                    backgroundColor: C.errorSoft,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  },
                ]}
              >
                <Text style={[styles.fieldPlaceholderText, { color: C.error, flex: 1 }]}>{banksError}</Text>
                <TouchableOpacity style={styles.retryBtn} onPress={fetchActiveBanks} activeOpacity={0.85}>
                  <Ionicons name="refresh" size={14} color="#fff" />
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : banks.length === 0 ? (
              <View style={styles.fieldPlaceholder}>
                <Text style={styles.fieldPlaceholderText}>
                  No active banks available. Please add or activate a bank first.
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.selectField}
                onPress={() => {
                  setBankPickerSearch('');
                  setBankPickerVisible(true);
                }}
                disabled={savingBankLink}
                activeOpacity={0.85}
              >
                <Text style={[styles.selectFieldText, !selectedBankId && { color: C.textLight }]}>
                  {selectedBankLabel || '-- Select a Bank --'}
                </Text>
                <Ionicons name="chevron-down" size={18} color={C.textLight} />
              </TouchableOpacity>
            )}

            {/* Field 2: Direct Process Link */}
            <View style={styles.fieldLabelRow}>
              <Text style={styles.fieldLabel}>Direct Process Link *</Text>
              {fetchingBankConfig ? <Text style={styles.fetchingText}>Loading existing link...</Text> : null}
            </View>
            <View style={styles.inputRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={directProcessLink}
                onChangeText={(t) => {
                  setDirectProcessLink(t);
                  if (formError) setFormError('');
                }}
                placeholder="https://bank.example.com/apply"
                placeholderTextColor={C.textLight}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                editable={!savingBankLink && !banksLoading && banks.length > 0}
              />
              {isDirectLinkValid ? (
                <TouchableOpacity
                  style={styles.testBtn}
                  onPress={() => openUrl(directProcessLink.trim())}
                  activeOpacity={0.85}
                >
                  <Ionicons name="open-outline" size={16} color={BRAND_BLUE} />
                  <Text style={styles.testBtnText}>Test</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={closeBankLinkModal}
                disabled={savingBankLink}
                activeOpacity={0.85}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, (!banks.length || savingBankLink) && { opacity: 0.7 }]}
                onPress={handleSaveBankDirectLink}
                disabled={savingBankLink || banksLoading || banks.length === 0}
                activeOpacity={0.85}
              >
                {savingBankLink ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="save" size={17} color="#fff" />
                    <Text style={styles.modalSubmitText}>
                      {selectedBankHasExistingLink ? 'Update Link' : 'Save'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Bank Picker Modal */}
      <Modal
        visible={bankPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setBankPickerVisible(false)}
      >
        <TouchableOpacity
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => setBankPickerVisible(false)}
        >
          <View style={styles.pickerSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.pickerHeaderRow}>
              <Text style={styles.pickerTitle}>Select Bank</Text>
              <TouchableOpacity onPress={() => setBankPickerVisible(false)}>
                <Ionicons name="close" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>
            <View style={[styles.searchWrap, { marginBottom: 8 }]}>
              <Ionicons name="search" size={15} color={C.textLight} />
              <TextInput
                style={styles.searchInput}
                value={bankPickerSearch}
                onChangeText={setBankPickerSearch}
                placeholder="Search bank name or code..."
                placeholderTextColor={C.textLight}
              />
            </View>
            <ScrollView style={{ maxHeight: 340 }}>
              {filteredBankOptions.map((bank) => {
                const label = bank.name || bank.bank_name || bank.short_code || 'Bank';
                const hasLink = configuredBankLinks.some((item) => String(item.bank_id) === String(bank.id));
                const selected = String(bank.id) === String(selectedBankId);
                return (
                  <TouchableOpacity
                    key={bank.id}
                    style={[styles.pickerOption, selected && { backgroundColor: C.primarySoft }]}
                    onPress={() => {
                      setBankPickerVisible(false);
                      handleSelectBankChange(bank.id);
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text
                        style={[
                          styles.pickerOptionText,
                          { color: selected ? BRAND_BLUE : C.text, fontWeight: selected ? '800' : '600' },
                        ]}
                      >
                        {label}
                      </Text>
                      {hasLink && <Text style={styles.pickerConfiguredTag}>Link Configured</Text>}
                    </View>
                    {selected ? <Ionicons name="checkmark" size={18} color={BRAND_BLUE} /> : null}
                  </TouchableOpacity>
                );
              })}
              {filteredBankOptions.length === 0 && (
                <Text style={[styles.subtleText, { textAlign: 'center', paddingVertical: 20 }]}>
                  No active banks match "{bankPickerSearch}".
                </Text>
              )}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

// ── Styles (matches mobile Super Admin panel theme & colors) ──────────────────
const createThemedStyles = (isDark: boolean, C: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: C.bg },
    topHeader: {
      backgroundColor: C.card,
      paddingHorizontal: spacing.md,
      paddingTop: 10,
      paddingBottom: 12,
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: 1,
      borderBottomColor: C.border,
    },
    backBtn: {
      marginRight: spacing.sm,
      padding: 4,
    },
    topHeaderTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: C.text,
    },
    topHeaderSub: {
      fontSize: 11,
      fontWeight: '600',
      color: C.textLight,
      marginTop: 1,
    },
    refreshIconBtn: {
      padding: 8,
      borderRadius: 8,
      backgroundColor: C.bg,
      borderWidth: 1,
      borderColor: C.border,
    },
    container: { flex: 1 },
    contentContainer: { padding: spacing.md, paddingBottom: 48 },

    toast: {
      position: 'absolute',
      top: 66,
      left: 16,
      right: 16,
      zIndex: 1000,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: 10,
      borderWidth: 1,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.18,
      shadowRadius: 8,
      elevation: 6,
    },
    toastText: { fontSize: 13, fontWeight: '700', flex: 1 },

    heroCard: {
      backgroundColor: C.card,
      borderRadius: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: C.border,
      marginBottom: 16,
    },
    headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    headerIconBox: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: C.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTitle: { fontSize: 18, fontWeight: '800', color: C.text, flex: 1 },
    headerSubtitle: { fontSize: 12.5, color: C.textMid, marginTop: 8, lineHeight: 18 },

    kpiRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 14,
    },
    kpiBox: {
      flex: 1,
      backgroundColor: C.bgTertiary,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      paddingVertical: 10,
      paddingHorizontal: 10,
      alignItems: 'center',
    },
    kpiLabel: { fontSize: 10.5, fontWeight: '700', color: C.textLight, textAlign: 'center' },
    kpiValue: { fontSize: 18, fontWeight: '900', marginTop: 2 },

    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: BRAND_BLUE,
      paddingHorizontal: 18,
      paddingVertical: 12,
      borderRadius: 10,
      marginTop: 14,
      shadowColor: BRAND_DEEP_BLUE,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0.3 : 0.2,
      shadowRadius: 6,
      elevation: 3,
    },
    primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },

    outlineBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderColor: BRAND_BLUE,
      backgroundColor: C.primarySoft,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 10,
      marginBottom: 14,
    },
    outlineBtnText: { fontSize: 13, fontWeight: '700', color: BRAND_BLUE },

    sectionCard: {
      backgroundColor: C.card,
      borderRadius: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: C.border,
      marginBottom: 20,
    },
    sectionHeader: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12 },
    sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    sectionIconBox: {
      width: 30,
      height: 30,
      borderRadius: 8,
      backgroundColor: C.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sectionTitle: { fontSize: 16, fontWeight: '800', color: C.text, flexShrink: 1 },
    sectionSubtitle: { fontSize: 12.5, color: C.textMid, marginTop: 6, lineHeight: 18 },

    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: C.bgTertiary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      marginBottom: 12,
    },
    searchInput: { flex: 1, fontSize: 13.5, color: C.text, padding: 0 },

    loadingBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 28, gap: 10 },
    subtleText: { fontSize: 13, color: C.textLight },
    emptyBox: {
      padding: 20,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: C.border,
      backgroundColor: C.bgTertiary,
      alignItems: 'center',
    },
    emptyText: { fontSize: 13, color: C.textMid, textAlign: 'center', lineHeight: 20 },
    emptyStrong: { fontWeight: '800', color: C.text },

    bankRow: {
      borderTopWidth: 1,
      borderTopColor: C.border,
      paddingTop: 14,
      paddingBottom: 6,
      marginTop: 4,
    },
    bankRowTop: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    bankRowName: { fontSize: 14.5, fontWeight: '800', color: C.text },
    bankBadge: { backgroundColor: C.primarySoft, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
    bankBadgeText: { fontSize: 11, fontWeight: '800', color: BRAND_BLUE },
    bankLinkUrl: {
      fontSize: 12.5,
      color: isDark ? '#60A5FA' : BRAND_BLUE,
      fontWeight: '600',
      marginTop: 6,
      textDecorationLine: 'underline',
    },
    bankMeta: { fontSize: 11.5, color: C.textLight, marginTop: 6 },
    bankActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
    chipBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: C.bgTertiary,
      borderWidth: 1,
      borderColor: C.border,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
    },
    chipBtnOutline: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: 'transparent',
      borderWidth: 1,
      borderColor: C.border,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
    },
    chipBtnText: { fontSize: 12, fontWeight: '700', color: BRAND_BLUE },

    formSectionHeading: {
      fontSize: 15,
      fontWeight: '800',
      color: C.text,
      marginLeft: 2,
    },
    linkConfigCard: {
      backgroundColor: C.card,
      borderRadius: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: C.border,
    },
    linkConfigTitle: { fontSize: 15, fontWeight: '700', color: C.text },
    linkConfigDesc: { fontSize: 12.5, color: C.textMid, marginTop: 6, marginBottom: 12, lineHeight: 18 },

    inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    input: {
      backgroundColor: C.bgTertiary,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      paddingHorizontal: 14,
      paddingVertical: 11,
      fontSize: 13.5,
      color: C.text,
    },
    testBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: C.primarySoft,
      borderWidth: 1,
      borderColor: BRAND_BLUE,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: 10,
    },
    testBtnText: { fontSize: 12.5, fontWeight: '700', color: BRAND_BLUE },
    inlineErrorText: { fontSize: 11.5, color: C.error, fontWeight: '600', marginTop: 6 },

    saveLinksRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 },
    saveLinksBtn: { paddingHorizontal: 28, paddingVertical: 13, borderRadius: 12, marginTop: 4 },

    modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.65)', justifyContent: 'center', padding: 16 },
    modalCard: {
      backgroundColor: C.card,
      borderRadius: 16,
      padding: 20,
      borderWidth: 1,
      borderColor: C.border,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.28,
      shadowRadius: 24,
      elevation: 8,
    },
    modalHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
    modalHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
    modalIconBox: {
      width: 40,
      height: 40,
      borderRadius: 10,
      backgroundColor: C.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalTitle: { fontSize: 16.5, fontWeight: '800', color: C.text, flexShrink: 1 },
    modalCloseBtn: { padding: 6, borderRadius: 8 },

    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 10,
      borderWidth: 1,
      marginBottom: 14,
    },
    bannerText: { fontSize: 13, fontWeight: '600', flex: 1 },

    fieldLabel: { fontSize: 13, fontWeight: '700', color: C.text, marginBottom: 6 },
    fieldLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 6 },
    fetchingText: { fontSize: 11.5, color: C.textLight },
    fieldPlaceholder: {
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bgTertiary,
      marginBottom: 4,
    },
    fieldPlaceholderText: { fontSize: 13, color: C.textLight },
    retryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: C.error,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 6,
    },
    retryBtnText: { fontSize: 12, fontWeight: '700', color: '#fff' },

    selectField: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: C.bgTertiary,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      paddingHorizontal: 14,
      paddingVertical: 13,
      marginBottom: 4,
    },
    selectFieldText: { fontSize: 14, color: C.text, flex: 1, marginRight: 8 },

    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 22 },
    modalCancelBtn: {
      paddingHorizontal: 18,
      paddingVertical: 11,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bgTertiary,
    },
    modalCancelText: { fontSize: 13.5, fontWeight: '700', color: C.text },
    modalSubmitBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: BRAND_BLUE,
      paddingHorizontal: 22,
      paddingVertical: 11,
      borderRadius: 10,
    },
    modalSubmitText: { fontSize: 13.5, fontWeight: '700', color: '#fff' },

    pickerOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.65)', justifyContent: 'center', padding: 20 },
    pickerSheet: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      padding: 16,
      maxHeight: '75%',
    },
    pickerHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    pickerTitle: { fontSize: 15.5, fontWeight: '800', color: C.text },
    pickerOption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 11,
      paddingHorizontal: 8,
      borderRadius: 8,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
    },
    pickerOptionText: { fontSize: 13.5 },
    pickerConfiguredTag: {
      fontSize: 11,
      fontWeight: '700',
      color: C.success,
      marginTop: 2,
    },
  });
