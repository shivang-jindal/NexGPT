/**
 * Messaging boundaries. None of these adapters is an official WhatsApp client.
 *
 * - demo: explicitly labelled, no external side effect.
 * - click-to-chat: builds a hand-off URL; the app never claims a message was sent.
 * - official boundary: refuses to claim success without configuration and
 *   refuses to run at all in local-only mode.
 */

import { NetworkDisabledError } from './errors'
import type { DeliveryStatus, NetworkMode } from './types'

export interface SendInput {
  draftId: string
  workspaceId: string
  to: string
  body: string
  channel: string
  idempotencyKey: string
}

export interface SendResult {
  status: DeliveryStatus
  provider: string
  demo: boolean
  detail: string
}

export interface MessagingAdapter {
  name: string
  network: boolean
  send(input: SendInput, mode: NetworkMode): Promise<SendResult>
}

export class DemoMessagingAdapter implements MessagingAdapter {
  readonly name = 'demo-local'
  readonly network = false

  async send(): Promise<SendResult> {
    return {
      status: 'sent',
      provider: this.name,
      demo: true,
      detail: 'Demo delivery recorded. No real message was sent.',
    }
  }
}

export class ClickToChatAdapter implements MessagingAdapter {
  readonly name = 'click-to-chat'
  readonly network = false

  async send(input: SendInput): Promise<SendResult> {
    const url = `https://wa.me/${encodeURIComponent(input.to)}?text=${encodeURIComponent(input.body)}`
    return {
      status: 'manual-step-required',
      provider: this.name,
      demo: false,
      detail: `Open this hand-off link and send manually: ${url}`,
    }
  }
}

export class OfficialWhatsAppBoundary implements MessagingAdapter {
  readonly name = 'meta-whatsapp-official'
  readonly network = true

  async send(_input: SendInput, mode: NetworkMode): Promise<SendResult> {
    if (mode === 'local-only') throw new NetworkDisabledError(this.name)
    return {
      status: 'blocked',
      provider: this.name,
      demo: false,
      detail: 'Official adapter is not configured in this reference build. No message was sent.',
    }
  }
}

export function adapterForChannel(
  channel: string,
  adapters: MessagingAdapter[],
): MessagingAdapter {
  const wanted =
    channel === 'click-to-chat'
      ? 'click-to-chat'
      : channel === 'whatsapp'
        ? 'meta-whatsapp-official'
        : 'demo-local'
  const found = adapters.find((adapter) => adapter.name === wanted)
  if (!found) throw new Error(`No messaging adapter for channel ${channel}`)
  return found
}
