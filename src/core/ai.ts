/**
 * Optional AI abstraction. The default provider is deterministic and offline:
 * it produces a draft suggestion with its inputs, model and confidence visible.
 * No suggestion is ever a business decision and nothing is auto-sent.
 */

import { NetworkDisabledError } from './errors'
import type { NetworkMode } from './types'

export interface SuggestInput {
  captureText: string
  customerName?: string
  tone?: 'brief' | 'polite'
}

export interface SuggestResult {
  text: string
  provider: string
  model: string
  confidence: number
  /** Names of the fields actually used, so provenance is auditable. */
  inputs: string[]
  generatedAt: number
  networkUsed: boolean
  note: string
}

export interface AIProvider {
  name: string
  network: boolean
  suggest(input: SuggestInput, mode: NetworkMode): Promise<SuggestResult>
}

export class DeterministicDemoProvider implements AIProvider {
  readonly name = 'deterministic-demo'
  readonly network = false

  constructor(private readonly clock: () => number = Date.now) {}

  async suggest(input: SuggestInput): Promise<SuggestResult> {
    const snippet = input.captureText.trim().slice(0, 140) || '(no capture text supplied)'
    const greeting = input.customerName ? `${input.customerName}, ` : ''
    const tone = input.tone === 'brief' ? 'Briefly' : 'Politely'
    const text =
      `${greeting}${tone.toLowerCase()} confirm we received: "${snippet}". ` +
      'Please review this draft before it is sent.'
    return {
      text,
      provider: this.name,
      model: 'rules-v1',
      confidence: 0.62,
      inputs: ['captureText', 'customerName', 'tone'],
      generatedAt: this.clock(),
      networkUsed: false,
      note: 'Rule-based demo suggestion. Verify before sending; this is not a decision.',
    }
  }
}

export class RemoteProviderStub implements AIProvider {
  readonly name = 'remote-stub'
  readonly network = true

  async suggest(_input: SuggestInput, mode: NetworkMode): Promise<SuggestResult> {
    if (mode === 'local-only') throw new NetworkDisabledError(this.name)
    return {
      text: '',
      provider: this.name,
      model: 'not-configured',
      confidence: 0,
      inputs: [],
      generatedAt: Date.now(),
      networkUsed: false,
      note: 'No remote provider is configured. No suggestion was produced and no data was sent.',
    }
  }
}

export function assertNetworkAllowed(provider: { name: string; network: boolean }, mode: NetworkMode): void {
  if (provider.network && mode === 'local-only') throw new NetworkDisabledError(provider.name)
}
