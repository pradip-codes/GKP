const MATCHES = {
  recharge: [['electric', 'electricity'], ['loan', 'loan'], ['fastag', 'fastag'], ['dth', 'dth'], ['postpaid', 'postpaid'], ['ott', 'ott'], ['bill', 'dth']],
  travel: [['train', 'train'], ['bus', 'bus'], ['hotel', 'hotel']],
};
const FIRST = { recharge: 'prepaid', travel: 'flight' };

/** Where a home page tile goes. Tiles can come from the CMS without an id, so the label decides. */
export const servicePath = (page, label) => {
  const text = String(label || '').toLowerCase().replace(/[^a-z]/g, '');
  const found = MATCHES[page].find(([word]) => text.includes(word));
  return `/open/${page}/${found ? found[1] : FIRST[page]}`;
};
