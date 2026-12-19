// Decimal text typed on a phone: "72.5", "72,5" (comma keypads), " 72 " -> number, else null.

/** Parse a decimal typed with a dot or comma separator. Rejects anything else. */
export function parseDecimal(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Keep only what a decimal field may hold while typing: digits and one separator. */
export function cleanDecimalTyping(text: string): string {
  const s = text.replace(/[^\d.,]/g, '');
  const i = s.search(/[.,]/);
  return i < 0 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/[.,]/g, '');
}

/** Attributes that open the iPhone decimal keypad (with a comma or dot key) on a text field. */
export const decimalInputProps = {
  type: 'text',
  inputMode: 'decimal',
  pattern: '[0-9]*[.,]?[0-9]*',
  enterKeyHint: 'done',
  autoComplete: 'off',
} as const;
