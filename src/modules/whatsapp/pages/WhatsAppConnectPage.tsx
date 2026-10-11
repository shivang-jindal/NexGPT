import * as React from 'react';
import {
  QrCode,
  PlugZap,
  Unplug,
  RefreshCw,
  ShieldCheck,
  CheckCircle2,
  Terminal,
  ExternalLink,
  Copy,
  Check,
} from 'lucide-react';
import { useWorkOSWholesalerStore } from '@/store/workosStore';
import { Badge, Button, Empty } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import {
  getBridgeStatus,
  requestQr,
  logoutBridge,
  SIDECAR_URL,
  type BridgeStatus,
} from '../bridge';
import { fetchInbound } from '../bridge';
import { cn } from '@/shared/utils/cn';

/**
 * True when running as the packaged desktop app rather than from source.
 *
 * The two cases need different wording. Installed, the messaging engine is started by
 * the app itself and the user must never be told to open a terminal — telling someone
 * who installed a desktop app to run npm was the wrong instruction, not merely
 * inconvenient. From source there is genuinely no other way to start it.
 */
const isPackaged =
  typeof window !== 'undefined' &&
  // The name must match electron/preload.cjs, which exposes `workosDesktop`. Guessing
  // at a different global would silently evaluate false and put the npm instruction
  // back on the installed app's screen.
  Boolean((window as unknown as { workosDesktop?: { isDesktop?: boolean } }).workosDesktop?.isDesktop);

const STATE_TONE: Record<BridgeStatus['state'], string> = {
  ready: 'text-ink-500',
  authenticated: 'text-ink-500',
  qr: 'text-ink-700',
  connecting: 'text-ink-700',
  stopped: 'text-ink-500',
  disconnected: 'text-ink-700',
  conflict: 'text-ink-700',
  error: 'text-rose-300',
  unavailable: 'text-ink-600',
};

const STATE_LABEL: Record<BridgeStatus['state'], string> = {
  ready: 'Linked and ready',
  authenticated: 'Authenticated',
  qr: 'Scan this QR in WhatsApp',
  connecting: 'Connecting…',
  stopped: 'Stopped',
  disconnected: 'Disconnected',
  conflict: 'Signed in elsewhere',
  error: 'Error',
  unavailable: 'Bridge not running',
};

/**
 * Links a WhatsApp account through the local bridge.
 *
 * The bridge keeps its own connection to WhatsApp, so **nothing needs to stay
 * open in a browser** — not this page, not web.whatsapp.com. You scan once and
 * the session is reused.
 */
export const WhatsAppConnectPage: React.FC = () => {
  const { audienceContacts, whatsappMessageLogs, setWhatsAppSession } =
    useWorkOSWholesalerStore();

  const [status, setStatus] = React.useState<BridgeStatus | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [inbound, setInbound] = React.useState<Array<{ id: string | null; from: string; body: string }>>([]);

  /** Poll the bridge so the QR and connection state stay live. */
  const refresh = React.useCallback(async () => {
    const s = await getBridgeStatus();
    setStatus(s);
    return s;
  }, []);

  React.useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (!alive) return;
      await refresh();
    };
    void tick();
    const id = window.setInterval(tick, 2000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [refresh]);

  // While a QR is on screen, poll faster so pairing feels immediate.
  React.useEffect(() => {
    if (status?.state !== 'qr') return;
    const id = window.setInterval(() => void refresh(), 1200);
    return () => window.clearInterval(id);
  }, [status?.state, refresh]);

  // Mirror the bridge state into the persisted session so other screens agree.
  React.useEffect(() => {
    if (!status) return;
    if (status.state === 'ready') {
      setWhatsAppSession({
        status: 'connected',
        connectedAt: new Date().toISOString(),
        userId: status.pushName ?? undefined,
        platform: 'whatsapp-web.js bridge',
        lastError: undefined,
      });
    } else if (status.state === 'error' && status.error) {
      setWhatsAppSession({ status: 'error', lastError: status.error });
    }
  }, [status, setWhatsAppSession]);

  const startPairing = async () => {
    setBusy(true);
    const s = await requestQr();
    setStatus(s);
    setBusy(false);
  };

  const unlink = async () => {
    setBusy(true);
    const s = await logoutBridge();
    setStatus(s);
    setBusy(false);
    setWhatsAppSession({ status: 'disconnected', connectedAt: undefined });
  };

  const loadInbound = async () => {
    const msgs = await fetchInbound(25);
    setInbound(msgs);
  };

  const state = status?.state ?? 'unavailable';
  const linked = status?.connected ?? false;

  return (
    <PageBody className="max-w-5xl">
      <PageHeader
        eyebrow="WhatsApp"
        eyebrowIcon={<PlugZap className="h-3.5 w-3.5" />}
        title="Connection"
        description="Link a WhatsApp account once, then campaigns send automatically. WhatsApp does not need to stay open anywhere."
        actions={
          <Button variant="secondary" onClick={() => void refresh()} leftIcon={<RefreshCw className="h-4 w-4" />}>
            Refresh
          </Button>
        }
      />

      {/* bridge status */}
      <Panel
        className="mb-4"
        title="Bridge status"
        actions={
          <Badge variant={linked ? 'success' : state === 'unavailable' ? 'muted' : 'warning'}>
            {STATE_LABEL[state]}
          </Badge>
        }
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className={cn('text-sm font-semibold uppercase tracking-wide', STATE_TONE[state])}>
              {STATE_LABEL[state]}
            </p>
            {status?.pushName && linked ? (
              <p className="mt-1 text-sm text-ink-600">
                Linked as <span className="font-semibold text-ink-900">{status.pushName}</span>
              </p>
            ) : (
              <p className="mt-1 text-xs text-ink-500">
                {state === 'unavailable'
                  ? isPackaged
                    ? 'The messaging engine is starting. It usually takes a few seconds.'
                    : 'The messaging engine is not running. Start it with: npm run sidecar'
                  : 'No account linked on this machine.'}
              </p>
            )}
            {status?.error ? (
              <p className="mt-1 text-xs text-rose-300">{status.error}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              leftIcon={<QrCode className="h-4 w-4" />}
              loading={busy}
              disabled={linked}
              onClick={() => void startPairing()}
            >
              {linked ? 'Linked' : 'Link with QR'}
            </Button>
            <Button
              variant="outline"
              leftIcon={<Unplug className="h-4 w-4" />}
              disabled={!linked || busy}
              onClick={() => void unlink()}
            >
              Unlink
            </Button>
          </div>
        </div>

        {state === 'unavailable' ? (
          <div className="mt-4 rounded-xl border border-white/[0.12] bg-white/[0.08] p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-700">
              <Terminal className="h-4 w-4" />
              The messaging engine is not running
            </p>
            <p className="mt-1.5 text-sm text-ink-700">
              {isPackaged
                ? 'This should start by itself. If it does not, close NexGPT completely and open it again — the engine is started when the app launches, and stopped when it closes.'
                : 'You are running from source, so the engine is not started automatically. Open a second terminal in the project folder and run:'}
            </p>
            {!isPackaged ? (
              <div className="mt-2 flex items-center gap-2">
                <code className="flex-1 rounded-lg bg-surface px-3 py-2 font-mono text-xs text-ink-800">
                  npm run sidecar
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText('npm run sidecar');
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  }}
                  className="rounded-lg border border-white/[0.14] bg-surface p-2 text-ink-700 hover:bg-white/[0.10]"
                  aria-label="Copy command"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
            ) : null}
            <p className="mt-2 text-xs text-ink-700">
              {isPackaged
                ? 'Nothing to install and no commands to run — the engine ships inside the app.'
                : 'This page will pick it up automatically — no reload needed.'}
            </p>
          </div>
        ) : null}

        {state === 'qr' && status?.qr ? (
          <div className="mt-4 flex flex-col items-center gap-3">
            <div className="rounded-xl2 border-2 border-dashed border-white/[0.14] bg-surface p-3">
              <img src={status.qr} alt="WhatsApp pairing QR code" className="h-56 w-56" />
            </div>
            <p className="max-w-sm text-center text-sm text-ink-600">
              On your phone: <strong>Settings → Linked devices → Link a device</strong>, then scan
              this code. It expires in about 20 seconds — it refreshes on its own.
            </p>
          </div>
        ) : null}

        {linked ? (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-white/[0.12] bg-white/[0.10] p-3 text-xs text-ink-500">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Programmatic sending is active. Campaigns will be delivered automatically with
              throttling — no pop-ups and no tapping.
            </span>
          </div>
        ) : null}
      </Panel>

      {/* inbound feed */}
      <Panel
        className="mb-4"
        title="Live inbox"
        description="Messages the bridge receives while linked. Stays empty until the account is paired."
        actions={
          <Button size="sm" variant="secondary" onClick={() => void loadInbound()}>
            Refresh
          </Button>
        }
      >
        {inbound.length === 0 ? (
          <Empty
            title="Nothing received yet"
            description={
              linked
                ? 'Messages sent to your linked number will appear here.'
                : 'Link your account to start receiving messages.'
            }
            icon={<QrCode className="h-6 w-6" />}
          />
        ) : (
          <ul className="space-y-2">
            {inbound.map((m, i) => (
              <li key={m.id ?? i} className="rounded-xl border border-white/10 p-3">
                <p className="font-mono text-xs text-ink-500">{m.from}</p>
                <p className="mt-0.5 text-sm text-ink-800">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* stats + safety */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Contacts', value: audienceContacts.length },
          { label: 'Blocked', value: audienceContacts.filter((c) => c.blocked).length },
          { label: 'Logged messages', value: whatsappMessageLogs.length },
          { label: 'Send mode', value: linked ? 'Automatic' : 'Manual links' },
        ].map((s) => (
          <div key={s.label} className="card px-4 py-3">
            <div className="text-xl font-bold text-ink-900">{s.value}</div>
            <div className="text-[11px] uppercase tracking-wider text-ink-500">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-white/[0.12] bg-white/[0.08] p-4 text-xs text-ink-700">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          <strong>Send responsibly.</strong> Use this only with people who have opted in to receive
          your messages. Bulk messaging to numbers that have not consented can get your number
          banned. The app ships with <strong>dry-run on by default</strong> for exactly this
          reason — turn it off only when you are confident.
        </span>
      </div>

      <p className="mt-4 text-center text-xs text-ink-600">
        Bridge endpoint: <code className="font-mono">{SIDECAR_URL}</code> ·{' '}
        <a
          href="https://github.com/pedrosaldiverno/WhatsApp-Version"
          target="_blank"
          rel="noreferrer noopener"
          className="underline underline-offset-2"
        >
          version source
          <ExternalLink className="mr-0.5 inline h-3 w-3" />
        </a>
      </p>
    </PageBody>
  );
};
