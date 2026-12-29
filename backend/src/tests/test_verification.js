// Run: node src/tests/test_verification.js   (no database, no real provider)
const assert = require('assert');
const http = require('http');
const express = require('express');

const stub = (path, exports) => { const id = require.resolve(path); require.cache[id] = { id, filename: id, loaded: true, exports }; };
const audit = [];
const updates = [];
let role = 'SUPER_ADMIN';
let holder = 'Wasim Reja';
let savedVerified = true;
stub('../config/database', {
  query: async (sql, params) => {
    if (/FROM partner_profiles/.test(sql)) return { rows: [{ id: 'p1', kyc_status: 'approved', razorpay_contact_id: 'cont_1' }] };
    if (/^\s*SELECT/.test(sql)) return { rows: [{ id: 'b1', account_number: '123456789012', ifsc_code: 'INDB0000001', bank_name: 'X', account_holder_name: holder, is_verified: savedVerified }] };
    updates.push({ sql, params });
    return { rows: [] };
  },
  getClient: async () => { throw new Error('unused'); },
});
stub('../middleware/authentication/jwtAuth.middleware.js', (req, res, next) => { req.user = { id: 'u1', role }; next(); });
stub('../modules/admin/audit.service.js', { logAction: async (...args) => { audit.push(args.slice(1)); } });
stub('../modules/notifications/service.js', { notify: () => {} });

let validation = {};
stub('../utils/helpers/razorpay', {
  createRazorpayContact: async () => ({ id: 'cont_1' }),
  createRazorpayFundAccount: async () => ({ id: 'fa_1' }),
  validateRazorpayFundAccount: async () => { if (!validation) throw new Error('down'); return validation; },
});

const received = [];
let reply = {};
const provider = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    received.push({ url: req.url, method: req.method, body: JSON.parse(raw) });
    res.writeHead(reply.http || 200, { Connection: 'close' });
    res.end(JSON.stringify(reply));
  });
});

(async () => {
  await new Promise((done) => provider.listen(0, '127.0.0.1', done));
  process.env.RECHARGKIT_VERIFY_BASE_URL = `http://127.0.0.1:${provider.address().port}/validation`;
  delete process.env.RECHARGKIT_API_TOKEN;
  const { verifyBankPennyDrop, saveBankDetails, verifyBankUPI } = require('../modules/wallet/controller.js');
  const { namesMatch } = require('../modules/verification/verification.client');
  const app = express();
  app.use(express.json());
  app.use('/v', require('../modules/verification/verification.routes'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  const post = async (type, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/v/${type}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };
  const pan = { pan: 'abcde1234f', consent: true };

  assert.equal((await post('pan', pan)).status, 503); // no token
  process.env.RECHARGKIT_API_TOKEN = 't';
  assert.equal((await post('pan', { pan: 'bad', consent: true })).status, 400);
  assert.equal((await post('pan', { pan: 'ABCDE1234F' })).status, 400); // no consent
  assert.equal((await post('constructor', pan)).status, 404);
  role = 'PARTNER';
  assert.equal((await post('pan', pan)).status, 403);
  role = 'SUPER_ADMIN';
  assert.equal(received.length, 0);

  reply = { error: 0, status: 1, msg: 'ok', cardData: { valid: 'true', registered_name: 'WASIM REJA', type: 'Individual' } };
  let out = await post('pan', pan);
  assert.deepEqual(out.data, { verified: true, message: 'ok', details: { name: 'WASIM REJA', type: 'Individual' } });
  assert.equal(received[0].url, '/validation/verifyPANRequest');
  assert.equal(received[0].body.pan_no, 'ABCDE1234F');
  assert.ok(!JSON.stringify(audit).includes('ABCDE1234F') && JSON.stringify(audit).includes('XXXX234F'));
  reply = { error: 0, status: 1, cardData: { valid: 'false', registered_name: 'X' } };
  assert.deepEqual((await post('pan', pan)).data.verified, false);
  reply = { error: 1, msg: 'Invalid PAN' };
  assert.equal((await post('pan', pan)).data.message, 'Invalid PAN');
  reply = { http: 403, error: 1, msg: 'IP 203.0.113.9 not allowed for 123456789012' };
  assert.equal((await post('pan', pan)).status, 502); // the provider refused us, not the person
  reply = { error: 1, msg: 'Insufficient balance' };
  assert.equal((await post('pan', pan)).status, 502); // our problem, not a failed check
  for (const msg of ['Service temporarily unavailable', 'Bank server is down', 'Request timed out', 'Access denied.', 'Something went wrong']) {
    reply = { error: 1, status: 3, msg };
    assert.equal((await post('pan', pan)).status, 502, `${msg}: an outage must not reject anyone`);
  }
  reply = { http: 500, error: 0, status: 1 };
  assert.equal((await post('pan', pan)).status, 502);

  reply = { error: 0, status: 1, cardData: { ref_id: 9816388, status: 'SUCCESS' } };
  const aadhaar = { aadhaar: '2345 6789 0123', consent: true };
  assert.equal((await post('aadhaar-otp', aadhaar)).data.ref_id, '9816388');
  reply = { error: 0, status: 1, cardData: { status: 'VALID', name: 'A R', dob: '06-12-1984', gender: 'M', address: 'secret', split_address: { state: 'West Bengal' } } };
  out = await post('aadhaar', { ...aadhaar, ref_id: '9816388', otp: '771328' });
  assert.equal(out.data.verified, true);
  assert.ok(!JSON.stringify(out).includes('secret'));
  assert.equal(received.at(-1).url, '/validation/verifyAadhaarRequest');
  assert.ok(!JSON.stringify(audit).includes('234567890123'));

  reply = { error: 0, status: 1, cardData: { valid: true, GSTIN: 'x', gst_in_status: 'Active', trade_name_of_business: 'R' } };
  assert.equal((await post('gst', { gstin: '21AAHCR5057J1ZC', consent: true })).data.details.status, 'Active');

  const licence = { licence: 'OR23 20110023181', birth_date: '1990-01-12', consent: true };
  reply = { error: '0', status: '1', cardData: { request_id: 'r-1' } };
  assert.equal((await post('licence-request', licence)).data.request_no, 'r-1');
  reply = { error: 0, status: '1', cardData: [{ status: 'in_progress' }] };
  assert.equal((await post('licence', { ...licence, request_no: 'r-1' })).status, 409);
  reply = { error: 0, status: '1', cardData: [{ status: 'completed', result: { source_output: { status: 'id_found', name: 'AJIT', dl_status: 'Active' } } }] };
  assert.equal((await post('licence', { ...licence, request_no: 'r-1' })).data.details.status, 'Active');

  // Bank: the documented reply, with and without a deposit
  const account1 = { account_number: '3307 0150 2062', ifsc: 'icic0003307', holder: 'Wasim Reja', consent: true };
  const documented = (accountStatus) => ({ error: 0, status: 1, msg: 'ok', cardData: { code: 200, status: 'success', response: {
    account_details: { beneficiary_name: 'WASIM REJA', beneficiary_account: '330701XXXXXX', bank_name: 'ICICI Bank', branch_name: 'CUTTACK', account_status: accountStatus } } } });
  reply = documented('ACTIVE');
  for (const [type, path] of [['bank', 'verifyBankRequest'], ['bank-penny-drop', 'penny-drop']]) {
    out = await post(type, account1);
    assert.deepEqual(out.data, { verified: true, message: 'ok', details: { name: 'WASIM REJA', bank: 'ICICI Bank', branch: 'CUTTACK', city: '' } });
    assert.equal(received.at(-1).url, `/validation/${path}`);
    const { partner_request_id: id, ...body } = received.at(-1).body;
    assert.match(id, /^GKV/);
    assert.deepEqual(body, { bank_account: '330701502062', ifsc_code: 'ICIC0003307', benificiary_name: 'Wasim Reja', ...(type === 'bank' ? {} : { payment_mode: 1 }) });
  }
  reply = documented('CLOSED');
  assert.equal((await post('bank', account1)).data.verified, false);
  reply = { error: 0, status: 1, cardData: {} };
  assert.equal((await post('bank', account1)).status, 502, 'no account status is not a failed check');
  assert.equal((await post('bank', { ...account1, holder: '' })).status, 400);
  assert.ok(!JSON.stringify(audit).includes('330701502062'));

  // Partner bank check
  const check = async () => {
    updates.length = 0;
    let sent;
    const res = { status(code) { this.code = code; return this; }, json(body) { sent = { code: this.code, ...body }; } };
    await verifyBankPennyDrop({ partner: { id: 'p1' }, user: { id: 'u1' }, body: { bank_id: 'b1' } }, res, (err) => { throw err; });
    return sent;
  };
  const bank = (name, accountStatus = 'VALID') => ({ error: 0, status: 1, cardData: { accountStatus, Data: { nameAtBank: name } } });
  reply = bank('MR WASIM REJA');
  assert.equal((await check()).data.verified, true);
  assert.equal(updates[0].params[0], true);
  reply = documented('ACTIVE');
  assert.equal((await check()).data.verified, true);
  reply = bank('SOMEONE ELSE');
  out = await check();
  assert.equal(out.success, false);
  assert.equal(updates[0].params[0], false);
  assert.ok(!JSON.stringify(out).includes('SOMEONE'));
  reply = bank('WASIM REJA', 'INVALID');
  assert.equal((await check()).success, false);
  reply = { http: 500 };
  assert.equal((await check()).code, 502);
  assert.equal(updates.length, 0, 'an unclear reply changes nothing');

  // Saving bank details: only a real, matching answer is VERIFIED
  const account = { bank_name: 'X', account_number: '123456789012', ifsc_code: 'INDB0000001', account_holder_name: 'Wasim Reja' };
  const run = async (handler, body) => {
    updates.length = 0;
    let sent;
    const res = { status(code) { this.code = code; return this; }, json(b) { sent = { code: this.code, ...b }; } };
    await handler({ partner: { id: 'p1' }, user: { id: 'u1' }, body }, res, (err) => { throw err; });
    return sent;
  };
  // [reply, expected status]; $9 is the status, $10 the flag, $12 whether the account was sent
  const saved = async (body, status) => {
    out = await run(saveBankDetails, body);
    assert.equal(out.success, true);
    assert.equal(updates[0].params[8], status);
    assert.equal(updates[0].params[9], status === 'VERIFIED');
  };
  const refused = async (body) => {
    out = await run(saveBankDetails, body);
    assert.equal(out.code, 422);
    assert.equal(updates.length, 0, 'a refused account is not saved');
  };
  const before = received.length;
  out = await run(saveBankDetails, { ...account, account_holder_name: 'wasim reja ' });
  assert.ok(out.data.is_verified && updates[0].params[11] === false, 'a confirmed account stays verified');
  assert.equal(received.length, before, 'and is not paid for again');
  reply = bank('WASIM REJA');
  await saved({ ...account, account_number: '999999999999' }, 'VERIFIED');
  assert.equal(received.length, before + 1, 'a changed number is checked');
  savedVerified = false;
  await saved(account, 'VERIFIED');
  assert.equal((await run(saveBankDetails, { ...account, ifsc_code: undefined })).success, false);
  reply = bank('SOMEONE ELSE');
  await refused(account);
  assert.ok(/does not match/.test(out.message) && !out.message.includes('SOMEONE'));
  reply = { http: 500 };
  await saved(account, 'UNVERIFIED');
  await run(saveBankDetails, { upi_id: 'a@upi' });
  assert.equal(updates[0].params[11], false, 'a UPI ID does not change the account flag');
  delete process.env.RECHARGKIT_API_TOKEN; // Razorpay is used instead
  const razorpay = (id, status, accountStatus) => ({ id, status, results: { account_status: accountStatus, registered_name: 'WASIM REJA' } });
  validation = razorpay('fav_1', 'completed', 'active');
  await saved(account, 'VERIFIED');
  validation = razorpay('fav_1', 'completed', 'invalid');
  await refused(account);
  for (const unclear of [razorpay('fav_1', 'created'), razorpay('fav_sim_1', 'completed', 'active'), null]) {
    validation = unclear;
    await saved(account, 'UNVERIFIED');
  }
  out = await run(verifyBankUPI, { bank_id: 'b1' });
  assert.equal(out.code, 503);
  assert.equal(updates.length, 0);

  for (const [a, b, same] of [['Pratap Sanap', 'SANAP PRATAP', true], ['Pratap R Sanap', 'PRATAP RAMESH SANAP', true], ['Pratap Sanap', 'PRATAP RAMESH SANAP', true],
    ['Pratap', 'PRATAP SANAP', false], ['Pratap Sanap', 'PRATAP PATIL', false], ['P S', 'PRATAP SANAP', false], ['', '', false]]) assert.equal(namesMatch(a, b), same, `${a} / ${b}`);
  console.log('PASS test_verification');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
