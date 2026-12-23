// Food home: today's calories, meals by type, quick log (type / voice), add by search, barcode or photo.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, Camera, ChevronLeft, ChevronRight, Flame, Lightbulb, Mic, ScanBarcode, Search, SendHorizontal, SlidersHorizontal, UtensilsCrossed } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Badge, Button, Card, Chip, Empty, IconButton, ProgressBar, SectionTitle, cx } from '@/components/ui';
import { MEAL_TYPES } from '@/lib/food/model';
import { useEnergy } from '@/lib/food/energy';
import { parseQuickLog } from '@/lib/food/parser';
import { insights, mealStreak, nutritionOnDay, topFoods } from '@/lib/food/stats';
import { addDays, dayHeading, dayKey, timeLabel } from '@/lib/food/time';
import type { Meal } from '@/lib/food/types';
import { BarcodeSheet, PhotoSheet, RecipeSheet, SearchSheet } from './AddSheets';
import { CalorieTrend, WeightCard } from './FoodCharts';
import { MealSheet } from './MealSheet';
import { ConfidenceBadge, ReviewSheet, type ReviewState } from './ReviewSheet';
import { TZ, useFood } from './useFood';
import { burnedKcalFrom } from '@/lib/me/burned';
import { useHoldToTalk } from './useHoldToTalk';
import { RecordingOverlay, VoiceSheet } from './VoiceLog';
import { takeFabPhoto } from './fabPhoto';
import { remoteConfig, useApp } from '@/app/state';
import { whisperHint } from '@/lib/voice';
import { setPendingReview, usePendingReview } from './pendingReview';
import { builderToDraft } from '@/lib/food/mealBuilder';
import { cameFromReceipt, draftsToOps, mealPrices } from '@/lib/food/ops';
import { formatSen } from '@/lib/price';
import { draftsStockOps } from '@/lib/food/inventoryParts';
import { commitWithUndo, toast } from '@/components/toast';
import { MealBuilder } from './MealBuilder';
import { useMealBuilder } from './useMealBuilder';
import { mealTypeAt } from './ReviewSheet';
import { attachPhotoTo, photoUrl, usePendingPhoto } from '@/lib/photos';
import { inventoryPhotoForMeal } from '@/lib/food/stockMeals';
import { SHORTCUT_REVIEW_LABEL } from '@/lib/shareShortcut';
import { PhotoSourceSheet } from './PhotoSourceSheet';
import { ArrangeButton, ArrangeSheet, Slot } from '@/components/Arrange';
import { toggleHidden, useSectionLayout } from '@/lib/order';

type Adder = 'search' | 'barcode' | 'photo' | 'recipe' | null;

// Sections people can reorder / hide from the Arrange sheet (saved per device + member).
const FOOD_SECTIONS = ['calories', 'quicklog', 'meals', 'tips', 'trend', 'weight', 'history'] as const;
type FoodSection = (typeof FOOD_SECTIONS)[number];
const FOOD_SECTION_LABELS: Record<FoodSection, string> = {
  calories: 'Calories today',
  quicklog: 'Quick log',
  meals: 'Meals',
  tips: 'Tips',
  trend: 'Calorie trend',
  weight: 'Weight',
  history: 'History',
};

export function FoodHome() {
  const nav = useNavigate();
  const { tables, config, me, memberId, meals, weights, foodRows, myFoods, profile, targets, todayKey } = useFood();
  const en = useEnergy();
  const [day, setDay] = useState(todayKey);
  const [text, setText] = useState('');
  const [review, setReview] = useState<ReviewState | null>(null);
  const [adder, setAdder] = useState<Adder>(null);
  const [editing, setEditing] = useState<{ meal: Meal; photo?: File } | null>(null);
  const [historyDays, setHistoryDays] = useState(7);
  const [voiceMode, setVoiceMode] = useState<'voice' | 'type' | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [arrange, setArrange] = useState(false);
  const [layout, saveLayout] = useSectionLayout<FoodSection>(`rumah.layout.food.${memberId}`, FOOD_SECTIONS);
  // A photo scan that finished in the background: show it here.
  const pending = usePendingReview();
  // The round camera button (Layout) opens the scanner via ?scan=1; its long-press menu uses ?add=…
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const add = params.get('scan') === '1' ? 'scan' : params.get('add');
    if (!add) return;
    setParams({}, { replace: true });
    if (add === 'scan' || add === 'photo') {
      setPhotoFile(add === 'photo' ? takeFabPhoto() : null);
      setVoiceMode(null);
      setAdder('photo');
    } else if (add === 'barcode' || add === 'recipe') {
      setVoiceMode(null);
      setAdder(add);
    } else if (add === 'voice' || add === 'type') {
      setAdder(null);
      setVoiceMode(add);
    }
  }, [params, setParams]);
  useEffect(() => {
    if (!pending) return;
    setAdder(null);
    setReview(pending);
    setPendingReview(null);
  }, [pending]);

  // Hold-to-talk: live words while holding, Whisper on release, then edit and Log (never auto-logs).
  const hint = useMemo(() => whisperHint(myFoods.map((f) => f.name)), [myFoods]);
  const voice = useHoldToTalk({
    lang: profile?.voiceLang,
    cfg: remoteConfig(),
    hint,
    onFinish: () => setVoiceMode((m) => m ?? 'voice'),
  });
  function logVoice(t: string) {
    setVoiceMode(null);
    voice.reset();
    submit(t, 'voice');
  }

  function dayNow() {
    return day === todayKey ? Date.now() : Date.now() - (Date.parse(todayKey) - Date.parse(day));
  }

  function submit(raw = text, source: 'text' | 'voice' = 'text') {
    const t = raw.trim();
    if (!t) return;
    const now = dayNow();
    const drafts = parseQuickLog(t, { now, tz: TZ, customFoods: myFoods });
    setReview({ drafts, source, transcript: t });
    setText('');
  }

  // Typed meal title -> parts with portions and calories (local first, then AI).
  const builder = useMealBuilder(text, myFoods);
  const quickDrafts = useMemo(
    () => (builder.rawTitle.trim() ? parseQuickLog(text, { now: Date.now(), tz: TZ, customFoods: myFoods }) : []),
    [text, builder.rawTitle, myFoods],
  );
  // Spends that aren't food (petrol rm50) or "bought" items keep the old review flow.
  const notAMeal = quickDrafts.some((d) => (!d.meal && d.expense && d.expense.category !== 'Food & Drinks') || (d.meal && !d.meal.eaten));
  const showBuilder = !notAMeal && builder.rawTitle.trim().length >= 2 && builder.parts.length > 0;
  function builtDraft() {
    const now = dayNow();
    const hint = parseQuickLog(text, { now, tz: TZ, customFoods: myFoods }).find((d) => d.meal);
    const ts = hint?.ts ?? now;
    return builderToDraft(builder.rawTitle, builder.parts, { ts, mealType: hint?.meal?.mealType ?? mealTypeAt(ts), priceSen: builder.priceSen });
  }
  function logBuilt() {
    const built = builtDraft();
    const stock = draftsStockOps([built], tables.items, { memberId });
    const d = stock.drafts[0] ?? built;
    const kcal = d.meal?.kcal;
    commitWithUndo(
      [...draftsToOps([d], { memberId, source: 'text', transcript: text.trim() }), ...stock.ops],
      `Logged ${d.item}${kcal != null ? ` · ${en.fmt(kcal)}` : ''}${stock.used ? '. Stock updated.' : ''}`,
    );
    setText('');
    builder.clear();
  }
  function reviewBuilt() {
    setReview({ drafts: [builtDraft()], source: 'text', transcript: text.trim() });
    setText('');
    builder.clear();
  }
  const send = () => (showBuilder ? logBuilt() : submit());
  function openReview(r: ReviewState) {
    setAdder(null);
    setReview(r);
  }

  const n = useMemo(() => nutritionOnDay(meals, day, TZ), [meals, day]);
  const dayMeals = useMemo(() => meals.filter((m) => dayKey(m.ts, TZ) === day), [meals, day]);
  const streak = useMemo(() => mealStreak(meals, todayKey, TZ), [meals, todayKey]);
  const myExpenses = useMemo(() => tables.expenses.filter((e) => e.memberId === memberId), [tables.expenses, memberId]);
  const tips = useMemo(() => insights(myExpenses, meals, todayKey, TZ, targets.kcal), [myExpenses, meals, todayKey, targets.kcal]);
  const favourites = useMemo(() => topFoods(meals.filter((m) => m.ts > Date.now() - 30 * 86400000), 5), [meals]);

  // What each meal cost: its own receipt price, else its linked spend.
  const prices = useMemo(() => mealPrices(meals, tables.expenses), [meals, tables.expenses]);
  const history = useMemo(() => {
    const out: { key: string; meals: Meal[]; kcal: number; spent: number }[] = [];
    for (let i = 0; i < historyDays; i++) {
      const k = addDays(todayKey, -i);
      const list = meals.filter((m) => dayKey(m.ts, TZ) === k).sort((a, b) => b.ts - a.ts);
      if (list.length) out.push({ key: k, meals: list, kcal: list.reduce((s, m) => s + (m.kcal ?? 0), 0), spent: list.reduce((s, m) => s + (prices.get(m.id) ?? 0), 0) });
    }
    return out;
  }, [meals, todayKey, historyDays, prices]);

  const burned = useMemo(() => burnedKcalFrom(tables, memberId, day), [tables, memberId, day]);
  const left = targets.kcal + burned - n.kcal;

  const spentOn = (list: Meal[]) => list.reduce((s, m) => s + (prices.get(m.id) ?? 0), 0);
  const daySpent = spentOn(dayMeals);
  const keepPhotos = profile?.keepMealPhotos !== false;
  const canAi = !!remoteConfig() && config.hasGemini !== false;
  const rowProps = (m: Meal) => {
    const invitePhoto = keepPhotos && !m.photoUrl && cameFromReceipt(m);
    return {
      price: prices.get(m.id),
      invitePhoto,
      onClick: () => setEditing({ meal: m }),
      // A receipt meal's first photo opens it, offering to update its calories from the photo.
      onPhotoAdded: invitePhoto && canAi ? (photo: File) => setEditing({ meal: m, photo }) : undefined,
    };
  };

  return (
    <>
      <PageHeader
        title="Food"
        subtitle={me?.name ? `For ${me.name}` : undefined}
        main
        actions={
          <>
            <IconButton label="Recipes and my foods" onClick={() => nav('/food/library')}>
              <BookOpen size={20} />
            </IconButton>
            <IconButton label="Food settings" onClick={() => nav('/food/settings')}>
              <SlidersHorizontal size={20} />
            </IconButton>
          </>
        }
        sort={<ArrangeButton onClick={() => setArrange(true)} />}
      />

      {/* Day navigation */}
      <div className="mb-3 flex items-center gap-2">
        <IconButton label="Previous day" onClick={() => setDay(addDays(day, -1))}>
          <ChevronLeft size={20} />
        </IconButton>
        <p className="flex-1 text-center text-[15px] font-medium">{dayHeading(day, todayKey)}</p>
        {day !== todayKey && (
          <Chip onClick={() => setDay(todayKey)} active>
            Today
          </Chip>
        )}
        <IconButton label="Next day" disabled={day >= todayKey} onClick={() => setDay(addDays(day, 1))}>
          <ChevronRight size={20} />
        </IconButton>
      </div>

      <div className="flex flex-col">
      <Slot layout={layout} k="calories">
      {/* Calories */}
      <Card className="p-4">
        <div className="flex items-center gap-4">
          <Ring value={n.kcal} target={targets.kcal} />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-[15px] text-ink-2 tabular-nums">
              {left >= 0 ? (
                <>
                  <span className="font-semibold text-ink">{en.s(left)}</span> {en.unit} left
                </>
              ) : (
                <>
                  <span className="font-semibold text-danger">{en.s(-left)}</span> {en.unit} over
                </>
              )}
              <span className="text-ink-3"> of {en.s(targets.kcal)}{burned > 0 ? ` + ${en.s(burned)} burned` : ''}</span>
            </p>
            <Macro label="Protein" v={n.proteinG} t={targets.protein} />
            <Macro label="Carbs" v={n.carbsG} t={targets.carbs} />
            <Macro label="Fat" v={n.fatG} t={targets.fat} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {streak > 0 && (
            <Badge tone="accent">
              <Flame size={12} /> {streak}-day streak
            </Badge>
          )}
          {n.mealsWithoutKcal > 0 && <Badge tone="warn">{n.mealsWithoutKcal} without calories</Badge>}
        </div>
      </Card>
      </Slot>

      <Slot layout={layout} k="quicklog">
      {/* Quick log */}
      <Card className="mt-3 p-3">
        <div className="flex items-center gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            placeholder="e.g. nasi ayam madu, teh tarik 2.50…"
            className="h-11 min-w-0 flex-1 rounded-xl bg-muted px-3 text-base outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-accent/40"
            aria-label="Quick log"
            name="quick-log"
            autoComplete="off"
            enterKeyHint="send"
          />
          {voice.supported && (
            <button
              type="button"
              {...voice.bind}
              aria-label="Hold to talk"
              title="Hold to talk"
              className={cx(
                'hit-44 relative inline-flex h-10 w-10 shrink-0 select-none items-center justify-center rounded-full text-accent transition-transform [-webkit-touch-callout:none]',
                voice.phase === 'recording' && !voiceMode && (voice.cancelArmed ? 'bg-danger text-white' : 'scale-110 bg-accent text-accent-ink'),
              )}
            >
              {voice.phase === 'recording' && !voiceMode && !voice.cancelArmed && (
                <span aria-hidden="true" className="absolute inset-0 animate-ping rounded-full bg-accent/40 motion-reduce:animate-none" />
              )}
              <Mic size={20} className="relative" />
            </button>
          )}
          <IconButton label="Log it" onClick={send} disabled={!text.trim()} className="text-accent">
            <SendHorizontal size={20} />
          </IconButton>
        </div>
        {voice.hint && !voiceMode && <p role="status" className="mt-2 text-[13px] font-medium text-accent">{voice.hint} — press and hold the mic while you speak.</p>}
        {voice.error && !voiceMode && <p role="alert" className="mt-2 text-[13px] text-warn">{voice.error}</p>}
        {showBuilder && <MealBuilder b={builder} myFoods={myFoods} onLog={logBuilt} onReview={reviewBuilt} />}
        <p className="mt-2 text-[13px] text-ink-3">
          Type a meal like “nasi ayam madu” to see its parts and calories, or hold the mic and say what you ate or bought. Prices become spends.
        </p>
        {/* Photo scan lives on the round camera button, so it isn't repeated here. */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button variant="soft" onClick={() => setAdder('search')}>
            <Search size={16} /> Search
          </Button>
          <Button variant="soft" onClick={() => setAdder('barcode')}>
            <ScanBarcode size={16} /> Barcode
          </Button>
        </div>
        {favourites.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {favourites.map((f) => (
              <Chip key={f.name} onClick={() => submit(f.name)} className="max-w-full">
                <span className="truncate">+ {f.name}</span>
              </Chip>
            ))}
          </div>
        )}
      </Card>
      </Slot>

      <Slot layout={layout} k="meals">
      {/* Meals for the day */}
      <SectionTitle action={daySpent > 0 ? <span className="pb-0.5 text-[15px] text-ink-3 tabular-nums">{formatSen(daySpent)} spent</span> : undefined}>Meals</SectionTitle>
      {dayMeals.length === 0 ? (
        <Card>
          <Empty icon={<UtensilsCrossed size={28} />} title="Nothing logged yet" body={day === todayKey ? 'Log your first meal above.' : 'No meals on this day.'} />
        </Card>
      ) : (
        <div className="space-y-3">
          {MEAL_TYPES.map((type) => {
            const list = dayMeals.filter((m) => m.mealType === type);
            if (!list.length) return null;
            return (
              <Card key={type}>
                <div className="flex items-center justify-between px-4 pt-3 text-[13px] font-semibold text-ink-2">
                  <span>{type}</span>
                  <span className="tabular-nums">{en.fmt(list.reduce((s, m) => s + (m.kcal ?? 0), 0))}</span>
                </div>
                <ul className="divide-y divide-line [--sep-inset:68px]">
                  {list.map((m) => (
                    <MealItem key={m.id} m={m} {...rowProps(m)} />
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>
      )}
      </Slot>

      <Slot layout={layout} k="tips">
      {tips.length > 0 && (
        <Card className="mt-3 space-y-1.5 p-4">
          {tips.map((t, i) => (
            <p key={i} className="flex gap-2 text-[15px] text-ink-2">
              <Lightbulb size={15} className="mt-0.5 shrink-0 text-accent" /> {t}
            </p>
          ))}
        </Card>
      )}
      </Slot>

      <Slot layout={layout} k="trend">
      <SectionTitle>Calories</SectionTitle>
      <CalorieTrend meals={meals} todayKey={todayKey} target={targets.kcal} />
      </Slot>

      <Slot layout={layout} k="weight">
      <SectionTitle>Weight</SectionTitle>
      <WeightCard weights={weights} memberId={memberId} profile={profile} />
      </Slot>

      <Slot layout={layout} k="history">
      <SectionTitle>History</SectionTitle>
      {history.length === 0 ? (
        <Card>
          <Empty title="No meals in this period" />
        </Card>
      ) : (
        <div className="space-y-3">
          {history.map((h) => (
            <Card key={h.key}>
              <button type="button" onClick={() => setDay(h.key)} className="flex w-full items-center justify-between px-4 pt-3 text-[13px] font-semibold text-ink-2">
                <span>{dayHeading(h.key, todayKey)}</span>
                <span className="tabular-nums">{h.spent > 0 ? formatSen(h.spent) + ' · ' : ''}{en.fmt(h.kcal)}</span>
              </button>
              <ul className="divide-y divide-line [--sep-inset:68px]">
                {h.meals.map((m) => (
                  <MealItem key={m.id} m={m} showType {...rowProps(m)} />
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      {historyDays < 60 && (
        <Button variant="ghost" className="mt-2 w-full" onClick={() => setHistoryDays((d) => (d < 30 ? 30 : 60))}>
          Show older days
        </Button>
      )}
      </Slot>
      </div>

      {arrange && (
        <ArrangeSheet
          title="Arrange Food"
          entries={FOOD_SECTIONS.map((k) => ({ key: k, label: FOOD_SECTION_LABELS[k] }))}
          order={layout.order}
          hidden={layout.hidden}
          onReorder={(ids) => saveLayout((l) => ({ ...l, order: ids as FoodSection[] }))}
          onToggle={(k) => saveLayout((l) => toggleHidden(l, k as FoodSection))}
          onReset={() => saveLayout(() => ({ order: [...FOOD_SECTIONS], hidden: [] }))}
          onClose={() => setArrange(false)}
        />
      )}

      {review && <ReviewSheet state={review} memberId={memberId} myFoods={myFoods} foodRows={foodRows} onClose={() => setReview(null)} />}
      {adder === 'search' && <SearchSheet onClose={() => setAdder(null)} onReview={openReview} myFoods={myFoods} />}
      {adder === 'recipe' && <RecipeSheet onClose={() => setAdder(null)} onReview={openReview} myFoods={myFoods} memberId={memberId} />}
      {adder === 'barcode' && <BarcodeSheet onClose={() => setAdder(null)} onReview={openReview} myFoods={myFoods} memberId={memberId} foodRows={foodRows} />}
      {adder === 'photo' && <PhotoSheet onClose={() => { setAdder(null); setPhotoFile(null); }} onReview={openReview} myFoods={myFoods} initialFile={photoFile} />}
      {voiceMode && (
        <VoiceSheet
          voice={voice}
          mode={voiceMode}
          onClose={() => { setVoiceMode(null); voice.reset(); }}
          onLog={logVoice}
        />
      )}
      {!voiceMode && <RecordingOverlay voice={voice} />}
      {editing && <MealSheet key={editing.meal.id} meal={editing.meal} photo={editing.photo} onClose={() => setEditing(null)} />}
    </>
  );
}

function MealItem({ m, onClick, showType, price, invitePhoto, onPhotoAdded }: {
  m: Meal;
  onClick: () => void;
  showType?: boolean;
  /** What the meal cost in sen (its receipt line or linked spend). */
  price?: number;
  /** A receipt meal without a photo: the photo slot is tinted to ask for one. */
  invitePhoto?: boolean;
  /** Called with the photo just added (e.g. to offer macros from it). */
  onPhotoAdded?: (file: File) => void;
}) {
  const en = useEnergy();
  const { tables } = useApp();
  const qty = m.components?.length
    ? `${m.components.length} foods`
    : m.unit && m.unit !== 'serving' ? `${m.quantity} ${m.unit}` : m.quantity !== 1 ? `${m.quantity} × ${m.servingLabel}` : m.servingLabel;
  const local = usePendingPhoto(m.id);
  const rawPhoto = inventoryPhotoForMeal(m, tables.items);
  const img = local ?? photoUrl(rawPhoto, 96);
  const [asking, setAsking] = useState(false);
  function attach(file: File) {
    void attachPhotoTo({ table: 'meals', field: 'photoUrl', id: m.id, name: m.foodName || 'Meal', file }).catch((e: Error) => toast(`Photo not saved: ${e.message}`));
    onPhotoAdded?.(file);
  }
  // The photo slot sits beside the row button (never inside it), so adding a photo never opens the meal.
  return (
    <li className="flex min-w-0 items-center gap-3 pl-4">
      {img ? (
        <button type="button" onClick={onClick} aria-label={`Open ${m.foodName}`} tabIndex={-1} className="shrink-0 active:opacity-60">
          <img src={img} alt="" width={40} height={40} loading="lazy" decoding="async" className="block aspect-square h-10 w-10 rounded-lg bg-muted object-cover" />
        </button>
      ) : (
        <button
          type="button"
          aria-label={invitePhoto ? `Add photo of ${m.foodName}` : `Add a photo of ${m.foodName}`}
          title={invitePhoto ? 'Add photo' : undefined}
          onClick={() => setAsking(true)}
          className={cx(
            'flex size-10 shrink-0 items-center justify-center rounded-lg active:opacity-60',
            invitePhoto ? 'bg-accent-soft text-accent' : 'bg-muted text-ink-3',
          )}
        >
          <Camera size={18} strokeWidth={1.75} aria-hidden />
        </button>
      )}
      <button type="button" onClick={onClick} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-4 text-left active:opacity-60">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{m.foodName}</p>
          <p className="truncate text-[13px] text-ink-3">
            {timeLabel(m.ts, TZ)}
            {showType ? ` · ${m.mealType}` : ''} · {qty}
            {price != null ? ` · ${formatSen(price)}` : m.expenseId ? ' · paid' : ''}
          </p>
          {m.needsReview && <p className="truncate text-[13px] font-medium text-warn">{SHORTCUT_REVIEW_LABEL}</p>}
        </div>
        {m.kcal == null ? <ConfidenceBadge c={m.confidence} src="unknown" /> : <span className="shrink-0 whitespace-nowrap text-[15px] font-semibold tabular-nums">{en.fmt(m.kcal)}</span>}
      </button>
      <PhotoSourceSheet open={asking} title={`Add a photo of ${m.foodName}`} onPick={attach} onClose={() => setAsking(false)} />
    </li>
  );
}

function Macro({ label, v, t }: { label: string; v: number; t: number }) {
  const r = t > 0 ? v / t : 0;
  return (
    <div>
      <div className="mb-0.5 flex justify-between text-[13px]">
        <span className="text-ink-2">{label}</span>
        <span className="text-ink-3 tabular-nums">
          {Math.round(v)} / {t} g
        </span>
      </div>
      <ProgressBar value={Math.min(1, r)} tone={r > 1.15 ? 'warn' : 'accent'} />
    </div>
  );
}

export function Ring({ value, target, size = 112 }: { value: number; target: number; size?: number }) {
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const ratio = target > 0 ? value / target : 0;
  const over = ratio > 1;
  const en = useEnergy();
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={over ? 'var(--danger)' : 'var(--accent)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(1, ratio))}
          style={{ transition: 'stroke-dashoffset .4s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-rounded text-2xl font-semibold leading-none tabular-nums">{en.s(value)}</span>
        <span className="mt-1 text-[11px] text-ink-3">{en.unit} eaten</span>
      </div>
    </div>
  );
}
