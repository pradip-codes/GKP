import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  Linking,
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

export default function ContactScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [name, setName] = useState('');
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!name.trim() || !emailOrPhone.trim() || !message.trim()) {
      Alert.alert(i18n.t('app_public_contact.alert_required','Required'), i18n.t('app_public_contact.alertmsg_please_fill_in_all_fields_befo','Please fill in all fields before sending.'));
      return;
    }
    const contact = emailOrPhone.trim();
    const isEmail = contact.includes('@');
    const mobile = contact.replace(/[\s()-]/g, '').replace(/^(\+?91|0)(?=[6-9]\d{9}$)/, '');
    if (isEmail ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) : !/^[6-9]\d{9}$/.test(mobile)) {
      Alert.alert('Check your contact details', 'Enter a valid email address or 10-digit mobile number.');
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.post('/support/tickets/public-contact', {
        fullName: name.trim(),
        ...(isEmail ? { email: contact } : { mobile }),
        subject: subject.trim() || undefined,
        description: message.trim(),
      });

      Alert.alert(i18n.t('app_public_contact.alert_message_sent','Message Sent'), i18n.t('app_public_contact.alertmsg_thank_you_our_support_desk_ha','Thank you! Our support desk has received your message and will respond shortly.'));
      setName('');
      setEmailOrPhone('');
      setSubject('');
      setMessage('');
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to submit query. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('contact.support_inquiry','SUPPORT & INQUIRY')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('contact.contact_us','Contact Us')} </Text>
        </View>
      </View>

      {/* Office Info Card */}
      <Card style={styles.card}>
        <Text style={styles.cardTitle}>{i18n.t('contact.headquarters_office','Headquarters & Office')} </Text>

        <View style={styles.contactRow}>
          <Icon name="map-pin" size={18} color={colors.teal} />
          <View style={{ flex: 1 }}>
            <Text style={styles.contactLabel}>{i18n.t('contact.main_office','Main Office')} </Text>
            <Text style={styles.contactValue}>
              Rajnandini Tower Dighi, Pune 411015
            </Text>
          </View>
        </View>

        <View style={styles.contactRow}>
          <Icon name="mail" size={18} color={colors.teal} />
          <View style={{ flex: 1 }}>
            <Text style={styles.contactLabel}>{i18n.t('contact.official_email','Official Email')} </Text>
            <Text style={[styles.contactValue, { color: colors.teal }]} onPress={() => Linking.openURL('mailto:support@gharkapaisa.in')}>support@gharkapaisa.in</Text>
          </View>
        </View>

        <View style={styles.contactRow}>
          <Icon name="phone" size={18} color={colors.teal} />
          <View style={{ flex: 1 }}>
            <Text style={styles.contactLabel}>{i18n.t('contact.customer_helpline','Customer Helpline')} </Text>
            <Text style={[styles.contactValue, { color: colors.teal }]} onPress={() => Linking.openURL('tel:9270319438')}>9270319438</Text>
          </View>
        </View>
      </Card>

      {/* Query Form */}
      <Card style={[styles.card, { marginTop: spacing.md }]}>
        <Text style={styles.cardTitle}>{i18n.t('contact.send_us_a_message','Send us a Message')} </Text>
        <Text style={styles.cardSubtitle}>
          Have questions about loans, partner earnings, or credit cards? Fill out the form below.
        </Text>

        <Text style={styles.inputLabel}>{i18n.t('contact.your_full_name','Your Full Name *')} </Text>
        <TextInput
          style={styles.textInput}
          placeholder={i18n.t('contact.e_g_ramesh_kumar','e.g. Ramesh Kumar')}
          placeholderTextColor={colors.textLight}
          value={name}
          onChangeText={setName}
        />

        <Text style={styles.inputLabel}>{i18n.t('contact.email_or_mobile_number','Email or Mobile Number *')} </Text>
        <TextInput
          style={styles.textInput}
          placeholder={i18n.t('contact.e_g_ramesh_gmail_com_or_9876543210','e.g. ramesh@gmail.com or 9876543210')}
          placeholderTextColor={colors.textLight}
          value={emailOrPhone}
          onChangeText={setEmailOrPhone}
        />

        <Text style={styles.inputLabel}>{i18n.t('contact.subject','Subject')} </Text>
        <TextInput
          style={styles.textInput}
          placeholder={i18n.t('contact.e_g_partner_onboarding_inquiry','e.g. Partner onboarding inquiry')}
          placeholderTextColor={colors.textLight}
          value={subject}
          onChangeText={setSubject}
        />

        <Text style={styles.inputLabel}>{i18n.t('contact.message','Message *')} </Text>
        <TextInput
          style={[styles.textInput, { height: 90, textAlignVertical: 'top' }]}
          placeholder={i18n.t('contact.describe_your_query_in_detail','Describe your query in detail...')}
          placeholderTextColor={colors.textLight}
          value={message}
          onChangeText={setMessage}
          multiline
          numberOfLines={4}
        />

        <Button
          title={i18n.t('contact.send_message','Send Message')}
          onPress={handleSubmit}
          loading={submitting}
          style={{ marginTop: spacing.md }}
        />
      </Card>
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
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginTop: spacing.sm,
    backgroundColor: colors.bgSecondary,
    padding: spacing.sm,
    borderRadius: 8,
  },
  contactLabel: {
    fontSize: 10,
    color: colors.textLight,
    fontWeight: '600',
  },
  contactValue: {
    fontSize: 12,
    color: colors.text,
    fontWeight: '700',
    marginTop: 2,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
    marginTop: spacing.xs,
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
    marginBottom: 4,
  },
});
