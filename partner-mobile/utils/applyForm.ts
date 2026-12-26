// What the Apply form shows for each bank. Same rules as the website:
// frontend/src/modules/partner/products/PartnerProducts.jsx. Keep both in step.
import { isInsurance } from './insuranceForm';
import { isSbiPincodeValid } from './sbiPincodes';

export type ProcessType = 'lead_punching' | 'linked_share' | 'direct_bank' | 'co_browsing' | 'physical_process';

const HDFC_ID = 'f0b5742d-f04d-4a91-b162-6009ddf6e345';
const TATA_HDFC_ID = '1eacfa67-1187-48c7-adde-8a6edcfe9969';
const SBI_ID = 'e7c2c604-139d-4fcf-a87c-695633535a02';
const LOAN_ON_CARD = ['loc', 'eoc', 'loc_eoc', 'loan_on_credit_card', 'smart_emi', 'loan_on_card', 'card_on_loan'];

export const CO_BROWSING_URL = 'https://agentapp.ddp.hdfcbank.com/dsa-agent-portal/welcome';

const upper = (v: any) => String(v || '').toUpperCase();

export interface BankRules {
  insurance: boolean;
  sbi: boolean;
  hdfcBank: boolean;
  tataHdfc: boolean;
  tataNeu: boolean;
  hdfcCard: boolean;
}

export const bankRules = (p: any): BankRules => {
  const insurance = isInsurance(p);
  const bankOrName = upper(p.bank_name || p.bank_code || p.name);
  const name = upper(p.name);
  const category = String(p.category || '').toLowerCase();
  const isCard = !LOAN_ON_CARD.includes(category) && !category.includes('loan') && !category.includes('insurance');
  const tataHdfc = p.bank_id === TATA_HDFC_ID || (bankOrName.includes('TATA') && bankOrName.includes('HDFC'));
  const hdfcBank = p.bank_id === HDFC_ID || (upper(p.bank_name || p.bank_code) === 'HDFC' && !bankOrName.includes('TATA'));
  return {
    insurance,
    sbi: !insurance && (p.bank_id === SBI_ID || upper(p.bank_code) === 'SBI' || upper(p.bank_name).includes('SBI')),
    hdfcBank,
    tataHdfc,
    tataNeu: /TATA NEU (INFINITY|PLUS)/.test(name) && !name.includes('BUSINESS') && !name.includes('FLOATER'),
    hdfcCard: isCard && (hdfcBank || [p.bank_name, p.bank_code, p.name].some((v) => upper(v).includes('HDFC'))),
  };
};

export interface ProcessOption {
  id: ProcessType;
  title: string;
  text: string;
}

export const processOptions = (r: BankRules): ProcessOption[] => {
  if (r.insurance) return [];
  const adobe = r.hdfcBank || r.tataHdfc;
  const options: ProcessOption[] = [
    { id: 'lead_punching', title: '1. Lead punching only', text: 'Records lead directly into your Partner CRM & Applications queue for internal processing.' },
    { id: 'linked_share', title: '2. Linked share', text: 'Generates & opens a pre-filled WhatsApp share link embedded with the official bank URL.' },
    adobe
      ? { id: 'direct_bank', title: '3. Adobe direct bank process', text: 'Immediately opens the official Adobe application form portal for direct customer application.' }
      : { id: 'direct_bank', title: '3. Direct bank process', text: 'Immediately opens the official bank portal for direct customer application.' },
  ];
  if (r.hdfcBank) {
    options.push({ id: 'co_browsing', title: '4. Card Assist process (Co-Browsing)', text: 'Co-Browsing Card Assist process link for live customer guidance and application assist.' });
  } else if (!r.tataHdfc) {
    options.push({ id: 'physical_process', title: '4. Physical process', text: 'Generates SBI or Physical Process Detail Sheet template for physical offline customer verification.' });
  }
  return options;
};

export const SUBMIT_LABELS: Record<ProcessType, string> = {
  lead_punching: 'Punch Lead',
  linked_share: 'Generate & Share Link',
  direct_bank: 'Open Bank Portal',
  co_browsing: 'Generate Co-Browsing Link',
  physical_process: 'Generate Detail Sheet',
};

/** PAN is asked for SBI always, and for an HDFC card only when punching the lead. */
export const needsPan = (r: BankRules, process: ProcessType) => r.sbi || (r.hdfcCard && process === 'lead_punching');

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export const validateApply = (
  r: BankRules,
  process: ProcessType,
  f: { name: string; mobile: string; pan: string; pincode: string }
): Record<string, string> => {
  const errors: Record<string, string> = {};
  if (f.name.trim().length < 2) errors.name = 'Customer Name must be at least 2 characters.';
  if (!/^[6-9]\d{9}$/.test(f.mobile)) errors.mobile = 'Please enter a valid 10-digit mobile number.';
  if (needsPan(r, process) && !PAN.test(f.pan.trim())) errors.pan = 'Please enter a valid 10-character PAN Card number (e.g. ABCDE1234F).';
  if (r.sbi) {
    if (!/^\d{6}$/.test(f.pincode)) errors.pincode = 'Please enter a valid 6-digit Pincode.';
    else if (!isSbiPincodeValid(f.pincode)) errors.pincode = "You can't add lead for this pincode";
  }
  return errors;
};

/** The bank page of a product. HDFC links differ per card, so there the card's own link comes first. */
export const bankPageOf = (p: any): string => {
  const card = p.partner_url || p.application_url || p.apply_url || p.redirect_url || p.public_url;
  const links = `${upper(p.bank_name)} ${upper(p.bank_code)} ${upper(p.name)}`.includes('HDFC') ? [card, p.bank_direct_process_link] : [p.bank_direct_process_link, card];
  return links.map((l) => String(l || '').trim()).find((l) => /^https?:\/\/\S+$/i.test(l)) || '';
};
