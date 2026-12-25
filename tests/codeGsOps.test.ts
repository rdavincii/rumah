// The Sheet side of sync (apps-script/Code.gs applyOps_), run against a small in-memory spreadsheet.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

const src = readFileSync(resolve(__dirname, '../apps-script/Code.gs'), 'utf8');

type Cell = string | number | boolean;

class FakeSheet {
  cells: Cell[][] = [];
  /** Set to make the next writes to this tab fail. */
  failWrites = false;
  constructor(public name: string) {}
  getLastRow() {
    for (let r = this.cells.length - 1; r >= 0; r--) if ((this.cells[r] ?? []).some((v) => v !== '' && v !== undefined)) return r + 1;
    return 0;
  }
  getLastColumn() {
    let max = 0;
    for (const row of this.cells) for (let c = row.length - 1; c >= 0; c--) if (row[c] !== '' && row[c] !== undefined) { max = Math.max(max, c + 1); break; }
    return max;
  }
  getMaxRows() {
    return 1000;
  }
  setFrozenRows() {}
  hideSheet() {}
  getRange(r: number, c: number, nr = 1, nc = 1) {
    const sheet = this;
    const range = {
      getValues: () =>
        Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => sheet.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      setValues(v: Cell[][]) {
        if (sheet.failWrites) throw new Error('Service Spreadsheets failed');
        if (v.length !== nr || v.some((row) => row.length !== nc)) throw new Error('The data does not match the range size');
        v.forEach((row, i) => row.forEach((val, j) => sheet.put(r - 1 + i, c - 1 + j, val)));
        return range;
      },
      setValue(v: Cell) {
        sheet.put(r - 1, c - 1, v);
        return range;
      },
      clearContent() {
        for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (sheet.cells[r - 1 + i]) sheet.put(r - 1 + i, c - 1 + j, '');
        return range;
      },
      setFontWeight: () => range,
      setNumberFormat: () => range,
    };
    return range;
  }
  put(r: number, c: number, v: Cell) {
    while (this.cells.length <= r) this.cells.push([]);
    const row = this.cells[r]!;
    while (row.length <= c) row.push('');
    row[c] = v;
  }
  /** Rows as objects, for assertions. */
  rows(): Record<string, Cell>[] {
    const head = (this.cells[0] ?? []).map(String);
    return this.cells
      .slice(1, this.getLastRow())
      .map((row) => Object.fromEntries(head.map((h, i) => [h, row[i] ?? ''] as [string, Cell]).filter(([, v]) => v !== '')));
  }
}

function load() {
  const sheets = new Map<string, FakeSheet>();
  const props = new Map<string, string>();
  const ss = {
    getName: () => 'Test',
    getSpreadsheetTimeZone: () => 'Asia/Kuala_Lumpur',
    getSheetByName: (n: string) => sheets.get(n) ?? null,
    insertSheet(n: string) {
      const sh = new FakeSheet(n);
      sheets.set(n, sh);
      return sh;
    },
  };
  const SpreadsheetApp = { getActive: () => ss, flush() {} };
  const PropertiesService = {
    getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => void props.set(k, v) }),
  };
  const gs = new Function('SpreadsheetApp', 'PropertiesService', `${src}; return { applyOps_, readChanges_ };`)(SpreadsheetApp, PropertiesService) as {
    applyOps_: (ops: unknown[]) => void;
    readChanges_: (since?: number) => { tables: Record<string, Record<string, Cell>[]>; deleted: { table: string; id: string }[]; full: boolean };
  };
  return { gs, sheets };
}

const rice = { t: 'upsert', table: 'items', row: { id: 'rice', name: 'Rice', category: 'pantry', unit: 'kg', qty: 5 } };
const used = (oid?: string) => ({ t: 'inc', table: 'items', id: 'rice', field: 'qty', delta: -1, ...(oid ? { oid } : {}) });

describe('Code.gs applyOps_', () => {
  let env: ReturnType<typeof load>;
  const items = () => env.sheets.get('Items')!.rows();
  beforeEach(() => {
    env = load();
    env.gs.applyOps_([rice]);
  });

  it('applies a change once, even when the phone sends it again', () => {
    env.gs.applyOps_([used('a1')]);
    env.gs.applyOps_([used('a1')]);
    env.gs.applyOps_([used('a1'), used('a2')]);
    expect(items()[0]!.qty).toBe(3);
  });

  it('still applies changes from an older app that sends no ids', () => {
    env.gs.applyOps_([used()]);
    env.gs.applyOps_([used()]);
    expect(items()[0]!.qty).toBe(3);
  });

  it('does not repeat the tabs that were written when a later tab keeps failing', () => {
    env.gs.applyOps_([{ t: 'upsert', table: 'chores', row: { id: 'c1', name: 'Sweep', frequencyDays: 7 } }]);
    env.sheets.get('Chores')!.failWrites = true;
    const batch = [used('b1'), { t: 'upsert', table: 'chores', row: { id: 'c1', name: 'Mop' }, oid: 'b2' }];
    for (let i = 0; i < 3; i++) expect(() => env.gs.applyOps_(batch)).toThrow();
    expect(items()[0]!.qty).toBe(4);
    env.sheets.get('Chores')!.failWrites = false;
    env.gs.applyOps_(batch);
    expect(items()[0]!.qty).toBe(4);
    expect(env.sheets.get('Chores')!.rows()[0]!.name).toBe('Mop');
  });

  it('handles a delete followed by a first write to a new column in one batch', () => {
    env.gs.applyOps_([{ ...rice, row: { ...rice.row, id: 'salt', name: 'Salt' } }]);
    env.gs.applyOps_([
      { t: 'delete', table: 'items', id: 'rice' },
      { t: 'upsert', table: 'items', row: { id: 'salt', brandNewField: 'x' } },
    ]);
    expect(items()).toHaveLength(1);
    expect(items()[0]).toMatchObject({ id: 'salt', name: 'Salt', brandNewField: 'x' });
    expect(env.gs.readChanges_(Date.now() - 60_000).deleted).toEqual([{ table: 'items', id: 'rice' }]);
  });

  it('leaves no stale rows behind after a delete, and never an empty tab when the write fails', () => {
    for (const id of ['a', 'b', 'c']) env.gs.applyOps_([{ ...rice, row: { ...rice.row, id, name: id } }]);
    env.gs.applyOps_([{ t: 'delete', table: 'items', id: 'a' }]);
    expect(items().map((r) => r.id)).toEqual(['rice', 'b', 'c']);
    env.sheets.get('Items')!.failWrites = true;
    expect(() => env.gs.applyOps_([{ t: 'delete', table: 'items', id: 'b' }])).toThrow();
    expect(items().map((r) => r.id)).toEqual(['rice', 'b', 'c']);
  });

  it('skips a patch for an item that was deleted, but lets a full row come back (Undo)', () => {
    env.gs.applyOps_([{ t: 'delete', table: 'items', id: 'rice' }]);
    env.gs.applyOps_([{ t: 'upsert', table: 'items', row: { id: 'rice', snoozeUntil: '2026-02-01' } }]);
    expect(items()).toHaveLength(0);
    env.gs.applyOps_([rice]);
    expect(items()).toHaveLength(1);
  });
});
