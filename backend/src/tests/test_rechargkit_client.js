// Run: node src/tests/test_rechargkit_client.js   (no database, no real provider)
const assert = require('assert');
const http = require('http');

const received = [];
let reply = { status: 200, body: {} };
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    received.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : null });
    if (reply.drop) return req.socket.destroy();
    res.writeHead(reply.status, { 'Content-Type': 'application/json' });
    res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body));
  });
});

server.listen(0, '127.0.0.1', async () => {
  try {
    process.env.RECHARGKIT_BASE_URL = `http://127.0.0.1:${server.address().port}/`;
    process.env.RECHARGKIT_BILL_BASE_URL = process.env.RECHARGKIT_BASE_URL;
    process.env.RECHARGKIT_API_TOKEN = 'test-token';
    const client = require('../modules/recharge/rechargkit.client');
    const order = { requestId: 'GKP1', customerNumber: '9876543210', operatorCode: 1, circleCode: 2, amount: 10 };
    const outcome = async (next) => { reply = { status: 200, ...next }; return (await client.rechargePrepaid(order)).outcome; };

    assert.equal(await outcome({ body: { error: 0, status: 1, msg: 'success', orderid: 'a' } }), 'SUCCESS');
    assert.deepEqual(received[0], {
      method: 'POST', url: '/recharge/prepaid', auth: 'Bearer test-token',
      body: { mobile_no: '9876543210', operator_code: 1, amount: 10, partner_request_id: 'GKP1', circle: 2, recharge_type: 1, user_var1: '', user_var2: '', user_var3: '' },
    });
    assert.equal(await outcome({ body: { error: 0, status: 2 } }), 'PENDING');
    assert.equal(await outcome({ body: { error: 0, status: '3' } }), 'FAILED');
    assert.equal(await outcome({ body: { error: 1, msg: 'Invalid operator' } }), 'FAILED');
    assert.equal(await outcome({ status: 401, body: {} }), 'FAILED');
    // Unclear replies must never refund
    assert.equal(await outcome({ body: { error: 1, msg: 'Duplicate order, Order ID must be unique' } }), 'PENDING');
    assert.equal(await outcome({ body: { error: 0, status: 9 } }), 'PENDING');
    assert.equal(await outcome({ body: '<html>' }), 'PENDING');
    assert.equal(await outcome({ status: 502, body: { error: 1 } }), 'PENDING');
    assert.equal(await outcome({ status: 307, body: '' }), 'PENDING');
    const before = received.length;
    assert.equal(await outcome({ drop: true }), 'PENDING');
    assert.equal(received.length, before + 1, 'an order must not be retried');

    reply = { status: 200, body: { error: 0, planData: { plan: [{ Cricket: [{ amount: 699, validity: '56 Days', description: 'x', is_valid: 1 }, { amount: 1, is_valid: 0 }] }] } } };
    assert.deepEqual(await client.fetchPrepaidPlans(4, 1), [{ category: 'Cricket', plans: [{ amount: 699, validity: '56 Days', description: 'x' }] }]);
    assert.equal(received.at(-1).url, '/recharge/prepaidPlanFetch?operator_code=4&circle=1');
    // Live replies come with HTTP 202 and "order success"
    const plan = { planData: { plan: [{ Data: [{ amount: 19, validity: '1 Day', description: 'y', is_valid: 1 }] }] } };
    for (const error of [0, 1]) {
      reply = { status: 202, body: { error, msg: 'order success', ...plan } };
      assert.equal((await client.fetchPrepaidPlans(1, 13))[0].plans[0].amount, 19);
    }
    reply = { status: 202, body: { error: 1, msg: 'Invalid circle' } };
    await assert.rejects(client.fetchPrepaidPlans(1, 13), { statusCode: 502 });
    reply = { status: 200, body: { error: 0, recharge_plan: [{ amount: '999', duration: 365, description: 'year', plan_id: '999' }] } };
    assert.deepEqual(await client.fetchOttPlans(17), [{ plan_id: '999', amount: 999, validity: '365 days', description: 'year' }]);
    reply = { status: 403, body: {} };
    await assert.rejects(client.fetchOttPlans(17), { statusCode: 502 });

    reply = { status: 200, body: { error: 0, status: 1, billAmount: { billAmount: '6626.23', billnetamount: '6626.23', dueDate: '2024-03-16', acceptPayment: 'true', acceptPartPay: 'false', userName: 'NA' } } };
    assert.deepEqual(await client.fetchBill('postpaid', 61, '9876543210'), { amount: 6626.23, customer_name: '', due_date: '2024-03-16', part_payment: false });
    assert.equal(received.at(-1).url, '/recharge/postPaidBillFetch?mobile_no=9876543210&operator_code=61');
    reply = { status: 200, body: { error: 0, status: 1, billAmount: { consumer_id: '32000463439', consumer_name: 'A B', bill_Amount: 1290.0, bill_due_date: '2023-09-01' } } };
    assert.deepEqual(await client.fetchBill('electricity', 61, '32000463439'), { amount: 1290, customer_name: 'A B', due_date: '2023-09-01', part_payment: false });
    assert.equal(received.at(-1).url, '/recharge/electricityBillFetch?consumer_id=32000463439&operator_code=61');
    reply = { status: 200, body: { error: 0, status: 1, billAmount: { bill_Amount: 0 } } };
    await assert.rejects(client.fetchBill('electricity', 61, '32000463439'), { statusCode: 404 });

    reply = { status: 200, body: { error: 0, status: 2 } };
    await client.payElectricity({ ...order, customerNumber: '32000463439', customerEmail: 'a@b.co' });
    assert.equal(received.at(-1).url, '/recharge/billpayment');
    assert.deepEqual(received.at(-1).body, { p1: '32000463439', p2: '', p3: '', customer_email: 'a@b.co', operator_code: 1, amount: 10, partner_request_id: 'GKP1', user_var1: '', user_var2: '', user_var3: '' });
    await client.payPostpaid(order);
    assert.equal(received.at(-1).url, '/recharge/postpaid');

    const status = async (next) => { reply = { status: 200, ...next }; return (await client.checkStatus('GKP1')).outcome; };
    assert.equal(await status({ body: { error: 0, status: 1 } }), 'SUCCESS');
    assert.equal(received.at(-1).url, '/recharge/statusCheck?partner_request_id=GKP1');
    assert.equal(await status({ body: { error: 0, status: 3 } }), 'FAILED');
    assert.equal(await status({ status: 202, body: { error: 0, status: 1 } }), 'SUCCESS');
    assert.equal(await status({ status: 202, body: { error: 0, status: 2 } }), 'PENDING');
    assert.equal(await status({ status: 202, body: {} }), 'PENDING');
    // "Not found", hold and rejected calls say nothing about the order: no refund
    assert.equal(await status({ body: { error: 1, msg: 'Order not found' } }), 'PENDING');
    assert.equal(await status({ body: { error: 0, status: 7 } }), 'PENDING');
    assert.equal(await status({ status: 401, body: {} }), 'PENDING');
    assert.equal(await status({ drop: true }), 'PENDING');
    reply = { status: 200, body: { error: 0, wallet_amount: -9866.0175, dmr_wallet_amount: 0 } };
    assert.deepEqual(await client.fetchBalance(), { wallet_amount: -9866.0175, dmr_wallet_amount: 0 });

    const closed = http.createServer();
    await new Promise((done) => closed.listen(0, '127.0.0.1', done));
    process.env.RECHARGKIT_BASE_URL = `http://127.0.0.1:${closed.address().port}`;
    await new Promise((done) => closed.close(done));
    assert.equal((await client.rechargePrepaid(order)).outcome, 'FAILED'); // refused: never sent
    console.log('PASS test_rechargkit_client');
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
});
