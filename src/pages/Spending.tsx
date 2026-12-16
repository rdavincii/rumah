import { useMemo, useState } from 'react';
import { Receipt, Trash, Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '@/app/state';
import { PageHeader } from '@/components/Layout';
import { Card, Empty, SectionTitle, Segmented } from '@/components/ui';
import { CATEGORIES, categoryInfo } from '@/lib/categories';
import { formatDate, monthKey, monthLabel } from '@/lib/dates';
import { rm } from '@/lib/format';

type Breakdown = 'category' | 'store';

export function SpendingPage() {
  const { tables } = useApp();
  const now = new Date();
  const months = useMemo(() => {
    const keys: string[] = [];
    for (let i = 5; i >= 0; i--) keys.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
    return keys;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now.getFullYear(), now.getMonth()]);
  const [selected, setSelected] = useState(months[months.length - 1]!);
  const [breakdown, setBreakdown] = useState<Breakdown>('category');

  const monthly = useMemo(() => {
    const totals = new Map(months.map((k) => [k, 0]));
    for (const p of tables.purchases) {
      const k = p.date.slice(0, 7);
      if (totals.has(k)) totals.set(k, totals.get(k)! + (p.total || 0));
    }
    return months.map((k) => ({ key: k, label: monthLabel(k), total: Math.round(totals.get(k)! * 100) / 100 }));
  }, [tables.purchases, months]);

  const inMonth = useMemo(() => tables.purchases.filter((p) => p.date.startsWith(selected)), [tables.purchases, selected]);
  const total = inMonth.reduce((s, p) => s + (p.total || 0), 0);
  const prevKey = months[months.indexOf(selected) - 1];
  // For the current month, compare with the same days of last month (1st..today).
  const isCurrent = selected === months[months.length - 1];
  const dayCut = String(now.getDate()).padStart(2, '0');
  const prevTotal = prevKey
    ? tables.purchases
        .filter((p) => p.date.startsWith(prevKey) && (!isCurrent || p.date.slice(8, 10) <= dayCut))
        .reduce((s, p) => s + (p.total || 0), 0)
    : 0;
  const avg = monthly.slice(0, -1).filter((m) => m.total > 0);
  const avgTotal = avg.length ? avg.reduce((s, m) => s + m.total, 0) / avg.length : 0;

  const parts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of inMonth) {
      const k = breakdown === 'category' ? p.category || 'other' : p.store || 'Unknown';
      map.set(k, (map.get(k) ?? 0) + (p.total || 0));
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [inMonth, breakdown]);

  // Waste: value of stock thrown away (expired events x last known unit price).
  const waste = useMemo(() => {
    const items = new Map(tables.items.map((i) => [i.id, i]));
    let value = 0;
    const list: { name: string; value: number; at: string }[] = [];
    for (const e of tables.events) {
      if (e.type !== 'expired' || !e.at.startsWith(selected)) continue;
      const item = items.get(e.itemId);
      const v = (item?.defaultPrice ?? 0) * e.qty;
      value += v;
      list.push({ name: item?.name ?? 'Item', value: v, at: e.at });
    }
    return { value, list };
  }, [tables.events, tables.items, selected]);

  const topItems = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of inMonth) map.set(p.name, (map.get(p.name) ?? 0) + (p.total || 0));
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [inMonth]);

  const receipts = useMemo(
    () => tables.receipts.filter((r) => r.date.startsWith(selected)).sort((a, b) => b.date.localeCompare(a.date)),
    [tables.receipts, selected],
  );

  const delta = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null;
  const colorFor = (k: string) =>
    breakdown === 'category' ? categoryInfo(k).color : ['#0f5e5c', '#3f8f88', '#7fb8b1', '#b26a00', '#7c3aed', '#be185d', '#2563eb', '#848c8a'][parts.findIndex(([p]) => p === k) % 8]!;

  return (
    <>
      <PageHeader title="Spending" subtitle={monthLabel(selected, true)} />

      <Card className="p-4">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-sm text-ink-3">Total</p>
            <p className="text-[32px] font-semibold leading-tight tracking-tight">{rm(total)}</p>
          </div>
          <div className="text-right text-xs text-ink-3">
            {delta != null && (
              <p className={delta > 0 ? 'text-warn' : 'text-ok'}>
                {delta > 0 ? '▲' : '▼'} {Math.abs(Math.round(delta))}% vs {isCurrent ? `same days in ${monthLabel(prevKey!)}` : monthLabel(prevKey!)}
              </p>
            )}
            {avgTotal > 0 && <p className="mt-0.5">Avg {rm(avgTotal)} / month</p>}
          </div>
        </div>
        <div className="mt-4 h-40">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthly} margin={{ top: 4, right: 0, bottom: 0, left: -18 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--ink-3)' }} />
              <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--ink-3)' }} width={48} />
              <Tooltip
                cursor={{ fill: 'var(--muted)' }}
                formatter={(v) => [rm(Number(v)), 'Total']}
                contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12, color: 'var(--ink)' }}
                  itemStyle={{ color: 'var(--ink)' }}
                  labelStyle={{ color: 'var(--ink-2)', fontWeight: 600 }}
              />
              <Bar
                dataKey="total"
                radius={[6, 6, 0, 0]}
                isAnimationActive={false}
                onClick={(d) => {
                  const key = (d as unknown as { payload?: { key?: string } }).payload?.key;
                  if (key) setSelected(key);
                }}
                className="cursor-pointer"
              >
                {monthly.map((m) => (
                  <Cell key={m.key} fill={m.key === selected ? 'var(--accent)' : 'var(--muted)'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-1 text-center text-[11px] text-ink-3">Tap a month to see its breakdown</p>
      </Card>

      {inMonth.length === 0 ? (
        <Card className="mt-4">
          <Empty icon={<Wallet size={28} />} title="No purchases this month" body="Purchases are recorded when you tap Bought or scan a receipt." />
        </Card>
      ) : (
        <>
          <SectionTitle>Breakdown</SectionTitle>
          <div className="mb-3">
            <Segmented
              value={breakdown}
              onChange={setBreakdown}
              options={[
                { value: 'category', label: 'By category' },
                { value: 'store', label: 'By store' },
              ]}
            />
          </div>
          <Card className="p-4">
            <div className="mb-4 flex h-3 overflow-hidden rounded-full">
              {parts.map(([k, v]) => (
                <div key={k} style={{ width: `${(v / total) * 100}%`, background: colorFor(k) }} />
              ))}
            </div>
            <div className="space-y-2.5">
              {parts.map(([k, v]) => {
                const info = breakdown === 'category' ? CATEGORIES.find((c) => c.id === k) : undefined;
                return (
                  <div key={k} className="flex items-center gap-3 text-sm">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorFor(k) }} />
                    <span className="flex-1 truncate">{info?.label ?? k}</span>
                    <span className="text-ink-3">{Math.round((v / total) * 100)}%</span>
                    <span className="w-20 text-right font-medium">{rm(v)}</span>
                  </div>
                );
              })}
            </div>
          </Card>

          <SectionTitle>Top items</SectionTitle>
          <Card className="divide-y divide-line">
            {topItems.map(([name, v]) => (
              <div key={name} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span className="truncate">{name}</span>
                <span className="font-medium">{rm(v)}</span>
              </div>
            ))}
          </Card>
        </>
      )}

      {waste.list.length > 0 && (
        <>
          <SectionTitle>Wasted</SectionTitle>
          <Card className="p-4">
            <div className="mb-2 flex items-center gap-2 text-danger">
              <Trash size={16} />
              <span className="font-semibold">{rm(waste.value)}</span>
              <span className="text-sm text-ink-3">thrown away this month</span>
            </div>
            {waste.list.map((w, i) => (
              <p key={i} className="flex justify-between text-sm text-ink-2">
                <span>{w.name}</span>
                <span>{rm(w.value)}</span>
              </p>
            ))}
          </Card>
        </>
      )}

      {receipts.length > 0 && (
        <>
          <SectionTitle>Receipts</SectionTitle>
          <Card className="divide-y divide-line">
            {receipts.map((r) => (
              <div key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <Receipt size={16} className="text-ink-3" />
                <span className="flex-1 truncate">
                  {r.store || 'Receipt'} · {r.itemCount} items
                </span>
                <span className="text-xs text-ink-3">{formatDate(r.date)}</span>
                <span className="w-20 text-right font-medium">{rm(r.total)}</span>
              </div>
            ))}
          </Card>
        </>
      )}
    </>
  );
}
