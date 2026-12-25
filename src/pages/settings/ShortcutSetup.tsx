// Settings > Log meals from Photos: set up the free "Log to Rumah" Apple Shortcut.
// iOS has no Web Share Target for home screen apps, so a Shortcut in the share sheet sends the photo
// straight to the Apps Script web app with a per-person token (never the passcode or an AI key).
import { useEffect, useState, type ReactNode } from 'react';
import { Copy } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { PageHeader } from '@/components/Layout';
import { Button, Group, ListRow } from '@/components/ui';
import { toast } from '@/components/toast';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { askConfirm } from '@/features/me/ui/Confirm';
import { SHORTCUT_NAME, SHORTCUT_REVIEW_LABEL, newShareToken, rememberShareToken, savedShareToken } from '@/lib/shareShortcut';

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
  } catch {
    toast(`Couldn\u2019t copy. Press and hold the ${what.toLowerCase()} to copy it.`);
  }
}

export function ShortcutSetupPage() {
  const { config } = useApp();
  const me = useMe();
  const memberId = me?.id;
  const cfg = config.mode === 'sheets' && config.url ? { url: config.url, passcode: config.passcode } : null;
  const [token, setToken] = useState<string | null>(() => savedShareToken(memberId));
  const [server, setServer] = useState<{ hasToken: boolean; createdAt: number | null } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setToken(savedShareToken(memberId));
    if (!cfg || !memberId) return;
    let live = true;
    api.shareStatus(cfg, memberId).then(
      (r) => live && setServer({ hasToken: r.hasToken, createdAt: r.createdAt }),
      () => live && setServer(null),
    );
    return () => {
      live = false;
    };
  }, [memberId, cfg?.url, cfg?.passcode]);

  async function makeToken() {
    if (!cfg || !memberId) return;
    if (token && !(await askConfirm({ title: 'Make a new token?', message: 'The Shortcut stops working until you paste the new one into it.', confirmLabel: 'New token' }))) return;
    setBusy(true);
    const next = newShareToken();
    try {
      const r = await api.setShareToken(cfg, memberId, next);
      rememberShareToken(memberId, next);
      setToken(next);
      setServer({ hasToken: r.hasToken, createdAt: r.createdAt });
      toast('New token ready. Copy it into the Shortcut.');
    } catch (e) {
      toast(`Token not saved: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function removeToken() {
    if (!cfg || !memberId) return;
    if (!(await askConfirm({ title: 'Turn off the Shortcut?', message: 'It stops logging meals until you make a new token.', confirmLabel: 'Turn off', danger: true }))) return;
    setBusy(true);
    try {
      await api.setShareToken(cfg, memberId, '');
      rememberShareToken(memberId, null);
      setToken(null);
      setServer({ hasToken: false, createdAt: null });
      toast('Shortcut turned off');
    } catch (e) {
      toast(`Not turned off: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const elsewhere = !token && server?.hasToken;

  return (
    <>
      <PageHeader title="Log meals from Photos" back={{ to: '/settings', label: 'Settings' }} />
      <p className="mt-1 px-1 text-[15px] leading-5 text-ink-2">
        Share a meal photo from Photos to {`\u201c${SHORTCUT_NAME}\u201d`}. Rumah keeps the photo, guesses the meal with AI and logs it
        for you{me?.name ? ` (${me.name})` : ''}. It shows in Food marked {`\u201c${SHORTCUT_REVIEW_LABEL}\u201d`} until you open it and save.
      </p>

      {!cfg ? (
        <Group className="mt-7" header="Not available yet">
          <p className="px-4 py-3 text-[15px] text-ink-2">Connect Rumah to your Google Sheet in Settings first. The Shortcut sends photos to the Sheet.</p>
        </Group>
      ) : (
        <>
          <Group
            className="mt-7"
            header="Your token"
            footer={
              elsewhere
                ? `A token was made on another device${server?.createdAt ? ` on ${formatDate(new Date(server.createdAt), true)}` : ''}. Make a new one to see it here.`
                : 'Keep it private: anyone with it can log meals for you, nothing else. Making a new token stops the old one.'
            }
          >
            <ListRow
              title={token ? <span className="block whitespace-normal break-all font-mono text-[15px]">{token}</span> : 'No token yet'}
              subtitle={token && server?.createdAt ? `Made ${formatDate(new Date(server.createdAt), true)}` : undefined}
              trailing={
                token ? (
                  <Button size="sm" variant="plain" onClick={() => void copy(token, 'Token')} aria-label="Copy token">
                    <Copy size={16} strokeWidth={1.75} aria-hidden /> Copy
                  </Button>
                ) : undefined
              }
            />
            <ListRow
              title="Web app URL"
              subtitle={<span className="font-mono">{cfg.url}</span>}
              trailing={
                <Button size="sm" variant="plain" onClick={() => void copy(cfg.url, 'URL')} aria-label="Copy web app URL">
                  <Copy size={16} strokeWidth={1.75} aria-hidden /> Copy
                </Button>
              }
            />
          </Group>
          <div className="mt-3 grid gap-2">
            <Button variant={token ? 'tinted' : 'filled'} onClick={() => void makeToken()} disabled={busy || !memberId}>
              {busy ? 'Saving\u2026' : token || elsewhere ? 'Make a new token' : 'Make token'}
            </Button>
            {(token || server?.hasToken) && (
              <Button variant="destructive" onClick={() => void removeToken()} disabled={busy}>
                Turn off the Shortcut
              </Button>
            )}
          </div>
        </>
      )}

      <h2 className="mb-2 mt-7 text-[22px] font-semibold leading-7 tracking-tight">Build the Shortcut</h2>
      <p className="mb-3 px-1 text-[15px] leading-5 text-ink-2">
        Apple only makes iCloud links for Shortcuts built on your own iPhone, so Rumah can{'\u2019'}t give you a ready-made one. It takes about
        three minutes in the Shortcuts app:
      </p>
      <ol className="space-y-3 rounded-2xl bg-surface p-4 text-[15px] leading-5">
        <Step n={1}>Open Shortcuts, tap +, and name the new Shortcut {`\u201c${SHORTCUT_NAME}\u201d`}.</Step>
        <Step n={2}>
          Tap the info button (Details) and turn on <strong className="font-semibold">Show in Share Sheet</strong>. At the top, tap the blue input types and leave only <strong className="font-semibold">Images</strong>{' '}
          on.
        </Step>
        <Step n={3}>
          Add <strong className="font-semibold">Get Images from Input</strong> (input: Shortcut Input).
        </Step>
        <Step n={4}>
          Add <strong className="font-semibold">Convert Image</strong>, set to <strong className="font-semibold">JPEG</strong>.
        </Step>
        <Step n={5}>
          Add <strong className="font-semibold">Resize Image</strong>: width <strong className="font-semibold">1024</strong>, height Auto.
        </Step>
        <Step n={6}>
          Add <strong className="font-semibold">Base64 Encode</strong> (the Encode action). Tap the arrow and set Line Breaks to <strong className="font-semibold">None</strong>.
        </Step>
        <Step n={7}>
          Add <strong className="font-semibold">Get Contents of URL</strong>. Paste the web app URL. Tap the arrow: Method <strong className="font-semibold">POST</strong>, Request Body <strong className="font-semibold">JSON</strong>, then add four Text
          fields:
          <ul className="mt-1.5 space-y-1 text-ink-2">
            <li>
              <span className="font-mono">action</span>: shareMeal
            </li>
            <li>
              <span className="font-mono">token</span>: your token from above
            </li>
            <li>
              <span className="font-mono">image</span>: the Base64 Encoded variable
            </li>
            <li>
              <span className="font-mono">time</span>: the Current Date variable; tap it, choose Date Format ISO 8601 and turn on Include ISO 8601 Time
            </li>
          </ul>
        </Step>
        <Step n={8}>
          Add <strong className="font-semibold">Show Notification</strong> and put the <strong className="font-semibold">Contents of URL</strong> variable in it. It shows something like {'\u201c'}Logged Nasi lemak, 640 kcal
          {'\u201d'}.
        </Step>
        <Step n={9}>
          Try it: in Photos, open a meal photo, tap Share, then {`\u201c${SHORTCUT_NAME}\u201d`}. The first time, tap <strong className="font-semibold">Always Allow</strong> when asked
          to connect to script.google.com.
        </Step>
      </ol>
      <p className="mt-1.5 px-4 text-[13px] text-ink-3">
        Share one photo at a time. It takes about 10 to 30 seconds. If the AI is busy, the photo is still saved as a meal to check. If Shortcuts says
        the data is too large, turn on Settings, Shortcuts, Advanced, Allow Sharing Large Amounts of Data.
      </p>
    </>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted font-rounded text-[13px] font-semibold tabular-nums">{n}</span>
      <div className="min-w-0 flex-1 pt-0.5">{children}</div>
    </li>
  );
}
