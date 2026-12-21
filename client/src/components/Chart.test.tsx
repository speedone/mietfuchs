// @vitest-environment jsdom
// Der Grafik-Baustein (E29): Balken proportional, gestapelt summiert, Achse im deutschen Format über fmtEuro,
// `role="img"` mit Namen und darunter immer die Tabelle derselben Zahlen.
import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import Chart, { barHeight, chartDomain, chartTicks, fitLabel, labelStride, plotLeft } from './Chart'
import { fmtEuro } from '../api'

afterEach(cleanup)

const heightsOf = (container: HTMLElement, series: string): number[] =>
  [...container.querySelectorAll(`rect[data-series="${series}"]`)].map((r) => Number(r.getAttribute('height')))

describe('Helfer', () => {
  test('Teilstriche sind rund und enthalten die Null', () => {
    expect(chartTicks(0, 10000)).toEqual([0, 2500, 5000, 7500, 10000])
    expect(chartTicks(-5000, 10000)).toContain(0)
    expect(chartTicks(0, 0)).toEqual([0, 25, 50, 75, 100])
  })
  test('gestapelt zählt die Summe je Kategorie', () => {
    const series = [{ key: 'a', label: 'A', values: [100, 200] }, { key: 'b', label: 'B', values: [300, -50] }]
    expect(chartDomain('stacked', 2, series)).toEqual({ min: -50, max: 400 })
    expect(chartDomain('grouped', 2, series)).toEqual({ min: -50, max: 300 })
  })
  test('Balkenhöhe proportional zum Betrag', () => {
    const ticks = chartTicks(0, 10000)
    expect(barHeight(ticks, 10000)).toBeCloseTo(2 * barHeight(ticks, 5000), 6)
  })
  test('kleine Höchstwerte ergeben keine doppelten Teilstriche (ganze Cent)', () => {
    for (const max of [1, 2, 3, 5, 7]) {
      const ticks = chartTicks(0, max)
      expect(new Set(ticks).size).toBe(ticks.length)
      expect(ticks.every((t) => Number.isInteger(t))).toBe(true)
      expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(max)
    }
  })
  test('viele Spalten: nur jede n-te Beschriftung, keine überlappt', () => {
    expect(labelStride(3, ['EG', 'OG', 'DG'])).toBe(1)
    const many = Array.from({ length: 40 }, (_, i) => `Wohnung ${i + 1}`)
    const stride = labelStride(many.length, many)
    expect(stride).toBeGreaterThan(1)
  })
  test('der linke Rand richtet sich nach der längsten Achsenbeschriftung', () => {
    expect(plotLeft(['0,00 €', '1,00 €'])).toBeLessThan(plotLeft(['0,00 €', '1.000.000,00 €']))
  })
  test('lange Beschriftung wird gekürzt', () => {
    expect(fitLabel('Erdgeschoss links mit Garten', 40)).toMatch(/…$/)
    expect(fitLabel('EG', 40)).toBe('EG')
  })
})

describe('Zeichnung', () => {
  test('gruppiert: 100 € und 50 € ergeben Balken im Verhältnis 2:1, Achse in Euro', () => {
    const { container } = render(<Chart kind="grouped" title="Kosten je Wohnung" categories={['EG', 'OG']}
      series={[{ key: 'kosten', label: 'Kosten', values: [10000, 5000] }]} />)
    const [a, b] = heightsOf(container, 'kosten')
    expect(a).toBeGreaterThan(0)
    expect((a ?? 0) / (b ?? 1)).toBeCloseTo(2, 6)
    const ticks = [...container.querySelectorAll('text[data-tick]')].map((t) => t.textContent)
    expect(ticks).toContain(fmtEuro(10000))
    expect(ticks.some((t) => /^100,00\s€$/.test(t ?? ''))).toBe(true)
    expect(screen.getByRole('img', { name: /^Kosten je Wohnung\./ })).toBeTruthy()
  })

  test('gestapelt: die Teile einer Kategorie ergeben die Höhe ihrer Summe, Tabelle mit Summe', () => {
    const { container } = render(<Chart kind="stacked" title="Nach Kostenart" categoryHeader="Wohnung" categories={['EG', 'OG']}
      series={[{ key: 'bk', label: 'Betriebskosten', values: [6000, 2000] }, { key: 'rep', label: 'Reparatur', values: [4000, 2000] }]} />)
    const bk = heightsOf(container, 'bk')
    const rep = heightsOf(container, 'rep')
    expect((bk[0] ?? 0) + (rep[0] ?? 0)).toBeCloseTo(2.5 * ((bk[1] ?? 0) + (rep[1] ?? 0)), 6)
    const table = screen.getByRole('table', { name: 'Nach Kostenart' })
    const rows = within(table).getAllByRole('row')
    expect(rows[0]?.textContent).toContain('Summe')
    expect(rows[1]?.textContent).toContain(fmtEuro(6000))
    expect(rows[1]?.textContent).toContain(fmtEuro(10000))
  })

  test('Linie zeichnet einen Pfad mit einem Punkt je Kategorie, die Tabelle nennt jeden Wert', () => {
    const { container } = render(<Chart kind="line" title="Verlauf" categories={['2024', '2025', '2026']}
      series={[{ key: 'summe', label: 'Summe', values: [100000, 120000, 90000] }]} />)
    const path = container.querySelector('g[data-series="summe"] path')
    expect(path?.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+ L/)
    expect(container.querySelectorAll('g[data-series="summe"] circle')).toHaveLength(3)
    const table = screen.getByRole('table', { name: 'Verlauf' })
    for (const v of [100000, 120000, 90000]) expect(table.textContent).toContain(fmtEuro(v))
  })

  test('bei vielen Spalten stehen weniger Beschriftungen als Spalten, die Tabelle nennt alle', () => {
    const cats = Array.from({ length: 40 }, (_, i) => `Wohnung ${i + 1}`)
    const { container } = render(<Chart kind="grouped" title="Viele" categories={cats}
      series={[{ key: 'k', label: 'K', values: cats.map(() => 100) }]} />)
    const labels = container.querySelectorAll('text[data-category]')
    expect(labels.length).toBeLessThan(cats.length)
    expect(labels.length).toBeGreaterThan(1)
    expect(screen.getByRole('table', { name: 'Viele' }).textContent).toContain('Wohnung 40')
  })

  test('ein negativer Wert zeichnet nach unten von der Nulllinie, ohne negative Höhe', () => {
    const { container } = render(<Chart kind="grouped" title="Mit Gutschrift" categories={['A', 'B']}
      series={[{ key: 'x', label: 'X', values: [10000, -5000] }]} />)
    const [a, b] = heightsOf(container, 'x')
    expect(b).toBeGreaterThan(0)
    expect((a ?? 0) / (b ?? 1)).toBeCloseTo(2, 6)
  })
})

// #1100: Eine eigene Tabelle derselben Zahlen ersetzt die vorgegebene (mit Spalten, die die Grafik nicht hat).
test('eigene Tabelle statt der vorgegebenen', () => {
  render(<Chart kind="grouped" title="Probe" categories={['2025']} series={[{ key: 'a', label: 'A', values: [100] }]}
    table={<table aria-label="Eigene"><tbody><tr><td>2025</td><td>1,00 €</td><td>+10,0 %</td></tr></tbody></table>} />)
  expect(screen.getAllByRole('table').map((t) => t.getAttribute('aria-label'))).toEqual(['Eigene'])
  expect(screen.getByRole('img', { name: /^Probe\./ })).toBeTruthy()
})

// #1107: Eine Lücke (`null`, etwa Leerstand) ist keine 0. Die Linie bricht dort ab, der Punkt fehlt, die Tabelle lässt die
// Zelle leer.
test('Linie mit Lücke: zwei Stücke, kein Punkt und keine Zahl für die Lücke', () => {
  const { container } = render(<Chart kind="line" title="Mit Lücke" categories={['2024', '2025', '2026', 'heute']}
    series={[{ key: 'w', label: 'W', values: [1000, null, 1100, 1150] }]} />)
  const d = container.querySelector('g[data-series="w"] path')?.getAttribute('d') ?? ''
  expect(d.match(/M/g)).toHaveLength(2)
  expect(container.querySelectorAll('g[data-series="w"] circle')).toHaveLength(3)
  const cells = within(screen.getByRole('table', { name: 'Mit Lücke' })).getAllByRole('cell').map((c) => c.textContent)
  expect(cells).toEqual(['2024', fmtEuro(1000), '2025', '', '2026', fmtEuro(1100), 'heute', fmtEuro(1150)])
})
