// The one money formatter for the whole app. Every price or amount shown to the user goes through
// here so it always reads with exactly two decimals: "RM 3.60", never "RM 3.6" or "RM 4".

const TWO_DP = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function clean(n: number | undefined | null): number {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
}

/** A plain number with grouping and exactly two decimals: 1234.5 -> "1,234.50". */
export function formatAmount(n: number | undefined | null): string {
  const v = clean(n);
  // Round half away from zero on the sen so 1.005 shows "1.01", and never show "-0.00".
  const sen = Math.round(Math.abs(v) * 100 + 1e-9);
  const out = TWO_DP.format(sen / 100);
  return v < 0 && sen > 0 ? `-${out}` : out;
}

/** An RM amount for display: 3.6 -> "RM 3.60", -12 -> "-RM 12.00". */
export function formatPrice(rm: number | undefined | null, opts: { symbol?: boolean } = {}): string {
  const v = clean(rm);
  const body = formatAmount(Math.abs(v));
  const neg = v < 0 && body !== '0.00';
  if (opts.symbol === false) return `${neg ? '-' : ''}${body}`;
  return `${neg ? '-' : ''}RM ${body}`;
}

/** Same as formatPrice but for integer sen (1 RM = 100 sen): 350 -> "RM 3.50". */
export function formatSen(sen: number | undefined | null, opts: { symbol?: boolean } = {}): string {
  return formatPrice(Math.round(clean(sen)) / 100, opts);
}

/**
 * Text for a price input box: no symbol, no grouping, exactly two decimals. 3.6 -> "3.60".
 * Empty / invalid stays empty so a blank field doesn't turn into "0.00".
 */
export function formatPriceInput(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(Number(n))) return '';
  const v = Number(n);
  const sen = Math.round(Math.abs(v) * 100 + 1e-9);
  return `${v < 0 && sen > 0 ? '-' : ''}${(sen / 100).toFixed(2)}`;
}

/**
 * Settles a typed price string on blur: "3.6" -> "3.60", "RM 4" -> "4.00", "1,200.5" -> "1200.50".
 * Blank or unreadable text is returned unchanged so the user can fix it.
 */
export function settlePriceText(text: string): string {
  const s = text.trim().replace(/^(rm|myr)\s*/i, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(/,/g, '.');
  if (!s || s === '.' || s === '-' || !/^-?\d*\.?\d*$/.test(s)) return text;
  return formatPriceInput(Number(s));
}

/**
 * Deliberately short chart-axis label: whole numbers stay whole ("50"), thousands abbreviate
 * ("1.2k"). Only for axis ticks; tooltips and totals use formatPrice.
 */
export function formatAxisPrice(rm: number): string {
  const v = clean(rm);
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  if (Number.isInteger(v)) return String(v);
  return v.toFixed(2);
}
