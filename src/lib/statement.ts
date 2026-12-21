// Bank statement & transaction screenshot/PDF/CSV parser and de-duplicator.
// Accurately handles trailing signs like "130.45-" (expense) and "20.00+" (income),
// and flags transactions that are already in the user's Expenses or Incomes log.
import type { Category } from './food/model';
import { dayKey } from './food/time';
import type { Expense } from './food/types';
import type { Income } from './money';
import { newId } from './ops';
import type { Op } from './types';

export type StatementRowKind = 'expense' | 'income';

export interface ParsedStatementTx {
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  description: string;
  rawAmount?: string;
  amount: number; // positive RM float
  kind: StatementRowKind;
  category?: string;
  paymentMethod?: string;
}

export interface StatementDraftRow {
  key: string;
  selected: boolean;
  date: string;
  time: string;
  description: string;
  amountSen: number;
  kind: StatementRowKind;
  category: string;
  paymentMethod: string;
  duplicateOf?: { id: string; item: string; date: string };
}

/**
 * Parses a number string that may have a trailing or leading sign or DR/CR marker:
 *  - "130.45-" / "-130.45" / "130.45 DR" -> { amountSen: 13045, kind: 'expense' }
 *  - "20.00+"  / "+20.00"  / "20.00 CR"  -> { amountSen: 2000,  kind: 'income' }
 */
export function parseSignedAmount(
  raw: string | number,
  fallbackKind: StatementRowKind = 'expense',
): { amountSen: number; kind: StatementRowKind } | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw === 0) return null;
    return {
      amountSen: Math.round(Math.abs(raw) * 100),
      kind: raw < 0 ? 'expense' : fallbackKind,
    };
  }
  const s = raw.trim();
  if (!s) return null;
  const isMinus = /-$|^-\s*|\b(dr|debit|out)\b/i.test(s) || /^\([\d,.]+\)$/.test(s);
  const isPlus = /\+$|^\+\s*|\b(cr|credit|in)\b/i.test(s);
  const cleaned = s.replace(/[^0-9.,]/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(cleaned);
  if (!m) return null;
  const whole = parseInt(m[1] ?? '0', 10);
  const frac = m[2] ? parseInt(m[2].padEnd(2, '0'), 10) : 0;
  const sen = whole * 100 + frac;
  if (!sen || !Number.isSafeInteger(sen)) return null;
  const kind: StatementRowKind = isMinus ? 'expense' : isPlus ? 'income' : fallbackKind;
  return { amountSen: sen, kind };
}

const EXPENSE_CATS = new Set<string>([
  'Food & Drinks',
  'Groceries',
  'Transport',
  'Bills & Utilities',
  'Shopping',
  'Health & Personal',
  'Home & Family',
  'Entertainment',
  'Other',
]);

export function guessStatementCategory(desc: string, kind: StatementRowKind, suggested?: string): string {
  if (kind === 'income') {
    if (suggested && ['Salary', 'Bonus', 'Transfer', 'Refund', 'Other'].includes(suggested)) return suggested;
    const t = desc.toLowerCase();
    if (/salary|gaji|payroll/.test(t)) return 'Salary';
    if (/refund|cashback|rebate/.test(t)) return 'Refund';
    return 'Transfer';
  }
  if (suggested && EXPENSE_CATS.has(suggested)) return suggested as Category;
  const t = desc.toLowerCase();
  if (/lotus|mydin|jaya grocer|aeon|99 speedmart|econsave|village grocer|giant|kk super/.test(t)) return 'Groceries';
  if (/mamak|cafe|coffee|kopi|restaurant|restoran|nasi|makan|food|grabfood|foodpanda|mcd|kfc|baker|roti|gardenia|zus|tealive/.test(t))
    return 'Food & Drinks';
  if (/petronas|shell|caltex|bhp|touch n go|tng|rapidkl|mrt|lrt|grab|parking|toll|plus/.test(t)) return 'Transport';
  if (/tnb|tenaga|air selangor|indah water|unifi|maxis|celcom|digi|yes 5g|astro|bill|coway|cuckoo/.test(t)) return 'Bills & Utilities';
  if (/watson|guardian|pharmacy|clinic|klinik|hospital|dental/.test(t)) return 'Health & Personal';
  if (/shopee|lazada|uniqlo|ikea|mr diy/.test(t)) return 'Shopping';
  return 'Other';
}

function dayDiff(isoA: string, isoB: string): number {
  const a = Date.parse(isoA.slice(0, 10));
  const b = Date.parse(isoB.slice(0, 10));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.abs(Math.round((a - b) / 86400000));
}

/**
 * Checks if a parsed statement row already exists in the user's Expenses or Incomes log
 * (same amount in sen and within ±1 calendar day to account for bank posting dates).
 */
export function findExistingStatementMatch(
  row: { date: string; amountSen: number; kind: StatementRowKind; description: string },
  expenses: readonly Expense[],
  incomes: readonly Income[],
  tz: string,
): { id: string; item: string; date: string } | undefined {
  if (row.kind === 'expense') {
    for (const e of expenses) {
      if (Number(e.amountSen) !== row.amountSen) continue;
      const d = dayKey(Number(e.ts) || 0, tz);
      if (dayDiff(row.date, d) <= 1) {
        return { id: e.id, item: e.item || e.merchant || 'Spend', date: d };
      }
    }
  } else {
    for (const i of incomes) {
      if (Number(i.amountSen) !== row.amountSen) continue;
      const d = dayKey(Number(i.ts) || 0, tz);
      if (dayDiff(row.date, d) <= 1) {
        return { id: i.id, item: i.source || i.notes || 'Income', date: d };
      }
    }
  }
  return undefined;
}

export function buildStatementDrafts(
  parsed: readonly ParsedStatementTx[],
  expenses: readonly Expense[],
  incomes: readonly Income[],
  defaultPayment: string,
  today: string,
  tz: string,
): StatementDraftRow[] {
  const usedIds = new Set<string>();
  return parsed
    .map((p, idx): StatementDraftRow | null => {
      const signed = p.rawAmount
        ? parseSignedAmount(p.rawAmount, p.kind) ?? parseSignedAmount(p.amount, p.kind)
        : parseSignedAmount(p.amount, p.kind);
      if (!signed || signed.amountSen <= 0) return null;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(p.date?.slice(0, 10) ?? '') ? p.date.slice(0, 10) : today;
      const time = /^\d{2}:\d{2}$/.test(p.time ?? '') ? p.time! : '12:00';
      const description = (p.description || 'Transaction').trim();
      const kind = signed.kind;
      const category = guessStatementCategory(description, kind, p.category);
      const paymentMethod = (p.paymentMethod || defaultPayment || 'Bank').trim();

      const match = findExistingStatementMatch(
        { date, amountSen: signed.amountSen, kind, description },
        expenses.filter((e) => !usedIds.has(e.id)),
        incomes.filter((i) => !usedIds.has(i.id)),
        tz,
      );
      if (match) usedIds.add(match.id);

      return {
        key: `st-${idx}-${newId().slice(0, 4)}`,
        selected: !match,
        date,
        time,
        description,
        amountSen: signed.amountSen,
        kind,
        category,
        paymentMethod,
        duplicateOf: match,
      };
    })
    .filter((x): x is StatementDraftRow => x !== null);
}

export function statementSaveOps(
  rows: readonly StatementDraftRow[],
  opts: { memberId: string; scope: 'personal' | 'household' },
): { ops: Op[]; expenseCount: number; incomeCount: number; totalExpenseSen: number; totalIncomeSen: number } {
  const ops: Op[] = [];
  let expenseCount = 0;
  let incomeCount = 0;
  let totalExpenseSen = 0;
  let totalIncomeSen = 0;

  for (const r of rows) {
    if (!r.selected || r.amountSen <= 0) continue;
    const ts = Date.parse(`${r.date}T${r.time || '12:00'}:00`) || Date.now();
    if (r.kind === 'expense') {
      expenseCount++;
      totalExpenseSen += r.amountSen;
      ops.push({
        t: 'upsert',
        table: 'expenses',
        row: {
          id: newId(),
          ts,
          item: r.description.trim() || r.category,
          merchant: r.description.trim(),
          category: r.category,
          amountSen: r.amountSen,
          currency: 'MYR',
          scope: opts.scope,
          memberId: opts.memberId,
          source: 'receipt',
          paymentMethod: r.paymentMethod.trim(),
        },
      });
    } else {
      incomeCount++;
      totalIncomeSen += r.amountSen;
      ops.push({
        t: 'upsert',
        table: 'incomes',
        row: {
          id: newId(),
          ts,
          source: r.description.trim() || r.category || 'Income',
          amountSen: r.amountSen,
          paymentMethod: r.paymentMethod.trim(),
          scope: opts.scope,
          memberId: opts.memberId,
          notes: r.category && r.category !== r.description.trim() ? r.category : '',
        },
      });
    }
  }

  return { ops, expenseCount, incomeCount, totalExpenseSen, totalIncomeSen };
}

export const STATEMENT_PROMPT =
  'Read every transaction from this bank or e-wallet statement (PDF or screenshot). ' +
  'IMPORTANT SIGN RULE: An amount with a trailing or leading minus like "130.45-" or "-130.45" or marked DR / Debit / Payment / Transfer Out is an EXPENSE (kind: "expense"). ' +
  'An amount with a trailing or leading plus like "20.00+" or "+20.00" or marked CR / Credit / Deposit / Transfer In is an INCOME (kind: "income"). ' +
  'Ignore opening/closing balance summary lines. ' +
  'For each transaction return: date (YYYY-MM-DD), time (HH:mm if shown, else ""), description (clean merchant or recipient name in Title Case), ' +
  'rawAmount (exact printed amount string including any + or - sign, e.g. "130.45-" or "20.00+"), amount (positive number in RM), ' +
  'kind ("expense" or "income"), category (one of "Food & Drinks", "Groceries", "Transport", "Bills & Utilities", "Shopping", "Health & Personal", "Home & Family", "Entertainment", "Other", or for income "Salary", "Refund", "Transfer"), ' +
  'and paymentMethod (e.g. "Maybank", "CIMB", "QR", "TNG", "Card" inferred from the statement).';

export const STATEMENT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    bankOrWallet: { type: 'STRING' },
    transactions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          date: { type: 'STRING' },
          time: { type: 'STRING' },
          description: { type: 'STRING' },
          rawAmount: { type: 'STRING' },
          amount: { type: 'NUMBER' },
          kind: { type: 'STRING' },
          category: { type: 'STRING' },
          paymentMethod: { type: 'STRING' },
        },
        required: ['date', 'description', 'amount', 'kind'],
      },
    },
  },
  required: ['transactions'],
};

/**
 * Simple CSV / plain-text parser fallback for CSV bank exports.
 */
export function parseStatementCsv(text: string, defaultYear = new Date().getFullYear()): ParsedStatementTx[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: ParsedStatementTx[] = [];
  for (const line of lines) {
    // Match date (YYYY-MM-DD or DD/MM/YYYY or DD Mon YYYY) + description + signed amount (e.g. 130.45- or 20.00+)
    const dateMatch = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/.exec(line);
    const amtMatch = /([+-]?\s*(?:RM|MYR)?\s*\d{1,3}(?:,\d{3})*\.\d{2}\s*[+-]?(?:\s*(?:DR|CR))?)/i.exec(line);
    if (!dateMatch || !amtMatch) continue;
    let iso = dateMatch[1]!;
    if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(iso)) {
      const [d, m, yRaw] = iso.split(/[/-]/).map(Number) as [number, number, number];
      const y = yRaw < 100 ? (yRaw <= 69 ? 2000 + yRaw : 1900 + yRaw) : yRaw || defaultYear;
      iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    const rawAmount = amtMatch[1]!.trim();
    const parsedAmt = parseSignedAmount(rawAmount);
    if (!parsedAmt) continue;
    const desc = line
      .replace(dateMatch[0], '')
      .replace(amtMatch[0], '')
      .replace(/^[,;\s"|]+|[,;\s"|]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    out.push({
      date: iso,
      description: desc || 'Transaction',
      rawAmount,
      amount: parsedAmt.amountSen / 100,
      kind: parsedAmt.kind,
    });
  }
  return out;
}
