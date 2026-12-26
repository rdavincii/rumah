// Reading a statement from its own text. The PDFs in tests/fixtures/statements are made up (names, numbers
// and shops too), in the layouts Malaysian banks print.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LockedPdfError, openPdf } from '@/lib/pdfText';
import { bankIn, csvCells, proveRows, readCsv, readDate, readLines, readMoney, statementDay, toLines, type BankText, type Line } from '@/lib/statementText';

const TODAY = '2027-01-10';
const bytes = (name: string) => new Uint8Array(readFileSync(new URL(`../fixtures/statements/${name}.pdf`, import.meta.url)));

async function pdf(name: string, password?: string): Promise<BankText> {
  const doc = await openPdf(bytes(name), password);
  const lines: Line[] = [];
  for (let n = 1; n <= doc.pages; n++) lines.push(...(await doc.lines(n)));
  doc.close();
  return readLines(lines, TODAY, `${name}.pdf`);
}
const brief = (t: BankText) => t.rows.map((r) => `${r.date} ${r.kind === 'income' ? '+' : '-'}${r.sen} ${r.lines.join(' | ')}`);

describe('amounts and dates', () => {
  it('reads an amount with its sign', () => {
    expect(readMoney('130.45-')).toEqual({ sen: 13045, sign: -1 });
    expect(readMoney('-130.45')).toEqual({ sen: 13045, sign: -1 });
    expect(readMoney('(45.90)')).toEqual({ sen: 4590, sign: -1 });
    expect(readMoney('RM45.90DR')).toEqual({ sen: 4590, sign: -1 });
    expect(readMoney('20.00+')).toEqual({ sen: 2000, sign: 1 });
    expect(readMoney('+1,250.00')).toEqual({ sen: 125000, sign: 1 });
    expect(readMoney('88.00 CR')).toEqual({ sen: 8800, sign: 1 });
    expect(readMoney('.50')).toEqual({ sen: 50, sign: 0 });
    expect(readMoney('1234567')).toBeNull();
    expect(readMoney('5.5')).toBeNull();
    expect(readMoney('01.12.2026')).toBeNull();
  });

  it('reads dates every way a bank prints them', () => {
    for (const s of ['01/12/2026', '01/12/26', '1-12-2026', '2026-12-01', '01 Dec 2026', '1 December 2026', '01DEC2026', '01-DIS-2026', 'Dec 1, 2026', '2026-12-01T09:30:00']) expect(readDate(s, TODAY), s).toBe('2026-12-01');
    expect(readDate('31/02/2026', TODAY)).toBeNull();
    expect(readDate('KEDAI 12', TODAY)).toBeNull();
    expect(readDate('12.50', TODAY)).toBeNull();
  });

  it('takes the year from the statement, also when it runs over New Year', () => {
    expect(readDate('31/12', '2027-01-05')).toBe('2026-12-31');
    expect(readDate('02/01', '2027-01-05')).toBe('2027-01-02');
    expect(readDate('29 Feb', '2028-03-05')).toBe('2028-02-29');
    expect(statementDay('Account opened 1 Jan 2020\nStatement Date : 31/12/26', TODAY)).toBe('2026-12-31');
    expect(statementDay('Transaction Period: 1 December 2026 - 24 December 2026', TODAY)).toBe('2026-12-24');
  });

  it('knows the bank', () => {
    expect(bankIn('Maybank Islamic Berhad')).toBe('Maybank');
    expect(bankIn("Touch 'n Go eWallet")).toBe("Touch 'n Go");
    expect(bankIn('Kedai Ah Seng')).toBeUndefined();
  });
});

describe('PDF statements', () => {
  it('Maybank: signs behind the amount, the name on the next line, numbers and summary lines left out', async () => {
    const t = await pdf('maybank');
    expect(t.bank).toBe('Maybank');
    expect(t.addsUp).toBe(true);
    expect(t.closingSen).toBe(865240);
    expect(t.holder).toBe('MUHAMMAD UJI BIN CUBA');
    expect(brief(t)).toEqual([
      '2026-12-01 -1190 SALE DEBIT | ZUS COFFEE KEPONG *',
      '2026-12-01 -2500 TRANSFER TO A/C | AHMAD FAIZ BIN ALI * | DINNER SEMALAM | MBB CT-',
      "2026-12-02 -13045 PAYMENT VIA MYDEBIT | LOTUS'S KEPONG 2231 *",
      '2026-12-03 +60000 TRANSFER FR A/C | SITI NUR AISYAH BINTI ZAIN * | SEWA RUMAH DIS',
      '2026-12-05 -1850 DUITNOW QR- | RESTORAN NASI KANDAR PELITA | QR PAY',
      '2026-12-06 -14230 FPX PAYMENT FR A/ | TENAGA NASIONAL BERHAD',
      '2026-12-10 -105000 SALE DEBIT | PETRONAS JLN KEPONG KUALA LUMPUR MY',
      '2026-12-28 +523055 SALARY CREDIT | GEMILANG MAJU SDN BHD | GAJI DIS',
    ]);
  });

  it('reads all 160 lines over 9 pages, and none twice', async () => {
    const t = await pdf('maybank-long');
    // The same shops come back on every page at the same height: each line still has its name.
    expect(t.rows.filter((r) => r.lines.length < 2)).toEqual([]);
    expect(t.rows).toHaveLength(160);
    expect(t.addsUp).toBe(true);
    expect(t.rows.some((r) => /perhatian|muka/i.test(r.lines.join(' ')))).toBe(false);
  });

  it('CIMB: a column for money out and one for money in, without signs', async () => {
    const t = await pdf('cimb');
    expect(t.bank).toBe('CIMB');
    expect(t.addsUp).toBe(true);
    expect(t.holder).toBeUndefined(); // the only name printed is someone who was paid
    expect(brief(t)).toEqual([
      '2026-11-02 -8500 DUITNOW TO ACCOUNT | NURUL HUDA BINTI OMAR | kek birthday',
      '2026-11-05 -15990 POS DEBIT | UNIQLO MID VALLEY KUALA LUMPUR',
      '2026-11-09 +4500 IBG CREDIT | SHOPEE MOBILE MALAYSIA SDN BHD REFUND',
      '2026-11-30 +35 INTEREST CREDIT',
    ]);
  });

  it('Public Bank: the date only once a day, the balance only at the end of it, over New Year', async () => {
    const t = await pdf('pbb');
    expect(t.addsUp).toBe(true);
    expect(brief(t)).toEqual([
      '2026-12-31 -4000 DUITNOW TRSF DR | KEDAI RUNCIT PAK MAT',
      '2026-12-31 +10000 DEP-ECP | LIM WEI MING',
      '2027-01-02 -6800 GIRO PYMT MAXIS',
      '2027-01-02 -50 HANDLING CHRG',
    ]);
  });

  it('a credit card: no sign means spent, CR means paid, and the day it was bought', async () => {
    const t = await pdf('card');
    expect(t.card).toBe(true);
    expect(t.addsUp).toBeUndefined();
    expect(brief(t)).toEqual([
      '2026-11-17 -2340 GRAB*A-7XYZ KUALA LUMPUR MY',
      '2026-11-20 +120000 PAYMENT RECEIVED - THANK YOU',
      '2026-11-30 -8470 OPENAI *CHATGPT SUBSCR USD 20.00',
      '2026-12-04 -5500 NETFLIX.COM KUALA LUMPUR',
    ]);
  });

  it('Touch ’n Go: one amount column, the newest first, the direction from the balance', async () => {
    const t = await pdf('tng');
    expect(t.addsUp).toBe(true);
    expect(t.rows.map((r) => (r.kind === 'income' ? r.sen : -r.sen))).toEqual([-890, -1250, 5000, -200]);
  });

  it('a locked PDF asks for its password, and says when it is wrong', async () => {
    await expect(openPdf(bytes('maybank-locked'))).rejects.toMatchObject({ wrong: false });
    await expect(openPdf(bytes('maybank-locked'), 'nope')).rejects.toBeInstanceOf(LockedPdfError);
    await expect(openPdf(bytes('maybank-locked'), 'nope')).rejects.toMatchObject({ wrong: true });
    expect((await pdf('maybank-locked', '01JAN1990')).rows).toHaveLength(8);
  });
});

/** Lines of words at given places, to try a layout without a PDF. */
const page = (...rows: [number, ...[number, string][]][]): Line[] =>
  toLines(
    rows.flatMap(([y, ...words]) => words.map(([x, str]) => ({ str, x, y, w: str.length * 5, h: 9 }))),
    1,
  );

describe('layouts', () => {
  it('glues a word that is drawn in pieces, and keeps words apart', () => {
    const [l] = toLines(
      [
        { str: '1,2', x: 10, y: 5, w: 15, h: 9 },
        { str: '50.00', x: 25, y: 5, w: 25, h: 9 },
        { str: 'CR', x: 60, y: 5.4, w: 10, h: 9 },
      ],
      1,
    );
    expect(l!.words.map((w) => w.t)).toEqual(['1,250.00', 'CR']);
  });

  it('works without a heading: the last figure is the balance when it adds up', () => {
    const t = readLines(page([10, [0, '01/12/2026'], [80, 'KEDAI A'], [300, '10.00'], [400, '90.00']], [24, [0, '02/12/2026'], [80, 'GAJI'], [300, '50.00'], [400, '140.00']]), TODAY);
    expect(t.rows.map((r) => [r.sen, r.kind])).toEqual([
      [1000, 'expense'],
      [5000, 'income'],
    ]);
  });

  it('points at the line that does not fit the balance', () => {
    const t = readLines(
      page(
        [0, [0, 'Date'], [80, 'Description'], [290, 'Withdrawal'], [350, 'Deposit'], [420, 'Balance']],
        [14, [80, 'OPENING BALANCE'], [420, '100.00']],
        [28, [0, '01/12/2026'], [80, 'KEDAI A'], [300, '10.00'], [420, '90.00']],
        [42, [0, '02/12/2026'], [80, 'KEDAI B'], [300, '10.00'], [420, '70.00']],
        [56, [0, '03/12/2026'], [80, 'KEDAI C'], [300, '10.00'], [420, '60.00']],
      ),
      TODAY,
    );
    expect(t.addsUp).toBe(false);
    expect(t.rows.map((r) => !!r.off)).toEqual([false, true, false]);
  });

  it('leaves out failed payments and lines without an amount', () => {
    const t = readLines(page([10, [0, '01/12/2026'], [80, 'FAILED PAYMENT KEDAI'], [300, '10.00']], [24, [0, '02/12/2026'], [80, 'NOTICE']], [38, [0, '03/12/2026'], [80, 'KEDAI'], [300, '7.00']]), TODAY);
    expect(brief(t)).toEqual(['2026-12-03 -700 KEDAI']);
  });

  it('checks lines from a screenshot the same way', () => {
    const row = (date: string, sen: number, kind: 'expense' | 'income', balanceSen: number, sure = false) => ({ date, sen, kind, balanceSen, sure, lines: ['x'] });
    const t = proveRows([row('2026-12-03', 500, 'expense', 14500), row('2026-12-02', 5000, 'expense', 15000), row('2026-12-01', 1000, 'expense', 10000)]);
    expect(t.addsUp).toBe(true);
    expect(t.rows.map((r) => r.kind)).toEqual(['expense', 'income', 'expense']);
  });
});

describe('CSV statements', () => {
  it('reads quotes, commas inside them, and other separators', () => {
    expect(csvCells('a,"b, ""c""",d\r\n1,2,3')).toEqual([['a', 'b, "c"', 'd'], ['1', '2', '3']]);
    expect(csvCells('a;b\n1,5;2')).toEqual([['a', 'b'], ['1,5', '2']]);
  });

  it('a debit and a credit column, amounts without thousands commas', () => {
    const t = readCsv('CIMB Bank\nDate,Description,Debit,Credit,Balance\n01/12/2026,"PETRONAS, KEPONG",1250.00,,8750.00\n02 Dec 2026,GAJI GEMILANG,,5000.5,13750.50\n', TODAY);
    expect(t.bank).toBe('CIMB');
    expect(t.addsUp).toBe(true);
    expect(brief(t)).toEqual(['2026-12-01 -125000 PETRONAS, KEPONG', '2026-12-02 +500050 GAJI GEMILANG']);
  });

  it('one amount column: a minus is out, and then the others are in', () => {
    const t = readCsv('Date,Details,Amount\n2026-12-01,Kedai,-12.50\n2026-12-02,Ali,40\n', TODAY);
    expect(brief(t)).toEqual(['2026-12-01 -1250 Kedai', '2026-12-02 +4000 Ali']);
  });

  it('one amount column with DR and CR next to it, times, and failed rows left out', () => {
    const t = readCsv('Transaction Date;Description;Amount;DR/CR;Status\n01/12/2026 14:05;Kedai;12.50;DR;Success\n02/12/2026 09:00;Ali;40.00;CR;Success\n03/12/2026 09:00;Abu;9.00;DR;Failed\n', TODAY);
    expect(brief(t)).toEqual(['2026-12-01 -1250 Kedai', '2026-12-02 +4000 Ali']);
    expect(t.rows[0]!.time).toBe('14:05');
  });

  it('plain lines without a heading', () => {
    const t = readCsv('01/12/2026,ZUS COFFEE,11.90-\n03/12/2026,DUITNOW ALI,20.00+\n', TODAY);
    expect(brief(t)).toEqual(['2026-12-01 -1190 ZUS COFFEE', '2026-12-03 +2000 DUITNOW ALI']);
  });
});
