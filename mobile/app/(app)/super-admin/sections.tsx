import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Switch, ActivityIndicator, Alert, RefreshControl, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { Icon } from '../../../components/Icon';
import { colors } from '../../../theme/colors';
import { spacing } from '../../../theme/spacing';
import apiClient from '../../../services/api';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';

interface SectionItem {
  id: string;
  label: string;
  desc?: string;
  icon?: string;
  color?: string;
}

interface Section {
  id?: string;
  key?: string;
  section_key?: string;
  title: string;
  subtitle?: string;
  is_active: boolean;
  content?: any;
  items?: SectionItem[];
  updated_at?: string;
}

const ITEM_ICONS = ['phone-portrait', 'flash', 'card', 'business', 'wallet', 'school', 'document-text', 'people', 'cash', 'home', 'calendar', 'shield', 'ribbon', 'stats-chart'];
const ITEM_COLORS = ['#27ae60', '#2980b9', '#f39c12', '#8e44ad', '#3498db', '#008A60', '#DC2626', '#F59E0B'];

export default function ManageSectionsScreen() {
  useTranslation(); // subscribe to language changes
  const { colors } = useTheme();
  const router = useRouter();
  const [sections, setSections] = useState<Section[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Edit Section Modal
  const [modalVisible, setModalVisible] = useState(false);
  const [activeSection, setActiveSection] = useState<Section | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [sectionKey, setSectionKey] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Item designer — website ManageSections parity
  const [designerItems, setDesignerItems] = useState<SectionItem[]>([]);
  const [itemForm, setItemForm] = useState<SectionItem | null>(null);

  // Company Footer Branding Settings
  const [companyName, setCompanyName] = useState('GharKaPaisa');
  const [companyPhone, setCompanyPhone] = useState('+91 8087179438');
  const [companyEmail, setCompanyEmail] = useState('support@gharkapaisa.in');
  const [savingSettings, setSavingSettings] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const [sectionsRes, settingsRes] = await Promise.allSettled([
        apiClient.get('/cms/all'),
        apiClient.get('/settings'),
      ]);

      if (sectionsRes.status === 'fulfilled') {
        const raw = sectionsRes.value.data?.data || (Array.isArray(sectionsRes.value.data) ? sectionsRes.value.data : []);
        setSections(Array.isArray(raw) ? raw : []);
      }

      if (settingsRes.status === 'fulfilled') {
        const s = settingsRes.value.data?.data || settingsRes.value.data || {};
        if (s.company_name) setCompanyName(s.company_name);
        if (s.company_phone) setCompanyPhone(s.company_phone);
        if (s.company_email) setCompanyEmail(s.company_email);
      }
    } catch (err: any) {
      console.warn('Failed to load CMS sections:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openEditModal = (s: Section) => {
    setActiveSection(s);
    setTitle(s.title || '');
    setSubtitle(s.subtitle || '');
    setSectionKey(s.key || s.section_key || '');
    setIsActive(s.is_active ?? true);
    const rawItems = s.items || s.content?.items || [];
    setDesignerItems(Array.isArray(rawItems) ? rawItems.map((it: any, i: number) => ({
      id: it.id || `item_${i}`,
      label: it.label || it.title || '',
      desc: it.desc || it.description || '',
      icon: it.icon || 'flash',
      color: it.color || '#008A60',
    })) : []);
    setItemForm(null);
    setModalVisible(true);
  };

  const handleSaveSection = async () => {
    if (!title.trim()) {
      Alert.alert(i18n.t('app_app_super_admin_sections.alert_validation_error','Validation Error'), i18n.t('app_app_super_admin_sections.alertmsg_section_title_is_required','Section title is required.'));
      return;
    }

    setSaving(true);
    try {
      const key = sectionKey || activeSection?.key || activeSection?.section_key;
      await apiClient.put(`/cms/sections/${key}`, {
        title: title.trim(),
        subtitle: subtitle.trim() || null,
        is_active: isActive,
        items: designerItems,
      });

      Alert.alert(i18n.t('app_app_super_admin_sections.alert_updated','Updated ✓'), i18n.t('app_app_super_admin_sections.alertmsg_layout_section_updated_success','Layout section updated successfully.'));
      setModalVisible(false);
      loadData();
    } catch (err: any) {
      Alert.alert('Update Failed', err.response?.data?.message || err.message || 'Could not update section.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSectionActive = async (s: Section) => {
    const key = s.key || s.section_key;
    if (!key) return;

    const newStatus = !s.is_active;
    setSections((prev) =>
      prev.map((item) => ((item.key || item.section_key) === key ? { ...item, is_active: newStatus } : item))
    );

    try {
      await apiClient.put(`/cms/sections/${key}`, { is_active: newStatus });
    } catch (err) {
      Alert.alert(i18n.t('app_app_super_admin_sections.alert_error','Error'), i18n.t('app_app_super_admin_sections.alertmsg_failed_to_toggle_section_statu','Failed to toggle section status'));
      loadData();
    }
  };

  const handleSaveBranding = async () => {
    setSavingSettings(true);
    try {
      await Promise.all([
        apiClient.post('/settings', { key: 'company_name', value: companyName.trim() }),
        apiClient.post('/settings', { key: 'company_phone', value: companyPhone.trim() }),
        apiClient.post('/settings', { key: 'company_email', value: companyEmail.trim() }),
      ]);
      Alert.alert(i18n.t('app_app_super_admin_sections.alert_saved','Saved ✓'), i18n.t('app_app_super_admin_sections.alertmsg_company_branding_settings_upda','Company branding settings updated.'));
    } catch (err: any) {
      Alert.alert('Failed', err.response?.data?.message || 'Failed to save branding.');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Icon name="arrow-left" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={styles.headerTextCol}>
          <Text style={styles.headerTitle}>{i18n.t('sections.manage_sections','Manage Sections')} </Text>
          <Text style={styles.headerSub}>{i18n.t('sections.homepage_layout_sections_visibility_branding','Homepage layout sections, visibility & branding')} </Text>
        </View>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} colors={['#008A60']} />}
      >
        {loading && !refreshing ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={'#008A60'} />
            <Text style={styles.subtleText}>{i18n.t('sections.loading_layout_sections','Loading layout sections...')} </Text>
          </View>
        ) : (
          <>
            {/* Sections List */}
            <Text style={styles.sectionHeading}>Homepage Sections ({sections.length})</Text>
            {sections.length === 0 ? (
              <View style={styles.centerContainer}>
                <Icon name="layers" size={42} color="#64748B" />
                <Text style={styles.emptyTitle}>{i18n.t('sections.no_sections_configured','No Sections Configured')} </Text>
              </View>
            ) : (
              sections.map((item, idx) => {
                const sKey = item.key || item.section_key || `section_${idx}`;
                return (
                  <View key={sKey} style={styles.sectionCard}>
                    <View style={styles.sectionTop}>
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={styles.itemTitle}>{item.title}</Text>
                        <Text style={styles.itemKey}>Key: {sKey}</Text>
                      </View>
                      <Switch
                        value={item.is_active}
                        onValueChange={() => handleToggleSectionActive(item)}
                        trackColor={{ false: '#334155', true: '#008A60' }}
                      />
                    </View>

                    <View style={styles.sectionFooter}>
                      <View
                        style={[
                          styles.statusBadge,
                          { backgroundColor: item.is_active ? '#065F4630' : '#334155' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            { color: item.is_active ? colors.success : colors.textLight },
                          ]}
                        >
                          {item.is_active ? 'VISIBLE' : 'HIDDEN'}
                        </Text>
                      </View>

                      <TouchableOpacity style={styles.editBtn} onPress={() => openEditModal(item)}>
                        <Icon name="edit" size={14} color="#38BDF8" />
                        <Text style={styles.editBtnText}>{i18n.t('sections.edit_section','Edit Section')} </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}

            {/* Global Company Branding */}
            <View style={styles.brandingCard}>
              <Text style={styles.brandingTitle}>{i18n.t('sections.global_company_branding','Global Company Branding')} </Text>
              <Text style={styles.subtleText}>
                Controls official contact coordinates and company name displayed in portal footers.
              </Text>

              <Text style={styles.inputLabel}>{i18n.t('sections.company_legal_brand_name','Company Legal / Brand Name')} </Text>
              <TextInput
                style={styles.textInput}
                value={companyName}
                onChangeText={setCompanyName}
              />

              <Text style={styles.inputLabel}>{i18n.t('sections.support_helpline_phone','Support Helpline Phone')} </Text>
              <TextInput
                style={styles.textInput}
                value={companyPhone}
                onChangeText={setCompanyPhone}
                keyboardType="phone-pad"
              />

              <Text style={styles.inputLabel}>{i18n.t('sections.support_contact_email','Support Contact Email')} </Text>
              <TextInput
                style={styles.textInput}
                value={companyEmail}
                onChangeText={setCompanyEmail}
                keyboardType="email-address"
              />

              <TouchableOpacity
                style={[styles.saveBrandingBtn, savingSettings && { opacity: 0.7 }]}
                onPress={handleSaveBranding}
                disabled={savingSettings}
              >
                {savingSettings ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Icon name="check" size={16} color="#fff" />
                    <Text style={styles.saveBrandingText}>{i18n.t('sections.update_company_branding','Update Company Branding')} </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>

      {/* EDIT MODAL */}
      <Modal visible={modalVisible} transparent animationType="fade" onRequestClose={() => setModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('sections.edit_section','Edit Section')} </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Icon name="x" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>{i18n.t('sections.section_key_identifier','Section Key (Identifier)')} </Text>
            <TextInput
              style={[styles.textInput, { backgroundColor: '#0F172A80', color: colors.textLight }]}
              value={sectionKey}
              editable={false}
            />

            <Text style={styles.inputLabel}>{i18n.t('sections.display_title','Display Title *')} </Text>
            <TextInput
              style={styles.textInput}
              value={title}
              onChangeText={setTitle}
            />

            <Text style={styles.inputLabel}>Subtitle</Text>
            <TextInput
              style={styles.textInput}
              value={subtitle}
              onChangeText={setSubtitle}
              placeholder="Section subtitle..."
              placeholderTextColor={colors.textLight}
            />

            <View style={styles.toggleRow}>
              <Text style={styles.toggleLabel}>{i18n.t('sections.display_on_homepage','Display on Homepage')} </Text>
              <Switch
                value={isActive}
                onValueChange={setIsActive}
                trackColor={{ false: '#334155', true: '#008A60' }}
              />
            </View>

            {/* Items Designer — website parity */}
            <View style={{ marginTop: 14, borderTopWidth: 1, borderTopColor: '#334155', paddingTop: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#fff' }}>Section Items ({designerItems.length})</Text>
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#008A60', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
                  onPress={() => setItemForm({ id: `item_${Date.now()}`, label: '', desc: '', icon: 'flash', color: '#008A60' })}
                >
                  <Icon name="plus" size={13} color="#fff" />
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>Add Item</Text>
                </TouchableOpacity>
              </View>

              {designerItems.map((it, i) => (
                <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#0F172A', borderRadius: 8, borderWidth: 1, borderColor: '#334155', padding: 10, marginBottom: 6 }}>
                  <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: `${it.color || '#008A60'}20`, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={(it.icon || 'flash') as any} size={15} color={it.color || '#008A60'} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>{it.label}</Text>
                    {!!it.desc && <Text style={{ fontSize: 10, color: colors.textLight }} numberOfLines={1}>{it.desc}</Text>}
                  </View>
                  <TouchableOpacity onPress={() => setDesignerItems(designerItems.filter((_, j) => j !== i))} style={{ padding: 6 }}>
                    <Icon name="trash" size={15} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              ))}

              {designerItems.length === 0 && (
                <Text style={{ fontSize: 11, color: colors.textLight, marginBottom: 8 }}>No items — add quick-action buttons shown inside this section.</Text>
              )}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setModalVisible(false)}>
                <Text style={styles.modalCancelText}>{i18n.t('sections.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, saving && { opacity: 0.7 }]}
                onPress={handleSaveSection}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalSubmitText}>{i18n.t('sections.save_changes','Save Changes')} </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ITEM ADD/EDIT SUB-MODAL */}
      <Modal visible={!!itemForm} transparent animationType="fade" onRequestClose={() => setItemForm(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Section Item</Text>
              <TouchableOpacity onPress={() => setItemForm(null)}>
                <Icon name="x" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>Label *</Text>
            <TextInput style={styles.textInput} value={itemForm?.label || ''} onChangeText={(t) => setItemForm({ ...itemForm!, label: t })} placeholder="e.g. To Mobile" placeholderTextColor={colors.textLight} />

            <Text style={styles.inputLabel}>Description</Text>
            <TextInput style={styles.textInput} value={itemForm?.desc || ''} onChangeText={(t) => setItemForm({ ...itemForm!, desc: t })} placeholder="Short description" placeholderTextColor={colors.textLight} />

            <Text style={styles.inputLabel}>Icon</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {ITEM_ICONS.map((ic) => (
                <TouchableOpacity
                  key={ic}
                  style={{ width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: itemForm?.icon === ic ? '#008A60' : '#0F172A', borderWidth: 1, borderColor: itemForm?.icon === ic ? '#008A60' : '#334155' }}
                  onPress={() => setItemForm({ ...itemForm!, icon: ic })}
                >
                  <Icon name={ic as any} size={16} color={itemForm?.icon === ic ? '#fff' : colors.textLight} />
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.inputLabel}>Color</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              {ITEM_COLORS.map((c) => (
                <TouchableOpacity
                  key={c}
                  style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: c, borderWidth: itemForm?.color === c ? 2 : 0, borderColor: '#fff' }}
                  onPress={() => setItemForm({ ...itemForm!, color: c })}
                />
              ))}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setItemForm(null)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={() => {
                  if (!itemForm?.label.trim()) return Alert.alert('Label required', 'Enter an item label.');
                  const exists = designerItems.some((it) => it.id === itemForm.id);
                  setDesignerItems(exists ? designerItems.map((it) => (it.id === itemForm.id ? itemForm : it)) : [...designerItems, itemForm]);
                  setItemForm(null);
                }}
              >
                <Text style={styles.modalSubmitText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: '#1E293B',
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  backBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#334155',
    marginRight: spacing.sm,
  },
  headerTextCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  headerSub: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  container: {
    flex: 1,
  },
  contentContainer: {
    padding: spacing.md,
    paddingBottom: 40,
  },
  centerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  subtleText: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
    lineHeight: 18,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
    marginTop: 10,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: spacing.sm,
  },
  sectionCard: {
    backgroundColor: '#1E293B',
    borderRadius: 8,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 10,
  },
  sectionTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  itemKey: {
    fontSize: 11,
    color: colors.textMid,
    marginTop: 2,
    fontFamily: 'monospace',
  },
  sectionFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: '#334155',
  },
  statusBadge: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0284C720',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  editBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#38BDF8',
  },
  brandingCard: {
    backgroundColor: '#1E293B',
    borderRadius: 8,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#334155',
    marginTop: spacing.lg,
    marginBottom: spacing.xl,
  },
  brandingTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.border,
    marginTop: 12,
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    padding: 10,
    color: '#FFFFFF',
    fontSize: 13,
  },
  saveBrandingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#008A60',
    borderRadius: 8,
    paddingVertical: 12,
    marginTop: spacing.lg,
  },
  saveBrandingText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  modalCard: {
    backgroundColor: '#1E293B',
    borderRadius: 8,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: '#334155',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#334155',
  },
  toggleLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: spacing.lg,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#334155',
  },
  modalCancelText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalSubmitBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#008A60',
  },
  modalSubmitText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
