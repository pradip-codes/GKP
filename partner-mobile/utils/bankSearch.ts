import BANKS from '../data/banks.json'; // common banks first, then A to Z

const words = (text: string) => text.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
// "State Bank of India" is also found as sbi, "Bank of Baroda" as bob
const INDEX = BANKS.map((name) => {
  const all = words(name);
  return { name, text: ` ${all.join(' ')}`, short: [all, all.filter((w) => !['of', 'and', 'the'].includes(w))].map((list) => list.map((w) => w[0]).join('')) };
});

/** Banks matching every typed word, the best matches first. Everything when nothing is typed. */
export const searchBanks = (query: string): string[] => {
  const asked = words(query);
  if (!asked[0]) return BANKS;
  const rank = ({ text, short }: { text: string; short: string[] }) => {
    if (asked.length === 1 && text.startsWith(` ${asked[0]} `)) return 0;
    if (asked.length === 1 && short.includes(asked[0])) return 0.5;
    if (text.startsWith(` ${asked.join(' ')}`)) return 1;
    if (asked.every((w) => text.includes(` ${w}`))) return 2;
    return asked.every((w) => text.includes(w)) ? 3 : 9;
  };
  return INDEX.map((bank) => [rank(bank), bank.name] as const).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0]).map(([, name]) => name);
};
