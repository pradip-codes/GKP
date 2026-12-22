import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Modal,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../contexts/ThemeContext';
import apiClient from '../../../services/api';
import * as ImagePicker from 'expo-image-picker';
import { resolveMediaUrl } from '../../../services/messenger.service';

// ─────────────────────────────────────────────────────────────────────────────
// Super Admin palette — mirrors the website Super Admin Contest Manager page
// (frontend/src/modules/super-admin/contests/ManageContests.jsx). The web page
// uses a light surface (#FFFFFF / #F8FAFC) with the teal accent
// (#0F766E → #0D9488) for the primary button and active filter tab, plus the
// per-status badge colors (ACTIVE #10B981, UPCOMING #F59E0B, else #64748B).
// ─────────────────────────────────────────────────────────────────────────────
const getSAColors = (isDark: boolean) => ({
  bg: isDark ? '#0A0F0D' : '#F5F8F7',
  card: isDark ? '#0F1A17' : '#FFFFFF',
  text: isDark ? '#F1F5F9' : '#0F172A',
  textMid: isDark ? '#CBD5E1' : '#334155',
  textLight: isDark ? '#94A3B8' : '#64748B',
  border: isDark ? '#1E293B' : '#E2E8F0',
  borderLight: isDark ? '#334155' : '#F1F5F9',
  teal: '#0D9488',
  tealDark: '#0F766E',
  tealSoft: isDark ? 'rgba(13,148,136,0.18)' : '#CCFBF1',
  tealBorder: isDark ? '#0F766E' : '#99F6E4',
  statusActive: '#10B981',
  statusUpcoming: '#F59E0B',
  statusOther: '#64748B',
  danger: '#EF4444',
  dangerSoft: 'rgba(239,68,68,0.10)',
  dangerBorder: 'rgba(239,68,68,0.30)',
  editBg: isDark ? '#334155' : '#F1F5F9',
  fieldBg: isDark ? '#0B1310' : '#F8FAFC',
  overlay: 'rgba(2,6,23,0.6)',
  bannerBg: '#0F172A',
});

type SAColors = ReturnType<typeof getSAColors>;

interface BannerAsset {
  uri: string;
  fileName?: string | null;
  mimeType?: string;
}

const DEFAULT_IMAGE =
  'https://images.unsplash.com/photo-1559526324-4b87b5e36e44?auto=format&fit=crop&w=1200&q=80';

// Website ManageContests default departments; extended with the departments employees actually have.
const DEFAULT_DEPARTMENTS = ['Sales & Support', 'Credit Cards', 'Personal Loans', 'Business Loans', 'Insurance', 'Operations', 'HR'];

const STATUS_TABS = ['ALL', 'ACTIVE', 'UPCOMING', 'COMPLETED', 'DRAFT'];
const STATUS_OPTIONS = ['ACTIVE', 'UPCOMING', 'COMPLETED', 'DRAFT'];

const todayStr = () => new Date().toISOString().split('T')[0];
const futureStr = () =>
  new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

export default function SuperAdminContestsScreen() {
  const { isDark } = useTheme();
  const C = useMemo(() => getSAColors(isDark), [isDark]);
  const styles = useMemo(() => createStyles(C), [C]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [contests, setContests] = useState<any[]>([]);
  const [statusTab, setStatusTab] = useState('ALL');

  // Toast
  const [toast, setToast] = useState<{ show: boolean; type: 'success' | 'error'; msg: string }>({
    show: false,
    type: 'success',
    msg: '',
  });
  const showToast = useCallback((type: 'success' | 'error', msg: string) => {
    setToast({ show: true, type, msg });
    setTimeout(() => setToast((t) => ({ ...t, show: false })), 2600);
  }, []);

  // Create / Edit modal state — website parity fields
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [title, setTitle] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState(DEFAULT_IMAGE);
  const [banner, setBanner] = useState<BannerAsset | null>(null);
  const [targetValue, setTargetValue] = useState('50');
  const [targetUnit, setTargetUnit] = useState('Approved Applications');
  const [rewardValue, setRewardValue] = useState('5000');
  const [status, setStatus] = useState('ACTIVE');
  const [startDate, setStartDate] = useState(todayStr());
  const [endDate, setEndDate] = useState(futureStr());
  // Preserved-but-not-exposed fields (match website defaults)
  const [contestType, setContestType] = useState('credit_card');
  const [departmentId, setDepartmentId] = useState('Credit Cards');
  const [eligibleEmployees, setEligibleEmployees] = useState('All eligible employees');
  // Bank & department targeting — empty list means "all"
  const [targetDepartments, setTargetDepartments] = useState<string[]>([]);
  const [targetBanks, setTargetBanks] = useState<string[]>([]);
  const [banksList, setBanksList] = useState<{ id: string; name: string }[]>([]);
  const [departmentsList, setDepartmentsList] = useState<string[]>(DEFAULT_DEPARTMENTS);

  useEffect(() => {
    (async () => {
      const [banksRes, empRes] = await Promise.all([
        apiClient.get('/banks', { params: { limit: 1000 } }).catch(() => ({ data: {} as any })),
        apiClient.get('/employees', { params: { limit: 500, lite: true } }).catch(() => ({ data: {} as any })),
      ]);
      const rawBanks = banksRes.data?.data || banksRes.data?.banks || [];
      if (Array.isArray(rawBanks)) {
        setBanksList(rawBanks.filter((b: any) => b && b.id && b.name).map((b: any) => ({ id: String(b.id), name: b.name })));
      }
      const rawEmps = empRes.data?.data || [];
      if (Array.isArray(rawEmps)) {
        const set = new Set(DEFAULT_DEPARTMENTS);
        rawEmps.forEach((e: any) => {
          const d = String(e?.department || '').trim();
          if (d) set.add(d);
        });
        setDepartmentsList(Array.from(set));
      }
    })();
  }, []);

  const toggleIn = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const fetchContests = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/contests');
      const body = res.data;
      const list = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : [];
      setContests(list);
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Failed to load contests');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchContests();
  }, [fetchContests]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchContests();
  };

  const filteredContests = contests.filter(
    (c) => statusTab === 'ALL' || (c.status || 'ACTIVE').toUpperCase() === statusTab
  );

  const openCreateModal = () => {
    setEditingId(null);
    setTitle('');
    setShortDescription('');
    setDescription('');
    setImageUrl(DEFAULT_IMAGE);
    setBanner(null);
    setTargetValue('50');
    setTargetUnit('Approved Applications');
    setRewardValue('5000');
    setStatus('ACTIVE');
    setStartDate(todayStr());
    setEndDate(futureStr());
    setContestType('credit_card');
    setDepartmentId('Credit Cards');
    setEligibleEmployees('All eligible employees');
    setTargetDepartments([]);
    setTargetBanks([]);
    setModalVisible(true);
  };

  const openEditModal = (c: any) => {
    setEditingId(c.id);
    setTitle(c.title || '');
    setShortDescription(c.short_description || '');
    setDescription(c.description || '');
    setImageUrl(c.image_url || '');
    setBanner(null);
    setTargetValue(String(c.target_value ?? 50));
    setTargetUnit(c.target_unit || 'Approved Applications');
    setRewardValue(String(c.reward_value ?? 5000));
    setStatus((c.status || 'ACTIVE').toUpperCase());
    setStartDate(c.start_date ? String(c.start_date).slice(0, 10) : todayStr());
    setEndDate(c.end_date ? String(c.end_date).slice(0, 10) : futureStr());
    setContestType(c.contest_type || 'credit_card');
    setDepartmentId(c.department_id || 'Credit Cards');
    setEligibleEmployees(c.eligible_employees || 'All eligible employees');
    setTargetDepartments(Array.isArray(c.target_departments) ? c.target_departments.map(String) : []);
    setTargetBanks(Array.isArray(c.target_banks) ? c.target_banks.map(String) : []);
    setModalVisible(true);
  };

  const pickBannerImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Photo library access is needed to select a contest banner.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
      allowsEditing: false,
    });
    if (!res.canceled && res.assets?.[0]) {
      const asset = res.assets[0];
      setBanner({
        uri: asset.uri,
        fileName: asset.fileName || `contest_${Date.now()}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
      });
    }
  };

  const handleSave = async () => {
    if (!title.trim()) {
      showToast('error', 'Please enter the contest title');
      return;
    }
    if (!targetValue.trim()) {
      showToast('error', 'Target value is required');
      return;
    }
    if (!rewardValue.trim()) {
      showToast('error', 'Reward value is required');
      return;
    }

    try {
      setSubmitting(true);
      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('short_description', shortDescription.trim());
      formData.append('description', description.trim());
      formData.append('image_url', imageUrl.trim() || DEFAULT_IMAGE);
      formData.append('contest_type', contestType);
      formData.append('target_value', String(parseFloat(targetValue) || 0));
      formData.append('target_unit', targetUnit.trim() || 'Approved Applications');
      formData.append('reward_type', 'Fixed Cash Reward');
      formData.append('reward_value', String(parseFloat(rewardValue) || 0));
      formData.append('start_date', startDate);
      formData.append('end_date', endDate);
      formData.append('department_id', departmentId);
      formData.append('eligible_employees', eligibleEmployees);
      formData.append('status', status);
      // Arrays as JSON, like the website form
      formData.append('target_departments', JSON.stringify(targetDepartments));
      formData.append('target_banks', JSON.stringify(targetBanks));

      if (banner) {
        formData.append('banner', {
          uri: banner.uri,
          name: banner.fileName || 'banner.jpg',
          type: banner.mimeType || 'image/jpeg',
        } as any);
      }

      const config = { headers: { 'Content-Type': 'multipart/form-data' } };
      if (editingId) {
        await apiClient.put(`/contests/${editingId}`, formData, config);
      } else {
        await apiClient.post('/contests', formData, config);
      }

      setModalVisible(false);
      showToast('success', editingId ? 'Contest updated successfully' : 'Contest created successfully');
      fetchContests();
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || err.message || 'Could not save contest');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (id: any) => {
    Alert.alert('Delete Contest', 'Are you sure you want to delete this contest?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiClient.delete(`/contests/${id}`);
            showToast('success', 'Contest deleted');
            fetchContests();
          } catch (err: any) {
            showToast('error', err?.response?.data?.message || 'Failed to delete contest');
          }
        },
      },
    ]);
  };

  const fmtDate = (d: any) => (d ? new Date(d).toLocaleDateString('en-IN') : '—');
  const statusBadgeColor = (s: string) => {
    const up = (s || 'ACTIVE').toUpperCase();
    if (up === 'ACTIVE') return C.statusActive;
    if (up === 'UPCOMING') return C.statusUpcoming;
    return C.statusOther;
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right', 'bottom']}>
      {/* Toast */}
      {toast.show && (
        <View
          style={[
            styles.toast,
            {
              backgroundColor: toast.type === 'success' ? C.tealSoft : C.dangerSoft,
              borderColor: toast.type === 'success' ? C.teal : C.danger,
            },
          ]}
        >
          <Ionicons
            name={toast.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
            size={18}
            color={toast.type === 'success' ? C.teal : C.danger}
          />
          <Text style={[styles.toastText, { color: toast.type === 'success' ? C.tealDark : C.danger }]}>
            {toast.msg}
          </Text>
        </View>
      )}

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[C.teal]} tintColor={C.teal} />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <Text style={styles.headerEmoji}>🏆</Text>
            <Text style={styles.headerTitle}>Employee Contest Management</Text>
          </View>
          <Text style={styles.headerSubtitle}>
            Create and manage contests, targets, and rewards for sales employees.
          </Text>

          <TouchableOpacity style={styles.primaryBtn} onPress={openCreateModal} activeOpacity={0.85}>
            <Ionicons name="add" size={18} color="#fff" />
            <Text style={styles.primaryBtnText}>Create New Contest</Text>
          </TouchableOpacity>
        </View>

        {/* Filter tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabRow}
          style={styles.tabScroll}
        >
          {STATUS_TABS.map((t) => {
            const active = statusTab === t;
            return (
              <TouchableOpacity
                key={t}
                style={[styles.tab, active && styles.tabActive]}
                onPress={() => setStatusTab(t)}
                activeOpacity={0.85}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Contests list */}
        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={C.teal} />
            <Text style={styles.subtleText}>Loading contests...</Text>
          </View>
        ) : filteredContests.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="trophy" size={48} color={C.textLight} style={{ opacity: 0.3 }} />
            <Text style={styles.emptyTitle}>No contests found</Text>
            <Text style={styles.emptyText}>
              Tap "Create New Contest" to add your first employee contest.
            </Text>
          </View>
        ) : (
          filteredContests.map((c) => {
            const st = (c.status || 'ACTIVE').toUpperCase();
            return (
              <View key={c.id} style={styles.card}>
                {/* Banner header image */}
                <View style={styles.cardBanner}>
                  <Image
                    source={{ uri: resolveMediaUrl(c.image_url) || DEFAULT_IMAGE }}
                    style={styles.cardBannerImg}
                    resizeMode="cover"
                  />
                  <View style={[styles.statusPill, { backgroundColor: statusBadgeColor(st) }]}>
                    <Text style={styles.statusPillText}>{st}</Text>
                  </View>
                </View>

                {/* Body */}
                <View style={styles.cardBody}>
                  <Text style={styles.cardTitle}>{c.title}</Text>
                  <Text style={styles.cardDesc} numberOfLines={3}>
                    {c.short_description || c.description}
                  </Text>

                  <View style={styles.metaBox}>
                    <Text style={styles.metaLine}>
                      <Text style={styles.metaStrong}>Target: </Text>
                      {c.target_value} {c.target_unit || 'Applications'}
                    </Text>
                    <Text style={styles.metaLine}>
                      <Text style={styles.metaStrong}>Reward: </Text>₹
                      {Number(c.reward_value || 0).toLocaleString('en-IN')}
                    </Text>
                    <Text style={styles.metaLine}>
                      <Text style={styles.metaStrong}>Dates: </Text>
                      {fmtDate(c.start_date)} - {fmtDate(c.end_date)}
                    </Text>
                  </View>

                  {/* Target department & bank badges */}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                    {(Array.isArray(c.target_departments) && c.target_departments.length > 0
                      ? c.target_departments.map((d: string) => `Dept: ${d}`)
                      : ['All Departments']
                    ).map((label: string) => (
                      <View key={label} style={[styles.targetBadge, { backgroundColor: 'rgba(37,99,235,0.10)', borderColor: 'rgba(37,99,235,0.30)' }]}>
                        <Text style={[styles.targetBadgeText, { color: '#2563EB' }]}>{label}</Text>
                      </View>
                    ))}
                    {(Array.isArray(c.target_banks) && c.target_banks.length > 0
                      ? (Array.isArray(c.target_bank_names) && c.target_bank_names.length > 0
                          ? c.target_bank_names.map((b: string) => `Bank: ${b}`)
                          : [`Bank: ${c.target_banks.length} Bank(s)`])
                      : ['All Banks']
                    ).map((label: string) => (
                      <View key={label} style={[styles.targetBadge, { backgroundColor: 'rgba(5,150,105,0.10)', borderColor: 'rgba(5,150,105,0.30)' }]}>
                        <Text style={[styles.targetBadgeText, { color: '#059669' }]}>{label}</Text>
                      </View>
                    ))}
                  </View>

                  {/* Actions */}
                  <View style={styles.cardActions}>
                    <TouchableOpacity style={styles.editBtn} onPress={() => openEditModal(c)} activeOpacity={0.85}>
                      <Ionicons name="pencil" size={15} color={C.text} />
                      <Text style={styles.editBtnText}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.deleteBtn}
                      onPress={() => handleDelete(c.id)}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="trash" size={16} color={C.danger} />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* ── Create / Edit Contest Modal ── */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>
                {editingId ? 'Edit Contest' : 'Create New Employee Contest'}
              </Text>
              <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {/* Title */}
              <Text style={styles.fieldLabel}>Contest Title *</Text>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Credit Card Champions"
                placeholderTextColor={C.textLight}
              />

              {/* Short subtitle */}
              <Text style={styles.fieldLabel}>Short Subtitle / Promo Text</Text>
              <TextInput
                style={styles.input}
                value={shortDescription}
                onChangeText={setShortDescription}
                placeholder="e.g. Achieve target and win ₹5,000 cash reward"
                placeholderTextColor={C.textLight}
              />

              {/* Description */}
              <Text style={styles.fieldLabel}>Detailed Contest Description & Rules</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={description}
                onChangeText={setDescription}
                placeholder="Describe contest eligibility and application counting rules..."
                placeholderTextColor={C.textLight}
                multiline
                numberOfLines={3}
              />

              {/* Banner image */}
              <Text style={styles.fieldLabel}>
                Contest Banner / Poster Image (shown full size, uncropped)
              </Text>
              <TouchableOpacity style={styles.imagePickBtn} onPress={pickBannerImage} activeOpacity={0.85}>
                <Ionicons name="image" size={16} color={C.teal} />
                <Text style={styles.imagePickText}>{banner ? 'Change Image' : 'Choose Image'}</Text>
              </TouchableOpacity>
              <TextInput
                style={styles.input}
                value={imageUrl}
                onChangeText={setImageUrl}
                placeholder="Or enter image URL"
                placeholderTextColor={C.textLight}
                autoCapitalize="none"
              />
              {(banner?.uri || imageUrl) && (
                <View style={styles.previewBox}>
                  <Image source={{ uri: banner?.uri || resolveMediaUrl(imageUrl) || DEFAULT_IMAGE }} style={styles.previewImg} resizeMode="contain" />
                </View>
              )}

              {/* Target departments */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={styles.fieldLabel}>
                  Target Departments ({targetDepartments.length === 0 ? 'All Departments' : `${targetDepartments.length} selected`})
                </Text>
                {targetDepartments.length > 0 && (
                  <TouchableOpacity onPress={() => setTargetDepartments([])}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2563EB', marginTop: 12 }}>Clear</Text>
                  </TouchableOpacity>
                )}
              </View>
              <View style={styles.chipWrap}>
                <TouchableOpacity
                  style={[styles.targetChip, targetDepartments.length === 0 && { backgroundColor: '#2563EB', borderColor: '#2563EB' }]}
                  onPress={() => setTargetDepartments([])}
                >
                  <Text style={[styles.targetChipText, targetDepartments.length === 0 && { color: '#FFFFFF' }]}>All Departments</Text>
                </TouchableOpacity>
                {departmentsList.map((dept) => {
                  const on = targetDepartments.includes(dept);
                  return (
                    <TouchableOpacity
                      key={dept}
                      style={[styles.targetChip, on && { backgroundColor: 'rgba(37,99,235,0.12)', borderColor: '#2563EB' }]}
                      onPress={() => setTargetDepartments((prev) => toggleIn(prev, dept))}
                    >
                      <Text style={[styles.targetChipText, on && { color: '#2563EB' }]}>{on ? '✓ ' : ''}{dept}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Target banks */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={styles.fieldLabel}>
                  Target Banks ({targetBanks.length === 0 ? 'All Banks' : `${targetBanks.length} selected`})
                </Text>
                {targetBanks.length > 0 && (
                  <TouchableOpacity onPress={() => setTargetBanks([])}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#059669', marginTop: 12 }}>Clear</Text>
                  </TouchableOpacity>
                )}
              </View>
              <View style={styles.chipWrap}>
                <TouchableOpacity
                  style={[styles.targetChip, targetBanks.length === 0 && { backgroundColor: '#059669', borderColor: '#059669' }]}
                  onPress={() => setTargetBanks([])}
                >
                  <Text style={[styles.targetChipText, targetBanks.length === 0 && { color: '#FFFFFF' }]}>All Banks</Text>
                </TouchableOpacity>
                {banksList.map((bank) => {
                  const on = targetBanks.includes(bank.id);
                  return (
                    <TouchableOpacity
                      key={bank.id}
                      style={[styles.targetChip, on && { backgroundColor: 'rgba(5,150,105,0.12)', borderColor: '#059669' }]}
                      onPress={() => setTargetBanks((prev) => toggleIn(prev, bank.id))}
                    >
                      <Text style={[styles.targetChipText, on && { color: '#059669' }]}>{on ? '✓ ' : ''}{bank.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={{ fontSize: 11, color: C.textLight, marginTop: 6 }}>
                Only employees in the selected departments / assigned to the selected banks see this contest; progress counts only those banks.
              </Text>

              {/* Target & reward */}
              <View style={styles.gridRow}>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>Target Value *</Text>
                  <TextInput
                    style={styles.input}
                    value={targetValue}
                    onChangeText={setTargetValue}
                    keyboardType="numeric"
                    placeholder="50"
                    placeholderTextColor={C.textLight}
                  />
                </View>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>Target Unit</Text>
                  <TextInput
                    style={styles.input}
                    value={targetUnit}
                    onChangeText={setTargetUnit}
                    placeholder="Approved Applications"
                    placeholderTextColor={C.textLight}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Reward Value (₹) *</Text>
              <TextInput
                style={styles.input}
                value={rewardValue}
                onChangeText={setRewardValue}
                keyboardType="numeric"
                placeholder="5000"
                placeholderTextColor={C.textLight}
              />

              <Text style={styles.fieldLabel}>Status</Text>
              <View style={styles.chipRow}>
                {STATUS_OPTIONS.map((s) => {
                  const active = status === s;
                  return (
                    <TouchableOpacity
                      key={s}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setStatus(s)}
                      activeOpacity={0.85}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{s}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Dates */}
              <View style={styles.gridRow}>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>Start Date *</Text>
                  <TextInput
                    style={styles.input}
                    value={startDate}
                    onChangeText={setStartDate}
                    placeholder="2025-01-01"
                    placeholderTextColor={C.textLight}
                    autoCapitalize="none"
                  />
                </View>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>End Date *</Text>
                  <TextInput
                    style={styles.input}
                    value={endDate}
                    onChangeText={setEndDate}
                    placeholder="2025-12-31"
                    placeholderTextColor={C.textLight}
                    autoCapitalize="none"
                  />
                </View>
              </View>
            </ScrollView>

            {/* Footer actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setModalVisible(false)}
                disabled={submitting}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.submitBtn} onPress={handleSave} disabled={submitting}>
                {submitting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>{editingId ? 'Update Contest' : 'Create Contest'}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ── Styles (built from the Super Admin palette + teal accent) ────────────────
const createStyles = (C: SAColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: C.bg },
    container: { flex: 1 },
    contentContainer: { padding: 16, paddingBottom: 48 },

    toast: {
      position: 'absolute', top: 12, left: 16, right: 16, zIndex: 1000,
      flexDirection: 'row', alignItems: 'center', gap: 10,
      paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1,
      shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 6,
    },
    toastText: { fontSize: 13, fontWeight: '700', flex: 1 },

    header: { marginBottom: 18 },
    headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    headerEmoji: { fontSize: 21 },
    headerTitle: { fontSize: 21, fontWeight: '900', color: C.text, flexShrink: 1 },
    headerSubtitle: { fontSize: 13.5, color: C.textLight, marginTop: 6, lineHeight: 19 },

    primaryBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      backgroundColor: C.teal, paddingHorizontal: 18, paddingVertical: 13, borderRadius: 12, marginTop: 14,
      shadowColor: C.tealDark, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 10, elevation: 3,
    },
    primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },

    tabScroll: { marginBottom: 16 },
    tabRow: { gap: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.border },
    tab: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10 },
    tabActive: { backgroundColor: C.teal },
    tabText: { fontSize: 13, fontWeight: '600', color: C.textLight },
    tabTextActive: { color: '#fff', fontWeight: '800' },

    loadingBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 44, gap: 10 },
    subtleText: { fontSize: 13, color: C.textLight },

    emptyBox: {
      alignItems: 'center', justifyContent: 'center', paddingVertical: 56, paddingHorizontal: 20,
      backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border,
    },
    emptyTitle: { fontSize: 16, fontWeight: '700', color: C.text, marginTop: 12 },
    emptyText: { fontSize: 13, color: C.textLight, marginTop: 6, textAlign: 'center', lineHeight: 19 },

    card: {
      backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border,
      overflow: 'hidden', marginBottom: 20,
      shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
    },
    cardBanner: { width: '100%', height: 140, backgroundColor: C.bannerBg, position: 'relative' },
    cardBannerImg: { width: '100%', height: '100%' },
    statusPill: {
      position: 'absolute', top: 10, right: 10, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 12,
    },
    statusPillText: { color: '#fff', fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },

    cardBody: { padding: 16 },
    cardTitle: { fontSize: 16, fontWeight: '800', color: C.text },
    cardDesc: { fontSize: 12.5, color: C.textLight, marginTop: 6, lineHeight: 18 },
    metaBox: { marginTop: 12, gap: 6 },
    metaLine: { fontSize: 12.5, color: C.textMid },
    metaStrong: { fontWeight: '800', color: C.text },

    cardActions: {
      flexDirection: 'row', gap: 8, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 12, marginTop: 14,
    },
    editBtn: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
      paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: C.border, backgroundColor: C.editBg,
    },
    editBtnText: { fontSize: 12.5, fontWeight: '700', color: C.text },
    deleteBtn: {
      paddingVertical: 9, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1,
      borderColor: C.dangerBorder, backgroundColor: C.dangerSoft, alignItems: 'center', justifyContent: 'center',
    },

    modalBackdrop: { flex: 1, backgroundColor: C.overlay, justifyContent: 'center', padding: 16 },
    modalCard: {
      backgroundColor: C.card, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: C.border,
      maxHeight: '88%',
      shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.3, shadowRadius: 24, elevation: 8,
    },
    modalHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
    modalTitle: { fontSize: 18, fontWeight: '900', color: C.text, flex: 1, marginRight: 8 },
    modalCloseBtn: { padding: 6, borderRadius: 8 },
    modalScroll: { marginTop: 6 },

    fieldLabel: { fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 5, marginTop: 12 },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    targetChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: C.border, backgroundColor: C.fieldBg },
    targetChipText: { fontSize: 11.5, fontWeight: '700', color: C.text },
    targetBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, borderWidth: 1 },
    targetBadgeText: { fontSize: 10.5, fontWeight: '800' },
    input: {
      backgroundColor: C.fieldBg, borderRadius: 10, borderWidth: 1, borderColor: C.border,
      paddingHorizontal: 12, paddingVertical: 11, fontSize: 13, color: C.text,
    },
    textArea: { minHeight: 82, textAlignVertical: 'top' },

    imagePickBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'flex-start',
      paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: C.tealBorder,
      backgroundColor: C.tealSoft, marginBottom: 8,
    },
    imagePickText: { fontSize: 13, fontWeight: '700', color: C.tealDark },
    previewBox: {
      marginTop: 8, width: '100%', height: 120, borderRadius: 10, overflow: 'hidden',
      borderWidth: 1, borderColor: C.border,
    },
    previewImg: { width: '100%', height: '100%' },

    gridRow: { flexDirection: 'row', gap: 12 },
    gridCol: { flex: 1 },

    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
    chip: {
      paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, borderWidth: 1,
      borderColor: C.border, backgroundColor: C.fieldBg,
    },
    chipActive: { backgroundColor: C.teal, borderColor: C.teal },
    chipText: { fontSize: 12, fontWeight: '700', color: C.textMid },
    chipTextActive: { color: '#fff' },

    modalActions: { flexDirection: 'row', gap: 10, marginTop: 18 },
    cancelBtn: {
      paddingVertical: 13, paddingHorizontal: 20, borderRadius: 10, borderWidth: 1,
      borderColor: C.border, backgroundColor: C.fieldBg, alignItems: 'center', justifyContent: 'center',
    },
    cancelBtnText: { fontSize: 14, fontWeight: '700', color: C.text },
    submitBtn: {
      flex: 1, paddingVertical: 13, borderRadius: 10, backgroundColor: C.teal,
      alignItems: 'center', justifyContent: 'center',
    },
    submitBtnText: { fontSize: 14, fontWeight: '800', color: '#fff' },
  });
