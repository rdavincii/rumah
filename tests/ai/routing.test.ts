import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { aiTiming } from '@/lib/api';

// Load the pure routing helpers straight out of the Apps Script file (top level has no runtime deps).
const src = readFileSync(resolve(__dirname, '../../apps-script/Code.gs'), 'utf8');
const gs = new Function(`${src}; return { aiPlan_, aiSkipped_, parseLoose_ };`)() as {
  aiPlan_: (hasImage: boolean, have: Record<string, boolean>) => { name: string; before: number }[];
  aiSkipped_: (name: string, skip: string[]) => boolean;
  parseLoose_: (text: string) => unknown;
};
const all = { gemini: true, groq: true, openrouter: true, github: true };
const names = (hasImage: boolean, have: Record<string, boolean>) => gs.aiPlan_(hasImage, have).map((p) => p.name);

describe('AI routing (Code.gs aiPlan_)', () => {
  it('text goes fastest first: Groq, Flash-Lite, OpenRouter, Flash', () => {
    expect(names(false, all)).toEqual(['Groq', 'Gemini Lite', 'OpenRouter', 'Gemini', 'Gemma', 'GitHub Models']);
  });

  it('photos start with Flash-Lite and keep Gemma last of the Google models', () => {
    expect(names(true, all)).toEqual(['Gemini Lite', 'Gemini', 'OpenRouter', 'Groq', 'Gemma', 'GitHub Models']);
  });

  it('drops providers without a key', () => {
    expect(names(false, { gemini: true })).toEqual(['Gemini Lite', 'Gemini', 'Gemma']);
    expect(names(true, { groq: true, openrouter: true })).toEqual(['OpenRouter', 'Groq']);
    expect(names(false, {})).toEqual([]);
  });

  it('the first step always may start, later ones only within the budget', () => {
    for (const img of [true, false]) {
      const plan = gs.aiPlan_(img, all);
      expect(plan[0]!.before).toBe(0);
      const befores = plan.map((p) => p.before);
      expect([...befores].sort((a, b) => a - b)).toEqual(befores);
      expect(Math.max(...befores)).toBeLessThan(img ? 25_000 : 20_000);
    }
  });

  it("aiSkip 'Gemini' skips both Gemini tiers but not Gemma", () => {
    expect(gs.aiSkipped_('Gemini', ['Gemini'])).toBe(true);
    expect(gs.aiSkipped_('Gemini Lite', ['Gemini'])).toBe(true);
    expect(gs.aiSkipped_('Gemma', ['Gemini'])).toBe(false);
    expect(gs.aiSkipped_('Groq', [])).toBe(false);
  });

  it('parseLoose_ reads fenced or chatty JSON', () => {
    expect(gs.parseLoose_('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(gs.parseLoose_('Sure! {"a":{"b":"}"}} hope that helps')).toEqual({ a: { b: '}' } });
    expect(gs.parseLoose_('nothing')).toBeNull();
  });
});

describe('client AI timing', () => {
  it('text waits less and hedges sooner than photos', () => {
    const t = aiTiming(false);
    const p = aiTiming(true);
    expect(t.timeoutMs).toBeLessThan(p.timeoutMs);
    expect(t.hedgeMs).toBeLessThan(p.hedgeMs);
  });
});
