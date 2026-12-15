import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { App } from '../src/ui/App'

describe('App rendering', () => {
  it('renders the first-run onboarding without crashing', () => {
    const html = renderToStaticMarkup(<App />)
    expect(html).toContain('NexGPT Operations')
    expect(html).toContain('Load demo data')
    expect(html).toContain('Create workspace')
    expect(html).toContain('not accounting software')
  })
})
