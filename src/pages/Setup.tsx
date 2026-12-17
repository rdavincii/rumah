import { useState } from 'react';
import { Cloud, Home, Loader2, Plus, Smartphone, X } from 'lucide-react';
import { appStore, useApp } from '@/app/state';
import { Button, Card, Field, Input, cx } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { normalizeTables, tablesToOps } from '@/lib/ops';
import { buildEmptyData, buildMembers, buildSampleData, memberColor } from '@/lib/seed';
import { newId } from '@/lib/ops';

type Step = 'choose' | 'local' | 'sheets' | 'pick';

export function SetupPage() {
  const [step, setStep] = useState<Step>('choose');

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-[calc(2.5rem+env(safe-area-inset-top))] pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
      <div className="mb-8 flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-accent-ink">
          <Home size={24} />
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Rumah</h1>
          <p className="text-sm text-ink-3">Household inventory, groceries & chores</p>
        </div>
      </div>
      {step === 'choose' && <Choose onPick={setStep} />}
      {step === 'local' && <LocalSetup onBack={() => setStep('choose')} />}
      {step === 'sheets' && <SheetsSetup onBack={() => setStep('choose')} onNeedsMember={() => setStep('pick')} />}
      {step === 'pick' && <PickMember />}
    </div>
  );
}

function Choose({ onPick }: { onPick: (s: Step) => void }) {
  return (
    <>
      <p className="mb-4 text-[15px] text-ink-2">Where should Rumah keep your household&apos;s data?</p>
      <Card className="mb-3 p-4" onClick={() => onPick('sheets')}>
        <div className="flex gap-3">
          <Cloud className="mt-0.5 shrink-0 text-accent" size={22} />
          <div>
            <p className="font-medium">Connect Google Sheet</p>
            <p className="mt-0.5 text-sm text-ink-3">
              Shared with your household. Everyone opens this app and enters the same passcode. Needed for receipt scanning.
            </p>
          </div>
        </div>
      </Card>
      <Card className="p-4" onClick={() => onPick('local')}>
        <div className="flex gap-3">
          <Smartphone className="mt-0.5 shrink-0 text-accent" size={22} />
          <div>
            <p className="font-medium">Just this device</p>
            <p className="mt-0.5 text-sm text-ink-3">Try it out with sample data, or start empty. You can connect a Sheet later.</p>
          </div>
        </div>
      </Card>
    </>
  );
}

function MembersEditor({ names, setNames }: { names: string[]; setNames: (n: string[]) => void }) {
  return (
    <Field label="Who lives here?" hint="The first name is you. Used to record who did chores and who bought what.">
      <div className="space-y-2">
        {names.map((n, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: memberColor(i) }} />
            <Input
              value={n}
              name={`person-${i + 1}`}
              aria-label={i === 0 ? 'Your name' : `Person ${i + 1}`}
              autoComplete={i === 0 ? 'given-name' : 'off'}
              placeholder={i === 0 ? 'Your name' : 'Name'}
              onChange={(e) => setNames(names.map((x, j) => (j === i ? e.target.value : x)))}
            />
            {names.length > 1 && (
              <button
                type="button"
                aria-label={n.trim() ? `Remove ${n.trim()}` : `Remove person ${i + 1}`}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-muted"
                onClick={() => setNames(names.filter((_, j) => j !== i))}
              >
                <X size={16} />
              </button>
            )}
          </div>
        ))}
        {names.length < 8 && (
          <Button variant="ghost" size="sm" onClick={() => setNames([...names, ''])}>
            <Plus size={15} /> Add person
          </Button>
        )}
      </div>
    </Field>
  );
}

function LocalSetup({ onBack }: { onBack: () => void }) {
  const [names, setNames] = useState(['', '']);
  const [sample, setSample] = useState(true);

  const start = () => {
    const members = buildMembers(names);
    const tables = sample ? buildSampleData(members) : buildEmptyData(members);
    appStore.replaceTables(tables);
    appStore.setConfig({ mode: 'local', memberId: members[0]!.id });
  };

  return (
    <>
      <MembersEditor names={names} setNames={setNames} />
      <div className="mb-5 grid grid-cols-2 gap-2">
        {[
          { v: true, t: 'Sample data', d: '55 items, 15 chores, 3 months of history' },
          { v: false, t: 'Start empty', d: 'Add your own items' },
        ].map((o) => (
          <button
            key={String(o.v)}
            type="button"
            onClick={() => setSample(o.v)}
            aria-pressed={sample === o.v}
            className={cx(
              'rounded-2xl border p-3 text-left transition',
              sample === o.v ? 'border-accent bg-accent-soft' : 'border-line bg-surface',
            )}
          >
            <p className="text-sm font-medium">{o.t}</p>
            <p className="mt-0.5 text-xs text-ink-3">{o.d}</p>
          </button>
        ))}
      </div>
      <Button variant="primary" size="lg" className="w-full" onClick={start}>
        Start
      </Button>
      <Button variant="ghost" className="mt-2 w-full" onClick={onBack}>
        Back
      </Button>
    </>
  );
}

function SheetsSetup({ onBack, onNeedsMember }: { onBack: () => void; onNeedsMember: () => void }) {
  const [url, setUrl] = useState('');
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emptySheet, setEmptySheet] = useState<{ sheetName: string; hasGemini: boolean } | null>(null);
  const [names, setNames] = useState(['', '']);
  const [sample, setSample] = useState(false);

  const cfg = { url: url.trim(), passcode };

  const connect = async () => {
    setError(null);
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(cfg.url)) {
      setError('Paste the Web app URL from Apps Script (starts with https://script.google.com/macros/s/…/exec).');
      return;
    }
    setBusy(true);
    try {
      const ping = await api.ping(cfg);
      const { tables: raw } = await api.pull(cfg);
      const tables = normalizeTables(raw);
      if (tables.members.length === 0) {
        setEmptySheet({ sheetName: ping.sheetName, hasGemini: ping.hasGemini });
      } else {
        appStore.setConfig({ mode: 'sheets', url: cfg.url, passcode, hasGemini: ping.hasGemini, memberId: undefined });
        appStore.replaceTables(tables);
        onNeedsMember();
      }
    } catch (e) {
      setError(e instanceof ApiError && e.kind === 'auth' ? 'Wrong passcode.' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const initialise = async () => {
    if (!emptySheet) return;
    setBusy(true);
    setError(null);
    try {
      const members = buildMembers(names);
      const tables = sample ? buildSampleData(members) : buildEmptyData(members);
      const ops = tablesToOps(tables);
      let latest = null;
      for (let i = 0; i < ops.length; i += 400) latest = await api.push(cfg, ops.slice(i, i + 400));
      appStore.setConfig({ mode: 'sheets', url: cfg.url, passcode, hasGemini: emptySheet.hasGemini, memberId: members[0]!.id });
      appStore.replaceTables(latest ? normalizeTables(latest.tables) : tables);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (emptySheet) {
    return (
      <>
        <p className="mb-4 rounded-xl bg-accent-soft px-3 py-2.5 text-sm text-accent">
          Connected to <b>{emptySheet.sheetName}</b>. It&apos;s empty, so let&apos;s set up your household.
        </p>
        <MembersEditor names={names} setNames={setNames} />
        <label className="mb-5 flex items-center gap-3 rounded-xl bg-muted px-3 py-2.5">
          <input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
          <span className="text-sm">Fill with sample items and chores (you can delete them later)</span>
        </label>
        {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
        <Button variant="primary" size="lg" className="w-full" onClick={initialise} disabled={busy || !names[0]?.trim()}>
          {busy && <Loader2 size={18} className="animate-spin" aria-hidden="true" />} <span aria-live="polite">{busy ? 'Setting up the Sheet…' : 'Create household'}</span>
        </Button>
      </>
    );
  }

  return (
    <>
      <p className="mb-4 text-sm text-ink-2">
        Follow the README to add the Rumah script to your Google Sheet and deploy it as a web app, then paste its URL here.
      </p>
      <Field label="Apps Script web app URL">
        <Input
          type="url"
          inputMode="url"
          name="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://script.google.com/macros/s/…/exec"
        />
      </Field>
      <Field label="Household passcode">
        <Input type="password" name="passcode" autoComplete="current-password" value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="Set in Script Properties" />
      </Field>
      {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
      <Button variant="primary" size="lg" className="w-full" onClick={connect} disabled={busy || !url || !passcode}>
        {busy && <Loader2 size={18} className="animate-spin" aria-hidden="true" />} <span aria-live="polite">{busy ? 'Connecting…' : 'Connect'}</span>
      </Button>
      <Button variant="ghost" className="mt-2 w-full" onClick={onBack}>
        Back
      </Button>
    </>
  );
}

/** After connecting to an existing household: who is using this device? */
function PickMember() {
  const { tables } = useApp();
  const [name, setName] = useState('');
  return (
    <>
      <p className="mb-4 text-[15px] text-ink-2">Who&apos;s using this device?</p>
      <div className="space-y-2">
        {tables.members.map((m) => (
          <Card key={m.id} className="flex items-center gap-3 p-3" onClick={() => appStore.setConfig({ memberId: m.id })}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-semibold text-white" style={{ background: m.color }}>
              {m.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 truncate font-medium">{m.name}</span>
          </Card>
        ))}
      </div>
      <div className="mt-5 flex gap-2">
        <Input name="new-person" aria-label="New person’s name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="Someone new? Enter name…" />
        <Button
          variant="primary"
          className="h-11 shrink-0"
          disabled={!name.trim()}
          onClick={() => {
            const id = newId();
            appStore.commit([{ t: 'upsert', table: 'members', row: { id, name: name.trim(), color: memberColor(tables.members.length) } }]);
            appStore.setConfig({ memberId: id });
          }}
        >
          Join
        </Button>
      </div>
    </>
  );
}

export { PickMember };
