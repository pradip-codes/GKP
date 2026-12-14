import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { Icon } from '../Icon';
import { bankCardBase } from './bankCards';

interface Props {
  visible: boolean;
  bank: any;
  sbi: boolean;
  onClose: () => void;
}

export const BankCardReportsModal: React.FC<Props> = ({ visible, bank, sbi, onClose }) => {
  const { colors: C } = useTheme();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!visible || !bank) return;
    let cancelled = false;
    setLoading(true); setData(null); setErrorMsg('');
    apiClient.get(`${bankCardBase(sbi)}/reports`, { params: sbi ? {} : { bank_id: bank.id } })
      .then(res => { if (!cancelled) setData(res.data?.data || {}); })
      .catch(e => { if (!cancelled) setErrorMsg(e?.response?.data?.message || 'Could not load the report'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [visible, bank, sbi]);

  // SBI nests its counts under `stats` with different names
  const s = data?.stats;
  const metrics: [string, any][] = [
    ['Total', s ? s.totalApplications : data?.total_applications],
    ['Approved', s ? s.approved : data?.approved_count],
    ['Declined', s ? s.declined : data?.declined_count],
    ['PAN pending', s ? s.pendingPAN : data?.pending_pan],
    ['QD pending', s ? s.pendingQD : data?.pending_qd],
    ['Income pending', s ? s.pendingIncome : data?.pending_income],
    ['V-KYC pending', s ? s.pendingVKYC : data?.pending_vkyc],
    ['Dispatch pending', s ? s.pendingDispatch : data?.pending_dispatch],
  ];
  const lists: [string, any[], string][] = [
    ['By executive', data?.executivePerformance || [], 'executive_name'],
    ['By day', [...(data?.dailyVolume || [])].reverse(), 'date_label'],
    ['By month', [...(data?.monthlyVolume || [])].reverse(), 'month_label'],
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, height: '85%' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '800', color: C.text }} numberOfLines={1}>{bank?.name || bank?.bank_name} Report</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close"><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
          </View>
          {loading ? <ActivityIndicator color={C.primary} style={{ marginTop: 30 }} /> : errorMsg ? (
            <Text style={{ color: C.danger, textAlign: 'center', marginTop: 30 }}>{errorMsg}</Text>
          ) : data && (
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 }}>
                {metrics.map(([label, value]) => (
                  <View key={label} style={{ width: '48.5%', borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 12 }}>
                    <Text style={{ fontSize: 20, fontWeight: '800', color: C.text }}>{Number(value || 0).toLocaleString('en-IN')}</Text>
                    <Text style={{ fontSize: 12, color: C.textLight, marginTop: 2 }}>{label}</Text>
                  </View>
                ))}
              </View>
              {lists.map(([title, rows, key]) => rows.length > 0 && (
                <View key={title} style={{ marginTop: 20 }}>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: C.text, marginBottom: 6 }}>{title}</Text>
                  {rows.map((r: any, i: number) => (
                    <View key={`${r[key]}-${i}`} style={{ flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.border }}>
                      <Text style={{ flex: 1, fontSize: 13, color: C.text }}>{r[key]}</Text>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: C.text }}>{Number(r.count || 0).toLocaleString('en-IN')}</Text>
                    </View>
                  ))}
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};
