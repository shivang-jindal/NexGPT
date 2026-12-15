import type { CampaignRecipient } from '@/shared/types';
import { getBridgeStatus, sendViaBridge, call, SIDECAR_URL } from './bridge';

/**
 * WhatsApp transport.
 *
 * ### Why there is no socket here
 *
 * Talking to WhatsApp programmatically means holding a session authenticated by
 * scanning a QR code. That requires one of:
 *
 * 1. **A Tauri WebView** pointed at `web.whatsapp.com` (PC-only, recommended), or
 * 2. **A `whatsapp-web.js` sidecar** that owns the socket and exposes a local HTTP API.
 *
 * The sidecar exists (`sidecar/server.cjs`) and is wired to the Connect page, so
 * the socket transport is conditionally available once the bridge is linked.
 *
 * ### What actually sends
 *
 * `wa.me` deep links hand the message to the WhatsApp app (or web) with the
 * recipient and body pre-filled. The user still taps Send. This is the
 * WhatsApp-approved path for low-volume, consent-based outreach and it is
 * genuinely useful for a small wholesaler.
 */

/** WhatsApp's hard minimum between automated messages. Below this, WhatsApp's
 *  anti-spam systems can temporarily or permanently ban the number. The UI
 *  allows 200ms as a UI convenience but the transport enforces this floor. */
export const MIN_THROTTLE_MS = 1000;

export type TransportKind = 'deep-link' | 'socket';

export interface SendResult {
  ok: boolean;
  /** How the message was (or was not) delivered. */
  transport: TransportKind;
  error?: string;
  /** Set when the UI should open a link for the user to confirm. */
  openUrl?: string;
  /** True when this transport cannot run in the current build. */
  unsupported?: boolean;
  /** True when the message was not sent because dry-run is active. */
  dryRun?: boolean;
  /** True when the message was not sent because the contact has not opted in. */
  notOptedIn?: boolean;
}

/** Normalises to E.164 without a `+`, which is what `wa.me` expects. */
export function toWaPath(phone: string): string {
  return phone.replace(/\D/g, '');
}

/**
 * Builds a `wa.me` click-to-chat URL.
 *
 * Returns `null` for numbers that cannot be dialled, so callers can skip
 * malformed recipients instead of opening a broken link.
 */
export function buildClickToChatUrl(phone: string, message: string): string | null {
  const path = toWaPath(phone);
  if (path.length < 8 || path.length > 15) return null;
  const params = new URLSearchParams({ text: message });
  return `https://wa.me/${path}?${params.toString()}`;
}

/** Opens a URL in a new tab. Safe to call in a browser; no-ops when blocked. */
export function openExternal(url: string): boolean {
  if (typeof window === 'undefined') return false;
  const w = window.open(url, '_blank', 'noopener,noreferrer');
  return w !== null;
}

/**
 * Sends one message via the click-to-chat link.
 *
 * Consent-checked: if `optedIn` is false the message is not sent and
 * `notOptedIn` is set on the result. Dry-run mode logs without opening a link.
 *
 * `ok` reflects whether the link was actually opened. It used to be `true`
 * whenever a usable URL was built, even when `window.open` returned null
 * because a popup blocker stopped it. The campaign runner treats `ok` as
 * "handed to WhatsApp", so a blocked popup was recorded as a sent message
 * that no customer ever received. `openUrl` is still returned in that case so
 * the UI can offer the link for a manual retry. It remains a *user-initiated*
 * send, which is why the UI frames it as "review and send" rather than "sent".
 */
export function sendViaDeepLink(
  phone: string,
  message: string,
  options?: { dryRun?: boolean; optedIn?: boolean },
): SendResult {
  // Consent gate: never hand a non-opted-in contact to WhatsApp, even via
  // deep-link. WhatsApp treats unsolicited messages as a ban-worthy offence.
  if (options?.optedIn === false) {
    return {
      ok: false,
      transport: 'deep-link',
      notOptedIn: true,
      error: `${phone} has not opted in to WhatsApp messages. Ask them to message you first, or opt them out of campaigns.`,
    };
  }

  // Dry-run: log intent, never open a link.
  if (options?.dryRun === true) {
    return {
      ok: true,
      transport: 'deep-link',
      dryRun: true,
      openUrl: buildClickToChatUrl(phone, message) ?? undefined,
      error: undefined,
    };
  }

  const url = buildClickToChatUrl(phone, message);
  if (!url) {
    return {
      ok: false,
      transport: 'deep-link',
      error: `${phone} does not look like a dialable WhatsApp number.`,
    };
  }
  const opened = openExternal(url);
  return {
    // False when the popup was blocked: nothing was handed to WhatsApp, so it
    // must not be recorded as sent.
    ok: opened,
    transport: 'deep-link',
    openUrl: url,
    error: opened
      ? undefined
      : 'Your browser blocked the pop-up. Allow pop-ups for this site, then retry, or copy the message manually.',
  };
}

/**
 * Attempts a programmatic send over a linked socket.
 *
 * Consent-checked and dry-run aware. Always `unsupported` until a Tauri
 * WebView or `whatsapp-web.js` sidecar is wired up and linked. Returning a
 * typed result (rather than throwing) means the campaign runner can mark these
 * recipients as `skipped` with a clear reason and carry on with the rest of
 * the list.
 */
export async function sendViaSocket(
  phone: string,
  message: string,
  options?: { dryRun?: boolean; optedIn?: boolean },
): Promise<SendResult> {
  // Consent gate: never send to a non-opted-in contact over the socket either.
  if (options?.optedIn === false) {
    return {
      ok: false,
      transport: 'socket',
      notOptedIn: true,
      error: `${phone} has not opted in to WhatsApp messages.`,
    };
  }

  // Dry-run: never touch the socket.
  if (options?.dryRun === true) {
    return {
      ok: true,
      transport: 'socket',
      dryRun: true,
      error: undefined,
    };
  }

  const status = await getBridgeStatus();

  if (status.state === 'unavailable') {
    return {
      ok: false,
      transport: 'socket',
      unsupported: true,
      error:
        'The WhatsApp bridge is not running. Start it with `npm run sidecar`, or fall back to click-to-chat links.',
    };
  }

  if (!status.connected) {
    return {
      ok: false,
      transport: 'socket',
      unsupported: true,
      error: `WhatsApp is not linked yet (state: ${status.state}). Open the Connect page and scan the QR.`,
    };
  }

  const res = await sendViaBridge(phone, message);
  if (res.ok) return { ok: true, transport: 'socket' };
  return {
    ok: false,
    transport: 'socket',
    error: res.error ?? 'The bridge could not send this message.',
  };
}

/**
 * Sends a whole campaign through the bridge in one call.
 *
 * The bridge throttles internally (default 1.5s between messages) so WhatsApp's
 * rate limits are respected without the UI blocking. `delayMs` is clamped to
 * `MIN_THROTTLE_MS` (1000ms) — callers cannot bypass it by passing 0.
 */
export async function sendBulkViaBridge(
  recipients: Array<{ phone: string; name: string }>,
  message: string,
  delayMs = 1500,
): Promise<BulkResult> {
  // Clamp delay to the hard minimum. WhatsApp bans numbers that send too fast;
  // the UI may offer lower values but the transport will not go below 1000ms.
  const safeDelayMs = Math.max(delayMs, MIN_THROTTLE_MS);

  const status = await getBridgeStatus();
  if (!status.connected) {
    return {
      ok: false,
      sent: 0,
      failed: recipients.length,
      results: recipients.map((r) => ({ phone: r.phone, ok: false, error: 'WhatsApp is not linked.' })),
    };
  }

  try {
    return await call<BulkResult>('/send-bulk', {
      method: 'POST',
      body: JSON.stringify({
        recipients: recipients.map((r) => ({ phone: r.phone })),
        message,
        delayMs: safeDelayMs,
      }),
      timeoutMs: Math.max(30_000, recipients.length * safeDelayMs * 3),
    });
  } catch (err) {
    return {
      ok: false,
      sent: 0,
      failed: recipients.length,
      results: recipients.map((r) => ({
        phone: r.phone,
        ok: false,
        error: err instanceof Error ? err.message : 'Bulk send failed.',
      })),
    };
  }
}

export interface BulkResult {
  ok: boolean;
  sent: number;
  failed: number;
  results: Array<{ phone: string; ok: boolean; id?: string | null; error?: string }>;
}

/**
 * What this build can actually do.
 *
 * `available` is a static default; the Connect page resolves the real state at
 * runtime by probing the bridge, so the UI never overstates its capability.
 */
export const TRANSPORT_CAPABILITIES: Record<
  TransportKind,
  { available: boolean; label: string; detail: string }
> = {
  'deep-link': {
    available: true,
    label: 'Click-to-chat links',
    detail:
      'Opens WhatsApp with the recipient and message pre-filled; you tap send. No setup, no bridge needed. Consent-checked — messages to non-opted-in contacts are blocked.',
  },
  socket: {
    available: false,
    label: 'Direct send via local bridge',
    detail:
      'True programmatic sending. Run `npm run sidecar` in a second terminal, then scan the QR once on the Connect page. After that WhatsApp does not need to be open anywhere. Consent-checked and rate-limited.',
  },
};

/** Summary line for a completed campaign. */
export function describeCampaignOutcome(
  recipients: CampaignRecipient[],
  transport: TransportKind,
): string {
  const sent = recipients.filter((r) => r.status === 'sent').length;
  const skipped = recipients.filter((r) => r.status === 'skipped').length;
  const failed = recipients.filter((r) => r.status === 'failed').length;
  const notOptedIn = recipients.filter((r) => r.error?.includes('not opted in')).length;
  const verb =
    transport === 'socket' ? 'sent automatically' : 'opened in WhatsApp for you to send';
  const parts = [`${sent} ${verb}`, `${skipped} skipped`, `${failed} failed`];
  if (notOptedIn) parts.push(`${notOptedIn} not opted in`);
  return parts.join(', ');
}
