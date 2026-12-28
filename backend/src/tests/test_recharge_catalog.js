// Run: node src/tests/test_recharge_catalog.js   (no database, no real provider)
const assert = require('assert');
const { OPERATORS, CIRCLES, findOperator, findCircle, isServiceReady } = require('../modules/recharge/catalog');

// A code used twice would pay the wrong operator
const codes = Object.values(OPERATORS).flat().map((o) => o.code);
assert.equal(new Set(codes).size, codes.length, 'operator codes must be unique');
assert.equal(new Set(CIRCLES.map((c) => c.code)).size, CIRCLES.length, 'circle codes must be unique');
for (const { code, name } of [...Object.values(OPERATORS).flat(), ...CIRCLES]) {
  assert.ok(Number.isInteger(code) && name && name.length <= 100, `${code} ${name}`); // the columns' types
}

assert.match(findOperator('electricity', '35').name, /MSEDCL/);
assert.match(findOperator('electricity', 24).name, /West Bengal/);
assert.match(findCircle(24).name, /Ghaziabad/);
assert.match(findCircle('51').name, /All India/);
assert.equal(findOperator('electricity', 47), null, 'Mahanagar Gas is not an electricity board');
assert.equal(isServiceReady('electricity'), true);
const codesOf = (service) => Object.fromEntries(OPERATORS[service].map((o) => [o.code, o.name]));
assert.match(codesOf('prepaid')[1], /Airtel/);
assert.match(codesOf('prepaid')[2], /Vi/);
assert.match(codesOf('prepaid')[3], /BSNL/);
assert.match(codesOf('prepaid')[4], /Jio/);
assert.match(codesOf('postpaid')[8], /BSNL/);
assert.match(codesOf('postpaid')[9], /Jio/);
assert.match(codesOf('dth')[12], /Airtel/);
assert.match(codesOf('dth')[16], /Tata/);
// Circles alone must not open a service that has no operator codes
for (const service of ['prepaid', 'postpaid', 'dth']) assert.equal(isServiceReady(service), OPERATORS[service].length > 0);
console.log('PASS test_recharge_catalog');
