// Products grouped by company and by type, for the partner Credit Card, Loans and Insurance pages.
// Counts and the list opened from a tile use the same functions, so they always agree.

export interface ProductTile {
  key: string;
  name: string;
  count: number;
  logo?: string;
  accent: string;
  isPsu?: boolean;
  icon?: string;
}

const bankText = (p: any) => `${p.bank_name || ''} ${p.bank_code || ''}`.toLowerCase();

const INSURERS: [RegExp, string][] = [
  [/hdfc ergo/i, 'HDFC ERGO'], [/icici lombard/i, 'ICICI Lombard'], [/icici pru/i, 'ICICI Prudential'],
  [/star health/i, 'Star Health'], [/tata aig/i, 'Tata AIG'], [/tata aia/i, 'Tata AIA'], [/sbi life/i, 'SBI Life'],
  [/sbi general/i, 'SBI General'], [/hdfc life/i, 'HDFC Life'], [/bajaj allianz/i, 'Bajaj Allianz'], [/\blic\b/i, 'LIC'],
];

/** An insurance plan belongs to its insurer: some have no bank, others only the insurer's parent bank. */
const companyName = (group: string, p: any): string => {
  if (group !== 'insurance') return p.bank_name || p.bank_code || '';
  const text = `${p.insurance_provider || ''} ${p.name || p.product_name || ''}`;
  return INSURERS.find(([re]) => re.test(text))?.[1] || p.insurance_provider || p.bank_name || 'Other';
};

export const companyKey = (group: string, p: any) =>
  group === 'insurance' ? companyName(group, p).toLowerCase() : String(p.bank_id || p.bank_name || p.bank_code || 'other');

const PSU_BANKS = /state bank|\bsbi\b|baroda|\bbob\b|punjab national|canara|union bank of india|bank of india|indian bank|central bank|uco bank|maharashtra/i;

const ACCENTS: [RegExp, string][] = [
  [/hdfc/i, '#0F4C81'], [/state bank|sbi/i, '#0284C7'], [/icici/i, '#EA580C'], [/axis/i, '#BE123C'],
  [/indusind/i, '#991B1B'], [/idfc/i, '#B91C1C'], [/kotak/i, '#DC2626'], [/baroda/i, '#C2410C'],
  [/^au\b/i, '#B45309'], [/rbl/i, '#1D4ED8'], [/yes/i, '#15803D'], [/federal/i, '#1E40AF'],
  [/scapia/i, '#6366F1'], [/roar/i, '#DC2626'],
];
const accentOf = (name: string) => ACCENTS.find(([re]) => re.test(name))?.[1] || '#0D5CAB';

/** One tile per bank, lender or insurer that has products, in the order the banks list gives (then by name). */
export const groupByCompany = (group: string, products: any[], banks: any[] = []): ProductTile[] => {
  const position = new Map(banks.map((b, i) => [String(b.id), i]));
  const info = new Map(banks.map((b) => [String(b.id), b]));
  const tiles = new Map<string, ProductTile>();
  products.forEach((p) => {
    const key = companyKey(group, p);
    const tile = tiles.get(key);
    if (tile) {
      tile.count += 1;
      return;
    }
    const name = info.get(key)?.name || companyName(group, p) || 'Other';
    tiles.set(key, {
      key, name, count: 1,
      logo: info.get(key)?.logo_url || p.bank_logo || (group === 'insurance' ? p.logo || p.image_url : undefined) || undefined,
      accent: accentOf(name),
      isPsu: PSU_BANKS.test(name),
    });
  });
  const at = (t: ProductTile) => position.get(t.key) ?? Number.MAX_SAFE_INTEGER;
  return Array.from(tiles.values()).sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name));
};

interface ProductType {
  key: string;
  name: string;
  accent: string;
  icon?: string;
  match: (p: any) => boolean;
}

const productText = (p: any) =>
  `${p.category || ''} ${p.sub_category || ''} ${p.name || p.product_name || ''}`.toLowerCase().replace(/[-_]/g, ' ');
const cardText = (p: any) => `${p.name || p.product_name || ''} ${bankText(p)}`.toLowerCase();
const byText = (re: RegExp) => (p: any) => re.test(productText(p));

const LOAN_TYPES: ProductType[] = [
  { key: 'home', name: 'Home Loan', accent: '#059669', icon: 'home', match: byText(/home loan|housing loan/) },
  { key: 'business', name: 'Business Loan', accent: '#7C3AED', icon: 'business', match: byText(/business|msme|\bsme\b/) },
  { key: 'property', name: 'Loan Against Property', accent: '#B45309', icon: 'business', match: byText(/property|mortgage|\blap\b|^lac\b/) },
  { key: 'gold', name: 'Gold Loan', accent: '#C2410C', icon: 'diamond', match: byText(/gold loan/) },
  { key: 'vehicle', name: 'Vehicle Loan', accent: '#0369A1', icon: 'car', match: byText(/\bcar\b|vehicle|auto loan|bike|two wheeler/) },
  { key: 'education', name: 'Education Loan', accent: '#4338CA', icon: 'document-text', match: byText(/education|student/) },
];
// Everything that is not one of the types above
const PERSONAL_LOAN: ProductType = {
  key: 'personal', name: 'Personal Loan', accent: '#0D5CAB', icon: 'cash', match: (p) => !LOAN_TYPES.some((t) => t.match(p)),
};

const INSURANCE_TYPES: ProductType[] = [
  { key: 'health', name: 'Health Insurance', accent: '#059669', icon: 'medkit', match: byText(/health|mediclaim/) },
  { key: 'life', name: 'Life Insurance', accent: '#0D5CAB', icon: 'shield', match: byText(/\blife\b/) },
  { key: 'term', name: 'Term Insurance', accent: '#7C3AED', icon: 'receipt', match: byText(/\bterm\b/) },
  { key: 'motor', name: 'Motor Insurance', accent: '#BE123C', icon: 'car', match: byText(/motor|vehicle|\bcar\b|bike/) },
  { key: 'general', name: 'General Insurance', accent: '#B45309', icon: 'umbrella', match: byText(/general|travel/) },
];

// Same co-brand cards as the website. Tata Neu HDFC means the co-brand bank's own cards, as there.
const CO_BRANDS: ProductType[] = [
  { key: 'tata-hdfc', name: 'Tata Neu HDFC', accent: '#0F4C81', match: (p) => /tata.*hdfc/.test(bankText(p)) },
  { key: 'tata-sbi', name: 'Tata Neu SBI', accent: '#1B5E9E', match: (p) => /tata/.test(cardText(p)) && /sbi/.test(cardText(p)) },
  { key: 'scapia', name: 'Scapia', accent: '#6366F1', match: (p) => /scapia/.test(cardText(p)) },
  { key: 'city-union', name: 'City Union Bank', accent: '#059669', match: (p) => /city union/.test(cardText(p)) },
  { key: 'yes-pop', name: 'YES POP', accent: '#16A34A', match: (p) => /yes pop/.test(cardText(p)) },
  { key: 'yes-zagg', name: 'YES Zagg', accent: '#15803D', match: (p) => /yes zag/.test(cardText(p)) },
  { key: 'roar', name: 'Roar Bank', accent: '#DC2626', match: (p) => /roar/.test(cardText(p)) },
];

/** The words and types each page uses. Only these categories open with tiles. */
export const GROUP_PAGES: Record<string, {
  title: string; hint: string; companies: string; types: string; unit: string; explore: string;
  typeList: ProductType[]; bankFilter?: boolean;
}> = {
  credit_card: { title: 'Credit Cards', hint: 'Choose a bank to see its cards', companies: 'Banks', types: 'Co-Brand Cards', unit: 'Card Variant', explore: 'Explore Cards', typeList: CO_BRANDS, bankFilter: true },
  loans: { title: 'Loans', hint: 'Choose a lender or loan type', companies: 'Banks & Lenders', types: 'Loan Types', unit: 'Loan Offer', explore: 'Explore Offers', typeList: [PERSONAL_LOAN, ...LOAN_TYPES] },
  insurance: { title: 'Insurance', hint: 'Choose a company or insurance type', companies: 'Companies', types: 'Insurance Types', unit: 'Plan', explore: 'Explore Plans', typeList: INSURANCE_TYPES },
};

/** Types without products stay visible, as in the employee panel, but the page shows them as coming soon. */
export const groupByType = (group: string, products: any[]): ProductTile[] =>
  (GROUP_PAGES[group]?.typeList || [])
    .map(({ key, name, accent, icon, match }) => ({ key, name, accent, icon, count: products.filter(match).length }))
    .filter((t) => t.count > 0 || group !== 'credit_card');

export const isOfType = (group: string, p: any, key: string) => !!GROUP_PAGES[group]?.typeList.find((t) => t.key === key)?.match(p);
export const typeName = (group: string, key: string) => GROUP_PAGES[group]?.typeList.find((t) => t.key === key)?.name;
