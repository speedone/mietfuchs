// Sperrt die Berechnung eine Heizanlage wegen einer weit neben dem Mieterwechsel liegenden Ablesung, zeigt die Karte
// „Ablesungen“ an dieser Grenze die Knöpfe (`readingChoice`), und beide Antworten lösen die Sperre (#1444). Zufallsbestände
// durch die echte Berechnung des Servers. Dass die Karte die Knöpfe genau dann zeigt und sie die Antwort senden, prüft
// components/SelfHeatingCards.test.tsx.
import { expect, test } from 'vitest'
import { computeSettlement } from '../../server/src/calc.ts'
import { answered, readingChoiceStock } from '../../server/testing/readingChoices.ts'
import { selfMeters, selfReadings, selfSnapshot, selfUnit } from '../../server/testing/selfHeating.ts'
import { periodKey } from '../../shared/period.ts'
import type { InterimGapStatus } from '../../shared/types.ts'
import { boundaryLight, boundaryText, estimateDuty, faultyDeviceOptions, gapAnswerable, readingChoiceOpen, readingCounts } from './heatingSelfView'

test('Zu jeder Sperre durch eine Ablesungsfrage gibt es in der Karte einen Knopf, der sie löst', () => {
  let blocked = 0
  let lacking = 0
  for (let seed = 1; seed <= 400; seed++) {
    const { snapshot, label } = readingChoiceStock(seed)
    for (const status of ['useReading', 'imprecise', 'missed'] as const) {
      const answers = new Map<string, InterimGapStatus>()
      // Je Runde die erste offene Frage beantworten; jede Grenze höchstens einmal.
      for (;;) {
        const s = computeSettlement(answered(snapshot, answers))
        const locked = s.notices.some((n) => n.text.includes('„Ablesung verwenden“ oder „Nach § 9b Abs. 3“'))
        const open = (s.heating?.[0]?.self?.units ?? []).flatMap((u) => u.boundaries.map((b) => ({ b, unitName: u.unitName })))
          .filter(({ b }) => readingChoiceOpen(b) && boundaryLight(b) === 'red')
        expect(open.length > 0, `${label}: gesperrt ${locked}, offene Fragen ${open.length}`).toBe(locked)
        const first = open[0]
        if (!first) break
        blocked++
        expect(boundaryText(first.b, first.unitName)).toMatch(/bitte wählen$/)
        expect(answers.has(first.b.date), `${label}: ${first.b.date} zweimal gefragt`).toBe(false)
        // „Nicht durchgeführt“ steht nur da, wo ein Stand fehlt; sonst eine der beiden anderen Antworten.
        if (gapAnswerable(first.b)) lacking++
        answers.set(first.b.date, status === 'missed' && !gapAnswerable(first.b) ? 'imprecise' : status)
      }
    }
  }
  expect(blocked).toBeGreaterThan(100)
  expect(lacking).toBeGreaterThan(20)
})

// #1492: A ist geschätzt (200 von 340 m²), also geht die Heizung nach § 9a Abs. 2 nur nach Fläche. Was dort fehlt, zählt nicht.
test('Fehlt ein Stand in einem Topf, der nur nach Fläche geht, verlangt die Seite ihn nicht; im anderen Topf schon', () => {
  const at = (parts: ('heat' | 'water')[], missing: string[]) => {
    const self = computeSettlement(selfSnapshot({
      units: [selfUnit('a', 200), selfUnit('b', 80), selfUnit('c', 60)], meters: selfMeters(), readings: selfReadings(2025).filter((r) => !(missing.includes(r.meterId) && r.date === '2025-12-31')),
      estimates: parts.map((part) => ({ plantId: 'hp', period: periodKey('2025-01'), unitId: 'a', part, value: part === 'heat' ? 9000 : 40, method: 'buildingAverage' as const, reason: 'defekt', confirmed: true, cause: 'deviceFailure' as const, capture: 'heatMeter' as const, valueUnit: part === 'heat' ? 'kWh' as const : 'm³' as const })),
    })).heating?.[0]?.self
    if (!self) throw new Error('kein Ausweis')
    const b = self.units.find((u) => u.unitId === 'b')?.boundaries.find((x) => x.kind === 'end')
    if (!b) throw new Error('keine Grenze')
    return { ok: self.ok, counts: readingCounts(self, 'b', b), faulty: faultyDeviceOptions(self).map((o) => `${o.unitId} ${o.part}`), duty: estimateDuty(self) }
  }
  expect(at(['heat', 'water'], ['wz-b', 'xw-b'])).toMatchObject({ ok: true, counts: false, faulty: [] })
  expect(at(['heat'], ['wz-b'])).toMatchObject({ ok: true, counts: false, faulty: ['a water', 'b water', 'c water'] })
  expect(at(['heat'], ['wz-b', 'xw-b'])).toMatchObject({ ok: false, counts: true })
  expect(at(['heat'], ['xw-b'])).toMatchObject({ ok: false, counts: true })
  // Sperrt der Stand einer anderen Wohnung, zählt der von B trotzdem nicht.
  expect(at(['heat'], ['wz-b', 'xw-c'])).toMatchObject({ ok: false, counts: false })
  expect(at([], ['wz-b'])).toMatchObject({ ok: false, counts: true })
  expect(at([], []).duty).toBe('ohne Schätzung verteilt Mietfuchs die Anlage nicht')
  expect(at(['heat'], []).duty).toBe('ohne Schätzung verteilt Mietfuchs die Anlage nicht. Für die Heizung braucht die Verteilung hier keine weitere: Sie geht nur nach Fläche (§ 9a Abs. 2 HeizkostenV)')
  expect(at(['heat', 'water'], []).duty).toBe('hier braucht die Verteilung keine weitere Schätzung: Sie geht nur nach Fläche (§ 9a Abs. 2 HeizkostenV)')
})
