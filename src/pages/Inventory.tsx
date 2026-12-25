import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Moon, Package, Search, Sun } from 'lucide-react';
import { useApp, useForecasts, useLocationsMap, useMembersMap, type ItemWithForecast } from '@/app/state';
import { HomeTabs, PageHeader } from '@/components/Layout';
import { ItemRow, ItemThumb, useMissing } from '@/components/ItemCard';
import { needsDetails } from '@/lib/completeness';
import { ItemDetailsList, ItemGrid, ItemSmallGrid } from '@/components/ItemViews';
import { useViewMode, ViewToggle } from '@/components/ViewToggle';
import { VIEW_KEYS } from '@/components/viewMode';
import { Avatar, Button, Card, Chip, Empty, Input, Segmented } from '@/components/ui';
import { useSheets } from '@/app/sheets';
import { markRouteChange } from '@/lib/motion';
import { categoryInfo } from '@/lib/categories';
import { useInventoryCategories } from '@/lib/categoryOrder';
import { applyOrder, useListOrder } from '@/lib/order';
import { ArrangeButton, ArrangeSheet, SortToggle } from '@/components/Arrange';
import { SORT_ITEM, SortRow, SortableList } from '@/components/Sortable';

import { openPackPercent, routineDays } from '@/lib/predict';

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
  const { openItemForm } = useSheets();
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
          : locations.get(k) ?? 'No location';
    const order = (k: string) => (group === 'category' ? catOrder.list.findIndex((c) => c.id === k) : k ? 0 : 1);
    const sorted = [...map.entries()]
      .map(([k, items]) => ({ key: k, label: label(k), items }))
      .sort((a, b) => order(a.key) - order(b.key) || a.label.localeCompare(b.label));
    // Locations / people follow the order set in "Sort groups" (categories already did above).
    return group === 'category' ? sorted : applyOrder(sorted, group === 'owner' ? ownerOrder.order : locOrder.order, (g) => g.key);
  }, [visible, group, sortBy, locations, members, catOrder.list, locOrder.order, ownerOrder.order, itemOrder.order]);

  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle={`${forecasts.length} item${forecasts.length === 1 ? '' : 's'} tracked`}
        main
        sort={<SortToggle icon on={sorting} onChange={setSorting} disabled={forecasts.length < 2 && !sorting} />}
      />
      <HomeTabs />
      {sortGroups && (
        <ArrangeSheet
          title={group === 'category' ? 'Sort categories' : group === 'owner' ? 'Sort people' : 'Sort locations'}
          hint={group === 'category' ? 'Drag the handles to change the order of categories here and in the filters.' : undefined}
          entries={group === 'category' ? catOrder.list.map((c) => ({ key: c.id, label: c.label, icon: <c.icon size={18} /> })) : groups.map((g) => ({ key: g.key, label: g.label }))}
          order={group === 'category' ? catOrder.list.map((c) => c.id) : groups.map((g) => g.key)}
          onReorder={(ids) => (group === 'category' ? catOrder : group === 'owner' ? ownerOrder : locOrder).save(ids)}
          onReset={() => (group === 'category' ? catOrder : group === 'owner' ? ownerOrder : locOrder).reset()}
          onClose={() => setSortGroups(false)}
        />
      )}
      <div className="relative mb-3">
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
        <Input
          type="search"
          name="inventory-search"
          aria-label="Search items"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search items…"
          className="pl-10"
        />
      </div>
      <div className="mb-2 flex flex-nowrap gap-2 overflow-x-auto overflow-y-hidden touch-pan-x whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Chip active={filter === 'all'} onClick={() => setFilter('all')}>
          All
        </Chip>
        <Chip active={filter === 'low'} onClick={() => setFilter('low')}>
          Running low
        </Chip>
        <Chip active={filter === 'expiring'} onClick={() => setFilter('expiring')}>
          Expiring
        </Chip>
        {(incomplete.size > 0 || filter === 'incomplete') && (
          <Chip active={filter === 'incomplete'} onClick={() => setFilter('incomplete')}>
            Incomplete <span className="tabular-nums opacity-70">{incomplete.size}</span>
          </Chip>
        )}
      </div>
      {usedCategories.length > 0 && (
        <div className="mb-2 flex flex-nowrap gap-2 overflow-x-auto overflow-y-hidden touch-pan-x whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {usedCategories.map((c) => (
            <Chip key={c.id} active={filter === c.id} onClick={() => setFilter(filter === c.id ? 'all' : c.id)}>
              <c.icon size={14} /> {c.label}
            </Chip>
          ))}
        </div>
      )}
      {(hasOwners || showAmPm) && (
        <div className="mb-3 flex flex-nowrap gap-2 overflow-x-auto overflow-y-hidden touch-pan-x whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {hasOwners &&
            tables.members.map((m) => (
              <Chip key={m.id} active={owner === m.id} onClick={() => setOwner(owner === m.id ? '' : m.id)}>
                <Avatar member={m} size={16} /> {m.name}
              </Chip>
            ))}
          {showAmPm && (
            <>
              <Chip active={routine === 'am'} onClick={() => setRoutine(routine === 'am' ? '' : 'am')}>
                <Sun size={14} /> AM today
              </Chip>
              <Chip active={routine === 'pm'} onClick={() => setRoutine(routine === 'pm' ? '' : 'pm')}>
                <Moon size={14} /> PM today
              </Chip>
            </>
          )}
        </div>
      )}
      <div className="mb-2 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Segmented
            aria-label="Group by"
            value={group}
            onChange={setGroup}
            options={[
              { value: 'category', label: 'Category' },
              { value: 'location', label: 'Location' },
              { value: 'owner', label: 'Who' },
            ]}
          />
        </div>
        <ViewToggle value={view} onChange={setView} />
      </div>
      <SwipeHint show={forecasts.length > 0 && view === 'list' && !sorting} />

      {sorting && groups.length > 0 && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-nowrap items-center gap-2 overflow-x-auto overflow-y-hidden touch-pan-x whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="text-xs font-medium text-ink-3">Order by:</span>
            {([
              { id: 'custom', label: 'Drag order' },
              { id: 'percent', label: 'Percentage' },
              { id: 'name', label: 'Name' },
              { id: 'expiry', label: 'Expiring date' },
            ] as const).map((opt) => (
              <Chip key={opt.id} active={sortBy === opt.id} onClick={() => pickSortBy(opt.id)}>
                {opt.label}
              </Chip>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-sm text-ink-3">
              {sortBy === 'custom'
                ? `${view === 'small' || view === 'grid' ? 'Drag the tiles' : 'Drag the handles'} to order items in each group.`
                : `Items in each ${group} are sorted by ${sortBy === 'percent' ? 'current percentage' : sortBy === 'name' ? 'name' : 'expiring date'}.`}
            </p>
            <ArrangeButton label={group === 'category' ? 'Sort categories' : group === 'owner' ? 'Sort people' : 'Sort locations'} onClick={() => setSortGroups(true)} />
          </div>
        </div>
      )}

      {groups.length === 0 ? (
        <Card className="mt-4">
          {forecasts.length === 0 ? (
            <Empty
              icon={<Package size={28} />}
              figure="drawer"
              title="Nothing tracked yet"
              body="Add the things you buy regularly, or scan a barcode or receipt to get started."
              action={
                <Button variant="filled" onClick={() => openItemForm()}>
                  Add first item
                </Button>
              }
            />
          ) : (
            <Empty icon={<Package size={28} />} title="No items match" body="Try another filter or add a new item." />
          )}
        </Card>
      ) : (
        groups.map((g) => (
          <section key={g.key || 'none'} className="mt-5">
            <h2 className="mb-2 text-[13px] font-medium text-ink-3">
              {g.label} · <span className="tabular-nums">{g.items.length}</span>
            </h2>
            {sorting && view === 'small' ? (
              <ItemSmallGrid items={g.items} onReorder={(ids) => itemOrder.save(ids, forecasts.map((x) => x.item.id))} />
            ) : sorting && view === 'grid' ? (
              <ItemGrid items={g.items} onReorder={(ids) => itemOrder.save(ids, forecasts.map((x) => x.item.id))} />
            ) : sorting ? (
              <Card className="bg-muted/40">
                <SortableList
                  className="divide-y divide-line"
                  itemClassName={SORT_ITEM}
                  items={g.items}
                  getId={(x) => x.item.id}
                  getLabel={(x) => x.item.name}
                  onReorder={(ids) => itemOrder.save(ids, forecasts.map((x) => x.item.id))}
                  renderItem={(x, { handle }) => (
                    <SortRow
                      leading={<ItemThumb item={x.item} size={36} />}
                      title={x.item.name}
                      subtitle={x.item.brand || undefined}
                      handle={handle}
                    />
                  )}
                />
              </Card>
            ) : view === 'small' ? (
              <ItemSmallGrid items={g.items} />
            ) : view === 'grid' ? (
              <ItemGrid items={g.items} />
            ) : view === 'details' ? (
              <ItemDetailsList items={g.items} hideLocation={group === 'location'} hideOwner={group === 'owner'} />
            ) : (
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
            )}
          </section>
        ))
      )}
    </>
  );
}

const HINT_KEY = 'rumah.swipeHintSeen';

/** One-time tip explaining the swipe gestures. */
function SwipeHint({ show }: { show: boolean }) {
  const [seen, setSeen] = useState(() => localStorage.getItem(HINT_KEY) === '1');
  if (!show || seen) return null;
  return (
    <div className="mt-3 flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-2 text-xs text-accent">
      <span className="flex-1">
        Tip: swipe an item <b>left</b> for Shopping list and Edit, or <b>right</b> to delete it (you can Undo).
      </span>
      <button
        type="button"
        className="hit-44 shrink-0 font-semibold"
        onClick={() => {
          localStorage.setItem(HINT_KEY, '1');
          setSeen(true);
        }}
      >
        Got it
      </button>
    </div>
  );
}
