/**
 * Slabs count only the cards above the monthly target. Pure calculation, no database.
 * Run: node src/tests/test_incentive_slabs.js
 */
const assert = require('assert');
const calc = require('../utils/helpers/designationIncentiveCalc');

const slabs = [{ min_target: 0, max_target: 5, incentive: 100 }, { min_target: 5, max_target: null, incentive: 150 }];
const base = { target_type: 'FIXED', fixed_target: 25, salary_divisor: 1000, card_categories: [{ category: 'All Cards', incentive_rate: 400 }], priority_category: 'All Cards', target_slabs: slabs };
const cards = (count, source = '', from = 0) => Array.from({ length: count }, (_, i) => ({ id: `${source}${i}`, created_at: new Date(2026, 11, 1, 0, from + i), sources: [source] }));
const gross = (rule, count, salary) => calc.calculateBank(rule, cards(count), salary).gross;

// Fixed target
for (const [count, amount] of [[0, 0], [24, 0], [25, 0], [26, 100], [28, 300], [30, 500], [31, 650], [33, 950]]) {
  assert.strictEqual(gross(base, count), amount, `${count} cards`);
}
// Salary-based target: 25,500 / 1,000 = 25
const salaryBased = { ...base, target_type: 'SALARY_BASED' };
assert.deepStrictEqual([25, 28, 33].map((n) => gross(salaryBased, n, 25500)), [0, 300, 950]);
assert.deepStrictEqual([calc.calculateBank(salaryBased, cards(33), 0).gross, calc.calculateBank(salaryBased, cards(33), 0).ineligible], [0, true], 'no salary');
// Target 40, 1-50 at ₹200 and 51+ at ₹300: cards 1-40 pay ₹0, cards 41-90 ₹200 each, cards from 91 ₹300 each
const wide = { ...base, fixed_target: 40, target_slabs: [{ min_target: 0, max_target: 50, incentive: 200 }, { min_target: 50, max_target: null, incentive: 300 }] };
for (const rule of [wide, { ...wide, target_type: 'SALARY_BASED' }]) {
  const { target, lines } = calc.calculateBank(rule, cards(95), 40900);
  assert.strictEqual(target, 40, rule.target_type);
  assert.deepStrictEqual(lines.map((l) => l.amount), lines.map((l) => (l.sequence <= 40 ? 0 : l.sequence <= 90 ? 200 : 300)), rule.target_type);
  assert.deepStrictEqual([39, 40, 41, 90, 91, 95].map((n) => gross(rule, n, 40900)), [0, 0, 200, 10000, 10300, 11500], rule.target_type);
}
// No target: slabs start at card 1
assert.strictEqual(gross({ ...base, fixed_target: 0 }, 8), 950);

// Priority cards fill the target first, although they came later
const mixed = { ...base, fixed_target: 2, card_categories: [{ category: 'NTB', incentive_rate: 500 }, { category: 'ETB', incentive_rate: 300 }], priority_category: 'NTB' };
const both = [...cards(2, 'ETB'), ...cards(2, 'NTB', 30)];
const result = calc.calculateBank(mixed, both);
assert.deepStrictEqual(result.lines.map((l) => [l.category, l.amount]), [['NTB', 0], ['NTB', 0], ['ETB', 100], ['ETB', 100]]);

// Unchanged: flat rates, cross-sale from card 1, shortfall and recovery rate
assert.strictEqual(gross({ ...base, target_slabs: [] }, 28), 1200);
assert.strictEqual(calc.calculateBank({ ...mixed, target_slabs: [] }, both).gross, 600);
const cross = { card_categories: [{ category: 'All Cards', incentive_rate: 50 }] };
assert.deepStrictEqual([true, false].map((open) => calc.calculateCrossSale(cross, cards(3), open).map((l) => l.amount)), [[50, 50, 50], [0, 0, 0]]);
assert.strictEqual(calc.calculateBank(base, cards(20)).shortfall, 5);
assert.deepStrictEqual([calc.recoveryRate(base), calc.recoveryRate({ ...base, card_categories: [] })], [400, 100]);

// Months before go-live do not use this calculation
if (!process.env.INCENTIVE_GO_LIVE_MONTH) assert.deepStrictEqual(['2026-11', '2026-12'].map(calc.isGoLiveMonth), [false, true]);

console.log('PASS test_incentive_slabs');
