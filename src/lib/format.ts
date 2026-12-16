export function rm(n: number | undefined | null, opts: { compact?: boolean } = {}): string {
  const v = Number(n) || 0;
  if (opts.compact && Math.abs(v) >= 1000) return `RM ${(v / 1000).toFixed(1)}k`;
  return `RM ${v.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtQty(n: number): string {
  if (Number.isInteger(n)) return String(n);
  // One decimal is plenty for 1+ units; keep two for small amounts like 0.25.
  return Math.abs(n) >= 1 ? String(Math.round(n * 10) / 10) : String(Math.round(n * 100) / 100);
}

export function qtyUnit(n: number, unit: string): string {
  const u = unit || 'unit';
  return `${fmtQty(n)} ${u}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}
