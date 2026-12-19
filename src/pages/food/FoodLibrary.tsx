// Recipes and My foods: saved foods you log often, and recipes built from ingredients.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, Plus, Trash2 } from 'lucide-react';
import { commitWithUndo } from '@/components/toast';
import { Badge, Button, Card, Empty, Field, IconButton, Input, NumberInput, Segmented, SectionTitle, Sheet } from '@/components/ui';
import { PageHeader } from '@/components/Layout';
import { decimalInputProps, parseDecimal } from '@/lib/decimal';
import { MEAL_TYPES, type FoodRef, type MealType } from '@/lib/food/model';
import { draftsToOps, saveFoodOps } from '@/lib/food/ops';
import { draftsStockOps, itemComponent, portionWord } from '@/lib/food/inventoryParts';
import { builderToDraft, componentToPart } from '@/lib/food/mealBuilder';
import { recipeToFood, sumRecipe, type RecipeLine } from '@/lib/food/recipe';
import type { FoodRow } from '@/lib/food/types';
import { newId } from '@/lib/ops';
import type { Item } from '@/lib/types';
import { FoodPicker } from './FoodPicker';
import { InventoryPicker } from './InventoryPicker';
import { mealTypeAt } from './ReviewSheet';
import { toRef, useFood } from './useFood';

type Tab = 'foods' | 'recipes' | 'stock';
type Editing = { kind: 'food'; row?: FoodRow } | { kind: 'recipe'; row?: FoodRow } | null;

export function FoodLibrary() {
  const nav = useNavigate();
  const { foodRows, myFoods, memberId } = useFood();
  const [tab, setTab] = useState<Tab>('foods');
  const [editing, setEditing] = useState<Editing>(null);
  const [eating, setEating] = useState<Item | null>(null);
  const list = useMemo(
    () => foodRows.filter((f) => (tab === 'recipes' ? !!f.ingredients?.length : !f.ingredients?.length)).sort((a, b) => a.name.localeCompare(b.name)),
    [foodRows, tab],
  );

  return (
    <>
      <PageHeader
        title="Recipes & my foods"
        actions={
          <IconButton label="Back to Food" onClick={() => nav('/food')}>
            <ArrowLeft size={20} />
          </IconButton>
        }
      />
      <Segmented
        aria-label="Library"
        value={tab}
        onChange={setTab}
        options={[{ value: 'foods', label: 'My foods' }, { value: 'recipes', label: 'Recipes' }, { value: 'stock', label: 'Inventory' }]}
      />
      {tab === 'stock' ? (
        <>
          <SectionTitle>From inventory</SectionTitle>
          <Card>
            <div className="px-4 py-1">
              <InventoryPicker onPick={setEating} />
            </div>
          </Card>
          <p className="mt-2 px-1 text-[13px] text-ink-3">Tap an item to log it as a meal. The portions come off your stock.</p>
        </>
      ) : (
      <>
      <Button variant="primary" className="mt-3 w-full" onClick={() => setEditing({ kind: tab === 'recipes' ? 'recipe' : 'food' })}>
        <Plus size={16} /> {tab === 'recipes' ? 'New recipe' : 'New food'}
      </Button>
      <SectionTitle>{tab === 'recipes' ? 'Recipes' : 'My foods'}</SectionTitle>
      {list.length === 0 ? (
        <Card>
          <Empty
            icon={<BookOpen size={28} />}
            title={tab === 'recipes' ? 'No recipes yet' : 'No saved foods yet'}
            body={tab === 'recipes' ? 'Build a recipe from ingredients once, then log it by name.' : 'Foods you log with your own calories are saved here automatically.'}
          />
        </Card>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {list.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => setEditing({ kind: f.ingredients?.length ? 'recipe' : 'food', row: f })} className="flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-muted">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">{f.name}</p>
                    <p className="truncate text-xs text-ink-3 tabular-nums">
                      {f.serving} · P {f.proteinG}g · C {f.carbsG}g · F {f.fatG}g
                    </p>
                  </div>
                  {!f.memberId && <Badge>Shared</Badge>}
                  <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums">{f.kcal} kcal</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      </>
      )}
      {eating && <StockMealSheet item={eating} onClose={() => setEating(null)} />}
      {editing?.kind === 'food' && <FoodEditor row={editing.row} memberId={memberId} foodRows={foodRows} onClose={() => setEditing(null)} />}
      {editing?.kind === 'recipe' && <RecipeEditor row={editing.row} memberId={memberId} foodRows={foodRows} myFoods={myFoods} onClose={() => setEditing(null)} />}
    </>
  );
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'food';
}

/** Log portions of one inventory item as a meal; the portions come off stock (with undo). */
function StockMealSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const { tables, memberId } = useFood();
  const [qtyText, setQtyText] = useState('1');
  const [mealType, setMealType] = useState<MealType>(() => mealTypeAt(Date.now()));
  const qty = parseDecimal(qtyText);
  const ok = qty != null && qty > 0;
  const comp = itemComponent(item, tables.foods, ok ? qty : 1);
  const word = portionWord(item);

  function log() {
    if (!ok) return;
    const part = { ...componentToPart(comp), itemId: item.id };
    const draft = builderToDraft(item.name, [part], { ts: Date.now(), mealType });
    const stock = draftsStockOps([draft], tables.items, { memberId });
    commitWithUndo(
      [...draftsToOps(stock.drafts, { memberId, source: 'text', transcript: item.name }), ...stock.ops],
      `Logged ${item.name}${comp.kcal != null ? ` \u00b7 ${comp.kcal} kcal` : ''}${stock.used ? '. Stock updated.' : ''}`,
    );
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Log from stock"
      footer={
        <Button variant="primary" className="w-full tabular-nums" disabled={!ok} onClick={log}>
          Log meal{comp.kcal != null ? ` \u00b7 ${comp.kcal} kcal` : ''}
        </Button>
      }
    >
      <p className="mb-3 truncate text-[17px] font-semibold">{item.name}</p>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-end gap-2">
        <Field label={`How many (${word})`}>
          <Input {...decimalInputProps} name="portions" className="text-right tabular-nums" value={qtyText} onChange={(e) => setQtyText(e.target.value)} />
        </Field>
        <div className="mb-3 flex h-11 items-center justify-end rounded-xl bg-muted px-3 tabular-nums">
          <span className="text-[17px] font-medium">{comp.kcal ?? '\u2013'}</span>
          <span className="ml-1 text-[13px] text-ink-3">kcal</span>
        </div>
      </div>
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Meal</span>
        <Segmented aria-label="Meal" value={mealType} onChange={setMealType} options={MEAL_TYPES.map((t) => ({ value: t, label: t }))} />
      </div>
      <p className="px-1 text-[13px] text-ink-3">Takes {ok ? qty : 1} {word} from your stock.</p>
    </Sheet>
  );
}

function DeleteBtn({ row, onDone }: { row?: FoodRow; onDone: () => void }) {
  if (!row) return null;
  return (
    <Button
      variant="danger"
      aria-label={`Delete ${row.name}`}
      onClick={() => {
        commitWithUndo([{ t: 'delete', table: 'foods', id: row.id }], `Deleted ${row.name}`);
        onDone();
      }}
    >
      <Trash2 size={16} />
    </Button>
  );
}

function FoodEditor({ row, memberId, foodRows, onClose }: { row?: FoodRow; memberId: string; foodRows: FoodRow[]; onClose: () => void }) {
  const [name, setName] = useState(row?.name ?? '');
  const [serving, setServing] = useState(row?.serving ?? '1 serving');
  const [kcal, setKcal] = useState<number | undefined>(row?.kcal);
  const [p, setP] = useState<number | undefined>(row?.proteinG);
  const [c, setC] = useState<number | undefined>(row?.carbsG);
  const [f, setF] = useState<number | undefined>(row?.fatG);
  const [aliases, setAliases] = useState((row?.aliases ?? []).join(', '));
  const [shared, setShared] = useState<'me' | 'all'>(row && !row.memberId ? 'all' : 'me');

  function save() {
    if (!name.trim() || kcal == null) return;
    const k = Math.round(kcal);
    const food: FoodRef = {
      ...(row ? toRef(row) : {}),
      key: row?.key ?? `my-${slug(name)}-${newId().slice(0, 4)}`,
      name: name.trim(),
      aliases: aliases.split(',').map((a) => a.trim().toLowerCase()).filter(Boolean),
      serving: serving.trim() || '1 serving',
      kcal: k, proteinG: p ?? 0, carbsG: c ?? 0, fatG: f ?? 0,
      kcalLow: Math.round(k * 0.9), kcalHigh: Math.round(k * 1.1),
      mine: true,
    };
    const owner = shared === 'all' ? '' : memberId;
    const ops = saveFoodOps(food, owner, foodRows);
    // Keep the same row when only the sharing changed.
    if (row && ops[0]?.t === 'upsert') ops[0] = { ...ops[0], row: { ...ops[0].row, id: row.id, memberId: owner } };
    commitWithUndo(ops, `Saved ${food.name}`);
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={row ? 'Edit food' : 'New food'}
      footer={
        <div className="flex gap-2">
          <DeleteBtn row={row} onDone={onClose} />
          <Button variant="primary" className="flex-1" disabled={!name.trim() || kcal == null} onClick={save}>Save</Button>
        </div>
      }
    >
      <Field label="Name">
        <Input name="food-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mum’s fried rice…" />
      </Field>
      <Field label="Serving">
        <Input name="serving" autoComplete="off" value={serving} onChange={(e) => setServing(e.target.value)} placeholder="1 plate…" />
      </Field>
      <div className="grid grid-cols-4 gap-2">
        <Field label="kcal"><NumberInput value={kcal} onChange={setKcal} min={0} /></Field>
        <Field label="Protein g"><NumberInput value={p} onChange={setP} min={0} /></Field>
        <Field label="Carbs g"><NumberInput value={c} onChange={setC} min={0} /></Field>
        <Field label="Fat g"><NumberInput value={f} onChange={setF} min={0} /></Field>
      </div>
      <Field label="Other names (optional)" hint="Separate with commas. Helps quick log find it, e.g. nasi goreng mak">
        <Input name="aliases" autoComplete="off" value={aliases} onChange={(e) => setAliases(e.target.value)} />
      </Field>
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Who can use it</span>
        <Segmented aria-label="Who can use it" value={shared} onChange={setShared} options={[{ value: 'me', label: 'Just me' }, { value: 'all', label: 'Whole household' }]} />
      </div>
    </Sheet>
  );
}

function RecipeEditor({ row, memberId, foodRows, myFoods, onClose }: { row?: FoodRow; memberId: string; foodRows: FoodRow[]; myFoods: FoodRef[]; onClose: () => void }) {
  const [name, setName] = useState(row?.name ?? '');
  const [servings, setServings] = useState<number | undefined>(Number(row?.note?.match(/makes (\d+(?:\.\d+)?) serving/)?.[1]) || 1);
  // Stored lines hold totals; rebuild a per-serving food so the amount stays editable.
  const [lines, setLines] = useState<RecipeLine[]>(
    (row?.ingredients ?? []).map((i) => {
      const q = i.qty > 0 ? i.qty : 1;
      const per = (v: number) => Math.round((v / q) * 10) / 10;
      return {
        qty: q,
        food: { key: `ing-${slug(i.name)}`, name: i.name, aliases: [], serving: i.serving, kcal: per(i.kcal), proteinG: per(i.proteinG), carbsG: per(i.carbsG), fatG: per(i.fatG), kcalLow: per(i.kcal), kcalHigh: per(i.kcal) },
      };
    }),
  );
  const [adding, setAdding] = useState(false);
  const s = servings && servings > 0 ? servings : 1;
  const total = sumRecipe(lines, s).perServing;

  function save() {
    if (!name.trim() || !lines.length) return;
    const food = recipeToFood(row?.key ?? `recipe-${slug(name)}-${newId().slice(0, 4)}`, name.trim(), lines, s);
    commitWithUndo(saveFoodOps(food, row ? row.memberId ?? '' : memberId, foodRows), `Saved ${food.name}`);
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={row ? 'Edit recipe' : 'New recipe'}
      footer={
        <div className="flex gap-2">
          <DeleteBtn row={row} onDone={onClose} />
          <Button variant="primary" className="flex-1" disabled={!name.trim() || !lines.length} onClick={save}>Save recipe</Button>
        </div>
      }
    >
      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-2">
          <Field label="Recipe name"><Input name="recipe-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chicken curry…" /></Field>
        </div>
        <Field label="Servings"><NumberInput value={servings} onChange={setServings} min={1} step={1} /></Field>
      </div>
      <span className="mb-1 block text-[13px] font-medium text-ink-2">Ingredients</span>
      {lines.length === 0 && <p className="mb-2 text-sm text-ink-3">Add what goes into the whole pot.</p>}
      <ul className="mb-2 divide-y divide-line overflow-hidden rounded-xl bg-muted">
        {lines.map((l, i) => (
          <li key={i} className="flex items-center gap-2 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{l.food.name}</p>
              <p className="text-xs text-ink-3 tabular-nums">{Math.round(l.food.kcal * l.qty)} kcal</p>
            </div>
            <div className="w-20">
              <NumberInput aria-label={`Amount of ${l.food.name}`} className="tabular-nums" value={l.qty} min={0} step={0.5} onChange={(q) => setLines((all) => all.map((x, j) => (j === i ? { ...x, qty: q ?? 0 } : x)))} />
            </div>
            <span className="w-14 truncate text-xs text-ink-3">× {l.food.serving}</span>
            <button type="button" aria-label={`Remove ${l.food.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-muted" onClick={() => setLines((all) => all.filter((_, j) => j !== i))}>
              <Trash2 size={15} />
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="mb-3 rounded-xl bg-muted/50 p-2">
          <FoodPicker
            myFoods={myFoods.filter((f) => !f.ingredients?.length)}
            onPick={(f) => {
              setLines((all) => [...all, { food: f, qty: 1 }]);
              setAdding(false);
            }}
          />
          <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => setAdding(false)}>Cancel</Button>
        </div>
      ) : (
        <Button variant="outline" className="mb-3 w-full" onClick={() => setAdding(true)}>
          <Plus size={16} /> Add ingredient
        </Button>
      )}
      {lines.length > 0 && (
        <div className="rounded-xl bg-muted p-3 text-sm">
          <p className="font-semibold">Per serving: {total.kcal} kcal</p>
          <p className="text-ink-2">
            Protein {total.proteinG}g · Carbs {total.carbsG}g · Fat {total.fatG}g
          </p>
        </div>
      )}
    </Sheet>
  );
}
