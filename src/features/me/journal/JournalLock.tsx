import { useState, type ReactNode } from 'react';
import { KeyRound, Lock, ShieldAlert } from 'lucide-react';
import { Button } from '@/features/me/ui/Button';
import { Card } from '@/features/me/ui/Card';
import { TextInput } from '@/features/me/ui/Field';
import { useEngine, useRows, useVault } from '@/lib/me/data';
import { changeJournalPasscode, hasJournalPasscode, lockJournal, setJournalPasscode, unlockJournal } from '@/lib/me/journalLock';
import { validatePasscode } from '@/lib/me/journalCrypto';
import { toast } from '@/lib/me/toast';

/** True when this member's journal is open on this device right now. */
export function useJournalOpen(): boolean {
  return useVault().unlocked();
}

/** Has this member set a journal passcode? Re-renders when the profile changes. */
export function useHasPasscode(): boolean {
  const engine = useEngine();
  useRows('profiles');
  return hasJournalPasscode(engine);
}

/** Shows the set-up or unlock screen until the journal is open, then the children. */
export function JournalGate({ children }: { children: ReactNode }) {
  const open = useJournalOpen();
  const has = useHasPasscode();
  if (open) return <>{children}</>;
  return has ? <UnlockJournal /> : <SetupJournal />;
}

export function UnlockJournal({ compact }: { compact?: boolean }) {
  const engine = useEngine();
  const [pass, setPass] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!pass) return;
    setBusy(true); setErr(null);
    const ok = await unlockJournal(engine, pass);
    setBusy(false);
    if (!ok) setErr('That passcode is not right. Try again.');
    else setPass('');
  }

  return (
    <Card className="p-5 space-y-4">
      {!compact && (
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Lock size={20} /></span>
          <div>
            <p className="font-semibold">Your journal is locked</p>
            <p className="text-sm text-ink-2">Only you can read it. Enter your journal passcode to open it on this phone.</p>
          </div>
        </div>
      )}
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <TextInput label="Journal passcode" type="password" autoComplete="current-password" value={pass} error={err}
          onChange={e => setPass(e.target.value)} className="text-base" />
        <Button type="submit" block loading={busy} disabled={!pass}>Unlock</Button>
      </form>
      <p className="text-xs text-ink-2">It locks again when someone else picks their name or after 10 minutes away.</p>
    </Card>
  );
}

export function SetupJournal() {
  const engine = useEngine();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e = validatePasscode(a) ?? (a !== b ? 'The two passcodes do not match.' : null);
    setErr(e); if (e) return;
    setBusy(true);
    try {
      await setJournalPasscode(engine, a);
      toast('Journal passcode set', { kind: 'success' });
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'Could not set the passcode.');
    } finally { setBusy(false); }
  }

  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><KeyRound size={20} /></span>
        <div>
          <p className="font-semibold">Set a journal passcode</p>
          <p className="text-sm text-ink-2">Everything else in Rumah is shared with your household. Your journal, gratitude and check-in notes are scrambled with this passcode, so only you can read them.</p>
        </div>
      </div>
      <div className="flex gap-2 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm">
        <ShieldAlert size={18} className="mt-0.5 shrink-0 text-warn" />
        <p><strong>Write it down somewhere safe.</strong> If you forget it, nobody can recover your journal, not even the household admin.</p>
      </div>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <TextInput label="New passcode" type="password" autoComplete="new-password" hint="At least 4 characters." value={a} onChange={e => setA(e.target.value)} />
        <TextInput label="Type it again" type="password" autoComplete="new-password" value={b} error={err} onChange={e => setB(e.target.value)} />
        <Button type="submit" block loading={busy} disabled={!a || !b}>Set passcode</Button>
      </form>
    </Card>
  );
}

/** Settings block: lock now and change the passcode. */
export function JournalPasscodeSettings() {
  const engine = useEngine();
  const has = useHasPasscode();
  const open = useJournalOpen();
  const [oldP, setOldP] = useState('');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!has) return <SetupJournal />;

  async function change() {
    const e = validatePasscode(a) ?? (a !== b ? 'The two new passcodes do not match.' : null);
    setErr(e); if (e) return;
    setBusy(true);
    try {
      const ok = await changeJournalPasscode(engine, oldP, a);
      if (!ok) setErr('Your current passcode is not right.');
      else { setOldP(''); setA(''); setB(''); toast('Passcode changed', { kind: 'success' }); }
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'Could not change the passcode.');
    } finally { setBusy(false); }
  }

  return (
    <Card className="p-4 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-2">Journal is <strong className="text-ink">{open ? 'unlocked' : 'locked'}</strong> on this phone.</p>
        {open && <Button size="sm" variant="secondary" icon={<Lock size={16} />} onClick={() => lockJournal(engine)}>Lock now</Button>}
      </div>
      <form className="space-y-3 border-t border-line pt-4" onSubmit={e => { e.preventDefault(); void change(); }}>
        <p className="font-medium">Change passcode</p>
        <TextInput label="Current passcode" type="password" autoComplete="current-password" value={oldP} onChange={e => setOldP(e.target.value)} />
        <TextInput label="New passcode" type="password" autoComplete="new-password" hint="At least 4 characters. A forgotten passcode cannot be recovered." value={a} onChange={e => setA(e.target.value)} />
        <TextInput label="Type the new one again" type="password" autoComplete="new-password" value={b} error={err} onChange={e => setB(e.target.value)} />
        <Button type="submit" variant="secondary" loading={busy} disabled={!oldP || !a || !b}>Change passcode</Button>
      </form>
    </Card>
  );
}
