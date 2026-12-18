// State for the quick log meal builder: instant local breakdown while typing (debounced),
// then an AI refinement when typing pauses. User edits always win over suggestions.
import { useEffect, useMemo, useState } from 'react';
import { remoteConfig } from '@/app/state';
import type { FoodRef } from '@/lib/food/model';
import { builderTotals, localBreakdown, mealTitle, refineWithAi, splitPrice, type BuilderPart } from '@/lib/food/mealBuilder';

export type AiStatus = 'off' | 'idle' | 'loading' | 'done' | 'error';

export interface MealBuilderState {
  /** Title without prices, as typed. */
  rawTitle: string;
  title: string;
  priceSen: number | null;
  parts: BuilderPart[];
  totals: ReturnType<typeof builderTotals>;
  ai: AiStatus;
  /** The user changed the parts; suggestions no longer replace them. */
  edited: boolean;
  /** Title changed since the user's edits: offer fresh suggestions. */
  stale: boolean;
  /** AI finished after the user started editing: offer to use it. */
  aiReady: boolean;
  setParts: (fn: (parts: BuilderPart[]) => BuilderPart[]) => void;
  resuggest: () => void;
  useAi: () => void;
  clear: () => void;
}

const LOCAL_DEBOUNCE = 160;
const AI_DEBOUNCE = 750;

export function useMealBuilder(text: string, myFoods: FoodRef[]): MealBuilderState {
  const { title: rawTitle, priceSen } = useMemo(() => splitPrice(text), [text]);
  const [debounced, setDebounced] = useState(rawTitle);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(rawTitle), rawTitle ? LOCAL_DEBOUNCE : 0);
    return () => clearTimeout(t);
  }, [rawTitle]);
  const key = debounced.trim();

  const local = useMemo(() => localBreakdown(key, myFoods), [key, myFoods]);
  const [ai, setAi] = useState<{ title: string; parts: BuilderPart[] } | null>(null);
  const [aiStatus, setAiStatus] = useState<{ title: string; status: AiStatus } | null>(null);
  const [edited, setEdited] = useState<{ title: string; parts: BuilderPart[] } | null>(null);

  const cfg = remoteConfig();
  const url = cfg?.url;
  const pass = cfg?.passcode;
  useEffect(() => {
    if (!url || key.length < 3) return;
    let alive = true;
    const timer = setTimeout(() => {
      setAiStatus({ title: key, status: 'loading' });
      refineWithAi({ url, passcode: pass ?? '' }, key, myFoods).then(
        (parts) => {
          if (!alive) return;
          if (parts.length) setAi({ title: key, parts });
          setAiStatus({ title: key, status: parts.length ? 'done' : 'error' });
        },
        () => alive && setAiStatus({ title: key, status: 'error' }),
      );
    }, AI_DEBOUNCE);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, url, pass, myFoods]);

  // Clearing the box starts over.
  if (!rawTitle.trim() && (edited || ai)) {
    setEdited(null);
    setAi(null);
  }

  const aiParts = ai && ai.title === key ? ai.parts : null;
  const parts = edited?.parts ?? aiParts ?? local;
  const status: AiStatus = !url ? 'off' : aiStatus?.title === key ? aiStatus.status : 'idle';

  return {
    rawTitle,
    title: mealTitle(rawTitle),
    priceSen,
    parts,
    totals: builderTotals(parts),
    ai: status,
    edited: !!edited,
    stale: !!edited && edited.title !== key,
    aiReady: !!edited && !!aiParts && edited.title === key && edited.parts !== aiParts,
    setParts: (fn) => setEdited({ title: edited?.title ?? key, parts: fn(parts) }),
    resuggest: () => setEdited(null),
    useAi: () => aiParts && setEdited({ title: key, parts: aiParts }),
    clear: () => {
      setEdited(null);
      setAi(null);
    },
  };
}
