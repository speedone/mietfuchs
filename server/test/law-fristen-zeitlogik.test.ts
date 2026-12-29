// Die Fristen des Rechtsregisters rechnen über shared/time (#1343). Verglichen wird mit der bisherigen Rechnung über den
// Kalender der Laufzeit, die hier als Gegenprobe stehen bleibt: Für jeden Tag des Kalenders dasselbe Ergebnis.
// §§ 187 Abs. 1, 188 Abs. 2 und 3 BGB: Der Tag des Ereignisses zählt nicht mit, die Frist endet mit dem Tag gleicher
// Zahl, fehlt er, mit dem Monatsletzten. § 193 BGB (Verschiebung auf den nächsten Werktag) steht in shared/holidays.ts
// und ist keine Zeitraumrechnung.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventPeriodEnd, monthEnd, monthStart, partialDayEnd, partialDayStart, shiftDays, shiftWeeks, shiftYears, yearEnd } from '../../shared/law/register.ts'
import { makeRng } from '../../shared/testing/random.ts'

const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
const parts = (day: string): [number, number, number] => day.split('-').map(Number) as [number, number, number]
const oldShiftDay = (day: string, n: number): string => { const [y, m, d] = parts(day); return iso(Date.UTC(y, m - 1, d + n)) }
const oldShiftMonths = (day: string, months: number): string => {
  const [y, m, d] = parts(day)
  const total = y * 12 + (m - 1) + months
  const ty = Math.floor(total / 12)
  const tm = total - ty * 12 + 1
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate()
  return `${String(ty).padStart(4, '0')}-${String(tm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

test('Fristen des Registers: für jeden Tag des Kalenders wie die bisherige Rechnung', () => {
  const rnd = makeRng(1343)
  for (let i = 0; i < 4000; i++) {
    const day = iso(Date.UTC(1950 + Math.floor(rnd() * 150), Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 31)))
    const n = Math.floor(rnd() * 400) - 200
    assert.equal(shiftDays(day, n), oldShiftDay(day, n), `${day} ${n} Tage`)
    assert.equal(shiftWeeks(day, n), oldShiftDay(day, n * 7), `${day} ${n} Wochen`)
    assert.equal(eventPeriodEnd(day, n), oldShiftMonths(day, n), `${day} ${n} Monate`)
    assert.equal(shiftYears(day, n % 40), oldShiftMonths(day, (n % 40) * 12), `${day} ${n % 40} Jahre`)
    assert.equal(monthEnd(day), oldShiftDay(oldShiftMonths(`${day.slice(0, 7)}-01`, 1), -1))
    assert.equal(monthStart(day), `${day.slice(0, 7)}-01`)
  }
})

test('Fristen an Beispielen: Tag gleicher Zahl, sonst der Monatsletzte (§ 188 Abs. 2 und 3 BGB)', () => {
  assert.equal(eventPeriodEnd('2025-01-31', 1), '2025-02-28')
  assert.equal(eventPeriodEnd('2024-01-31', 1), '2024-02-29')
  assert.equal(eventPeriodEnd('2025-03-15', 12), '2026-03-15')
  assert.equal(eventPeriodEnd('2024-02-29', 12), '2025-02-28')
  assert.equal(shiftYears('2024-02-29', 4), '2028-02-29')
  assert.equal(yearEnd(2025), '2025-12-31')
  assert.deepEqual(['2025', '2025-07', '2025-07-15', '2025-13', '2025-02-30', '', null, 'Sommer'].map(partialDayStart), ['2025-01-01', '2025-07-01', '2025-07-15', null, null, null, null, null])
  assert.deepEqual(['2025', '2025-07', '2025-07-15', '2024-02', '2025-13'].map(partialDayEnd), ['2025-12-31', '2025-07-31', '2025-07-15', '2024-02-29', null])
})

test('Ein gespeicherter Tag wird gelesen wie an der Grenze; was sich nicht lesen lässt, wirft mit Satz', () => {
  // Die Listen fragen mit dem gespeicherten Bestand: Versanddatum „2025-2-1“, Einbau „01.02.2025“.
  for (const crooked of ['2025-2-1', '01.02.2025', '2025-02-01T10:00:00Z']) {
    assert.equal(eventPeriodEnd(crooked, 12), '2026-02-01', crooked)
    assert.equal(shiftDays(crooked, 1), '2025-02-02', crooked)
    assert.equal(monthEnd(crooked), '2025-02-28', crooked)
  }
  assert.equal(eventPeriodEnd('2025-02-30', 1), '2025-04-02', 'der 30.02. zählt als 02.03.')
  for (const bad of ['', '2025', '2025-13-01', 'Sommer', '99.99.2025']) {
    assert.throws(() => shiftDays(bad, 1), RangeError, bad)
    assert.throws(() => eventPeriodEnd(bad, 1), RangeError, bad)
    assert.throws(() => monthEnd(bad), RangeError, bad)
  }
})
