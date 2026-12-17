/**
 * Test stand-in for Daymark's FakeServer/makeDevice on top of Rumah: one in-memory Rumah store
 * (the "server"), and "devices" that are MemberEngines reading and writing it. Rumah syncs the
 * store to Google Sheets itself, so sync() is a no-op here and every device sees changes at once.
 */
import { applyOps } from '@/lib/ops';
import { emptyTables, type Op, type Tables } from '@/lib/types';
import { MemberEngine, type StoreLike } from '@/lib/me/engine';
import { MemberVault } from '@/lib/me/vault';
import type { TableName } from '@/lib/me/db';

export const USER = '11111111-1111-4111-8111-111111111111';

export class FakeStore implements StoreLike {
  tables: Tables = emptyTables();
  commits: Op[][] = [];
  private listeners = new Set<() => void>();
  getState = () => ({ tables: this.tables });
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  commit = (ops: Op[]) => {
    this.commits.push(ops);
    this.tables = applyOps(this.tables, ops);
    this.listeners.forEach((l) => l());
  };
  raw(table: TableName): Record<string, unknown>[] {
    return (this.tables[table] ?? []) as unknown as Record<string, unknown>[];
  }
}

/** Daymark-test-compatible "server": the shared store. */
export class FakeServer extends FakeStore {
  all(table: TableName) {
    return this.raw(table);
  }
  count(table: TableName) {
    return this.raw(table).length;
  }
}

export class TestEngine extends MemberEngine {
  async sync() {
    await this.flush();
  }
  getStatus() {
    return { state: 'synced' as const, rejected: 0, pending: 0 };
  }
}

export interface Device {
  engine: TestEngine;
  vault: MemberVault;
}

let sharedKey: CryptoKey | null = null;
/** One AES key reused by all test devices (same member = same passcode). */
export async function testKey(): Promise<CryptoKey> {
  if (!sharedKey) {
    sharedKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  return sharedKey;
}

export async function makeDevice(
  server: FakeStore,
  opts: { user?: string; locked?: boolean } = {},
): Promise<Device> {
  const user = opts.user ?? USER;
  const vault = new MemberVault(user);
  if (!opts.locked) vault.setKey(await testKey());
  return { engine: new TestEngine(server, user, { vault }), vault };
}
