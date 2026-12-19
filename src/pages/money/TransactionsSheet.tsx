import { useMemo, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { Button, Chip, Field, IconButton, Input, Segmented, Sheet, cx } from '@/components/ui';
import { monthLabel } from '@/lib/dates';
import { formatRM, senToInput } from '@/lib/food/money';
import { settlePriceText } from '@/lib/price';
import { decimalInputProps } from '@/lib/decimal';
import { activeFilterCount, filterTx, groupByDay, type Income, type TxFilter } from '@/lib/money';
import { dayHeading, incomeDay, inView, rmTextToSen, sumSen, type Entry, type View } from './model';
import { EntryRow, IncomeRow } from './rows';
import { TZ } from './shared';

type Seg = 'spending' | 'income';

export interface TxSheetProps {
  month: string;
  initialView: View;
  initialFilter?: TxFilter;
  entries: Entry[];
  incomes: Income[];
  memberId: string;
  onEdit: (e: Entry) => void;
  onDelete: (e: Entry) => void;
  onEditIncome: (i: Income) => void;
  onDeleteIncome: (i: Income) => void;
  onClose: () => void;
}

const uniq = (xs: (string | undefined)[]) => {
  const seen = new Map<string, string>();
  for (const x of xs) {
    const t = x?.trim();
    if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
};

/** Belanje-style month transactions: grouped by day, search, filters, swipe to edit / delete. */
export function TransactionsSheet(p: TxSheetProps) {
  const [seg, setSeg] = useState<Seg>('spending');
  const [view, setView] = useState<View>(p.initialView);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TxFilter>(p.initialFilter ?? {});
  const [filterOpen, setFilterOpen] = useState(false);

  // Month rows in scope; category = display label so filters match the breakdown.
  const monthRows = useMemo(
    () => p.entries.filter((e) => e.day.startsWith(p.month) && inView(e, view, p.memberId)).map((e) => ({ ...e, category: e.catLabel })),
    [p.entries, p.month, view, p.memberId],
  );
  const rows = useMemo(() => filterTx(monthRows, { ...filter, query }), [monthRows, filter, query]);
  const groups = useMemo(() => groupByDay(rows), [rows]);
  const monthTotal = useMemo(() => sumSen(monthRows), [monthRows]);
  const shownTotal = useMemo(() => sumSen(rows), [rows]);

  const monthIncomes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return p.incomes
      .map((i) => ({ i, day: incomeDay(i, TZ) }))
      .filter(({ i, day }) => day.startsWith(p.month) && inView(i, view, p.memberId))
      .filter(({ i }) => !q || `${i.source} ${i.notes ?? ''} ${i.paymentMethod ?? ''} ${i.account ?? ''} ${i.location ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => b.i.ts - a.i.ts);
  }, [p.incomes, p.month, view, p.memberId, query]);
  const incomeTotal = monthIncomes.reduce((s, x) => s + (Number(x.i.amountSen) || 0), 0);
  const incomeGroups = useMemo(() => {
    const map = new Map<string, typeof monthIncomes>();
    for (const x of monthIncomes) map.set(x.day, [...(map.get(x.day) ?? []), x]);
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [monthIncomes]);

  const options = useMemo(
    () => ({
      stores: uniq([...monthRows.map((r) => r.store), ...(filter.stores ?? [])]),
      categories: uniq([...monthRows.map((r) => r.category), ...(filter.categories ?? [])]),
      payments: uniq([...monthRows.map((r) => r.paymentMethod), ...(filter.paymentMethods ?? [])]),
    }),
    [monthRows, filter],
  );
  const count = activeFilterCount(filter);
  const filtered = count > 0 || query.trim() !== '';

  return (
    <>
      <Sheet open onClose={p.onClose} title={`Transactions · ${monthLabel(p.month, true)}`}>
        <div className="mb-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setSeg('spending')} className={cx('rounded-2xl p-3 text-left', seg === 'spending' ? 'bg-accent-soft ring-1 ring-accent/30' : 'bg-muted')}>
            <span className="block text-xs text-ink-3">Spent</span>
            <span className="font-rounded block text-[20px] font-semibold tracking-tight tabular-nums">{formatRM(filtered && seg === 'spending' ? shownTotal : monthTotal)}</span>
            <span className="block text-[11px] text-ink-3 tabular-nums">
              {filtered && seg === 'spending' ? `of ${formatRM(monthTotal)} · ${rows.length} shown` : `${monthRows.length} ${monthRows.length === 1 ? 'spend' : 'spends'}`}
            </span>
          </button>
          <button type="button" onClick={() => setSeg('income')} className={cx('rounded-2xl p-3 text-left', seg === 'income' ? 'bg-ok-soft ring-1 ring-ok/30' : 'bg-muted')}>
            <span className="block text-xs text-ink-3">Income</span>
            <span className="font-rounded block text-[20px] font-semibold tracking-tight text-ok tabular-nums">+{formatRM(incomeTotal)}</span>
            <span className="block text-[11px] text-ink-3 tabular-nums">{monthIncomes.length} {monthIncomes.length === 1 ? 'entry' : 'entries'}</span>
          </button>
        </div>

        <div className="mb-3 flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search transactions"
              placeholder={seg === 'spending' ? 'Search item, shop, category…' : 'Search income…'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-9"
            />
          </div>
          {seg === 'spending' && (
            <div className="relative">
              <IconButton label={count ? `Filters (${count} on)` : 'Filters'} onClick={() => setFilterOpen(true)} className={cx('h-11! w-11! rounded-xl!', count ? 'bg-accent-soft text-accent' : 'bg-muted')}>
                <SlidersHorizontal size={18} />
              </IconButton>
              {count > 0 && (
                <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold text-accent-ink">
                  {count}
                </span>
              )}
            </div>
          )}
        </div>

        {seg === 'spending' && count > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {[...(filter.categories ?? []), ...(filter.stores ?? []), ...(filter.paymentMethods ?? [])].map((t) => (
              <span key={t} className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">{t}</span>
            ))}
            {(filter.minSen != null || filter.maxSen != null) && (
              <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent tabular-nums">
                {filter.minSen != null ? formatRM(filter.minSen) : formatRM(0)} – {filter.maxSen != null ? formatRM(filter.maxSen) : 'any'}
              </span>
            )}
            <button type="button" onClick={() => setFilter({})} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-ink-3">
              <X size={12} /> Clear
            </button>
          </div>
        )}

        {seg === 'spending' ? (
          groups.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-3">{filtered ? 'No spends match.' : 'No spends this month.'}</p>
          ) : (
            groups.map((g) => (
              <section key={g.day} aria-label={dayHeading(g.day)}>
                <h4 className="sticky top-0 z-10 -mx-4 flex items-center justify-between border-b border-line bg-surface/95 px-4 py-1.5 text-xs font-semibold text-ink-2 backdrop-blur">
                  <span>{dayHeading(g.day)}</span>
                  <span className="tabular-nums">{formatRM(g.totalSen)}</span>
                </h4>
                <div className="-mx-4 divide-y divide-line">
                  {g.rows.map((e) => (
                    <EntryRow key={e.kind + e.id} e={e} onEdit={p.onEdit} onDelete={p.onDelete} showDate={false} />
                  ))}
                </div>
              </section>
            ))
          )
        ) : incomeGroups.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-3">No income logged this month.</p>
        ) : (
          incomeGroups.map(([day, list]) => (
            <section key={day} aria-label={dayHeading(day)}>
              <h4 className="sticky top-0 z-10 -mx-4 flex items-center justify-between border-b border-line bg-surface/95 px-4 py-1.5 text-xs font-semibold text-ink-2 backdrop-blur">
                <span>{dayHeading(day)}</span>
                <span className="text-ok tabular-nums">+{formatRM(list.reduce((s, x) => s + (Number(x.i.amountSen) || 0), 0))}</span>
              </h4>
              <div className="-mx-4 divide-y divide-line">
                {list.map(({ i }) => (
                  <IncomeRow key={i.id} i={i} onEdit={p.onEditIncome} onDelete={p.onDeleteIncome} />
                ))}
              </div>
            </section>
          ))
        )}
        <p className="mt-3 text-center text-[11px] text-ink-3">Tap to edit. Swipe right to edit, left to delete.</p>
      </Sheet>

      {filterOpen && (
        <FilterSheet
          filter={filter}
          view={view}
          options={options}
          onApply={(f, v) => {
            setFilter(f);
            setView(v);
            setFilterOpen(false);
          }}
          onClose={() => setFilterOpen(false)}
        />
      )}
    </>
  );
}

function FilterSheet({
  filter,
  view,
  options,
  onApply,
  onClose,
}: {
  filter: TxFilter;
  view: View;
  options: { stores: string[]; categories: string[]; payments: string[] };
  onApply: (f: TxFilter, v: View) => void;
  onClose: () => void;
}) {
  const [stores, setStores] = useState<string[]>(filter.stores ?? []);
  const [cats, setCats] = useState<string[]>(filter.categories ?? []);
  const [pays, setPays] = useState<string[]>(filter.paymentMethods ?? []);
  const [min, setMin] = useState(filter.minSen != null ? senToInput(filter.minSen) : '');
  const [max, setMax] = useState(filter.maxSen != null ? senToInput(filter.maxSen) : '');
  const [scope, setScope] = useState<View>(view);
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const group = (label: string, all: string[], list: string[], set: (v: string[]) => void, empty: string) => (
    <div className="mb-4">
      <p className="mb-1.5 text-[13px] font-medium text-ink-2">{label}</p>
      {all.length === 0 ? (
        <p className="text-xs text-ink-3">{empty}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {all.map((v) => (
            <Chip key={v} active={list.includes(v)} onClick={() => toggle(list, set, v)}>
              {v}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <Sheet
      open
      onClose={onClose}
      title="Filters"
      footer={
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setStores([]);
              setCats([]);
              setPays([]);
              setMin('');
              setMax('');
            }}
          >
            Reset
          </Button>
          <Button
            variant="primary"
            className="flex-1"
            onClick={() =>
              onApply(
                {
                  stores: stores.length ? stores : undefined,
                  categories: cats.length ? cats : undefined,
                  paymentMethods: pays.length ? pays : undefined,
                  minSen: rmTextToSen(min),
                  maxSen: rmTextToSen(max),
                },
                scope,
              )
            }
          >
            Show results
          </Button>
        </div>
      }
    >
      <div className="mb-4">
        <p className="mb-1.5 text-[13px] font-medium text-ink-2">Whose spending</p>
        <Segmented aria-label="Whose spending" value={scope} onChange={setScope} options={[{ value: 'household', label: 'Household' }, { value: 'mine', label: 'Mine' }, { value: 'both', label: 'Both' }]} />
      </div>
      {group('Category', options.categories, cats, setCats, 'No categories this month.')}
      {group('Shop', options.stores, stores, setStores, 'No shops recorded this month.')}
      {group('Paid with', options.payments, pays, setPays, 'No payment methods recorded yet. Add one when you edit a spend.')}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Min (RM)">
          <Input {...decimalInputProps} autoComplete="off" className="tabular-nums" value={min} placeholder="0.00" onChange={(e) => setMin(e.target.value)} onBlur={() => setMin((t) => settlePriceText(t))} />
        </Field>
        <Field label="Max (RM)">
          <Input {...decimalInputProps} autoComplete="off" className="tabular-nums" value={max} placeholder="Any" onChange={(e) => setMax(e.target.value)} onBlur={() => setMax((t) => settlePriceText(t))} />
        </Field>
      </div>
    </Sheet>
  );
}
