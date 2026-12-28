// Rückfrage zu einer Ablesung weit neben dem Mieterwechsel (#1444), über Zufallsbestände:
// 1. Zu jeder Sperre durch eine solche Frage zeigt die Ansicht die Grenze als offene Frage, und beide Antworten lösen sie.
// 2. Gefragt wird nur, wenn die Antwort einen Betrag oder Verbrauch ändert.
// 3. Ohne Frage ändert „Nach § 9b Abs. 3“ an keiner weit entfernten Ablesung etwas: Keine wird still verwendet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { dayNumber, dayOf } from '../../shared/time/day.ts'
import type { InterimGapStatus } from '../../shared/types.ts'
import { answered, readingChoiceStock } from '../testing/readingChoices.ts'

const selfOf = (s: ComputedSettlement) => s.heating?.[0]?.self ?? assert.fail('kein Block')
const boundsOf = (s: ComputedSettlement) => selfOf(s).units.find((u) => u.unitId === 'a')?.boundaries ?? assert.fail('Wohnung A fehlt')
const openQuestions = (s: ComputedSettlement): string[] => boundsOf(s).filter((b) => b.kind === 'change' && b.far && b.status !== 'read' && b.gap !== 'useReading' && b.gap !== 'imprecise').map((b) => b.date)
const blockedByReading = (s: ComputedSettlement): boolean => s.notices.some((n) => /„Ablesung verwenden“ oder „Nach § 9b Abs\. 3“/.test(n.text))
const resultOf = (s: ComputedSettlement): string => JSON.stringify([s.statements.map((x) => [x.tenancyId, x.rows.map((r) => r.shareCents)]), selfOf(s).units.map((u) => u.users.map((x) => [x.key, x.heatingConsumption, x.waterConsumption]))])

// Fern ist eine Ablesung, wenn mindestens ein Monat und ein Tag im Winterhalbjahr dazwischen liegen.
const WINTER = ['10', '11', '12', '01', '02', '03', '04']
const farApart = (boundary: string, date: string): boolean => {
  const [early, late] = [dayNumber(boundary), dayNumber(date)].sort((x, y) => x - y)
  if (early === undefined || late === undefined || late - early < 32) return false
  return Array.from({ length: late - early }, (_, i) => dayOf(early + 1 + i)).some((d) => WINTER.includes(d.slice(5, 7)))
}

test('#1444: Jede Sperre durch eine Ablesungsfrage hat ihren Knopf, jede Frage ändert etwas, und keine ferne Ablesung gilt still', () => {
  const seen = { blocked: 0, estimated: 0, edge: 0, quiet: 0, lacking: 0 }
  for (let seed = 1; seed <= 700; seed++) {
    const { snapshot, label } = readingChoiceStock(seed)
    const open = computeSettlement(snapshot)
    const questions = openQuestions(open)
    assert.equal(blockedByReading(open), questions.length > 0, `${label}: Sperre und Frage`)
    if (questions.length > 0) {
      seen.blocked++
      if (selfOf(open).units.some((u) => u.unitId === 'a' && u.boundaries.some((b) => b.overlapEdge && questions.includes(b.date)))) seen.edge++
      if (snapshot.heatingEstimates?.length) seen.estimated++
    }
    for (const date of questions) {
      const others = (status: InterimGapStatus) => computeSettlement(answered(snapshot, new Map([...questions.map((q): [string, InterimGapStatus] => [q, 'useReading']), [date, status]])))
      const use = others('useReading')
      const split = others('imprecise')
      for (const s of [use, split]) {
        assert.equal(blockedByReading(s), false, `${label}: ${date} löst die Sperre nicht`)
        assert.equal(selfOf(s).ok, true, `${label}: ${date} verteilt nicht`)
      }
      // Fehlt am selben Wechsel der Stand des anderen Topfs, heißt jede dieser Antworten: keine Ablesung an diesem Wechsel (#1479).
      const bound = boundsOf(open).find((b) => b.date === date) ?? assert.fail()
      if (bound.status === 'missing' && !bound.overlapEdge) {
        for (const s of [others('missed'), others('impossible')]) {
          assert.equal(blockedByReading(s), false, `${label}: ${date} löst die Sperre nicht`)
          assert.equal(resultOf(s), resultOf(split), `${label}: ${date} nicht nach § 9b Abs. 3 geteilt`)
        }
        seen.lacking++
      }
      assert.notEqual(resultOf(use), resultOf(split), `${label}: ${date} gefragt, obwohl die Antwort nichts ändert`)
    }
    if (questions.length === 0 && selfOf(open).ok) {
      // Jede Grenze eines Mietverhältnisses, auch die, die in der Ansicht fehlen: Ändert „Nach § 9b Abs. 3“ etwas, war die Ablesung
      // im Einsatz, und dann darf sie nicht fern sein.
      const datesInA = snapshot.readings.filter((r) => /-a2?$/.test(r.meterId)).map((r) => r.date)
      const unit = selfOf(open).units.find((u) => u.unitId === 'a') ?? assert.fail()
      for (const date of [...new Set(unit.users.map((u) => u.to))].filter((d) => d < '2025-12-31')) {
        if (!datesInA.every((d) => farApart(date, d))) continue
        assert.equal(resultOf(computeSettlement(answered(snapshot, new Map([[date, 'imprecise']])))), resultOf(open), `${label}: ${date} still verwendet`)
        seen.quiet++
      }
    }
  }
  for (const [name, n] of Object.entries(seen)) assert.ok(n >= 20, `zu wenige Bestände „${name}“: ${n}`)
})

test('#1484: Geht ein Topf nach § 9a Abs. 2 nur nach Fläche, wird nur nach Ablesungen des anderen gefragt, und jede Antwort ergibt sonst dieselben Beträge', () => {
  const seen = { asked: 0, quiet: 0, released: 0 }
  for (let seed = 1; seed <= 250; seed++) {
    const { snapshot, label } = readingChoiceStock(seed)
    for (const types of [['waerme'], ['warmwasser'], ['waerme', 'warmwasser']]) {
      // D hat 200 von 340 m² und kein Gerät: Dieser Topf geht nur nach Fläche.
      const gone = new Set(snapshot.meters.filter((m) => m.unitId === 'd' && types.includes(m.type)).map((m) => m.id))
      if (gone.size === 0) continue
      const stock = { ...snapshot, meters: snapshot.meters.filter((m) => !gone.has(m.id)), readings: snapshot.readings.filter((r) => !gone.has(r.meterId)) }
      const over = (s: ComputedSettlement, pot: string): boolean => selfOf(s).pots.find((p) => p.pot === pot)?.overThreshold === true
      const counted = (s: ComputedSettlement): string => JSON.stringify([s.statements.map((x) => [x.tenancyId, x.rows.map((r) => r.shareCents)]), selfOf(s).units.map((u) => u.users.map((x) => [x.key, over(s, 'heating') ? null : x.heatingConsumption, over(s, 'water') ? null : x.waterConsumption]))])
      const open = computeSettlement(stock)
      const questions = openQuestions(open)
      const name = `${label}, ohne ${types.join()}`
      assert.equal(blockedByReading(open), questions.length > 0, `${name}: Sperre und Frage`)
      for (const date of questions) {
        const [use, split] = (['useReading', 'imprecise'] as const).map((status) => computeSettlement(answered(stock, new Map([...questions.map((q): [string, InterimGapStatus] => [q, 'useReading']), [date, status]]))))
        assert.notEqual(counted(use ?? open), counted(split ?? open), `${name}: ${date} gefragt, obwohl die Antwort nichts ändert`)
        seen.asked++
      }
      if (questions.length > 0 || !selfOf(open).ok) continue
      // Wonach mit allen Geräten gefragt würde, ändert hier nichts.
      for (const date of openQuestions(computeSettlement(snapshot))) {
        for (const status of ['useReading', 'imprecise'] as const) assert.equal(counted(computeSettlement(answered(stock, new Map([[date, status]])))), counted(open), `${name}: ${date} still verwendet`)
        seen.released++
      }
      seen.quiet++
    }
  }
  for (const [name, n] of Object.entries(seen)) assert.ok(n >= 20, `zu wenige Bestände „${name}“: ${n}`)
})
