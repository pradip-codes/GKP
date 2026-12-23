import React, { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import apiClient from '../services/api';
import { useTheme } from '../contexts/ThemeContext';
import { exportCsvFile } from '../utils/csvExport';
import { apiError, KitButton, Sheet } from './ScreenKit';

const MAX_ROWS = 500;
const MAX_BYTES = 5 * 1024 * 1024; // the server's upload limit

interface Checked { total: number; valid: number; skipped: number; preview: string[][] }

/** Same rules as the server: a header row, plain comma-separated values, no quoted cells. */
function checkCsv(raw: string): Checked | string {
  const text = raw.replace(/^\uFEFF/, '');
  const lines = text.split('\n').filter((l) => l.trim());
  if (lines.length < 2) return 'The file needs a header row and at least one customer.';
  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const name = headers.indexOf('customer_name');
  const mobile = headers.indexOf('mobile');
  const product = headers.indexOf('product_name');
  if (name < 0 || mobile < 0 || product < 0) return 'The header row must contain customer_name, mobile and product_name.';
  if (lines.length - 1 > MAX_ROWS) return `A file can have at most ${MAX_ROWS} customers.`;
  if (text.includes('"')) return 'Quoted values are not supported. Remove the quotes and any commas inside a value, then try again.';
  const rows = lines.slice(1).map((l) => l.split(',').map((c) => c.trim()));
  const badMobile = rows.findIndex((r) => r[name] && r[mobile] && !/^[6-9]\d{9}$/.test(r[mobile]));
  if (badMobile >= 0) return `Row ${badMobile + 2}: "${rows[badMobile][mobile]}" is not a valid 10-digit mobile number.`;
  const good = rows.filter((r) => r[name] && r[mobile] && r[product]);
  if (!good.length) return 'No row has a customer name, mobile number and product name.';
  return {
    total: rows.length,
    valid: good.length,
    skipped: rows.length - good.length,
    preview: good.slice(0, 5).map((r) => [r[name], r[mobile], r[product]]),
  };
}

export default function ImportApplicationsModal({ visible, onClose, onImported }: { visible: boolean; onClose: () => void; onImported: () => void }) {
  const { colors } = useTheme();
  const [file, setFile] = useState<{ uri: string; name: string } | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => {
    if (busy) return;
    setFile(null); setChecked(null); setError('');
    onClose();
  };

  const pick = async () => {
    setError(''); setChecked(null); setFile(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/comma-separated-values', '*/*'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.length) return;
      const asset = picked.assets[0];
      if (!/\.csv$/i.test(asset.name || '')) return setError('Choose a .csv file.');
      if (asset.size && asset.size > MAX_BYTES) return setError('The file is larger than 5 MB.');
      const result = checkCsv(await FileSystem.readAsStringAsync(asset.uri));
      if (typeof result === 'string') return setError(result);
      setFile({ uri: asset.uri, name: asset.name });
      setChecked(result);
    } catch (e) {
      setError(apiError(e, 'Could not read this file'));
    }
  };

  const upload = async () => {
    if (!file || busy) return;
    setBusy(true); setError('');
    try {
      const form = new FormData();
      form.append('file', { uri: file.uri, name: file.name, type: 'text/csv' } as any);
      const res = await apiClient.post('/applications/import', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 });
      const { imported = 0, total_rows = 0, skipped = [] } = res.data?.data || {};
      const reasons = skipped.slice(0, 8).map((x: any) => `Row ${x.row}: ${x.reason}`);
      if (skipped.length > reasons.length) reasons.push(`and ${skipped.length - reasons.length} more`);
      setFile(null); setChecked(null);
      onImported();
      onClose();
      Alert.alert('Import finished', [`${imported} of ${total_rows} applications imported.`, ...reasons].join('\n'));
    } catch (e) {
      setError(apiError(e, 'Import failed'));
    } finally {
      setBusy(false);
    }
  };

  const template = () => {
    exportCsvFile('applications_import_template.csv', 'customer_name,mobile,product_name\n', 'Import template')
      .catch((e: any) => setError(apiError(e, 'Could not create the template')));
  };

  return (
    <Sheet
      visible={visible}
      title="Import applications"
      onClose={close}
      footer={<><KitButton title="Cancel" onPress={close} outline flex disabled={busy} /><KitButton title={checked ? `Import ${checked.valid}` : 'Import'} onPress={upload} busy={busy} disabled={!file} flex /></>}
    >
      <Text style={{ color: colors.textMid, fontSize: 13, lineHeight: 19, marginBottom: 14 }}>
        Upload a CSV with the columns customer_name, mobile and product_name. Write each product name exactly as it appears in the product list.
      </Text>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
        <KitButton title="Choose CSV" icon="upload-cloud" onPress={pick} disabled={busy} flex />
        <KitButton title="Template" icon="download" onPress={template} outline disabled={busy} flex />
      </View>
      {!!error && <Text style={{ color: colors.error, fontSize: 13, marginBottom: 12 }}>{error}</Text>}
      {file && checked && (
        <View>
          <Text style={{ fontWeight: '800', color: colors.text, fontSize: 13 }}>{file.name}</Text>
          <Text style={{ color: colors.textMid, fontSize: 12, marginBottom: 10 }}>
            {checked.valid} of {checked.total} rows ready{checked.skipped ? ` • ${checked.skipped} incomplete, will be skipped` : ''}
          </Text>
          {checked.preview.map((r, i) => (
            <View key={i} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>{r[0]}</Text>
              <Text style={{ color: colors.textLight, fontSize: 12 }}>{[r[1], r[2]].filter(Boolean).join(' • ')}</Text>
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}
