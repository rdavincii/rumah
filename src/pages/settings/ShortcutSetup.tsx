// Settings > Send photos to Rumah: set up the free "Log to Rumah" Apple Shortcut, for meals and receipts.
// iOS has no Web Share Target for home screen apps, so a Shortcut in the share sheet sends the photo
// straight to the Apps Script web app with a per-person token (never the passcode or an AI key).
import { useEffect, useState, type ReactNode } from 'react';
import { Copy } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { PageHeader } from '@/components/Layout';
import { Button, Group, ListRow } from '@/components/ui';
import { toast } from '@/components/toast';
import { api, type ShareStatus } from '@/lib/api';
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
  const [server, setServer] = useState<Omit<ShareStatus, 'ok'> | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setToken(savedShareToken(memberId));
    if (!cfg || !memberId) return;
    let live = true;
    api.shareStatus(cfg, memberId).then(
      (r) => live && setServer(r),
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
      setServer(r);
      toast('New token ready. Copy it into the Shortcut.');
    } catch (e) {
      toast(`Token not saved: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function removeToken() {
    if (!cfg || !memberId) return;
    if (!(await askConfirm({ title: 'Turn off the Shortcut?', message: 'It stops taking photos until you make a new token.', confirmLabel: 'Turn off', danger: true }))) return;
    setBusy(true);
    try {
      const r = await api.setShareToken(cfg, memberId, '');
      rememberShareToken(memberId, null);
      setToken(null);
      setServer(r);
      toast('Shortcut turned off');
    } catch (e) {
      toast(`Not turned off: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const elsewhere = !token && server?.hasToken;
  /** The script in the Sheet is from before receipts. */
  const oldScript = !!server && !server.receipts;

  return (
    <>
      <PageHeader title="Send photos to Rumah" back={{ to: '/settings', label: 'Settings' }} />
      <p className="mt-1 px-1 text-[15px] leading-5 text-ink-2">
        In Photos, share a picture to {`\u201c${SHORTCUT_NAME}\u201d`} and Rumah works out what it is{me?.name ? `, for ${me.name}` : ''}.
      </p>
      <dl className="mt-4 space-y-3 px-1 text-[15px] leading-5">
        <div>
          <dt className="font-semibold">A meal</dt>
          <dd className="text-ink-2">is logged straight away. It says {`\u201c${SHORTCUT_REVIEW_LABEL}\u201d`} in Meals until you open it and save.</dd>
        </div>
        <div>
          <dt className="font-semibold">A receipt</dt>
          <dd className="text-ink-2">waits on top of Money, under To check. Tap it to see every line, then save it. Nothing is added before that.</dd>
        </div>
      </dl>

      {!cfg ? (
        <Group className="mt-7" header="Not available yet">
          <p className="px-4 py-3 text-[15px] text-ink-2">Connect Rumah to your Google Sheet in Settings first. The Shortcut sends photos to the Sheet.</p>
        </Group>
      ) : (
        <>
          {oldScript && <UpdateScript />}
          <Group
            className="mt-7"
            header="Your token"
            footer={
              elsewhere
                ? 'Your Shortcut keeps working with that token, so you can leave it. Making a new one stops it: you would paste the new one into the Shortcut.'
                : 'Keep it private: anyone with it can send photos to Rumah in your name. It cannot open or read anything. Making a new token stops the old one.'
            }
          >
            <ListRow
              title={token ? <span className="block whitespace-normal break-all font-mono text-[15px]">{token}</span> : elsewhere ? 'Made on another device' : 'No token yet'}
              subtitle={(token || elsewhere) && server?.createdAt ? `${token ? 'Made ' : ''}${formatDate(new Date(server.createdAt), true)}` : undefined}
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

      <h2 className="mb-2 mt-7 text-lg font-semibold leading-7 ">Build the Shortcut</h2>
      <p className="mb-3 px-1 text-[15px] leading-5 text-ink-2">
        Apple only makes iCloud links for Shortcuts built on your own iPhone, so Rumah can{'\u2019'}t give you a ready-made one. It takes about
        three minutes in the Shortcuts app. If you already have it for meals, it takes receipts too: there is nothing to change in it.
      </p>
      <ol className="space-y-3 panel p-4 text-[15px] leading-5">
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
          <p className="mt-1.5 text-ink-2">Keep the word shareMeal exactly as it is. It covers receipts too.</p>
        </Step>
        <Step n={8}>
          Add <strong className="font-semibold">Show Notification</strong> and put the <strong className="font-semibold">Contents of URL</strong> variable in it. It shows something like {'\u201c'}Logged Nasi lemak, 640 kcal{'\u201d'} or {'\u201c'}Receipt from AEON, RM 82.40{'\u201d'}.
        </Step>
        <Step n={9}>
          Try it: in Photos, open a photo of a meal or a receipt, tap Share, then {`\u201c${SHORTCUT_NAME}\u201d`}. The first time, tap <strong className="font-semibold">Always Allow</strong> when asked
          to connect to script.google.com.
        </Step>
      </ol>
      <p className="mt-1.5 px-4 text-[13px] text-ink-3">
        Share one photo at a time. It takes about 10 to 30 seconds. A screenshot of an online receipt works too. If the AI is busy, the photo waits in Money and Rumah reads it when you open it. If Shortcuts says
        the data is too large, turn on Settings, Shortcuts, Advanced, Allow Sharing Large Amounts of Data.
      </p>
    </>
  );
}

/** The script in the Sheet has to be pasted by hand, so the newest one can be copied right here. */
function UpdateScript() {
  // Loaded before the tap: Safari only lets a page copy text right when it is tapped.
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    import('../../../apps-script/Code.gs?raw').then(
      (m) => setCode(m.default),
      () => {},
    );
  }, []);
  return (
    <section className="mt-7">
      <h2 className="mb-2 text-lg font-semibold leading-7">Update your Google script first</h2>
      <div className="panel p-4 text-[15px] leading-5">
        <p className="text-ink-2">The script in your Sheet only knows meals. With the new one it takes receipts too. This is easiest on a laptop: open this page there.</p>
        <Button variant="filled" className="mt-4 w-full" disabled={!code} onClick={() => code && void copy(code, 'Script')}>
          <Copy size={16} strokeWidth={1.75} aria-hidden /> Copy the new script
        </Button>
        <ol className="mt-4 space-y-3">
          <Step n={1}>Open your Rumah Google Sheet. Choose Extensions, then Apps Script.</Step>
          <Step n={2}>Click in the code, select all of it, and paste the new script over it. Save.</Step>
          <Step n={3}>
            Pick <strong className="font-semibold">setup</strong> next to Run and click Run. It adds the new Inbox tab and never deletes anything.
          </Step>
          <Step n={4}>
            Choose Deploy, Manage deployments, then the pencil. Set Version to <strong className="font-semibold">New version</strong> and click Deploy.
          </Step>
          <Step n={5}>Open this page again. This part is gone when it worked.</Step>
        </ol>
      </div>
    </section>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted font-rounded text-[13px] font-semibold">{n}</span>
      <div className="min-w-0 flex-1 pt-0.5">{children}</div>
    </li>
  );
}
