/**
 * Terms, risk disclosures and acceptance enforcement.
 *
 * Nothing in the app is usable until the signed-in operator has explicitly
 * accepted the CURRENT version of every required document. This is not a
 * dismissible banner: the gate renders instead of the application shell.
 *
 * Design rules:
 *   1. FAIL CLOSED. Missing, unreadable, malformed or stale acceptance means
 *      "not accepted". A bug can never turn into accidental access.
 *   2. VERSIONED. Editing a document bumps TERMS_VERSION, which invalidates
 *      every previous acceptance. Operators must re-read what changed.
 *   3. EXPLICIT. Each required document has its own checkbox; none is pre-
 *      ticked. There is no "accept all" shortcut that bypasses a decision.
 *   4. PER ACCOUNT. Acceptance is stored under the account-scoped key, so one
 *      operator's consent can never satisfy another's gate.
 *   5. TAMPER-EVIDENT. Acceptance records are hash-chained using the same
 *      primitive as the activity log.
 *
 * This module is pure: it knows nothing about React or Firebase. The UI calls
 * it, and tests exercise every denial path without a browser.
 */
import { hashChain } from '@/modules/business/permissions';

export const TERMS_VERSION = '2026-12-09';

export interface TermsDocument {
  id: string;
  title: string;
  version: string;
  /** Short summary shown at the gate. */
  summary: string;
  /** Full text, shown when expanded. */
  sections: readonly { heading: string; body: string }[];
  required: boolean;
}

export const TERMS_DOCUMENTS: readonly TermsDocument[] = [
  {
    id: 'terms-of-service',
    title: 'Terms of Service',
    version: TERMS_VERSION,
    summary: 'What NexGPT is, what it does, and the limits of the service.',
    required: true,
    sections: [
      {
        heading: 'Nature of the service',
        body:
          'NexGPT is a local-first desktop workspace for a single textile wholesaler. It stores your records on this machine and, when you sign in, synchronises account data to your own Firebase project. It is not a hosted service and we do not operate the backend.',
      },
      {
        heading: 'Your responsibilities',
        body:
          'You are responsible for the accuracy of records you enter, for the security of your Google account and this device, and for ensuring that anyone using your account is authorised to do so.',
      },
      {
        heading: 'Use restrictions',
        body:
          'You may not use NexGPT to harass, deceive, or send unsolicited messages to people who have not consented to receive them. You may not attempt to bypass WhatsApp platform restrictions or the approval controls built into this app.',
      },
      {
        heading: 'Availability',
        body:
          'The app and your own Firebase project are provided as-is. Local data can be lost if this device fails. Keep backups using the Settings export.',
      },
    ],
  },
  {
    id: 'risk-disclosure',
    title: 'Operational Risk Disclosure',
    version: TERMS_VERSION,
    summary: 'Real risks of AI-assisted and automated business operations.',
    required: true,
    sections: [
      {
        heading: 'AI output is not authoritative',
        body:
          'AI-generated extractions, triage, summaries and insights can be wrong. They are drafts and suggestions, not facts. Verify any figure or claim against the underlying records before relying on it. This app labels insights whose supporting records are missing.',
      },
      {
        heading: 'No fabricated financial data',
        body:
          'NexGPT has no sales ledger. It will not show revenue or profit figures. Any operational count it shows comes from records you actually entered.',
      },
      {
        heading: 'External actions are consequential',
        body:
          'Sending a WhatsApp message or linking an account is irreversible. These actions are classified as tier 4 and require your explicit approval each time. A workflow cannot send without that approval.',
      },
      {
        heading: 'Account separation depends on you',
        body:
          'Data is separated by Google account. Sharing a device or an account blends records. Never share your sign-in.',
      },
      {
        heading: 'Local keys and third parties',
        body:
          'AI provider keys stay on this machine. When you choose an AI provider, your prompts leave the device and go to that provider under their terms. Read their policies before enabling one.',
      },
    ],
  },
  {
    id: 'messaging-policy',
    title: 'WhatsApp Messaging & Consent Policy',
    version: TERMS_VERSION,
    summary: 'Consent, templates, rate limits and the official Business Platform.',
    required: true,
    sections: [
      {
        heading: 'Consent is mandatory',
        body:
          'Every contact starts opted OUT. No message may be sent to a contact until you explicitly opt them in. Opting out takes precedence and is recorded. Campaign runs skip contacts who have not opted in.',
      },
      {
        heading: 'Official interfaces only',
        body:
          'New sends use Meta\'s supported WhatsApp Business Platform (Cloud API). Messages are template-based; free-form broadcasts are refused by the adapter. The legacy whatsapp-web.js bridge is deprecated and is not used for new sends.',
      },
      {
        heading: 'Rate limits and idempotency',
        body:
          'Sends are throttled to at most one per second and protected by an idempotency key that survives a restart. Do not try to circumvent these controls; doing so risks a ban of your number.',
      },
      {
        heading: 'Dry run first',
        body:
          'Campaigns default to dry run. Preview the template, confirm the recipients, and only then approve a real send.',
      },
    ],
  },
  {
    id: 'privacy-data',
    title: 'Privacy & Data Handling',
    version: TERMS_VERSION,
    summary: 'What stays local, what syncs, and what never leaves.',
    required: true,
    sections: [
      {
        heading: 'Account data',
        body:
          'Projects, inventory, contacts, campaigns and message logs sync to YOUR Firebase project under rules that require your signed-in uid. No other account can read them.',
      },
      {
        heading: 'Never synced',
        body:
          'AI provider keys, WhatsApp session material, screenshots and the local audit/acceptance records are local-only. They are excluded from remote sync by a policy with its own test suite.',
      },
      {
        heading: 'Activity history',
        body:
          'Approvals and consequential actions are written to a hash-chained local activity log. It is tamper-evident, not non-repudiable: someone with disk access could recompute it. It is not a legal audit trail.',
      },
    ],
  },
];

/* -------------------------------------------------------------------------- */
/* acceptance record                                                           */
/* -------------------------------------------------------------------------- */

export interface DocumentAcceptance {
  documentId: string;
  version: string;
  acceptedAt: string;
}

export interface AcceptanceRecord {
  termsVersion: string;
  acceptances: DocumentAcceptance[];
  /** Hash chain over the ordered acceptances. */
  hash: string;
}

const GENESIS = '00000000';

function fingerprint(record: Omit<AcceptanceRecord, 'hash'>): string {
  return hashChain(GENESIS, JSON.stringify(record));
}

/** Build a record from an explicit set of accepted document ids. No shortcuts. */
export function buildAcceptance(
  acceptedIds: readonly string[],
  now: () => string = () => new Date().toISOString(),
): AcceptanceRecord {
  // Only documents that exist, are required, and are at the CURRENT version count.
  const valid = new Set(TERMS_DOCUMENTS.filter((d) => d.required).map((d) => d.id));
  const acceptances = [...new Set(acceptedIds)]
    .filter((id) => valid.has(id))
    .map((documentId) => ({
      documentId,
      version: TERMS_VERSION,
      acceptedAt: now(),
    }));
  const body = { termsVersion: TERMS_VERSION, acceptances };
  return { ...body, hash: fingerprint(body) };
}

/** Parse a persisted value without throwing. Malformed input is "not accepted". */
export function parseAcceptance(raw: string | null | undefined): AcceptanceRecord | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const r = value as AcceptanceRecord;
    if (r.termsVersion !== TERMS_VERSION) return null;
    if (!Array.isArray(r.acceptances)) return null;
    const body = { termsVersion: r.termsVersion, acceptances: r.acceptances };
    if (r.hash !== fingerprint(body)) return null;
    return r;
  } catch {
    return null;
  }
}

export type GateDecision =
  | { proceed: true; record: AcceptanceRecord }
  | { proceed: false; reason: 'none' | 'stale' | 'corrupt' | 'incomplete'; missing: string[] };

/**
 * The single decision point. Callers must not implement their own version check.
 * Every rejection path is explicit so the UI can explain exactly why access is
 * denied rather than showing a generic error.
 */
export function checkAcceptance(raw: string | null | undefined): GateDecision {
  const record = parseAcceptance(raw);
  if (!record) {
    // Distinguish a stale version from a corrupt/absent record for the message,
    // but neither can proceed.
    let stale = false;
    try {
      const value = JSON.parse(String(raw));
      stale = !!value && value.termsVersion !== undefined && value.termsVersion !== TERMS_VERSION;
    } catch {
      /* corrupt */
    }
    return { proceed: false, reason: stale ? 'stale' : raw ? 'corrupt' : 'none', missing: requiredIds() };
  }

  const accepted = new Set(record.acceptances.map((a) => a.documentId));
  const missing = requiredIds().filter((id) => !accepted.has(id));
  if (missing.length) return { proceed: false, reason: 'incomplete', missing };
  return { proceed: true, record };
}

export function requiredIds(): string[] {
  return TERMS_DOCUMENTS.filter((d) => d.required).map((d) => d.id);
}

/** Reject a decision that got through with a missing document. */
export function assertCanProceed(decision: GateDecision): void {
  if (!decision.proceed) {
    throw new Error(`Terms acceptance required (${decision.reason}): ${decision.missing.join(', ')}`);
  }
}
