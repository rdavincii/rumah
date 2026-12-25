// Applying change operations to the in-memory tables (optimistic updates),
// and normalising rows that come back from Google Sheets.
import { BOOLEAN_FIELDS, CREATE_FIELD, JSON_DEFAULTS, JSON_FIELDS, NUMERIC_FIELDS, TABLE_NAMES, type Op, type TableName, type Tables } from './types';

type Row = { id: string } & Record<string, unknown>;

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    try {
      return crypto.randomUUID();
    } catch {
      /* insecure context - fall through */
    }
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Returns new Tables with the ops applied. Input is not mutated. */
export function applyOps(tables: Tables, ops: Op[]): Tables {
  if (ops.length === 0) return tables;
  const next = { ...tables } as unknown as Record<TableName, Row[]>;
  const touched = new Set<TableName>();
  const ensure = (t: TableName) => {
    if (!touched.has(t)) {
      next[t] = [...(next[t] ?? [])];
      touched.add(t);
    }
    return next[t];
  };

  for (const op of ops) {
    const rows = ensure(op.table);
    if (op.t === 'upsert') {
      const i = rows.findIndex((r) => r.id === op.row.id);
      // A patch for a row that is gone must not create a half-empty row.
      const need = CREATE_FIELD[op.table];
      if (i < 0 && need && (op.row[need] === undefined || op.row[need] === '')) continue;
      // An empty string clears a field, the same as an empty cell in the Sheet.
      const merged: Row = i >= 0 ? { ...rows[i]!, ...op.row } : { ...op.row };
      for (const k of Object.keys(merged)) if (merged[k] === '' || merged[k] === undefined) delete merged[k];
      if (i >= 0) rows[i] = merged;
      else rows.push(merged);
    } else if (op.t === 'delete') {
      const i = rows.findIndex((r) => r.id === op.id);
      if (i >= 0) rows.splice(i, 1);
    } else if (op.t === 'inc') {
      const i = rows.findIndex((r) => r.id === op.id);
      if (i >= 0) {
        const cur = Number(rows[i]![op.field]) || 0;
        rows[i] = { ...rows[i]!, [op.field]: round(cur + op.delta) };
      }
    }
  }
  return next as unknown as Tables;
}

/**
 * Ops that undo `ops`, given the tables *before* they were applied.
 * Used for the "Undo" button on quick actions.
 */
export function invertOps(before: Tables, ops: Op[]): Op[] {
  const inverse: Op[] = [];
  let state = before;
  for (const op of ops) {
    const rows = state[op.table] as unknown as Row[];
    if (op.t === 'upsert') {
      const prev = rows.find((r) => r.id === op.row.id);
      if (!prev) inverse.push({ t: 'delete', table: op.table, id: op.row.id });
      else {
        const restore: Row = { id: prev.id };
        for (const k of Object.keys(op.row)) restore[k] = prev[k] ?? '';
        inverse.push({ t: 'upsert', table: op.table, row: restore });
      }
    } else if (op.t === 'delete') {
      const prev = rows.find((r) => r.id === op.id);
      if (prev) inverse.push({ t: 'upsert', table: op.table, row: { ...prev } });
    } else if (op.t === 'inc') {
      inverse.push({ ...op, delta: -op.delta });
    }
    state = applyOps(state, [op]);
  }
  return inverse.reverse();
}

/** Avoid 0.30000000000000004 style drift in quantities. */
export function round(n: number, dp = 4): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

/** Coerce raw Sheet values into the shapes the app expects. */
export function normalizeRow(table: TableName, raw: Record<string, unknown>): Row | null {
  const id = raw.id == null ? '' : String(raw.id);
  if (!id) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === '' || v === null || v === undefined) continue;
    if (k === '_u') continue; // server change stamp, not app data
    out[k] = v;
  }
  out.id = id;
  const numeric = NUMERIC_FIELDS[table] ?? [];
  const bools = BOOLEAN_FIELDS[table] ?? [];
  const json = JSON_FIELDS[table] ?? [];
  for (const [k, v] of Object.entries(out)) {
    // Sheets may hand back text columns (e.g. barcodes) as numbers.
    if (typeof v === 'number' && !numeric.includes(k)) out[k] = String(v);
  }
  for (const f of json) {
    const v = out[f];
    if (typeof v === 'string') {
      try {
        out[f] = JSON.parse(v);
      } catch {
        delete out[f];
      }
    }
    if (out[f] === undefined && JSON_DEFAULTS[f]) out[f] = JSON_DEFAULTS[f]!();
  }
  for (const f of numeric) {
    if (out[f] !== undefined) {
      const n = Number(out[f]);
      if (Number.isFinite(n)) out[f] = n;
      else delete out[f];
    }
  }
  for (const f of bools) {
    if (out[f] !== undefined) {
      const v = out[f];
      out[f] = v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1';
    }
  }
  return out as Row;
}

export function normalizeTables(raw: Partial<Record<TableName, Record<string, unknown>[]>>): Tables {
  const out = {} as Record<TableName, Row[]>;
  for (const t of TABLE_NAMES) {
    out[t] = (raw[t] ?? []).map((r) => normalizeRow(t, r)).filter((r): r is Row => r !== null);
  }
  return out as unknown as Tables;
}

/** Same content? Rows are flat except for the JSON fields (arrays / objects). */
function sameRow(a: Row, b: Row): boolean {
  if (a === b) return true;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    const x = a[k];
    const y = b[k];
    if (x === y) continue;
    if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
    if (JSON.stringify(x) !== JSON.stringify(y)) return false;
  }
  return true;
}

/**
 * Keep the old row objects (and the old arrays) wherever the content did not change.
 * After a sync the Sheet sends back the rows this phone just saved; without this every list
 * would see "new" data and redraw even though nothing is different.
 */
export function shareTables(prev: Tables, next: Tables): Tables {
  if (prev === next) return prev;
  const a = prev as unknown as Record<TableName, Row[]>;
  const b = next as unknown as Record<TableName, Row[]>;
  const out = {} as Record<TableName, Row[]>;
  let changed = false;
  for (const t of TABLE_NAMES) {
    const was = a[t];
    const now = b[t] ?? [];
    if (!was || was === now) {
      out[t] = now;
      if (was !== now) changed = true;
      continue;
    }
    const byId = new Map<string, Row>();
    for (const r of was) byId.set(r.id, r);
    let same = was.length === now.length;
    const rows = now.map((r, i) => {
      const old = byId.get(r.id);
      const keep = old && sameRow(old, r) ? old : r;
      if (keep !== was[i]) same = false;
      return keep;
    });
    out[t] = same ? was : rows;
    if (!same) changed = true;
  }
  return changed ? (out as unknown as Tables) : prev;
}

export type DeletedRef = { table: string; id: string };

/**
 * Merge an incremental pull into the confirmed base: changed rows replace the
 * old ones (whole rows, as stored in the Sheet), deleted rows are removed.
 */
export function mergeTables(
  base: Tables,
  raw: Partial<Record<TableName, Record<string, unknown>[]>>,
  deleted: DeletedRef[] = [],
): Tables {
  const out = { ...base } as unknown as Record<TableName, Row[]>;
  const gone = new Map<string, Set<string>>();
  for (const d of deleted) {
    if (!gone.has(d.table)) gone.set(d.table, new Set());
    gone.get(d.table)!.add(String(d.id));
  }
  for (const t of TABLE_NAMES) {
    const changed = (raw[t] ?? []).map((r) => normalizeRow(t, r)).filter((r): r is Row => r !== null);
    const del = gone.get(t);
    if (!changed.length && !del) continue;
    const byId = new Map<string, Row>();
    for (const r of (out[t] ?? []) as Row[]) byId.set(r.id, r);
    for (const r of changed) byId.set(r.id, r);
    if (del) {
      const fresh = new Set(changed.map((r) => r.id));
      for (const id of del) if (!fresh.has(id)) byId.delete(id);
    }
    out[t] = [...byId.values()];
  }
  return out as unknown as Tables;
}

/** Turn a full table set into upsert ops (used to load sample data into an empty Sheet). */
export function tablesToOps(tables: Tables): Op[] {
  const ops: Op[] = [];
  for (const t of TABLE_NAMES) {
    for (const row of tables[t] as unknown as Row[]) ops.push({ t: 'upsert', table: t, row });
  }
  return ops;
}
