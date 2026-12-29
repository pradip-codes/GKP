import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform, RefreshControl, Image, Alert, Modal, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import type { ThemeColors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import { Card } from '../../components/Card';
import {
  getConversations,
  getContacts,
  startDirectChat,
  createGroupChat,
  getMessages,
  sendMessage,
  sendMessageWithAttachment,
  uploadAttachment,
  markRead,
  togglePinConversation,
  maskSensitiveData,
  resolveMediaUrl,
  editMessage,
  deleteMessage,
  getGroupMembers,
  addGroupMembers,
  removeGroupMember,
  getAdminAccounts,
  getAdminAssignments,
  assignMessengers,
  removeMessengerAssignment,
  MessengerConversation,
  MessengerContact,
  MessengerMessage,
  MessengerParticipant,
  MessengerAdminAccount,
  MessengerAssignment,
} from '../../services/messenger.service';
import { startCall } from '../../components/CallManager';

import { AppState } from 'react-native';
import { getMessengerSocket } from '../../services/messengerSocket';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

type ConvTab = 'ALL' | 'EMPLOYEES' | 'PARTNERS' | 'GROUPS' | 'UNREAD';

/** Website-parity sub-filter chips (Super Admin Messenger) */
const FILTER_TABS: { key: ConvTab; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'EMPLOYEES', label: 'Employees' },
  { key: 'PARTNERS', label: 'Partners' },
  { key: 'GROUPS', label: 'Groups' },
  { key: 'UNREAD', label: 'Unread' },
];

/** Website Super Admin Messenger palette (blue accent on slate) */
const getSAColors = (isDark: boolean, panel: ThemeColors) => ({
  bg: panel.bg,
  card: panel.card,
  text: isDark ? '#F1F5F9' : '#0F172A',
  textMid: isDark ? '#94A3B8' : '#64748B',
  textLight: isDark ? '#64748B' : '#94A3B8',
  border: panel.border,
  borderLight: isDark ? panel.border : '#F1F5F9',
  accent: isDark ? panel.primaryDark : panel.primary,
  accentDark: panel.primaryDark,
  accentText: isDark ? panel.primary : panel.primaryDark,
  accentSoft: panel.primarySoft,
  accentBorder: panel.primary + '55',
  dark: '#0F172A',
  darkMid: '#1E293B',
  selected: panel.primarySoft,
  muted: isDark ? panel.bgSecondary : '#F1F5F9',
  inputBg: isDark ? panel.bg : '#F8FAFC',
  online: '#22C55E',
  offline: '#94A3B8',
  danger: '#EF4444',
  dangerDark: '#DC2626',
  dangerSoft: isDark ? 'rgba(239,68,68,0.16)' : '#FEF2F2',
  dangerBorder: isDark ? 'rgba(239,68,68,0.4)' : '#FCA5A5',
  placeholder: isDark ? '#64748B' : '#94A3B8',
});

type SAColors = ReturnType<typeof getSAColors>;

const CONV_TYPE_META: Record<string, { color: string; icon: string }> = {
  DIRECT: { color: '#0EA5E9', icon: 'person' },
  GROUP: { color: '#008A60', icon: 'people' },
  APPLICATION: { color: '#F59E0B', icon: 'document-text' },
  DEPARTMENT: { color: '#8B5CF6', icon: 'people' },
};

/** Website-parity account code: partner_code → employee_code → USR-XXXXXX */
function accountCode(acc?: { partner_code?: string; employee_code?: string; id?: string } | null): string {
  if (!acc) return '';
  return acc.partner_code || acc.employee_code || (acc.id ? `USR-${acc.id.slice(0, 6).toUpperCase()}` : '');
}

/** Port of the website's getUserStatusText — online if active within 3 minutes and not logged out */
function getUserStatus(userObj?: MessengerParticipant | null): { text: string; isOnline: boolean } {
  if (!userObj) return { text: 'Offline', isOnline: false };
  const lastActive = userObj.last_active_at ? new Date(userObj.last_active_at).getTime() : null;
  const lastLogout = userObj.last_logout_at ? new Date(userObj.last_logout_at).getTime() : null;
  const lastLogin = userObj.last_login ? new Date(userObj.last_login).getTime() : null;
  const now = Date.now();
  const isRecentlyActive = Boolean(lastActive && now - lastActive <= 180000);
  const isLoggedOut = Boolean(lastLogout && lastActive && lastLogout >= lastActive);
  if (isRecentlyActive && !isLoggedOut) return { text: 'Online', isOnline: true };

  const lastSeenTs = (lastLogout && (!lastActive || lastLogout >= lastActive)) ? lastLogout : (lastActive || lastLogin);
  if (!lastSeenTs) return { text: 'Offline', isOnline: false };
  const seenDate = new Date(lastSeenTs);
  if (isNaN(seenDate.getTime())) return { text: 'Offline', isOnline: false };

  const diffMs = Math.max(0, now - seenDate.getTime());
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  let timeStr = '';
  if (diffMins < 1) timeStr = 'just now';
  else if (diffMins < 60) timeStr = `${diffMins}m ago`;
  else if (diffHours < 24) timeStr = `${diffHours}h ago`;
  else if (diffDays === 1) {
    const hours = seenDate.getHours();
    const minutes = String(seenDate.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    timeStr = `yesterday at ${hours % 12 || 12}:${minutes} ${ampm}`;
  } else {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const hours = seenDate.getHours();
    const minutes = String(seenDate.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    timeStr = `${seenDate.getDate()} ${months[seenDate.getMonth()]} at ${hours % 12 || 12}:${minutes} ${ampm}`;
  }
  return { text: `Last seen ${timeStr}`, isOnline: false };
}

/** Website-style conversation subtitle */
function getConvStatus(conv: MessengerConversation): { text: string; isOnline: boolean } {
  if (conv.conversation_type === 'GROUP') {
    const count = conv.other_participants?.length || conv.participants?.length;
    return { text: count ? `${count + 1} members` : 'Group', isOnline: true };
  }
  if (conv.conversation_type === 'DEPARTMENT') {
    return { text: 'Department Channel', isOnline: true };
  }
  if (conv.conversation_type === 'APPLICATION') {
    return { text: `Application Channel${conv.application_number ? ` #${conv.application_number}` : ''}`, isOnline: true };
  }
  const target = conv.other_participants?.[0] || conv.other_user || conv.participants?.[0];
  return getUserStatus(target);
}

/** Website-style relative timestamp for the conversation list */
function formatConvTime(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function isSameDay(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const da = new Date(a);
  const db = new Date(b);
  return da.toDateString() === db.toDateString();
}

function dayLabel(dateStr: string): string {
  const d = new Date(dateStr);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function MessengerScreen() {
  const { isDark, colors: panelColors } = useTheme();
  const colors = React.useMemo<SAColors>(() => getSAColors(isDark, panelColors), [isDark, panelColors]);
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const { user } = useAuth();
  const isSuperAdmin = String(user?.role || '').toUpperCase() === 'SUPER_ADMIN';
  const [activeTab, setActiveTab] = useState<ConvTab>('ALL');
  const [conversations, setConversations] = useState<MessengerConversation[]>([]);
  const [activeConv, setActiveConv] = useState<MessengerConversation | null>(null);
  const [messages, setMessages] = useState<MessengerMessage[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<MessengerMessage | null>(null);
  const [emojiBarVisible, setEmojiBarVisible] = useState(false);
  const [editingMessage, setEditingMessage] = useState<MessengerMessage | null>(null);
  const [editText, setEditText] = useState('');
  const [selectedDocument, setSelectedDocument] = useState<{ uri: string; name: string; mimeType?: string } | null>(null);

  // Group members modal state
  const [membersModalVisible, setMembersModalVisible] = useState(false);
  const [groupMembers, setGroupMembers] = useState<any[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberContacts, setMemberContacts] = useState<MessengerContact[]>([]);
  const [selectedAddIds, setSelectedAddIds] = useState<string[]>([]);
  const [addingMembers, setAddingMembers] = useState(false);

  // New chat modal state
  const [newChatMode, setNewChatMode] = useState<'direct' | 'group'>('direct');
  const [groupName, setGroupName] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);

  // New Chat Modal State
  const [newChatModalVisible, setNewChatModalVisible] = useState(false);
  const [contacts, setContacts] = useState<MessengerContact[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [startingChat, setStartingChat] = useState(false);

  // Super Admin — Assign Messenger state
  const [showAssignPanel, setShowAssignPanel] = useState(false);
  const [accountsList, setAccountsList] = useState<MessengerAdminAccount[]>([]);
  const [existingAssignments, setExistingAssignments] = useState<MessengerAssignment[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedMessengerIds, setSelectedMessengerIds] = useState<string[]>([]);
  const [loadingAssignments, setLoadingAssignments] = useState(false);
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [accountPickerVisible, setAccountPickerVisible] = useState(false);

  const flatListRef = useRef<FlatList>(null);
  const activeConvRef = useRef<MessengerConversation | null>(null);

  useEffect(() => {
    activeConvRef.current = activeConv;
  }, [activeConv]);

  const fetchConvs = useCallback(async () => {
    try {
      // Website parity: fetch all conversations and filter client-side via chips
      const data = await getConversations('ALL', searchQuery);
      // Website parity: pinned first, then latest activity
      const sorted = [...data].sort((a, b) => {
        if (!!a.is_pinned !== !!b.is_pinned) return a.is_pinned ? -1 : 1;
        const ta = new Date(a.last_message_at || a.last_message?.created_at || a.updated_at || 0).getTime();
        const tb = new Date(b.last_message_at || b.last_message?.created_at || b.updated_at || 0).getTime();
        return tb - ta;
      });
      setConversations(sorted);
    } catch (e) {
      console.error('Error fetching conversations:', e);
    } finally {
      setLoadingConvs(false);
      setRefreshing(false);
    }
  }, [searchQuery]);

  useEffect(() => {
    fetchConvs();
  }, [fetchConvs]);

  // Website-parity sub-filter chips (All / Employees / Partners / Groups / Unread)
  const filteredConversations = React.useMemo(() => {
    if (activeTab === 'ALL') return conversations;
    return conversations.filter((conv) => {
      const targetUser =
        conv.other_participants?.find((p) => (p.user_id || p.id) !== user?.id) ||
        conv.other_participants?.[0];
      const role = String(targetUser?.role || (targetUser as any)?.participant_role || '').toUpperCase();
      if (activeTab === 'EMPLOYEES') {
        if (
          role !== 'EMPLOYEE' && role !== 'ADMIN' && role !== 'SUPER_ADMIN' &&
          !targetUser?.employee_code && conv.conversation_type !== 'GROUP'
        ) return false;
      } else if (activeTab === 'PARTNERS') {
        if (role !== 'PARTNER' && role !== 'CHANNEL_PARTNER' && !targetUser?.partner_code) return false;
      } else if (activeTab === 'GROUPS') {
        if (conv.conversation_type !== 'GROUP') return false;
      } else if (activeTab === 'UNREAD') {
        if (!((conv.unread_count || 0) > 0)) return false;
      }
      return true;
    });
  }, [conversations, activeTab, user?.id]);

  const totalUnread = React.useMemo(
    () => conversations.reduce((acc, c) => acc + (c.unread_count || 0), 0),
    [conversations]
  );

  // Socket event subscription
  useEffect(() => {
    let isMounted = true;

    const setupSocketListeners = async () => {
      const socket = await getMessengerSocket();
      if (!socket || !isMounted) return;

      const handleNewMessage = (data: { conversation_id: string; message: MessengerMessage }) => {
        if (!data || !data.conversation_id || !data.message) return;
        const { conversation_id, message } = data;

        // 1. If message belongs to active thread
        if (activeConvRef.current && activeConvRef.current.id === conversation_id) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === message.id)) {
              return prev;
            }
            return [...prev, message];
          });
          setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);

          if (String(message.sender_id).toLowerCase() !== String(user?.id).toLowerCase()) {
            markRead(conversation_id).catch(() => {});
          }
        }

        // 2. Incrementally update conversation list
        setConversations((prevConvs) => {
          const targetIndex = prevConvs.findIndex((c) => c.id === conversation_id);
          const isCurrentActive = activeConvRef.current?.id === conversation_id;
          const isOtherSender = String(message.sender_id).toLowerCase() !== String(user?.id).toLowerCase();

          if (targetIndex !== -1) {
            const targetConv = { ...prevConvs[targetIndex] };
            targetConv.last_message = {
              id: message.id,
              message_text: message.message_text,
              message_type: message.message_type,
              created_at: message.created_at,
              sender_name: message.sender_name,
            };
            targetConv.updated_at = message.created_at;
            targetConv.last_message_at = message.created_at;

            if (!isCurrentActive && isOtherSender) {
              targetConv.unread_count = (targetConv.unread_count || 0) + 1;
            }

            const updatedList = [...prevConvs];
            updatedList.splice(targetIndex, 1);
            const resorted = [targetConv, ...updatedList].sort((a, b) => {
              if (!!a.is_pinned !== !!b.is_pinned) return a.is_pinned ? -1 : 1;
              const ta = new Date(a.last_message_at || a.last_message?.created_at || a.updated_at || 0).getTime();
              const tb = new Date(b.last_message_at || b.last_message?.created_at || b.updated_at || 0).getTime();
              return tb - ta;
            });
            return resorted;
          } else {
            fetchConvs();
            return prevConvs;
          }
        });
      };

      const handleMessageRead = (data: { conversation_id: string; user_id: string }) => {
        if (!data || !data.conversation_id) return;
        if (String(data.user_id).toLowerCase() === String(user?.id).toLowerCase()) {
          setConversations((prevConvs) =>
            prevConvs.map((c) => (c.id === data.conversation_id ? { ...c, unread_count: 0 } : c))
          );
        }
      };

      const handleMessageEdited = (data: { conversation_id: string; message: MessengerMessage }) => {
        if (!data || !data.message) return;
        if (activeConvRef.current?.id === data.conversation_id) {
          setMessages((prev) =>
            prev.map((m) => (m.id === data.message.id ? { ...m, ...data.message } : m))
          );
        }
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id === data.conversation_id && c.last_message?.id === data.message.id) {
              return {
                ...c,
                last_message: {
                  ...c.last_message,
                  message_text: data.message.message_text,
                },
              };
            }
            return c;
          })
        );
      };

      const handleMessageDeleted = (data: { conversation_id: string; message_id: string }) => {
        if (!data || !data.message_id) return;
        if (activeConvRef.current?.id === data.conversation_id) {
          setMessages((prev) => prev.filter((m) => m.id !== data.message_id));
        }
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id === data.conversation_id && c.last_message?.id === data.message_id) {
              return {
                ...c,
                last_message: {
                  ...c.last_message,
                  message_text: 'Message deleted',
                },
              };
            }
            return c;
          })
        );
      };

      const handleTypingUpdate = (data: {
        conversation_id: string;
        user_id: string;
        user_name: string;
        is_typing: boolean;
      }) => {
        if (!data) return;
        if (
          activeConvRef.current?.id === data.conversation_id &&
          String(data.user_id).toLowerCase() !== String(user?.id).toLowerCase()
        ) {
          setTypingUser(data.is_typing ? data.user_name || 'Someone' : null);
        }
      };

      const handleReconnect = () => {
        fetchConvs();
        if (activeConvRef.current) {
          getMessages(activeConvRef.current.id)
            .then((msgs) => setMessages(msgs))
            .catch(() => {});
        }
      };

      socket.on('message:new', handleNewMessage);
      socket.on('message:read', handleMessageRead);
      socket.on('message:edited', handleMessageEdited);
      socket.on('message:deleted', handleMessageDeleted);
      socket.on('typing:update', handleTypingUpdate);
      socket.on('connect', handleReconnect);

      const appStateSub = AppState.addEventListener('change', (nextState) => {
        if (nextState === 'active') {
          fetchConvs();
          if (!socket.connected) {
            socket.connect();
          }
        }
      });

      return () => {
        appStateSub.remove();
        socket.off('message:new', handleNewMessage);
        socket.off('message:read', handleMessageRead);
        socket.off('message:edited', handleMessageEdited);
        socket.off('message:deleted', handleMessageDeleted);
        socket.off('typing:update', handleTypingUpdate);
        socket.off('connect', handleReconnect);
      };
    };

    let cleanupFn: (() => void) | undefined;
    setupSocketListeners().then((cleanup) => {
      cleanupFn = cleanup;
    });

    return () => {
      isMounted = false;
      if (cleanupFn) cleanupFn();
    };
  }, [user?.id, fetchConvs]);

  const openConversation = async (conv: MessengerConversation) => {
    setActiveConv(conv);
    setLoadingMsgs(true);
    try {
      const msgs = await getMessages(conv.id);
      setMessages(msgs);
      await markRead(conv.id);
      setConversations((prev) =>
        prev.map((c) => (c.id === conv.id ? { ...c, unread_count: 0 } : c))
      );
    } catch (e) {
      console.error('Failed to load messages:', e);
    } finally {
      setLoadingMsgs(false);
    }
  };

  const handleSend = async () => {
    if ((!inputText.trim() && !selectedImage && !selectedDocument) || !activeConv || sending) return;
    const textToSend = inputText.trim();
    const replyId = replyTo?.id;
    const imageUri = selectedImage;
    const doc = selectedDocument;
    setInputText('');
    setSelectedImage(null);
    setSelectedDocument(null);
    setReplyTo(null);
    setEmojiBarVisible(false);
    setSending(true);

    try {
      let sent;
      if (imageUri) {
        sent = await sendMessageWithAttachment(activeConv.id, imageUri, textToSend || undefined);
      } else if (doc) {
        const uploaded = await uploadAttachment(doc.uri, doc.name, doc.mimeType);
        sent = await sendMessage({
          conversation_id: activeConv.id,
          message_text: textToSend || undefined,
          message_type: doc.mimeType?.startsWith('image/') ? 'IMAGE' : 'DOCUMENT',
          reply_to_message_id: replyId,
          attachments: uploaded ? [uploaded] : [],
        });
      } else {
        sent = await sendMessage({
          conversation_id: activeConv.id,
          message_text: textToSend,
          message_type: 'TEXT',
          reply_to_message_id: replyId,
        });
      }
      if (sent) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === sent.id)) return prev;
          return [...prev, sent];
        });
        setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
      }
    } catch (e) {
      console.error('Failed to send message:', e);
      Alert.alert(i18n.t('app_app_messenger.alert_error','Error'), i18n.t('app_app_messenger.alertmsg_failed_to_send_message','Failed to send message'));
    } finally {
      setSending(false);
    }
  };

  const handleTogglePin = async (convId: string) => {
    try {
      const res = await togglePinConversation(convId);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, is_pinned: res.is_pinned } : c))
      );
      if (activeConv?.id === convId) {
        setActiveConv((prev) => (prev ? { ...prev, is_pinned: res.is_pinned } : prev));
      }
    } catch (err: any) {
      Alert.alert(i18n.t('app_app_messenger.alert_error','Error'), i18n.t('app_app_messenger.alertmsg_could_not_update_pin_status','Could not update pin status'));
    }
  };

  const openNewChatModal = async (mode: 'direct' | 'group' = 'direct') => {
    setNewChatMode(mode);
    setNewChatModalVisible(true);
    setLoadingContacts(true);
    try {
      const list = await getContacts(contactSearch);
      setContacts(list);
    } catch (err) {
      console.error('Failed to load contacts:', err);
    } finally {
      setLoadingContacts(false);
    }
  };

  const handleSearchContacts = async (query: string) => {
    setContactSearch(query);
    try {
      const list = await getContacts(query);
      setContacts(list);
    } catch (err) {
      console.error('Error searching contacts:', err);
    }
  };

  const handleSelectContact = async (contact: MessengerContact) => {
    try {
      setStartingChat(true);
      const conv = await startDirectChat(contact.id);
      setNewChatModalVisible(false);
      setContactSearch('');
      setNewChatMode('direct');
      setGroupName('');
      setSelectedMemberIds([]);
      await fetchConvs();
      if (conv) {
        openConversation(conv);
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to start chat with contact');
    } finally {
      setStartingChat(false);
    }
  };

  const toggleMemberSelection = (id: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCreateGroup = async () => {
    if (!groupName.trim() || selectedMemberIds.length === 0 || startingChat) return;
    try {
      setStartingChat(true);
      const conv = await createGroupChat({
        name: groupName.trim(),
        member_user_ids: selectedMemberIds,
      });
      setNewChatModalVisible(false);
      setContactSearch('');
      setNewChatMode('direct');
      setGroupName('');
      setSelectedMemberIds([]);
      await fetchConvs();
      if (conv) openConversation(conv);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to create group');
    } finally {
      setStartingChat(false);
    }
  };

  const pickImage = async () => {
    try {
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert(i18n.t('app_app_messenger.alert_permission_required','Permission Required'), i18n.t('app_app_messenger.alertmsg_please_grant_camera_roll_permi','Please grant camera roll permissions to upload photos'));
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setSelectedImage(result.assets[0].uri);
      }
    } catch (error) {
      console.error('Error picking image:', error);
      Alert.alert(i18n.t('app_app_messenger.alert_error','Error'), i18n.t('app_app_messenger.alertmsg_failed_to_pick_image','Failed to pick image'));
    }
  };

  const pickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        setSelectedDocument({
          uri: asset.uri,
          name: asset.name || `doc_${Date.now()}`,
          mimeType: asset.mimeType || undefined,
        });
        setSelectedImage(null);
      }
    } catch (error) {
      console.error('Error picking document:', error);
      Alert.alert(i18n.t('app_app_messenger.alert_error','Error'), i18n.t('app_app_messenger.alertmsg_failed_to_pick_document','Failed to pick document'));
    }
  };

  // ---- Message actions (long-press): reply / edit / delete ----
  const handleMessageLongPress = (item: MessengerMessage) => {
    const isMe = String(item.sender_id).toLowerCase() === String(user?.id).toLowerCase();
    const canEdit = isMe && item.message_type !== 'IMAGE' && !item.deleted_at;

    const buttons: any[] = [
      { text: 'Reply', onPress: () => setReplyTo(item) },
    ];
    if (canEdit) {
      buttons.push({
        text: 'Edit',
        onPress: () => {
          setEditingMessage(item);
          setEditText(item.message_text || '');
        },
      });
    }
    if (isMe && !item.deleted_at) {
      buttons.push({
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          Alert.alert(i18n.t('app_app_messenger.alert_delete_message','Delete Message'), i18n.t('app_app_messenger.alertmsg_delete_this_message_for_everyo','Delete this message for everyone?'), [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: async () => {
                try {
                  await deleteMessage(item.id);
                  setMessages((prev) => prev.map((m) => (m.id === item.id ? { ...m, deleted_at: new Date().toISOString(), message_text: '' } : m)));
                } catch (e) {
                  Alert.alert(i18n.t('app_app_messenger.alert_error','Error'), i18n.t('app_app_messenger.alertmsg_failed_to_delete_message','Failed to delete message'));
                }
              },
            },
          ]);
        },
      });
    }
    buttons.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert(item.sender_name || 'Message', undefined, buttons);
  };

  const handleSaveEdit = async () => {
    if (!editingMessage || !editText.trim()) return;
    try {
      const updated = await editMessage(editingMessage.id, editText.trim());
      setMessages((prev) => prev.map((m) => (m.id === editingMessage.id ? { ...m, ...updated, is_edited: true } : m)));
      setEditingMessage(null);
      setEditText('');
    } catch (e) {
      Alert.alert(i18n.t('app_app_messenger.alert_error','Error'), i18n.t('app_app_messenger.alertmsg_failed_to_edit_message','Failed to edit message'));
    }
  };

  // ---- Group members ----
  const openMembersModal = async () => {
    if (!activeConv || (activeConv.conversation_type !== 'GROUP' && activeConv.conversation_type !== 'DEPARTMENT')) return;
    setMembersModalVisible(true);
    setLoadingMembers(true);
    setSelectedAddIds([]);
    setMemberSearch('');
    try {
      const members = await getGroupMembers(activeConv.id);
      setGroupMembers(members);
    } catch (e) {
      console.error('Failed to load group members:', e);
    } finally {
      setLoadingMembers(false);
    }
  };

  const searchMemberContacts = async (q: string) => {
    setMemberSearch(q);
    try {
      const list = await getContacts(q);
      setMemberContacts(list);
    } catch (e) {
      console.error('Error searching contacts:', e);
    }
  };

  const handleAddMembers = async () => {
    if (!activeConv || selectedAddIds.length === 0) return;
    try {
      setAddingMembers(true);
      await addGroupMembers(activeConv.id, selectedAddIds);
      setSelectedAddIds([]);
      setMemberSearch('');
      setMemberContacts([]);
      const members = await getGroupMembers(activeConv.id);
      setGroupMembers(members);
      fetchConvs();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to add members');
    } finally {
      setAddingMembers(false);
    }
  };

  const handleRemoveMember = (userId: string) => {
    if (!activeConv) return;
    Alert.alert(i18n.t('app_app_messenger.alert_remove_member','Remove Member'), i18n.t('app_app_messenger.alertmsg_remove_this_member_from_the_gr','Remove this member from the group?'), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await removeGroupMember(activeConv.id, userId);
            setGroupMembers((prev) => prev.filter((m) => String(m.user_id || m.id) !== String(userId)));
            fetchConvs();
          } catch (e) {
            Alert.alert(i18n.t('app_app_messenger.alert_error','Error'), i18n.t('app_app_messenger.alertmsg_failed_to_remove_member','Failed to remove member'));
          }
        },
      },
    ]);
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchConvs();
  };

  // ---- Super Admin: Assign Messenger (website parity) ----
  const fetchAccountsAndAssignments = async () => {
    setLoadingAssignments(true);
    try {
      const [accs, assigns] = await Promise.all([getAdminAccounts(), getAdminAssignments()]);
      setAccountsList(accs || []);
      setExistingAssignments(assigns || []);
    } catch (e) {
      console.error('Failed to load messenger assignments:', e);
    } finally {
      setLoadingAssignments(false);
    }
  };

  const openAssignPanel = () => {
    setShowAssignPanel(true);
    fetchAccountsAndAssignments();
  };

  const handleAssignSubmit = async () => {
    if (!selectedAccountId || selectedMessengerIds.length === 0 || savingAssignment) return;
    setSavingAssignment(true);
    try {
      await assignMessengers({
        account_user_id: selectedAccountId,
        assigned_messenger_user_ids: selectedMessengerIds,
      });
      setSelectedMessengerIds([]);
      await fetchAccountsAndAssignments();
      Alert.alert(
        i18n.t('app_app_messenger.alert_success', 'Success'),
        i18n.t('app_app_messenger.alertmsg_assignment_saved', 'Messenger assignments saved successfully')
      );
    } catch (e: any) {
      Alert.alert(
        i18n.t('app_app_messenger.alert_error', 'Error'),
        e?.message || i18n.t('app_app_messenger.alertmsg_failed_to_save_assignment', 'Failed to save assignments')
      );
    } finally {
      setSavingAssignment(false);
    }
  };

  const handleRemoveAssignmentItem = async (assignmentId: string) => {
    try {
      await removeMessengerAssignment(assignmentId);
      await fetchAccountsAndAssignments();
    } catch (e: any) {
      Alert.alert(
        i18n.t('app_app_messenger.alert_error', 'Error'),
        e?.message || i18n.t('app_app_messenger.alertmsg_failed_to_remove_assignment', 'Failed to remove assignment')
      );
    }
  };

  const toggleMessengerSelection = (id: string) => {
    setSelectedMessengerIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Conversation Thread View
  if (activeConv) {
    const convName = activeConv.name || activeConv.other_user?.full_name || 'Conversation';
    const handleCall = (video: boolean) => {
      const conv = activeConv as any;
      const others: any[] = conv.other_participants || conv.participants || [];
      const other = others.find((p) => (p.user_id || p.id) !== user?.id) || conv.other_user;
      const peerId = other?.user_id || other?.id || conv.target_user_id || conv.participant_user_id;
      if (!peerId || peerId === user?.id) return Alert.alert('Call', 'Could not find who to call in this chat.');
      startCall({ peerId, name: convName, video, conversationId: activeConv.id });
    };

    return (
      <SafeAreaView edges={['left', 'right']} style={styles.safeArea}>
        {/* The root layout keeps every page above the keyboard */}
        <View style={styles.container}>
          {/* Thread Header */}
          <View style={styles.threadHeader}>
            <TouchableOpacity onPress={() => { setActiveConv(null); setReplyTo(null); setEmojiBarVisible(false); }} style={styles.backBtn}>
              <Icon name="chevron-left" size={22} color={colors.text} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.threadAvatarWrap}
              onPress={() => {
                if (activeConv.conversation_type === 'GROUP' || activeConv.conversation_type === 'DEPARTMENT') {
                  openMembersModal();
                }
              }}
              disabled={activeConv.conversation_type !== 'GROUP' && activeConv.conversation_type !== 'DEPARTMENT'}
            >
              {activeConv.avatar_url || activeConv.other_user?.avatar_url || activeConv.other_user?.profile_photo ? (
                <Image
                  source={{ uri: resolveMediaUrl(activeConv.avatar_url || activeConv.other_user?.avatar_url || activeConv.other_user?.profile_photo) }}
                  style={styles.threadAvatarImg}
                />
              ) : (
                <View style={[styles.threadAvatar, { backgroundColor: (CONV_TYPE_META[activeConv.conversation_type] || CONV_TYPE_META.DIRECT).color }]}>
                  <Icon
                    name={(CONV_TYPE_META[activeConv.conversation_type] || CONV_TYPE_META.DIRECT).icon}
                    size={16}
                    color="#fff"
                  />
                </View>
              )}
              {activeConv.conversation_type === 'DIRECT' && (
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: getConvStatus(activeConv).isOnline ? '#22C55E' : '#94A3B8' },
                  ]}
                />
              )}
            </TouchableOpacity>

            <View style={styles.threadTitleContainer}>
              <Text style={styles.threadTitle} numberOfLines={1}>
                {convName}
              </Text>
              <Text
                style={[
                  styles.threadSubtitle,
                  { color: getConvStatus(activeConv).isOnline ? colors.online : colors.textMid },
                ]}
                numberOfLines={1}
              >
                {activeConv.is_pinned ? '📌 ' : ''}{getConvStatus(activeConv).text}
              </Text>
            </View>

            {activeConv.conversation_type === 'DIRECT' && (
              <>
                <TouchableOpacity onPress={() => handleCall(false)} style={styles.pinHeaderBtn} accessibilityRole="button" accessibilityLabel="Voice call">
                  <Icon name="phone" size={18} color={colors.accent} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleCall(true)} style={styles.pinHeaderBtn} accessibilityRole="button" accessibilityLabel="Video call">
                  <Icon name="video" size={19} color={colors.accent} />
                </TouchableOpacity>
              </>
            )}
            {(activeConv.conversation_type === 'GROUP' || activeConv.conversation_type === 'DEPARTMENT') && (
              <TouchableOpacity onPress={openMembersModal} style={styles.pinHeaderBtn}>
                <Icon name="people" size={18} color={colors.textMid} />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => handleTogglePin(activeConv.id)} style={styles.pinHeaderBtn}>
              <Icon
                name="pin"
                size={16}
                color={activeConv.is_pinned ? colors.accent : colors.textLight}
              />
            </TouchableOpacity>
          </View>

          {/* Messages Stream */}
          {loadingMsgs ? (
            <View style={styles.loaderContainer}>
              <ActivityIndicator size="large" color={colors.accent} />
              <Text style={styles.loadingSubText}>{i18n.t('messenger.decrypting_loading_chat_history','Decrypting & loading chat history...')} </Text>
            </View>
          ) : (
            <FlatList
              ref={flatListRef}
              data={messages}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.messagesList}
              onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
              renderItem={({ item, index }) => {
                const isMe = String(item.sender_id).toLowerCase() === String(user?.id).toLowerCase();
                const hasAttachment = item.attachments && item.attachments.length > 0;
                const attachment = hasAttachment ? item.attachments![0] : null;
                const isImage = attachment && (attachment.file_type?.startsWith('image/') || attachment.file_name?.match(/\.(jpg|jpeg|png|gif|webp)$/i));
                const showDayHeader = index === 0 || !isSameDay(messages[index - 1]?.created_at, item.created_at);
                const mediaUrl = attachment ? resolveMediaUrl(attachment.file_url) : undefined;

                return (
                  <View>
                    {showDayHeader && (
                      <View style={styles.dayHeader}>
                        <Text style={styles.dayHeaderText}>{dayLabel(item.created_at)}</Text>
                      </View>
                    )}
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onLongPress={() => handleMessageLongPress(item)}
                      delayLongPress={350}
                    >
                      <View style={[styles.msgRow, isMe ? styles.msgRowRight : styles.msgRowLeft]}>
                        <View style={[styles.msgBubble, isMe ? styles.msgBubbleMe : styles.msgBubbleOther]}>
                          {!isMe && item.sender_name && activeConv.conversation_type !== 'DIRECT' && (
                            <Text style={styles.senderName}>{item.sender_name}</Text>
                          )}

                          {item.reply_to && (
                            <View style={[styles.replyQuote, isMe && styles.replyQuoteMe]}>
                              <Text style={[styles.replyQuoteName, isMe && styles.replyQuoteNameMe]} numberOfLines={1}>
                                {item.reply_to.sender_name || 'User'}
                              </Text>
                              <Text style={[styles.replyQuoteText, isMe && styles.replyQuoteTextMe]} numberOfLines={1}>
                                {maskSensitiveData(item.reply_to.message_text || 'Attachment')}
                              </Text>
                            </View>
                          )}

                          {isImage && mediaUrl && (
                            <Image
                              source={{ uri: mediaUrl }}
                              style={styles.attachmentImage}
                              resizeMode="cover"
                            />
                          )}

                          {!isImage && attachment && (
                            <View style={[styles.docCard, isMe && styles.docCardMe]}>
                              <Icon name="document-text" size={20} color={isMe ? '#BFDBFE' : colors.accent} />
                              <View style={{ flex: 1, marginLeft: 8 }}>
                                <Text style={[styles.docName, isMe && { color: '#fff' }]} numberOfLines={1}>
                                  {attachment.file_name || 'Attachment'}
                                </Text>
                                <Text style={[styles.docSize, isMe && { color: '#BFDBFE' }]}>
                                  {attachment.file_type || 'File'}
                                </Text>
                              </View>
                            </View>
                          )}

                          {item.message_text ? (
                            <Text style={[styles.msgText, isMe ? styles.msgTextMe : styles.msgTextOther]}>
                              {maskSensitiveData(item.message_text)}
                              {item.is_edited ? <Text style={{ fontStyle: 'italic', opacity: 0.7 }}>{i18n.t('messenger.edited','(edited)')} </Text> : null}
                            </Text>
                          ) : null}

                          <View style={styles.msgMetaRow}>
                            <Text style={[styles.msgTime, isMe ? styles.msgTimeMe : styles.msgTimeOther]}>
                              {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </Text>
                            {isMe && (
                              <Icon
                                name={item.is_read || (item.reads && item.reads.length > 0) ? 'check-double' : 'check'}
                                size={13}
                                color={item.is_read || (item.reads && item.reads.length > 0) ? colors.accent : '#BFDBFE'}
                              />
                            )}
                          </View>
                        </View>
                      </View>
                    </TouchableOpacity>
                  </View>
                );
              }}
            />
          )}

          {/* Typing Indicator */}
          {typingUser && (
            <View style={styles.typingBox}>
              <Text style={styles.typingText}>{typingUser} is typing...</Text>
            </View>
          )}

          {/* Reply Preview */}
          {replyTo && (
            <View style={styles.replyBar}>
              <View style={{ flex: 1 }}>
                <Text style={styles.replyBarName}>{replyTo.sender_name || 'Message'}</Text>
                <Text style={styles.replyBarText} numberOfLines={1}>
                  {maskSensitiveData(replyTo.message_text || 'Attachment')}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setReplyTo(null)}>
                <Icon name="x" size={16} color={colors.textMid} />
              </TouchableOpacity>
            </View>
          )}

          {/* Emoji Quick Bar */}
          {emojiBarVisible && (
            <View style={styles.emojiBar}>
              {['😀', '😂', '😍', '👍', '🙏', '🔥', '❤️', '🎉', '😎', '🤝', '✅', '⚡'].map((e) => (
                <TouchableOpacity key={e} onPress={() => setInputText((t) => t + e)} style={styles.emojiItem}>
                  <Text style={{ fontSize: 20 }}>{e}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Attachment Previews */}
          {(selectedImage || selectedDocument) && (
            <View style={styles.imagePreviewContainer}>
              {selectedImage ? (
                <Image source={{ uri: selectedImage }} style={styles.imagePreview} />
              ) : (
                <View style={[styles.imagePreview, styles.docPreview]}>
                  <Icon name="document-text" size={22} color={colors.accent} />
                </View>
              )}
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                  {selectedImage ? 'Photo attached' : selectedDocument?.name}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => { setSelectedImage(null); setSelectedDocument(null); }}
                style={styles.removeImageBtn}
              >
                <Icon name="x" size={14} color="#fff" />
              </TouchableOpacity>
            </View>
          )}

          {/* Message Composer */}
          <View style={styles.composerBar}>
            <TouchableOpacity onPress={() => setEmojiBarVisible((v) => !v)} style={styles.attachBtn}>
              <Icon name="happy" size={20} color={emojiBarVisible ? colors.accent : colors.textMid} />
            </TouchableOpacity>
            <TouchableOpacity onPress={pickImage} style={styles.attachBtn}>
              <Icon name="camera" size={20} color={colors.textMid} />
            </TouchableOpacity>
            <TouchableOpacity onPress={pickDocument} style={styles.attachBtn}>
              <Icon name="attach" size={20} color={colors.textMid} />
            </TouchableOpacity>

            <TextInput
              style={styles.composerInput}
              placeholder={i18n.t('messenger.type_your_message','Type your message...')}
              placeholderTextColor={colors.textLight}
              value={inputText}
              onChangeText={setInputText}
              multiline
            />

            <TouchableOpacity
              onPress={handleSend}
              disabled={sending || (!inputText.trim() && !selectedImage && !selectedDocument)}
              style={[
                styles.sendBtn,
                (!inputText.trim() && !selectedImage && !selectedDocument || sending) && styles.sendBtnDisabled,
              ]}
            >
              {sending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Icon name="send" size={16} color="#fff" />
              )}
            </TouchableOpacity>
          </View>

          {/* Group Members Modal */}
          <Modal visible={membersModalVisible} transparent animationType="slide">
            <KeyboardAvoidingView behavior="padding" style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Group Members ({groupMembers.length})</Text>
                  <TouchableOpacity onPress={() => setMembersModalVisible(false)}>
                    <Icon name="x" size={20} color={colors.textLight} />
                  </TouchableOpacity>
                </View>

                {loadingMembers ? (
                  <ActivityIndicator size="large" color={colors.accent} style={{ marginVertical: 30 }} />
                ) : (
                  <>
                    <FlatList
                      data={groupMembers}
                      keyExtractor={(m, i) => String(m.user_id || m.id || i)}
                      style={{ maxHeight: 260 }}
                      ListEmptyComponent={
                        <Text style={{ color: colors.textMid, fontSize: 13, textAlign: 'center', paddingVertical: 20 }}>
                          No members found
                        </Text>
                      }
                      renderItem={({ item }) => {
                        const uid = String(item.user_id || item.id);
                        const isSelf = String(uid) === String(user?.id);
                        return (
                          <View style={styles.contactItem}>
                            <View style={styles.contactAvatar}>
                              <Text style={styles.contactAvatarText}>
                                {(item.full_name || 'U')[0].toUpperCase()}
                              </Text>
                            </View>
                            <View style={{ flex: 1, marginLeft: spacing.sm }}>
                              <Text style={styles.contactName}>
                                {item.full_name || 'User'} {isSelf ? '(You)' : ''}
                              </Text>
                              <Text style={styles.contactSub}>
                                {item.role || ''} {item.partner_code || item.employee_code ? `• ${item.partner_code || item.employee_code}` : ''}
                              </Text>
                            </View>
                            {!isSelf && (
                              <TouchableOpacity onPress={() => handleRemoveMember(uid)}>
                                <Icon name="trash" size={16} color="#EF4444" />
                              </TouchableOpacity>
                            )}
                          </View>
                        );
                      }}
                    />

                    {/* Add members */}
                    <View style={styles.contactSearchBox}>
                      <Icon name="search" size={16} color={colors.textLight} />
                      <TextInput
                        style={styles.contactSearchInput}
                        placeholder={i18n.t('messenger.search_people_to_add','Search people to add...')}
                        placeholderTextColor={colors.textLight}
                        value={memberSearch}
                        onChangeText={searchMemberContacts}
                      />
                    </View>
                    <FlatList
                      data={memberContacts.filter((c) => !groupMembers.some((m) => String(m.user_id || m.id) === String(c.id)))}
                      keyExtractor={(c) => c.id}
                      style={{ maxHeight: 160 }}
                      renderItem={({ item }) => {
                        const isSelected = selectedAddIds.includes(item.id);
                        return (
                          <TouchableOpacity
                            style={styles.contactItem}
                            onPress={() =>
                              setSelectedAddIds((prev) =>
                                prev.includes(item.id) ? prev.filter((x) => x !== item.id) : [...prev, item.id]
                              )
                            }
                          >
                            <View style={[styles.checkCircle, isSelected && styles.checkCircleActive]}>
                              {isSelected && <Icon name="check" size={12} color="#fff" />}
                            </View>
                            <View style={{ flex: 1, marginLeft: spacing.sm }}>
                              <Text style={styles.contactName}>{item.full_name}</Text>
                              <Text style={styles.contactSub}>{item.role}</Text>
                            </View>
                          </TouchableOpacity>
                        );
                      }}
                    />
                    <TouchableOpacity
                      style={[styles.createGroupBtn, (selectedAddIds.length === 0 || addingMembers) && { opacity: 0.5 }]}
                      onPress={handleAddMembers}
                      disabled={selectedAddIds.length === 0 || addingMembers}
                    >
                      {addingMembers ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Text style={styles.createGroupBtnText}>Add {selectedAddIds.length} Member(s)</Text>
                      )}
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </KeyboardAvoidingView>
          </Modal>

          {/* Edit Message Modal */}
          <Modal visible={!!editingMessage} transparent animationType="fade">
            <KeyboardAvoidingView behavior="padding" style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>{i18n.t('messenger.edit_message','Edit Message')} </Text>
                  <TouchableOpacity onPress={() => { setEditingMessage(null); setEditText(''); }}>
                    <Icon name="x" size={20} color={colors.textLight} />
                  </TouchableOpacity>
                </View>
                <TextInput
                  style={styles.editInput}
                  value={editText}
                  onChangeText={setEditText}
                  multiline
                  autoFocus
                  placeholder={i18n.t('messenger.edit_your_message','Edit your message...')}
                  placeholderTextColor={colors.textLight}
                />
                <TouchableOpacity
                  style={[styles.createGroupBtn, !editText.trim() && { opacity: 0.5 }]}
                  onPress={handleSaveEdit}
                  disabled={!editText.trim()}
                >
                  <Text style={styles.createGroupBtnText}>{i18n.t('messenger.save','Save')} </Text>
                </TouchableOpacity>
              </View>
            </KeyboardAvoidingView>
          </Modal>
        </View>
      </SafeAreaView>
    );
  }

  // Conversations List View
  return (
    <SafeAreaView edges={['left', 'right']} style={styles.safeArea}>
      <View style={styles.container}>
        {/* Header — website parity */}
        <View style={styles.listHeader}>
          <View style={styles.headerTopRow}>
            <Text style={styles.screenTitle}>{i18n.t('messenger.messages','Messages')}</Text>
            <View style={styles.headerActions}>
              <TouchableOpacity style={styles.roundBtnPrimary} onPress={() => openNewChatModal('direct')}>
                <Icon name="plus" size={15} color={colors.accent} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.roundBtnMuted} onPress={() => openNewChatModal('group')}>
                <Icon name="people" size={16} color={colors.textMid} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Super Admin Access Mode Toggle */}
          {isSuperAdmin && (
            <View style={styles.saToggle}>
              <TouchableOpacity
                style={[styles.saToggleBtn, !showAssignPanel && styles.saToggleBtnActive]}
                onPress={() => setShowAssignPanel(false)}
              >
                <Text style={[styles.saToggleText, !showAssignPanel && styles.saToggleTextActive]}>
                  View Messenger
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saToggleBtn, showAssignPanel && styles.saToggleBtnActive]}
                onPress={openAssignPanel}
              >
                <Text style={[styles.saToggleText, showAssignPanel && styles.saToggleTextActive]}>
                  Assign Messenger
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Search Box */}
          <View style={styles.searchBox}>
            <Icon name="search" size={15} color={colors.textLight} />
            <TextInput
              style={styles.searchInput}
              placeholder={i18n.t('messenger.search_conversations','Search conversations...')}
              placeholderTextColor={colors.textLight}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Icon name="x" size={14} color={colors.textLight} />
              </TouchableOpacity>
            ) : (
              <Icon name="options" size={14} color={activeTab !== 'ALL' ? colors.accent : colors.textLight} />
            )}
          </View>

          {/* Sub Filter Chips */}
          <View style={styles.chipsRow}>
            {FILTER_TABS.map((tab) => {
              const isSelected = activeTab === tab.key;
              const label = tab.key === 'ALL' && totalUnread > 0 ? `All (${totalUnread})` : tab.label;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.chip, isSelected && styles.chipActive]}
                  onPress={() => setActiveTab(tab.key)}
                >
                  <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Conversations List */}
        {loadingConvs ? (
          <View style={styles.loaderContainer}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={styles.loadingSubText}>{i18n.t('messenger.loading_conversations','Loading conversations...')} </Text>
          </View>
        ) : (
          <FlatList
            data={filteredConversations}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.convList}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Icon name="message-square" size={48} color={colors.textLight} />
                <Text style={styles.emptyTitle}>{i18n.t('messenger.no_conversations_found','No Conversations Found')} </Text>
                <Text style={styles.emptyText}>
                  {searchQuery ? 'Try another search query' : 'Tap "+" to start messaging team members'}
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const displayName = item.name || item.other_user?.full_name || 'Chat';
              const lastText = item.last_message?.message_text || item.last_message_text || 'No messages yet';
              const hasUnread = (item.unread_count || 0) > 0;
              const isPinned = item.is_pinned;
              const typeMeta = CONV_TYPE_META[item.conversation_type] || CONV_TYPE_META.DIRECT;
              const convAvatar = item.avatar_url || (item.conversation_type === 'DIRECT' ? item.other_user?.avatar_url || item.other_user?.profile_photo : null);
              const status = getConvStatus(item);

              return (
                <TouchableOpacity
                  style={[styles.convCard, isPinned && styles.pinnedConvCard]}
                  onPress={() => openConversation(item)}
                  activeOpacity={0.7}
                >
                  <View style={styles.avatarWrap}>
                    {convAvatar ? (
                      <Image source={{ uri: resolveMediaUrl(convAvatar) }} style={styles.avatarImg} />
                    ) : (
                      <View style={[styles.avatar, { backgroundColor: typeMeta.color }]}>
                        <Icon name={typeMeta.icon} size={18} color="#fff" />
                      </View>
                    )}
                    {item.conversation_type === 'DIRECT' && (
                      <View
                        style={[
                          styles.avatarStatusDot,
                          { backgroundColor: status.isOnline ? '#22C55E' : '#94A3B8' },
                        ]}
                      />
                    )}
                  </View>

                  <View style={styles.convInfo}>
                    <View style={styles.convRow}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1 }}>
                        {isPinned && <Icon name="pin" size={11} color={colors.accent} />}
                        <Text style={[styles.convTitle, hasUnread && styles.unreadTitle]} numberOfLines={1}>
                          {displayName}
                        </Text>
                      </View>
                      {(item.last_message_at || item.last_message?.created_at || item.updated_at) && (
                        <Text style={[styles.convTime, hasUnread && styles.convTimeUnread]}>
                          {formatConvTime(item.last_message_at || item.last_message?.created_at || item.updated_at)}
                        </Text>
                      )}
                    </View>

                    <View style={styles.convRow}>
                      <Text style={[styles.lastMsgText, hasUnread && styles.unreadText]} numberOfLines={1}>
                        {item.conversation_type !== 'DIRECT' && item.last_message?.sender_name
                          ? `${item.last_message.sender_name}: `
                          : ''}
                        {maskSensitiveData(lastText)}
                      </Text>
                      {hasUnread && (
                        <View style={styles.unreadBadge}>
                          <Text style={styles.unreadBadgeText}>{item.unread_count}</Text>
                        </View>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        )}

        {/* Start New Chat Modal */}
        <Modal visible={newChatModalVisible} transparent animationType="slide">
          <KeyboardAvoidingView behavior="padding" style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{i18n.t('messenger.new_conversation','New Conversation')} </Text>
                <TouchableOpacity onPress={() => { setNewChatModalVisible(false); setNewChatMode('direct'); setGroupName(''); setSelectedMemberIds([]); }}>
                  <Icon name="x" size={20} color={colors.textLight} />
                </TouchableOpacity>
              </View>

              {/* Direct / Group mode toggle */}
              <View style={styles.modeToggle}>
                {(['direct', 'group'] as const).map((mode) => (
                  <TouchableOpacity
                    key={mode}
                    style={[styles.modeTab, newChatMode === mode && styles.modeTabActive]}
                    onPress={() => setNewChatMode(mode)}
                  >
                    <Text style={[styles.modeTabText, newChatMode === mode && styles.modeTabTextActive]}>
                      {mode === 'direct' ? 'Direct Chat' : 'Create Group'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {newChatMode === 'group' && (
                <TextInput
                  style={styles.groupNameInput}
                  placeholder={i18n.t('messenger.group_name_e_g_sales_team','Group name (e.g. Sales Team)')}
                  placeholderTextColor={colors.textLight}
                  value={groupName}
                  onChangeText={setGroupName}
                />
              )}

              <View style={styles.contactSearchBox}>
                <Icon name="search" size={16} color={colors.textLight} />
                <TextInput
                  style={styles.contactSearchInput}
                  placeholder={i18n.t('messenger.search_staff_partners_or_supervisors','Search staff, partners, or supervisors...')}
                  placeholderTextColor={colors.textLight}
                  value={contactSearch}
                  onChangeText={handleSearchContacts}
                />
              </View>

              {loadingContacts || startingChat ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="large" color={colors.accent} />
                  <Text style={{ marginTop: 8, fontSize: 12, color: colors.textMid }}>
                    {startingChat ? 'Connecting channel...' : 'Searching contacts...'}
                  </Text>
                </View>
              ) : (
                <>
                  <FlatList
                    data={contacts}
                    keyExtractor={(item) => item.id}
                    style={{ maxHeight: 300 }}
                    ListEmptyComponent={
                      <View style={{ padding: 20, alignItems: 'center' }}>
                        <Text style={{ color: colors.textMid, fontSize: 13 }}>No contacts matching "{contactSearch}"</Text>
                      </View>
                    }
                    renderItem={({ item }) => {
                      const isSelected = selectedMemberIds.includes(item.id);
                      return (
                        <TouchableOpacity
                          style={styles.contactItem}
                          onPress={() => {
                            if (newChatMode === 'group') {
                              toggleMemberSelection(item.id);
                            } else {
                              handleSelectContact(item);
                            }
                          }}
                          disabled={startingChat}
                        >
                          {newChatMode === 'group' && (
                            <View style={[styles.checkCircle, isSelected && styles.checkCircleActive]}>
                              {isSelected && <Icon name="check" size={12} color="#fff" />}
                            </View>
                          )}
                          <View style={styles.contactAvatar}>
                            <Text style={styles.contactAvatarText}>{(item.full_name || 'U')[0].toUpperCase()}</Text>
                          </View>
                          <View style={{ flex: 1, marginLeft: spacing.sm }}>
                            <Text style={styles.contactName}>{item.full_name}</Text>
                            <Text style={styles.contactSub}>
                              {item.role} {item.partner_code ? `• ${item.partner_code}` : ''} {item.employee_id ? `• ${item.employee_id}` : ''}
                            </Text>
                          </View>
                          {newChatMode === 'direct' && (
                            <Icon name="chevron-right" size={16} color={colors.textLight} />
                          )}
                        </TouchableOpacity>
                      );
                    }}
                  />
                  {newChatMode === 'group' && (
                    <TouchableOpacity
                      style={[styles.createGroupBtn, (!groupName.trim() || selectedMemberIds.length === 0) && { opacity: 0.5 }]}
                      onPress={handleCreateGroup}
                      disabled={!groupName.trim() || selectedMemberIds.length === 0 || startingChat}
                    >
                      <Text style={styles.createGroupBtnText}>
                        Create Group ({selectedMemberIds.length} selected)
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* Super Admin — Assign Messenger Modal */}
        {isSuperAdmin && (
          <Modal visible={showAssignPanel} transparent animationType="slide" onRequestClose={() => setShowAssignPanel(false)}>
            <View style={styles.modalBackdrop}>
              <View style={styles.assignCard}>
                {/* Header */}
                <View style={styles.assignHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.assignHeaderTitle}>Assign Messenger</Text>
                    <Text style={styles.assignHeaderSub}>Grant custom 2-layer Messenger access to accounts outside default rules</Text>
                  </View>
                  <TouchableOpacity style={styles.assignCloseBtn} onPress={() => setShowAssignPanel(false)}>
                    <Icon name="x" size={16} color="#fff" />
                  </TouchableOpacity>
                </View>

                {/* Body */}
                <ScrollView style={styles.assignBody} contentContainerStyle={{ paddingBottom: 8 }}>
                  <Text style={styles.assignLabel}>Select Account *</Text>
                  <TouchableOpacity style={styles.assignSelect} onPress={() => setAccountPickerVisible(true)}>
                    <Text style={[styles.assignSelectText, !selectedAccountId && { color: colors.textLight }]} numberOfLines={1}>
                      {selectedAccountId
                        ? (() => {
                            const acc = accountsList.find((a) => a.id === selectedAccountId);
                            return acc ? `${acc.full_name} (${accountCode(acc)} - ${String(acc.role || '').toUpperCase()})` : '-- Select Account --';
                          })()
                        : '-- Select Account --'}
                    </Text>
                    <Icon name="chevron-down" size={16} color={colors.textMid} />
                  </TouchableOpacity>

                  {!!selectedAccountId && (
                    <>
                      <Text style={[styles.assignLabel, { marginTop: 16 }]}>Select Messengers *</Text>
                      <View style={styles.assignMessengerBox}>
                        {accountsList.filter((a) => a.id !== selectedAccountId).map((targetAcc) => {
                          const isChecked = selectedMessengerIds.includes(targetAcc.id);
                          return (
                            <TouchableOpacity
                              key={targetAcc.id}
                              style={[styles.assignMessengerRow, isChecked && styles.assignMessengerRowActive]}
                              onPress={() => toggleMessengerSelection(targetAcc.id)}
                            >
                              <View style={[styles.checkCircle, isChecked && styles.checkCircleActive]}>
                                {isChecked && <Icon name="check" size={12} color="#fff" />}
                              </View>
                              <Text style={styles.assignMessengerName} numberOfLines={1}>
                                <Text style={{ fontWeight: '800', color: colors.text }}>{targetAcc.full_name}</Text>
                                <Text style={{ color: colors.textMid, fontSize: 12 }}>  ({accountCode(targetAcc)} - {targetAcc.role})</Text>
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </>
                  )}

                  {selectedMessengerIds.length > 0 && (
                    <View style={{ marginTop: 16 }}>
                      <Text style={styles.assignChipsLabel}>Selected Messengers ({selectedMessengerIds.length})</Text>
                      <View style={styles.assignChipsRow}>
                        {selectedMessengerIds.map((id) => {
                          const acc = accountsList.find((a) => a.id === id);
                          return (
                            <View key={id} style={styles.assignChip}>
                              <Text style={styles.assignChipText}>{accountCode(acc) || acc?.full_name || 'User'}</Text>
                              <TouchableOpacity onPress={() => toggleMessengerSelection(id)}>
                                <Icon name="x" size={12} color={colors.accentText} />
                              </TouchableOpacity>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  )}

                  <Text style={styles.assignSectionTitle}>Current Active Assignments</Text>
                  {loadingAssignments ? (
                    <Text style={styles.assignMuted}>Loading assignments...</Text>
                  ) : existingAssignments.length === 0 ? (
                    <Text style={[styles.assignMuted, { fontStyle: 'italic' }]}>No custom messenger assignments currently set.</Text>
                  ) : (
                    <View style={styles.assignTable}>
                      <View style={styles.assignTableHead}>
                        <Text style={[styles.assignTh, { flex: 1.2 }]}>Account</Text>
                        <Text style={[styles.assignTh, { flex: 1.2 }]}>Can Message</Text>
                        <Text style={[styles.assignTh, { textAlign: 'right' }]}>Action</Text>
                      </View>
                      {existingAssignments.map((a) => (
                        <View key={a.id} style={styles.assignTableRow}>
                          <Text style={[styles.assignTd, { flex: 1.2 }]} numberOfLines={1}>
                            {a.account_name}{' '}
                            <Text style={{ color: colors.textMid, fontWeight: '500' }}>
                              ({a.account_partner_code || a.account_employee_code || a.account_name})
                            </Text>
                          </Text>
                          <Text style={[styles.assignTd, { flex: 1.2, color: colors.accent }]} numberOfLines={1}>
                            {a.messenger_name}{' '}
                            <Text style={{ color: colors.textMid, fontWeight: '500' }}>
                              ({a.messenger_partner_code || a.messenger_employee_code || a.messenger_name})
                            </Text>
                          </Text>
                          <TouchableOpacity style={styles.unassignBtn} onPress={() => handleRemoveAssignmentItem(a.id)}>
                            <Text style={styles.unassignBtnText}>Unassign</Text>
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </ScrollView>

                {/* Footer */}
                <View style={styles.assignFooter}>
                  <TouchableOpacity style={styles.assignCancelBtn} onPress={() => setShowAssignPanel(false)}>
                    <Text style={styles.assignCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.assignSubmitBtn, (savingAssignment || !selectedAccountId || selectedMessengerIds.length === 0) && { opacity: 0.6 }]}
                    onPress={handleAssignSubmit}
                    disabled={savingAssignment || !selectedAccountId || selectedMessengerIds.length === 0}
                  >
                    {savingAssignment ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.assignSubmitText}>Assign</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        )}

        {/* Account Picker Modal */}
        {isSuperAdmin && (
          <Modal visible={accountPickerVisible} transparent animationType="fade" onRequestClose={() => setAccountPickerVisible(false)}>
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Select Account</Text>
                  <TouchableOpacity onPress={() => setAccountPickerVisible(false)}>
                    <Icon name="x" size={20} color={colors.textLight} />
                  </TouchableOpacity>
                </View>
                <FlatList
                  data={accountsList}
                  keyExtractor={(a) => a.id}
                  style={{ maxHeight: 360 }}
                  ListEmptyComponent={
                    <Text style={{ color: colors.textMid, fontSize: 13, textAlign: 'center', paddingVertical: 20 }}>
                      No accounts found
                    </Text>
                  }
                  renderItem={({ item }) => {
                    const isSel = item.id === selectedAccountId;
                    return (
                      <TouchableOpacity
                        style={[styles.contactItem, isSel && { backgroundColor: colors.selected }]}
                        onPress={() => {
                          setSelectedAccountId(item.id);
                          setSelectedMessengerIds([]);
                          setAccountPickerVisible(false);
                        }}
                      >
                        <View style={styles.contactAvatar}>
                          <Text style={styles.contactAvatarText}>{(item.full_name || 'U')[0].toUpperCase()}</Text>
                        </View>
                        <View style={{ flex: 1, marginLeft: spacing.sm }}>
                          <Text style={styles.contactName} numberOfLines={1}>{item.full_name}</Text>
                          <Text style={styles.contactSub} numberOfLines={1}>
                            {accountCode(item)} - {String(item.role || '').toUpperCase()}
                          </Text>
                        </View>
                        {isSel && <Icon name="check" size={16} color={colors.accent} />}
                      </TouchableOpacity>
                    );
                  }}
                />
              </View>
            </View>
          </Modal>
        )}
      </View>
    </SafeAreaView>
  );
}

const createStyles = (colors: SAColors, isDark: boolean) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  listHeader: {
    backgroundColor: colors.card,
    paddingHorizontal: spacing.md,
    paddingTop: 6,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  screenTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 6,
  },
  roundBtnPrimary: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundBtnMuted: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.muted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saToggle: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
    backgroundColor: colors.bg,
    padding: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  saToggleBtn: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saToggleBtnActive: {
    backgroundColor: colors.accent,
  },
  saToggleText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.textMid,
  },
  saToggleTextActive: {
    color: '#FFFFFF',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: colors.text,
    padding: 0,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: colors.muted,
  },
  chipActive: {
    backgroundColor: colors.accent,
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textMid,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  loaderContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  loadingSubText: {
    fontSize: 12,
    color: colors.textMid,
    marginTop: 8,
  },
  convList: {
    padding: spacing.md,
  },
  convCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    padding: spacing.md,
    borderRadius: 8,
    marginBottom: spacing.xs,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  pinnedConvCard: {
    backgroundColor: colors.selected,
    borderColor: colors.accentBorder,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarWrap: {
    position: 'relative',
  },
  avatarImg: {
    width: 46,
    height: 46,
    borderRadius: 8,
  },
  avatarStatusDot: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#fff',
  },
  convInfo: {
    flex: 1,
    marginLeft: spacing.sm,
  },
  convRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  convTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  unreadTitle: {
    fontWeight: '800',
    color: '#0F172A',
  },
  convTime: {
    fontSize: 10,
    color: colors.textLight,
  },
  convTimeUnread: {
    color: '#EF4444',
    fontWeight: '700',
  },
  lastMsgText: {
    fontSize: 12,
    color: colors.textMid,
    marginTop: 2,
    flex: 1,
  },
  unreadText: {
    fontWeight: '700',
    color: colors.text,
  },
  unreadBadge: {
    backgroundColor: '#EF4444',
    borderRadius: 8,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    marginLeft: 4,
  },
  unreadBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.sm,
  },
  emptyText: {
    fontSize: 12,
    color: colors.textMid,
    marginTop: 4,
    textAlign: 'center',
  },
  threadHeader: {
    backgroundColor: colors.card,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  threadAvatarWrap: {
    position: 'relative',
  },
  threadAvatar: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadAvatarImg: {
    width: 40,
    height: 40,
    borderRadius: 8,
  },
  statusDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#fff',
  },
  threadAvatarText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 14,
  },
  threadTitleContainer: {
    flex: 1,
    marginLeft: spacing.sm,
  },
  threadTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  threadSubtitle: {
    fontSize: 11,
    color: colors.textMid,
  },
  pinHeaderBtn: {
    padding: 6,
  },
  messagesList: {
    padding: spacing.md,
  },
  msgRow: {
    marginBottom: spacing.sm,
    flexDirection: 'row',
  },
  msgRowLeft: {
    justifyContent: 'flex-start',
  },
  msgRowRight: {
    justifyContent: 'flex-end',
  },
  msgBubble: {
    maxWidth: '82%',
    padding: 10,
    borderRadius: 8,
  },
  msgBubbleMe: {
    backgroundColor: colors.accent,
    borderBottomRightRadius: 4,
  },
  msgBubbleOther: {
    backgroundColor: colors.card,
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  senderName: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.accent,
    marginBottom: 2,
  },
  attachmentImage: {
    width: 200,
    height: 150,
    borderRadius: 8,
    marginBottom: 6,
  },
  msgText: {
    fontSize: 13,
    lineHeight: 18,
  },
  msgTextMe: {
    color: '#fff',
  },
  msgTextOther: {
    color: colors.text,
  },
  msgMetaRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 4,
    gap: 4,
  },
  msgTime: {
    fontSize: 9,
  },
  msgTimeMe: {
    color: '#E0E7FF',
  },
  msgTimeOther: {
    color: colors.textLight,
  },
  typingBox: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  typingText: {
    fontSize: 11,
    color: colors.textMid,
    fontStyle: 'italic',
  },
  imagePreviewContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  imagePreview: {
    width: 50,
    height: 50,
    borderRadius: 6,
  },
  removeImageBtn: {
    position: 'absolute',
    top: 4,
    left: 48,
    backgroundColor: '#EF4444',
    width: 18,
    height: 18,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: spacing.xs,
  },
  attachBtn: {
    padding: 8,
  },
  composerInput: {
    flex: 1,
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    maxHeight: 80,
    fontSize: 13,
    color: colors.text,
  },
  sendBtn: {
    backgroundColor: colors.accent,
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: '#CBD5E1',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.md,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  contactSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: spacing.sm,
    gap: 6,
  },
  contactSearchInput: {
    flex: 1,
    fontSize: 12,
    color: colors.text,
    padding: 0,
  },
  contactItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  contactAvatar: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactAvatarText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.accent,
  },
  contactName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  contactSub: {
    fontSize: 10,
    color: colors.textMid,
    marginTop: 1,
  },
  // ---- Website-parity additions ----
  dayHeader: {
    alignItems: 'center',
    marginVertical: spacing.sm,
  },
  dayHeaderText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0369A1',
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
  },
  replyQuote: {
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    backgroundColor: 'rgba(219,234,254,0.6)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 6,
  },
  replyQuoteMe: {
    borderLeftColor: '#BFDBFE',
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  replyQuoteName: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.accent,
  },
  replyQuoteNameMe: {
    color: '#DBEAFE',
  },
  replyQuoteText: {
    fontSize: 11,
    color: colors.textMid,
  },
  replyQuoteTextMe: {
    color: '#E0E7FF',
  },
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: 8,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    minWidth: 180,
  },
  docCardMe: {
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderColor: 'rgba(255,255,255,0.3)',
  },
  docName: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  docSize: {
    fontSize: 10,
    color: colors.textMid,
    marginTop: 1,
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    borderTopWidth: 1,
    borderTopColor: '#DBEAFE',
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    gap: spacing.sm,
  },
  replyBarName: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.accent,
  },
  replyBarText: {
    fontSize: 11,
    color: colors.textMid,
    marginTop: 1,
  },
  emojiBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    gap: 4,
  },
  emojiItem: {
    padding: 6,
  },
  modeToggle: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    padding: 4,
    marginBottom: spacing.sm,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  modeTabActive: {
    backgroundColor: colors.card,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2,
  },
  modeTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMid,
  },
  modeTabTextActive: {
    color: colors.accent,
  },
  groupNameInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: colors.text,
    marginBottom: spacing.sm,
    backgroundColor: colors.inputBg,
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  checkCircleActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  createGroupBtn: {
    backgroundColor: colors.accent,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  createGroupBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '800',
  },
  editInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: colors.text,
    minHeight: 90,
    textAlignVertical: 'top',
    backgroundColor: colors.inputBg,
    marginBottom: spacing.sm,
  },
  docPreview: {
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ---- Super Admin: Assign Messenger ----
  assignCard: {
    backgroundColor: colors.card,
    borderRadius: 20,
    width: '100%',
    maxHeight: '90%',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  assignHeader: {
    padding: 20,
    backgroundColor: colors.dark,
    flexDirection: 'row',
    alignItems: 'center',
  },
  assignHeaderTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  assignHeaderSub: {
    fontSize: 12.5,
    color: '#94A3B8',
    marginTop: 4,
  },
  assignCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  assignBody: {
    flexShrink: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  assignLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 8,
  },
  assignSelect: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  assignSelectText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  assignMessengerBox: {
    maxHeight: 180,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 10,
    backgroundColor: colors.bg,
    gap: 6,
  },
  assignMessengerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  assignMessengerRowActive: {
    backgroundColor: colors.selected,
    borderColor: colors.accentBorder,
  },
  assignMessengerName: {
    flex: 1,
    fontSize: 13,
  },
  assignChipsLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMid,
    marginBottom: 6,
  },
  assignChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  assignChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder,
  },
  assignChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.accentText,
  },
  assignSectionTitle: {
    marginTop: 16,
    marginBottom: 8,
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
  },
  assignMuted: {
    fontSize: 12.5,
    color: colors.textLight,
  },
  assignTable: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    overflow: 'hidden',
  },
  assignTableHead: {
    flexDirection: 'row',
    backgroundColor: colors.muted,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  assignTh: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textMid,
  },
  assignTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  assignTd: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  unassignBtn: {
    marginLeft: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  unassignBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.dangerDark,
  },
  assignFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  assignCancelBtn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.muted,
  },
  assignCancelText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textMid,
  },
  assignSubmitBtn: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assignSubmitText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
