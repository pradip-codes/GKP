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

/** What a card loan or Smart EMI lead asks for; null for every other product. */
export const loanRequestOf = (p: any): { amountKey: string; amountLabel: string; tenures: string[] } | null => {
  const category = String(p.category || p.product_category || '').toLowerCase().trim();
  if (!LOAN_ON_CARD.includes(category)) return null;
  const isEmi = category === 'eoc' || category === 'smart_emi' || /^eoc$|smart.*emi/i.test(String(p.sub_category || '').trim());
  return isEmi
    ? { amountKey: 'smart_emi_amount', amountLabel: 'Smart EMI amount (₹) *', tenures: ['6 Months', '1 Year', '2 Years', '3 Years', '4 Years'] }
    : { amountKey: 'loan_required_amount', amountLabel: 'Loan amount required (₹) *', tenures: ['6 Months', '1 Year', '2 Years', '3 Years', '4 Years', '5 Years'] };
};

export interface ProcessOption {
  id: ProcessType;
  title: string;
  text: string;
  icon: string;
}

export const processOptions = (r: BankRules): ProcessOption[] => {
  if (r.insurance) return [];
  const adobe = r.hdfcBank || r.tataHdfc;
  const options: ProcessOption[] = [
    { id: 'lead_punching', title: 'Punch lead', text: 'Adds the lead to Applications for our team to process.', icon: 'clipboard' },
    { id: 'linked_share', title: 'Share link', text: 'Creates a link and opens WhatsApp to send it.', icon: 'share-2' },
    adobe
      ? { id: 'direct_bank', title: 'Adobe direct bank process', text: "Opens the bank's Adobe application form.", icon: 'external-link' }
      : { id: 'direct_bank', title: 'Direct bank process', text: "Opens the bank's own application page.", icon: 'external-link' },
  ];
  if (r.hdfcBank) {
    options.push({ id: 'co_browsing', title: 'Card Assist (Co-Browsing)', text: 'Opens the bank portal to guide the customer live.', icon: 'headset' });
  } else if (!r.tataHdfc) {
    options.push({ id: 'physical_process', title: 'Physical process', text: 'Creates a detail sheet for offline verification.', icon: 'file-text' });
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
