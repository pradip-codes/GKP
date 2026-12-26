// SBI service areas. The data files are copies of frontend/src/data (sbi / s8 _pincodes_with_city.json): pincode -> city.
import sbiData from '../data/sbi_pincodes.json';
import s8Data from '../data/s8_pincodes.json';

const SBI: Record<string, string> = sbiData;
const S8: Record<string, string> = s8Data;
const has = (map: Record<string, string>, pin: string) => Object.prototype.hasOwnProperty.call(map, pin);

export const isSbiPincodeValid = (pin: string) => has(SBI, pin) || has(S8, pin);
export const sbiPincodeCity = (pin: string) => SBI[pin] || S8[pin] || '';

/** First 10 serviced pincodes that start with the typed digits. */
export const suggestSbiPincodes = (typed: string): [string, string][] => {
  const found: [string, string][] = [];
  if (!typed) return found;
  for (const pin of Object.keys(SBI)) {
    if (pin.startsWith(typed)) found.push([pin, SBI[pin]]);
    if (found.length === 10) break;
  }
  return found;
};

const negativeLabel = (city: string) => (city ? `Yes (S8 Area - ${city.toUpperCase()})` : 'Yes (S8 Area)');

/** Value of the Negative Area field for a pincode. */
export const negativeAreaOf = (pin: string) => (has(S8, pin) ? negativeLabel(S8[pin].trim()) : 'No');

export const negativeAreaOptions = (): string[] => [
  'No',
  'Yes (S8 Area)',
  ...Array.from(new Set(Object.values(S8).map((c) => c.trim().toUpperCase()).filter(Boolean))).sort().map(negativeLabel),
];
