// Meals: a day at a time. How full the day is, a box to log what you ate, the meals, then the longer view.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, Camera, SlidersHorizontal, UtensilsCrossed } from 'lucide-react';
import { ArrangeFooter, KitchenTabs, KitchenTitle, PageHeader } from '@/components/Layout';
import { Button, Card, Empty, IconButton, SectionTitle, cx } from '@/components/ui';
import { MEAL_TYPES } from '@/lib/food/model';
import { useEnergy } from '@/lib/food/energy';
import { parseQuickLog } from '@/lib/food/parser';
import { insights, mealStreak, nutritionOnDay } from '@/lib/food/stats';
import { addDays, dayHeading, dayKey, timeLabel } from '@/lib/food/time';
import type { Meal } from '@/lib/food/types';
import { BarcodeSheet, PhotoSheet, RecipeSheet, SearchSheet } from './AddSheets';
import { CalorieTrend, WeightCard } from './FoodCharts';
import { DayNutrition, DayStrip } from './MealsDay';
import { MealSheet } from './MealSheet';
import { QuickLog } from './QuickLog';
import { ConfidenceBadge, ReviewSheet, type ReviewState } from './ReviewSheet';
import { TZ, useFood } from './useFood';
import { burnedKcalFrom } from '@/lib/me/burned';
import { useHoldToTalk } from './useHoldToTalk';
import { RecordingOverlay, VoiceSheet } from './VoiceLog';
import { takeFabPhoto } from './fabPhoto';
import { remoteConfig, useApp } from '@/app/state';
import { whisperHint } from '@/lib/voice';
import { setPendingReview, usePendingReview } from './pendingReview';
import { cameFromReceipt, mealPrices } from '@/lib/food/ops';
import { formatSen } from '@/lib/price';
import { toast } from '@/components/toast';
import { attachPhotoTo, photoUrl, usePendingPhoto } from '@/lib/photos';
import { inventoryPhotoForMeal } from '@/lib/food/stockMeals';
import { SHORTCUT_REVIEW_LABEL } from '@/lib/shareShortcut';
import { PhotoSourceSheet } from './PhotoSourceSheet';
import { ArrangeSheet } from '@/components/Arrange';
import { toggleHidden, useSectionLayout } from '@/lib/order';
import { useWide } from '@/lib/useMedia';

type Adder = 'search' | 'barcode' | 'photo' | 'recipe' | null;

// Sections people can reorder / hide from the Arrange sheet (saved per device + member).
const FOOD_SECTIONS = ['calories', 'quicklog', 'meals', 'tips', 'trend', 'weight', 'history'] as const;
type FoodSection = (typeof FOOD_SECTIONS)[number];
const FOOD_SECTION_LABELS: Record<FoodSection, string> = {
  calories: 'Calories and protein',
  quicklog: 'Log a meal',
  meals: 'Meals',
  tips: 'Tips',
  trend: 'Calorie trend',
  weight: 'Weight',
  history: 'History',
};

export function FoodHome() {
  const nav = useNavigate();
  const { tables, config, memberId, meals, weights, foodRows, myFoods, profile, targets, todayKey } = useFood();
  const en = useEnergy();
  const [params, setParams] = useSearchParams();
  const asked = params.get('day');
  const [day, setDay] = useState(asked && asked <= todayKey ? asked : todayKey);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [adder, setAdder] = useState<Adder>(null);
  const [editing, setEditing] = useState<{ meal: Meal; photo?: File } | null>(null);
  const [historyDays, setHistoryDays] = useState(7);
  const [voiceMode, setVoiceMode] = useState<'voice' | 'type' | null>(null);
  const [photo, setPhoto] = useState<ReturnType<typeof takeFabPhoto>>(null);
  const [arrange, setArrange] = useState(false);
  const [layout, saveLayout] = useSectionLayout<FoodSection>(`rumah.layout.food.${memberId}`, FOOD_SECTIONS);
  // A photo scan that finished in the background: show it here.
  const pending = usePendingReview();
  // Add, Find and Today open something here through the address: ?scan=1, ?add=…, ?day=YYYY-MM-DD.
  useEffect(() => {
    const add = params.get('scan') === '1' ? 'scan' : params.get('add');
    const to = params.get('day');
    if (!add && !to) return;
    setParams({}, { replace: true });
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) setDay(to < todayKey ? to : todayKey);
    if (add === 'scan' || add === 'photo') {
      // A photo can only be taken once, so a second run of this effect must not clear it again.
      const picked = add === 'photo' ? takeFabPhoto() : null;
      if (picked || add === 'scan') setPhoto(picked);
      setVoiceMode(null);
      setAdder('photo');
    } else if (add === 'barcode' || add === 'recipe' || add === 'search') {
      setVoiceMode(null);
      setAdder(add);
    } else if (add === 'voice' || add === 'type') {
      setAdder(null);
      setVoiceMode(add);
    }
  }, [params, setParams, todayKey]);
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
  const dayNow = useCallback(() => (day === todayKey ? Date.now() : Date.now() - (Date.parse(todayKey) - Date.parse(day))), [day, todayKey]);
  function logVoice(raw: string) {
    setVoiceMode(null);
    voice.reset();
    const t = raw.trim();
    if (t) setReview({ drafts: parseQuickLog(t, { now: dayNow(), tz: TZ, customFoods: myFoods }), source: 'voice', transcript: t });
  }
  function openReview(r: ReviewState) {
    setAdder(null);
    setReview(r);
  }

  const n = useMemo(() => nutritionOnDay(meals, day, TZ), [meals, day]);
  const dayMeals = useMemo(() => meals.filter((m) => dayKey(m.ts, TZ) === day), [meals, day]);
  const streak = useMemo(() => mealStreak(meals, todayKey, TZ), [meals, todayKey]);
  const myExpenses = useMemo(() => tables.expenses.filter((e) => e.memberId === memberId), [tables.expenses, memberId]);
  const tips = useMemo(() => insights(myExpenses, meals, todayKey, TZ, targets.kcal), [myExpenses, meals, todayKey, targets.kcal]);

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
  const daySpent = dayMeals.reduce((s, m) => s + (prices.get(m.id) ?? 0), 0);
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
  const showDay = (k: string) => {
    setDay(k);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const blocks: Record<FoodSection, ReactNode> = {
    calories: <DayNutrition n={n} targets={targets} burned={burned} streak={streak} />,
    quicklog: (
      <QuickLog
        memberId={memberId}
        myFoods={myFoods}
        dayNow={dayNow}
        voice={voice}
        voiceOpen={!!voiceMode}
        onReview={setReview}
        onAdd={(how) => {
          setPhoto(null);
          setAdder(how);
        }}
      />
    ),
    meals: (
      <>
        <SectionTitle flush action={daySpent > 0 ? <span className="text-[15px] text-ink-3">{formatSen(daySpent)} spent</span> : undefined}>
          {day === todayKey ? 'Eaten today' : 'Eaten that day'}
        </SectionTitle>
        <Card>
          {dayMeals.length === 0 ? (
            <div className="flex items-center gap-3 px-4 py-4 text-[15px] text-ink-2">
              <UtensilsCrossed size={20} strokeWidth={1.75} className="shrink-0 text-ink-3" aria-hidden="true" />
              {day === todayKey ? 'Nothing yet. Type it above, or tap a food you have often.' : 'Nothing was logged on this day.'}
            </div>
          ) : (
            MEAL_TYPES.map((type) => {
              const list = dayMeals.filter((m) => m.mealType === type);
              if (!list.length) return null;
              return (
                <section key={type} aria-label={type} className="border-sep not-first:border-t">
                  <div className="flex items-baseline justify-between px-4 pb-0.5 pt-3 text-[13px] text-ink-3">
                    <h3 className="font-semibold text-ink-2">{type}</h3>
                    <span>{en.fmt(list.reduce((s, m) => s + (m.kcal ?? 0), 0))}</span>
                  </div>
                  <ul className="divide-y divide-line [--sep-inset:68px]">
                    {list.map((m) => (
                      <MealItem key={m.id} m={m} {...rowProps(m)} />
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </Card>
      </>
    ),
    tips: tips.length > 0 && (
      <>
        <SectionTitle flush>Worth knowing</SectionTitle>
        <ul className="space-y-2 text-[15px] text-ink-2">
          {tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </>
    ),
    trend: (
      <>
        <SectionTitle flush>Calories</SectionTitle>
        <CalorieTrend meals={meals} todayKey={todayKey} target={targets.kcal} />
      </>
    ),
    weight: (
      <>
        <SectionTitle flush>Weight</SectionTitle>
        <WeightCard weights={weights} memberId={memberId} profile={profile} />
      </>
    ),
    history: (
      <>
        <SectionTitle flush>Earlier days</SectionTitle>
        <Card>
          {history.length === 0 ? (
            <Empty title="No meals in this period" />
          ) : (
            history.map((h) => (
              <details key={h.key} className="group border-sep not-first:border-t">
                <summary className="flex min-h-13 cursor-pointer list-none items-center gap-3 px-4 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{dayHeading(h.key, todayKey)}</span>
                  <span className="text-[13px] text-ink-3">
                    {h.meals.length} meal{h.meals.length === 1 ? '' : 's'}
                    {h.spent > 0 && `, ${formatSen(h.spent)}`}
                  </span>
                  <span className="shrink-0 text-[15px] font-semibold">{en.fmt(h.kcal)}</span>
                </summary>
                <ul className="drawer-in divide-y divide-line pb-1 [--sep-inset:68px]">
                  {h.meals.map((m) => (
                    <MealItem key={m.id} m={m} showType {...rowProps(m)} />
                  ))}
                  <li>
                    <button type="button" onClick={() => showDay(h.key)} className="h-11 px-4 text-[15px] font-medium text-accent">
                      Show this day
                    </button>
                  </li>
                </ul>
              </details>
            ))
          )}
        </Card>
        {historyDays < 60 && (
          <Button variant="ghost" className="mt-1 w-full" onClick={() => setHistoryDays((d) => (d < 30 ? 30 : 60))}>
            Show older days
          </Button>
        )}
      </>
    ),
  };
  const shown = layout.order.filter((k) => !layout.hidden.includes(k));
  // Laptop: the day on the left, the longer view on the right.
  const wide = useWide();
  const LONG: FoodSection[] = ['trend', 'weight', 'history'];
  const left = shown.filter((k) => !LONG.includes(k));
  const right = shown.filter((k) => LONG.includes(k));
  const columns = wide && left.length && right.length ? [left, right] : [shown];

  return (
    <>
      <PageHeader
        title={<KitchenTitle page="Meals" />}
        main
        actions={
          <>
            <IconButton label="Recipes and my foods" onClick={() => nav('/food/library')}>
              <BookOpen size={20} strokeWidth={1.75} />
            </IconButton>
            <IconButton label="Food settings" onClick={() => nav('/food/settings')}>
              <SlidersHorizontal size={20} strokeWidth={1.75} />
            </IconButton>
          </>
        }
      />
      <KitchenTabs />

      <div className={cx(columns.length > 1 && 'grid grid-cols-2 gap-x-14')}>
        {columns.map((keys, i) => (
          <div key={i} className="min-w-0">
            {i === 0 && <DayStrip day={day} todayKey={todayKey} meals={meals} target={targets.kcal} onDay={setDay} />}
            <div className="flex flex-col gap-8 *:empty:hidden">
              {keys.map((k) => (
                <div key={k}>{blocks[k]}</div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <ArrangeFooter onClick={() => setArrange(true)} />

      {arrange && (
        <ArrangeSheet
          title="Arrange Meals"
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
      {adder === 'photo' && <PhotoSheet onClose={() => { setAdder(null); setPhoto(null); }} onReview={openReview} myFoods={myFoods} initialFile={photo?.file} sent={photo?.sent} />}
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
            {[timeLabel(m.ts, TZ), showType && m.mealType, qty, price != null ? formatSen(price) : m.expenseId && 'paid'].filter(Boolean).join(', ')}
          </p>
          {m.needsReview && <p className="truncate text-[13px] font-medium text-warn">{SHORTCUT_REVIEW_LABEL}</p>}
        </div>
        {m.kcal == null ? <ConfidenceBadge c={m.confidence} src="unknown" /> : <span className="shrink-0 whitespace-nowrap text-[15px] font-semibold">{en.fmt(m.kcal)}</span>}
      </button>
      <PhotoSourceSheet open={asking} title={`Add a photo of ${m.foodName}`} onPick={attach} onClose={() => setAsking(false)} />
    </li>
  );
}
