import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, Check, Cloud, Copy, Download, Eraser, Pencil, Plus, RefreshCw, Send, Trash2, Upload } from 'lucide-react';
import { appStore, commit, useApp, useMe } from '@/app/state';
import { Avatar, Button, Card, Field, IconButton, Input, NumberInput, SectionTitle, Segmented, Select, Sheet } from '@/components/ui';
import { commitWithUndo, toast } from '@/components/toast';
import { api, type NotifySettings } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { newId, normalizeTables, tablesToOps } from '@/lib/ops';
import { buildSampleData, memberColor, sampleDataOps } from '@/lib/seed';
import type { Tables } from '@/lib/types';

type Theme = 'light' | 'dark' | 'system';

export function getTheme(): Theme {
  return (localStorage.getItem('rumah.theme') as Theme) || 'system';
}

export function applyTheme(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#121615' : '#f6f5f1');
}

export function SettingsPage() {
  const navigate = useNavigate();
  const { tables, config, sync, queue } = useApp();
  const me = useMe();
  const [theme, setTheme] = useState<Theme>(getTheme());
  const [connect, setConnect] = useState(false);
  const [edit, setEdit] = useState<{ kind: 'member' | 'location'; id?: string; name: string } | null>(null);

  useEffect(() => {
    localStorage.setItem('rumah.theme', theme);
    applyTheme(theme);
  }, [theme]);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ app: 'rumah', exportedAt: new Date().toISOString(), tables }, null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rumah-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as { tables?: Tables };
      if (!data.tables) throw new Error('Not a Rumah backup file.');
      if (!confirm('Merge this backup into your data? Rows with the same id are overwritten.')) return;
      commit(tablesToOps(normalizeTables(data.tables as never)));
      toast('Backup imported');
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const saveEdit = () => {
    if (!edit || !edit.name.trim()) return;
    const table = edit.kind === 'member' ? 'members' : 'locations';
    const id = edit.id ?? newId();
    const row: Record<string, unknown> = { id, name: edit.name.trim() };
    if (edit.kind === 'member' && !edit.id) row.color = memberColor(tables.members.length);
    commit([{ t: 'upsert', table, row: row as { id: string } }]);
    setEdit(null);
  };

  const removeEdit = () => {
    if (!edit?.id) return;
    if (edit.kind === 'member') {
      if (edit.id === me?.id) return alert("You can't remove yourself. Switch user first.");
      if (!confirm(`Remove ${edit.name}? Their past activity stays.`)) return;
      commit([{ t: 'delete', table: 'members', id: edit.id }]);
    } else {
      if (!confirm(`Remove location "${edit.name}"? Items there become "No location".`)) return;
      const ops = [{ t: 'delete' as const, table: 'locations' as const, id: edit.id }];
      const moved = tables.items
        .filter((i) => i.locationId === edit.id)
        .map((i) => ({ t: 'upsert' as const, table: 'items' as const, row: { id: i.id, locationId: '' } }));
      commit([...ops, ...moved]);
    }
    setEdit(null);
  };

  const addSample = () => {
    if (!confirm('Add the sample items, chores and history to your data? You can delete them later.')) return;
    const sample = buildSampleData(tables.members.length ? tables.members : [{ id: me?.id ?? newId(), name: 'Me', color: memberColor(0) }]);
    const existingLoc = new Map(tables.locations.map((l) => [l.name, l.id]));
    // Reuse existing locations with the same name.
    const locMap = new Map<string, string>();
    for (const l of sample.locations) {
      const ex = existingLoc.get(l.name);
      if (ex) locMap.set(l.id, ex);
    }
    sample.locations = sample.locations.filter((l) => !locMap.has(l.id));
    sample.items = sample.items.map((i) => ({ ...i, locationId: i.locationId ? locMap.get(i.locationId) ?? i.locationId : undefined }));
    sample.members = [];
    commit(tablesToOps(sample));
    toast('Sample data added');
  };

  const sample = useMemo(() => sampleDataOps(tables), [tables]);
  const removeSample = () => {
    const parts = [
      sample.items && `${sample.items} items`,
      sample.chores && `${sample.chores} chores`,
      sample.purchases && `${sample.purchases} purchases`,
      sample.shopping && `${sample.shopping} shopping list entries`,
    ].filter(Boolean);
    if (!confirm(`Remove the sample data (${parts.join(', ')}) and their history? Your own items, people and locations stay.`)) return;
    commitWithUndo(sample.ops, 'Sample data removed');
  };

  const reset = async () => {
    const msg =
      config.mode === 'sheets'
        ? 'Disconnect this device? Your data stays in the Google Sheet.'
        : 'Erase all Rumah data on this device? This cannot be undone. Export a backup first if needed.';
    if (!confirm(msg)) return;
    await appStore.reset();
    navigate('/');
  };

  return (
    <>
      <div className="flex items-center gap-2 pt-2">
        <IconButton label="Back" onClick={() => navigate(-1)} className="-ml-2">
          <ArrowLeft size={22} />
        </IconButton>
        <h1 className="text-xl font-semibold">Settings</h1>
      </div>

      <SectionTitle>Appearance</SectionTitle>
      <Segmented
        value={theme}
        onChange={setTheme}
        options={[
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
          { value: 'system', label: 'Auto' },
        ]}
      />

      <SectionTitle
        action={
          <Button size="sm" variant="ghost" onClick={() => setEdit({ kind: 'member', name: '' })}>
            <Plus size={15} /> Add
          </Button>
        }
      >
        Household
      </SectionTitle>
      <Card className="divide-y divide-line">
        {tables.members.map((m) => (
          <div key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <Avatar member={m} size={32} />
            <span className="flex-1 font-medium">{m.name}</span>
            {m.id === me?.id ? (
              <span className="flex items-center gap-1 text-xs font-medium text-accent">
                <Check size={14} /> This device
              </span>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => appStore.setConfig({ memberId: m.id })}>
                Switch to
              </Button>
            )}
            <IconButton label={`Edit ${m.name}`} onClick={() => setEdit({ kind: 'member', id: m.id, name: m.name })} className="h-8 w-8">
              <Pencil size={15} />
            </IconButton>
          </div>
        ))}
      </Card>

      <SectionTitle
        action={
          <Button size="sm" variant="ghost" onClick={() => setEdit({ kind: 'location', name: '' })}>
            <Plus size={15} /> Add
          </Button>
        }
      >
        Locations
      </SectionTitle>
      <Card className="divide-y divide-line">
        {tables.locations.length === 0 && <p className="px-4 py-3 text-sm text-ink-3">No locations yet.</p>}
        {tables.locations.map((l) => {
          const n = tables.items.filter((i) => i.locationId === l.id && !i.archived).length;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => setEdit({ kind: 'location', id: l.id, name: l.name })}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-muted/50"
            >
              <span className="font-medium">{l.name}</span>
              <span className="text-xs text-ink-3">{n} items</span>
            </button>
          );
        })}
      </Card>

      <SectionTitle>Reminders</SectionTitle>
      <Card className="p-4">
        <Field label="Warn me this many days before something runs out" hint="Individual items can override this.">
          <NumberInput value={config.bufferDays} onChange={(n) => appStore.setConfig({ bufferDays: Math.max(0, Math.round(n ?? 0)) })} min={0} className="w-28" />
        </Field>
      </Card>

      <SectionTitle>Notifications</SectionTitle>
      <NotificationsCard />

      <SectionTitle>Data</SectionTitle>
      <Card className="p-4">
        {config.mode === 'sheets' ? (
          <>
            <div className="mb-1 flex items-center gap-2">
              <Cloud size={18} className="text-accent" />
              <span className="font-medium">Google Sheets</span>
            </div>
            <p className="text-sm text-ink-3">
              {sync.status === 'error' || sync.status === 'offline'
                ? sync.error
                : sync.lastSync
                  ? `Last synced ${formatDate(sync.lastSync)} ${new Date(sync.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'Not synced yet'}
              {queue.length > 0 && ` · ${queue.length} change(s) waiting`}
            </p>
            <p className="mt-1 text-xs text-ink-3">
              Receipt scanning: {config.hasGemini ? 'ready' : 'add GEMINI_API_KEY in Script Properties'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void appStore.sync()}>
                <RefreshCw size={15} /> Sync now
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="font-medium">Stored on this device only</p>
            <p className="mt-0.5 text-sm text-ink-3">Connect a Google Sheet to share with your household and scan receipts.</p>
            <Button size="sm" variant="primary" className="mt-3" onClick={() => setConnect(true)}>
              <Cloud size={15} /> Connect Google Sheet
            </Button>
          </>
        )}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
          <Button size="sm" variant="outline" onClick={exportJson}>
            <Download size={15} /> Export backup
          </Button>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-line px-3 text-[13px] font-medium text-ink-2 hover:bg-muted">
            <Upload size={15} /> Import backup
            <input type="file" accept="application/json" className="hidden" onChange={(e) => void importJson(e.target.files?.[0])} />
          </label>
          {sample.ops.length > 0 ? (
            <Button size="sm" variant="danger" onClick={removeSample}>
              <Eraser size={15} /> Remove sample data
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={addSample}>
              <Plus size={15} /> Add sample data
            </Button>
          )}
        </div>
      </Card>

      <Button variant="danger" className="mt-6 w-full" onClick={() => void reset()}>
        <Trash2 size={16} /> {config.mode === 'sheets' ? 'Disconnect this device' : 'Erase data on this device'}
      </Button>
      <p className="mt-6 text-center text-xs text-ink-3">Rumah · v{__APP_VERSION__}</p>

      {edit && (
        <Sheet
          open
          onClose={() => setEdit(null)}
          title={`${edit.id ? 'Edit' : 'Add'} ${edit.kind === 'member' ? 'person' : 'location'}`}
          footer={
            <div className="flex gap-2">
              {edit.id && (
                <Button variant="danger" onClick={removeEdit}>
                  <Trash2 size={16} />
                </Button>
              )}
              <Button variant="primary" className="flex-1" onClick={saveEdit} disabled={!edit.name.trim()}>
                Save
              </Button>
            </div>
          }
        >
          <Field label="Name">
            <Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </Field>
        </Sheet>
      )}

      {connect && <ConnectSheet onClose={() => setConnect(false)} />}
    </>
  );
}

/** Move local data into a (new, empty) Google Sheet. */
function ConnectSheet({ onClose }: { onClose: () => void }) {
  const { tables } = useApp();
  const [url, setUrl] = useState('');
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setError(null);
    const cfg = { url: url.trim(), passcode };
    try {
      const ping = await api.ping(cfg);
      const { tables: raw } = await api.pull(cfg);
      const remote = normalizeTables(raw);
      let final: Tables = remote;
      if (remote.members.length === 0) {
        const ops = tablesToOps(tables);
        for (let i = 0; i < ops.length; i += 400) final = normalizeTables((await api.push(cfg, ops.slice(i, i + 400))).tables);
      } else if (!confirm(`"${ping.sheetName}" already has a household. Use its data instead of what's on this device?`)) {
        setBusy(false);
        return;
      }
      appStore.setConfig({
        mode: 'sheets',
        url: cfg.url,
        passcode,
        hasGemini: ping.hasGemini,
        memberId: remote.members.length === 0 ? appStore.getState().config.memberId : undefined,
      });
      appStore.replaceTables(final);
      toast('Connected to Google Sheets');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Connect Google Sheet"
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={go} disabled={busy || !url || !passcode}>
          {busy ? 'Connecting…' : 'Connect and upload'}
        </Button>
      }
    >
      <p className="mb-4 text-sm text-ink-2">
        If the Sheet is empty, everything on this device is uploaded to it. Then share the app link and passcode with your
        household.
      </p>
      <Field label="Apps Script web app URL">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" />
      </Field>
      <Field label="Household passcode">
        <Input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} />
      </Field>
      {error && <p className="text-sm text-danger">{error}</p>}
    </Sheet>
  );
}

/** Daily push reminders through the free ntfy app, sent by the Google Sheet. */
function NotificationsCard() {
  const { config } = useApp();
  const [n, setN] = useState<NotifySettings | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sheets = config.mode === 'sheets' && !!config.url;
  const cfg = { url: config.url, passcode: config.passcode };

  useEffect(() => {
    if (!sheets) return;
    api
      .getNotify(cfg)
      .then((r) => setN(r.notify))
      .catch((e: Error) => setError(e.message.includes('Unknown action') ? 'Update Code.gs in your Sheet to use notifications (see README).' : e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheets, config.url]);

  if (!sheets) {
    return (
      <Card className="p-4 text-sm text-ink-3">
        Daily push reminders are sent by your Google Sheet, so they need a connected Sheet (see Data below).
      </Card>
    );
  }

  const save = async (patch: Partial<NotifySettings>, label = 'Saving…') => {
    setBusy(label);
    setError(null);
    try {
      const r = await api.setNotify(cfg, patch);
      setN(r.notify);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('Sending…');
    setError(null);
    try {
      const r = await api.testNotify(cfg);
      toast(r.sent ? 'Sent. Check your iPhone.' : 'Sent');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const copy = (t: string) => {
    void navigator.clipboard?.writeText(t).then(() => toast('Copied'));
  };

  if (!n) {
    return <Card className="p-4 text-sm text-ink-3">{error ?? 'Loading…'}</Card>;
  }

  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <Bell size={18} className="text-accent" />
        <div className="flex-1">
          <p className="font-medium">Daily reminder</p>
          <p className="text-xs text-ink-3">What to buy, what&apos;s expiring and chores due. Works even when Rumah is closed.</p>
        </div>
        <Toggle checked={n.enabled} disabled={!!busy} onChange={(v) => void save({ enabled: v })} />
      </div>

      {n.enabled && (
        <div className="mt-4 space-y-3 border-t border-line pt-4 text-sm">
          <Field label="Send at">
            <Select value={n.hour} onChange={(e) => void save({ hour: Number(e.target.value) })} disabled={!!busy}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}
                </option>
              ))}
            </Select>
          </Field>
          <ol className="list-decimal space-y-2 pl-5 text-ink-2">
            <li>
              Install{' '}
              <a className="font-medium text-accent underline" href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noreferrer">
                ntfy
              </a>{' '}
              from the App Store (free) and allow notifications.
            </li>
            <li>
              Tap <b>+</b> and subscribe to this topic (everyone in the household can):
              <div className="mt-1.5 flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg bg-muted px-2.5 py-1.5 text-[13px]">{n.topic}</code>
                <Button size="sm" variant="outline" onClick={() => copy(n.topic)}>
                  <Copy size={14} /> Copy
                </Button>
              </div>
            </li>
            <li>
              <Button size="sm" onClick={() => void test()} disabled={!!busy}>
                <Send size={14} /> Send a test
              </Button>
            </li>
          </ol>
          <p className="text-xs text-ink-3">
            The topic name works like a password: anyone who knows it can read the reminders. Nothing is sent on days with nothing due.
          </p>
        </div>
      )}
      {busy && <p className="mt-2 text-xs text-ink-3">{busy}</p>}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </Card>
  );
}

function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${checked ? 'bg-accent' : 'bg-line'}`}
    >
      <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  );
}