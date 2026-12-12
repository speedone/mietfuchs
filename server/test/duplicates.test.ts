// Doppelte Kostenpositionen (Zusammenspiel #141 und #170): Wann gilt eine Position als dieselbe
// Rechnung wie eine schon erfasste? Dieselbe Regel fragen „Aus dem Vorjahr übernehmen“, die
// Schnellerfassung, die KI-Auswertung der Kostenseite, der Posteingang und der Hinweis der
// Abrechnung (shared/duplicates.ts).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizedText, possibleDuplicates, sameCostCandidates, type DuplicateItem } from '../../shared/duplicates.ts'
import { calendarContext, calendarPeriod, periodContext, periodKey, periodOfKey } from '../../shared/period.ts'
import type { PeriodRules } from '../../shared/types.ts'

let n = 0
const item = (over: Partial<DuplicateItem> & Pick<DuplicateItem, 'period' | 'category'>): DuplicateItem => ({
  id: `k${++n}`, description: over.category, amountCents: 10000, ...over,
})

test('Kandidaten: dasselbe Jahr und dieselbe Kostenart, bei einer gewöhnlichen Kostenart gleich welche Beschreibung', () => {
  const schaetzung = item({ period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer 2026' })
  const items = [
    schaetzung,
    item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025' }),
    item({ period: calendarPeriod(2026), category: 'Müllabfuhr', description: 'Grundsteuer' }),
  ]
  // So beschreibt die KI einen Bescheid: kein Wort gleich der Vorlage.
  const found = sameCostCandidates(items, { period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Abgabenbescheid Stadt Musterstadt Q1–Q4' })
  assert.deepEqual(found.map((i) => i.id), [schaetzung.id])
})

test('Kandidaten: bei einer breiten Kostenart nur mit ähnlicher Beschreibung oder gleichem Rechnungssteller', () => {
  const hebe = item({ period: calendarPeriod(2026), category: 'Sonstige Betriebskosten', description: 'Wartung Hebeanlage 2026', vendor: 'Pumpen Huber GmbH' })
  const items = [hebe]
  const ask = (description: string, vendor?: string) =>
    sameCostCandidates(items, { period: calendarPeriod(2026), category: 'Sonstige Betriebskosten', description, vendor }).map((i) => i.id)
  assert.deepEqual(ask('Reinigung Dachrinne', 'Dach Maier'), [])
  // Ähnlich heißt: gleich bis auf Schreibweise und Satzzeichen, oder die eine fängt mit der anderen an.
  assert.deepEqual(ask('wartung hebeanlage'), [hebe.id])
  assert.deepEqual(ask('Wartung Hebeanlage 2026, Rechnung 4711'), [hebe.id])
  // Gleicher Steller, auch kürzer geschrieben
  assert.deepEqual(ask('Jahreswartung', 'Pumpen Huber'), [hebe.id])
  // Eine leere Angabe trifft nichts
  assert.deepEqual(ask('', ''), [])
})

test('Kandidaten: „Nicht umlagefähig“ gilt als breite Kostenart', () => {
  const verwalter = item({ period: calendarPeriod(2026), category: 'Nicht umlagefähig', description: 'Verwaltergebühr' })
  const items = [verwalter]
  assert.deepEqual(sameCostCandidates(items, { period: calendarPeriod(2026), category: 'Nicht umlagefähig', description: 'Reparatur Heizung' }), [])
  assert.deepEqual(sameCostCandidates(items, { period: calendarPeriod(2026), category: 'Nicht umlagefähig', description: 'Verwaltergebühr 2026' }).map((i) => i.id), [verwalter.id])
})

// #96 PR 1: Entnahmen aus der Rücklage sind wie „Nicht umlagefähig“ oft mehrere Maßnahmen im Jahr (Dach, Fassade).
test('Kandidaten: „Entnahme Erhaltungsrücklage“ gilt als breite Kostenart', () => {
  const dach = item({ period: calendarPeriod(2026), category: 'Entnahme Erhaltungsrücklage', description: 'Dachsanierung' })
  assert.deepEqual(sameCostCandidates([dach], { period: calendarPeriod(2026), category: 'Entnahme Erhaltungsrücklage', description: 'Fassadenanstrich' }), [])
  assert.deepEqual(sameCostCandidates([dach], { period: calendarPeriod(2026), category: 'Entnahme Erhaltungsrücklage', description: 'Dachsanierung 2026' }).map((i) => i.id), [dach.id])
})

test('Kandidaten: anderes Objekt und die Position selbst zählen nicht', () => {
  const a = { ...item({ period: calendarPeriod(2026), category: 'Grundsteuer' }), propertyId: 'p1' }
  const b = { ...item({ period: calendarPeriod(2026), category: 'Grundsteuer' }), propertyId: 'p2' }
  assert.deepEqual(sameCostCandidates([a, b], { propertyId: 'p1', period: calendarPeriod(2026), category: 'Grundsteuer' }).map((i) => i.id), [a.id])
  assert.deepEqual(sameCostCandidates([a, b], { propertyId: 'p1', period: calendarPeriod(2026), category: 'Grundsteuer', excludeId: a.id }), [])
})

test('Mögliche Doppelung: zwei Positionen einer Kostenart, eine ohne Beleg, mehr als im Vorjahr', () => {
  const schaetzung = item({ period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer 2026', amountCents: 61000 })
  const echt = item({ period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuerbescheid', amountCents: 61240, invoiceFile: 'gs.pdf' })
  const vorjahr = [item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025' })]
  const groups = possibleDuplicates([schaetzung, echt], calendarContext(2026), vorjahr)
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0]?.map((i) => i.id), [schaetzung.id, echt.id])
})

test('Mögliche Doppelung: nicht, wenn alle einen Beleg haben, und nicht, wenn das Vorjahr ebenso viele hatte', () => {
  const rest = item({ period: calendarPeriod(2026), category: 'Müllabfuhr', description: 'Restmüll 2026' })
  const bio = item({ period: calendarPeriod(2026), category: 'Müllabfuhr', description: 'Biomüll 2026' })
  const prev = [item({ period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Restmüll 2025' }), item({ period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Biomüll 2025' })]
  // Aus dem Vorjahr übernommen, beide noch ohne Beleg: Das ist die Gliederung des Hauses.
  assert.deepEqual(possibleDuplicates([rest, bio], calendarContext(2026), prev), [])
  // Ohne Vorjahr, beide mit Beleg: zwei Rechnungen
  assert.deepEqual(possibleDuplicates([{ ...rest, invoiceFile: 'a.pdf' }, { ...bio, invoiceFile: 'b.pdf' }], calendarContext(2026), []), [])
  // Breite Kostenart mit verschiedenen Rechnungen: nichts
  const s1 = item({ period: calendarPeriod(2026), category: 'Sonstige Betriebskosten', description: 'Wartung Hebeanlage' })
  const s2 = item({ period: calendarPeriod(2026), category: 'Sonstige Betriebskosten', description: 'Reinigung Dachrinne' })
  assert.deepEqual(possibleDuplicates([s1, s2], calendarContext(2026), []), [])
})

// Zweite Durchsicht: Der Hinweis soll die Ampel nicht dauerhaft färben, wenn es wirklich zwei
// Rechnungen sind. Gemeldet wird nur (a) Beleg neben Position ohne Beleg oder (b) mehr als im
// Vorjahr, mit einer ohne Beleg.
test('Mögliche Doppelung (a): eine mit, eine ohne Beleg, auch wenn das Vorjahr ebenso viele hatte', () => {
  const prev = [item({ period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Restmüll 2025' }), item({ period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Biomüll 2025' })]
  const rest = item({ period: calendarPeriod(2026), category: 'Müllabfuhr', description: 'Restmüll 2026' })
  const echt = item({ period: calendarPeriod(2026), category: 'Müllabfuhr', description: 'Abfallgebühren', invoiceFile: 'm.pdf' })
  assert.equal(possibleDuplicates([rest, echt], calendarContext(2026), prev).length, 1)
})

test('Mögliche Doppelung (b): mehr als im Vorjahr, eine ohne Beleg, auch ganz ohne Belege', () => {
  const prev = [item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025' })]
  const a = item({ period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer 2026' })
  const b = item({ period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer Nachtrag' })
  assert.equal(possibleDuplicates([a, b], calendarContext(2026), prev).length, 1)
})

test('Mögliche Doppelung: still ohne Vorjahr und ganz ohne Belege', () => {
  const a = item({ period: calendarPeriod(2026), category: 'Sach- und Haftpflichtversicherung', description: 'Gebäudeversicherung' })
  const b = item({ period: calendarPeriod(2026), category: 'Sach- und Haftpflichtversicherung', description: 'Haftpflicht' })
  assert.deepEqual(possibleDuplicates([a, b], calendarContext(2026), []), [])
})

test('Normalisierung: ein zerlegtes „ü“ (NFD, etwa aus macOS-Dateinamen) gilt wie das zusammengesetzte', () => {
  const nfd = 'Müllabfuhr'
  assert.equal(normalizedText(nfd), normalizedText('Müllabfuhr'))
  const x = item({ period: calendarPeriod(2026), category: 'Sonstige Betriebskosten', description: 'Müllschlucker Wartung' })
  assert.equal(sameCostCandidates([x], { period: calendarPeriod(2026), category: 'Sonstige Betriebskosten', description: 'Müllschlucker Wartung' }).length, 1)
})

// Befund aus der Update-Matrix gegen 0.10.0-rc.1: Der Hinweis paarte eine Gutschrift (mit Beleg)
// mit der Rechnung derselben Kostenart (ohne Beleg) und riet, „in der Regel die ohne Beleg“ zu
// löschen. Befolgt verschwand die Rechnung, oder umgekehrt die Gutschrift, und die Mieter zahlten
// zu viel. Eine Gutschrift ist nie dieselbe Rechnung wie eine Rechnung.
test('Mögliche Doppelung: eine Gutschrift wird nie mit einer Rechnung gepaart (rc.1)', () => {
  const rechnung = item({ period: calendarPeriod(2026), category: 'Wasser', description: 'Wasser 2026', amountCents: 84000 })
  const gutschrift = item({ period: calendarPeriod(2026), category: 'Wasser', description: 'Gutschrift Wasser', amountCents: -5745, invoiceFile: 'gs.pdf' })
  assert.deepEqual(possibleDuplicates([rechnung, gutschrift], calendarContext(2026), []), [])
  assert.deepEqual(possibleDuplicates([gutschrift, { ...rechnung, invoiceFile: undefined }], calendarContext(2026), [item({ period: calendarPeriod(2025), category: 'Wasser', amountCents: 80000 })]), [])
  // Zwei Gutschriften derselben Art bleiben ein Kandidat, wie bisher.
  const zweite = item({ period: calendarPeriod(2026), category: 'Wasser', description: 'Gutschrift Wasser', amountCents: -5745 })
  assert.deepEqual(possibleDuplicates([rechnung, gutschrift, zweite], calendarContext(2026), []).map((g) => g.map((i) => i.id)), [[gutschrift.id, zweite.id]])
})

test('Kandidaten: mit Betrag gefragt, passt eine Gutschrift nur zu Gutschriften und eine Rechnung nur zu Rechnungen (rc.1)', () => {
  const rechnung = item({ period: calendarPeriod(2026), category: 'Wasser', amountCents: 84000 })
  const gutschrift = item({ period: calendarPeriod(2026), category: 'Wasser', amountCents: -5745 })
  const ask = (amountCents?: number) => sameCostCandidates([rechnung, gutschrift], { period: calendarPeriod(2026), category: 'Wasser', amountCents }).map((i) => i.id)
  assert.deepEqual(ask(-5745), [gutschrift.id])
  assert.deepEqual(ask(84000), [rechnung.id])
  // Ohne Betrag (oder mit 0, etwa bei einem leeren Formularfeld) wie bisher alle.
  assert.deepEqual(ask(), [rechnung.id, gutschrift.id])
  assert.deepEqual(ask(0), [rechnung.id, gutschrift.id])
})

// N1 der Durchsicht von #201: Eine Position mit 0 € (oder ohne Betrag) passt zu Rechnung wie
// Gutschrift und verband beide zu einer Gruppe; der Hinweis riet dann wieder zum Löschen.
test('Mögliche Doppelung: eine Position mit 0 € ist keine Brücke zwischen Gutschrift und Rechnung (N1)', () => {
  const r = item({ period: calendarPeriod(2026), category: 'Wasser', description: 'Wasser', amountCents: 84000 })
  const g = item({ period: calendarPeriod(2026), category: 'Wasser', description: 'Gutschrift', amountCents: -5745, invoiceFile: 'g.pdf' })
  const z = item({ period: calendarPeriod(2026), category: 'Wasser', description: 'Schätzung', amountCents: 0 })
  for (const order of [[r, g, z], [z, r, g], [g, z, r], [r, z, g]]) {
    for (const group of possibleDuplicates(order, calendarContext(2026), [])) {
      const ids = group.map((i) => i.id)
      assert.ok(!(ids.includes(r.id) && ids.includes(g.id)), `Gutschrift und Rechnung in einer Gruppe: ${ids.join(', ')}`)
    }
  }
  const zNull = { ...z, amountCents: undefined }
  for (const group of possibleDuplicates([r, zNull, g], calendarContext(2026), [])) {
    const ids = group.map((i) => i.id)
    assert.ok(!(ids.includes(r.id) && ids.includes(g.id)), ids.join(', '))
  }
})

test('Doppelungen: nur innerhalb eines Zeitraums, der Vorzeitraum nach Schlüssel (#208)', () => {
  const mai: PeriodRules = { startMonth: 5, changes: [] }
  const at = periodContext(mai, periodOfKey(mai, periodKey('2025-05')) ?? assert.fail('kein Zeitraum'))
  const a = item({ period: periodKey('2025-05'), category: 'Grundsteuer', description: 'Grundsteuer 2025' })
  const b = item({ period: periodKey('2025-05'), category: 'Grundsteuer', description: 'Grundsteuer Nachtrag' })
  const fremd = item({ period: periodKey('2025-01'), category: 'Grundsteuer', description: 'Grundsteuer 2025' })
  const vorjahr = [item({ period: periodKey('2024-05'), category: 'Grundsteuer', description: 'Grundsteuer 2024' })]
  assert.deepEqual(possibleDuplicates([a, b, fremd], at, vorjahr).map((g) => g.map((i) => i.id)), [[a.id, b.id]])
})

// #455: Eine Rechnung, die auf zwei Teile im selben Zeitraum verteilt steht (aus Beständen vor der Quellrechnung, mit
// abweichender Verteilung je Teil), ist eine Rechnung. Ihre Teile melden einander nicht, und im Vergleich mit dem
// Vorjahr zählen die Teile einer Quelle als eine Rechnung, auf beiden Seiten.
test('Teile derselben Quelle im selben Zeitraum melden einander nicht und zählen im Vergleich mit dem Vorjahr als eine', () => {
  const p = calendarPeriod(2026)
  const teil1 = item({ period: p, category: 'Grundsteuer', description: 'Grundsteuer (anteilig)', sourceId: 'q1', amountCents: 12000 })
  const teil2 = item({ period: p, category: 'Grundsteuer', description: 'Grundsteuer (anteilig)', sourceId: 'q1', amountCents: 24500 })
  const vorjahr = [item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025' })]
  // Ohne Beleg, mit Vorjahr: früher „mehr als im Vorjahr“, jetzt eine Rechnung wie im Vorjahr
  assert.deepEqual(possibleDuplicates([teil1, teil2], calendarContext(2026), vorjahr), [])
  // Einer der Teile trägt den Beleg: Die Rechnung ist belegt, kein Paar „mit und ohne Beleg“
  assert.deepEqual(possibleDuplicates([{ ...teil1, invoiceFile: 'gs.pdf' }, teil2], calendarContext(2026), vorjahr), [])
  // Eine zweite Position daneben bleibt eine mögliche Doppelung, gemeldet mit allen Teilen
  const schaetzung = item({ period: p, category: 'Grundsteuer', description: 'Grundsteuer 2026' })
  assert.deepEqual(possibleDuplicates([teil1, teil2, schaetzung], calendarContext(2026), vorjahr).map((g) => g.map((i) => i.id)),
    [[teil1.id, teil2.id, schaetzung.id]])
  // Im Vorjahr zwei Teile einer Quelle sind eine Rechnung: Zwei Rechnungen jetzt sind mehr
  const vorjahrTeile = [
    item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025', sourceId: 'q0' }),
    item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025', sourceId: 'q0' }),
  ]
  assert.equal(possibleDuplicates([teil1, schaetzung], calendarContext(2026), vorjahrTeile).length, 1)
})

// #721: Unter „Heizung und Warmwasser“ stehen regelmäßig mehrere Rechnungen im Jahr (Brennstoff, Wartung,
// Schornsteinfeger, Betriebsstrom). Die Rückfrage kam bei „Wartung Ölheizung“ 260,00 € gegen „Heizöl 2.300 Liter“
// 2.185,00 €. Still ist sie nur, wenn nichts die beiden verbindet: anderer Betrag, andere Beschreibung, kein gemeinsamer
// Rechnungssteller, nicht derselbe Teil der Heizkosten. Jede andere Kostenart fragt wie bisher.
const HEIZUNG = 'Heizung und Warmwasser'
test('#721 Kandidaten: Heizung mit anderem Betrag, anderer Beschreibung und ohne gemeinsamen Rechnungssteller ist keine Doppelung', () => {
  const P = calendarPeriod(2026)
  const oel = item({ period: P, category: HEIZUNG, description: 'Heizöl 2.300 Liter', amountCents: 218500 })
  const ask = (q: Partial<Parameters<typeof sameCostCandidates>[1]>) => sameCostCandidates([oel], { period: P, category: HEIZUNG, ...q }).map((i) => i.id)
  assert.deepEqual(ask({ description: 'Wartung Ölheizung', amountCents: 26000 }), [])
  // Derselbe Betrag fällt weiter auf, gleich wie die Position heißt: dieselbe Rechnung zweimal.
  assert.deepEqual(ask({ description: 'Tankfüllung', amountCents: 218500 }), [oel.id])
  // Ähnliche Beschreibung (die Schätzung aus dem Vorjahr gegen die Rechnung) fällt weiter auf, auch mit anderem Betrag.
  assert.deepEqual(ask({ description: 'Heizöl', amountCents: 200000 }), [oel.id])
  // #757: Auch ohne Betrag gefragt (Belegbuchung, Posteingang) verbindet nur Beschreibung, Steller oder Brennstoff.
  assert.deepEqual(ask({ description: 'Wartung Ölheizung' }), [])
  assert.deepEqual(ask({ description: 'Wartung Ölheizung', amountCents: 0 }), [])
  assert.deepEqual(ask({ description: 'Öllieferung' }), [oel.id])
  // Gemeinsamer Rechnungssteller oder derselbe Teil der Heizkosten verbindet.
  const mitSteller = { ...oel, vendor: 'Brennstoffe Huber GmbH' }
  assert.deepEqual(sameCostCandidates([mitSteller], { period: P, category: HEIZUNG, description: 'Lieferung HEL', vendor: 'Brennstoffe Huber', amountCents: 150000 }).map((i) => i.id), [oel.id])
  const brennstoff = { ...oel, heatingPart: 'fuel' as const }
  assert.deepEqual(sameCostCandidates([brennstoff], { period: P, category: HEIZUNG, description: 'Lieferung HEL', heatingPart: 'fuel', amountCents: 150000 }).map((i) => i.id), [oel.id])
  assert.deepEqual(sameCostCandidates([brennstoff], { period: P, category: HEIZUNG, description: 'Wartung', heatingPart: 'operating', amountCents: 26000 }), [])
})

test('#721 Kandidaten: die Ausnahme gilt nur für die Heizung, die Grundsteuer fragt weiter bei anderem Betrag und anderer Beschreibung', () => {
  const P = calendarPeriod(2026)
  const schaetzung = item({ period: P, category: 'Grundsteuer', description: 'Grundsteuer 2026', amountCents: 61000 })
  assert.deepEqual(sameCostCandidates([schaetzung], { period: P, category: 'Grundsteuer', description: 'Abgabenbescheid Stadt Musterstadt Q1–Q4', amountCents: 61240 }).map((i) => i.id), [schaetzung.id])
})

// #721: Drei Wartungsrechnungen über je 145,00 €, jede einer anderen Wohnung direkt zugeordnet (Thermen je Wohnung), sind
// drei Rechnungen. Dieselbe Wohnung, oder eine Seite ohne Direktzuordnung, fragt weiter.
test('#721 Kandidaten: Direktzuordnung an verschiedene Wohnungen ist keine Doppelung, an dieselbe schon', () => {
  const P = calendarPeriod(2026)
  const eg = { ...item({ period: P, category: HEIZUNG, description: 'Wartung Therme', amountCents: 14500 }), key: 'direct' as const, directUnitId: 'eg' }
  const ask = (q: Partial<Parameters<typeof sameCostCandidates>[1]>) => sameCostCandidates([eg], { period: P, category: HEIZUNG, description: 'Wartung Therme', amountCents: 14500, ...q }).map((i) => i.id)
  assert.deepEqual(ask({ key: 'direct', directUnitId: 'og' }), [])
  assert.deepEqual(ask({ key: 'direct', directUnitId: 'eg' }), [eg.id])
  assert.deepEqual(ask({ key: 'area' }), [eg.id])
  assert.deepEqual(ask({}), [eg.id])
  // Auch bei jeder anderen Kostenart: Der Bescheid je Wohnung ist je eine Rechnung.
  const steuer = { ...item({ period: P, category: 'Grundsteuer', amountCents: 30000 }), key: 'direct' as const, directUnitId: 'eg' }
  assert.deepEqual(sameCostCandidates([steuer], { period: P, category: 'Grundsteuer', amountCents: 30000, key: 'direct', directUnitId: 'og' }), [])
})

test('#721 Mögliche Doppelung: drei Wartungen an drei Wohnungen bleiben still, zwei an derselben Wohnung melden sich', () => {
  const P = calendarPeriod(2026)
  const wartung = (unit: string, over: Partial<DuplicateItem> = {}) => ({ ...item({ period: P, category: HEIZUNG, description: `Wartung Therme ${unit}`, amountCents: 14500, ...over }), key: 'direct' as const, directUnitId: unit })
  const vorjahr = [item({ period: calendarPeriod(2025), category: HEIZUNG, description: 'Wartung Therme EG', amountCents: 14000 })]
  const drei = [wartung('EG', { invoiceFile: 'a.pdf' }), wartung('OG'), wartung('DG')]
  assert.deepEqual(possibleDuplicates(drei, calendarContext(2026), vorjahr), [])
  const doppelt = [wartung('EG', { invoiceFile: 'a.pdf' }), wartung('EG'), wartung('OG')]
  assert.deepEqual(possibleDuplicates(doppelt, calendarContext(2026), vorjahr).map((g) => g.map((i) => i.id)), [[doppelt[0]?.id, doppelt[1]?.id]])
  // Heizöl mit Beleg und Wartung ohne: zwei Rechnungen, kein Hinweis.
  const oel = item({ period: P, category: HEIZUNG, description: 'Heizöl 2.300 Liter', amountCents: 218500, invoiceFile: 'oel.pdf' })
  const service = item({ period: P, category: HEIZUNG, description: 'Wartung Ölheizung', amountCents: 26000 })
  assert.deepEqual(possibleDuplicates([oel, service], calendarContext(2026), []), [])
})

// Durchsicht von #721 (M2): Die erste Fassung von `distinctHeating` schwieg schon, wenn Betrag und Beschreibung abwichen.
// Damit blieben Abschläge gegen Jahresrechnung, dieselbe Rechnung mit einem Cent Unterschied oder brutto gegen netto und
// die Schätzung aus dem Vorjahr gegen die Rechnung still. Still ist es jetzt nur, wenn erkennbar verschiedene Arten von
// Heizkosten dastehen: zwei bekannte, verschiedene Teile der Heizkosten oder Beschreibungen verschiedener Art.
test('#721 Kandidaten: zwei Brennstoffrechnungen fragen immer, verschiedene Arten von Heizkosten bleiben still', () => {
  const P = calendarPeriod(2026)
  const ask = (vorhanden: Partial<DuplicateItem>, q: Partial<Parameters<typeof sameCostCandidates>[1]>) =>
    sameCostCandidates([item({ period: P, category: HEIZUNG, ...vorhanden })], { period: P, category: HEIZUNG, ...q }).length > 0
  // Abschläge gegen Jahresrechnung, kein Rechnungssteller.
  assert.equal(ask({ description: 'Gas Abschläge', amountCents: 165000 }, { description: 'Jahresrechnung Gas', amountCents: 182000 }), true)
  // Dieselbe Rechnung, ein Cent Unterschied im Betrag.
  assert.equal(ask({ description: 'Gasrechnung', amountCents: 180000 }, { description: 'Erdgas Jahresabrechnung', amountCents: 180001 }), true)
  // Dieselbe Rechnung brutto und netto, verschieden beschrieben.
  assert.equal(ask({ description: 'Heizöl 2300 l', amountCents: 218500 }, { description: 'Öllieferung', amountCents: 183613 }), true)
  // Die Schätzung aus dem Vorjahr gegen die Rechnung; der Steller steht nur an der Rechnung.
  assert.equal(ask({ description: 'Gas', amountCents: 170000 }, { description: 'Erdgas Jahresrechnung', vendor: 'Stadtwerke', amountCents: 182000 }), true)
  // #757: Eine unbekannte Art neben einer Wartung fragt nicht mehr (wie bei den breiten Kostenarten); neben einem
  // Brennstoff fragen „Gas Abschläge“ und Jahresrechnung weiter (erste Zeile oben).
  assert.equal(ask({ description: 'Abschläge', amountCents: 165000 }, { description: 'Wartung Brenner', amountCents: 26000 }), false)
  // Der ursprüngliche Anlass von #721 a bleibt still, ebenso zwei verschiedene Arten, die kein Brennstoff sind.
  assert.equal(ask({ description: 'Heizöl 2.300 Liter', amountCents: 218500 }, { description: 'Wartung Ölheizung', amountCents: 26000 }), false)
  assert.equal(ask({ description: 'Schornsteinfeger', amountCents: 9800 }, { description: 'Wartung Therme', amountCents: 26000 }), false)
  assert.equal(ask({ description: 'Messdienst Ablesung', amountCents: 31000 }, { description: 'Erdgas', amountCents: 182000 }), false)
  // #757: Zwei Wartungen mit anderer Beschreibung, anderem Betrag und ohne gemeinsamen Steller sind zwei Rechnungen.
  assert.equal(ask({ description: 'Wartung Brenner', amountCents: 26000 }, { description: 'Thermenwartung', amountCents: 19000 }), false)
  // Bekannte, verschiedene Teile der Heizkosten trennen auch bei unbekannter Beschreibung.
  assert.equal(ask({ description: 'Rechnung 1', amountCents: 165000, heatingPart: 'fuel' }, { description: 'Rechnung 2', amountCents: 26000, heatingPart: 'operating' }), false)
  // Drei Thermenwartungen per Direktzuordnung an drei Wohnungen bleiben still.
  const wartungen = ['eg', 'og', 'dg'].map((u) => ({ ...item({ period: P, category: HEIZUNG, description: 'Wartung Therme', amountCents: 14500 }), key: 'direct' as const, directUnitId: u }))
  assert.deepEqual(sameCostCandidates(wartungen.slice(0, 2), { period: P, category: HEIZUNG, description: 'Wartung Therme', amountCents: 14500, key: 'direct', directUnitId: 'dg' }), [])
})

// Nachprüfung von #721 (M-A, M-B): „Kundendienst Gastherme“ galt als Brennstoff und „Wärmepumpenstrom“ als Betriebsstrom;
// gegen „Wartung Therme“ bzw. „Heizstrom“ (dieselbe Rechnung brutto und netto) blieb die Rückfrage still.
test('Nachprüfung #721 Kandidaten: Heizstrom gegen Wärmepumpenstrom fragt, Kundendienst gegen Wartung seit #757 nur mit gemeinsamem Rechnungssteller', () => {
  const P = calendarPeriod(2026)
  const ask = (vorhanden: Partial<DuplicateItem>, q: Partial<Parameters<typeof sameCostCandidates>[1]>) =>
    sameCostCandidates([item({ period: P, category: HEIZUNG, ...vorhanden })], { period: P, category: HEIZUNG, ...q }).length > 0
  // #757: Kundendienst und Wartung ohne gemeinsamen Steller fragen nicht mehr; mit ihm schon.
  assert.equal(ask({ description: 'Kundendienst Gastherme', amountCents: 17850 }, { description: 'Wartung Therme', amountCents: 15000 }), false)
  assert.equal(ask({ description: 'Kundendienst Gastherme', vendor: 'Heizungsbau Maier', amountCents: 17850 }, { description: 'Wartung Therme', vendor: 'Heizungsbau Maier', amountCents: 15000 }), true)
  assert.equal(ask({ description: 'Heizstrom', amountCents: 210000 }, { description: 'Wärmepumpenstrom', amountCents: 176470 }), true)
  assert.equal(ask({ description: 'Wartung', amountCents: 26000 }, { description: 'Heizöl', amountCents: 218500 }), false)
})

// #757 Punkt 3: Eine eigene Heizkostenabrechnung hat regelmäßig mehrere Positionen desselben Teils (Wartung und
// Reparatur, Ablesedienst und Gerätemiete), und die Belegbuchung fragt ohne Betrag. „Heizung und Warmwasser“ zählt
// deshalb wie die breiten Kostenarten: erst ähnliche Beschreibung oder derselbe Rechnungssteller verbindet. Die echte
// Doppelerfassung bleibt erkannt: dieselbe Beschreibung, derselbe Steller, derselbe Betrag, zwei Brennstoffrechnungen.
test('#757 Kandidaten: Heizung wie eine breite Kostenart, ohne Rückfrage bei anderer Beschreibung und anderem Rechnungssteller', () => {
  const P = calendarPeriod(2026)
  const ask = (vorhanden: Partial<DuplicateItem>, q: Partial<Parameters<typeof sameCostCandidates>[1]>) =>
    sameCostCandidates([item({ period: P, category: HEIZUNG, ...vorhanden })], { period: P, category: HEIZUNG, ...q }).length > 0
  // Derselbe Teil „Betrieb“, verschiedene Rechnungen.
  assert.equal(ask({ description: 'Wartung Brenner', vendor: 'Heizungsbau Maier', amountCents: 26000, heatingPart: 'operating' },
    { description: 'Reparatur Umwälzpumpe', vendor: 'Sanitär Huber', amountCents: 41000, heatingPart: 'operating' }), false)
  // Ohne Betrag gefragt (Belegbuchung, Posteingang): der Ablesedienst neben dem Heizöl.
  assert.equal(ask({ description: 'Heizöl 2.300 Liter', vendor: 'Brennstoffe Huber', amountCents: 218500 }, { description: 'Ablesung Heizkostenverteiler', vendor: 'Ablesedienst Nord' }), false)
  assert.equal(ask({ description: 'Wartung Ölheizung', amountCents: 26000 }, { description: 'Thermenwartung OG', amountCents: 19000 }), false)
})

test('#757 Kandidaten: die echte Doppelerfassung bei der Heizung fragt weiter', () => {
  const P = calendarPeriod(2026)
  const ask = (vorhanden: Partial<DuplicateItem>, q: Partial<Parameters<typeof sameCostCandidates>[1]>) =>
    sameCostCandidates([item({ period: P, category: HEIZUNG, ...vorhanden })], { period: P, category: HEIZUNG, ...q }).length > 0
  // Dieselbe Rechnung zweimal erfasst, ähnlich beschrieben, auch ohne Betrag.
  assert.equal(ask({ description: 'Wartung Brenner 2026', amountCents: 26000 }, { description: 'Wartung Brenner', amountCents: 26000 }), true)
  assert.equal(ask({ description: 'Wartung Brenner', amountCents: 26000 }, { description: 'wartung brenner' }), true)
  // Derselbe Rechnungssteller.
  assert.equal(ask({ description: 'Jahreswartung', vendor: 'Heizungsbau Maier GmbH', amountCents: 26000 }, { description: 'Reparatur', vendor: 'Heizungsbau Maier', amountCents: 9000 }), true)
  // Derselbe Betrag, anders beschrieben (von Hand und aus dem Beleg).
  assert.equal(ask({ description: 'Ablesung', amountCents: 31000 }, { description: 'Messdienst Jahresrechnung', amountCents: 31000 }), true)
  // Zwei Brennstoffrechnungen fragen immer (Durchsicht von #721, M2), nach Teil oder Beschreibung.
  assert.equal(ask({ description: 'Gasrechnung', amountCents: 180000 }, { description: 'Erdgas Jahresabrechnung', amountCents: 180001 }), true)
  assert.equal(ask({ description: 'Rechnung 1', amountCents: 165000, heatingPart: 'fuel' }, { description: 'Rechnung 2', amountCents: 150000, heatingPart: 'fuel' }), true)
  assert.equal(ask({ description: 'Heizöl 2300 l', amountCents: 218500 }, { description: 'Öllieferung' }), true)
})

test('#757 Mögliche Doppelung: Wartung und Reparatur ohne Beleg neben dem Brennstoff mit Beleg bleiben still, dieselbe Wartung zweimal meldet sich', () => {
  const P = calendarPeriod(2026)
  const oel = item({ period: P, category: HEIZUNG, description: 'Heizöl', amountCents: 218500, heatingPart: 'fuel', invoiceFile: 'oel.pdf' })
  const wartung = item({ period: P, category: HEIZUNG, description: 'Wartung Brenner', amountCents: 26000, heatingPart: 'operating' })
  const reparatur = item({ period: P, category: HEIZUNG, description: 'Reparatur Umwälzpumpe', amountCents: 41000, heatingPart: 'operating', invoiceFile: 'rep.pdf' })
  assert.deepEqual(possibleDuplicates([oel, wartung, reparatur], calendarContext(2026), []), [])
  const nochmal = item({ period: P, category: HEIZUNG, description: 'Wartung Brenner 2026', amountCents: 26000, heatingPart: 'operating', invoiceFile: 'w.pdf' })
  assert.deepEqual(possibleDuplicates([oel, wartung, reparatur, nochmal], calendarContext(2026), []).map((g) => g.map((i) => i.id)), [[wartung.id, nochmal.id]])
})

// Durchsicht von #757 (Muss 1): Die Belegbuchung fragt ohne Betrag und legt Heizpositionen ohne Teil an; die Art hängt
// dann am Wortlaut. Brennstoff gegen eine Position unbekannter Art und zwei Positionen unbekannter Art fragen deshalb
// weiter: lieber einmal zu viel als Brennstoff doppelt verteilt.
test('Durchsicht #757 Kandidaten: Brennstoff gegen unbekannte Art und unbekannt gegen unbekannt fragen', () => {
  const P = calendarPeriod(2026)
  const ask = (vorhanden: Partial<DuplicateItem>, q: Partial<Parameters<typeof sameCostCandidates>[1]>) =>
    sameCostCandidates([item({ period: P, category: HEIZUNG, ...vorhanden })], { period: P, category: HEIZUNG, ...q }).length > 0
  // a) Abschläge mit Teil Brennstoff, gefragt ohne Betrag nach der Jahresrechnung der Stadtwerke.
  assert.equal(ask({ description: 'Abschläge', heatingPart: 'fuel', amountCents: 165000 }, { description: 'Jahresverbrauchsabrechnung', vendor: 'Stadtwerke' }), true)
  // b) Heizöl aus dem Vorjahr, gefragt ohne Betrag nach der Lieferung.
  assert.equal(ask({ description: 'Heizöl', amountCents: 200000 }, { description: 'Lieferung HEL 2300 l', vendor: 'Huber' }), true)
  // c) Öl gegen eine Rechnung ohne erkennbare Art.
  assert.equal(ask({ description: 'Öl' }, { description: 'Rechnung Nr 4711', vendor: 'Brennstoffe Huber' }), true)
  // d) mit Betrag: Abschläge gegen Jahresrechnung, beide ohne Teil.
  assert.equal(ask({ description: 'Abschläge 2026', amountCents: 165000 }, { description: 'Jahresverbrauchsabrechnung', amountCents: 182000 }), true)
  // e) mit Betrag: brutto gegen netto ohne erkennbare Art.
  assert.equal(ask({ description: 'Rechnung 4711', amountCents: 119000 }, { description: 'Heizkosten Stadtwerke', amountCents: 100000 }), true)
})

test('Durchsicht #757 Mögliche Doppelung: Abschläge gegen Jahresrechnung meldet der Hinweis der Berechnung wieder', () => {
  const P = calendarPeriod(2026)
  const abschlaege = item({ period: P, category: HEIZUNG, description: 'Abschläge 2026', amountCents: 165000 })
  const jahr = item({ period: P, category: HEIZUNG, description: 'Jahresverbrauchsabrechnung', amountCents: 182000, invoiceFile: 'j.pdf' })
  assert.deepEqual(possibleDuplicates([abschlaege, jahr], calendarContext(2026), []).map((g) => g.map((i) => i.id)), [[abschlaege.id, jahr.id]])
})

// Praxistest 0.22: Eine zweite Heizöl-Lieferung (Oktober, 4.000 l, 4.080,00 €) fragte „Dieselbe Rechnung?“ gegen die erste
// (März, 3.000 l, 3.150,00 €), nur weil der Lieferant derselbe war. Zwei Lieferungen eines gelieferten Brennstoffs mit
// verschiedenem Betrag sind zwei Rechnungen, wenn sie verschiedene Rechnungsdaten tragen oder mit verschiedenen
// Lieferungen verknüpft sind. Dieselbe Rechnung brutto gegen netto, die Schätzung aus dem Vorjahr und Abschläge gegen
// Jahresrechnung fragen weiter.
test('Praxistest 0.22: zwei Heizöl-Lieferungen mit anderem Datum oder anderer Lieferung fragen nicht', () => {
  const P = calendarPeriod(2025)
  const ask = (vorhanden: Partial<DuplicateItem>, q: Partial<Parameters<typeof sameCostCandidates>[1]>) =>
    sameCostCandidates([item({ period: P, category: HEIZUNG, ...vorhanden })], { period: P, category: HEIZUNG, ...q }).length > 0
  const maerz = { description: 'Heizöl Lieferung März 2025 (3.000 l)', vendor: 'Ölhandel Rhein-Neckar', amountCents: 315000, invoiceDate: '2025-03-15' }
  assert.equal(ask(maerz, { description: 'Heizöl Lieferung Oktober 2025 (4.000 l)', vendor: 'Ölhandel Rhein-Neckar', amountCents: 408000, invoiceDate: '2025-10-20' }), false)
  // Dieselbe Beschreibung, verknüpft mit verschiedenen Lieferungen der Seite Heizkosten.
  assert.equal(ask({ description: 'Heizöl', amountCents: 315000, fuelDeliveryId: 'l1' }, { description: 'Heizöl', amountCents: 408000, fuelDeliveryId: 'l2' }), false)
  // Die Schätzung aus dem Vorjahr (ohne Datum, Menge des Vorjahres) gegen die Rechnung: fragt.
  assert.equal(ask({ description: 'Heizöl Lieferung März 2025 (2.800 l)', amountCents: 290000 }, { description: 'Heizöl Lieferung März 2025 (3.000 l)', amountCents: 315000, invoiceDate: '2025-03-15' }), true)
  // Andere Rechnungsdaten, ohne Menge.
  assert.equal(ask({ description: 'Pellets', vendor: 'Holzhof', amountCents: 120000, invoiceDate: '2025-02-10' }, { description: 'Pelletlieferung', vendor: 'Holzhof', amountCents: 98000, invoiceDate: '2025-10-02' }), false)
  // Gleiches Rechnungsdatum: fragt.
  assert.equal(ask({ ...maerz, invoiceDate: '2025-03-12' }, { description: 'Heizöl', amountCents: 264706, invoiceDate: '2025-03-12' }), true)
  // Gleicher Betrag: fragt, auch mit anderem Datum.
  assert.equal(ask(maerz, { description: 'Heizöl Lieferung', amountCents: 315000, invoiceDate: '2025-04-01' }), true)
  // Gas ist kein gelieferter Brennstoff: Abschläge gegen Jahresrechnung mit verschiedenen Daten fragen weiter.
  assert.equal(ask({ description: 'Gas Abschläge', amountCents: 165000, invoiceDate: '2025-12-01' }, { description: 'Jahresrechnung Gas', amountCents: 182000, invoiceDate: '2026-01-20' }), true)
})

// #895 (Diskussion #867): Unter „Wasser/Abwasser“ stehen meist zwei Rechnungen je Zeitraum, etwa Schmutzwasser (mit
// Niederschlagswasser) nach Fläche auf dem Gebührenbescheid und Kaltwasser nach Zähler, oft vom selben Versorger. Bei
// jeder zweiten kam „schon erfasst … verknüpfen oder bewusst als neue Position anlegen“, bei 60 Objekten 60 Mal. Wie
// bei der Heizung verbindet nur noch etwas Gemeinsames (Beschreibung, Rechnungssteller, Betrag, dieselbe Leistung);
// erkennbar verschiedene Leistungen und ein anderer Schlüssel sind keine Dublette. Die echte Doppelerfassung und die
// Schätzung aus dem Vorjahr fragen weiter.
test('#895: Wasser/Abwasser fragt nur, wenn etwas die Positionen verbindet', () => {
  const P = calendarPeriod(2026)
  const WASSER = 'Wasser/Abwasser'
  const faelle: { fall: string; vorhanden: Partial<DuplicateItem>; neu: Partial<Parameters<typeof sameCostCandidates>[1]>; fragt: boolean }[] = [
    { fall: 'Schmutzwasser gegen Kaltwasser, gleicher Versorger', fragt: false,
      vorhanden: { description: 'Schmutzwassergebühren', vendor: 'Stadtwerke Musterstadt', amountCents: 98835, key: 'area' },
      neu: { description: 'Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210, key: 'meter' } },
    { fall: 'Schmutzwasser gegen Kaltwasser, gleicher Versorger, ohne Schlüssel', fragt: false,
      vorhanden: { description: 'Schmutzwassergebühren', vendor: 'Stadtwerke Musterstadt', amountCents: 98835 },
      neu: { description: 'Kaltwasser Verbrauch', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 } },
    { fall: 'Schmutz- und Niederschlagswasser gegen Frischwasser', fragt: false,
      vorhanden: { description: 'Schmutz- und Niederschlagswasser', vendor: 'Stadt Musterstadt', amountCents: 98835 },
      neu: { description: 'Frischwasser', vendor: 'Stadt Musterstadt', amountCents: 64210 } },
    { fall: 'Niederschlagswasser gegen Trinkwasser', fragt: false,
      vorhanden: { description: 'Niederschlagswassergebühr', vendor: 'Stadt Musterstadt', amountCents: 21000 },
      neu: { description: 'Trinkwasser', vendor: 'Stadt Musterstadt', amountCents: 64210 } },
    { fall: 'Schmutzwasser gegen Niederschlagswasser', fragt: false,
      vorhanden: { description: 'Schmutzwasser', vendor: 'Stadt Musterstadt', amountCents: 77835 },
      neu: { description: 'Niederschlagswasser', vendor: 'Stadt Musterstadt', amountCents: 21000 } },
    { fall: 'verschiedene Beschreibung und Steller, anderer Betrag', fragt: false,
      vorhanden: { description: 'Gebührenbescheid', vendor: 'Stadt Musterstadt', amountCents: 98835 },
      neu: { description: 'Jahresrechnung', vendor: 'Wasserverband Nord', amountCents: 64210 } },
    { fall: 'gleiche Beschreibung, anderer Schlüssel (neue Zähler: Fläche wird Zähler)', fragt: true,
      vorhanden: { description: 'Wassergebühren', amountCents: 98835, key: 'area' },
      neu: { description: 'Wassergebühren', amountCents: 64210, key: 'meter' } },
    { fall: 'Entwässerungsgebühr gegen Kaltwasser, gleicher Versorger', fragt: false,
      vorhanden: { description: 'Entwässerungsgebühr', vendor: 'Stadtwerke Musterstadt', amountCents: 98835 },
      neu: { description: 'Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 } },
    { fall: 'Sielbenutzungsgebühr gegen Trinkwasser, gleicher Versorger', fragt: false,
      vorhanden: { description: 'Sielbenutzungsgebühr', vendor: 'Stadtwerke Musterstadt', amountCents: 98835 },
      neu: { description: 'Trinkwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 } },
    { fall: 'Schmutzwasser gegen Kaltwasser, gleicher Versorger, anderer Schlüssel', fragt: false,
      vorhanden: { description: 'Schmutzwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 98835, key: 'area' },
      neu: { description: 'Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210, key: 'meter' } },
    { fall: 'unbekannte Leistung, gleicher Versorger, anderer Schlüssel', fragt: false,
      vorhanden: { description: 'Gebührenbescheid', vendor: 'Stadtwerke Musterstadt', amountCents: 98835, key: 'area' },
      neu: { description: 'Jahresrechnung', vendor: 'Stadtwerke Musterstadt', amountCents: 64210, key: 'meter' } },
    { fall: 'unbekannte Leistung, gleicher Versorger', fragt: true,
      vorhanden: { description: 'Gebührenbescheid', vendor: 'Stadtwerke Musterstadt', amountCents: 98835 },
      neu: { description: 'Jahresrechnung', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 } },
    { fall: 'zweimal dieselbe Kaltwasser-Rechnung', fragt: true,
      vorhanden: { description: 'Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210, key: 'meter' },
      neu: { description: 'Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210, key: 'meter' } },
    { fall: 'dieselbe Rechnung, von Hand und aus dem Beleg anders beschrieben', fragt: true,
      vorhanden: { description: 'Rechnung 4711', amountCents: 64210 },
      neu: { description: 'Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 } },
    { fall: 'gleicher Steller und gleiche Leistung, anderer Betrag (brutto gegen netto)', fragt: true,
      vorhanden: { description: 'Frischwasser 2026', vendor: 'Stadtwerke Musterstadt', amountCents: 60000 },
      neu: { description: 'Wasserbezug laut Zähler', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 } },
    { fall: 'dieselbe Leistung, anders benannt und anderer Steller', fragt: true,
      vorhanden: { description: 'Kaltwasser 2026', vendor: 'Stadtwerke', amountCents: 60000 },
      neu: { description: 'Trinkwasser Jahresabrechnung', vendor: 'SW Musterstadt GmbH', amountCents: 64210 } },
    { fall: 'Schätzung aus dem Vorjahr „Wasser“ gegen neue Rechnung „Wasser“', fragt: true,
      vorhanden: { description: 'Wasser 2026', amountCents: 0, key: 'persons' },
      neu: { description: 'Wasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 } },
    { fall: 'Schätzung „Wasser/Abwasser“ (alles) gegen Schmutzwasser', fragt: true,
      vorhanden: { description: 'Wasser/Abwasser 2026', amountCents: 150000 },
      neu: { description: 'Schmutzwasser', vendor: 'Stadt Musterstadt', amountCents: 98835 } },
    { fall: 'Abwasser gegen Schmutz- und Niederschlagswasser (dieselbe Leistung)', fragt: true,
      vorhanden: { description: 'Abwasser', amountCents: 90000 },
      neu: { description: 'Schmutz- und Niederschlagswasser', vendor: 'Stadt Musterstadt', amountCents: 98835 } },
    { fall: 'gleicher Betrag, gleicher Versorger, verschiedene Leistung (Betrag geht vor)', fragt: true,
      vorhanden: { description: 'Schmutzwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 },
      neu: { description: 'Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 } },
    { fall: 'Gutschrift gegen Rechnung derselben Leistung', fragt: false,
      vorhanden: { description: 'Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210 },
      neu: { description: 'Kaltwasser Gutschrift', vendor: 'Stadtwerke Musterstadt', amountCents: -5745 } },
    { fall: 'zwei Gutschriften derselben Leistung', fragt: true,
      vorhanden: { description: 'Gutschrift Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: -5745 },
      neu: { description: 'Gutschrift Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: -5745 } },
  ]
  for (const f of faelle) {
    const found = sameCostCandidates([item({ period: P, category: WASSER, ...f.vorhanden })], { period: P, category: WASSER, ...f.neu })
    assert.equal(found.length > 0, f.fragt, f.fall)
  }
})

test('#895: der Hinweis meldet Schmutzwasser und Kaltwasser nicht, eine doppelt erfasste Rechnung weiter', () => {
  const P = calendarPeriod(2026)
  const WASSER = 'Wasser/Abwasser'
  const vorjahr = [item({ period: calendarPeriod(2025), category: WASSER, description: 'Schmutzwassergebühren', vendor: 'Stadtwerke Musterstadt' })]
  const schmutz = item({ period: P, category: WASSER, description: 'Schmutzwassergebühren', vendor: 'Stadtwerke Musterstadt', amountCents: 98835, key: 'area', invoiceFile: 's.pdf' })
  const kalt = item({ period: P, category: WASSER, description: 'Kaltwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 64210, key: 'meter' })
  assert.deepEqual(possibleDuplicates([schmutz, kalt], calendarContext(2026), vorjahr), [])
  const nochmal = { ...kalt, id: 'kalt-2', invoiceFile: 'k.pdf' }
  assert.deepEqual(possibleDuplicates([schmutz, kalt, nochmal], calendarContext(2026), vorjahr).map((g) => g.map((i) => i.id)), [[kalt.id, nochmal.id]])
})

// Durchsicht von #895: Ein Ergänzungsstrich („Frisch- und Abwasser“) nennt auch Frischwasser; und die Schätzung aus dem
// Vorjahr nach Fläche gegen die Rechnung nach Zähler (neue Wasserzähler) muss gefunden werden, im Formular und im Hinweis.
test('#895: Ergänzungsstrich nennt Frischwasser, Schätzung nach Fläche gegen Rechnung nach Zähler fragt', () => {
  const P = calendarPeriod(2026)
  const WASSER = 'Wasser/Abwasser'
  for (const description of ['Frisch- und Abwasser', 'Kalt- und Abwasser', 'Trink- und Schmutzwasser', 'Frisch-/Abwasser']) {
    const found = sameCostCandidates([item({ period: P, category: WASSER, description, vendor: 'Stadtwerke Musterstadt', amountCents: 150000 })],
      { period: P, category: WASSER, description: 'Frischwasser', vendor: 'Stadtwerke Musterstadt', amountCents: 162045 })
    assert.equal(found.length, 1, description)
  }
  const vorjahr = [item({ period: calendarPeriod(2025), category: WASSER, description: 'Wasser/Abwasser 2025', vendor: 'Stadtwerke Musterstadt', amountCents: 150000, key: 'area' })]
  const schaetzung = item({ period: P, category: WASSER, description: 'Wasser/Abwasser 2026', vendor: 'Stadtwerke Musterstadt', amountCents: 150000, key: 'area' })
  const rechnung = item({ period: P, category: WASSER, description: 'Wasser/Abwasser 2026', vendor: 'Stadtwerke Musterstadt', amountCents: 162045, key: 'meter', invoiceFile: 'r.pdf' })
  assert.equal(sameCostCandidates([schaetzung], { period: P, category: WASSER, description: rechnung.description, vendor: rechnung.vendor, amountCents: rechnung.amountCents, key: 'meter' }).length, 1)
  assert.deepEqual(possibleDuplicates([schaetzung, rechnung], calendarContext(2026), vorjahr).map((g) => g.map((i) => i.id)), [[schaetzung.id, rechnung.id]])
})
