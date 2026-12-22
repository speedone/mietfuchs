// @vitest-environment jsdom
// Der Abschnitt je Objekt (#1144): bis vier Objekte offen, ab fünf zugeklappt mit Summe in der Zeile und erst beim Öffnen gezeichnet.
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ReportSection, { FOLD_FROM, ReportSections } from './ReportSection'

afterEach(cleanup)
const show = (count: number) => render(<ReportSection name="Hafen" sum="Überschuss 1.234,00 €" count={count} className="stack"><p>Tabelle</p></ReportSection>)

test('wenige Objekte: offen, ohne Aufklapper', () => {
  show(FOLD_FROM - 1)
  expect(screen.getByRole('region', { name: 'Hafen' })).toBeTruthy()
  expect(screen.getByText('Tabelle')).toBeTruthy()
  expect(document.querySelector('details')).toBeNull()
})

test('viele Objekte: zugeklappt mit Name und Summe, der Inhalt kommt beim Öffnen', () => {
  show(FOLD_FROM)
  const fold = document.querySelector('details') ?? expect.fail('Aufklapper fehlt')
  expect(fold.querySelector('summary')?.textContent).toBe('Hafen · Überschuss 1.234,00 €')
  expect(screen.getByRole('heading', { name: 'Hafen', level: 3 })).toBeTruthy()
  expect(screen.queryByText('Tabelle')).toBeNull()
  fold.open = true
  fireEvent(fold, new Event('toggle'))
  expect(screen.getByRole('region', { name: 'Hafen' }).textContent).toBe('Tabelle')
})

test('die Zeile eines zugeklappten Abschnitts nennt die Zahl seiner Hinweise', () => {
  const row = (hints: number) => {
    cleanup()
    render(<ReportSection name="Hafen" sum="1 €" hints={hints} count={FOLD_FROM} className="stack"><p>Tabelle</p></ReportSection>)
    return document.querySelector('summary')?.textContent
  }
  expect([row(0), row(1), row(3)]).toEqual(['Hafen · 1 €', 'Hafen · 1 € · 1 Hinweis', 'Hafen · 1 € · 3 Hinweise'])
})

test('„Alle öffnen“ und „Alle schließen“ ab fünf Abschnitten; ein einzelner lässt sich danach für sich schalten', () => {
  const list = (count: number) => (
    <ReportSections count={count}>
      {Array.from({ length: count }, (_, i) => <ReportSection key={i} name={`Haus ${i}`} sum="" count={count} className="stack"><p>Tabelle</p></ReportSection>)}
    </ReportSections>
  )
  const view = render(list(FOLD_FROM))
  const open = () => screen.queryAllByText('Tabelle').length
  expect(open()).toBe(0)
  fireEvent.click(screen.getByRole('button', { name: 'Alle öffnen' }))
  expect(open()).toBe(FOLD_FROM)
  const first = document.querySelector('details') ?? expect.fail('Aufklapper fehlt')
  first.open = false
  fireEvent(first, new Event('toggle'))
  expect(open()).toBe(FOLD_FROM - 1)
  fireEvent.click(screen.getByRole('button', { name: 'Alle öffnen' }))
  expect(open()).toBe(FOLD_FROM)
  fireEvent.click(screen.getByRole('button', { name: 'Alle schließen' }))
  expect(open()).toBe(0)
  view.rerender(list(FOLD_FROM - 1))
  expect(screen.queryByRole('button', { name: 'Alle öffnen' })).toBeNull()
})
