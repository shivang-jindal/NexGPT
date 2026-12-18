import * as React from 'react';
import {
  Settings,
  Database,
  Terminal,
  HardDrive,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Download,
  Trash2,
} from 'lucide-react';
import {
  checkBackend,
  getTerminalConfig,
  setTerminalEnabled,
  runCommand,
  listStorage,
  readStorage,
  writeStorage,
  type TerminalConfig,
  type RunResult,
  type StorageEntry,
} from '../whatsapp/backend';
import { useWorkOSWholesalerStore, restoreWholesalerSnapshot } from '@/store/workosStore';
import { restoreWorkOS } from '@/shared/store/persistence';
import { useWorkOSStore as useProjects } from '@/shared/store/useWorkOSStore';
import { Badge, Button, Select, Empty } from '@/shared/components/ui';
import { PageBody, PageHeader, Panel } from '@/shared/components/layout/Page';
import { formatRelative } from '@/shared/utils/date';
import { cn } from '@/shared/utils/cn';
import { getSupabaseConfig, probeSupabaseConnection, type ProbeResult } from '@/shared/services/supabase';
import {
  getSupabaseBackendStatus,
  type SupabaseBackendStatus,
} from '../whatsapp/backend';
import { TypedConfirm } from '@/shared/components/TypedConfirm';
import { CompliancePanel } from '@/modules/compliance/CompliancePanel';
import { useTermsAcceptance } from '@/modules/compliance/useTermsAcceptance';
import { useUid } from '@/modules/auth/authContext';

/** One-click operations so the operator never opens a terminal. */
const PRESETS: Array<{ id: string; label: string; command: string; args: string[]; blurb: string }> = [
  {
    id: 'node-version',
    label: 'Check Node version',
    command: 'node',
    args: ['--version'],
    blurb: 'Confirms the runtime the backend is using.',
  },
  {
    id: 'npm-version',
    label: 'Check npm version',
    command: 'npm',
    args: ['--version'],
    blurb: 'Confirms the package manager is on PATH.',
  },
  {
    id: 'git-status',
    label: 'Show git status',
    command: 'git',
    args: ['status', '--short'],
    blurb: 'Which files are modified in the project.',
  },
];

export const SettingsPage: React.FC = () => {
  const wholesalers = useWorkOSWholesalerStore();
  const projects = useProjects();
  const uid = useUid();
  const terms = useTermsAcceptance(uid);
  const [reviewingTerms, setReviewingTerms] = React.useState(false);

  // Revoking here blocks the app immediately. The Shell's gate reads the same
  // localStorage key; a same-tab change needs a reload to be re-evaluated.

  // Resolved once at mount: the env vars are inlined at build time, so they
  // cannot change without a restart.
  const [sbConfigured, setSbConfigured] = React.useState(false);
  const [sbHost, setSbHost] = React.useState<string | null>(null);
  const [sbBackend, setSbBackend] = React.useState<SupabaseBackendStatus | null>(null);
  const [probe, setProbe] = React.useState<ProbeResult | null>(null);
  const [probing, setProbing] = React.useState(false);

  const [backendUp, setBackendUp] = React.useState<boolean | null>(null);
  const [term, setTerm] = React.useState<TerminalConfig | null>(null);
  const [result, setResult] = React.useState<RunResult | null>(null);
  const [running, setRunning] = React.useState<string | null>(null);
  const [docs, setDocs] = React.useState<StorageEntry[]>([]);
  const [dataDir, setDataDir] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    const status = await checkBackend();
    setBackendUp(status.available);
    if (!status.available) return;
    try {
      const [cfg, listing] = await Promise.all([getTerminalConfig(), listStorage()]);
      setTerm(cfg);
      setDocs(listing.keys);
      setDataDir(listing.dataDir);
    } catch {
      setTerm(null);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 6000);
    return () => window.clearInterval(id);
  }, [refresh]);

  // Env vars are inlined at build time, so this resolves once and cannot
  // change until the dev server restarts.
  React.useEffect(() => {
    const cfg = getSupabaseConfig();
    setSbConfigured(cfg.ok);
    if (cfg.ok) {
      try {
        setSbHost(new URL(cfg.config.url).host);
      } catch {
        setSbHost(null);
      }
    }
    void getSupabaseBackendStatus().then(setSbBackend);
  }, []);

  const runProbe = async () => {
    setProbing(true);
    try {
      setProbe(await probeSupabaseConnection());
    } catch (err) {
      // The probe documents itself as non-throwing, but an unhandled rejection
      // from a click handler would leave the spinner running with no
      // explanation, so treat any escape as a reported failure.
      setProbe({
        outcome: 'failed',
        host: null,
        steps: [],
        summary:
          err instanceof Error
            ? `The connection test failed unexpectedly: ${err.message}`
            : 'The connection test failed unexpectedly.',
      });
    } finally {
      setProbing(false);
    }
  };

  const toggleTerminal = async () => {
    if (!term) return;
    setBusy(true);
    try {
      const res = await setTerminalEnabled(!term.enabled);
      setTerm((t) => (t ? { ...t, enabled: res.enabled } : t));
      setNotice(
        res.enabled
          ? 'Terminal access granted. Only the allow-listed commands can run.'
          : 'Terminal access revoked. Commands will be refused now.',
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not change the setting.');
    } finally {
      setBusy(false);
    }
  };

  const run = async (preset: (typeof PRESETS)[number]) => {
    setRunning(preset.id);
    setResult(null);
    try {
      setResult(await runCommand(preset.command, preset.args));
    } catch (err) {
      setResult({
        ok: false,
        command: preset.command,
        argv: preset.args,
        error: err instanceof Error ? err.message : 'Command failed.',
      });
    } finally {
      setRunning(null);
    }
  };

  /** Mirrors both domain slices to disk in one click. */
  const exportToDisk = async () => {
    setBusy(true);
    try {
      const projectState = projects;
      const wholesalerState = wholesalers;
      await writeStorage('projects', {
        projects: projectState.projects,
        tasks: projectState.tasks,
        requirements: projectState.requirements,
        findings: projectState.findings,
        screenshots: projectState.screenshots,
        blockers: projectState.blockers,
        decisions: projectState.decisions,
        snapshots: projectState.snapshots,
        lessons: projectState.lessons,
        insights: projectState.insights,
        timelineEvents: projectState.timelineEvents,
        deadlines: projectState.deadlines,
        dependencies: projectState.dependencies,
        notes: projectState.notes,
        currentProjectId: projectState.currentProjectId,
        savedAt: new Date().toISOString(),
      });
      await writeStorage('wholesaler', {
        whatsappSession: wholesalerState.whatsappSession,
        stockItems: wholesalerState.stockItems,
        stockChangeLogs: wholesalerState.stockChangeLogs,
        audienceContacts: wholesalerState.audienceContacts,
        audienceLists: wholesalerState.audienceLists,
        messageTemplates: wholesalerState.messageTemplates,
        whatsappCampaigns: wholesalerState.whatsappCampaigns,
        whatsappMessageLogs: wholesalerState.whatsappMessageLogs,
        automationRules: wholesalerState.automationRules,
        automationLogs: wholesalerState.automationLogs,
        outOfStockPrompts: wholesalerState.outOfStockPrompts,
        restockEntries: wholesalerState.restockEntries,
        aiProviders: wholesalers.aiProviders,
        aiChatSessions: wholesalers.aiChatSessions,
        activeAiChatId: wholesalers.activeAiChatId,
        localAuditLogs: wholesalers.localAuditLogs,
        appSettings: wholesalerState.appSettings,
        savedAt: new Date().toISOString(),
      });
      setNotice('Saved both datasets to disk.');
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  /**
   * Restores a dataset previously written by "Save everything now".
   *
   * This used to read the document, throw its contents away and call
   * `resetDemo()`, which replaced live data with the demo seed while telling
   * the operator the stored dataset had loaded. It now actually applies the
   * snapshot, and reports failure rather than success if storage rejected it.
   */
  const restore = async (key: string) => {
    setBusy(true);
    try {
      const doc = await readStorage<Record<string, unknown>>(key);
      if (!doc.exists || !doc.data) {
        setNotice(`Nothing stored under "${key}".`);
        return;
      }

      const savedAt =
        typeof doc.data.savedAt === 'string'
          ? new Date(doc.data.savedAt).toLocaleString()
          : 'an unknown date';

      if (key === 'projects') {
        if (!restoreWorkOS(doc.data)) {
          setNotice('Browser storage rejected the restore. Your current data is untouched.');
          return;
        }
        projects.hydrate();
        setNotice(`Restored the project dataset saved ${savedAt}.`);
      } else if (key === 'wholesaler') {
        const wrote = restoreWholesalerSnapshot(doc.data);
        setNotice(
          wrote
            ? `Restored the wholesaler dataset saved ${savedAt}.`
            : `Applied the wholesaler dataset saved ${savedAt}, but browser storage rejected the write — it will not survive a reload.`
        );
      } else {
        setNotice(`"${key}" is not a dataset this app can restore.`);
        return;
      }
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not read that document.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageBody className="max-w-5xl">
      <PageHeader
        eyebrow="Advanced"
        eyebrowIcon={<Settings className="h-3.5 w-3.5" />}
        title="Settings"
        description="Storage location, terminal access, and one-click commands. Terminal access is off by default and only ever runs allow-listed binaries."
      />

      {notice ? (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-surface-muted px-4 py-3 text-sm text-ink-700">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs text-ink-600 hover:text-ink-700"
          >
            dismiss
          </button>
        </div>
      ) : null}

      {/* -------- compliance -------- */}
      <Panel className="mb-4">
        <CompliancePanel
          state={terms}
          onReview={() => {
            setReviewingTerms(true);
            terms.revoke();
            window.location.reload();
          }}
        />
        {reviewingTerms && (
          <p className="mt-3 text-xs text-ink-500">
            Acceptance revoked. The terms gate will appear on the next screen.
          </p>
        )}
        {!terms.decision?.proceed && (
          <p className="mt-3 text-xs text-rose-300">
            Access is currently blocked by the terms gate. Accept the current documents to continue.
          </p>
        )}
      </Panel>

      {/* -------- backend -------- */}
      <Panel
        className="mb-4"
        title="Backend service"
        actions={
          <Badge variant={backendUp ? 'success' : 'muted'}>
            {backendUp === null ? 'checking…' : backendUp ? 'connected' : 'not running'}
          </Badge>
        }
      >
        <p className="text-sm text-ink-600">
          The backend turns this into a real application rather than a browser page: it keeps data
          on disk and runs commands for you.
        </p>
        {backendUp ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-white/[0.12] bg-white/[0.10] p-3 text-sm text-ink-500">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Running. Data directory:{' '}
              <code className="rounded bg-night-800 px-1 font-mono text-xs text-ink-700">{dataDir}</code>
            </span>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-white/[0.12] bg-white/[0.08] p-4 text-sm text-ink-700">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" />
              Backend not running
            </p>
            <p className="mt-1.5">
              The app still works fully in the browser, but disk storage and one-click commands need
              the backend. Start it with:
            </p>
            <code className="mt-2 block rounded-lg bg-surface px-3 py-2 font-mono text-xs text-ink-800">
              npm run dev:all
            </code>
          </div>
        )}
      </Panel>

      {/* -------- storage -------- */}
      <Panel
        className="mb-4"
        title="Data on disk"
        description="JSON documents written by the backend. Survives cache clears and restarts."
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void refresh()}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              leftIcon={<Download className="h-3.5 w-3.5" />}
              loading={busy}
              disabled={!backendUp}
              onClick={() => void exportToDisk()}
            >
              Save everything now
            </Button>
          </>
        }
      >
        {docs.length === 0 ? (
          <Empty
            title="Nothing stored yet"
            description={
              backendUp
                ? 'Press “Save everything now” to write both datasets to disk.'
                : 'Start the backend to use disk storage.'
            }
            icon={<Database className="h-7 w-7" />}
          />
        ) : (
          <ul className="space-y-2">
            {docs.map((d) => (
              <li
                key={d.key}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-3 py-2.5"
              >
                <HardDrive className="h-4 w-4 shrink-0 text-ink-600" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink-900">{d.key}</p>
                  <p className="text-[11px] text-ink-500">
                    {(d.bytes / 1024).toFixed(1)} KB · {formatRelative(d.modifiedAt)}
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void restore(d.key)}>
                  Load
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* -------- terminal -------- */}
      <Panel
        className="mb-4"
        title="Terminal access"
        description="Lets the app run commands for you, so you never need a terminal window."
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink-900">
              {term?.enabled ? 'Enabled' : 'Disabled'}
            </p>
            <p className="mt-0.5 text-xs text-ink-500">
              {term?.enabled
                ? 'Allow-listed commands can run. No shell is involved, so nothing can chain into another command.'
                : 'No command can run. Turn this on only if you want the one-click shortcuts below.'}
            </p>
          </div>
          <Button
            variant={term?.enabled ? 'danger' : 'primary'}
            loading={busy}
            disabled={!backendUp}
            onClick={() => void toggleTerminal()}
          >
            {term?.enabled ? 'Revoke access' : 'Grant access'}
          </Button>
        </div>

        <div className="mt-3 flex items-start gap-2 rounded-xl bg-surface-muted p-3 text-xs text-ink-600">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ink-600" />
          <span>
            Only these are permitted:{' '}
            <strong>{term?.allowlist?.join(', ') || 'node, npm, git'}</strong>. Arguments are passed as
            an array to a process spawn, never to a shell, so metacharacters like{' '}
            <code className="font-mono">;</code> <code className="font-mono">&amp;&amp;</code> are
            inert. Revoking takes effect on the backend immediately.
          </span>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={!backendUp || !term?.enabled || running === p.id}
              onClick={() => void run(p)}
              className={cn(
                'rounded-xl border border-white/10 px-4 py-3 text-left transition',
                backendUp && term?.enabled
                  ? 'hover:border-white/[0.14] hover:bg-surface-muted'
                  : 'cursor-not-allowed opacity-50',
              )}
            >
              <p className="flex items-center gap-1.5 text-sm font-medium text-ink-900">
                {running === p.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5 text-ink-600" />
                )}
                {p.label}
              </p>
              <p className="mt-1 text-[11px] text-ink-500">{p.blurb}</p>
            </button>
          ))}
        </div>

        {result ? (
          <div className="mt-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={result.ok ? 'success' : 'danger'}>
                {result.ok ? 'succeeded' : `exit ${result.code ?? '—'}`}
              </Badge>
              <code className="rounded bg-night-800 px-2 py-1 font-mono text-[11px] text-ink-700">
                {result.command} {(result.argv ?? []).join(' ')}
              </code>
            </div>
            <pre className="mt-2 max-h-56 overflow-auto rounded-xl border border-white/10 bg-ink-950 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-ink-800">
              {(result.stdout || result.stderr || result.error || '').trim() || '(no output)'}
            </pre>
          </div>
        ) : null}
      </Panel>

      {/* -------- supabase -------- */}
      <Panel
        className="mb-4"
        title="Supabase"
        description="Primary relational store. Connection architecture only — no schema exists yet."
        actions={
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            loading={probing}
            disabled={!sbConfigured}
            onClick={() => void runProbe()}
          >
            Test connection
          </Button>
        }
      >
        {!sbConfigured ? (
          <div className="rounded-xl2 border border-white/[0.12] bg-white/[0.09] p-4 text-sm text-ink-700">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" />
              Not configured
            </p>
            <p className="mt-1.5 text-ink-700">
              The app runs fully without it, storing data locally. To connect a project, copy
              <code className="mx-1 rounded bg-black/30 px-1 font-mono text-xs">.env.example</code>
              to
              <code className="mx-1 rounded bg-black/30 px-1 font-mono text-xs">.env.local</code>
              and set:
            </p>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-black/40 px-3 py-2 font-mono text-[11px] leading-relaxed text-ink-500">
              {`VITE_SUPABASE_URL=https://<ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...

# backend only, never shipped to the browser
SUPABASE_SERVICE_ROLE_KEY=...`}
            </pre>
            <p className="mt-2 text-xs text-ink-500">
              Restart <code className="font-mono">npm run dev</code> after editing — Vite only reads
              env files at startup.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge variant={probe?.outcome === 'ok' ? 'success' : probe?.outcome === 'failed' ? 'danger' : 'muted'}>
                {probe?.outcome === 'ok'
                  ? 'connected'
                  : probe?.outcome === 'failed'
                    ? 'unreachable'
                    : 'configured'}
              </Badge>
              <code className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-xs text-ink-600">
                {sbHost ?? 'project url set'}
              </code>
            </div>

            {sbBackend && (
              <p className="mt-3 text-xs text-ink-500">
                Backend: {sbBackend.configured ? 'configured' : `missing ${sbBackend.missing.join(', ')}`}
                {sbBackend.serviceKeyPresent && ` · service key (${sbBackend.serviceKeyKind})`}
              </p>
            )}
            {sbBackend?.warning && (
              <p className="mt-2 rounded-lg border border-white/[0.12] bg-white/[0.09] px-3 py-2 text-xs text-ink-700">
                {sbBackend.warning}
              </p>
            )}

            {probe && (
              <div className="mt-4 space-y-2">
                {probe.steps.map((s) => (
                  <div
                    key={s.name}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/25 px-3 py-2"
                  >
                    <span className="text-sm text-ink-700">{s.name}</span>
                    <span className="flex items-center gap-2">
                      <span className="text-[11px] text-ink-500">{s.ms}ms</span>
                      <Badge variant={s.outcome === 'ok' ? 'success' : s.outcome === 'skipped' ? 'muted' : 'danger'}>
                        {s.status ?? s.outcome}
                      </Badge>
                    </span>
                    <span className="w-full text-[11px] text-ink-500">{s.detail}</span>
                  </div>
                ))}
                <p className="text-xs text-ink-500">{probe.summary}</p>
              </div>
            )}

            <p className="mt-4 flex items-start gap-2 rounded-lg bg-surface-muted p-3 text-[11px] leading-relaxed text-ink-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                The browser holds only the publishable key. Authorisation is enforced by PostgreSQL
                Row Level Security, not by this app. The service-role key is read by the backend
                process alone and never reaches the bundle.
              </span>
            </p>
          </>
        )}
      </Panel>

      {/* -------- reset -------- */}
      <Panel title="Demo data" description="Restore the seeded catalogue in either domain. This replaces current records.">
        <div className="flex flex-wrap gap-2">
          <TypedConfirm
            label="Reset projects"
            consequence="All current projects, tasks, requirements, blockers, findings and snapshots for this account are replaced with demo data. This cannot be undone."
            phrase="RESET PROJECTS"
            onConfirm={() => {
              projects.resetDemo();
              setNotice('Project demo data restored.');
            }}
          />
          <TypedConfirm
            label="Reset inventory + WhatsApp"
            consequence="All current stock, contacts, campaigns, message history and AI chat sessions for this account are replaced with demo data. This cannot be undone."
            phrase="RESET WHOLESALER"
            onConfirm={() => {
              wholesalers.resetWholesalerData();
              setNotice('Wholesaler demo data restored.');
            }}
          />
        </div>
      </Panel>

      <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-ink-600">
        <Terminal className="h-3.5 w-3.5" />
        Everything above runs on your machine. Nothing is sent to a third party.
      </p>
    </PageBody>
  );
};
