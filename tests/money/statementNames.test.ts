// The shop or person of a statement line, what it was for, and reading a whole file (with a stand-in AI).
import { readFileSync } from 'node:fs';
import { describe as group, expect, it } from 'vitest';
import { EXPENSE_CATEGORIES, type Expense } from '@/lib/food/types';
import { INCOME_SOURCES, type Income } from '@/lib/money';
import { statementMemory } from '@/lib/statement';
import { alike, bankKey, cleanName, describe, sameHolder } from '@/lib/statementNames';
import { StatementError, isPrinted, mergeOverlap, readStatement, settleNames, splitFiles, type AiRequest, type ReadContext } from '@/lib/statementRead';
import type { BankRow } from '@/lib/statementText';

const pdf = (name: string) => new File([readFileSync(new URL(`../fixtures/statements/${name}.pdf`, import.meta.url))], `${name}.pdf`, { type: 'application/pdf' });
const say = (lines: string[], kind: 'expense' | 'income' = 'expense', bank = 'Maybank') => {
  const n = describe(lines, kind, { bank });
  return [n.who, n.what, n.category, n.method];
};

group('who and what', () => {
  it('puts the shop in one place and what it was for in the other', () => {
    expect(say(['SALE DEBIT', 'ZUS COFFEE KEPONG *'])).toEqual(['ZUS Coffee Kepong', 'Drinks', 'Food & Drinks', 'Debit card']);
    expect(say(['PAYMENT VIA MYDEBIT', "LOTUS'S KEPONG 2231 *"])).toEqual(["Lotus's Kepong", 'Groceries', 'Groceries', 'Debit card']);
    expect(say(['SALE DEBIT', 'PETRONAS JLN KEPONG KUALA LUMPUR MY'])).toEqual(['Petronas Jln Kepong', 'Petrol', 'Transport', 'Debit card']);
    expect(say(['FPX PAYMENT FR A/', 'TENAGA NASIONAL BERHAD'])).toEqual(['Tenaga Nasional', 'Electricity', 'Bills & Utilities', 'Online banking']);
    expect(say(['DUITNOW QR-', 'RESTORAN NASI KANDAR PELITA', 'QR PAY'])).toEqual(['Restoran Nasi Kandar Pelita', 'Meal', 'Food & Drinks', 'DuitNow QR']);
    expect(say(['GIRO PYMT MAXIS'])).toEqual(['Maxis', 'Phone bill', 'Bills & Utilities', 'Online banking']);
  });

  it('a transfer: the person, and the note they were sent with', () => {
    expect(say(['TRANSFER TO A/C', 'AHMAD FAIZ BIN ALI *', 'DINNER SEMALAM', 'MBB CT-'])).toEqual(['Ahmad Faiz bin Ali', 'Dinner semalam', 'Food & Drinks', 'Online banking']);
    expect(say(['DUITNOW TO ACCOUNT', 'LIM WEI MING'])).toEqual(['Lim Wei Ming', 'Transfer', 'Other', 'Online banking']);
    expect(say(['TRANSFER FR A/C', 'SITI NUR AISYAH BINTI ZAIN *', 'SEWA RUMAH DIS'], 'income')).toEqual(['Siti Nur Aisyah binti Zain', 'Sewa rumah dis', 'Transfer', 'Online banking']);
    expect(say(['SALARY CREDIT', 'GEMILANG MAJU SDN BHD', 'GAJI DIS'], 'income')).toEqual(['Gemilang Maju', 'Salary', 'Salary', 'Online banking']);
  });

  it('does not make up a name when there is none', () => {
    expect(describe(['FUND TRANSFER'], 'expense', { bank: 'CIMB' }).who).toBe('');
    expect(say(['HANDLING CHRG'], 'expense', 'Public Bank').slice(0, 2)).toEqual(['Public Bank', 'Bank charge']);
    expect(say(['INTEREST CREDIT'], 'income', 'CIMB').slice(0, 3)).toEqual(['CIMB', 'Interest', 'Investment']);
  });

  it('own money moving is not a spend: cards, own accounts, wallet reloads', () => {
    expect(describe(['PAYMENT RECEIVED - THANK YOU'], 'income', { bank: 'RHB', card: true })).toMatchObject({ who: 'RHB', what: 'Card payment', own: true });
    expect(describe(['TRANSFER TO A/C', 'MUHAMMAD UJI BIN CU'], 'expense', { bank: 'CIMB', holder: 'MUHAMMAD UJI BIN CUBA' })).toMatchObject({ what: 'Own transfer', own: true });
    expect(describe(['Success Reload Quick Reload Payment'], 'income', { bank: "Touch 'n Go" })).toMatchObject({ what: 'Reload', own: true });
    expect(describe(['SALE DEBIT', 'ZUS COFFEE'], 'expense', { bank: 'CIMB', holder: 'MUHAMMAD UJI BIN CUBA' }).own).toBe(false);
    expect(sameHolder('Ali', 'ALI BIN ABU')).toBe(false); // too short to be sure
  });

  it('an e-wallet that prints the kind in front of the name', () => {
    expect(say(['Success Parking Flexi Parking MBSA'], 'expense', "Touch 'n Go")).toEqual(['Flexi Parking MBSA', 'Parking', 'Transport', 'TNG eWallet']);
    expect(say(['Success DUITNOW_QRTNGD KK SUPER MART SEKSYEN 7'], 'expense', "Touch 'n Go").slice(0, 2)).toEqual(['KK Super Mart Seksyen 7', 'Groceries']);
  });

  it('writes a shop the way the household writes it', () => {
    expect(cleanName('LOTUS S', ['Lotus’s'])).toBe('Lotus’s');
    expect(cleanName('McDonald’s Kepong 0123')).toBe('McDonald’s Kepong');
    expect(cleanName('NETFLIX.COM')).toBe('Netflix');
    expect(cleanName('OPENAI *CHATGPT SUBSCR')).toBe('OpenAI');
    expect(alike('Lotus’s Kepong', "LOTUS'S")).toBe(true);
    expect(alike('Restoran Ali', 'Restoran Abu')).toBe(false);
  });

  it('the same shop has the same key on the next statement', () => {
    expect(bankKey('SALE DEBIT | ZUS COFFEE KEPONG * | 991')).toBe(bankKey('POS DEBIT | ZUS COFFEE KEPONG 0012'));
    expect(bankKey('TRANSFER TO A/C')).toBe('');
  });
});

const ctx = (ask: ReadContext['ask'], more: Partial<ReadContext> = {}): ReadContext => ({
  ask,
  today: '2027-01-10',
  memory: statementMemory({ expenses: [], incomes: [] }, 'a'),
  stores: [],
  categories: EXPENSE_CATEGORIES,
  incomeTypes: INCOME_SOURCES,
  ...more,
});

group('reading a file', () => {
  it('keeps the bank’s own dates and amounts, and asks the AI only for the names', async () => {
    const asked: AiRequest[] = [];
    const r = await readStatement(
      [pdf('maybank')],
      ctx(async <T,>(req: AiRequest) => {
        asked.push(req);
        return { rows: [{ n: 0, who: 'ZUS Coffee', what: 'Coffee', category: 'Food & Drinks', amount: 999 }, { n: 1, who: 'Somebody Else', what: 'Dinner', category: 'Nonsense' }] } as T;
      }),
    );
    expect(r.bank).toBe('Maybank');
    expect(r.addsUp).toBe(true);
    expect(r.rough).toBeUndefined();
    expect(r.rows[0]).toMatchObject({ who: 'ZUS Coffee', what: 'Coffee', sen: 1190, date: '2026-12-01', category: 'Food & Drinks' });
    // A name that is not on the line, or a category the app does not have, is not taken over.
    expect(r.rows[1]).toMatchObject({ who: 'Ahmad Faiz bin Ali', what: 'Dinner', category: 'Food & Drinks' });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.image).toBeUndefined();
    // The account holder, balances and long numbers stay on the phone.
    expect(asked[0]!.prompt).not.toMatch(/UJI BIN CUBA|4,?200\.00|\d{6}/);
  });

  it('asks about each shop once, 160 lines or not, and works without the AI', async () => {
    let n = 0;
    const r = await readStatement([pdf('maybank-long')], ctx(async () => { n++; throw new Error('busy'); }));
    expect(n).toBe(1);
    expect(r.rough).toBe(true);
    expect(r.rows).toHaveLength(160);
    expect(r.rows[0]).toMatchObject({ who: 'ZUS Coffee Kepong', what: 'Drinks' });
    expect((await readStatement([pdf('cimb')], ctx(null))).rows).toHaveLength(4);
  });

  it('remembers how a line was saved last time, without asking', async () => {
    const expenses = [{ id: '1', memberId: 'a', scope: 'personal', ts: 1, item: 'Teh ais', merchant: 'Pelita', category: 'Entertainment', amountSen: 1, currency: 'MYR', source: 'statement', printed: 'DUITNOW QR- | RESTORAN NASI KANDAR PELITA | QR PAY' }] as Expense[];
    let prompt = '';
    const r = await readStatement([pdf('maybank')], ctx(async <T,>(q: AiRequest) => ((prompt = q.prompt), { rows: [] } as T), { memory: statementMemory({ expenses, incomes: [] as Income[] }, 'a') }));
    expect(r.rows[4]).toMatchObject({ who: 'Pelita', what: 'Teh ais', category: 'Entertainment', method: 'DuitNow QR' });
    expect(prompt).not.toContain('PELITA');
  });

  it('tries the file as text for a CSV, and says so when it finds nothing', async () => {
    const csv = (t: string) => new File([t], 'x.csv', { type: 'text/csv' });
    expect((await readStatement([csv('01/12/2026,ZUS COFFEE,11.90-')], ctx(null))).rows[0]).toMatchObject({ who: 'ZUS Coffee', sen: 1190 });
    await expect(readStatement([csv('hello,there')], ctx(null))).rejects.toBeInstanceOf(StatementError);
  });

  it('screenshots that overlap give each line once, and two equal coffees stay two', () => {
    const row = (date: string, sen: number, name: string): BankRow => ({ date, sen, kind: 'expense', lines: [name], sure: true });
    const a = row('2026-12-01', 500, 'Kopi Kau');
    const merged = mergeOverlap([
      [row('2026-12-03', 900, 'Grab'), a, a],
      [a, a, row('2026-11-30', 100, 'Parkir')],
    ]);
    expect(merged.map((r) => r.sen)).toEqual([900, 500, 500, 100]);
  });

  it('several files: a PDF or CSV is a statement of its own, screenshots belong together', () => {
    const f = (name: string, type: string) => new File(['x'], name, { type });
    const groups = splitFiles([f('a.png', 'image/png'), f('nov.pdf', 'application/pdf'), f('b.jpg', 'image/jpeg'), f('dec.csv', 'application/vnd.ms-excel')]);
    expect(groups.map((g) => g.map((x) => x.name))).toEqual([['nov.pdf'], ['dec.csv'], ['a.png', 'b.jpg']]);
  });

  it('only takes names that are printed', () => {
    expect(isPrinted('Tenaga Nasional', 'FPX | TENAGA NASIONAL BERHAD')).toBe(true);
    expect(isPrinted("McDonald's", 'MCD KEPONG 221')).toBe(true);
    expect(isPrinted('Starbucks', 'FUND TRANSFER')).toBe(false);
    const own = { who: 'Kedai', what: '', category: 'Other', method: '', own: false };
    expect(settleNames(own, { who: 'Kedai', what: 'kedai' }, 'KEDAI', 'expense', { categories: ['Other'], incomeTypes: [] })).toMatchObject({ who: 'Kedai', what: '' });
    // An AI that does not know the kind does not wipe out the one the phone found.
    const power = describe(['FPX PAYMENT TENAGA NASIONAL'], 'expense');
    expect(power.category).toBe('Bills & Utilities');
    expect(settleNames(power, { who: 'TNB', what: 'Bill', category: 'Other' }, 'FPX PAYMENT TENAGA NASIONAL', 'expense', { categories: ['Bills & Utilities', 'Other'], incomeTypes: [] }).category).toBe('Bills & Utilities');
  });
});
