// Scanned bank statements: the lines you check before they are saved, what is already in Money, and the
// record that keeps a statement so it can be opened, changed or taken out again later.
//
// Where it is kept: a statement is a row in the Receipts tab with kind "statement", and every spend and
// income it added carries its `statementId`. That way it works with any version of the Google script
// (new columns are added by the script itself, a new tab would need the script pasted again). Lines that
// are not in Money (left out, or not checked yet) wait in the statement's own `rows`.
import { dayKey, zonedToEpoch } from './food/time';
import type { Expense, SpendScope } from './food/types';
import { deleteExpenseOps } from './food/ops';
import type { Income } from './money';
import { newId } from './ops';
import { alike, bankKey, describe } from './statementNames';
import type { Way } from './statementText';
import type { Op, Receipt, Tables } from './types';

export interface StatementRow {
  key: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm or '' */
  time: string;
  sen: number;
  kind: Way;
  /** The shop, company or person. */
  who: string;
  /** What it was for. */
  what: string;
  category: string;
  method: string;
  /** The bank's own words, lines separated by " | ". */
  printed: string;
  /** Goes into Money. */
  on: boolean;
  /** Between your own accounts, or paying off a card. */
  own?: boolean;
  /** The amount does not fit the running balance. */
  off?: boolean;
  /** Already in Money. */
  dup?: Known;
}

/** A spend or income that is already in Money. */
export interface Known {
  id: string;
  kind: Way;
  sen: number;
  day: string;
  /** What it is called there. */
  name: string;
  shop?: string;
}

// ------------------------------------------------------------ already in Money

const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

/**
 * Finds the lines that are already in Money, each spend used once. Same amount, and: the same shop up to
 * four days earlier (banks post late), or the same day, or a day apart when the spend has no shop to compare.
 */
export function matchKnown(rows: readonly StatementRow[], known: readonly Known[]): Map<string, Known> {
  const out = new Map<string, Known>();
  const used = new Set<string>();
  const bySen = new Map<string, Known[]>();
  for (const k of known) bySen.set(`${k.kind}${k.sen}`, [...(bySen.get(`${k.kind}${k.sen}`) ?? []), k]);
  const passes: ((r: StatementRow, k: Known, gap: number) => boolean)[] = [
    (r, k, gap) => gap >= -1 && gap <= 4 && (alike(r.who, k.shop) || alike(r.who, k.name)),
    (_r, _k, gap) => gap === 0,
    (_r, k, gap) => Math.abs(gap) === 1 && !k.shop,
  ];
  for (const fits of passes)
    for (const r of rows) {
      if (out.has(r.key)) continue;
      const hit = (bySen.get(`${r.kind}${r.sen}`) ?? [])
        .filter((k) => !used.has(k.id) && fits(r, k, days(r.date, k.day)))
        .sort((a, b) => Math.abs(days(r.date, a.day)) - Math.abs(days(r.date, b.day)))[0];
      if (!hit) continue;
      used.add(hit.id);
      out.set(r.key, hit);
    }
  return out;
}

/** Marks what is already in Money. On a first look those lines, and money moved between own accounts, start left out. */
export function markKnown(rows: readonly StatementRow[], known: readonly Known[], fresh: boolean): StatementRow[] {
  const found = matchKnown(rows, known);
  return rows.map((r) => {
    const { dup: _old, ...rest } = r;
    const dup = found.get(r.key);
    return { ...rest, ...(dup ? { dup } : {}), on: fresh ? !dup && !r.own : r.on };
  });
}

/** Everything in Money this person can see, to compare with. */
export function knownFrom(spends: readonly { id: string; sen: number; day: string; item: string; store?: string }[], incomes: readonly Income[], tz: string): Known[] {
  return [
    ...spends.map((e): Known => ({ id: e.id, kind: 'expense', sen: e.sen, day: e.day, name: e.item, ...(e.store ? { shop: e.store } : {}) })),
    ...incomes.map((i): Known => ({ id: i.id, kind: 'income', sen: Number(i.amountSen) || 0, day: dayKey(Number(i.ts) || 0, tz), name: i.from || i.source || 'Income', ...(i.from ? { shop: i.from } : {}) })),
  ];
}

// ------------------------------------------------------------ learning from what was saved

export interface StatementMemory {
  /** The same wording as before: the names and category it was saved with. */
  line(printed: string, kind: Way): Pick<StatementRow, 'who' | 'what' | 'category'> | undefined;
  /** The category this shop or person was given last time. */
  shop(who: string, kind: Way): string | undefined;
}

export function statementMemory(t: Pick<Tables, 'expenses' | 'incomes'>, memberId: string): StatementMemory {
  const lines = new Map<string, Pick<StatementRow, 'who' | 'what' | 'category'>>();
  const shops: { who: string; kind: Way; category: string }[] = [];
  const latest = <T extends { ts: number; memberId?: string; scope: SpendScope }>(rows: readonly T[]) =>
    rows.filter((r) => r.scope === 'household' || !r.memberId || r.memberId === memberId).sort((a, b) => Number(b.ts) - Number(a.ts));
  const add = (kind: Way, printed: string | undefined, row: Pick<StatementRow, 'who' | 'what' | 'category'>) => {
    const key = bankKey(printed);
    if (key && !lines.has(kind + key)) lines.set(kind + key, row);
    if (row.who) shops.push({ who: row.who.toLowerCase(), kind, category: row.category });
  };
  for (const e of latest(t.expenses)) {
    if (Array.isArray(e.lines) && e.lines.length) continue; // a receipt's category says what was on it, not what the shop is
    add('expense', e.printed, { who: e.merchant ?? '', what: e.item && e.item !== e.category ? e.item : '', category: e.category || 'Other' });
  }
  for (const i of latest(t.incomes ?? [])) add('income', i.printed, { who: i.from ?? '', what: i.notes ?? '', category: i.source || 'Other' });
  return {
    line: (printed, kind) => {
      const key = bankKey(printed);
      return key ? lines.get(kind + key) : undefined;
    },
    shop: (who, kind) => (who ? shops.find((s) => s.kind === kind && s.who === who.toLowerCase())?.category : undefined),
  };
}

/** Rows whose bank wording names the same shop or person, so a correction can go to all of them. */
export function sameAs(rows: readonly StatementRow[], row: StatementRow): StatementRow[] {
  const key = bankKey(row.printed);
  return key ? rows.filter((r) => r.key !== row.key && r.kind === row.kind && bankKey(r.printed) === key) : [];
}

// ------------------------------------------------------------ the record

/**
 * The waiting lines as one cell of the Sheet, which holds 50,000 characters: every text once in `s`, and
 * for each line its places in there: [date, sen, flags, who, what, category, method, printed, time].
 */
export interface PackedRows {
  s: string[];
  r: number[][];
}

const CELL = 45_000;
/** The most lines that fit for certain. */
export const MAX_ROWS = 800;
const INCOME = 1;
const LEFT_OUT = 2;
const OWN = 4;
const OFF = 8;

export function packRows(rows: readonly StatementRow[]): PackedRows {
  const pack = (printed: number, who: number, what: number): PackedRows => {
    const s = [''];
    const at = new Map([['', 0]]);
    const put = (text: string, max = 80) => {
      const t = text.slice(0, max);
      const known = at.get(t);
      if (known !== undefined) return known;
      at.set(t, s.length);
      return s.push(t) - 1;
    };
    const r = rows.map((x) => {
      const flags = (x.kind === 'income' ? INCOME : 0) | (x.on ? 0 : LEFT_OUT) | (x.own ? OWN : 0) | (x.off ? OFF : 0);
      return [put(x.date), x.sen, flags, put(x.who, who), put(x.what, what), put(x.category), put(x.method), put(x.printed, printed), put(x.time)];
    });
    return { s, r };
  };
  // Too long for one cell: the bank's wording is the part that can be missed.
  for (const [printed, who, what] of [[160, 80, 80], [80, 80, 80], [40, 60, 40], [0, 60, 40], [0, 24, 16]] as const) {
    const out = pack(printed, who, what);
    if (JSON.stringify(out).length <= CELL) return out;
  }
  return pack(0, 12, 0);
}

export function unpackRows(v: unknown): StatementRow[] {
  const { s, r } = (v ?? {}) as Partial<PackedRows>;
  if (!Array.isArray(s) || !Array.isArray(r)) return [];
  const text = (n: unknown) => String(s[Number(n)] ?? '');
  return r.flatMap((x, n): StatementRow[] => {
    if (!Array.isArray(x) || !text(x[0]) || !(Number(x[1]) > 0)) return [];
    const flags = Number(x[2]) || 0;
    return [
      {
        key: `r${n}`,
        date: text(x[0]),
        time: text(x[8]),
        sen: Math.round(Number(x[1])),
        kind: flags & INCOME ? 'income' : 'expense',
        who: text(x[3]),
        what: text(x[4]),
        category: text(x[5]) || 'Other',
        method: text(x[6]),
        printed: text(x[7]),
        on: !(flags & LEFT_OUT),
        ...(flags & OWN ? { own: true } : {}),
        ...(flags & OFF ? { off: true } : {}),
      },
    ];
  });
}

export interface StatementInfo {
  id: string;
  bank: string;
  file: string;
  from: string;
  to: string;
  memberId: string;
  /** When it was read (ms). */
  ts: number;
}

/** First and last day of some lines. */
export function span(rows: readonly { date: string }[]): { from: string; to: string } {
  const all = rows.map((r) => r.date).sort();
  return { from: all[0] ?? '', to: all.at(-1) ?? '' };
}

/** The statement's own row. `waiting` are the lines that are not in Money. */
export function statementOp(info: StatementInfo, waiting: readonly StatementRow[], count: number, checked: boolean, tz: string): Op {
  return {
    t: 'upsert',
    table: 'receipts',
    row: {
      id: info.id,
      kind: 'statement',
      date: dayKey(info.ts, tz),
      ts: info.ts,
      bank: info.bank,
      file: info.file.slice(0, 80),
      from: info.from,
      to: info.to,
      itemCount: count,
      memberId: info.memberId,
      state: checked ? 'done' : 'new',
      rows: packRows(waiting),
    },
  };
}

export interface SaveResult {
  ops: Op[];
  spends: number;
  incomes: number;
  outSen: number;
  inSen: number;
}

/** The spends and incomes for the ticked lines. The shop or person goes in its own field, never in the name. */
export function moneyOps(rows: readonly StatementRow[], o: { statementId: string; memberId: string; scope: SpendScope; account: string; tz: string }): SaveResult {
  const r: SaveResult = { ops: [], spends: 0, incomes: 0, outSen: 0, inSen: 0 };
  for (const x of rows) {
    if (!x.on || !(x.sen > 0)) continue;
    const [h, m] = (x.time || '12:00').split(':').map(Number);
    const both = {
      id: newId(),
      ts: zonedToEpoch(x.date, h || 0, m || 0, o.tz),
      amountSen: x.sen,
      paymentMethod: x.method.trim(),
      account: o.account.trim(),
      scope: o.scope,
      memberId: o.memberId,
      statementId: o.statementId,
      printed: x.printed,
    };
    if (x.kind === 'expense') {
      r.spends++;
      r.outSen += x.sen;
      const category = x.category || 'Other';
      r.ops.push({ t: 'upsert', table: 'expenses', row: { ...both, item: x.what.trim() || category, merchant: x.who.trim(), category, currency: 'MYR', source: 'statement' } });
    } else {
      r.incomes++;
      r.inSen += x.sen;
      const source = x.category || 'Other';
      const notes = x.what.trim();
      r.ops.push({ t: 'upsert', table: 'incomes', row: { ...both, source, from: x.who.trim(), notes: notes.toLowerCase() === source.toLowerCase() ? '' : notes } });
    }
  }
  return r;
}

/** Saves a checked statement: the ticked lines go to Money, the rest stay with it. */
export function saveStatementOps(info: StatementInfo, rows: readonly StatementRow[], alreadyIn: number, o: { scope: SpendScope; account: string; tz: string }): SaveResult {
  const money = moneyOps(rows, { ...o, statementId: info.id, memberId: info.memberId });
  const left = rows.filter((x) => !x.on);
  return { ...money, ops: [...money.ops, statementOp(info, left, alreadyIn + rows.length, true, o.tz)] };
}

// ------------------------------------------------------------ looking at it again later

export interface Statement extends StatementInfo {
  /** Read, but not checked yet. */
  fresh: boolean;
  /** How many lines it had. */
  count: number;
  /** Lines that are not in Money. */
  waiting: StatementRow[];
  spends: Expense[];
  incomes: Income[];
  outSen: number;
  inSen: number;
}

export const isStatement = (r: Pick<Receipt, 'kind'>) => r.kind === 'statement';

/** This person's statements, the latest period first. */
export function statementsOf(t: Pick<Tables, 'receipts' | 'expenses' | 'incomes'>, memberId: string): Statement[] {
  const spends = new Map<string, Expense[]>();
  const incomes = new Map<string, Income[]>();
  for (const e of t.expenses) if (e.statementId) spends.set(e.statementId, [...(spends.get(e.statementId) ?? []), e]);
  for (const i of t.incomes ?? []) if (i.statementId) incomes.set(i.statementId, [...(incomes.get(i.statementId) ?? []), i]);
  const sum = (rows: { amountSen: number }[]) => rows.reduce((s, r) => s + (Number(r.amountSen) || 0), 0);
  return t.receipts
    .filter((r) => isStatement(r) && (!r.memberId || r.memberId === memberId))
    .map((r): Statement => {
      const out = spends.get(r.id) ?? [];
      const into = incomes.get(r.id) ?? [];
      return {
        id: r.id,
        bank: r.bank ?? '',
        file: r.file ?? '',
        from: r.from ?? '',
        to: r.to ?? '',
        memberId: r.memberId ?? memberId,
        ts: Number(r.ts) || Date.parse(r.date) || 0,
        fresh: r.state === 'new',
        count: Number(r.itemCount) || 0,
        waiting: unpackRows(r.rows),
        spends: out,
        incomes: into,
        outSen: sum(out),
        inSen: sum(into),
      };
    })
    .sort((a, b) => Number(b.fresh) - Number(a.fresh) || b.to.localeCompare(a.to) || b.ts - a.ts);
}

/** A saved spend or income as a line of its statement again. */
export function rowFromMoney(m: { spend: Expense } | { income: Income }, tz: string): StatementRow {
  const x = 'spend' in m ? m.spend : m.income;
  const ts = Number(x.ts) || 0;
  const time = new Date(ts).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const base = { key: x.id, date: dayKey(ts, tz), time: time === '12:00' ? '' : time, sen: Number(x.amountSen) || 0, method: x.paymentMethod ?? '', printed: x.printed ?? '', on: false };
  if ('spend' in m) return { ...base, kind: 'expense', who: m.spend.merchant ?? '', what: m.spend.item === m.spend.category ? '' : (m.spend.item ?? ''), category: m.spend.category || 'Other' };
  return { ...base, kind: 'income', who: m.income.from ?? '', what: m.income.notes ?? '', category: m.income.source || 'Other' };
}

const infoOf = (s: Statement): StatementInfo => ({ id: s.id, bank: s.bank, file: s.file, from: s.from, to: s.to, memberId: s.memberId, ts: s.ts });

/**
 * Takes spends and income of a statement out of Money again. They stay with the statement, as they are
 * now, so they can be put back. A meal linked to a spend is kept. `ids` missing: everything.
 */
export function takeOutOps(s: Statement, tables: Pick<Tables, 'meals'>, tz: string, ids?: ReadonlySet<string>): Op[] {
  const spends = s.spends.filter((e) => !ids || ids.has(e.id));
  const incomes = s.incomes.filter((i) => !ids || ids.has(i.id));
  if (!spends.length && !incomes.length) return [];
  const back = [...spends.map((spend) => rowFromMoney({ spend }, tz)), ...incomes.map((income) => rowFromMoney({ income }, tz))];
  const waiting = [...s.waiting, ...back].sort((a, b) => a.date.localeCompare(b.date));
  return [
    ...spends.flatMap((e) => deleteExpenseOps(e.id, tables.meals, false)),
    ...incomes.map((i): Op => ({ t: 'delete', table: 'incomes', id: i.id })),
    statementOp(infoOf(s), waiting, s.count, true, tz),
  ];
}

/** Puts one waiting line into Money as it is. */
export function putInOps(s: Statement, key: string, o: { scope: SpendScope; account: string; tz: string }): Op[] {
  const row = s.waiting.find((r) => r.key === key);
  if (!row) return [];
  return [
    ...moneyOps([{ ...row, on: true }], { ...o, statementId: s.id, memberId: s.memberId }).ops,
    statementOp(infoOf(s), s.waiting.filter((r) => r.key !== key), s.count, !s.fresh, o.tz),
  ];
}

/** Removes the statement. What it added stays in Money (take it out first to remove that too). */
export function deleteStatementOps(s: Statement): Op[] {
  return [
    ...s.spends.map((e): Op => ({ t: 'upsert', table: 'expenses', row: { id: e.id, statementId: '' } })),
    ...s.incomes.map((i): Op => ({ t: 'upsert', table: 'incomes', row: { id: i.id, statementId: '' } })),
    { t: 'delete', table: 'receipts', id: s.id },
  ];
}

// ------------------------------------------------------------ statements read before v1.57

/** Until v1.56 the shop or person of a statement line was saved as its name, and nothing said where it came from. */
export function oldImports(t: Pick<Tables, 'expenses' | 'incomes'>, memberId: string): { spends: Expense[]; incomes: Income[] } {
  const mine = (r: { memberId?: string; statementId?: string }) => !r.statementId && (!r.memberId || r.memberId === memberId);
  const oldType = new Set(['Salary', 'Bonus', 'Transfer', 'Refund', 'Other']);
  return {
    spends: t.expenses.filter((e) => mine(e) && e.source === 'receipt' && !e.receiptId && !(Array.isArray(e.lines) && e.lines.length) && !!e.merchant && e.item === e.merchant),
    incomes: (t.incomes ?? []).filter((i) => mine(i) && !i.from && oldType.has(i.notes ?? '') && !!i.source && !oldType.has(i.source)),
  };
}

/** What the old reader's name says now. It had lost its capitals ("Zus Coffee"), so they are worked out again. */
export const describeOld = (name: string, kind: Way) => describe([name.toUpperCase()], kind);

/** Moves the shop or person to its own field and gathers them under one statement, so they can be looked through. */
export function tidyOldOps(old: { spends: readonly Expense[]; incomes: readonly Income[] }, info: Omit<StatementInfo, 'from' | 'to'>, categories: readonly string[], tz: string): Op[] {
  const ops: Op[] = [];
  const dates: { date: string }[] = [];
  for (const e of old.spends) {
    const n = describeOld(e.item, 'expense');
    // Categories the old reader made up ("Health & Personal") are not in the app's list.
    const category = categories.includes(e.category) && e.category !== 'Other' ? e.category : categories.includes(n.category) ? n.category : 'Other';
    dates.push({ date: dayKey(Number(e.ts) || 0, tz) });
    ops.push({ t: 'upsert', table: 'expenses', row: { id: e.id, item: n.what || category, merchant: n.who || e.merchant || '', category, source: 'statement', statementId: info.id, printed: e.item } });
  }
  for (const i of old.incomes) {
    const n = describeOld(i.source, 'income');
    dates.push({ date: dayKey(Number(i.ts) || 0, tz) });
    ops.push({ t: 'upsert', table: 'incomes', row: { id: i.id, source: i.notes ?? 'Other', from: n.who || i.source, notes: '', statementId: info.id, printed: i.source } });
  }
  if (!ops.length) return [];
  return [...ops, statementOp({ ...info, ...span(dates) }, [], ops.length, true, tz)];
}
