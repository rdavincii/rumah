// The box where you type or say what you ate. It keeps its own text, so typing does not redraw the whole page.
import { useMemo, useState } from 'react';
import { Camera, ScanBarcode, Search, SendHorizontal } from 'lucide-react';
import { useApp } from '@/app/state';
import { commitWithUndo } from '@/components/toast';
import { Card, IconButton, Input, buttonClass } from '@/components/ui';
import { useEnergy } from '@/lib/food/energy';
import { draftsStockOps } from '@/lib/food/inventoryParts';
import { builderToDraft } from '@/lib/food/mealBuilder';
import type { FoodRef } from '@/lib/food/model';
import { draftsToOps } from '@/lib/food/ops';
import { parseQuickLog } from '@/lib/food/parser';
import { MealBuilder } from './MealBuilder';
import { mealTypeAt } from './mealType';
import type { ReviewState } from './ReviewSheet';
import { UsualFoods } from './TodayFoodCard';
import { useMealBuilder } from './useMealBuilder';
import { TZ } from './useFood';
import type { HoldToTalk } from './useHoldToTalk';
import { HoldMicButton } from './VoiceLog';

export function QuickLog({
  memberId,
  myFoods,
  dayNow,
  voice,
  voiceOpen,
  onReview,
  onAdd,
}: {
  memberId: string;
  myFoods: FoodRef[];
  /** Now, or the same time on the day being looked at. */
  dayNow: () => number;
  voice: HoldToTalk;
  voiceOpen: boolean;
  onReview: (r: ReviewState) => void;
  onAdd: (how: 'search' | 'barcode' | 'photo') => void;
}) {
  const { tables } = useApp();
  const en = useEnergy();
  const [text, setText] = useState('');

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
      `Logged ${d.item}${kcal != null ? `, ${en.fmt(kcal)}` : ''}${stock.used ? '. Stock updated.' : ''}`,
    );
    setText('');
    builder.clear();
  }
  function reviewBuilt() {
    onReview({ drafts: [builtDraft()], source: 'text', transcript: text.trim() });
    setText('');
    builder.clear();
  }
  function submit() {
    const t = text.trim();
    if (!t) return;
    onReview({ drafts: parseQuickLog(t, { now: dayNow(), tz: TZ, customFoods: myFoods }), source: 'text', transcript: t });
    setText('');
  }

  const how = buttonClass('tinted', 'md', 'flex-1 text-[15px]!');
  return (
    <Card className="p-3">
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (showBuilder) logBuilt();
          else submit();
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="nasi ayam madu, teh tarik 2.50" aria-label="What did you eat?" name="quick-log" autoComplete="off" enterKeyHint="send" className="min-w-0 flex-1" />
        {text.trim() ? (
          <IconButton label="Log it" type="submit" className="text-accent">
            <SendHorizontal size={20} />
          </IconButton>
        ) : (
          voice.supported && <HoldMicButton voice={voice} size="sm" />
        )}
      </form>
      {voice.hint && !voiceOpen && (
        <p role="status" className="mt-2 px-1 text-[13px] font-medium text-accent">
          {voice.hint}. Press and hold the mic while you speak.
        </p>
      )}
      {voice.error && !voiceOpen && (
        <p role="alert" className="mt-2 px-1 text-[13px] text-warn">
          {voice.error}
        </p>
      )}
      {showBuilder ? (
        <MealBuilder b={builder} myFoods={myFoods} onLog={logBuilt} onReview={reviewBuilt} />
      ) : (
        <>
          <div className="mt-2 flex gap-2">
            <button type="button" className={how} onClick={() => onAdd('photo')}>
              <Camera size={18} strokeWidth={1.75} aria-hidden="true" /> Photo
            </button>
            <button type="button" className={how} onClick={() => onAdd('search')}>
              <Search size={18} strokeWidth={1.75} aria-hidden="true" /> Search
            </button>
            <button type="button" className={how} onClick={() => onAdd('barcode')}>
              <ScanBarcode size={18} strokeWidth={1.75} aria-hidden="true" /> Code
            </button>
          </div>
          <div className="mt-2 empty:hidden">
            <UsualFoods at={dayNow} />
          </div>
        </>
      )}
    </Card>
  );
}
