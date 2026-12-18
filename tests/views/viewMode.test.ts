import { describe, expect, it } from 'vitest';
import { itemFacts, lastPurchaseByItem, parseViewMode, VIEW_KEYS, VIEW_MODES } from '@/components/viewMode';
import type { Forecast } from '@/lib/predict';
import type { Item, Purchase } from '@/lib/types';

const item = (over: Partial<Item> = {}): Item => ({
  id: 'i1',
  name: 'Milk',
  category: 'fresh',
  unit: 'bottle',
  qty: 2,
  lowThreshold: 1,
  useStep: 1,
  createdAt: '2026-01-01',
  ...over,
});

const fc = (over: Partial<Forecast> = {}): Forecast => ({
  ratePerDay: null,
  rateSource: null,
  daysLeft: null,
  runOutDate: null,
  buyBy: null,
  status: 'ok',
  expiry: null,
  daysToExpiry: null,
  needsRestock: false,
  daysPerUnit: null,
  avgDaysBetweenPurchases: null,
  lastBought: null,
  lastUsed: null,
  mode: 'count',
  unit: null,
  openExpiry: null,
  ...over,
}) as Forecast;

const purchase = (over: Partial<Purchase>): Purchase => ({
  id: Math.random().toString(36),
  name: 'Milk',
  category: 'fresh',
  qty: 1,
  unitPrice: 5,
  total: 5,
  date: '2026-01-01',
  ...over,
});

describe('view mode', () => {
  it('parses saved values and falls back to list', () => {
    expect(parseViewMode('grid')).toBe('grid');
    expect(parseViewMode('small')).toBe('small');
    expect(VIEW_MODES).toEqual(['small', 'grid', 'list', 'details']);
    expect(parseViewMode('details')).toBe('details');
    expect(parseViewMode('list')).toBe('list');
    expect(parseViewMode(null)).toBe('list');
    expect(parseViewMode('cards')).toBe('list');
    expect(VIEW_KEYS).toEqual({ inventory: 'rumah.view.inventory', home: 'rumah.view.home' });
  });
});

describe('lastPurchaseByItem', () => {
  it('keeps the latest purchase per item and skips free-text rows', () => {
    const m = lastPurchaseByItem([
      purchase({ itemId: 'a', date: '2026-02-01', unitPrice: 4 }),
      purchase({ itemId: 'a', date: '2026-03-05', unitPrice: 6, store: 'Jaya Grocer' }),
      purchase({ itemId: 'a', date: '2026-01-01', unitPrice: 3 }),
      purchase({ itemId: 'b', date: '2026-01-10' }),
      purchase({ date: '2026-12-01' }),
    ]);
    expect(m.size).toBe(2);
    expect(m.get('a')?.unitPrice).toBe(6);
    expect(m.get('a')?.store).toBe('Jaya Grocer');
  });
});

describe('itemFacts', () => {
  it('shows stock, location, owner, expiry, last bought and store', () => {
    const facts = itemFacts(item({ expiryDate: '2026-04-10', defaultStore: 'Lotus' }), fc({ expiry: 'expiring', daysToExpiry: 2 }), {
      location: 'Fridge',
      owner: 'Aisyah',
      last: purchase({ itemId: 'i1', date: '2026-03-01', unitPrice: 7.5, store: 'Mydin' }),
    });
    const by = Object.fromEntries(facts.map((f) => [f.label, f]));
    expect(by.Stock?.value).toBe('2 bottle');
    expect(by.Location?.value).toBe('Fridge');
    expect(by.Owner?.value).toBe('Aisyah');
    expect(by.Expiry?.tone).toBe('warn');
    expect(by['Last bought']?.value).toContain('RM 7.50');
    expect(by.Store?.value).toBe('Lotus');
    expect(by.Price).toBeUndefined();
  });

  it('adds predicted run-out only while in stock, and skips missing facts', () => {
    const run = new Date(2026, 4, 20);
    const ok = itemFacts(item(), fc({ daysLeft: 5, runOutDate: run }));
    expect(ok.map((f) => f.label)).toEqual(['Stock', 'Runs out']);
    expect(ok[1]?.value).toContain('~5 days');
    const out = itemFacts(item({ qty: 0 }), fc({ status: 'out', runOutDate: run }));
    expect(out.map((f) => f.label)).toEqual(['Stock']);
    expect(out[0]?.tone).toBe('danger');
  });

  it('falls back to the default price and forecast last-bought date', () => {
    const facts = itemFacts(item({ defaultPrice: 12 }), fc({ lastBought: '2026-02-02T10:00:00Z' }));
    const labels = facts.map((f) => f.label);
    expect(labels).toContain('Last bought');
    expect(facts.find((f) => f.label === 'Price')?.value).toBe('RM 12.00');
  });
});
