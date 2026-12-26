// Bank statements: saving the checked lines, finding what is in Money already, and the kept statement that
// can be opened, changed and taken out again.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyOps, invertOps, normalizeRow, normalizeTables } from '@/lib/ops';
import type { Expense } from '@/lib/food/types';
import type { Income } from '@/lib/money';
import {
  MAX_ROWS,
  deleteStatementOps,
  markKnown,
  matchKnown,
  oldImports,
  packRows,
  putInOps,
  sameAs,
  saveStatementOps,
  statementOp,
  statementsOf,
  takeOutOps,
  tidyOldOps,
  unpackRows,
  type Known,
  type StatementInfo,
  type StatementRow,
} from '@/lib/statement';
import { findDuplicateReceipt } from '@/lib/receiptLines';
import { emptyTables, type Tables } from '@/lib/types';
import { fakeGoogle } from './fakeGoogle';

const TZ = 'Asia/Kuala_Lumpur';
const info: StatementInfo = { id: 'st1', bank: 'Maybank', file: 'dec.pdf', from: '2026-12-01', to: '2026-12-28', memberId: 'a', ts: Date.parse('2026-12-29T10:00:00+08:00') };
const row = (p: Partial<StatementRow> = {}): StatementRow => ({
  key: 'r0', date: '2026-12-01', time: '', sen: 1190, kind: 'expense', who: 'ZUS Coffee', what: 'Coffee', category: 'Food & Drinks', method: 'Debit card', printed: 'SALE DEBIT | ZUS COFFEE KEPONG *', on: true, ...p,
});
const rows = [
  row(),
  row({ key: 'r1', kind: 'income', sen: 523055, who: 'Gemilang Maju', what: 'Salary', category: 'Salary', method: 'Online banking', printed: 'SALARY CREDIT | GEMILANG MAJU SDN BHD', date: '2026-12-28', time: '09:15' }),
  row({ key: 'r2', sen: 5000, who: '', what: '', category: 'Other', on: false, printed: 'FUND TRANSFER' }),
];
const opts = { scope: 'personal' as const, account: 'Maybank', tz: TZ };
const run = (t: Tables, ops: Parameters<typeof applyOps>[1]) => applyOps(t, ops);
const saved = () => run(emptyTables(), saveStatementOps(info, rows, 0, opts).ops);

describe('saving a statement', () => {
  it('puts the shop or person in its own field, and what it was for in the name', () => {
    const t = saved();
    expect(t.expenses).toHaveLength(1);
    expect(t.expenses[0]).toMatchObject({ item: 'Coffee', merchant: 'ZUS Coffee', category: 'Food & Drinks', paymentMethod: 'Debit card', account: 'Maybank', amountSen: 1190, source: 'statement', statementId: 'st1', printed: 'SALE DEBIT | ZUS COFFEE KEPONG *' });
    expect(t.expenses[0]!.ts).toBe(Date.parse('2026-12-01T12:00:00+08:00'));
    expect(t.incomes[0]).toMatchObject({ source: 'Salary', from: 'Gemilang Maju', amountSen: 523055, account: 'Maybank' });
    expect(t.incomes[0]!.notes).toBeUndefined(); // "Salary" twice says nothing
    expect(t.incomes[0]!.ts).toBe(Date.parse('2026-12-28T09:15:00+08:00'));
  });

  it('a line without a purpose is named after its category, like everywhere in Money', () => {
    const t = run(emptyTables(), saveStatementOps(info, [row({ what: '', category: 'Transport' })], 0, opts).ops);
    expect(t.expenses[0]).toMatchObject({ item: 'Transport', merchant: 'ZUS Coffee' });
  });

  it('keeps the lines that were left out with the statement', () => {
    const [s] = statementsOf(saved(), 'a');
    expect(s).toMatchObject({ bank: 'Maybank', from: '2026-12-01', to: '2026-12-28', fresh: false, count: 3, outSen: 1190, inSen: 523055 });
    expect(s!.waiting).toHaveLength(1);
    expect(s!.waiting[0]).toMatchObject({ sen: 5000, on: false, printed: 'FUND TRANSFER' });
    expect(statementsOf(saved(), 'b')).toEqual([]); // the other person's own
  });

  it('is kept before it is checked, and Undo brings it back to that', () => {
    const before = run(emptyTables(), [statementOp(info, rows, 3, false, TZ)]);
    expect(statementsOf(before, 'a')[0]).toMatchObject({ fresh: true, spends: [], count: 3 });
    const ops = saveStatementOps(info, rows, 0, opts).ops;
    const after = run(before, ops);
    expect(statementsOf(after, 'a')[0]!.fresh).toBe(false);
    const back = run(after, invertOps(before, ops));
    expect(back.expenses).toEqual([]);
    expect(statementsOf(back, 'a')[0]).toMatchObject({ fresh: true, count: 3 });
    expect(statementsOf(back, 'a')[0]!.waiting).toHaveLength(3);
  });
});

describe('looking at it again', () => {
  it('takes one line out of Money and puts it back as it was', () => {
    const t = saved();
    const s = statementsOf(t, 'a')[0]!;
    const out = run(t, takeOutOps(s, t, TZ, new Set([s.spends[0]!.id])));
    expect(out.expenses).toEqual([]);
    expect(out.incomes).toHaveLength(1);
    const s2 = statementsOf(out, 'a')[0]!;
    expect(s2.waiting).toHaveLength(2);
    const coffee = s2.waiting.find((r) => r.sen === 1190)!;
    expect(coffee).toMatchObject({ who: 'ZUS Coffee', what: 'Coffee', category: 'Food & Drinks', time: '', printed: 'SALE DEBIT | ZUS COFFEE KEPONG *' });
    const back = run(out, putInOps(s2, coffee.key, opts));
    expect(back.expenses[0]).toMatchObject({ item: 'Coffee', merchant: 'ZUS Coffee', statementId: 'st1' });
    expect(statementsOf(back, 'a')[0]!.waiting).toHaveLength(1);
  });

  it('takes everything out, with changes made since, and Undo puts it all back', () => {
    let t = saved();
    t = run(t, [{ t: 'upsert', table: 'expenses', row: { id: t.expenses[0]!.id, item: 'Latte', amountSen: 1290 } }]);
    t.meals.push({ id: 'm1', expenseId: t.expenses[0]!.id } as Tables['meals'][number]);
    const ops = takeOutOps(statementsOf(t, 'a')[0]!, t, TZ);
    const out = run(t, ops);
    expect([out.expenses.length, out.incomes.length]).toEqual([0, 0]);
    expect(out.meals[0]!.expenseId).toBeFalsy(); // the meal stays
    const s = statementsOf(out, 'a')[0]!;
    expect(s.waiting).toHaveLength(3);
    expect(s.waiting.find((r) => r.what === 'Latte')).toMatchObject({ sen: 1290, who: 'ZUS Coffee' });
    const back = run(out, invertOps(t, ops));
    expect(back.expenses[0]).toMatchObject({ item: 'Latte', statementId: 'st1' });
    expect(statementsOf(back, 'a')[0]!.waiting).toHaveLength(1);
  });

  it('deleting the statement leaves Money alone', () => {
    const t = saved();
    const out = run(t, deleteStatementOps(statementsOf(t, 'a')[0]!));
    expect(statementsOf(out, 'a')).toEqual([]);
    expect(out.expenses[0]).toMatchObject({ item: 'Coffee', merchant: 'ZUS Coffee' });
    expect(out.expenses[0]!.statementId).toBeUndefined();
    expect(out.incomes).toHaveLength(1);
  });

  it('fits a very long statement in one cell of the Sheet', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => row({ key: `r${i}`, printed: `DUITNOW QR | ${i} A LONG SHOP NAME IN KUALA LUMPUR `.repeat(3), who: `Shop number ${i} with quite a long name in Kuala Lumpur`, what: `Something ${i}` }));
    expect(unpackRows(packRows(many(100)))[99]).toMatchObject({ sen: 1190, who: many(100)[99]!.who, printed: many(100)[99]!.printed.slice(0, 160), on: true });
    const packed = packRows(many(MAX_ROWS));
    expect(JSON.stringify(packed).length).toBeLessThan(50_000);
    expect(unpackRows(packed)).toHaveLength(MAX_ROWS);
    expect(unpackRows(packed)[799]).toMatchObject({ sen: 1190, category: 'Food & Drinks', on: true });
  });

  it('comes back from the Sheet as it was sent', () => {
    const op = statementOp(info, rows, 3, false, TZ);
    if (op.t !== 'upsert') throw new Error('upsert');
    const cell = { ...op.row, rows: JSON.stringify(op.row.rows), ts: String(op.row.ts) };
    const back = normalizeRow('receipts', cell) as unknown as Tables['receipts'][number];
    expect(back.ts).toBe(info.ts);
    expect(unpackRows(back.rows)).toHaveLength(3);
    expect(unpackRows('nonsense')).toEqual([]);
  });

  it('goes through the Google script and back, without a new tab', () => {
    const g = fakeGoogle(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), () => null);
    const ops = saveStatementOps(info, rows, 0, opts).ops;
    expect(g.app('push', { ops })).toMatchObject({ ok: true });
    const pulled = normalizeTables(g.app('pull').tables);
    const [s] = statementsOf(pulled, 'a');
    expect(s).toMatchObject({ bank: 'Maybank', from: '2026-12-01', to: '2026-12-28', ts: info.ts, fresh: false, count: 3, outSen: 1190, inSen: 523055 });
    expect(s!.waiting).toEqual(statementsOf(saved(), 'a')[0]!.waiting);
    expect(s!.spends[0]).toMatchObject({ item: 'Coffee', merchant: 'ZUS Coffee', printed: 'SALE DEBIT | ZUS COFFEE KEPONG *' });
    expect(s!.incomes[0]).toMatchObject({ source: 'Salary', from: 'Gemilang Maju' });
  });

  it('is never taken for a receipt', () => {
    const t = run(emptyTables(), [statementOp(info, rows, 3, false, TZ)]);
    expect(findDuplicateReceipt(t, { store: '', date: '2026-12-29', totalSen: 0, tz: TZ })).toBeNull();
    // A receipt scanned after the statement is recognised by the line it already has.
    expect(findDuplicateReceipt(saved(), { store: 'ZUS Coffee', date: '2026-12-01', totalSen: 1190, tz: TZ })).toMatchObject({ totalSen: 1190 });
  });
});

describe('what is in Money already', () => {
  const k = (p: Partial<Known>): Known => ({ id: 'k', kind: 'expense', sen: 1190, day: '2026-12-01', name: 'Latte', ...p });

  it('leaves it out, and money between own accounts too', () => {
    const marked = markKnown([row(), row({ key: 'r1', own: true, sen: 90000 }), row({ key: 'r2', sen: 700 })], [k({})], true);
    expect(marked.map((r) => r.on)).toEqual([false, false, true]);
    expect(marked[0]!.dup?.name).toBe('Latte');
  });

  it('finds the same shop when the bank posts days later, but not another shop', () => {
    expect(matchKnown([row({ date: '2026-12-04' })], [k({ shop: 'ZUS Coffee Kepong' })]).size).toBe(1);
    expect(matchKnown([row({ date: '2026-12-04' })], [k({ shop: 'Tealive' })]).size).toBe(0);
    expect(matchKnown([row({ date: '2026-12-02' })], [k({ shop: 'Tealive' })]).size).toBe(0);
    expect(matchKnown([row({ date: '2026-12-02' })], [k({})]).size).toBe(1); // no shop to compare
    expect(matchKnown([row({ kind: 'income' })], [k({})]).size).toBe(0);
  });

  it('two equal coffees need two entries', () => {
    expect(matchKnown([row(), row({ key: 'r1' })], [k({})]).size).toBe(1);
    expect(matchKnown([row(), row({ key: 'r1' })], [k({}), k({ id: 'k2' })]).size).toBe(2);
  });

  it('a correction can go to every line of the same shop', () => {
    const all = [row(), row({ key: 'r1', printed: 'SALE DEBIT | ZUS COFFEE KEPONG 0091' }), row({ key: 'r2', printed: 'SALE DEBIT | TEALIVE' }), row({ key: 'r3', printed: 'FUND TRANSFER' })];
    expect(sameAs(all, all[0]!).map((r) => r.key)).toEqual(['r1']);
    expect(sameAs(all, all[3]!)).toEqual([]);
  });
});

describe('statements read before v1.57', () => {
  const ts = Date.parse('2026-11-20T12:00:00+08:00');
  const e = (p: Partial<Expense>) => ({ id: 'e1', memberId: 'a', scope: 'personal', ts, item: 'Zus Coffee', merchant: 'Zus Coffee', category: 'Food & Drinks', amountSen: 1190, currency: 'MYR', source: 'receipt', ...p }) as Expense;
  const i = (p: Partial<Income>) => ({ id: 'i1', memberId: 'a', scope: 'personal', ts, source: 'Ahmad Faiz', amountSen: 2000, notes: 'Transfer', ...p }) as Income;

  it('finds only those', () => {
    const t = {
      expenses: [e({}), e({ id: 'r', receiptId: 'rec' }), e({ id: 'm', source: 'manual' }), e({ id: 'n', item: 'Latte' }), e({ id: 'b', memberId: 'b' }), e({ id: 'l', lines: [{} as never] })],
      incomes: [i({}), i({ id: 's', source: 'Salary' }), i({ id: 'o', notes: 'thanks' })],
    };
    const old = oldImports(t, 'a');
    expect(old.spends.map((x) => x.id)).toEqual(['e1']);
    expect(old.incomes.map((x) => x.id)).toEqual(['i1']);
  });

  it('moves the name to the shop or person, and Undo puts it back', () => {
    const t: Tables = { ...emptyTables(), expenses: [e({}), e({ id: 'e2', item: 'Watsons', merchant: 'Watsons', category: 'Health & Personal' })], incomes: [i({})] };
    const ops = tidyOldOps(oldImports(t, 'a'), { id: 'old', bank: 'Earlier scans', file: '', memberId: 'a', ts: info.ts }, ['Food & Drinks', 'Personal Care', 'Other'], TZ);
    const out = run(t, ops);
    expect(out.expenses[0]).toMatchObject({ item: 'Drinks', merchant: 'ZUS Coffee', category: 'Food & Drinks', amountSen: 1190, statementId: 'old' });
    expect(out.expenses[1]).toMatchObject({ item: 'Personal care', merchant: 'Watsons', category: 'Personal Care' });
    expect(out.incomes[0]).toMatchObject({ source: 'Transfer', from: 'Ahmad Faiz' });
    expect(statementsOf(out, 'a')[0]).toMatchObject({ bank: 'Earlier scans', from: '2026-11-20', count: 3 });
    expect(oldImports(out, 'a').spends).toEqual([]);
    const back = run(out, invertOps(t, ops));
    expect(back.expenses[0]).toMatchObject({ item: 'Zus Coffee', merchant: 'Zus Coffee', source: 'receipt' });
    expect(back.receipts).toEqual([]);
  });
});
