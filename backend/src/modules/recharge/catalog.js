/**
 * RechargKit operator and circle codes, copied from their documentation.
 *
 * A wrong code recharges the wrong operator with real money, so nothing here is guessed. The mobile, DTH,
 * electricity and circle tables were not part of the documentation we received: fill them in from RechargKit's
 * "Operator List" / "Circle List" pages as { code, name }. Until then those services stay unavailable.
 */
const OPERATORS = {
  prepaid: [],
  postpaid: [],
  dth: [],
  electricity: [],
  ott: [
    { code: 17, name: 'Sony Liv' },
    { code: 18, name: 'Zee 5' },
    { code: 19, name: 'Sun Nxt' },
    { code: 20, name: 'Eros Now' },
    { code: 21, name: 'Hungama Play' },
    { code: 22, name: 'Hungama Music' },
    { code: 23, name: 'Shemaroo' },
    { code: 168, name: 'Watcho OTT Pack' },
  ],
};

const CIRCLES = [];

const SERVICE_LABELS = {
  prepaid: 'Mobile recharge', postpaid: 'Postpaid bill', dth: 'DTH recharge', electricity: 'Electricity bill', ott: 'OTT subscription',
};
// The order needs the customer's circle
const CIRCLE_SERVICES = ['prepaid', 'postpaid'];
// The bill is fetched before it is paid
const BILL_SERVICES = ['postpaid', 'electricity'];

const findOperator = (service, code) => (OPERATORS[service] || []).find((o) => o.code === Number(code)) || null;
const findCircle = (code) => CIRCLES.find((c) => c.code === Number(code)) || null;

const isServiceReady = (service) =>
  Boolean(OPERATORS[service]?.length) && (!CIRCLE_SERVICES.includes(service) || CIRCLES.length > 0);

module.exports = { OPERATORS, CIRCLES, SERVICE_LABELS, CIRCLE_SERVICES, BILL_SERVICES, findOperator, findCircle, isServiceReady };
