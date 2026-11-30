// @vitest-environment jsdom
// #762, Nachprüfung (K4): Der Sprung „Vorauszahlung übernehmen“ setzt den Fokus auf die Karte, auch wenn sie ihren Inhalt erst
// nachlädt (die Überschrift erscheint nach dem Sprung).
import { useEffect, useState } from 'react'
import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { useSectionJump } from './focus'

afterEach(cleanup)

const TARGET = { kind: 'section', section: 'prepaymentSteps' } as const
const SECTIONS = ['prepaymentSteps'] as const
function Page() {
  const jumpAt = useSectionJump(TARGET, SECTIONS, true, undefined)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => { const t = setTimeout(() => setLoaded(true), 50); return () => clearTimeout(t) }, [])
  return <div {...jumpAt('prepaymentSteps')}>{loaded && <h2>Angekündigte Anpassung der Vorauszahlung</h2>}</div>
}

test('Fokus auf die Überschrift, sobald die Karte sie nachgeladen hat', async () => {
  render(<Page />)
  const heading = await screen.findByRole('heading', { name: 'Angekündigte Anpassung der Vorauszahlung' })
  await new Promise((r) => setTimeout(r, 20))
  expect(document.activeElement).toBe(heading)
})
