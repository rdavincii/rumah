import { useState } from 'react';
import { Archive, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { commit, useApp, useMe } from '@/app/state';
import { adjustItem } from '@/lib/actions';
import { CATEGORIES } from '@/lib/categories';
import { newId } from '@/lib/ops';
import type { Category, Item, Op } from '@/lib/types';
import { Button, Field, Input, NumberInput, Select, Sheet } from './ui';
import { StoreInput } from './BuySheet';
import { toast } from './toast';

const UNITS = ['pcs', 'pack', 'bottle', 'box', 'can', 'jar', 'tube', 'roll', 'kg', 'g', 'L', 'ml', 'egg', 'loaf', 'piece', 'stick', 'tub'];

export function ItemFormSheet({ itemId, draft, onClose }: { itemId?: string; draft?: Partial<Item>; onClose: () => void }) {
  const { tables } = useApp();
  const me = useMe();
  const navigate = useNavigate();
  const existing = itemId ? tables.items.find((i) => i.id === itemId) : undefined;
  const base: Partial<Item> = existing ?? { category: 'pantry', unit: 'pcs', qty: 1, lowThreshold: 0, useStep: 1, ...draft };

  const [name, setName] = useState(base.name ?? '');
  const [brand, setBrand] = useState(base.brand ?? '');
  const [category, setCategory] = useState<Category>(base.category ?? 'pantry');
  const [locationId, setLocationId] = useState(base.locationId ?? '');
  const [unit, setUnit] = useState(base.unit ?? 'pcs');
  const [qty, setQty] = useState<number | undefined>(base.qty ?? 1);
  const [low, setLow] = useState<number | undefined>(base.lowThreshold ?? 0);
  const [step, setStep] = useState<number | undefined>(base.useStep ?? 1);
  const [lifetime, setLifetime] = useState<number | undefined>(base.lifetimeDays);
  const [buffer, setBuffer] = useState<number | undefined>(base.bufferDays);
  const [expiry, setExpiry] = useState(base.expiryDate ?? '');
  const [barcode, setBarcode] = useState(base.barcode ?? '');
  const [store, setStore] = useState(base.defaultStore ?? '');
  const [price, setPrice] = useState<number | undefined>(base.defaultPrice);
  const [notes, setNotes] = useState(base.notes ?? '');
  const [more, setMore] = useState(!!existing);

  const save = () => {
    if (!name.trim()) return;
    const fields = {
      name: name.trim(),
      brand: brand.trim(),
      category,
      locationId,
      unit: unit.trim() || 'pcs',
      lowThreshold: low ?? 0,
      useStep: step && step > 0 ? step : 1,
      lifetimeDays: lifetime ?? '',
      bufferDays: buffer ?? '',
      expiryDate: expiry,
      barcode: barcode.trim(),
      defaultStore: store.trim(),
      defaultPrice: price ?? '',
      notes: notes.trim(),
      imageUrl: base.imageUrl ?? '',
    };
    const ops: Op[] = [];
    if (existing) {
      ops.push({ t: 'upsert', table: 'items', row: { id: existing.id, ...fields } });
      if (qty !== undefined && qty !== existing.qty) ops.push(...adjustItem(existing, qty, { memberId: me?.id }));
      commit(ops);
      toast(`Saved ${fields.name}`);
    } else {
      const id = newId();
      const now = new Date().toISOString();
      ops.push({ t: 'upsert', table: 'items', row: { id, ...fields, qty: qty ?? 0, createdAt: now } });
      if ((qty ?? 0) > 0) {
        // Starting stock counts as the first "bought" so the usage rate has a start point.
        ops.push({ t: 'upsert', table: 'events', row: { id: newId(), itemId: id, type: 'bought', qty: qty ?? 0, memberId: me?.id, at: now } });
      }
      commit(ops);
      toast(`Added ${fields.name}`);
    }
    onClose();
  };

  const archive = () => {
    if (!existing) return;
    commit([{ t: 'upsert', table: 'items', row: { id: existing.id, archived: true } }]);
    toast(`Archived ${existing.name}`, () => commit([{ t: 'upsert', table: 'items', row: { id: existing.id, archived: false } }]));
    onClose();
    navigate('/inventory');
  };

  const remove = () => {
    if (!existing) return;
    if (!confirm(`Delete "${existing.name}" and all its history? Purchases stay in spending.`)) return;
    const ops: Op[] = [{ t: 'delete', table: 'items', id: existing.id }];
    for (const e of tables.events) if (e.itemId === existing.id) ops.push({ t: 'delete', table: 'events', id: e.id });
    for (const s of tables.shopping) if (s.itemId === existing.id) ops.push({ t: 'delete', table: 'shopping', id: s.id });
    commit(ops);
    toast(`Deleted ${existing.name}`);
    onClose();
    navigate('/inventory');
  };

  const addLocation = () => {
    const n = prompt('New location name (e.g. "Pantry shelf")')?.trim();
    if (!n) return;
    const id = newId();
    commit([{ t: 'upsert', table: 'locations', row: { id, name: n } }]);
    setLocationId(id);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={existing ? 'Edit item' : 'Add item'}
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={!name.trim()}>
          {existing ? 'Save changes' : 'Add item'}
        </Button>
      }
    >
      {base.imageUrl && (
        <img src={base.imageUrl} alt="" className="mx-auto mb-3 h-24 w-24 rounded-xl bg-white object-contain" />
      )}
      <Field label="Name">
        <Input autoFocus={!existing} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dishwashing liquid" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Brand">
          <Input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Optional" />
        </Field>
        <Field label="Category">
          <Select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Location">
        <Select
          value={locationId}
          onChange={(e) => (e.target.value === '__new' ? addLocation() : setLocationId(e.target.value))}
        >
          <option value="">Not set</option>
          {tables.locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
          <option value="__new">+ New location…</option>
        </Select>
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label={existing ? 'In stock' : 'Have now'}>
          <NumberInput value={qty} onChange={setQty} min={0} />
        </Field>
        <Field label="Unit">
          <Input list="rumah-units" value={unit} onChange={(e) => setUnit(e.target.value)} />
          <datalist id="rumah-units">
            {UNITS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </Field>
        <Field label="Low at">
          <NumberInput value={low} onChange={setLow} min={0} />
        </Field>
      </div>
      <Field label="Expiry date" hint="For food and anything with a use-by date.">
        <Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
      </Field>

      {!more ? (
        <button type="button" className="mb-2 text-sm font-medium text-accent" onClick={() => setMore(true)}>
          More options (usage, price, barcode)
        </button>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label='"Used" takes' hint={`${unit} per tap`}>
              <NumberInput value={step} onChange={setStep} min={0} />
            </Field>
            <Field label="1 unit lasts about" hint="days (until real data)">
              <NumberInput value={lifetime} onChange={setLifetime} min={0} placeholder="e.g. 30" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Usual price (RM)">
              <NumberInput value={price} onChange={setPrice} min={0} step={0.01} />
            </Field>
            <Field label="Warn me" hint="days before running out">
              <NumberInput value={buffer} onChange={setBuffer} min={0} placeholder="default" />
            </Field>
          </div>
          <Field label="Usual store">
            <StoreInput value={store} onChange={setStore} />
          </Field>
          <Field label="Barcode">
            <Input value={barcode} onChange={(e) => setBarcode(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Notes">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Buy the refill pack" />
          </Field>
        </>
      )}

      {existing && (
        <div className="mt-4 flex gap-2 border-t border-line pt-4">
          <Button variant="outline" size="sm" onClick={archive}>
            <Archive size={15} /> Archive
          </Button>
          <Button variant="danger" size="sm" onClick={remove}>
            <Trash2 size={15} /> Delete
          </Button>
        </div>
      )}
    </Sheet>
  );
}
