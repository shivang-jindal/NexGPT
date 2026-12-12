import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { App } from '../src/ui/App'

describe('App rendering', () => {
  it('renders without crashing', () => {
    const html = renderToStaticMarkup(<App />)
    expect(html).toContain('NexGPT Operations')
  })
})