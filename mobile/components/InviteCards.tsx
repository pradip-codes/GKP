import React, { useState } from 'react';
import { Alert, Clipboard, Linking, Share, Text, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { Icon } from './Icon';
import { KitButton } from './ScreenKit';

// Same registration pages as the website's invite pop-up
const INVITES = [
  { key: 'employee', icon: 'person-add', title: 'Invite Employee / Candidate', text: 'For someone who wants to work with us.', role: 'Candidate Employee', path: 'careers/register' },
  { key: 'partner', icon: 'handshake', title: 'Invite Partner', text: 'For someone who wants to join as a partner / DSA.', role: 'Partner', path: 'partner/register' },
];

/** The employee's two invite links. Without a referral ID nobody would be credited, so no link is shown then. */
export function InviteCards({ code }: { code: string }) {
  const { colors } = useTheme();
  const [copied, setCopied] = useState('');

  const copy = (key: string, value: string) => {
    Clipboard.setString(value);
    setCopied(key);
    setTimeout(() => setCopied(''), 2500);
  };

  if (!code) return <Text style={{ fontSize: 13, color: colors.textMid, marginBottom: 14 }}>Your referral ID was not found, so invite links are not available. Pull down to refresh, or contact HR.</Text>;

  return (
    <View>
      {INVITES.map((item) => {
        const link = `https://gharkapaisa.in/${item.path}?ref=${encodeURIComponent(code)}`;
        const message = `Join GharKaPaisa as a ${item.role}! Register using my official referral code (${code}): ${link}`;
        return (
          <View key={item.key} style={{ borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 14, marginBottom: 14, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}>
                <Icon name={item.icon} size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{item.title}</Text>
                <Text style={{ fontSize: 12.5, color: colors.textMid, marginTop: 1 }}>{item.text}</Text>
              </View>
            </View>
            <Text selectable numberOfLines={2} style={{ fontSize: 12.5, color: colors.textMid, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg, padding: 10 }}>{link}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <KitButton title={copied === item.key ? 'Copied' : 'Copy'} icon={copied === item.key ? 'check' : 'copy'} outline flex onPress={() => copy(item.key, link)} />
              <KitButton title="Share" icon="share-2" outline flex onPress={() => { Share.share({ message }).catch(() => {}); }} />
              <KitButton title="WhatsApp" icon="whatsapp" flex
                onPress={() => { Linking.openURL(`https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`).catch(() => Alert.alert('WhatsApp', 'Could not open WhatsApp.')); }} />
            </View>
          </View>
        );
      })}
    </View>
  );
}
