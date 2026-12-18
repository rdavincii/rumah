import { useMemo, useState } from 'react';
import { Check, Plus, ShoppingBasket, Sparkles, Trash2, X } from 'lucide-react';
import { commit, useApp, useForecasts, useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { HomeTabs, PageHeader } from '@/components/Layout';
import { ItemThumb } from '@/components/ItemCard';
import { Button, Card, Empty, Input, cx } from '@/components/ui';
import { commitWithUndo, toast } from '@/components/toast';
import { addToShopping, snoozeItem } from '@/lib/actions';
import { fmtQty, rm, stockLabel } from '@/lib/format';
import { suggestedBuyQty } from '@/lib/predict';
import type { Item, ShoppingEntry } from '@/lib/types';
import { applyOrder, useListOrder } from '@/lib/order';
import { SortToggle } from '@/components/Arrange';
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

  const add = () => {
    const t = text.trim();
    if (!t) return;
    const match = tables.items.find((i) => !i.archived && i.name.toLowerCase() === t.toLowerCase());
    commit(
      addToShopping(match ? { itemId: match.id, qty: 1, store: match.defaultStore } : { text: t, qty: 1 }, { memberId: me?.id }),
    );
    setText('');
  };

  const tick = (r: Row) => {
    if (r.item) {
      // Opens the Bought sheet; saving it removes the entry from the list.
      openBuy(r.item.id);
      return;
    }
    if (r.entry) {
      commit([{ t: 'delete', table: 'shopping', id: r.entry.id }]);
      toast(`Got ${r.name}`, () => r.entry && commit([{ t: 'upsert', table: 'shopping', row: { ...r.entry } }]));
    }
  };

  const remove = (r: Row) => {
    if (r.entry) commitWithUndo([{ t: 'delete', table: 'shopping', id: r.entry.id }], `Removed ${r.name}`);
    else if (r.item) commitWithUndo(snoozeItem(r.item, 7), `Hidden ${r.name} for 7 days`);
  };

  const clearManual = () => {
    const manual = tables.shopping.filter((s) => !s.itemId);
    if (!manual.length || !confirm(`Remove ${manual.length} free-text item${manual.length === 1 ? '' : 's'} from the list?`)) return;
    commit(manual.map((s) => ({ t: 'delete' as const, table: 'shopping' as const, id: s.id })));
  };

  return (
    <>
      <div className="pt-3">
        <HomeTabs />
      </div>
      <PageHeader
        title="Shopping"
        subtitle={rows.length ? `${rows.length} item${rows.length === 1 ? '' : 's'}${estimate > 0 ? ` · about ${rm(estimate)}` : ''}` : undefined}
        actions={rows.length > 1 ? <SortToggle on={sorting} onChange={setSorting} /> : undefined}
      />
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
            title="Nothing to buy"
            body="Items that run low are added here automatically. You can also type things above."
          />
        </Card>
      ) : (
        byStore.map(([store, list]) => (
          <section key={store} className="mb-5">
            <div className="mb-2 flex items-baseline justify-between px-1">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-3">{store}</h2>
              <span className="text-xs text-ink-3 tabular-nums">
                {list.length} item{list.length === 1 ? '' : 's'}
                {list.some((r) => r.price) ? ` · ${rm(list.reduce((s, r) => s + (r.price ?? 0) * r.qty, 0))}` : ''}
              </span>
            </div>
            <Card className="divide-y divide-line overflow-hidden">
              {list.map((r) => (
                <div key={r.key} className="flex items-center gap-3 px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => tick(r)}
                    aria-label={`Got ${r.name}`}
                    className="group -m-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-90"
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
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-muted"
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
            </Card>
          </section>
        ))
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
      <p className="px-1 text-sm text-ink-3">Drag the handles to match the way you walk the shop. The order is saved on this device.</p>
      {byStore.length > 1 && (
        <section>
          <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-ink-3">Shop order</h2>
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
          <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-ink-3">{store}</h2>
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
