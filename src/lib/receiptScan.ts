// Reading a receipt photo. One short request (the reply is what takes time, so its keys are short too), then
// the lines are added up: when they do not make the printed total, the photo is read once more, slower.
import { api, type RemoteConfig } from './api';
import type { Spot } from './dotPhoto';
import { normaliseParsedReceipt, type ParsedReceipt, type ReceiptLine } from './receipt';
import type { Item } from './types';

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    store: { type: 'STRING' },
    date: { type: 'STRING' },
    time: { type: 'STRING' },
    total: { type: 'NUMBER' },
    paper: { type: 'ARRAY', items: { type: 'INTEGER' } },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          raw: { type: 'STRING' },
          name: { type: 'STRING' },
          y: { type: 'INTEGER' },
          qty: { type: 'NUMBER' },
          price: { type: 'NUMBER' },
          total: { type: 'NUMBER' },
          cat: { type: 'STRING' },
          item: { type: 'INTEGER' },
          code: { type: 'STRING' },
          off: { type: 'BOOLEAN' },
          fee: { type: 'BOOLEAN' },
          unsure: { type: 'BOOLEAN' },
        },
        required: ['raw', 'name', 'qty', 'total'],
      },
    },
  },
  required: ['items', 'total'],
};

/** Letters of the short category answers, so a long receipt does not spell "Groceries" forty times. */
const CATS: Record<string, string> = { G: 'Groceries', F: 'Food & Drinks', T: 'Transport', S: 'Shopping', B: 'Bills & Utilities', H: 'Healthcare', E: 'Entertainment', O: 'Other' };

const MAX_KNOWN = 220;

/** The household's items the reader may point at, by number. The ones bought before on a receipt come first. */
export function knownItems(items: readonly Item[]): Item[] {
  return items
    .filter((i) => !i.archived && i.name.trim())
    .sort((a, b) => Number(!!b.receiptNames?.length) - Number(!!a.receiptNames?.length) || a.name.localeCompare(b.name))
    .slice(0, MAX_KNOWN);
}

const label = (i: Item) => `${i.name}${i.brand && !i.name.toLowerCase().includes(i.brand.toLowerCase()) ? ` (${i.brand})` : ''}`.replace(/[;\n]/g, ' ').slice(0, 48);

export function receiptPrompt(known: readonly Item[], again?: { linesSen: number; totalSen: number }): string {
  const rm = (sen: number) => (sen / 100).toFixed(2);
  return (
    'Read this receipt from a Malaysian shop or restaurant (e.g. Lotus\'s, AEON, Mydin, 99 Speedmart, Jaya Grocer, Watsons, Guardian, a mamak or cafe). ' +
    'store = shop name; date = YYYY-MM-DD; time = HH:MM (24 hour) if printed; total = the final amount to pay in RM; paper = where the receipt is in the photo as [ymin, xmin, ymax, xmax], each 0 to 1000. ' +
    'items = every purchased line, from top to bottom. For each: raw = the text exactly as printed, without the price; ' +
    'name = a clean, readable product name: expand abbreviations, keep the brand and the pack size or weight exactly ("DUTCH LADY F/CRM 1L" becomes "Dutch Lady Full Cream Milk 1L", "6X30G" becomes "6 x 30g"); ' +
    'y = the height of the middle of that line in the photo, 0 (top) to 1000 (bottom); qty; price = price of one in RM; total = line total in RM; ' +
    'cat = one letter: G for anything taken home to keep or use later (food to store, toiletries, skincare, cleaning), F for ready-to-eat takeaway or restaurant food and drinks, T transport, S shopping, B bills, H healthcare, E entertainment, O other; ' +
    'code = barcode or article code only if one is printed for the line; unsure = true only if part of the line is hard to read, with your best reading of it. ' +
    'Give every discount, promo, member price or "less" line as its own line right after the item it belongs to, with a negative total and off: true. ' +
    'After the items give service charge, tax and rounding as their own lines with fee: true, but only when they are added on top of the prices (skip tax that is already inside the prices). ' +
    'Skip subtotals, payment and change. All totals together must make the amount to pay.' +
    (known.length
      ? ` This household already keeps these things: ${known.map((i, n) => `${n + 1} ${label(i)}`).join('; ')}. When a line is one of them, the same product in the same size, give its number as item. Leave item out when it is not clearly one of them.`
      : '') +
    (again
      ? ` A first reading of this photo added up to RM ${rm(again.linesSen)}, but the receipt says RM ${rm(again.totalSen)}. Go through it line by line: look for a missed line, a wrong quantity, a misread digit or a discount taken twice.`
      : '')
  );
}

const sen = (rm: number | undefined) => Math.round((Number(rm) || 0) * 100);

/** What the printed total has over the lines, in sen. Null when no total was printed. */
export function receiptGap(r: Pick<ParsedReceipt, 'items' | 'total'>): number | null {
  if (!r.total || r.total <= 0) return null;
  return sen(r.total) - r.items.reduce((s, l) => s + sen(l.total), 0);
}

/**
 * Two slips a reader makes that the sums give away: tax that was already inside the prices listed on top, and a
 * discount listed again although the item already shows the lower price. Taking that line out makes the total fit.
 */
export function settle(r: ParsedReceipt): ParsedReceipt {
  const gap = receiptGap(r);
  if (!gap || Math.abs(gap) <= 1) return r;
  const near = (a: number, b: number) => Math.abs(a - b) <= 1;
  const without = (drop: (l: ReceiptLine) => boolean) => ({ ...r, items: r.items.filter((l) => !drop(l)) });
  const twice = r.items.filter((l) => (gap < 0 ? l.fee && l.total > 0 : l.discount));
  if (!twice.length) return r;
  if (near(twice.reduce((s, l) => s + sen(l.total), 0), -gap)) return without((l) => twice.includes(l));
  const one = twice.find((l) => near(sen(l.total), -gap));
  return one ? without((l) => l === one) : r;
}

/** Heights of the lines -> the strip of the photo each one is on. Dropped when they do not run from top to bottom: then they were made up. */
export function lineSpots(ys: readonly (number | undefined)[], paper: unknown): (Spot | undefined)[] {
  const ok = ys.filter((y): y is number => typeof y === 'number' && y >= 0 && y <= 1000);
  const steps = ok.slice(1).map((y, i) => y - ok[i]!);
  if (ok.length < 2 || steps.filter((s) => s < 0).length > steps.length * 0.1 || ok[ok.length - 1]! - ok[0]! < 4 * steps.length) return ys.map(() => undefined);
  const mid = [...steps].filter((s) => s > 0).sort((a, b) => a - b);
  // Thinner than the space between two lines, so each one lights up on its own.
  const h = Math.min(0.03, Math.max(0.008, ((mid[mid.length >> 1] ?? 20) / 1000) * 0.55));
  const p = Array.isArray(paper) && paper.length === 4 ? paper.map(Number) : [];
  const [left, right] = p.length && p.every((n) => n >= 0 && n <= 1000) && p[3]! - p[1]! > 150 ? [p[1]! / 1000, p[3]! / 1000] : [0.04, 0.96];
  return ys.map((y) => (typeof y === 'number' && y >= 0 && y <= 1000 ? { x: left, y: Math.max(0, y / 1000 - h / 2), w: right - left, h } : undefined));
}

/** The reply -> a receipt: categories spelled out, numbers turned into the household's items, heights into places. */
export function parseReceiptScan(raw: unknown, known: readonly Item[]): ParsedReceipt {
  const r = normaliseParsedReceipt(raw);
  const spots = lineSpots(r.items.map((l) => l.y), (raw as { paper?: unknown } | null)?.paper);
  return settle({
    ...r,
    items: r.items.map((l, i) => {
      const { y: _y, known: n, ...line } = l;
      void _y;
      const item = n ? known[n - 1] : undefined;
      return {
        ...line,
        ...(line.category ? { category: CATS[line.category.toUpperCase()] ?? line.category } : {}),
        ...(item && !line.discount && !line.fee ? { itemId: item.id } : {}),
        ...(spots[i] ? { spot: spots[i] } : {}),
      };
    }),
  });
}

/** Read the photo. `onAgain` is called when it has to be read a second time because the lines did not add up. */
export async function readReceipt(cfg: RemoteConfig, img: { data: string; mime: string }, items: readonly Item[], onAgain?: () => void): Promise<ParsedReceipt> {
  const known = knownItems(items);
  const ask = async (level: 'minimal' | 'low', again?: { linesSen: number; totalSen: number }) =>
    parseReceiptScan(await api.ai<unknown>(cfg, { prompt: receiptPrompt(known, again), schema: SCHEMA, image: img.data, mimeType: img.mime, level }), known);
  const first = await ask('minimal');
  // Nothing read: the Sheet's own reader looks at it from scratch.
  if (!first.items.length) return (await api.parseReceipt(cfg, img.data, img.mime)).receipt;
  const gap = receiptGap(first);
  if (gap == null || Math.abs(gap) <= 2) return first;
  onAgain?.();
  try {
    const second = await ask('low', { linesSen: sen(first.total) - gap, totalSen: sen(first.total) });
    const left = receiptGap(second);
    return second.items.length && left != null && Math.abs(left) < Math.abs(gap) ? second : first;
  } catch {
    return first;
  }
}
