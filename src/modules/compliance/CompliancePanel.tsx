/**
 * Compliance status panel for Settings.
 *
 * Makes the gate legible: which version is in force, whether this account has
 * accepted it, and a one-click way to revoke and re-read. Revoking immediately
 * blocks the app on the next navigation, which is useful after a policy change
 * or when an operator wants to review what they agreed to.
 */
import * as React from 'react';
import { Badge, Button } from '@/shared/components/ui';
import { TERMS_VERSION, TERMS_DOCUMENTS, type GateDecision } from './terms';
import type { TermsAcceptanceState } from './useTermsAcceptance';

export const CompliancePanel: React.FC<{
  state: TermsAcceptanceState;
  onReview: () => void;
}> = ({ state, onReview }) => {
  const decision = state.decision;
  const accepted = decision?.proceed === true;
  const reason = decision && !decision.proceed ? decision.reason : 'none';
  const [confirming, setConfirming] = React.useState(false);

  return (
    <section aria-label="Compliance">
      <h2 className="section-title">Terms, risks &amp; consent</h2>
      <p className="mt-1 text-sm text-ink-500">
        Acceptance is per account and versioned. Access is blocked until every required
        document at the current version is accepted.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Badge variant={accepted ? 'success' : 'danger'} size="sm">
          {accepted ? 'accepted' : `blocked — ${reason}`}
        </Badge>
        <span className="text-xs text-ink-500">version {TERMS_VERSION}</span>
      </div>

      <ul className="mt-4 space-y-2">
        {TERMS_DOCUMENTS.map((doc) => {
          const isAccepted = accepted && decision?.record.acceptances.some(
            (a) => a.documentId === doc.id && a.version === TERMS_VERSION,
          );
          return (
            <li key={doc.id} className="flex items-center justify-between rounded-xl border border-white/10 p-3">
              <div>
                <p className="text-sm font-medium text-ink-900">{doc.title}</p>
                <p className="text-xs text-ink-500">{doc.summary}</p>
              </div>
              <Badge variant={isAccepted ? 'success' : 'muted'} size="sm">
                {isAccepted ? 'accepted' : 'not accepted'}
              </Badge>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={onReview}>
          Re-read and re-accept
        </Button>
        {!confirming ? (
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
            Revoke acceptance
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/30 p-2">
            <span className="text-xs text-rose-300">Block access until you accept again?</span>
            <Button
              size="sm"
              variant="danger"
              onClick={() => { state.revoke(); setConfirming(false); }}
            >
              Yes, revoke
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        )}
      </div>
    </section>
  );
};
