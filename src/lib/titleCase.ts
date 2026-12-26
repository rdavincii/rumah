/** Words that keep their capitals. */
const ACRONYMS = new Set([
  'QR', 'TNG', 'FPX', 'SST', 'ATOME', 'ATM', 'RM', 'MYR', 'KL', 'PJ', 'SS2', 'BNPL', 'COD', 'E-WALLET',
  'ZUS', 'KFC', 'KK', 'AEON', 'DIY', 'TNB', 'GSC', 'TGV', 'BHP', 'IKEA', 'CIMB', 'RHB', 'HSBC', 'UOB', 'OCBC', 'BSN', 'AIA', 'MRT', 'LRT', 'KTM', 'KLIA', 'MBSA', 'MBPJ', 'DBKL', 'A&W', 'JPJ', 'EPF', 'KWSP',
]);

/** Names with a capital in the middle. */
const MIXED: Record<string, string> = { OPENAI: 'OpenAI', CHATGPT: 'ChatGPT', YOUTUBE: 'YouTube', ICLOUD: 'iCloud', PAYPAL: 'PayPal', MCDONALDS: 'McDonalds', "MCDONALD'S": "McDonald's", FAMILYMART: 'FamilyMart', FOODPANDA: 'foodpanda' };

/** A shop or a person: a name that already mixes capitals ("McDonald’s", "Ahmad bin Ali") stays as it is. */
export function nameCase(text: string): string {
  return /[a-z]/.test(text) && /[A-Z]/.test(text) ? text.trim() : titleCaseWords(text);
}

/** Capitalise each word (Title Case) while keeping known payment/tax acronyms uppercase. */
export function titleCaseWords(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .map((word) => {
      const bare = word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
      if (!bare) return word;
      if (ACRONYMS.has(bare.toUpperCase())) return word.toUpperCase();
      if (Object.hasOwn(MIXED, bare.toUpperCase())) return word.replace(bare, MIXED[bare.toUpperCase()]!);
      return word.toLowerCase().replace(/(^|[-/(&])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
    })
    .join(' ');
}
