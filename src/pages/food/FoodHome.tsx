// Food home: today's calories, meals by type, quick log (type / voice), add by search, barcode or photo.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, Camera, ChevronLeft, ChevronRight, Flame, Lightbulb, Mic, MicOff, ScanBarcode, Search, SendHorizontal, Settings2, UtensilsCrossed } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Badge, Button, Card, Chip, Empty, IconButton, ProgressBar, SectionTitle, cx } from '@/components/ui';
import { MEAL_TYPES } from '@/lib/food/model';
import { parseQuickLog } from '@/lib/food/parser';
import { insights, mealStreak, nutritionOnDay, topFoods } from '@/lib/food/stats';
import { addDays, dayHeading, dayKey, timeLabel } from '@/lib/food/time';
import type { Meal } from '@/lib/food/types';
import { BarcodeSheet, PhotoSheet, SearchSheet } from './AddSheets';
import { CalorieTrend, WeightCard } from './FoodCharts';
import { MealSheet } from './MealSheet';
import { ConfidenceBadge, ReviewSheet, type ReviewState } from './ReviewSheet';
import { TZ, useFood } from './useFood';
import { burnedKcalFrom } from '@/lib/me/burned';
import { useVoice } from './useVoice';
import { setPendingReview, usePendingReview } from './pendingReview';
import { photoUrl, usePendingPhoto } from '@/lib/photos';

type Adder = 'search' | 'barcode' | 'photo' | null;

export function FoodHome() {
  const nav = useNavigate();
  const { tables, me, memberId, meals, weights, foodRows, myFoods, profile, targets, todayKey } = useFood();
  const [day, setDay] = useState(todayKey);
  const [text, setText] = useState('');
  const [review, setReview] = useState<ReviewState | null>(null);
  const [adder, setAdder] = useState<Adder>(null);
  const [editing, setEditing] = useState<Meal | null>(null);
  const [historyDays, setHistoryDays] = useState(7);
  // A photo scan that finished in the background: show it here.
  const pending = usePendingReview();
  // The round camera button (Layout) opens the scanner via ?scan=1.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('scan') !== '1') return;
    setAdder('photo');
    setParams({}, { replace: true });
  }, [params, setParams]);
  useEffect(() => {
    if (!pending) return;
    setAdder(null);
    setReview(pending);
    setPendingReview(null);
  }, [pending]);

  const voice = useVoice(profile?.voiceLang ?? 'en-MY', (t, final) => {
    setText(t);
    if (final) submit(t, 'voice');
  });

  function submit(raw = text, source: 'text' | 'voice' = 'text') {
    const t = raw.trim();
    if (!t) return;
    const now = day === todayKey ? Date.now() : Date.now() - (Date.parse(todayKey) - Date.parse(day));
    const drafts = parseQuickLog(t, { now, tz: TZ, customFoods: myFoods });
    setReview({ drafts, source, transcript: t });
    setText('');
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
  const favourites = useMemo(() => topFoods(meals.filter((m) => m.ts > Date.now() - 30 * 86400000), 5), [meals]);

  const history = useMemo(() => {
    const out: { key: string; meals: Meal[]; kcal: number }[] = [];
    for (let i = 0; i < historyDays; i++) {
      const k = addDays(todayKey, -i);
      const list = meals.filter((m) => dayKey(m.ts, TZ) === k).sort((a, b) => b.ts - a.ts);
      if (list.length) out.push({ key: k, meals: list, kcal: list.reduce((s, m) => s + (m.kcal ?? 0), 0) });
    }
    return out;
  }, [meals, todayKey, historyDays]);

  const burned = useMemo(() => burnedKcalFrom(tables, memberId, day), [tables, memberId, day]);
  const left = targets.kcal + burned - n.kcal;

  return (
    <>
      <PageHeader
        title="Food"
        subtitle={me?.name ? `${me.name}'s meals` : undefined}
        actions={
          <>
            <IconButton label="Scan a meal or receipt" onClick={() => setAdder('photo')}>
              <Camera size={20} />
            </IconButton>
            <IconButton label="Recipes and my foods" onClick={() => nav('/food/library')}>
              <BookOpen size={20} />
            </IconButton>
            <IconButton label="Food settings" onClick={() => nav('/food/settings')}>
              <Settings2 size={20} />
            </IconButton>
          </>
        }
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

      {/* Calories */}
      <Card className="p-4">
        <div className="flex items-center gap-4">
          <Ring value={n.kcal} target={targets.kcal} />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm text-ink-2 tabular-nums">
              {left >= 0 ? (
                <>
                  <span className="font-semibold text-ink">{left}</span> kcal left
                </>
              ) : (
                <>
                  <span className="font-semibold text-danger">{-left}</span> kcal over
                </>
              )}
              <span className="text-ink-3"> of {targets.kcal}{burned > 0 ? ` + ${burned} burned` : ''}</span>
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

      {/* Quick log */}
      <Card className="mt-3 p-3">
        <div className="flex items-center gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder={voice.listening ? 'Listening…' : 'e.g. nasi lemak rm5 and teh tarik 2.50…'}
            className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 text-base outline-none placeholder:text-ink-3 focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/40"
            aria-label="Quick log"
            name="quick-log"
            autoComplete="off"
            enterKeyHint="send"
          />
          {voice.supported && (
            <IconButton
              label={voice.listening ? 'Stop listening' : 'Speak'}
              onClick={() => (voice.listening ? voice.stop() : voice.start())}
              className={cx(voice.listening && 'bg-danger/15 text-danger animate-pulse')}
            >
              {voice.listening ? <MicOff size={20} /> : <Mic size={20} />}
            </IconButton>
          )}
          <IconButton label="Log it" onClick={() => submit()} disabled={!text.trim()} className="text-accent">
            <SendHorizontal size={20} />
          </IconButton>
        </div>
        {voice.listening && <p role="status" className="sr-only">Listening…</p>}
        {voice.error && <p role="alert" className="mt-2 text-xs text-warn">{voice.error}</p>}
        <p className="mt-2 text-xs text-ink-3">
          Type or say what you ate or bought, in English or Malay. Prices become spends.
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Button variant="soft" onClick={() => setAdder('search')}>
            <Search size={16} /> Search
          </Button>
          <Button variant="soft" onClick={() => setAdder('barcode')}>
            <ScanBarcode size={16} /> Barcode
          </Button>
          <Button variant="soft" onClick={() => setAdder('photo')}>
            <Camera size={16} /> Scan
          </Button>
        </div>
        {favourites.length > 0 && (
          <div className="no-scrollbar -mx-3 mt-3 flex gap-2 overflow-x-auto px-3">
            {favourites.map((f) => (
              <Chip key={f.name} onClick={() => submit(f.name)} className="max-w-[14rem] shrink-0">
                <span className="truncate">+ {f.name}</span>
              </Chip>
            ))}
          </div>
        )}
      </Card>

      {/* Meals for the day */}
      <SectionTitle>Meals</SectionTitle>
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
                  <span className="tabular-nums">{list.reduce((s, m) => s + (m.kcal ?? 0), 0)} kcal</span>
                </div>
                <ul className="divide-y divide-line">
                  {list.map((m) => (
                    <MealItem key={m.id} m={m} onClick={() => setEditing(m)} />
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>
      )}

      {tips.length > 0 && (
        <Card className="mt-3 space-y-1.5 p-4">
          {tips.map((t, i) => (
            <p key={i} className="flex gap-2 text-sm text-ink-2">
              <Lightbulb size={15} className="mt-0.5 shrink-0 text-accent" /> {t}
            </p>
          ))}
        </Card>
      )}

      <SectionTitle>Calories</SectionTitle>
      <CalorieTrend meals={meals} todayKey={todayKey} target={targets.kcal} />

      <SectionTitle>Weight</SectionTitle>
      <WeightCard weights={weights} memberId={memberId} profile={profile} />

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
                <span className="tabular-nums">{h.kcal} kcal</span>
              </button>
              <ul className="divide-y divide-line">
                {h.meals.map((m) => (
                  <MealItem key={m.id} m={m} showType onClick={() => setEditing(m)} />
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

      {review && <ReviewSheet state={review} memberId={memberId} myFoods={myFoods} foodRows={foodRows} onClose={() => setReview(null)} />}
      {adder === 'search' && <SearchSheet onClose={() => setAdder(null)} onReview={openReview} myFoods={myFoods} />}
      {adder === 'barcode' && <BarcodeSheet onClose={() => setAdder(null)} onReview={openReview} myFoods={myFoods} memberId={memberId} foodRows={foodRows} />}
      {adder === 'photo' && <PhotoSheet onClose={() => setAdder(null)} onReview={openReview} myFoods={myFoods} />}
      {editing && <MealSheet meal={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function MealItem({ m, onClick, showType }: { m: Meal; onClick: () => void; showType?: boolean }) {
  const qty = m.components?.length
    ? `${m.components.length} foods`
    : m.unit && m.unit !== 'serving' ? `${m.quantity} ${m.unit}` : m.quantity !== 1 ? `${m.quantity} × ${m.servingLabel}` : m.servingLabel;
  const local = usePendingPhoto(m.id);
  const img = local ?? photoUrl(m.photoUrl, 96);
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-muted">
        {img && <img src={img} alt="" width={40} height={40} loading="lazy" decoding="async" className="aspect-square h-10 w-10 shrink-0 rounded-lg bg-muted object-cover" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{m.foodName}</p>
          <p className="truncate text-xs text-ink-3">
            {timeLabel(m.ts, TZ)}
            {showType ? ` · ${m.mealType}` : ''} · {qty}
            {m.expenseId ? ' · paid' : ''}
          </p>
        </div>
        {m.kcal == null ? <ConfidenceBadge c={m.confidence} src="unknown" /> : <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums">{m.kcal} kcal</span>}
      </button>
    </li>
  );
}

function Macro({ label, v, t }: { label: string; v: number; t: number }) {
  const r = t > 0 ? v / t : 0;
  return (
    <div>
      <div className="mb-0.5 flex justify-between text-xs">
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
        <span className="text-2xl font-semibold leading-none tabular-nums">{Math.round(value)}</span>
        <span className="mt-1 text-[11px] text-ink-3">kcal eaten</span>
      </div>
    </div>
  );
}
