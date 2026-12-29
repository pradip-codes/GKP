// Run: node src/tests/test_partner_kyc_auto_verify.js   (no database, no real provider)
const assert = require('assert');
const db = require('../config/database');
const identity = require('../modules/verification/identity-check.service.js');

let review = [];
let docNumber = 'ABCDE1234F';
let updates = [];
identity.reviewPerson = async () => review;
db.query = async (text, values = []) => {
  if (text.trim().startsWith('UPDATE')) { updates.push({ text, values }); return { rows: [], rowCount: 1 }; }
  if (text.includes('SELECT pan_number')) return { rows: [{ pan_number: 'ABCDE1234F' }] };
  if (text.includes('SELECT doc_number')) return { rows: [{ doc_number: docNumber }] };
  return { rows: [{ id: 'bank-1', account_number: 'x', ifsc_code: 'HDFC0001234' }] };
};
const { autoVerifyPartnerKyc } = require('../modules/partner/kyc-auto-verify.service.js');
const run = async (kind, status) => {
  updates = [];
  review = [{ kind, status }];
  const result = await autoVerifyPartnerKyc('partner-1', [kind]);
  return { status: result[kind].status, doc: updates.find((u) => u.text.includes('kyc_documents')), bank: updates.find((u) => u.text.includes('partner_bank_details')) };
};

(async () => {
  for (const kind of ['pan', 'bank']) {
    const good = await run(kind, 'verified');
    assert.strictEqual(good.status, 'approved');
    assert.deepStrictEqual(good.doc.values.slice(0, 3), [true, 'approved', null]);
    assert(good.doc.text.includes("verification_status = 'pending'"), "a reviewer's decision is not replaced");

    const bad = await run(kind, 'failed');
    assert.strictEqual(bad.status, 'rejected');
    assert.strictEqual(bad.doc.values[1], 'rejected');
    assert(bad.doc.values[2], 'the partner is told why');
    if (kind === 'bank') assert(good.bank.values[0] === true && bad.bank.values[0] === false);

    for (const unclear of ['not_checked', 'different_name', 'no_name']) {
      assert.strictEqual((await run(kind, unclear)).status, 'pending');
      assert.strictEqual(updates.length, 0, `${unclear} changes nothing`);
    }
  }
  docNumber = 'OTHER1234P';
  assert.strictEqual((await run('pan', 'verified')).status, 'pending', "another partner's PAN is not approved");
  assert.strictEqual(updates.length, 0);
  console.log('PASS partner KYC auto verification');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
