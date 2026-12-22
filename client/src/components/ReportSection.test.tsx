// @vitest-environment jsdom
// Der Abschnitt je Objekt (#1144): bis vier Objekte offen, ab fünf zugeklappt mit Summe in der Zeile und erst beim Öffnen gezeichnet.
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ReportSection, { FOLD_FROM } from './ReportSection'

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
