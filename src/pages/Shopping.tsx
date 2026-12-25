import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, EyeOff, Minus, Plus, ShoppingBasket, SkipForward, Trash2, X } from 'lucide-react';
import { commit, useApp, useForecasts, useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { KitchenTabs, KitchenTitle, PageHeader } from '@/components/Layout';
import { CountFigure } from '@/components/Dots';
import { Tick, useTickThen } from '@/components/Tick';
import { ItemThumb, skipNextShopping, unskipShopping } from '@/components/ItemCard';
import { SwipeActions } from '@/components/SwipeActions';
import { Button, Card, Empty, IconButton, Input, NumberInput, cx } from '@/components/ui';
import { commitWithUndo } from '@/components/toast';
import { addToShopping, buyItem, snoozeItem } from '@/lib/actions';
import { isoDate } from '@/lib/dates';
import { useWide } from '@/lib/useMedia';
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
  /** The row whose price is open. */
  const [buying, setBuying] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // Add > Stock > "Write on the list" lands here with the cursor in the box.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!params.get('add')) return;
    setParams({}, { replace: true });
    input.current?.focus();
  }, [params, setParams]);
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
        reason: f.status === 'out' ? 'none left' : `${stockLabel(item)} left`,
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

  const got = (r: Row) => {
    if (r.entry) commitWithUndo([{ t: 'delete', table: 'shopping', id: r.entry.id }, ...endIfEmpty(1)], `Got ${r.name}`);
  };

  /** Into stock and off the list, from the shop it is listed under. */
  const buy = (r: Row, qty: number, unitPrice: number) => {
    if (!r.item) return;
    const store = r.store === 'Anywhere' ? '' : r.store;
    commitWithUndo(buyItem(r.item, { qty, unitPrice, store, date: isoDate() }, { memberId: me?.id }, tables.shopping), `Bought ${fmtQty(qty)} ${r.unit} of ${r.name}`);
    setBuying(null);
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

  const wide = useWide();
  // On a laptop the shops stand in two columns; each goes to the shorter one.
  const columns = useMemo(() => {
    if (!wide || byStore.length < 2) return [byStore];
    const cols: (typeof byStore)[] = [[], []];
    const size = [0, 0];
    for (const g of byStore) {
      const i = size[0]! <= size[1]! ? 0 : 1;
      cols[i]!.push(g);
      size[i]! += 1 + g[1].length;
    }
    return cols;
  }, [byStore, wide]);

  return (
    <>
      <PageHeader
        title={<KitchenTitle page="Shopping list" />}
        main
        sort={<SortToggle icon on={sorting} onChange={setSorting} disabled={rows.length < 2 && !sorting} />}
      />
      <KitchenTabs />
      {sorting && rows.length > 1 ? (
        <ShoppingSort byStore={byStore} onStores={(ids) => storeOrder.save(ids)} onItems={(ids) => itemOrder.save(ids)} />
      ) : (
      <>
      <form
        className="mb-5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write something to buy"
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
        <Button type="submit" variant={text.trim() ? 'primary' : 'tinted'} className="h-11 w-11 shrink-0 px-0" aria-label="Add to list">
          <Plus size={20} />
        </Button>
      </form>

      {rows.length === 0 ? (
        <Card>
          <Empty
            icon={<ShoppingBasket size={28} />}
            figure="basket"
            title="Nothing to buy"
            body="Items that run low are added here by themselves. You can also write things above."
          />
        </Card>
      ) : (
        <>
          <p className="mb-5 flex items-end gap-2 text-[15px] leading-none text-ink-2">
            <CountFigure value={rows.length} size="lg" className="text-ink" /> to buy
            {estimate > 0 && <span className="ml-auto">about {rm(estimate)}</span>}
          </p>
          <div className={cx(columns.length > 1 && 'grid grid-cols-2 gap-x-10')}>
            {columns.map((col, i) => (
              <div key={i} className="min-w-0">
                {col.map(([store, list]) => (
                  <section key={store} className="mb-6">
                    <div className="mb-2 flex items-baseline justify-between gap-3">
                      <h2 className="min-w-0 truncate text-lg font-semibold">{store}</h2>
                      {list.some((r) => r.price) && <span className="shrink-0 text-[13px] text-ink-3">about {rm(list.reduce((t, r) => t + (r.price ?? 0) * r.qty, 0))}</span>}
                    </div>
                    <Card className="divide-y divide-line overflow-hidden [--sep-inset:52px]">
                      {list.map((r) => (
                        <ListItem
                          key={r.key}
                          r={r}
                          open={buying === r.key}
                          onTick={() => (r.item ? setBuying(buying === r.key ? null : r.key) : got(r))}
                          onBuy={(qty, price) => buy(r, qty, price)}
                          onMore={() => {
                            setBuying(null);
                            openBuy(r.item!.id);
                          }}
                          onRemove={() => remove(r)}
                          onSkip={() => skip(r)}
                        />
                      ))}
                    </Card>
                  </section>
                ))}
              </div>
            ))}
          </div>
        </>
      )}

      {skipped.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 text-lg font-semibold">Skipped this trip</h2>
          <Card className="divide-y divide-line overflow-hidden [--sep-inset:62px]">
            {skipped.map((item) => (
              <div key={item.id} className="flex min-h-13 items-center gap-3 px-4 py-2">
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
          <Trash2 size={16} aria-hidden="true" /> Clear what I wrote in
        </Button>
      )}
      </>
      )}
    </>
  );
}

/** One thing to buy. Ticking something you keep in stock opens the price right here, already filled in from last time. */
function ListItem({ r, open, onTick, onBuy, onMore, onRemove, onSkip }: { r: Row; open: boolean; onTick: () => void; onBuy: (qty: number, price: number) => void; onMore: () => void; onRemove: () => void; onSkip: () => void }) {
  // Something written in by hand is just crossed off.
  const [ticked, tick] = useTickThen(onTick);
  const note = [r.qty > 0 && `${fmtQty(r.qty)}${r.unit ? ` ${r.unit}` : ''}`, r.reason, r.price && rm(r.price * r.qty)].filter(Boolean).join(', ');
  return (
    <SwipeActions
      label={r.name}
      onDelete={r.entry ? onRemove : undefined}
      leading={r.entry ? [] : [{ label: 'Hide', tone: 'danger', icon: <EyeOff size={18} strokeWidth={1.75} aria-hidden />, onPress: onRemove }]}
      trailing={r.item ? [{ label: 'Skip next shopping', tone: 'grey', icon: <SkipForward size={18} strokeWidth={1.75} aria-hidden />, onPress: onSkip }] : []}
    >
      <div className="flex min-h-15 items-center gap-1 pr-1">
        <button type="button" data-sfx={r.item ? 'switch' : 'tick'} onClick={r.item ? onTick : tick} aria-expanded={r.item ? open : undefined} aria-label={r.item ? `Bought ${r.name}` : `Got ${r.name}`} className="grid size-13 shrink-0 place-items-center rounded-full">
          <Tick on={open || ticked} className="size-7" />
        </button>
        <button type="button" data-sfx={r.item ? 'switch' : 'tick'} onClick={r.item ? onTick : tick} tabIndex={-1} className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left">
          {r.item && <ItemThumb item={r.item} size={38} />}
          <span className={cx('min-w-0 flex-1', ticked && 'text-ink-3 line-through')}>
            <span className="block truncate text-[15px] font-medium">{r.name}</span>
            {note && <span className={cx('block truncate text-[13px] leading-[18px]', r.suggested ? 'text-ink-2' : 'text-ink-3')}>{note}</span>}
          </span>
        </button>
        <IconButton label={r.suggested ? `Hide ${r.name}` : `Remove ${r.name}`} onClick={onRemove} className="text-ink-3!">
          <X size={18} />
        </IconButton>
      </div>
      {open && r.item && <BuyInPlace item={r.item} qty={r.qty || 1} price={r.price} onBuy={onBuy} onMore={onMore} />}
    </SwipeActions>
  );
}

function BuyInPlace({ item, qty: q0, price: p0, onBuy, onMore }: { item: Item; qty: number; price?: number; onBuy: (qty: number, price: number) => void; onMore: () => void }) {
  const [qty, setQty] = useState<number | undefined>(q0);
  const [price, setPrice] = useState<number | undefined>(p0);
  const step = (d: number) => setQty(Math.max(1, Math.round(((qty ?? 0) + d) * 100) / 100));
  return (
    <div className="drawer-in space-y-3 px-4 pb-4 pt-1">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <p className="mb-1 text-[13px] text-ink-3">How many{item.unit ? ` (${item.unit})` : ''}</p>
          <div className="flex items-center rounded-xl bg-muted">
            <IconButton label="One less" onClick={() => step(-1)} disabled={(qty ?? 0) <= 1}>
              <Minus size={18} />
            </IconButton>
            <span className="min-w-8 text-center text-[17px] font-semibold">{fmtQty(qty ?? 0)}</span>
            <IconButton label="One more" onClick={() => step(1)}>
              <Plus size={18} />
            </IconButton>
          </div>
        </div>
        <div className="min-w-24 flex-1">
          <p className="mb-1 text-[13px] text-ink-3">RM each</p>
          <NumberInput value={price} onChange={setPrice} min={0} step={0.01} placeholder="0.00" money aria-label="Price each (RM)" />
        </div>
      </div>
      <div className="flex gap-2">
        <Button variant="filled" className="min-w-0 flex-1 whitespace-nowrap" onClick={() => onBuy(qty || 1, price ?? 0)}>
          <Check size={16} aria-hidden="true" /> Bought{price ? ` for ${rm((qty || 1) * price)}` : ''}
        </Button>
        <Button className="whitespace-nowrap" aria-label="Set the shop, date and expiry" onClick={onMore}>
          More
        </Button>
      </div>
    </div>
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
          <h2 className="mb-2 text-[15px] font-semibold text-ink-2">Shop order</h2>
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
          <h2 className="mb-2 text-[15px] font-semibold text-ink-2">{store}</h2>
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
