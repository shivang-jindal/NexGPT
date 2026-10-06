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
 * Neither exists in this codebase yet, and neither can be faked in a browser
 * tab. Rather than pretend, this module exposes the two transports that *do*
 * work today and returns an explicit `unsupported` result for the socket one.
 *
 * ### What actually sends
 *
 * `wa.me` deep links hand the message to the WhatsApp app (or web) with the
 * recipient and body pre-filled. The user still taps Send. This is the
 * WhatsApp-approved path for low-volume, consent-based outreach and it is
 * genuinely useful for a small wholesaler.
 */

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
 * Always returns `ok: true` when a usable link was produced: the message is
 * handed to WhatsApp successfully. It is a *user-initiated* send, which is why
 * the UI frames it as "review and send" rather than "sent".
 */
export function sendViaDeepLink(phone: string, message: string): SendResult {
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
    ok: true,
    transport: 'deep-link',
    openUrl: url,
    error: opened
      ? undefined
      : 'Your browser blocked the pop-up. Allow pop-ups for this site, or copy the message manually.',
  };
}

/**
 * Attempts a programmatic send over a linked socket.
 *
 * Always `unsupported` until a Tauri WebView or `whatsapp-web.js` sidecar is
 * wired up. Returning a typed result (rather than throwing) means the campaign
 * runner can mark these recipients as `skipped` with a clear reason and carry
 * on with the rest of the list.
 */
export async function sendViaSocket(
  phone: string,
  message: string,
): Promise<SendResult> {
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
 * rate limits are respected without the UI blocking.
 */
export async function sendBulkViaBridge(
  recipients: Array<{ phone: string; name: string }>,
  message: string,
  delayMs = 1500,
): Promise<BulkResult> {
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
        delayMs,
      }),
      timeoutMs: Math.max(30_000, recipients.length * delayMs * 3),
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
      'Opens WhatsApp with the recipient and message pre-filled; you tap send. No setup, no bridge needed.',
  },
  socket: {
    available: false,
    label: 'Direct send via local bridge',
    detail:
      'True programmatic sending. Run `npm run sidecar` in a second terminal, then scan the QR once on the Connect page. After that WhatsApp does not need to be open anywhere.',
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
  const verb =
    transport === 'socket' ? 'sent automatically' : 'opened in WhatsApp for you to send';
  return `${sent} ${verb}, ${skipped} skipped, ${failed} failed.`;
}
