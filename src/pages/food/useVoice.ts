// Web Speech API dictation (en-MY / ms-MY). iOS Safari exposes webkitSpeechRecognition.
import { useCallback, useEffect, useRef, useState } from 'react';
import { hush } from '@/lib/sfx';

interface RecResult {
  0: { transcript: string };
  isFinal: boolean;
}
interface RecEvent {
  resultIndex: number;
  results: ArrayLike<RecResult>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: RecEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecCtor = new () => Recognition;

function ctor(): RecCtor | undefined {
  const w = globalThis as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function useVoice(lang: string, onText: (text: string, final: boolean) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<Recognition | null>(null);
  const cb = useRef(onText);
  cb.current = onText;
  const supported = !!ctor();

  const stop = useCallback(() => recRef.current?.stop(), []);
  const start = useCallback(() => {
    const C = ctor();
    if (!C) {
      setError('Voice input is not available in this browser. Try typing instead.');
      return;
    }
    setError(null);
    const rec = new C();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    let text = '';
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        if (r.isFinal) text += r[0].transcript;
        else interim += r[0].transcript;
      }
      cb.current((text + interim).trim(), false);
    };
    rec.onerror = (e) => {
      setError(
        e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'Microphone access was blocked. Allow it in your browser settings.'
          : e.error === 'no-speech'
            ? "Didn't catch that. Try again."
            : 'Voice input stopped. Try again or type instead.',
      );
    };
    rec.onend = () => {
      hush(false);
      setListening(false);
      recRef.current = null;
      if (text.trim()) cb.current(text.trim(), true);
    };
    recRef.current = rec;
    hush(true);
    try {
      rec.start();
      setListening(true);
    } catch {
      hush(false);
      setError('Could not start the microphone.');
    }
  }, [lang]);

  useEffect(() => () => recRef.current?.abort(), []);
  return { supported, listening, error, start, stop };
}
