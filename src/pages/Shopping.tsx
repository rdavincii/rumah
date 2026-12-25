import { useEffect, useMemo, useState } from 'react';
import { Check, EyeOff, Plus, ShoppingBasket, SkipForward, Sparkles, Trash2, X } from 'lucide-react';
import { commit, useApp, useForecasts, useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { HomeTabs, PageHeader } from '@/components/Layout';
import { ItemThumb, skipNextShopping, unskipShopping } from '@/components/ItemCard';
import { SwipeActions } from '@/components/SwipeActions';
import { Button, Card, Empty, Input, cx } from '@/components/ui';
import { commitWithUndo } from '@/components/toast';
import { addToShopping, snoozeItem } from '@/lib/actions';
import { fmtQty, rm, stockLabel } from '@/lib/format';
import { suggestedBuyQty } from '@/lib/predict';
import { endTripOps, purchaseTimes, tripFinished } from '@/lib/shoppingTrip';
import type { Item, ShoppingEntry } from '@/lib/types';
import { applyOrder, useListOrder } from '@/lib/order';
import { SortToggle } from '@/components/Arrange';
import { askConfirm } from '@/features/me/ui/Confirm';
import { SORT_ITEM, SortRow, SortableList } from '@/components/Sortable';

interface Row {
  key: string;
  entry?: ShoppingEntry;
  item?: Item;
  name: string;
  qty: number;
  unit: string;
  store: string;
  price?: number;
  suggested: boolean;
  reason?: string;
}

export function ShoppingPage() {
  const { tables } = useApp();
  const me = useMe();
  const forecasts = useForecasts();
  const { openBuy } = useSheets();
  const [text, setText] = useState('');
  const [sorting, setSorting] = useState(false);
  const itemOrder = useListOrder('shopping');
  const storeOrder = useListOrder('shoppingStores');

  const rows = useMemo<Row[]>(() => {
    const items = new Map(tables.items.map((i) => [i.id, i]));
    const listed = new Set(tables.shopping.map((s) => s.itemId).filter(Boolean));
    const out: Row[] = [];
    for (const s of tables.shopping) {
      const item = s.itemId ? items.get(s.itemId) : undefined;
      out.push({
        key: s.id,
        entry: s,
        item,
        name: item?.name ?? s.text ?? 'Item',
        qty: s.qty ?? 1,
        unit: item?.unit ?? '',
        store: s.store || item?.defaultStore || 'Anywhere',
        price: item?.defaultPrice,
        suggested: false,
      });
    }
    for (const { item, f } of forecasts) {
      if (!f.needsRestock || listed.has(item.id)) continue;
      out.push({
        key: `auto-${item.id}`,
        item,
        name: item.name,
        qty: suggestedBuyQty(item, f),
        unit: item.unit,
        store: item.defaultStore || 'Anywhere',
        price: item.defaultPrice,
        suggested: true,
        reason: f.status === 'out' ? 'Out of stock' : `${stockLabel(item)} left`,
      });
    }
    return out;
  }, [tables.shopping, tables.items, forecasts]);

  const byStore = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const r of rows) {
      const list = map.get(r.store);
      if (list) list.push(r);
      else map.set(r.store, [r]);
    }
    const sorted = [...map.entries()].sort((a, b) => (a[0] === 'Anywhere' ? 1 : b[0] === 'Anywhere' ? -1 : b[1].length - a[1].length));
    // Device-saved order (Sort mode): shops first, then items inside each shop.
    return applyOrder(sorted, storeOrder.order, ([s]) => s).map(([s, list]) => [s, applyOrder(list, itemOrder.order, rowId)] as [string, Row[]]);
  }, [rows, storeOrder.order, itemOrder.order]);

  const estimate = rows.reduce((s, r) => s + (r.price ?? 0) * r.qty, 0);

  // Items skipped for this trip, and when the trip is over (all ticked off after a purchase) bring them back.
  const skipped = useMemo(() => forecasts.filter((x) => x.f.skipped).map((x) => x.item), [forecasts]);
  const purchases = useMemo(() => purchaseTimes(tables.events), [tables.events]);
  const finished = tripFinished(rows.length, skipped, purchases);
  useEffect(() => {
    if (finished) commit(endTripOps(tables.items));
  }, [finished, tables.items]);

  const add = () => {
    const t = text.trim();
    if (!t) return;
    const match = tables.items.find((i) => !i.archived && i.name.toLowerCase() === t.toLowerCase());
    commit(
      addToShopping(match ? { itemId: match.id, qty: 1, store: match.defaultStore } : { text: t, qty: 1 }, { memberId: me?.id }),
    );
    setText('');
  };

  /** Ticking or clearing the last rows ends the trip: skipped items come back next time. */
  const endIfEmpty = (removing: number) => (rows.length - removing <= 0 ? endTripOps(tables.items) : []);

  const tick = (r: Row) => {
    if (r.item) {
      // Opens the Bought sheet; saving it removes the entry from the list.
      openBuy(r.item.id);
      return;
    }
    if (r.entry) {
      commitWithUndo([{ t: 'delete', table: 'shopping', id: r.entry.id }, ...endIfEmpty(1)], `Got ${r.name}`);
    }
  };

  const remove = (r: Row) => {
    if (r.entry) commitWithUndo([{ t: 'delete', table: 'shopping', id: r.entry.id }], `Removed ${r.name}`);
    else if (r.item) commitWithUndo(snoozeItem(r.item, 7), `Hidden ${r.name} for 7 days`);
  };

  const skip = (r: Row) => r.item && skipNextShopping(r.item);

  const clearManual = async () => {
    const manual = tables.shopping.filter((s) => !s.itemId);
    if (!manual.length || !(await askConfirm({ title: `Remove ${manual.length} item${manual.length === 1 ? '' : 's'} you typed in?`, message: 'Items that run low stay on the list.', confirmLabel: 'Remove', danger: true }))) return;
    commit([...manual.map((s) => ({ t: 'delete' as const, table: 'shopping' as const, id: s.id })), ...endIfEmpty(manual.length)]);
  };

  return (
    <>
      <PageHeader
        title="Shopping"
        subtitle={rows.length ? `${rows.length} item${rows.length === 1 ? '' : 's'}${estimate > 0 ? ` · about ${rm(estimate)}` : ''}` : undefined}
        main
        sort={<SortToggle icon on={sorting} onChange={setSorting} disabled={rows.length < 2 && !sorting} />}
      />
      <HomeTabs />
      {sorting && rows.length > 1 ? (
        <ShoppingSort byStore={byStore} onStores={(ids) => storeOrder.save(ids)} onItems={(ids) => itemOrder.save(ids)} />
      ) : (
      <>
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add something to buy…"
          aria-label="Add something to buy"
          name="shopping-add"
          autoComplete="off"
          enterKeyHint="done"
          list="rumah-item-names"
        />
        <datalist id="rumah-item-names">
          {tables.items.filter((i) => !i.archived).map((i) => (
            <option key={i.id} value={i.name} />
          ))}
        </datalist>
        <Button type="submit" variant="primary" className="h-11 w-11 shrink-0 px-0" aria-label="Add to list">
          <Plus size={20} />
        </Button>
      </form>

      {rows.length === 0 ? (
        <Card>
          <Empty
            icon={<ShoppingBasket size={28} />}
            figure="basket"
            title="Nothing to buy"
            body="Items that run low are added here automatically. You can also type things above."
          />
        </Card>
      ) : (
        byStore.map(([store, list]) => (
          <section key={store} className="mb-5">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-[13px] font-medium text-ink-3">{store}</h2>
              <span className="text-xs text-ink-3 tabular-nums">
                {list.length} item{list.length === 1 ? '' : 's'}
                {list.some((r) => r.price) ? ` · ${rm(list.reduce((s, r) => s + (r.price ?? 0) * r.qty, 0))}` : ''}
              </span>
            </div>
            <Card className="divide-y divide-line overflow-hidden [--sep-inset:56px]">
              {list.map((r) => (
                <SwipeActions
                  key={r.key}
                  label={r.name}
                  onDelete={r.entry ? () => remove(r) : undefined}
                  leading={r.entry ? [] : [{ label: 'Hide', tone: 'danger', icon: <EyeOff size={18} strokeWidth={1.75} aria-hidden />, onPress: () => remove(r) }]}
                  trailing={r.item ? [{ label: 'Skip next shopping', tone: 'grey', icon: <SkipForward size={18} strokeWidth={1.75} aria-hidden />, onPress: () => skip(r) }] : []}
                >
                <div className="flex items-center gap-3 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => tick(r)}
                    aria-label={`Got ${r.name}`}
                    className="hit-44 group -m-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:opacity-60"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-line text-transparent transition group-hover:border-accent group-hover:text-accent">
                      <Check size={14} strokeWidth={3} />
                    </span>
                  </button>
                  {r.item && <ItemThumb item={r.item} size={34} />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">{r.name}</p>
                    <p className={cx('flex min-w-0 items-center gap-1 text-xs tabular-nums', r.suggested ? 'text-accent' : 'text-ink-3')}>
                      {r.suggested && <Sparkles size={11} className="shrink-0" />}
                      <span className="min-w-0 truncate">
                        {r.qty > 0 && `${fmtQty(r.qty)}${r.unit ? ` ${r.unit}` : ''}`}
                        {r.reason ? ` · ${r.reason}` : ''}
                        {r.price ? ` · ~${rm(r.price * r.qty)}` : ''}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => remove(r)}
                    aria-label={r.suggested ? `Hide ${r.name}` : `Remove ${r.name}`}
                    className="hit-44 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-muted"
                  >
                    <X size={16} />
                  </button>
                </div>
                </SwipeActions>
              ))}
            </Card>
          </section>
        ))
      )}

      {skipped.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 text-[13px] font-medium text-ink-3">Skipped this trip</h2>
          <Card className="divide-y divide-line overflow-hidden">
            {skipped.map((item) => (
              <div key={item.id} className="flex min-h-11 items-center gap-3 px-4 py-2">
                <ItemThumb item={item} size={34} />
                <p className="min-w-0 flex-1 truncate text-[15px] text-ink-2">{item.name}</p>
                <Button size="sm" variant="plain" className="shrink-0" onClick={() => unskipShopping(item)} aria-label={`Bring back ${item.name}`}>
                  Bring back
                </Button>
              </div>
            ))}
          </Card>
        </section>
      )}

      {tables.shopping.some((s) => !s.itemId) && (
        <Button variant="ghost" size="sm" className="mx-auto mt-2 flex" onClick={clearManual}>
          <Trash2 size={15} /> Clear free-text items
        </Button>
      )}
      <p className="mt-4 px-2 text-center text-xs text-ink-3">
        <Sparkles size={11} className="inline" /> Suggested automatically from stock levels. Ticking a tracked item asks
        for the price, so spending stays accurate.
      </p>
      </>
      )}
    </>
  );
}

/** Stable id for the saved order: tracked items by item id (survives re-adding), free text by entry id. */
const rowId = (r: Row) => (r.item ? `i:${r.item.id}` : r.key);

function ShoppingSort({ byStore, onStores, onItems }: { byStore: [string, Row[]][]; onStores: (ids: string[]) => void; onItems: (ids: string[]) => void }) {
  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-3">Drag the handles to match the way you walk the shop. The order is saved on this device.</p>
      {byStore.length > 1 && (
        <section>
          <h2 className="mb-2 text-[13px] font-medium text-ink-3">Shop order</h2>
          <Card className="bg-muted/40">
            <SortableList
              className="divide-y divide-line"
              itemClassName={SORT_ITEM}
              items={byStore}
              getId={([s]) => s}
              getLabel={([s]) => s}
              onReorder={onStores}
              renderItem={([s, list], { handle }) => <SortRow title={s} subtitle={`${list.length} item${list.length === 1 ? '' : 's'}`} handle={handle} />}
            />
          </Card>
        </section>
      )}
      {byStore.map(([store, list]) => (
        <section key={store}>
          <h2 className="mb-2 text-[13px] font-medium text-ink-3">{store}</h2>
          <Card className="bg-muted/40">
            <SortableList
              className="divide-y divide-line"
              itemClassName={SORT_ITEM}
              items={list}
              getId={rowId}
              getLabel={(r) => r.name}
              onReorder={onItems}
              renderItem={(r, { handle }) => (
                <SortRow
                  leading={r.item ? <ItemThumb item={r.item} size={34} /> : undefined}
                  title={r.name}
                  subtitle={r.qty > 0 ? `${fmtQty(r.qty)}${r.unit ? ` ${r.unit}` : ''}` : undefined}
                  handle={handle}
                />
              )}
            />
          </Card>
        </section>
      ))}
    </div>
  );
}
