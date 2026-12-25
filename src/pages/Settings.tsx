import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellOff, Check, ChevronRight, ChevronsUpDown, Cloud, Download, Eraser, Pencil, Plus, RefreshCw, Send, Share, Trash2, Upload } from 'lucide-react';
import { appStore, commit, useApp, useMe } from '@/app/state';
import { Avatar, Button, Card, Chip, Field, IconButton, Input, NumberInput, Segmented, Select, Sheet, Switch, cx } from '@/components/ui';
import { PageHeader } from '@/components/Layout';
import { Logo } from '@/components/Logo';
import { CollapsibleSection } from '@/components/CollapsibleSection';
import { commitWithUndo, toast } from '@/components/toast';
import { api, type NotifyKind, type NotifySettings } from '@/lib/api';
import { currentSubscription, deviceLabel, pushSupport, subscribePush, unsubscribePush } from '@/lib/push';
import { formatDate } from '@/lib/dates';
import { newId, normalizeTables, tablesToOps } from '@/lib/ops';
import { buildSampleData, memberColor, sampleDataOps } from '@/lib/seed';
import type { Tables } from '@/lib/types';
import { ImportOldApps } from '@/components/ImportOldApps';
import { TabOrderSheet } from '@/components/TabOrderSheet';
import { WhatsNewSheet } from '@/components/WhatsNew';
import { DefaultPaymentSheet } from './money/DefaultPaymentSheet';
import { SoundSettings } from './settings/SoundSettings';
import { useMoneyPrefs } from './money/prefs';
import { defaultPaymentLabel } from '@/lib/moneyForm';
import { useUnitPrefs } from '@/lib/units';
import { askConfirm } from '@/features/me/ui/Confirm';
import { applyTheme, getTheme, type Theme } from '@/lib/theme';

export { applyTheme, getTheme };

// Settings rhythm: iOS inset grouped lists, 44pt rows (60 with a hint), hairlines that start at the text.
const HAIRLINE = 'border-sep';
const LIST = 'ios-list overflow-hidden';
const ROW = 'flex min-h-11 w-full items-center gap-3 px-4 text-left';
const ROW_TAP = 'transition-colors active:bg-muted';
const ROW_2 = cx('flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-2 text-left', ROW_TAP);

const PERSONAL_LINKS = [
  { to: '/food/settings', label: 'Calories & body', hint: 'Targets, goal, voice' },
  { to: '/food/library', label: 'My foods & recipes', hint: 'Saved foods and barcodes' },
  { to: '/me/settings', label: 'Habits, journal & rewards', hint: 'Reminders, XP, journal passcode' },
  { to: '/spending', label: 'Money & budgets', hint: 'Household and personal budgets' },
  { to: '/settings/shortcut', label: 'Send photos to Rumah', hint: 'Meals and receipts, with an iPhone Shortcut' },
] as const;

/** Section header for the non-list sections, same metrics as CollapsibleSection's header. */
function Heading({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2 mt-7 flex min-h-7 items-end">
      <h2 className="text-lg font-semibold leading-7 ">{children}</h2>
    </div>
  );
}

export function SettingsPage() {
  const navigate = useNavigate();
  const { tables, config, sync, queue } = useApp();
  const me = useMe();
  const [theme, setTheme] = useState<Theme>(getTheme());
  const [connect, setConnect] = useState(false);
  const [tabOrder, setTabOrder] = useState(false);
  const [whatsNew, setWhatsNew] = useState(false);
  const [defaultPay, setDefaultPay] = useState(false);
  const [moneyPrefs] = useMoneyPrefs(me?.id ?? '');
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
      if (!(await askConfirm({ title: 'Merge this backup?', message: 'It is added to your data. Things that are in both are replaced by the backup.', confirmLabel: 'Merge' }))) return;
      commit(tablesToOps(normalizeTables(data.tables as never)));
      toast('Backup imported');
    } catch (e) {
      toast(`Backup not imported: ${(e as Error).message}`);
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

  const removeEdit = async () => {
    if (!edit?.id) return;
    if (edit.kind === 'member') {
      if (edit.id === me?.id) return void toast("You can't remove yourself. Switch user first.");
      if (!(await askConfirm({ title: `Remove ${edit.name}?`, message: 'Their past activity stays.', confirmLabel: 'Remove', danger: true }))) return;
      commit([{ t: 'delete', table: 'members', id: edit.id }]);
    } else {
      if (!(await askConfirm({ title: `Remove ${edit.name}?`, message: 'Items there will show “No location”.', confirmLabel: 'Remove', danger: true }))) return;
      const ops = [{ t: 'delete' as const, table: 'locations' as const, id: edit.id }];
      const moved = tables.items
        .filter((i) => i.locationId === edit.id)
        .map((i) => ({ t: 'upsert' as const, table: 'items' as const, row: { id: i.id, locationId: '' } }));
      commit([...ops, ...moved]);
    }
    setEdit(null);
  };

  const addSample = async () => {
    if (!(await askConfirm({ title: 'Add sample data?', message: 'Sample items, chores and history are added to your data. You can remove them later.', confirmLabel: 'Add' }))) return;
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
  const itemsByLocation = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of tables.items) if (i.locationId && !i.archived) m.set(i.locationId, (m.get(i.locationId) ?? 0) + 1);
    return m;
  }, [tables.items]);
  const removeSample = async () => {
    const parts = [
      sample.items && `${sample.items} items`,
      sample.chores && `${sample.chores} chores`,
      sample.purchases && `${sample.purchases} purchases`,
      sample.shopping && `${sample.shopping} shopping list entries`,
    ].filter(Boolean);
    if (!(await askConfirm({ title: 'Remove the sample data?', message: `${parts.join(', ')} and their history will go. Your own items, people and locations stay.`, confirmLabel: 'Remove', danger: true }))) return;
    commitWithUndo(sample.ops, 'Sample data removed');
  };

  const reset = async () => {
    const ok = await askConfirm(
      config.mode === 'sheets'
        ? { title: 'Disconnect this device?', message: 'Your data stays in the Google Sheet.', confirmLabel: 'Disconnect', danger: true }
        : { title: 'Erase everything?', message: 'All Rumah data on this device goes. This cannot be undone. Export a backup first if you may need it.', confirmLabel: 'Erase', danger: true },
    );
    if (!ok) return;
    await appStore.reset();
    navigate('/');
  };

  return (
    <>
      <PageHeader title="Settings" back={{ to: -1, label: 'Back' }} />

      <Heading>Appearance</Heading>
      <Segmented
        aria-label="Appearance"
        value={theme}
        onChange={setTheme}
        options={[
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
          { value: 'system', label: 'Auto' },
        ]}
      />
      <Card className="mt-3">
        <button type="button" onClick={() => setTabOrder(true)} className={ROW_2}>
          <span className="min-w-0">
            <span className="block">Tab bar order</span>
            <span className="block text-[13px] text-ink-3">Drag to reorder. You can also long-press a tab.</span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-ink-3/70" />
        </button>
      </Card>
      {tabOrder && <TabOrderSheet onClose={() => setTabOrder(false)} />}

      <Heading>Sounds</Heading>
      <SoundSettings />

      <CollapsibleSection
        id="settings.household"
        title="Household"
        count={tables.members.length}
        onAdd={() => setEdit({ kind: 'member', name: '' })}
        addLabel="Add person"
      >
        <Card className={cx(LIST, '[--sep-inset:60px]')}>
          {tables.members.length === 0 && <p className={cx(ROW, 'text-sm text-ink-3')}>No one yet</p>}
          {tables.members.map((m) => (
            <div key={m.id} className={cx(ROW, 'pr-2')}>
              <Avatar member={m} size={32} />
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              {m.id === me?.id ? (
                <span className="flex h-9 shrink-0 items-center gap-1 px-2 text-[15px] text-ink-3">
                  <Check size={14} /> This device
                </span>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => appStore.setConfig({ memberId: m.id })}>
                  Switch to
                </Button>
              )}
              <IconButton label={`Edit ${m.name}`} onClick={() => setEdit({ kind: 'member', id: m.id, name: m.name })} className="h-9 w-9 shrink-0">
                <Pencil size={16} />
              </IconButton>
            </div>
          ))}
        </Card>
      </CollapsibleSection>

      <CollapsibleSection
        id="settings.locations"
        title="Locations"
        count={tables.locations.length}
        onAdd={() => setEdit({ kind: 'location', name: '' })}
        addLabel="Add location"
      >
        <Card className={LIST}>
          {tables.locations.length === 0 && <p className={cx(ROW, 'text-sm text-ink-3')}>No locations yet</p>}
          {tables.locations.map((l) => {
            const n = itemsByLocation.get(l.id) ?? 0;
            return (
              <button key={l.id} type="button" onClick={() => setEdit({ kind: 'location', id: l.id, name: l.name })} className={cx(ROW, ROW_TAP, 'justify-between')}>
                <span className="min-w-0 truncate">{l.name}</span>
                <span className="shrink-0 text-[17px] text-ink-3">
                  {n} {n === 1 ? 'item' : 'items'}
                </span>
              </button>
            );
          })}
        </Card>
      </CollapsibleSection>

      <CollapsibleSection id="settings.personal" title="Personal" count={PERSONAL_LINKS.length + 1}>
        <Card className={LIST}>
          {PERSONAL_LINKS.map((l) => (
            <button key={l.to} type="button" onClick={() => navigate(l.to)} className={ROW_2}>
              <span className="min-w-0">
                <span className="block">{l.label}</span>
                <span className="block text-[13px] text-ink-3">{l.hint}</span>
              </span>
              <ChevronRight size={18} className="shrink-0 text-ink-3/70" />
            </button>
          ))}
          <button type="button" onClick={() => setDefaultPay(true)} disabled={!me} className={ROW_2}>
            <span className="min-w-0">
              <span className="block">Default payment</span>
              <span className="block text-[13px] text-ink-3">Picked first when you add spending or log food</span>
            </span>
            <span className="flex min-w-0 shrink items-center gap-1">
              <span className="truncate text-[17px] text-ink-3">{defaultPaymentLabel(moneyPrefs) || 'None'}</span>
              <ChevronRight size={18} className="shrink-0 text-ink-3/70" />
            </span>
          </button>
        </Card>
        {defaultPay && me && <DefaultPaymentSheet memberId={me.id} onClose={() => setDefaultPay(false)} />}
        <p className="mt-1.5 px-4 text-[13px] text-ink-3">These apply to {me?.name ?? 'the person using this device'}</p>
      </CollapsibleSection>

      <Heading>Reminders</Heading>
      <Card className="p-4">
        <Field label="Warn me this many days before something runs out" hint="Individual items can override this">
          <NumberInput value={config.bufferDays} onChange={(n) => appStore.setConfig({ bufferDays: Math.max(0, Math.round(n ?? 0)) })} min={0} className="w-28" aria-label="Days of warning before something runs out" inputMode="numeric" />
        </Field>
      </Card>

      <Heading>Units</Heading>
      <UnitsCard />

      <Heading>Notifications</Heading>
      <NotificationsCard />

      <Heading>Data</Heading>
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
              {queue.length > 0 && <span className="tabular-nums">{`, ${queue.length} ${queue.length === 1 ? 'change' : 'changes'} waiting`}</span>}
            </p>
            <p className="mt-1 text-xs text-ink-3">
              <AiStatus />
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
        <div className={cx('mt-4 flex flex-wrap gap-2 border-t pt-4', HAIRLINE)}>
          <Button size="sm" variant="outline" onClick={exportJson}>
            <Download size={15} /> Export backup
          </Button>
          <label className="hit-44 inline-flex h-8.5 cursor-pointer items-center gap-2 rounded-xl bg-muted px-3 text-[15px] font-medium text-accent focus-within:ring-2 focus-within:ring-accent">
            <Upload size={15} /> Import backup
            <input type="file" accept="application/json" className="sr-only" onChange={(e) => void importJson(e.target.files?.[0])} />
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

      <Heading>Bring in old apps</Heading>
      <ImportOldApps />

      <Button variant="danger" size="lg" className="mt-7 w-full" onClick={() => void reset()}>
        <Trash2 size={16} /> {config.mode === 'sheets' ? 'Disconnect this device' : 'Erase data on this device'}
      </Button>
      <button
        type="button"
        onClick={() => setWhatsNew(true)}
        className="mx-auto mt-6 flex min-h-11 flex-col items-center justify-center rounded-xl px-4 text-[13px] text-ink-3"
      >
        <Logo size={64} />
        <span className="mt-3">Rumah, v{__APP_VERSION__}</span>
        <span className="font-medium text-accent">What's new</span>
      </button>
      <WhatsNewSheet open={whatsNew} onClose={() => setWhatsNew(false)} />
      <p className="mx-auto mt-2 max-w-[300px] px-4 text-center text-[13px] leading-[18px] text-ink-3">
        Muscle map shapes from{' '}
        <a href="https://github.com/giavinh79/react-body-highlighter" target="_blank" rel="noopener noreferrer" className="text-accent">
          react-body-highlighter
        </a>{' '}
        by GV79, MIT licence
      </p>

      {edit && (
        <Sheet
          open
          onClose={() => setEdit(null)}
          title={`${edit.id ? 'Edit' : 'Add'} ${edit.kind === 'member' ? 'person' : 'location'}`}
          footer={
            <div className="flex gap-2">
              {edit.id && (
                <Button variant="danger" aria-label={`Remove ${edit.name || (edit.kind === 'member' ? 'person' : 'location')}`} onClick={removeEdit}>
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
            <Input name="name" autoComplete="off" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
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
      // A first upload that stopped half-way (weak signal) leaves the Sheet partly filled. Remember
      // that it is ours, so trying again finishes the upload instead of offering to replace this
      // phone's data with the partial copy. Sending the same rows again is harmless.
      const UPLOADING = 'rumah.uploadingTo';
      const resuming = localStorage.getItem(UPLOADING) === cfg.url;
      const uploaded = remote.members.length === 0 || resuming;
      if (uploaded) {
        localStorage.setItem(UPLOADING, cfg.url);
        const ops = tablesToOps(tables);
        for (let i = 0; i < ops.length; i += 400) final = normalizeTables((await api.push(cfg, ops.slice(i, i + 400))).tables);
        localStorage.removeItem(UPLOADING);
      } else if (!(await askConfirm({ title: 'Use the data in this Sheet?', message: `“${ping.sheetName}” already has a household. Its data will replace what is on this device.`, confirmLabel: 'Use the Sheet', danger: true }))) {
        setBusy(false);
        return;
      }
      appStore.setConfig({
        mode: 'sheets',
        url: cfg.url,
        passcode,
        hasGemini: ping.hasGemini,
        memberId: uploaded ? appStore.getState().config.memberId : undefined,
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
        <Input type="password" name="passcode" autoComplete="current-password" value={passcode} onChange={(e) => setPasscode(e.target.value)} />
      </Field>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </Sheet>
  );
}

/** Daily reminders sent by the Google Sheet straight to Rumah (Web Push). No other app needed. */
function NotificationsCard() {
  const { config, tables } = useApp();
  const me = useMe();
  const [n, setN] = useState<NotifySettings | null>(null);
  const [thisId, setThisId] = useState<string | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sheets = config.mode === 'sheets' && !!config.url;
  const cfg = { url: config.url, passcode: config.passcode };
  const support = pushSupport();

  useEffect(() => {
    if (!sheets) return;
    // Load the Sheet's key now, so "Turn on" can ask for permission immediately on tap (iOS requires that).
    api
      .getNotify(cfg)
      .then((r) => setN(r.notify))
      .catch((e: Error) =>
        setError(e.message.includes('Unknown action') || e.message.includes('publicKey') ? 'Update Code.gs in your Sheet to use notifications (see README).' : e.message),
      );
    void currentSubscription().then(async (s) => {
      setEndpoint(s?.endpoint ?? null);
      setThisId(s ? await endpointId(s.endpoint) : null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheets, config.url]);

  if (!sheets) {
    return (
      <Card className="p-4 text-sm text-ink-3">
        Daily reminders are sent by your Google Sheet, so they need a connected Sheet (see Data below). The app icon still shows how many things to buy.
      </Card>
    );
  }

  if (support === 'needs-home-screen') {
    return (
      <Card className="p-4 text-sm">
        <div className="mb-2 flex items-center gap-2 font-medium">
          <Bell size={18} className="text-accent" /> Add Rumah to your Home Screen first
        </div>
        <ol className="list-decimal space-y-2 pl-5 text-ink-2">
          <li>
            In Safari, tap <span className="font-medium text-ink">Share</span> <Share size={14} className="inline align-[-2px]" />, then <span className="font-medium text-ink">Add to Home Screen</span>.
          </li>
          <li>Open Rumah from the new Home Screen icon.</li>
          <li>Come back here and turn notifications on.</li>
        </ol>
        <p className="mt-2 text-xs text-ink-3">iPhone only allows notifications for apps on the Home Screen (iOS 16.4 or newer).</p>
      </Card>
    );
  }
  if (support === 'unsupported') {
    return <Card className="p-4 text-sm text-ink-3">This browser can&apos;t receive notifications. On iPhone, update to iOS 16.4 or newer.</Card>;
  }

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const turnOn = () =>
    run('Turning on…', async () => {
      if (!n) throw new Error('Still loading. Try again in a moment.');
      const sub = await subscribePush(n.publicKey); // must be the first await after the tap
      const r = await api.savePushDevice(cfg, sub.toJSON(), me?.id, deviceLabel(me?.name));
      let s = r.notify;
      if (!s.enabled) s = (await api.setNotify(cfg, { enabled: true })).notify;
      setN(s);
      setEndpoint(sub.endpoint);
      setThisId(r.id);
      toast('Notifications on for this device');
    });

  const turnOff = () =>
    run('Turning off…', async () => {
      const ep = (await unsubscribePush()) ?? endpoint;
      if (ep) setN((await api.removePushDevice(cfg, ep)).notify);
      setEndpoint(null);
      setThisId(null);
      toast('Notifications off for this device');
    });

  const test = () =>
    run('Sending…', async () => {
      const r = await api.testNotify(cfg, endpoint ?? undefined);
      toast(r.sent ? 'Sent. It should arrive in a few seconds.' : 'Nothing sent');
    });

  const save = (patch: { enabled?: boolean; hour?: number; kinds?: NotifyKind[] }) =>
    run('Saving…', async () => {
      setN((await api.setNotify(cfg, patch)).notify);
    });

  if (!n) return <Card className="p-4 text-sm text-ink-3"><span role={error ? 'alert' : 'status'}>{error ?? 'Loading…'}</span></Card>;

  const on = !!thisId && n.devices.some((d) => d.id === thisId);
  const memberName = (id: string) => tables.members.find((m) => m.id === id)?.name;

  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <Bell size={18} className="text-accent" />
        <div className="flex-1">
          <p className="font-medium">Daily reminder</p>
          <p className="text-xs text-ink-3">What to buy, what&apos;s expiring and chores due. Arrives even when Rumah is closed.</p>
        </div>
      </div>

      {!on ? (
        <div className="mt-4">
          <Button className="w-full" onClick={() => void turnOn()} disabled={!!busy}>
            <Bell size={16} /> Turn on for this {deviceLabel().toLowerCase() === 'iphone' ? 'iPhone' : 'device'}
          </Button>
          {support === 'denied' && (
            <p className="mt-2 text-xs text-warn">Notifications are blocked. Turn them on in iPhone Settings › Notifications › Rumah.</p>
          )}
        </div>
      ) : (
        <div className={cx('mt-4 space-y-3 border-t pt-4 text-sm', HAIRLINE)}>
          <div className="flex items-center justify-between gap-3">
            <span>Send every day</span>
            <Toggle label="Send every day" checked={n.enabled} disabled={!!busy} onChange={(v) => void save({ enabled: v })} />
          </div>
          {n.enabled && (
            <div>
              <p className="mb-2 text-[13px] font-medium text-ink-2">Tell me about</p>
              <div className="flex flex-wrap gap-2">
                {KIND_OPTIONS.map(([k, label]) => {
                  const kinds = n.kinds ?? KIND_OPTIONS.map(([x]) => x);
                  const on = kinds.includes(k);
                  return (
                    <Chip
                      key={k}
                      active={on}
                      onClick={() => {
                        const next = on ? kinds.filter((x) => x !== k) : [...kinds, k];
                        if (!next.length) return toast('Keep at least one, or switch the reminder off');
                        void save({ kinds: next });
                      }}
                    >
                      {on && <Check size={14} />} {label}
                    </Chip>
                  );
                })}
              </div>
              <p className="mt-1 text-xs text-ink-3">Only sent on days when one of these has something to do</p>
            </div>
          )}
          {n.enabled && (
            <Field label="At">
              <Select value={n.hour} onChange={(e) => void save({ hour: Number(e.target.value) })} disabled={!!busy}>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void test()} disabled={!!busy}>
              <Send size={14} /> Send a test
            </Button>
            <Button size="sm" variant="outline" onClick={() => void turnOff()} disabled={!!busy}>
              <BellOff size={14} /> Turn off here
            </Button>
          </div>
          <p className="text-xs text-ink-3">These settings are shared by everyone in the household</p>
        </div>
      )}

      {n.devices.length > 0 && (
        <div className={cx('mt-4 border-t pt-4', HAIRLINE)}>
          <p className="mb-1 text-xs font-medium text-ink-3">Getting reminders</p>
          <ul className="space-y-1 text-sm text-ink-2">
            {n.devices.map((d) => (
              <li key={d.id} className="flex items-center gap-2">
                <Check size={14} className="text-ok" />
                <span className="min-w-0 flex-1 truncate">
                  {d.label || memberName(d.memberId) || 'Device'}
                  {d.id === thisId ? ' (this one)' : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {busy && <p role="status" className="mt-2 text-xs text-ink-3">{busy}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </Card>
  );
}

const KIND_OPTIONS: [NotifyKind, string][] = [
  ['shopping', 'Shopping to do'],
  ['chores', 'Chores due'],
  ['expiring', 'Expiring items'],
  ['personal', 'My habits, check-ins & to-dos'],
  ['bills', 'Bills due'],
];

/** Same id the Sheet uses for a device: base64url(SHA-256(endpoint)), first 16 chars. */
async function endpointId(endpoint: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)));
  return btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(0, 16);
}

/** One list row whose value opens the phone's own picker (an invisible native select over the row). */
function PickRow<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const shown = options.find((o) => o.value === value)?.label ?? value;
  return (
    <label className={cx(ROW, ROW_TAP, 'relative justify-between')}>
      <span className="min-w-0 truncate">{label}</span>
      <span className="flex min-w-0 shrink items-center gap-1">
        <span className="truncate text-[17px] text-ink-3">{shown}</span>
        <ChevronsUpDown size={16} className="shrink-0 text-ink-3/70" aria-hidden="true" />
      </span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-base opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Settings → Units: how nutrition is entered, metric or imperial, kcal or kJ. Saved on this device. */
function UnitsCard() {
  const [prefs, setPrefs] = useUnitPrefs();
  return (
    <>
      <Card className={LIST}>
        <PickRow
          label="Nutrition values"
          value={prefs.basis}
          onChange={(basis) => setPrefs({ basis })}
          options={[
            { value: 'serving', label: 'Per serving' },
            { value: 'unit', label: 'Per whole pack' },
            { value: '100g', label: 'Per 100 g' },
          ]}
        />
        <PickRow
          label="Measurements"
          value={prefs.system}
          onChange={(system) => setPrefs({ system })}
          options={[
            { value: 'metric', label: 'Metric' },
            { value: 'imperial', label: 'Imperial' },
          ]}
        />
        <PickRow
          label="Energy"
          value={prefs.energy}
          onChange={(energy) => setPrefs({ energy })}
          options={[
            { value: 'kcal', label: 'kcal' },
            { value: 'kj', label: 'kJ' },
          ]}
        />
      </Card>
      <p className="mt-1.5 px-4 text-[13px] leading-[18px] text-ink-3">Saved on this device. Each item can still use its own basis</p>
    </>
  );
}

function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <Switch checked={checked} onChange={onChange} disabled={disabled} aria-label={label} />
  );
}
/** Live AI status from the Sheet: Gemini (+ Gemma on the same key), plus the free GitHub Models and Groq backups. */
function AiStatus() {
  const { config } = useApp();
  const [s, setS] = useState<{ gemini: boolean; github: boolean; groq: boolean } | null>(null);
  useEffect(() => {
    if (config.mode !== 'sheets' || !config.url) return;
    let live = true;
    api
      .ping({ url: config.url, passcode: config.passcode ?? '' })
      .then((p) => {
        if (!live) return;
        const gemini = p.hasGeminiKey ?? p.hasGemini;
        setS({ gemini, github: !!p.hasGithub, groq: !!p.hasGroq });
        if (config.hasGemini !== p.hasGemini) appStore.setConfig({ hasGemini: p.hasGemini });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.mode, config.url]);
  if (!s) return <>AI scanning: {config.hasGemini ? 'ready' : 'checking…'}</>;
  const link = (href: string, text: string) => (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent underline">
      {text}
    </a>
  );
  const used = [s.gemini && 'Gemini + Gemma', s.github && 'GitHub Models', s.groq && 'Groq'].filter(Boolean) as string[];
  if (!used.length) return <>AI scanning: off. Add GEMINI_API_KEY, or a free GITHUB_MODELS_TOKEN / GROQ_API_KEY, in Script Properties.</>;
  return (
    <>
      AI scanning: {used.join(', then ')}.
      {!s.github && (
        <>
          {' '}For a free backup, create a fine-grained token with Models: read at{' '}
          {link('https://github.com/settings/personal-access-tokens', 'github.com')} and add it as GITHUB_MODELS_TOKEN.
        </>
      )}
      {!s.groq && (
        <>
          {' '}Free Groq key (also used for voice): {link('https://console.groq.com/keys', 'console.groq.com')}, as GROQ_API_KEY.
        </>
      )}
      {!s.gemini && <> Add GEMINI_API_KEY for the fastest scans.</>}
    </>
  );
}