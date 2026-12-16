import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, Cloud, Download, Pencil, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { appStore, commit, useApp, useMe } from '@/app/state';
import { Avatar, Button, Card, Field, IconButton, Input, NumberInput, SectionTitle, Segmented, Sheet } from '@/components/ui';
import { toast } from '@/components/toast';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { newId, normalizeTables, tablesToOps } from '@/lib/ops';
import { buildSampleData, memberColor } from '@/lib/seed';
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
          <Button size="sm" variant="outline" onClick={addSample}>
            <Plus size={15} /> Add sample data
          </Button>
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
