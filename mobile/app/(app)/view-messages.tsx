import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { colors as lightColors, darkColors } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import { useTranslation } from 'react-i18next';

interface AuditUser {
  id: string;
  full_name?: string;
  name?: string;
  role?: string;
  partner_code?: string;
  employee_code?: string;
  mobile?: string;
  email?: string;
}

interface AuditConversation {
  id: string;
  title?: string;
  name?: string;
  other_user_name?: string;
  participant_name?: string;
  last_message?: string;
  last_message_text?: string;
  last_message_at?: string;
  updated_at?: string;
  type?: string;
}

interface AuditMessage {
  id: string;
  sender_id?: string;
  sender_name?: string;
  content?: string;
  message?: string;
  text?: string;
  message_type?: string;
  created_at?: string;
}

export default function ViewMessagesScreen() {
  useTranslation();
  const router = useRouter();
  const { isDark, colors: themeC } = useTheme();
  const styles = React.useMemo(() => createStyles(isDark), [isDark]);

  // Step 1: Search & select account
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<AuditUser[]>([]);
  const [searching, setSearching] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Step 2: Audited user's conversations
  const [selectedUser, setSelectedUser] = useState<AuditUser | null>(null);
  const [conversations, setConversations] = useState<AuditConversation[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [convSearch, setConvSearch] = useState('');

  // Step 3: Read-only message thread
  const [activeConv, setActiveConv] = useState<AuditConversation | null>(null);
  const [messages, setMessages] = useState<AuditMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const searchAccounts = useCallback(async (queryText: string, isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setSearching(true);
      const res = await apiClient.get('/messenger/admin/search-users', {
        params: { query: queryText },
      });
      const list = res.data?.data || [];
      setSearchResults(Array.isArray(list) ? list : []);
    } catch (err) {
      console.error('Failed to search accounts for audit:', err);
    } finally {
      setSearching(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    searchAccounts('');
  }, [searchAccounts]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, convSearch, selectedUser, pageSize]);

  const loadConversations = useCallback(async (userId: string) => {
    try {
      setLoadingConvs(true);
      const res = await apiClient.get('/messenger/admin/conversations', {
        params: { target_user_id: userId },
      });
      const list = res.data?.data || [];
      const sorted = (Array.isArray(list) ? list : []).sort((a: any, b: any) => {
        const tA = new Date(a.last_message_at || a.updated_at || 0).getTime();
        const tB = new Date(b.last_message_at || b.updated_at || 0).getTime();
        return tB - tA;
      });
      setConversations(sorted);
    } catch (err: any) {
      console.error('Failed to load audit conversations:', err);
      Alert.alert('Error', err?.response?.data?.message || 'Failed to load conversations');
      setConversations([]);
    } finally {
      setLoadingConvs(false);
    }
  }, []);

  const loadMessages = useCallback(async (conv: AuditConversation, userId: string) => {
    try {
      setLoadingMsgs(true);
      setActiveConv(conv);
      const res = await apiClient.get(`/messenger/admin/messages/${conv.id}`, {
        params: { target_user_id: userId, limit: 50, offset: 0 },
      });
      const list = res.data?.data || [];
      setMessages(Array.isArray(list) ? list : []);
    } catch (err: any) {
      console.error('Failed to load audit messages:', err);
      Alert.alert('Error', err?.response?.data?.message || 'Failed to load messages');
      setMessages([]);
    } finally {
      setLoadingMsgs(false);
    }
  }, []);

  const handleSelectUser = (user: AuditUser) => {
    setSelectedUser(user);
    setActiveConv(null);
    setMessages([]);
    setConvSearch('');
    loadConversations(user.id);
  };

  const handleBack = () => {
    if (activeConv) {
      setActiveConv(null);
      setMessages([]);
    } else if (selectedUser) {
      setSelectedUser(null);
      setConversations([]);
    } else {
      router.back();
    }
  };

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

  const filteredConvs = conversations.filter((c) => {
    if (!convSearch.trim()) return true;
    const q = convSearch.toLowerCase();
    return (
      String(c.title || c.name || c.other_user_name || c.participant_name || '').toLowerCase().includes(q) ||
      String(c.last_message || c.last_message_text || '').toLowerCase().includes(q)
    );
  });

  const usersPaged = paginate(searchResults);
  const convsPaged = paginate(filteredConvs);

  const selectedCode =
    selectedUser?.partner_code ||
    selectedUser?.employee_code ||
    selectedUser?.role ||
    '';

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={handleBack} style={styles.backBtn}>
            <Icon name="chevron-left" size={24} color={themeC.text} />
          </TouchableOpacity>
          <View style={styles.shieldIcon}>
            <Icon name="shield" size={18} color="#EF4444" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Super Admin Messenger Audit</Text>
            <Text style={styles.subtitle}>
              {activeConv
                ? activeConv.title || activeConv.other_user_name || 'Conversation Thread'
                : selectedUser
                ? `Auditing ${selectedUser.full_name || selectedUser.name || 'Account'}`
                : 'Inspect past conversations in read-only mode'}
            </Text>
          </View>
          {selectedUser && (
            <TouchableOpacity
              style={styles.switchBtn}
              onPress={() => {
                setSelectedUser(null);
                setActiveConv(null);
                setConversations([]);
                setMessages([]);
              }}
            >
              <Text style={styles.switchBtnText}>Switch</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Read-Only Audit Banner */}
        {selectedUser && (
          <View style={styles.auditBanner}>
            <Icon name="lock" size={13} color="#DC2626" />
            <Text style={styles.auditBannerText} numberOfLines={2}>
              READ-ONLY AUDIT MODE: Viewing {selectedUser.full_name || selectedUser.name} ({selectedCode}) • Cannot Send or Modify
            </Text>
          </View>
        )}

        {/* VIEW 1: Account Search & Selection */}
        {!selectedUser ? (
          <ScrollView
            style={styles.flex1}
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => searchAccounts(searchQuery, true)}
                tintColor={'#008A60'}
              />
            }
          >
            <Text style={styles.sectionTitle}>Search & Select Account to Audit</Text>

            <View style={styles.searchRow}>
              <Icon name="search" size={16} color={themeC.textLight} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search by name, phone, email, partner or emp code..."
                placeholderTextColor={themeC.textLight}
                value={searchQuery}
                onChangeText={(txt) => {
                  setSearchQuery(txt);
                  searchAccounts(txt);
                }}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    setSearchQuery('');
                    searchAccounts('');
                  }}
                >
                  <Icon name="x" size={16} color={themeC.textLight} />
                </TouchableOpacity>
              )}
            </View>

            {searching ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={'#008A60'} />
                <Text style={styles.loadingText}>Searching accounts...</Text>
              </View>
            ) : usersPaged.items.length === 0 ? (
              <View style={styles.emptyBox}>
                <Icon name="users" size={38} color={themeC.textLight} />
                <Text style={styles.emptyTitle}>No accounts found</Text>
                <Text style={styles.emptySub}>Type a name, partner code, or phone number above.</Text>
              </View>
            ) : (
              <>
                {usersPaged.items.map((u: AuditUser) => {
                  const displayName = u.full_name || u.name || 'User';
                  const userCode =
                    u.partner_code ||
                    u.employee_code ||
                    `USR-${String(u.id || '').slice(0, 6).toUpperCase()}`;
                  return (
                    <TouchableOpacity
                      key={u.id}
                      style={styles.userCard}
                      onPress={() => handleSelectUser(u)}
                      activeOpacity={0.75}
                    >
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{displayName.charAt(0).toUpperCase()}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.userTopRow}>
                          <Text style={styles.userName} numberOfLines={1}>{displayName}</Text>
                          {!!u.role && (
                            <View style={styles.roleBadge}>
                              <Text style={styles.roleBadgeText}>{u.role}</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.userCode}>{userCode}</Text>
                        <Text style={styles.userMeta} numberOfLines={1}>
                          {[u.mobile, u.email].filter(Boolean).join(' · ') || 'No contact info'}
                        </Text>
                      </View>
                      <View style={styles.viewBtn}>
                        <Text style={styles.viewBtnText}>Inspect</Text>
                        <Icon name="chevron-right" size={14} color={'#008A60'} />
                      </View>
                    </TouchableOpacity>
                  );
                })}
                {renderPagination(usersPaged.total, usersPaged.totalPages, usersPaged.safePage)}
              </>
            )}
          </ScrollView>
        ) : !activeConv ? (
          /* VIEW 2: Target User's Conversations */
          <ScrollView
            style={styles.flex1}
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              <RefreshControl
                refreshing={loadingConvs}
                onRefresh={() => loadConversations(selectedUser.id)}
                tintColor={'#008A60'}
              />
            }
          >
            <View style={styles.searchRow}>
              <Icon name="search" size={16} color={themeC.textLight} />
              <TextInput
                style={styles.searchInput}
                placeholder="Filter conversations..."
                placeholderTextColor={themeC.textLight}
                value={convSearch}
                onChangeText={setConvSearch}
              />
              {convSearch.length > 0 && (
                <TouchableOpacity onPress={() => setConvSearch('')}>
                  <Icon name="x" size={16} color={themeC.textLight} />
                </TouchableOpacity>
              )}
            </View>

            {loadingConvs ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={'#008A60'} />
                <Text style={styles.loadingText}>Loading conversations...</Text>
              </View>
            ) : convsPaged.items.length === 0 ? (
              <View style={styles.emptyBox}>
                <Icon name="message-square" size={38} color={themeC.textLight} />
                <Text style={styles.emptyTitle}>No conversations found</Text>
                <Text style={styles.emptySub}>This account has no recorded messenger threads.</Text>
              </View>
            ) : (
              <>
                {convsPaged.items.map((c: AuditConversation) => {
                  const convName =
                    c.title || c.name || c.other_user_name || c.participant_name || 'Conversation';
                  const lastMsg = c.last_message || c.last_message_text || 'No messages yet';
                  const ts = c.last_message_at || c.updated_at;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={styles.convCard}
                      onPress={() => loadMessages(c, selectedUser.id)}
                      activeOpacity={0.75}
                    >
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{convName.charAt(0).toUpperCase()}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.convHeaderRow}>
                          <Text style={styles.userName} numberOfLines={1}>{convName}</Text>
                          {!!ts && (
                            <Text style={styles.convTime}>{new Date(ts).toLocaleDateString('en-IN')}</Text>
                          )}
                        </View>
                        <Text style={styles.userMeta} numberOfLines={2}>{lastMsg}</Text>
                      </View>
                      <Icon name="chevron-right" size={18} color={'#008A60'} />
                    </TouchableOpacity>
                  );
                })}
                {renderPagination(convsPaged.total, convsPaged.totalPages, convsPaged.safePage)}
              </>
            )}
          </ScrollView>
        ) : (
          /* VIEW 3: Read-Only Message Thread */
          <View style={styles.flex1}>
            <ScrollView
              style={styles.flex1}
              contentContainerStyle={styles.threadContent}
              refreshControl={
                <RefreshControl
                  refreshing={loadingMsgs}
                  onRefresh={() => loadMessages(activeConv, selectedUser.id)}
                  tintColor={'#008A60'}
                />
              }
            >
              {loadingMsgs ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator size="large" color={'#008A60'} />
                  <Text style={styles.loadingText}>Loading messages...</Text>
                </View>
              ) : messages.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Icon name="message-circle" size={38} color={themeC.textLight} />
                  <Text style={styles.emptyTitle}>No messages in this thread</Text>
                </View>
              ) : (
                messages.map((m, idx) => {
                  const isTargetSender = String(m.sender_id || '') === String(selectedUser.id);
                  const body = m.content || m.message || m.text || `[${m.message_type || 'Attachment'}]`;
                  return (
                    <View
                      key={String(m.id || idx)}
                      style={[
                        styles.msgBubble,
                        isTargetSender ? styles.msgBubbleRight : styles.msgBubbleLeft,
                      ]}
                    >
                      {!isTargetSender && !!m.sender_name && (
                        <Text style={styles.msgSender}>{m.sender_name}</Text>
                      )}
                      <Text style={[styles.msgText, isTargetSender && { color: '#FFFFFF' }]}>{body}</Text>
                      {!!m.created_at && (
                        <Text style={[styles.msgTime, isTargetSender && { color: 'rgba(255,255,255,0.75)' }]}>
                          {new Date(m.created_at).toLocaleString('en-IN')}
                        </Text>
                      )}
                    </View>
                  );
                })
              )}
            </ScrollView>

            <View style={styles.readOnlyFooter}>
              <Icon name="lock" size={14} color={themeC.textLight} />
              <Text style={styles.readOnlyFooterText}>
                Read-Only Audit Mode — Sending & editing disabled
              </Text>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const createStyles = (isDark: boolean) => {
  const C = isDark ? darkColors : lightColors;
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: C.bg },
    container: { flex: 1, backgroundColor: C.bg },
    flex1: { flex: 1 },
    scrollContent: { padding: spacing.md, paddingBottom: 48 },
    threadContent: { padding: spacing.md, paddingBottom: 24, gap: 10 },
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
    shieldIcon: {
      width: 34,
      height: 34,
      borderRadius: 8,
      backgroundColor: '#EF444418',
      borderWidth: 1,
      borderColor: '#EF444440',
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: { fontSize: 17, fontWeight: '800', color: C.text },
    subtitle: { fontSize: 11.5, color: C.textMid, marginTop: 1 },
    switchBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: '#008A6018',
      borderWidth: 1,
      borderColor: '#008A6040',
    },
    switchBtnText: { fontSize: 12, fontWeight: '700', color: '#008A60' },
    auditBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: isDark ? '#7F1D1D40' : '#FEF2F2',
      borderBottomWidth: 1,
      borderBottomColor: isDark ? '#991B1B' : '#FCA5A5',
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
    },
    auditBannerText: {
      flex: 1,
      fontSize: 11.5,
      fontWeight: '700',
      color: isDark ? '#FCA5A5' : '#991B1B',
    },
    sectionTitle: { fontSize: 15, fontWeight: '800', color: C.text, marginBottom: 10 },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 8,
      marginBottom: 12,
    },
    searchInput: { flex: 1, fontSize: 13.5, color: C.text, padding: 0 },
    centerBox: { paddingVertical: 60, alignItems: 'center', justifyContent: 'center' },
    loadingText: { marginTop: 10, fontSize: 13, color: C.textMid },
    emptyBox: {
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      padding: 36,
      alignItems: 'center',
    },
    emptyTitle: { fontSize: 15, fontWeight: '700', color: C.text, marginTop: 10 },
    emptySub: { fontSize: 12, color: C.textMid, textAlign: 'center', marginTop: 4 },
    userCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      padding: 12,
      marginBottom: 10,
      gap: 12,
    },
    convCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      padding: 12,
      marginBottom: 10,
      gap: 12,
    },
    avatar: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: '#008A6018',
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { fontSize: 16, fontWeight: '800', color: '#008A60' },
    userTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    userName: { fontSize: 14.5, fontWeight: '800', color: C.text, flexShrink: 1 },
    roleBadge: {
      backgroundColor: C.bgTertiary,
      borderRadius: 6,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    roleBadgeText: { fontSize: 10, fontWeight: '800', color: C.textMid, textTransform: 'uppercase' },
    userCode: { fontSize: 12, fontWeight: '700', color: '#D97706', marginTop: 2 },
    userMeta: { fontSize: 12, color: C.textMid, marginTop: 2 },
    viewBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: '#008A6015',
      borderWidth: 1,
      borderColor: '#008A6040',
    },
    viewBtnText: { fontSize: 12, fontWeight: '700', color: '#008A60' },
    convHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    convTime: { fontSize: 11, color: C.textLight },
    msgBubble: {
      maxWidth: '82%',
      borderRadius: 8,
      padding: 10,
    },
    msgBubbleLeft: {
      alignSelf: 'flex-start',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
    },
    msgBubbleRight: {
      alignSelf: 'flex-end',
      backgroundColor: '#008A60',
    },
    msgSender: { fontSize: 11, fontWeight: '800', color: '#008A60', marginBottom: 3 },
    msgText: { fontSize: 13.5, color: C.text, lineHeight: 19 },
    msgTime: { fontSize: 10, color: C.textLight, marginTop: 4, alignSelf: 'flex-end' },
    readOnlyFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 12,
      backgroundColor: C.card,
      borderTopWidth: 1,
      borderTopColor: C.border,
    },
    readOnlyFooterText: { fontSize: 12, fontWeight: '600', color: C.textMid },
    paginationBox: {
      marginTop: 6,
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
    limitPillActive: { backgroundColor: '#008A60', borderColor: '#008A60' },
    limitPillText: { fontSize: 12, fontWeight: '700', color: C.textMid },
    limitPillTextActive: { color: '#FFFFFF' },
    pageNavRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    pageBtn: { backgroundColor: '#008A60', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
    pageBtnDisabled: { opacity: 0.45 },
    pageBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
    pageInfo: { fontSize: 12, fontWeight: '600', color: C.textMid },
  });
};
