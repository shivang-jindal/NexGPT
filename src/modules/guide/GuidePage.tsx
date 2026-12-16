import * as React from 'react';
import {
  BookOpen,
  Terminal,
  QrCode,
  KeyRound,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Package,
  Play,
} from 'lucide-react';
import { useGeminiKeyStore } from '@/store/geminiKeyStore';
import {
  FREE_GEMINI_MODELS,
  GEMINI_KEY_URL,
  DEFAULT_FREE_MODEL,
} from '@/modules/ai/utils/geminiClient';
import { SIDECAR_URL, getBridgeStatus } from '../whatsapp/bridge';
import { Badge, Button } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { cn } from '@/shared/utils/cn';

/**
 * In-app setup guide.
 *
 * Written as a task list rather than prose: each section ends with something
 * the user can verify on screen.
 */
export const GuidePage: React.FC = () => {
  const keys = useGeminiKeyStore((s) => s.keys);
  const [bridgeUp, setBridgeUp] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    let alive = true;
    const probe = async () => {
      const s = await getBridgeStatus();
      if (alive) setBridgeUp(s.state !== 'unavailable');
    };
    void probe();
    const id = window.setInterval(probe, 4000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const liveKeys = keys.filter((k) => !k.exhausted).length;

  return (
    <PageBody className="max-w-4xl">
      <PageHeader
        eyebrow="Help"
        eyebrowIcon={<BookOpen className="h-3.5 w-3.5" />}
        title="Setup guide"
        description="Two things to connect: a WhatsApp account (so you can message buyers) and a free Gemini key (so the assistant works). Follow them in order."
      />

      {/* ---------- 0. start the app ---------- */}
      <Panel className="mb-4" title="Step 0 · Start everything">
        <p className="text-sm text-ink-600">
          The app needs two processes: the web UI and the WhatsApp bridge. One command runs both.
        </p>
        <Code>npm install
npm run dev:all</Code>
        <p className="mt-3 text-sm text-ink-600">
          Then open <code className="rounded bg-night-800 px-1 font-mono text-xs">http://localhost:5173</code>.
          You should see the NexGPT sidebar on the left.
        </p>
        <div className="mt-3 rounded-xl border border-white/10 bg-surface-soft p-3 text-xs text-ink-600">
          <p className="font-semibold text-ink-800">Prefer separate terminals?</p>
          <Code>npm run dev      # terminal 1{'\n'}npm run sidecar  # terminal 2</Code>
        </div>
      </Panel>

      {/* ---------- 1. whatsapp ---------- */}
      <Panel
        className="mb-4"
        title="Step 1 · Link WhatsApp"
        actions={
          <Badge variant={bridgeUp ? 'success' : 'muted'}>
            {bridgeUp === null ? 'checking…' : bridgeUp ? 'bridge running' : 'bridge not running'}
          </Badge>
        }
      >
        <p className="text-sm text-ink-600">
          Go to <strong>WhatsApp → Connect</strong>. That page polls the bridge and tells you
          exactly which step you are on.
        </p>

        <List
          steps={[
            <>
              Run <code className="rounded bg-night-800 px-1 font-mono text-xs">npm run sidecar</code>{' '}
              (or use <code className="rounded bg-night-800 px-1 font-mono text-xs">npm run dev:all</code>).
              The Connect page turns green and reads <em>Bridge status</em>.
            </>,
            <>
              Press <strong>Link with QR</strong>. A QR code appears on screen.
            </>,
            <>
              On your <strong>phone</strong>: open WhatsApp → <strong>Settings → Linked devices → Link a
              device</strong> → scan the code with your camera.
            </>,
            <>
              Within a few seconds the page flips to{' '}
              <strong>Linked and ready</strong> and shows your display name.
            </>,
          ]}
        />

        <Callout tone="info" title="Do I need to leave WhatsApp open?">
          No. The bridge holds its own connection to WhatsApp's servers. Once paired you can close
          web.whatsapp.com, close this page, and even lock your phone. The only thing that must stay
          running is the <code className="rounded bg-night-800 px-1 font-mono text-xs text-ink-700">npm run sidecar</code>{' '}
          process. Your session is stored in{' '}
          <code className="rounded bg-night-800 px-1 font-mono text-xs text-ink-700">sidecar/.auth/</code>, so you
          only ever scan once.
        </Callout>

        <Callout tone="warning" title="First run only: the bridge needs a Chromium binary">
          <code className="rounded bg-night-800 px-1 font-mono text-xs text-ink-700">whatsapp-web.js</code> drives a
          headless browser to speak WhatsApp&apos;s protocol. If npm skipped its postinstall step, run{' '}
          <code className="rounded bg-night-800 px-1 font-mono text-xs text-ink-700">
            npx puppeteer browsers install chrome
          </code>{' '}
          once. After that the binary is cached.
        </Callout>

        <Callout tone="warning" title="If the QR expires">
          It refreshes automatically every ~20 seconds. Press <strong>Link with QR</strong> again for
          a fresh one. If you get <em>Authentication failed</em>, stop the bridge, delete the{' '}
          <code className="rounded bg-night-800 px-1 font-mono text-xs text-ink-700">sidecar/.auth/</code> folder,
          and start it again.
        </Callout>

        <p className="mt-4 text-sm text-ink-600">
          Bridge endpoint: <code className="rounded bg-night-800 px-1 font-mono text-xs">{SIDECAR_URL}</code>.
          To run it on another machine, set{' '}
          <code className="rounded bg-night-800 px-1 font-mono text-xs">workos::sidecar-url</code> in
          this browser&apos;s localStorage.
        </p>
      </Panel>

      {/* ---------- 2. gemini ---------- */}
      <Panel
        className="mb-4"
        title="Step 2 · Add a free Gemini key"
        actions={
          <Badge variant={liveKeys > 0 ? 'success' : 'muted'}>
            {liveKeys > 0 ? `${liveKeys} usable key${liveKeys === 1 ? '' : 's'}` : 'no keys'}
          </Badge>
        }
      >
        <p className="text-sm text-ink-600">
          The assistant sidebar (the thin tab on the right edge, or{' '}
          <kbd>⌘J</kbd> / <kbd>Ctrl+J</kbd>) is the AI. It needs a free Google AI Studio key.
        </p>

        <List
          steps={[
            <>
              Open{' '}
              <a
                href={GEMINI_KEY_URL}
                target="_blank"
                rel="noreferrer noopener"
                className="font-medium text-brand-700 underline underline-offset-2"
              >
                Google AI Studio → Get API key
              </a>
              . Sign in with any Google account — the free tier needs no billing card.
            </>,
            <>
              Click <strong>Create API key</strong>, pick any project, and copy the key. It starts
              with <code className="rounded bg-night-800 px-1 font-mono text-xs">AIza…</code>
            </>,
            <>
              In NexGPT open <strong>AI → Gemini keys</strong> (or the sidebar →{' '}
              <strong>API key pool</strong> → <strong>Add another key</strong>).
            </>,
            <>
              Give it a label like <em>Personal</em> or <em>Work</em>, paste the key, and press{' '}
              <strong>Verify &amp; save</strong>. A 4-token test request runs first; the key is only
              saved if it answers.
            </>,
            <>
              Open the sidebar and send a message. The reply footer shows{' '}
              <em>answered by &lt;your label&gt;</em>.
            </>,
          ]}
        />

        <Callout tone="success" title="Free tier only — enforced in code">
          Requests are hard-restricted to{' '}
          {FREE_GEMINI_MODELS.map((m, i) => (
            <React.Fragment key={m}>
              {i > 0 ? ', ' : ''}
              <code className="rounded bg-night-800 px-1 font-mono text-xs text-ink-700">{m}</code>
            </React.Fragment>
          ))}
          . The default is <code className="rounded bg-night-800 px-1 font-mono text-xs text-ink-700">{DEFAULT_FREE_MODEL}</code>.
          A paid model cannot be selected — the client rejects it even if a stale value was saved
          earlier — so usage cannot generate a charge.
        </Callout>

        <Callout tone="info" title="Running low on free quota? Add a second key.">
          Free-tier quotas are per project, so a second key from a different Google account doubles
          your headroom. Add as many as you like in the sidebar.{' '}
          <strong>Rotation is automatic:</strong> the moment a key returns a quota error (HTTP 429)
          it is marked <em>out of quota</em> and the next key takes over — no failed request reaches
          you. Exhausted keys show a{' '}
          <RefreshCw className="inline h-3 w-3" /> button so you can revive one after topping up.
        </Callout>

        <p className="mt-4 text-xs text-ink-500">
          Keys are stored only in this browser&apos;s localStorage. They are never sent anywhere
          except Google&apos;s API in the <code className="font-mono">x-goog-api-key</code> header, and
          never included in exports.
        </p>
      </Panel>

      {/* ---------- 3. other providers ---------- */}
      <Panel className="mb-4" title="Step 3 · Other AI providers (optional)">
        <p className="text-sm text-ink-600">
          Gemini is the only provider with first-class key rotation, because it is the one with a
          dependable free tier. For anything else, the app still works — point it at any
          OpenAI-compatible endpoint:
        </p>
        <List
          steps={[
            <>
              <strong>AI → Web clients</strong> lists browser-based options (ChatGPT, Gemini web,
              OpenRouter, Ollama) with one-click links and a <strong>Register as provider</strong>{' '}
              button.
            </>,
            <>
              <strong>Ollama</strong> runs fully offline: install it, run{' '}
              <code className="rounded bg-night-800 px-1 font-mono text-xs">ollama serve</code>, then{' '}
              <code className="rounded bg-night-800 px-1 font-mono text-xs">ollama pull llama3.1</code>.
              Nothing leaves your machine.
            </>,
            <>
              Any OpenAI-compatible API works by setting a <strong>base URL</strong> and key on the
              provider record.
            </>,
          ]}
        />
      </Panel>

      {/* ---------- 4. first campaign ---------- */}
      <Panel className="mb-4" title="Step 4 · Send your first campaign">
        <List
          steps={[
            <>
              <strong>WhatsApp → Audience</strong>: add contacts. Numbers are validated and stored as{' '}
              <code className="rounded bg-night-800 px-1 font-mono text-xs">+919876543210</code>.
              Group them into a segment.
            </>,
            <>
              <strong>WhatsApp → Templates</strong>: write a message with{' '}
              <code className="rounded bg-night-800 px-1 font-mono text-xs">{'{{name}}'}</code> and{' '}
              <code className="rounded bg-night-800 px-1 font-mono text-xs">{'{{item}}'}</code>{' '}
              placeholders. Use <strong>Preview</strong> to check the substitution.
            </>,
            <>
              <strong>WhatsApp → Campaigns</strong>: new campaign → pick the segment → keep{' '}
              <strong>Dry run</strong> <em>on</em> for the first run and press <strong>Run</strong>.
              Every recipient is logged; nothing is sent.
            </>,
            <>
              Check <strong>Message Logs</strong>. Happy with it? Open the campaign, switch{' '}
              <strong>Dry run</strong> off, and run again. With the bridge linked, messages go out
              automatically, throttled, with per-recipient retry.
            </>,
          ]}
        />
        <Callout tone="warning" title="Only message people who opted in">
          Unsolicited bulk messaging violates WhatsApp&apos;s Terms of Service and can get your
          number banned. Dry-run exists so you can check the audience before anything leaves.
        </Callout>
      </Panel>

      {/* ---------- consent, official API, terms ---------- */}
      <Panel className="mb-4" title="Step 5 · Consent, official sending, and your terms">
        <List
          steps={[
            <>
              <strong>Consent is required.</strong> Every contact starts as <em>not opted in</em>,
              and campaigns skip anyone who has not opted in. Toggle the consent badge on{' '}
              <strong>WhatsApp → Audience</strong> only after the person has agreed. Opting someone
              out takes precedence and is recorded with a timestamp.
            </>,
            <>
              <strong>WhatsApp → Official API</strong> sends through Meta&apos;s supported Business
              Platform using approved templates. Pick a template, fill its values, preview it, then
              tick <em>Approve this external send</em> before sending. A send without that approval is
              refused by both the screen and the backend.
            </>,
            <>
              <strong>Terms and risks.</strong> The documents you accepted at sign-in are listed in{' '}
              <strong>Settings → Terms, risks &amp; consent</strong>. You can revoke them there:
              revoking blocks the app until you read and accept the current version again.
            </>,
            <>
              <strong>Back up often.</strong> Settings → storage backup saves your records to disk or
              the local backend. Resetting demo data replaces your records and asks you to type a
              confirmation phrase.
            </>,
          ]}
        />
        <Callout tone="info" title="Why the throttle cannot be turned off">
          WhatsApp bans numbers that send too fast, so the app enforces at least one second between
          messages even if a screen asks for less. Duplicate sends are prevented by a key that
          survives a restart.
        </Callout>
      </Panel>

      {/* ---------- supabase ---------- */}
      <Panel className="mb-4" title="Optional · Connect a Supabase project">
        <p className="text-sm text-ink-500">
          Supabase is the intended primary relational store. The app runs fully without it — this
          only wires up the connection. There is no database schema yet, so nothing is queried.
        </p>
        <List
          steps={[
            <>
              Create a project at{' '}
              <a
                className="text-brand-600 underline underline-offset-2 hover:text-brand-500"
                href="https://supabase.com/dashboard"
                target="_blank"
                rel="noreferrer noopener"
              >
                supabase.com/dashboard
              </a>
              , then copy <strong>Project URL</strong> and the <strong>publishable</strong> key
              from <em>Project Settings → API</em>.
            </>,
            <>
              Copy <code className="rounded bg-night-800 px-1 font-mono text-xs">.env.example</code>{' '}
              to <code className="rounded bg-night-800 px-1 font-mono text-xs">.env.local</code> and
              fill in{' '}
              <code className="rounded bg-night-800 px-1 font-mono text-xs">
                VITE_SUPABASE_URL
              </code>{' '}
              and{' '}
              <code className="rounded bg-night-800 px-1 font-mono text-xs">
                VITE_SUPABASE_PUBLISHABLE_KEY
              </code>
              .
            </>,
            <>
              Restart <code className="rounded bg-night-800 px-1 font-mono text-xs">npm run dev</code>{' '}
              — Vite reads env files only at startup.
            </>,
            <>
              Open <strong>Settings → Supabase → Test connection</strong>. It checks the auth
              service and the data API separately, so a wrong key is distinguishable from a network
              problem.
            </>,
          ]}
        />
        <Callout tone="warning" title="Never put the service-role key in a VITE_ variable">
          The <code className="font-mono">VITE_</code> prefix means &quot;ship this to the
          browser&quot;. Only the publishable key belongs there — it is safe <em>because</em> Row
          Level Security decides what it may read. The service-role key bypasses RLS entirely; keep
          it in <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code>, which the backend
          reads and the browser never sees. The app refuses a privileged key in a public variable
          and warns if the service-role slot holds a weaker key.
        </Callout>
      </Panel>

      {/* ---------- quick reference ---------- */}
      <Panel title="Quick reference">
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { icon: <Terminal className="h-4 w-4" />, cmd: 'npm run dev:all', what: 'Web UI + bridge' },
            { icon: <Play className="h-4 w-4" />, cmd: 'npm run dev', what: 'Web UI only' },
            { icon: <QrCode className="h-4 w-4" />, cmd: 'npm run sidecar', what: 'Bridge only' },
            { icon: <Package className="h-4 w-4" />, cmd: 'npm run build', what: 'Production build' },
          ].map((c) => (
            <div key={c.cmd} className="flex items-center gap-3 rounded-xl border border-white/10 p-3">
              <span className="text-ink-600">{c.icon}</span>
              <div className="min-w-0">
                <code className="block truncate font-mono text-xs font-semibold text-ink-900">
                  {c.cmd}
                </code>
                <span className="text-[11px] text-ink-500">{c.what}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 space-y-2 text-sm">
          {[
            ['⌘J / Ctrl+J', 'Toggle the Gemini sidebar'],
            ['⌘K / Ctrl+K', 'Global search'],
            ['⌘⇧K', 'Quick capture'],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center gap-3">
              <kbd className="shrink-0 rounded-md border border-white/10 bg-night-900 px-2 py-0.5 text-[11px] font-medium text-ink-700">
                {k}
              </kbd>
              <span className="text-ink-600">{v}</span>
            </div>
          ))}
        </div>
      </Panel>

      <div className="mt-4 flex justify-center">
        <Button
          variant="secondary"
          leftIcon={<RefreshCw className="h-4 w-4" />}
          onClick={() => window.location.reload()}
        >
          Re-check my setup
        </Button>
      </div>
    </PageBody>
  );
};

/* ---------- local presentational helpers ---------- */

/** Preformatted block for shell commands. */
const Code: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <pre className="mt-2 overflow-x-auto rounded-xl border border-white/10 bg-night-900 px-4 py-3 font-mono text-xs leading-relaxed text-ink-800">
    {children}
  </pre>
);

/** Numbered task list with a leading rail. */
const List: React.FC<{ steps: React.ReactNode[] }> = ({ steps }) => (
  <ol className="mt-3 space-y-3">
    {steps.map((s, i) => (
      <li key={i} className="flex gap-3 text-sm leading-relaxed text-ink-700">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-bold text-brand-700">
          {i + 1}
        </span>
        <span className="min-w-0 pt-0.5">{s}</span>
      </li>
    ))}
  </ol>
);

function Callout({
  tone,
  title,
  children,
}: {
  tone: 'info' | 'warning' | 'success';
  title: string;
  children: React.ReactNode;
}) {
  const map = {
    info: 'border-white/[0.12] bg-white/[0.10] text-ink-500',
    warning: 'border-white/[0.12] bg-white/[0.08] text-ink-700',
    success: 'border-white/[0.12] bg-white/[0.10] text-ink-500',
  } as const;
  const icon = {
    info: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />,
    warning: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />,
    success: <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />,
  } as const;

  return (
    <div className={cn('mt-4 rounded-xl border p-4 text-sm', map[tone])}>
      <p className="flex items-start gap-2 font-semibold">
        {icon[tone]}
        {title}
      </p>
      <div className="mt-1.5 leading-relaxed [&_code]:text-[11px]">{children}</div>
    </div>
  );
}
