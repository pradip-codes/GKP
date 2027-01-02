/**
 * Bank + designation incentive calculation (no database access).
 *
 * Applies to incentive months from go-live; earlier months keep the rules of employeeIncentiveRules.js.
 *  - A card counts only with status APPROVED and App File Generated = Yes.
 *  - Target missed: that bank pays ₹0. Other banks are not affected.
 *  - Priority category cards fill the target first. Cards up to the target pay ₹0, only the cards above it earn.
 *  - With slabs: the slabs count the cards above the target. Target 25 with 1-5 at ₹100 and 6+ at ₹150:
 *    25 cards = ₹0, 28 cards = 3 × 100 = ₹300, 33 cards = (5 × 100) + (3 × 150) = ₹950. Category rates are not added.
 *  - Without slabs: every card above the target earns its category rate.
 */
const DEFAULT_GO_LIVE_MONTH = '2026-12';
const DESIGNATIONS = ['TC', 'TL', 'MANAGER', 'SENIOR_MANAGER'];

/** First month ('YYYY-MM') paid through salary under these rules. */
const goLiveMonth = () => {
  const configured = String(process.env.INCENTIVE_GO_LIVE_MONTH || '').trim();
  return /^20\d{2}-(0[1-9]|1[0-2])$/.test(configured) ? configured : DEFAULT_GO_LIVE_MONTH;
};
const monthKey = (year, month) => `${parseInt(year, 10)}-${String(parseInt(month, 10)).padStart(2, '0')}`;
const isGoLiveMonth = (key) => /^\d{4}-\d{2}/.test(String(key || '')) && String(key).slice(0, 7) >= goLiveMonth();

const money = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
const words = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Managers of other departments are not part of the sales hierarchy
const NON_SALES = /\b(hr|human resources?|it|accounts?|accountant|finance|operations?|operational|admin|administrative|kyc|marketing|branch head|branch manager)\b/;

/** 'TC' | 'TL' | 'MANAGER' | 'SENIOR_MANAGER', or null for staff outside the sales hierarchy. */
const designationCode = (designation, hierarchyLevel) => {
  const read = (value) => {
    const text = words(value);
    if (/\b(senior|sr) manager\b/.test(text)) return 'SENIOR_MANAGER';
    if (/\bmanager\b/.test(text)) return 'MANAGER';
    if (/\b(tl|team lead|team leader)\b/.test(text)) return 'TL';
    if (/\b(tc|tele ?callers?|tele ?calling|tele ?sales)\b/.test(text)) return 'TC';
    return null;
  };
  if (NON_SALES.test(words(designation))) return null;
  return read(designation) || read(hierarchyLevel);
};

const categoriesOf = (rule) => (Array.isArray(rule?.card_categories) ? rule.card_categories : []);
const slabsOf = (rule) => (Array.isArray(rule?.target_slabs) ? rule.target_slabs : []);
const priorityCategory = (rule) => rule?.priority_category
  || categoriesOf(rule).find((c) => c.is_priority)?.category
  || categoriesOf(rule)[0]?.category
  || null;
const categoryRate = (rule, category) =>
  Number(categoriesOf(rule).find((c) => words(c.category) === words(category))?.incentive_rate || 0);

const isAllCards = (category) => ['all cards', 'all card', 'all'].includes(words(category));
// Other spellings of the same category. Card names (Regalia, SimplySAVE, ...) are deliberately not guessed.
const CATEGORY_ALIASES = {
  ntb: ['new to bank', 'new customer', 'new'],
  etb: ['existing to bank', 'existing customer', 'existing'],
  etcc: ['existing credit card', 'existing to credit card'],
  'multi card': ['multicard', 'multi'],
  'premium mix': ['premium'],
  'super premium': ['superpremium']
};

/**
 * Category of a card. `sources` = texts describing it (dump columns, metadata, product), best first.
 * No match: the rule's priority category (matched = false).
 */
const classifyCard = (rule, sources = []) => {
  const categories = categoriesOf(rule).map((c) => c.category);
  const all = categories.find(isAllCards);
  // Longest name first, so "Super Premium" is not read as "Premium"
  const named = categories.filter((c) => !isAllCards(c)).sort((a, b) => words(b).length - words(a).length);
  for (const source of sources) {
    const text = words(source);
    if (!text) continue;
    const found = named.find((c) => text === words(c))
      || named.find((c) => ` ${text} `.includes(` ${words(c)} `))
      || named.find((c) => (CATEGORY_ALIASES[words(c)] || []).includes(text));
    if (found) return { category: found, matched: true };
  }
  if (all) return { category: all, matched: true };
  return { category: priorityCategory(rule), matched: false };
};

/** Slab rate of the n-th card above the target (1-based). A slab covers the cards after min_target up to and including max_target. */
const slabRate = (rule, sequence) => {
  const slab = slabsOf(rule).find((s) => sequence > Number(s.min_target || 0)
    && (s.max_target === null || s.max_target === undefined || s.max_target === '' || sequence <= Number(s.max_target)));
  return Number(slab?.incentive || 0);
};

/** { target, ineligible }. A salary-based target without a salary cannot be worked out: not eligible, no shortfall. */
const targetOf = (rule, monthlyGross) => {
  if (String(rule.target_type).toUpperCase() !== 'SALARY_BASED') return { target: Number(rule.fixed_target || 0), ineligible: false };
  if (!(Number(monthlyGross) > 0)) return { target: 0, ineligible: true };
  return { target: Math.floor(Number(monthlyGross) / Number(rule.salary_divisor || 1000)), ineligible: false };
};

/**
 * Incentive of one bank in one month.
 * @param {object} rule bank_designation_incentive_rules row
 * @param {Array<{ id, created_at, sources: string[] }>} cards eligible cards
 */
const calculateBank = (rule, cards, monthlyGross) => {
  const { target, ineligible } = targetOf(rule, monthlyGross);
  const priority = words(priorityCategory(rule));
  const ranked = cards
    .map((card) => ({ card, ...classifyCard(rule, card.sources) }))
    .sort((a, b) => (words(a.category) === priority ? 0 : 1) - (words(b.category) === priority ? 0 : 1)
      || new Date(a.card.created_at) - new Date(b.card.created_at)
      || String(a.card.id).localeCompare(String(b.card.id)));
  const achieved = !ineligible && ranked.length >= target;
  const hasSlabs = slabsOf(rule).length > 0;
  const lines = ranked.map((line, index) => {
    const sequence = index + 1;
    let amount = 0;
    if (achieved && sequence > target) amount = hasSlabs ? slabRate(rule, sequence - target) : categoryRate(rule, line.category);
    return { ...line, sequence, amount: money(amount) };
  });
  return {
    target, ineligible, achieved, lines,
    count: ranked.length,
    shortfall: ineligible ? 0 : Math.max(0, target - ranked.length),
    gross: money(lines.reduce((sum, line) => sum + line.amount, 0))
  };
};

/**
 * Per-card rate a TL / Manager / Senior Manager loses for each missing card: the priority category rate
 * of their own rule, or the first slab's rate when that is not set.
 */
const recoveryRate = (rule) => {
  if (!rule) return 0;
  return money(categoryRate(rule, priorityCategory(rule)) || slabRate(rule, 1));
};

/**
 * Cards of a cross-sale product: no target. Once unlocked every card earns its category rate, from card 1.
 * A card without a known category counts as the first category (matched = false).
 */
const calculateCrossSale = (rule, cards, unlocked) => cards.map((card, index) => {
  const line = classifyCard(rule, card.sources);
  return { card, ...line, sequence: index + 1, amount: unlocked ? money(categoryRate(rule, line.category)) : 0 };
});

const ALL_CARDS = 'All Cards';
/**
 * The card categories a bank can be configured with, as [category, starting rate]. Usually one set; IDFC has two.
 * Tata co-brand cards are not HDFC cards here: only HDFC Bank itself has the HDFC categories.
 */
const bankCategorySets = (bankName) => {
  const bank = words(bankName);
  const direct = (rate = 0) => [[[ALL_CARDS, rate]]];
  if (/\btata/.test(bank) || /\b(insurance|life|general|ergo|lombard|capital)\b/.test(bank)) return direct();
  if (bank.replace(/\b(bank|ltd|limited|credit|cards?)\b/g, '').trim() === 'hdfc') return [[['Classic', 0], ['Premium Mix', 0], ['Super Premium', 0]]];
  if (/\baxis\b/.test(bank)) return [[['NTB', 0], ['ETB', 0], ['ETCC', 0]]];
  if (/\bsbi|\bstate bank of india\b/.test(bank)) return [[['Regular', 0], ['Multi Card', 0]]];
  if (/\bidfc\b/.test(bank)) return [[['NTB', 500], ['ETB', 0]], [[ALL_CARDS, 0]]];
  if (/\bindusind\b/.test(bank)) return direct(500);
  if (/\bbob(card)?\b|\bbank of baroda\b/.test(bank)) return direct(400);
  return direct();
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isAmount = (value) => value !== '' && value !== null && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1000000;
const isCount = (value) => value !== '' && value !== null && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 100000;
const lastDayOf = (date) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).toISOString().slice(0, 10);

/** A real calendar day as 'YYYY-MM-DD' (31 February is not one). */
const isDay = (value) => /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value) && value <= lastDayOf(value);

/**
 * Checks a rule sent by the Super Admin screen. Returns { rule } or { message }.
 * Older rules cover whole months. Plans (wholeMonths = false) can start and end on any day.
 */
const validateDesignationRule = (body = {}, { wholeMonths = true } = {}) => {
  const fail = (message) => ({ message });
  const designation = String(body.designation || '').toUpperCase();
  const targetType = String(body.target_type || 'FIXED').toUpperCase();
  const from = String(body.effective_from || '');
  const to = String(body.effective_to || '');
  const crossBank = body.cross_sale_bank_id || null;
  if (!UUID.test(body.bank_id || '')) return fail('Please select a bank');
  if (body.id && !UUID.test(body.id)) return fail('Invalid rule');
  if (!DESIGNATIONS.includes(designation)) return fail('Please select a designation');
  if (!['FIXED', 'SALARY_BASED'].includes(targetType)) return fail('Invalid target type');
  if (designation !== 'TC' && targetType !== 'FIXED') return fail('Salary-based targets are allowed only for TC');
  if (targetType === 'FIXED' && !(isCount(body.fixed_target) && Number(body.fixed_target) > 0)) return fail('Monthly target must be a whole number above zero');
  if (targetType === 'SALARY_BASED' && !(isAmount(body.salary_divisor) && Number(body.salary_divisor) > 0)) return fail('Salary divisor must be above zero');
  if (!isDay(from)) return fail('Please enter a valid From Date');
  if (!isDay(to)) return fail('Please enter a valid To Date');
  if (wholeMonths && (!from.endsWith('-01') || to !== lastDayOf(to))) return fail('The period must cover whole months');
  if (to < from) return fail('To Date cannot be before From Date');

  const categories = (Array.isArray(body.card_categories) ? body.card_categories : []).map((c) => ({
    category: String(c?.category || '').trim(), incentive_rate: c?.incentive_rate
  }));
  if (!categories.length || categories.some((c) => !c.category || c.category.length > 100 || !isAmount(c.incentive_rate))) {
    return fail('Every card category needs a valid incentive rate');
  }
  if (new Set(categories.map((c) => words(c.category))).size !== categories.length) return fail('Card categories must be different');
  const priority = String(body.priority_category || '').trim();
  if (!categories.some((c) => c.category === priority)) return fail('Please select the priority card category');

  if (crossBank && !UUID.test(crossBank)) return fail('Invalid cross-sale bank');
  if (crossBank && crossBank.toLowerCase() === body.bank_id.toLowerCase()) return fail('The cross-sale bank must be a different bank');
  if (!isAmount(body.cross_sale_incentive_rate ?? 0)) return fail('Invalid cross-sale rate');

  const slabs = [];
  for (const [index, slab] of (Array.isArray(body.target_slabs) ? body.target_slabs : []).entries()) {
    const unlimited = slab?.max_target === null || slab?.max_target === undefined || slab?.max_target === '';
    const previous = slabs[index - 1];
    if (!isCount(slab?.min_target) || !isAmount(slab?.incentive) || (!unlimited && !(isCount(slab.max_target) && Number(slab.max_target) > Number(slab.min_target)))) {
      return fail(`Slab ${index + 1} is not valid`);
    }
    // No gap and no overlap, so every card number has exactly one rate
    if (Number(slab.min_target) !== (previous ? previous.max_target : 0)) return fail(`Slab ${index + 1} must start right after the previous one`);
    slabs.push({ min_target: Number(slab.min_target), max_target: unlimited ? null : Number(slab.max_target), incentive: Number(slab.incentive) });
  }
  if (slabs.length && slabs[slabs.length - 1].max_target !== null) return fail('The last slab must be unlimited, or cards above it would earn nothing');

  return {
    rule: {
      id: body.id || null, bank_id: body.bank_id.toLowerCase(), designation, target_type: targetType,
      fixed_target: targetType === 'FIXED' ? Number(body.fixed_target) : 0,
      salary_divisor: targetType === 'SALARY_BASED' ? Number(body.salary_divisor) : 1000,
      card_categories: categories.map((c) => ({ category: c.category, incentive_rate: Number(c.incentive_rate), is_priority: c.category === priority })),
      priority_category: priority, cross_sale_bank_id: crossBank ? crossBank.toLowerCase() : null,
      cross_sale_incentive_rate: crossBank ? Number(body.cross_sale_incentive_rate || 0) : 0,
      target_slabs: slabs, effective_from: from, effective_to: to
    }
  };
};

const MAX_PLAN_PRODUCTS = 3;
const MAX_CROSS_SALES = 20;
const MAX_DESCRIPTION = 1000;
const INSURANCE_TYPES = ['HEALTH', 'LIFE', 'TERM', 'GENERAL', 'MOTOR'];
/** Plan items that are saved and shown, but not calculated or paid: the name of their one rate. */
const SETUP_RATES = { LOAN_ON_CARD: 'Per Case', INSURANCE: 'Per Policy' };

/** 'CREDIT_CARD' (also when nothing was sent), 'LOAN_ON_CARD', 'INSURANCE', or null. */
const itemCategory = (item) => {
  const category = item?.product_category || 'CREDIT_CARD';
  return ['CREDIT_CARD', ...Object.keys(SETUP_RATES)].includes(category) ? category : null;
};

/** A Loan on Card or Insurance item: one rate and an optional target (0 = none). Returns { item } or { message }. */
const readSetupItem = (sent, category, name) => {
  const rate = (Array.isArray(sent.card_categories) ? sent.card_categories : [])[0]?.incentive_rate ?? '';
  const target = sent.fixed_target || 0;
  if (!isAmount(rate)) return { message: `${name}: the rate must be a valid amount` };
  if (!isCount(target)) return { message: `${name}: the target must be a whole number, or empty for no target` };
  const insurance = category === 'INSURANCE';
  return {
    item: {
      product_category: category, bank_id: insurance ? null : String(sent.bank_id).toLowerCase(), insurance_type: insurance ? sent.insurance_type : null,
      fixed_target: Number(target), card_categories: [{ category: SETUP_RATES[category], incentive_rate: Number(rate) }]
    }
  };
};

/** Rates of one bank of a plan: exactly the categories of that bank. Returns { categories } or { message }. */
const readPlanRates = (list, bank) => {
  const sent = Array.isArray(list) ? list : [];
  const set = bankCategorySets(bank.name).find((s) => s.length === sent.length && s.every(([name]) => sent.some((c) => c?.category === name)));
  if (!set) return { message: `${bank.name}: the card categories do not belong to this bank` };
  if (sent.some((c) => !isAmount(c.incentive_rate))) return { message: `${bank.name}: every rate must be a valid amount` };
  return { categories: set.map(([name]) => ({ category: name, incentive_rate: Number(sent.find((c) => c.category === name).incentive_rate) })) };
};

/**
 * Checks a plan sent by the Super Admin screen. `banks`: Map of active banks by lower-case id.
 * The position in products is the priority: the first one is the First Priority product. Returns { plan } or { message }.
 */
const validateIncentivePlan = (body = {}, banks = new Map()) => {
  const products = Array.isArray(body.products) ? body.products : [];
  const crossSales = Array.isArray(body.cross_sales) ? body.cross_sales : [];
  const appliesTo = body.applies_to === 'ALL' ? 'ALL' : 'SELECTED';
  const employeeIds = appliesTo === 'ALL' ? [] : [...new Set((Array.isArray(body.employee_ids) ? body.employee_ids : []).map((id) => String(id).toLowerCase()))];
  if (body.id && !UUID.test(body.id)) return { message: 'Invalid plan' };
  if (appliesTo === 'SELECTED' && !employeeIds.length) return { message: 'Please select at least one employee' };
  if (employeeIds.some((id) => !UUID.test(id))) return { message: 'Invalid employee' };
  if (!products.length) return { message: 'Please add at least one product' };
  if (products.length > MAX_PLAN_PRODUCTS) return { message: `A plan can have at most ${MAX_PLAN_PRODUCTS} products` };
  if (crossSales.length > MAX_CROSS_SALES) return { message: 'Too many cross-sale products' };

  if (body.description !== undefined && body.description !== null && typeof body.description !== 'string') return { message: 'Invalid description' };
  // PostgreSQL text cannot hold a NUL character
  const description = (body.description || '').replace(/\0/g, '').replace(/\r\n?/g, '\n').trim() || null;
  if (description && description.length > MAX_DESCRIPTION) return { message: `The description can have at most ${MAX_DESCRIPTION} characters` };

  const all = [...products, ...crossSales];
  if (all.some((item) => !itemCategory(item))) return { message: 'Please select a product category' };
  const isCard = (item) => itemCategory(item) === 'CREDIT_CARD';
  const isInsurance = (item) => itemCategory(item) === 'INSURANCE';
  if (all.some((item) => isInsurance(item) && !INSURANCE_TYPES.includes(item.insurance_type))) return { message: 'Please select an insurance type' };
  const bankOf = (item) => banks.get(String(item?.bank_id || '').toLowerCase());
  const nameOf = (item) => {
    if (isInsurance(item)) return `${item.insurance_type[0]}${item.insurance_type.slice(1).toLowerCase()} Insurance`;
    return `${bankOf(item).name}${isCard(item) ? '' : ' Loan on Card'}`;
  };
  if (products.some((p) => !isInsurance(p) && !bankOf(p))) return { message: 'Please select an active bank for every product' };
  if (crossSales.some((c) => !isInsurance(c) && !bankOf(c))) return { message: 'Please select an active bank for every cross-sale product' };
  const used = new Set();
  for (const item of all) {
    const key = `${itemCategory(item)}:${isInsurance(item) ? item.insurance_type : String(item.bank_id).toLowerCase()}`;
    if (used.has(key)) return { message: `${nameOf(item)} can be used only once in a plan` };
    used.add(key);
  }
  // Only a credit card target unlocks credit card cross-sale
  if (crossSales.some(isCard) && !products.some(isCard)) return { message: 'Credit Card cross-sale needs a Credit Card product in the plan' };

  // Checked here too, because a plan without a credit card product never reaches validateDesignationRule
  const designation = String(body.designation || '').toUpperCase();
  const [from, to] = [String(body.effective_from || ''), String(body.effective_to || '')];
  if (!products.some(isCard)) {
    if (!DESIGNATIONS.includes(designation)) return { message: 'Please select a designation' };
    if (!isDay(from)) return { message: 'Please enter a valid From Date' };
    if (!isDay(to)) return { message: 'Please enter a valid To Date' };
    if (to < from) return { message: 'To Date cannot be before From Date' };
  }

  const plan = { designation, effective_from: from, effective_to: to, id: body.id || null, applies_to: appliesTo, employee_ids: employeeIds, description, products: [], cross_sales: [] };
  for (const [index, product] of products.entries()) {
    if (!isCard(product)) {
      const { item, message } = readSetupItem(product, itemCategory(product), nameOf(product));
      if (message) return { message };
      plan.products.push({ ...item, priority_order: index + 1, target_type: 'FIXED', salary_divisor: 1000, priority_category: item.card_categories[0].category, target_slabs: [] });
      continue;
    }
    const bank = bankOf(product);
    const rates = readPlanRates(product.card_categories, bank);
    if (rates.message) return rates;
    const { rule, message } = validateDesignationRule({
      ...product, id: null, card_categories: rates.categories, priority_category: product.priority_category || rates.categories[0].category,
      designation: body.designation, effective_from: body.effective_from, effective_to: body.effective_to, cross_sale_bank_id: null, cross_sale_incentive_rate: 0
    }, { wholeMonths: false });
    if (message) return { message: `${bank.name}: ${message}` };
    Object.assign(plan, { designation: rule.designation, effective_from: rule.effective_from, effective_to: rule.effective_to });
    plan.products.push({
      product_category: 'CREDIT_CARD', insurance_type: null, bank_id: rule.bank_id, priority_order: index + 1, target_type: rule.target_type, fixed_target: rule.fixed_target, salary_divisor: rule.salary_divisor,
      card_categories: rule.card_categories, priority_category: rule.priority_category, target_slabs: rule.target_slabs
    });
  }
  for (const [index, cross] of crossSales.entries()) {
    if (!isCard(cross)) {
      const { item, message } = readSetupItem(cross, itemCategory(cross), nameOf(cross));
      if (message) return { message };
      plan.cross_sales.push({ ...item, sort_order: index + 1 });
      continue;
    }
    const { categories, message } = readPlanRates(cross.card_categories, bankOf(cross));
    if (message) return { message };
    plan.cross_sales.push({ product_category: 'CREDIT_CARD', insurance_type: null, fixed_target: 0, bank_id: String(cross.bank_id).toLowerCase(), card_categories: categories, sort_order: index + 1 });
  }
  return { plan };
};

module.exports = {
  validateDesignationRule, validateIncentivePlan, bankCategorySets, calculateCrossSale,
  DESIGNATIONS, isDay, goLiveMonth, isGoLiveMonth, monthKey, money, designationCode,
  priorityCategory, categoryRate, classifyCard, slabRate, slabsOf, calculateBank, recoveryRate
};
