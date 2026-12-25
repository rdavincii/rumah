import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpDown, Barcode, Check, Moon, Package, Search, SlidersHorizontal, Sun, X } from 'lucide-react';
import { useApp, useForecasts, useLocationsMap, useMembersMap, type ItemWithForecast } from '@/app/state';
import { KitchenTabs, KitchenTitle, PageHeader } from '@/components/Layout';
import { ItemRow, ItemThumb, useMissing } from '@/components/ItemCard';
import { needsDetails } from '@/lib/completeness';
import { ItemDetailsList, ItemGrid, ItemSmallGrid } from '@/components/ItemViews';
import { useViewMode, ViewToggle } from '@/components/ViewToggle';
import { VIEW_KEYS, type ViewMode } from '@/components/viewMode';
import { Shelf } from '@/components/Shelf';
import { Avatar, Button, Card, Chip, ChipStrip, Empty, IconButton, Input, Segmented, Select, cx } from '@/components/ui';
import { useSheets } from '@/app/sheets';
import { markRouteChange } from '@/lib/motion';
import { categoryInfo } from '@/lib/categories';
import { useInventoryCategories } from '@/lib/categoryOrder';
import { applyOrder, useListOrder } from '@/lib/order';
import { ArrangeSheet } from '@/components/Arrange';
import { SORT_ITEM, SortRow, SortableList } from '@/components/Sortable';

import { openPackPercent, routineDays } from '@/lib/predict';
import { useWide } from '@/lib/useMedia';

type Filter = 'all' | 'low' | 'expiring' | string;
type Group = 'category' | 'location' | 'owner';
type SortBy = 'custom' | 'percent' | 'name' | 'expiry';

const STATUS_RANK = { out: 0, low: 1, soon: 2, ok: 3 } as const;

export function InventoryPage() {
  const forecasts = useForecasts();
  const locations = useLocationsMap();
  const members = useMembersMap();
  const { tables } = useApp();
  const [params, setParams] = useSearchParams();
  const filter: Filter = params.get('filter') ?? 'all';
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<Group>('category');
  const [view, setView] = useViewMode(VIEW_KEYS.inventory);
  const catOrder = useInventoryCategories();
  const locOrder = useListOrder('inventoryLocations');
  const ownerOrder = useListOrder('inventoryOwners');
  const [sortGroups, setSortGroups] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [sortBy, setSortBy] = useState<SortBy>(() => {
    try {
      const v = localStorage.getItem('rumah.inventorySortBy');
      if (v === 'percent' || v === 'name' || v === 'expiry' || v === 'custom') return v;
    } catch {
      // ignore
    }
    return 'custom';
  });
  const pickSortBy = (next: SortBy) => {
    setSortBy(next);
    try {
      localStorage.setItem('rumah.inventorySortBy', next);
    } catch {
      // ignore
    }
  };
  // Your own item order inside each section, one saved order per way of grouping (on this device only).
  const itemOrder = useListOrder(`inventoryItems.${group}`);

  const setFilter = (f: Filter) => {
    const next = new URLSearchParams(params);
    if (f === 'all') next.delete('filter');
    else next.set('filter', f);
    setParams(next, { replace: true });
  };

  const usedCategories = useMemo(() => {
    const s = new Set(forecasts.map((x) => x.item.category));
    return catOrder.list.filter((c) => s.has(c.id));
  }, [forecasts, catOrder.list]);

  const [owner, setOwner] = useState<string>('');
  const [routine, setRoutine] = useState<'' | 'am' | 'pm'>('');
  const { openItemForm, openScan } = useSheets();
  // A new filter, search or view redraws the whole list: those rows are not "new items", so they
  // must not each play the grow-in animation.
  const listKey = [filter, query, group, view, sortBy, owner, routine, sorting].join('|');
  const lastListKey = useRef(listKey);
  if (lastListKey.current !== listKey) {
    lastListKey.current = listKey;
    markRouteChange();
  }
  const hasRoutines = forecasts.some((x) => x.item.routine);
  const hasOwners = forecasts.some((x) => x.item.ownerId);
  const showAmPm = hasRoutines && (filter === 'all' || filter === 'skincare');

  const missing = useMissing();
  const incomplete = useMemo(() => new Set(forecasts.filter(({ item }) => needsDetails(item, missing(item))).map((x) => x.item.id)), [forecasts, missing]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return forecasts.filter(({ item, f }) => {
      if (q && !`${item.name} ${item.brand ?? ''}`.toLowerCase().includes(q)) return false;
      // A person's view: their own things plus shared ones.
      if (owner && item.ownerId && item.ownerId !== owner) return false;
      if (showAmPm && routine && !(item.routine === routine || item.routine === 'both')) return false;
      if (showAmPm && routine && routineDays(item).length && !routineDays(item).includes(new Date().getDay())) return false;
      if (filter === 'low') return f.status === 'out' || f.status === 'low';
      if (filter === 'expiring') return !!f.expiry;
      if (filter === 'incomplete') return incomplete.has(item.id);
      if (filter !== 'all') return item.category === filter;
      return true;
    });
  }, [forecasts, query, filter, owner, routine, showAmPm, incomplete]);

  const groups = useMemo(() => {
    const map = new Map<string, ItemWithForecast[]>();
    for (const x of visible) {
      const key = group === 'category' ? x.item.category : group === 'owner' ? x.item.ownerId ?? '' : x.item.locationId ?? '';
      const list = map.get(key);
      if (list) list.push(x);
      else map.set(key, [x]);
    }
    for (const [k, list] of map) {
      if (sortBy === 'percent') {
        list.sort((a, b) => openPackPercent(a.item, a.f) - openPackPercent(b.item, b.f) || a.item.name.localeCompare(b.item.name));
      } else if (sortBy === 'name') {
        list.sort((a, b) => a.item.name.localeCompare(b.item.name));
      } else if (sortBy === 'expiry') {
        list.sort((a, b) => {
          const ea = a.item.expiryDate || '9999-99-99';
          const eb = b.item.expiryDate || '9999-99-99';
          return ea.localeCompare(eb) || a.item.name.localeCompare(b.item.name);
        });
      } else {
        list.sort((a, b) => STATUS_RANK[a.f.status] - STATUS_RANK[b.f.status] || a.item.name.localeCompare(b.item.name));
        map.set(k, applyOrder(list, itemOrder.order, (x) => x.item.id));
      }
    }
    const label = (k: string) =>
      group === 'category'
        ? categoryInfo(k).label
        : group === 'owner'
          ? members.get(k)?.name ?? 'Shared'
          : locations.get(k) ?? 'No place set';
    const order = (k: string) => (group === 'category' ? catOrder.list.findIndex((c) => c.id === k) : k ? 0 : 1);
    const sorted = [...map.entries()]
      .map(([k, items]) => ({ key: k, label: label(k), items }))
      .sort((a, b) => order(a.key) - order(b.key) || a.label.localeCompare(b.label));
    // Locations / people follow the order set in "Sort groups" (categories already did above).
    return group === 'category' ? sorted : applyOrder(sorted, group === 'owner' ? ownerOrder.order : locOrder.order, (g) => g.key);
  }, [visible, group, sortBy, locations, members, catOrder.list, locOrder.order, ownerOrder.order, itemOrder.order]);

  const [arranging, setArranging] = useState(false);
  const wide = useWide();
  const low = forecasts.filter(({ f }) => f.status === 'out' || f.status === 'low').length;
  const expiring = forecasts.filter(({ f }) => f.expiry).length;
  const allIds = () => forecasts.map((x) => x.item.id);

  const groupBody = (g: { key: string; items: ItemWithForecast[] }) => {
    const reorder = (ids: string[]) => itemOrder.save(ids, allIds());
    if (sorting && view === 'shelf') return <ItemSmallGrid items={g.items} onReorder={reorder} />;
    if (sorting && view === 'grid') return <ItemGrid items={g.items} onReorder={reorder} />;
    if (sorting)
      return (
        <Card className="bg-muted/40">
          <SortableList
            className="divide-y divide-line"
            itemClassName={SORT_ITEM}
            items={g.items}
            getId={(x) => x.item.id}
            getLabel={(x) => x.item.name}
            onReorder={reorder}
            renderItem={(x, { handle }) => (
              <SortRow leading={<ItemThumb item={x.item} size={36} />} title={x.item.name} subtitle={x.item.brand || undefined} handle={handle} />
            )}
          />
        </Card>
      );
    if (view === 'shelf') return <Shelf items={g.items} />;
    if (view === 'grid') return <ItemGrid items={g.items} />;
    if (view === 'details') return <ItemDetailsList items={g.items} hideLocation={group === 'location'} hideOwner={group === 'owner'} />;
    return (
      <Card className="divide-y divide-line overflow-hidden [--sep-inset:68px]">
        {g.items.map((x) => (
          <ItemRow
            key={x.item.id}
            {...x}
            location={group === 'category' ? locations.get(x.item.locationId ?? '') : undefined}
            owner={group !== 'owner' && x.item.ownerId ? members.get(x.item.ownerId) : undefined}
          />
        ))}
      </Card>
    );
  };

  // A laptop has room for two columns of groups; each goes to the column with the least in it so far.
  const columns = useMemo(() => {
    if (!wide || groups.length < 2 || view === 'grid') return [groups];
    const cols: (typeof groups)[] = [[], []];
    const size = [0, 0];
    for (const g of groups) {
      const i = size[0]! <= size[1]! ? 0 : 1;
      cols[i]!.push(g);
      size[i]! += 2 + (view === 'shelf' ? Math.ceil(g.items.length / 5) * 3 : g.items.length);
    }
    return cols;
  }, [groups, wide, view]);

  return (
    <>
      <PageHeader title={<KitchenTitle page="Stock" />} main />
      <KitchenTabs />
      {sortGroups && (
        <ArrangeSheet
          title={group === 'category' ? 'Order of categories' : group === 'owner' ? 'Order of people' : 'Order of locations'}
          hint={group === 'category' ? 'Drag the handles to change the order of categories here and in the filters.' : undefined}
          entries={group === 'category' ? catOrder.list.map((c) => ({ key: c.id, label: c.label, icon: <c.icon size={18} /> })) : groups.map((g) => ({ key: g.key, label: g.label }))}
          order={group === 'category' ? catOrder.list.map((c) => c.id) : groups.map((g) => g.key)}
          onReorder={(ids) => (group === 'category' ? catOrder : group === 'owner' ? ownerOrder : locOrder).save(ids)}
          onReset={() => (group === 'category' ? catOrder : group === 'owner' ? ownerOrder : locOrder).reset()}
          onClose={() => setSortGroups(false)}
        />
      )}

      <div className="mb-3 flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <Input
            type="search"
            name="inventory-search"
            aria-label="Search items"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${forecasts.length} item${forecasts.length === 1 ? '' : 's'}`}
            className="pl-11"
          />
        </div>
        <IconButton label="Scan a barcode" onClick={openScan} className="bg-surface">
          <Barcode size={20} strokeWidth={1.75} />
        </IconButton>
        <IconButton label={arranging ? 'Close view options' : 'View options'} aria-expanded={arranging} onClick={() => setArranging((v) => !v)} className={cx('bg-surface', arranging && 'text-accent!')}>
          {arranging ? <X size={20} strokeWidth={1.75} /> : <SlidersHorizontal size={20} strokeWidth={1.75} />}
        </IconButton>
      </div>

      {arranging && (
        <Card className="drawer-in mb-4 space-y-4 p-4">
          <Option label="Show as">
            <ViewToggle value={view} onChange={setView} />
          </Option>
          <Option label="Group by">
            <Segmented
              aria-label="Group by"
              value={group}
              onChange={setGroup}
              options={[
                { value: 'category', label: 'Category' },
                { value: 'location', label: 'Place' },
                { value: 'owner', label: 'Person' },
              ]}
            />
          </Option>
          <Option label="Order">
            <Select aria-label="Order items by" value={sortBy} onChange={(e) => pickSortBy(e.target.value as SortBy)}>
              <option value="custom">Low first, then my own order</option>
              <option value="percent">How full</option>
              <option value="name">Name</option>
              <option value="expiry">Expiry date</option>
            </Select>
          </Option>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" aria-pressed={sorting} variant={sorting ? 'filled' : 'tinted'} disabled={forecasts.length < 2 && !sorting} onClick={() => { setSorting(!sorting); if (!sorting) pickSortBy('custom'); }}>
              {sorting ? <Check size={16} aria-hidden="true" /> : <ArrowUpDown size={16} aria-hidden="true" />} {sorting ? 'Done moving' : 'Move items'}
            </Button>
            <Button size="sm" onClick={() => setSortGroups(true)}>
              <ArrowUpDown size={16} aria-hidden="true" /> {group === 'category' ? 'Move categories' : group === 'owner' ? 'Move people' : 'Move places'}
            </Button>
          </div>
        </Card>
      )}

      <ChipStrip aria-label="Filter" className="mb-2">
        <Chip active={filter === 'all'} onClick={() => setFilter('all')}>
          All
        </Chip>
        <Chip active={filter === 'low'} onClick={() => setFilter(filter === 'low' ? 'all' : 'low')}>
          Low {low > 0 && <span className="opacity-70">{low}</span>}
        </Chip>
        <Chip active={filter === 'expiring'} onClick={() => setFilter(filter === 'expiring' ? 'all' : 'expiring')}>
          Use soon {expiring > 0 && <span className="opacity-70">{expiring}</span>}
        </Chip>
        {(incomplete.size > 0 || filter === 'incomplete') && (
          <Chip active={filter === 'incomplete'} onClick={() => setFilter(filter === 'incomplete' ? 'all' : 'incomplete')}>
            Needs details <span className="opacity-70">{incomplete.size}</span>
          </Chip>
        )}
        {usedCategories.map((c) => (
          <Chip key={c.id} active={filter === c.id} onClick={() => setFilter(filter === c.id ? 'all' : c.id)}>
            <c.icon size={15} aria-hidden="true" /> {c.label}
          </Chip>
        ))}
      </ChipStrip>
      {(hasOwners || showAmPm) && (
        <ChipStrip aria-label="Whose and when" className="mb-2">
          {hasOwners &&
            tables.members.map((m) => (
              <Chip key={m.id} active={owner === m.id} onClick={() => setOwner(owner === m.id ? '' : m.id)}>
                <Avatar member={m} size={18} /> {m.name}
              </Chip>
            ))}
          {showAmPm && (
            <>
              <Chip active={routine === 'am'} onClick={() => setRoutine(routine === 'am' ? '' : 'am')}>
                <Sun size={15} aria-hidden="true" /> This morning
              </Chip>
              <Chip active={routine === 'pm'} onClick={() => setRoutine(routine === 'pm' ? '' : 'pm')}>
                <Moon size={15} aria-hidden="true" /> Tonight
              </Chip>
            </>
          )}
        </ChipStrip>
      )}
      <Hint show={forecasts.length > 0 && !sorting} view={view} />
      {sorting && groups.length > 0 && (
        <p className="mt-3 text-[15px] text-ink-2">{view === 'shelf' || view === 'grid' ? 'Drag the tiles' : 'Drag the handles'} to put items in your own order.</p>
      )}

      {groups.length === 0 ? (
        <Card className="mt-5">
          {forecasts.length === 0 ? (
            <Empty
              icon={<Package size={28} />}
              figure="drawer"
              title="Nothing in stock yet"
              body="Add the things you buy regularly, or scan a barcode or receipt to get started."
              action={
                <Button variant="filled" onClick={() => openItemForm()}>
                  Add first item
                </Button>
              }
            />
          ) : (
            <Empty
              icon={<Package size={28} />}
              title="No items match"
              body={query ? `Nothing here is called “${query.trim()}”.` : 'Try another filter.'}
              action={
                <Button onClick={() => { setQuery(''); setFilter('all'); setOwner(''); setRoutine(''); }}>
                  Show everything
                </Button>
              }
            />
          )}
        </Card>
      ) : (
        <div className={cx(columns.length > 1 && 'grid grid-cols-2 gap-x-14')}>
          {columns.map((col, i) => (
            <div key={i} className="min-w-0">
              {col.map((g) => (
                <section key={g.key || 'none'} className="mt-7">
                  <h2 className={cx('text-lg font-semibold', view === 'shelf' && !sorting ? 'mb-3.5' : 'mb-2')}>
                    {g.label} <span className="ml-1 font-normal text-ink-3">{g.items.length}</span>
                  </h2>
                  {groupBody(g)}
                </section>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Option({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="w-20 shrink-0 text-[15px] text-ink-2">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const HINTS: Partial<Record<ViewMode, { key: string; text: ReactNode }>> = {
  shelf: { key: 'rumah.shelfHintSeen', text: <>Tap an item to open it. Press and pull its dots <b>down</b> to use some.</> },
  list: { key: 'rumah.swipeHintSeen', text: <>Swipe an item <b>left</b> for the shopping list and Edit, or <b>right</b> to delete it. You can undo.</> },
};

/** A one-time tip about the gestures of the view you are in. */
function Hint({ show, view }: { show: boolean; view: ViewMode }) {
  const hint = HINTS[view];
  const [seen, setSeen] = useState<string[]>(() => Object.values(HINTS).map((h) => h.key).filter((k) => localStorage.getItem(k) === '1'));
  if (!show || !hint || seen.includes(hint.key)) return null;
  return (
    <div className="mt-3 flex items-center gap-3 rounded-xl bg-accent-soft py-2 pl-3.5 pr-2 text-[15px] leading-5">
      <span className="min-w-0 flex-1">{hint.text}</span>
      <Button
        size="sm"
        variant="plain"
        onClick={() => {
          localStorage.setItem(hint.key, '1');
          setSeen((s) => [...s, hint.key]);
        }}
      >
        Got it
      </Button>
    </div>
  );
}
