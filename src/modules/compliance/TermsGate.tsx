/**
 * Mandatory terms & risk gate.
 *
 * Rendered INSTEAD of the application shell. There is no skip, no dismiss, and
 * no timeout. Each required document has its own checkbox, initially unchecked.
 * Closing the app and reopening it brings the gate straight back until every
 * document at the current version is accepted for this account.
 */
import * as React from 'react';
import { Badge, Button } from '@/shared/components/ui';
import { TERMS_DOCUMENTS, TERMS_VERSION, type GateDecision } from './terms';
import type { TermsAcceptanceState } from './useTermsAcceptance';

type RejectionReason = Extract<GateDecision, { proceed: false }>['reason'];

const REASON_TEXT: Record<RejectionReason, string> = {
  none: 'You have not accepted these terms yet.',
  stale: 'The terms have changed since you last accepted them. Please review and accept the current version.',
  corrupt: 'Your saved acceptance could not be verified. Please accept again.',
  incomplete: 'Some required documents are still unchecked.',
};

export const TermsGate: React.FC<{
  uid: string;
  email?: string | null;
  state: TermsAcceptanceState;
  onSignOut: () => void;
}> = ({ uid, email, state, onSignOut }) => {
  const [checked, setChecked] = React.useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const [error, setError] = React.useState('');

  const allChecked = TERMS_DOCUMENTS.every((d) => !d.required || checked[d.id] === true);
  const decision = state.decision;
  const reason = decision && !decision.proceed ? decision.reason : 'none';

  const submit = () => {
    if (!allChecked) {
      setError(REASON_TEXT.incomplete);
      return;
    }
    const ok = state.accept(TERMS_DOCUMENTS.filter((d) => d.required).map((d) => d.id));
    if (!ok) setError('Could not save your acceptance. Check browser storage and try again.');
    else setError('');
  };

  return (
    <div className="flex min-h-screen items-start justify-center bg-surface-soft px-4 py-10">
      <div className="w-full max-w-3xl space-y-4">
        <header className="card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-500">
                Required before access
              </p>
              <h1 className="mt-1 text-2xl font-bold text-ink-900">Terms, risks &amp; consent</h1>
              <p className="mt-2 text-sm text-ink-500">
                Signed in as <span className="font-semibold text-ink-800">{email || uid}</span>.
                Acceptance is recorded for this account only.
              </p>
            </div>
            <Badge variant="info" size="sm">version {TERMS_VERSION}</Badge>
          </div>

          <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.04] p-4">
            <p className="text-sm font-medium text-ink-900">{REASON_TEXT[reason]}</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-500">
              These are the conditions under which this app may be used. Read each document,
              tick each box yourself, then confirm. There is no way to continue without accepting.
            </p>
          </div>

          {error && <p className="mt-3 text-sm text-rose-300">{error}</p>}
        </header>

        {TERMS_DOCUMENTS.map((doc) => (
          <section key={doc.id} className="card p-5">
            <div className="flex items-start gap-3">
              <input
                id={`terms-${doc.id}`}
                type="checkbox"
                checked={checked[doc.id] === true}
                onChange={(e) => setChecked((prev) => ({ ...prev, [doc.id]: e.target.checked }))}
                className="mt-1 h-4 w-4 shrink-0 rounded border-white/[0.14]"
                aria-label={`I have read and accept: ${doc.title}`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor={`terms-${doc.id}`} className="text-sm font-semibold text-ink-900">
                    {doc.title}
                  </label>
                  <Badge variant={checked[doc.id] ? 'success' : 'warning'} size="sm">
                    {doc.required ? (checked[doc.id] ? 'accepted' : 'required') : 'optional'}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-ink-500">{doc.summary}</p>

                <button
                  type="button"
                  className="mt-2 text-xs font-semibold text-brand-500 hover:text-brand-400"
                  aria-expanded={expanded[doc.id] === true}
                  onClick={() => setExpanded((prev) => ({ ...prev, [doc.id]: !prev[doc.id] }))}
                >
                  {expanded[doc.id] ? 'Hide full text' : 'Read full text'}
                </button>

                {expanded[doc.id] && (
                  <div className="mt-3 space-y-3 rounded-xl border border-white/10 bg-surface-soft p-4">
                    {doc.sections.map((s) => (
                      <div key={s.heading}>
                        <p className="text-xs font-semibold uppercase tracking-wider text-ink-600">
                          {s.heading}
                        </p>
                        <p className="mt-1 text-sm leading-relaxed text-ink-700">{s.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        ))}

        <footer className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-500">
              {TERMS_DOCUMENTS.filter((d) => d.required && checked[d.id]).length} of{' '}
              {TERMS_DOCUMENTS.filter((d) => d.required).length} required documents checked.
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onSignOut}>Sign out</Button>
              <Button onClick={submit} disabled={!allChecked}>
                Accept and continue
              </Button>
            </div>
          </div>
          <p className="mt-3 text-xs text-ink-500">
            Acceptance is stored on this device under your account and is re-checked on every
            launch and whenever the terms version changes.
          </p>
        </footer>
      </div>
    </div>
  );
};
