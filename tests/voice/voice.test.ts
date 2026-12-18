import { describe, expect, it } from 'vitest';
import {
  HOLD_MIN_MS, baseMime, chooseTranscript, formatClock, isCancelGesture, langCandidates, liveText, mergeTranscript, pickMimeType, releaseOutcome,
  splitResults, whisperHint,
} from '@/lib/voice';

const res = (t: string, isFinal: boolean) => ({ 0: { transcript: t }, isFinal });

describe('pickMimeType', () => {
  it('prefers audio/mp4 (iOS Safari)', () => {
    expect(pickMimeType((t) => t === 'audio/mp4' || t.startsWith('audio/webm'))).toBe('audio/mp4');
  });
  it('falls back to webm/opus (Chrome)', () => {
    expect(pickMimeType((t) => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
  });
  it('returns "" when nothing is supported or the check is missing / throws', () => {
    expect(pickMimeType(() => false)).toBe('');
    expect(pickMimeType(undefined)).toBe('');
    expect(pickMimeType(() => { throw new Error('nope'); })).toBe('');
  });
});

describe('baseMime', () => {
  it('strips codecs and defaults to audio/mp4', () => {
    expect(baseMime('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(baseMime('audio/mp4')).toBe('audio/mp4');
    expect(baseMime('video/mp4')).toBe('audio/mp4');
    expect(baseMime('')).toBe('audio/mp4');
    expect(baseMime(undefined)).toBe('audio/mp4');
  });
});

describe('hold duration / release', () => {
  it('treats a quick tap as too short', () => {
    expect(releaseOutcome(120, false)).toBe('too-short');
    expect(releaseOutcome(HOLD_MIN_MS - 1, false)).toBe('too-short');
  });
  it('finishes after a real hold', () => {
    expect(releaseOutcome(HOLD_MIN_MS, false)).toBe('finish');
    expect(releaseOutcome(5000, false)).toBe('finish');
  });
  it('cancel wins over everything', () => {
    expect(releaseOutcome(50, true)).toBe('cancel');
    expect(releaseOutcome(5000, true)).toBe('cancel');
  });
  it('arms cancel when sliding up or far sideways', () => {
    expect(isCancelGesture(0, -20)).toBe(false);
    expect(isCancelGesture(0, 60)).toBe(false);
    expect(isCancelGesture(0, -80)).toBe(true);
    expect(isCancelGesture(130, 0)).toBe(true);
    expect(isCancelGesture(-130, 0)).toBe(true);
  });
  it('formats the timer', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(5300)).toBe('0:05');
    expect(formatClock(61_000)).toBe('1:01');
  });
});

describe('transcript merging', () => {
  it('joins separate pieces', () => {
    expect(mergeTranscript('nasi lemak', 'teh tarik')).toBe('nasi lemak teh tarik');
    expect(mergeTranscript('', ' roti  canai ')).toBe('roti canai');
    expect(mergeTranscript('roti canai', '')).toBe('roti canai');
  });
  it('does not duplicate when iOS re-sends everything so far', () => {
    expect(mergeTranscript('nasi lemak', 'nasi lemak dan teh tarik')).toBe('nasi lemak dan teh tarik');
    expect(mergeTranscript('Nasi lemak', 'nasi lemak')).toBe('nasi lemak');
  });
  it('removes a multi-word overlap', () => {
    expect(mergeTranscript('satu nasi lemak ayam', 'lemak ayam dan milo ais')).toBe('satu nasi lemak ayam dan milo ais');
  });
  it('keeps genuine single-word repeats and prefixes', () => {
    expect(mergeTranscript('teh', 'teh tarik')).toBe('teh tarik');
    expect(mergeTranscript('satu teh', 'teh tarik')).toBe('satu teh teh tarik');
    expect(mergeTranscript('a', 'ayam')).toBe('a ayam');
  });
  it('splits final and interim results', () => {
    expect(splitResults([res('nasi lemak', true), res(' rm5', false)])).toEqual({ final: 'nasi lemak', interim: 'rm5' });
    expect(splitResults([])).toEqual({ final: '', interim: '' });
  });
  it('builds the live text across recogniser restarts', () => {
    expect(liveText('nasi lemak', 'teh tarik', 'kurang')).toBe('nasi lemak teh tarik kurang');
    expect(liveText('', '', 'mee')).toBe('mee');
  });
  it('prefers Whisper text, falls back to the live text', () => {
    expect(chooseTranscript('nasi lemak', 'Nasi lemak, teh tarik.')).toBe('Nasi lemak, teh tarik.');
    expect(chooseTranscript('nasi lemak', '  ')).toBe('nasi lemak');
    expect(chooseTranscript('nasi lemak', null)).toBe('nasi lemak');
  });
});

describe('languages and hints', () => {
  it('tries Malay first, then English', () => {
    expect(langCandidates()).toEqual(['ms-MY', 'en-MY', 'en-US']);
    expect(langCandidates('ms-MY')).toEqual(['ms-MY', 'en-MY', 'en-US']);
    expect(langCandidates('en-MY')).toEqual(['en-MY', 'ms-MY', 'en-US']);
    expect(langCandidates('en-GB')).toEqual(['en-GB', 'ms-MY', 'en-MY', 'en-US']);
  });
  it('builds a short, de-duplicated Whisper hint', () => {
    expect(whisperHint(['Nasi Lemak', 'nasi lemak', ' Milo Ais ', ''])).toBe('Nasi Lemak, Milo Ais');
    const long = whisperHint(Array.from({ length: 100 }, (_, i) => `food number ${i}`), 60);
    expect(long.length).toBeLessThanOrEqual(60);
  });
});
