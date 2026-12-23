// Recipes and My foods: saved foods you log often, and recipes built from ingredients.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, ChefHat, LayoutGrid, List, Plus, Trash2 } from 'lucide-react';
import { commit } from '@/app/state';
import { commitWithUndo, toast } from '@/components/toast';
import { Badge, Button, Card, cx, Empty, Field, IconButton, Input, NumberInput, Segmented, SectionTitle, Sheet } from '@/components/ui';
import { attachPhotoTo, photoUrl, usePendingPhoto } from '@/lib/photos';
import { PageHeader } from '@/components/Layout';
import type { FoodRef } from '@/lib/food/model';
import { useEnergy } from '@/lib/food/energy';
import { KJ_PER_KCAL } from '@/lib/units';
import { saveFoodOps } from '@/lib/food/ops';
import { itemAsFood } from '@/lib/food/stockSuggest';
import { lineFromIngredient, lineMacros, lineUnits, recipeToFood, setLineUnit, sumRecipe, UNIT_LABELS, type RecipeLine } from '@/lib/food/recipe';
import type { FoodRow } from '@/lib/food/types';
import { newId } from '@/lib/ops';
import { buildSampleRecipes } from '@/lib/seed';
import type { Item } from '@/lib/types';
import { FoodPicker } from './FoodPicker';
import { InventoryPicker } from './InventoryPicker';
import { PhotoButton } from './PhotoSourceSheet';
import { QtyInput, UnitSelect } from './PortionFields';
import { StockMealSheet } from './StockMealSheet';
import { toRef, useFood } from './useFood';

type Tab = 'foods' | 'recipes' | 'stock';
type Editing = { kind: 'food'; row?: FoodRow } | { kind: 'recipe'; row?: FoodRow } | null;

export function FoodLibrary() {
  const nav = useNavigate();
  const { foodRows, myFoods, memberId } = useFood();
  const en = useEnergy();
  const [tab, setTab] = useState<Tab>('foods');
  const [editing, setEditing] = useState<Editing>(null);
  const [eating, setEating] = useState<Item | null>(null);
  const [view, setView] = useRecipeView();
  const grid = tab === 'recipes' && view === 'grid';
  const list = useMemo(
    () => foodRows.filter((f) => (tab === 'recipes' ? !!f.ingredients?.length : !f.ingredients?.length)).sort((a, b) => a.name.localeCompare(b.name)),
    [foodRows, tab],
  );

  // Auto-populate sample Malaysian recipes the first time a household has no recipes yet
  useEffect(() => {
    const hasRecipes = foodRows.some((f) => f.ingredients && f.ingredients.length > 0);
    if (hasRecipes) return;
    try {
      if (localStorage.getItem('rumah.seededRecipes.v1')) return;
      localStorage.setItem('rumah.seededRecipes.v1', '1');
    } catch {
      return;
    }
    const samples = buildSampleRecipes(memberId);
    commit(samples.map((r) => ({ t: 'upsert' as const, table: 'foods' as const, row: { ...r } })));
  }, [foodRows, memberId]);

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
      <SectionTitle action={tab === 'recipes' ? <RecipeViewToggle value={view} onChange={setView} /> : undefined}>{tab === 'recipes' ? 'Recipes' : 'My foods'}</SectionTitle>
      {list.length === 0 ? (
        <Card>
          <Empty
            icon={<BookOpen size={28} />}
            title={tab === 'recipes' ? 'No recipes yet' : 'No saved foods yet'}
            body={tab === 'recipes' ? 'Build a recipe from ingredients once, then log it by name — or start with sample Malaysian recipes.' : 'Foods you log with your own calories are saved here automatically.'}
            action={
              tab === 'recipes' ? (
                <Button
                  variant="soft"
                  onClick={() => {
                    const samples = buildSampleRecipes(memberId);
                    commitWithUndo(
                      samples.map((r) => ({ t: 'upsert' as const, table: 'foods' as const, row: { ...r } })),
                      `Added ${samples.length} sample recipes`,
                    );
                  }}
                >
                  <ChefHat size={16} /> Load sample recipes
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : grid ? (
        <div className="grid grid-cols-2 gap-2.5">
          {list.map((f) => (
            <RecipeTile key={f.id} row={f} onOpen={() => setEditing({ kind: 'recipe', row: f })} />
          ))}
        </div>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {list.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => setEditing({ kind: f.ingredients?.length ? 'recipe' : 'food', row: f })} className="flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-muted">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">{f.name}</p>
                    <p className="truncate text-[13px] text-ink-3 tabular-nums">
                      {f.serving} · P {f.proteinG}g · C {f.carbsG}g · F {f.fatG}g
                    </p>
                  </div>
                  {!f.memberId && <Badge>Shared</Badge>}
                  <span className="shrink-0 whitespace-nowrap text-[15px] font-semibold tabular-nums">{en.fmt(f.kcal)}</span>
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

type RecipeView = 'grid' | 'list';
const VIEW_KEY = 'rumah.view.recipes';

/** List or grid for recipes, remembered on this device. */
function useRecipeView(): [RecipeView, (v: RecipeView) => void] {
  const [v, setV] = useState<RecipeView>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  return [
    v,
    (next) => {
      setV(next);
      try {
        localStorage.setItem(VIEW_KEY, next);
      } catch {
        /* storage blocked: keep it for this session */
      }
    },
  ];
}

const VIEW_OPTIONS = [
  { value: 'grid', label: 'Grid view', icon: LayoutGrid },
  { value: 'list', label: 'List view', icon: List },
] as const;

/** Same icon segmented control as the inventory views, with just Grid and List. */
function RecipeViewToggle({ value, onChange }: { value: RecipeView; onChange: (v: RecipeView) => void }) {
  return (
    <div className="inline-flex shrink-0 rounded-[9px] bg-muted p-0.5" role="group" aria-label="View recipes as">
      {VIEW_OPTIONS.map(({ value: v, label, icon: Icon }) => {
        const active = value === v;
        return (
          <button
            key={v}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={active}
            onClick={() => onChange(v)}
            className={cx(
              'flex h-8 w-9 items-center justify-center rounded-[7px] transition-[background-color,color,box-shadow] active:opacity-60',
              active ? 'bg-surface text-ink shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] dark:bg-[#636366]' : 'text-ink-2',
            )}
          >
            <Icon size={17} strokeWidth={1.75} />
          </button>
        );
      })}
    </div>
  );
}

/** Square photo (or a quiet chef's hat), name and energy per serving. */
function RecipeTile({ row, onOpen }: { row: FoodRow; onOpen: () => void }) {
  const en = useEnergy();
  const pending = usePendingPhoto(row.id);
  const src = pending ?? photoUrl(row.photoUrl, 400);
  return (
    <button type="button" onClick={onOpen} aria-label={`${row.name}, ${en.fmt(row.kcal)} per serving`} className="min-w-0 overflow-hidden rounded-2xl bg-surface text-left active:opacity-60">
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="aspect-square w-full bg-muted object-cover" />
      ) : (
        <span className="flex aspect-square w-full items-center justify-center bg-muted text-ink-3">
          <ChefHat size={40} strokeWidth={1.5} />
        </span>
      )}
      <span className="block px-2.5 pt-2 pb-2.5">
        <span className="line-clamp-2 min-h-[2.5em] text-[15px] leading-[1.25] font-medium break-words">{row.name}</span>
        <span className="mt-1 block truncate text-[13px] text-ink-3 tabular-nums">{en.fmt(row.kcal)} per serving</span>
      </span>
    </button>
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
  const en = useEnergy();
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
        <Field label={en.unit}><NumberInput value={kcal == null ? undefined : en.n(kcal)} onChange={(v) => setKcal(v == null ? undefined : en.kj ? v / KJ_PER_KCAL : v)} min={0} /></Field>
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
  const en = useEnergy();
  const [servings, setServings] = useState<number | undefined>(Number(row?.note?.match(/makes (\d+(?:\.\d+)?) serving/)?.[1]) || 1);
  // Stored lines hold totals; rebuild a per-serving food so the amount and unit stay editable.
  const [lines, setLines] = useState<RecipeLine[]>((row?.ingredients ?? []).map((i) => lineFromIngredient(i, `ing-${slug(i.name)}`)));
  const [adding, setAdding] = useState(false);
  const s = servings && servings > 0 ? servings : 1;
  const total = sumRecipe(lines, s).perServing;

  // Photo: an existing recipe attaches straight away (like a meal); a new one keeps it until saved.
  const live = row ? foodRows.find((f) => f.id === row.id) : undefined;
  const pending = usePendingPhoto(row?.id);
  const [newPhoto, setNewPhoto] = useState<File | null>(null);
  const preview = useMemo(() => (newPhoto ? URL.createObjectURL(newPhoto) : null), [newPhoto]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const img = preview ?? pending ?? photoUrl(live?.photoUrl, 200) ?? null;
  const recipeName = name.trim() || row?.name || 'Recipe';
  const attach = (id: string, file: Blob) =>
    attachPhotoTo({ table: 'foods', field: 'photoUrl', id, name: recipeName, file, maxSide: 800, quality: 0.7 }).catch((e: Error) => toast(`Photo not saved: ${e.message}`));
  function pickPhoto(file: File | undefined) {
    if (!file) return;
    if (row) void attach(row.id, file);
    else setNewPhoto(file);
  }
  function removePhoto() {
    if (row) commitWithUndo([{ t: 'upsert', table: 'foods', row: { id: row.id, photoUrl: '' } }], 'Photo removed');
    else setNewPhoto(null);
  }

  const update = (i: number, fn: (l: RecipeLine) => RecipeLine) => setLines((all) => all.map((x, j) => (j === i ? fn(x) : x)));

  function save() {
    if (!name.trim() || !lines.length) return;
    const food = recipeToFood(row?.key ?? `recipe-${slug(name)}-${newId().slice(0, 4)}`, name.trim(), lines, s);
    const ops = saveFoodOps(food, row ? row.memberId ?? '' : memberId, foodRows);
    commitWithUndo(ops, `Saved ${food.name}`);
    const id = ops[0]?.t === 'upsert' ? (ops[0].row as { id?: string }).id : undefined;
    if (newPhoto && id) void attach(id, newPhoto);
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
      <div className="-mx-4 min-w-0 overflow-x-hidden px-4">
        {/* Photo + name take three of four columns; servings takes the fourth, like the meal sheet. */}
        <div className="mb-3 grid min-w-0 grid-cols-4 items-end gap-2">
          <div className="col-span-3 flex min-w-0 items-end gap-2">
            <PhotoButton src={img} name={name.trim() || 'this recipe'} onPick={pickPhoto} onRemove={removePhoto} />
            <div className="min-w-0 flex-1 [&>label]:mb-0">
              <Field label="Recipe name">
                <Input name="recipe-name" autoComplete="off" enterKeyHint="done" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chicken curry…" />
              </Field>
            </div>
          </div>
          <div className="min-w-0 [&>label]:mb-0">
            <Field label="Servings">
              <NumberInput aria-label="Servings" className="px-2! text-right tabular-nums" value={servings} onChange={setServings} min={1} step={1} />
            </Field>
          </div>
        </div>
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Ingredients</span>
        {lines.length === 0 && <p className="mb-2 text-[15px] text-ink-3">Add what goes into the whole pot.</p>}
        <ul className="mb-2 divide-y divide-line">
          {lines.map((l, i) => {
            const units = lineUnits(l.food);
            const m = lineMacros(l, units);
            const label = l.food.name;
            return (
              <li key={i} className="min-w-0 py-2">
                <div className="flex min-h-11 min-w-0 items-center gap-2">
                  <p className="min-w-0 flex-1 truncate text-[15px] font-medium">{label}</p>
                  <button
                    type="button"
                    aria-label={`Remove ${label}`}
                    className="hit-44 -mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-3 active:opacity-60"
                    onClick={() => setLines((all) => all.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={16} strokeWidth={1.75} />
                  </button>
                </div>
                <div className="grid w-full min-w-0 grid-cols-[72px_minmax(0,1fr)_88px] items-center gap-2">
                  <QtyInput label={`Amount of ${label}`} value={l.qty} max={100000} onChange={(q) => update(i, (x) => ({ ...x, qty: q }))} className="min-w-0" />
                  <UnitSelect
                    label={`Unit of ${label}`}
                    value={l.unit ?? 'serving'}
                    choices={Object.keys(units)}
                    labels={{ ...UNIT_LABELS, serving: l.food.serving && l.food.serving !== '1 serving' ? `serving (${l.food.serving})` : 'serving' }}
                    onChange={(u) => update(i, (x) => setLineUnit(x, u, units))}
                    className="min-w-0"
                  />
                  <span className="min-w-0 truncate text-right text-[15px] font-medium tabular-nums">{en.fmt(m.kcal)}</span>
                </div>
                <p className="mt-1 truncate text-[13px] text-ink-3 tabular-nums">
                  Protein {m.proteinG}g · Carbs {m.carbsG}g · Fat {m.fatG}g
                </p>
              </li>
            );
          })}
        </ul>
        {adding ? (
          <div className="mb-3 rounded-xl bg-muted/50 p-2">
            <FoodPicker
              myFoods={myFoods.filter((f) => !f.ingredients?.length)}
              onPick={(f) => {
                setLines((all) => [...all, { food: f, qty: 1 }]);
                setAdding(false);
              }}
              onPickItem={(item) => {
                setLines((all) => [...all, { food: itemAsFood(item, foodRows), qty: 1 }]);
                setAdding(false);
              }}
            />
            <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
        ) : (
          <Button variant="soft" className="mb-3 w-full" onClick={() => setAdding(true)}>
            <Plus size={16} /> Add ingredient
          </Button>
        )}
        {lines.length > 0 && (
          <div className="rounded-xl bg-muted p-3 text-[15px]" aria-live="polite">
            <p className="font-semibold tabular-nums">Per serving: {en.fmt(total.kcal)}</p>
            <p className="text-ink-2 tabular-nums">
              Protein {total.proteinG}g · Carbs {total.carbsG}g · Fat {total.fatG}g
            </p>
          </div>
        )}
      </div>
    </Sheet>
  );
}
