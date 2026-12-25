// What a barcode number means: one product can be printed, scanned and stored in slightly different ways.

/** Only the digits, or the code as it is when it has letters (labels made at home). */
export function cleanCode(raw: string): string {
  const s = raw.trim();
  const digits = s.replace(/[\s-]/g, '');
  return /^\d+$/.test(digits) ? digits : s;
}

/** Last digit of an EAN-8, UPC-A, EAN-13 or ITF-14 is worked out from the others. */
export function validCode(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  const d = code.split('').map(Number);
  const check = d.pop()!;
  const sum = d.reverse().reduce((s, n, i) => s + n * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** The short UPC-E code on small American packs, written out in full. Null when it is not one. */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const [n, a, b, c, d, e, f, x] = code.split('') as [string, string, string, string, string, string, string, string];
  const body = f <= '2' ? `${a}${b}${f}0000${c}${d}${e}` : f === '3' ? `${a}${b}${c}00000${d}${e}` : f === '4' ? `${a}${b}${c}${d}00000${e}` : `${a}${b}${c}${d}${e}0000${f}`;
  const full = `${n}${body}${x}`;
  return validCode(full) ? full : null;
}

/** Codes a shop prints itself for things it weighs: the last part is the price or weight, so it changes every time. */
export const isShopCode = (code: string) => /^2\d{12}$/.test(code);

/** Two codes with the same key are the same product: leading zeros do not count, nor does the price in a shop's own code. */
export function codeKey(raw: string | undefined | null): string {
  if (!raw) return '';
  const code = cleanCode(raw);
  if (!/^\d+$/.test(code)) return code.toLowerCase();
  if (isShopCode(code)) return `shop${code.slice(0, 7)}`;
  return code.replace(/^0+/, '');
}

export const sameCode = (a: string | undefined | null, b: string | undefined | null) => !!codeKey(a) && codeKey(a) === codeKey(b);

/** Ways a product database may have stored this code, most likely first. */
export function codeVariants(raw: string): string[] {
  const code = cleanCode(raw).replace(/\D/g, '');
  const bare = code.replace(/^0+/, '');
  const out = [code];
  const long = code.length === 8 && !validCode(code) ? expandUpcE(code) : null;
  if (long) out.unshift(long.padStart(13, '0'));
  if (bare.length <= 13 && bare.length > 8) out.push(bare.padStart(13, '0'));
  if (bare.length === 12 || bare.length === 11) out.push(bare.padStart(12, '0'));
  if (code.length === 14 && validCode(code)) {
    // The outer box: the same product as the pack inside, with its own check digit.
    const inner = code.slice(1, 13);
    for (let c = 0; c < 10; c++) if (validCode(inner + c)) out.push(inner + c);
  }
  return [...new Set(out)].filter((c) => c.length >= 8 && c.length <= 14);
}

/** Something this code can already mean at home. */
export interface OwnMatch<I, F> {
  item?: I;
  food?: F;
}

/** The household's own item or saved food with this code: the item in use first, then one that was put away. */
export function ownMatch<I extends { barcode?: string; archived?: boolean }, F extends { barcode?: string }>(raw: string, items: readonly I[], foods: readonly F[] = []): OwnMatch<I, F> {
  const key = codeKey(raw);
  if (!key) return {};
  const same = items.filter((i) => codeKey(i.barcode) === key);
  return { item: same.find((i) => !i.archived) ?? same[0], food: foods.find((f) => codeKey(f.barcode) === key) };
}
