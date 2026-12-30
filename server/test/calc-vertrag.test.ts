// Nicht vereinbarte Betriebskosten trägt der Vermieter (#258, Entwurf Entscheidungen 2, 5, 6). Steht ein
// Mietverhältnis in `notAgreedTenancyIds` einer Position, bleibt seine Wohnung in der Verteilbasis; verteilt
// wird wie heute, und sein Anteil geht mit dem Grund `notAgreed` an den Vermieter. Bei „Sonstige
// Betriebskosten“ meldet ein Hinweis die Mietverhältnisse ohne Antwort. Jede Zahl ist von Hand nachgerechnet.

import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReport, type ComputedSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import type { LandlordPart, Notice } from '../../shared/types.ts'
import { GEWERBE_ONLY_CATEGORY } from '../../shared/categories.ts'
import { GLOSSARY } from '../../shared/glossary.ts'
import { exampled } from '../testing/glossaryText.ts'

const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const garden = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({
  id: 'k', period: calendarPeriod(2025), category: 'Gartenpflege', description: 'Gartenpflege', amountCents: 100000, key: 'area', ...over,
})
const source = (s: Partial<SnapshotSource>): SnapshotSource => ({
  units: [unit('u1'), unit('u2')], tenancies: [tenancy('t1', 'u1'), tenancy('t2', 'u2')], costItems: [garden()],
  meters: [], readings: [], payments: [], closedSettlements: [], ...s,
})
const settle = (s: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf(source(s), 2025))
const shareOf = (s: ComputedSettlement, tenancyId: string, itemId = 'k'): number => {
  const st = s.statements.find((x) => x.tenancyId === tenancyId) ?? assert.fail(`keine Abrechnung für ${tenancyId}`)
  return st.rows.filter((r) => r.costItemId === itemId).reduce((a, r) => a + r.shareCents, 0)
}
const partsOf = (s: ComputedSettlement, itemId = 'k'): LandlordPart[] => {
  const row = s.landlord.rows.find((r) => r.costItemId === itemId) ?? assert.fail(`keine Zeile des Vermieteranteils für ${itemId}`)
  return row.landlordParts ?? assert.fail(`Zeile ${itemId} ohne Zerlegung`)
}
const noticesOf = (s: ComputedSettlement, code: string): Notice[] => s.notices.filter((n) => n.code === code)

test('nicht vereinbart: Fläche, der Anteil von t1 geht an den Vermieter, t2 trägt unverändert die Hälfte', () => {
  const s = settle({ costItems: [garden({ notAgreedTenancyIds: ['t1'] })] })
  assert.equal(shareOf(s, 't1'), 0)
  assert.equal(shareOf(s, 't2'), 50000)
  assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 50000 }])
  // Die Position fehlt in der Abrechnung von t1 (BGH VIII ZR 93/15): keine Zeile, auch keine mit 0 €.
  const st = s.statements.find((x) => x.tenancyId === 't1') ?? assert.fail('keine Abrechnung für t1')
  assert.equal(st.rows.some((r) => r.costItemId === 'k'), false)
})

test('nicht vereinbart: Der Rest-Cent bleibt beim anderen Mieter wie ohne Eintrag (#1547)', () => {
  // 100,01 € auf zwei gleiche Mieter: je 5.000,5 ct. Den Cent bekommt nach der Kennung t1; mit einem Eintrag beim anderen bleibt es dabei.
  const of = (amountCents: number, notAgreedTenancyIds: string[]) => {
    const s = settle({ costItems: [garden({ amountCents, key: 'units', notAgreedTenancyIds })] })
    return [shareOf(s, 't1'), shareOf(s, 't2'), s.landlord.totalCents]
  }
  assert.deepEqual(of(10001, []), [5001, 5000, 0])
  assert.deepEqual(of(10001, ['t2']), [5001, 0, 5000])
  assert.deepEqual(of(10001, ['t1']), [0, 5000, 5001])
  assert.deepEqual(of(10001, ['t1', 't2']), [0, 0, 10001])
  assert.deepEqual(of(-10001, ['t2']), [-5001, 0, -5000])
})

test('nicht vereinbart und „nur Gewerbe“: Der Teil des Eingetragenen steht ganz unter „nicht vereinbart“ (#1547)', () => {
  // Beide Läden sind ab 01.07. Wohnung: Von je 500 € tragen die Mieter 181 von 365 Tagen, 24.794,52 ct, der Vermieter zusammen 50.410,96 ct. Von den
  // zwei Rest-Cent bekommt er einen (0,96) und t1 den anderen.
  const shop = (id: string) => unit(id, { kind: 'gewerbe', kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] })
  const run = (notAgreedTenancyIds: string[]) => settle({ units: [shop('u1'), shop('u2')], costItems: [garden({ category: GEWERBE_ONLY_CATEGORY, notAgreedTenancyIds })] })
  assert.deepEqual([shareOf(run([]), 't2'), partsOf(run([]))], [24794, [{ reason: 'notCommercial', cents: 50411 }]])
  // Mit dem Eintrag bei t1 sind seine ganzen 500 € „nicht vereinbart“, unter „nur Gewerbe“ bleibt der Teil von t2.
  const parts = partsOf(run(['t1']))
  assert.equal(shareOf(run(['t1']), 't2'), 24794)
  const of = (reason: string) => parts.find((p) => p.reason === reason)?.cents ?? 0
  assert.ok(Math.abs(of('notAgreed') - 50000) <= 1 && Math.abs(of('notCommercial') - 25205.48) < 1, JSON.stringify(parts))
  assert.equal(of('notAgreed') + of('notCommercial'), 100000 - 24794)
})

test('nicht vereinbart gegen den heutigen Behelf: ohne u1 in den Teilnehmern trägt t2 alles, und das ist der gewollte Unterschied', () => {
  // Der Behelf (#94) nimmt u1 aus der Verteilbasis; dann trägt t2 die vollen 1.000 €. Richtig ist, dass die
  // Wohnung in der Basis bleibt und ihr Anteil beim Vermieter landet (Entwurf, „Ziel und Warum“).
  const behelf = settle({ costItems: [garden({ participantUnitIds: ['u2'] })] })
  assert.equal(shareOf(behelf, 't2'), 100000)
  const richtig = settle({ costItems: [garden({ notAgreedTenancyIds: ['t1'] })] })
  assert.equal(shareOf(richtig, 't2'), 50000)
})

test('nicht vereinbart beim Mieterwechsel: nur t1a, t1b trägt seinen Teil wie ohne Eintrag', () => {
  const tenancies = [tenancy('t1a', 'u1', { end: '2025-06-30' }), tenancy('t1b', 'u1', { start: '2025-07-01' }), tenancy('t2', 'u2')]
  const ohne = settle({ tenancies })
  const mit = settle({ tenancies, costItems: [garden({ notAgreedTenancyIds: ['t1a'] })] })
  // 1.000 € × 50/100 × 181/365 = 247,95 € für t1a, × 184/365 = 252,05 € für t1b.
  assert.equal(shareOf(ohne, 't1a'), 24795)
  assert.equal(shareOf(ohne, 't1b'), 25205)
  assert.equal(shareOf(mit, 't1a'), 0)
  assert.equal(shareOf(mit, 't1b'), 25205)
  assert.equal(shareOf(mit, 't2'), 50000)
  assert.deepEqual(partsOf(mit), [{ reason: 'notAgreed', cents: 24795 }])
})

test('nicht vereinbart bei Einzelbeträgen: der Betrag von t1 geht an den Vermieter, kein Rest nach Einzelbeträgen', () => {
  const s = settle({ costItems: [garden({ key: 'amounts', amountCents: 50000, tenancyAmounts: { t1: 30000, t2: 20000 }, notAgreedTenancyIds: ['t1'] })] })
  assert.equal(shareOf(s, 't1'), 0)
  assert.equal(shareOf(s, 't2'), 20000)
  assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 30000 }])
  assert.equal(noticesOf(s, 'amounts.missing').length, 0)
})

test('nicht vereinbart bei Direktzuordnung: die ganze Position geht an den Vermieter', () => {
  const s = settle({ costItems: [garden({ key: 'direct', directUnitId: 'u1', notAgreedTenancyIds: ['t1'] })] })
  assert.equal(shareOf(s, 't1'), 0)
  assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 100000 }])
})

test('Hinweis allocation.not-agreed: je Mietverhältnis mit Position und Betrag, Auslegung unter „Mehr dazu“', () => {
  const s = settle({ costItems: [garden({ notAgreedTenancyIds: ['t1'] })] })
  const [n, ...rest] = noticesOf(s, 'allocation.not-agreed')
  assert.ok(n, 'kein Hinweis allocation.not-agreed')
  assert.equal(rest.length, 0)
  assert.equal(n.level, 'hint')
  assert.deepEqual(n.subject, { kind: 'tenancy', id: 't1' })
  assert.match(n.text, /Mieter t1 \(u1\)/)
  assert.match(n.text, /„Gartenpflege“/)
  assert.match(n.text, /500,00 €/)
  assert.match(n.text, /§ 556 Abs\. 1 BGB/)
  assert.match(n.text, /VIII ZR 159\/05/)
  assert.ok(n.terms?.includes('notAgreedCosts'))
  // Ohne Eintrag kein Hinweis.
  assert.equal(noticesOf(settle({}), 'allocation.not-agreed').length, 0)
})

test('„Sonstige Betriebskosten“ ohne Antwort: verteilt wie heute, der Hinweis nennt beide Mieter mit Betrag', () => {
  const other = garden({ category: 'Sonstige Betriebskosten', description: 'Dachrinnenreinigung', amountCents: 20000 })
  const s = settle({ costItems: [other] })
  assert.equal(shareOf(s, 't1'), 10000)
  assert.equal(shareOf(s, 't2'), 10000)
  const [n, ...rest] = noticesOf(s, 'allocation.other-unanswered')
  assert.ok(n, 'kein Hinweis allocation.other-unanswered')
  assert.equal(rest.length, 0)
  assert.equal(n.level, 'hint')
  assert.deepEqual(n.subject, { kind: 'costItem', id: 'k' })
  assert.match(n.text, /„Dachrinnenreinigung“/)
  assert.match(n.text, /Mieter t1 \(u1\) mit 100,00 €/)
  assert.match(n.text, /Mieter t2 \(u2\) mit 100,00 €/)
  assert.match(n.text, /VIII ZR 167\/03/)
  assert.ok(n.terms?.includes('namedOtherCosts'))
  // Beide im Vertrag benannt: kein Hinweis.
  assert.equal(noticesOf(settle({ costItems: [{ ...other, namedTenancyIds: ['t1', 't2'] }] }), 'allocation.other-unanswered').length, 0)
  // Einer benannt, einer nicht vereinbart: auch keiner.
  const both = settle({ costItems: [{ ...other, namedTenancyIds: ['t2'], notAgreedTenancyIds: ['t1'] }] })
  assert.equal(noticesOf(both, 'allocation.other-unanswered').length, 0)
  // Nur einer beantwortet: der andere bleibt im Hinweis.
  const [one] = noticesOf(settle({ costItems: [{ ...other, namedTenancyIds: ['t2'] }] }), 'allocation.other-unanswered')
  assert.ok(one)
  assert.match(one.text, /Mieter t1 \(u1\) mit 100,00 €/)
  assert.doesNotMatch(one.text, /Mieter t2/)
})

test('Steuer unverändert: die Position bleibt voll Werbungskosten, nur die Umlage von t1 entfällt', () => {
  const ohne = snapshotOf(source({}), 2025)
  const mit = snapshotOf(source({ costItems: [garden({ notAgreedTenancyIds: ['t1'] })] }), 2025)
  const a = taxReport(ohne)
  const b = taxReport(mit)
  assert.deepEqual(b.expenses, a.expenses)
  assert.deepEqual(b.income, a.income)
  const group = b.expenses.groups.find((g) => g.categories.some((c) => c.category === 'Gartenpflege')) ?? assert.fail('keine Gruppe mit Gartenpflege')
  assert.equal(group.categories.find((c) => c.category === 'Gartenpflege')?.amountCents, 100000)
  assert.equal(group.privateCents, 0)
  // Was entfällt, ist die Erstattung durch t1: 500 € weniger bei den Mietern.
  const sa = computeSettlement(ohne)
  const sb = computeSettlement(mit)
  const tenants = (s: ComputedSettlement) => s.statements.reduce((x, st) => x + st.totalShareCents, 0)
  assert.equal(tenants(sa) - tenants(sb), 50000)
})

test('nicht vereinbart gilt nicht bei Heizung, nicht Umlagefähigem und Rücklage (Wiederherstellen prüft das nicht)', () => {
  for (const category of ['Heizung und Warmwasser', 'Nicht umlagefähig', 'Zuführung Erhaltungsrücklage']) {
    const ohne = settle({ costItems: [garden({ category, description: category })] })
    const mit = settle({ costItems: [garden({ category, description: category, notAgreedTenancyIds: ['t1'], namedTenancyIds: ['t2'] })] })
    assert.deepEqual(mit.statements, ohne.statements, category)
    assert.deepEqual(mit.landlord, ohne.landlord, category)
    assert.equal(noticesOf(mit, 'allocation.not-agreed').length, 0, category)
  }
})

test('Lexikon: die Beispiele zu notAgreedCosts und namedOtherCosts sind die Rechnung von oben', () => {
  // Gartenpflege: A nicht vereinbart, B 500 €, Vermieter 500 €; mit dem Behelf trüge B 1.000 €.
  const s = settle({ costItems: [garden({ notAgreedTenancyIds: ['t1'] })] })
  assert.equal(shareOf(s, 't2'), 50000)
  assert.equal(partsOf(s).find((p) => p.reason === 'notAgreed')?.cents, 50000)
  assert.match(exampled(GLOSSARY.notAgreedCosts), /1\.000 € × 50\/100 = 500 €, und die übrigen 500 € trägt der Vermieter/)
  assert.match(exampled(GLOSSARY.notAgreedCosts), /trüge B die ganzen 1\.000 €/)
  // Dachrinnenreinigung: nur B benannt, A nicht vereinbart.
  const o = settle({ costItems: [garden({ category: 'Sonstige Betriebskosten', description: 'Dachrinnenreinigung', amountCents: 20000, namedTenancyIds: ['t2'], notAgreedTenancyIds: ['t1'] })] })
  assert.equal(shareOf(o, 't2'), 10000)
  assert.deepEqual(partsOf(o), [{ reason: 'notAgreed', cents: 10000 }])
  assert.match(exampled(GLOSSARY.namedOtherCosts), /200 € × 50\/100 = 100 €; den Anteil von Mieter A über 100 € trägt der Vermieter/)
  assert.match(GLOSSARY.namedOtherCosts.norm ?? '', /BGH, Urteil vom 07\.04\.2004, VIII ZR 167\/03/)
  assert.match(GLOSSARY.notAgreedCosts.norm ?? '', /BGH, Urteil vom 31\.05\.2006, VIII ZR 159\/05/)
})

test('Hinweis allocation.not-agreed: zwei Positionen desselben Mieters in einem Hinweis, Beträge zusammen gleich der Zeile', () => {
  const s = settle({
    tenancies: [tenancy('t1', 'u1'), tenancy('t2', 'u2'), tenancy('t3', 'u3')],
    units: [unit('u1'), unit('u2'), unit('u3')],
    costItems: [
      garden({ amountCents: 100, notAgreedTenancyIds: ['t1', 't2'] }),
      garden({ id: 'k2', category: 'Hauswart', description: 'Hauswart', amountCents: 30000, notAgreedTenancyIds: ['t1'] }),
    ],
  })
  // 1,00 € auf drei gleiche Wohnungen: je 33,33 Cent, der Restcent geht an den Vermieter; zusammen 67 Cent für t1 und t2.
  assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 67 }])
  const ns = noticesOf(s, 'allocation.not-agreed')
  assert.deepEqual(ns.map((n) => n.subject?.id), ['t1', 't2'])
  const [first, second] = ns
  assert.ok(first && second)
  assert.match(first.text, /die Positionen „Gartenpflege“ \(0,(33|34) €\) und „Hauswart“ \(100,00 €\) nicht/)
  assert.match(second.text, /die Position „Gartenpflege“ \(0,(33|34) €\) nicht/)
  const cents = (t: string) => Number(/„Gartenpflege“ \(0,(\d\d) €\)/.exec(t)?.[1])
  assert.equal(cents(first.text) + cents(second.text), 67)
})

test('Abzug Betriebsstrom: übernimmt „nicht vereinbart“ seiner Stromrechnung, t1 bekommt keine Gutschrift', () => {
  // Durchsicht des Endstands: Der Abzug (negativ, verknüpft über `operatingPowerGeneralId`) ist ein Ausschnitt der
  // Stromrechnung. Trägt t1 die Rechnung laut Vertrag nicht, darf er auch aus dem Abzug nichts gutgeschrieben
  // bekommen; sonst zahlte der Vermieter ihm einen Teil der Kosten aus, die er nie getragen hat.
  const strom = garden({ id: 'strom', category: 'Beleuchtung/Allgemeinstrom', description: 'Hausstrom', amountCents: 100000, notAgreedTenancyIds: ['t1'] })
  const abzug = garden({ id: 'ab', category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug Betriebsstrom', amountCents: -20000, operatingPower: 'deduction', operatingPowerGeneralId: 'strom' })
  const ohne = settle({ costItems: [{ ...strom, notAgreedTenancyIds: null }, abzug] })
  const s = settle({ costItems: [strom, abzug] })
  // Rechnung: 1.000 € × 50/100 = 500 € je Wohnung; Abzug: −200 € × 50/100 = −100 € je Wohnung.
  assert.equal(shareOf(s, 't1', 'strom'), 0)
  assert.equal(shareOf(s, 't1', 'ab'), 0)
  // t2 trägt unverändert, was er ohne Eintrag trüge.
  assert.equal(shareOf(s, 't2', 'strom'), shareOf(ohne, 't2', 'strom'))
  assert.equal(shareOf(s, 't2', 'ab'), shareOf(ohne, 't2', 'ab'))
  assert.equal(shareOf(s, 't2', 'strom'), 50000)
  assert.equal(shareOf(s, 't2', 'ab'), -10000)
  // Beim Vermieter: 500 € aus der Rechnung, −100 € aus dem Abzug, zusammen 400 € `notAgreed`.
  assert.deepEqual(partsOf(s, 'strom'), [{ reason: 'notAgreed', cents: 50000 }])
  assert.deepEqual(partsOf(s, 'ab'), [{ reason: 'notAgreed', cents: -10000 }])
  // Der Hinweis zu t1 nennt beide Ausschnitte.
  const [n] = noticesOf(s, 'allocation.not-agreed')
  assert.ok(n, 'kein Hinweis allocation.not-agreed')
  assert.match(n.text, /„Hausstrom“ \(500,00 €\) und „Abzug Betriebsstrom“ \(-100,00 €\)/)
})

test('Hinweis allocation.not-agreed bei Pauschale und Inklusivmiete: ohne den Satz zur Abrechnung, die es nicht gibt', () => {
  // Durchsicht des Endstands: Ein Mieter mit Pauschale oder Inklusivmiete bekommt keine Abrechnung der kalten Kosten;
  // „In der Abrechnung von … fehlt sie“ wäre falsch. Der Anteil steht trotzdem beim Vermieter als `notAgreed`.
  for (const costModel of ['flatRate', 'inclusive'] as const) {
    const s = settle({ tenancies: [tenancy('t1', 'u1', { costModel }), tenancy('t2', 'u2')], costItems: [garden({ notAgreedTenancyIds: ['t1'] })] })
    const [n] = noticesOf(s, 'allocation.not-agreed')
    assert.ok(n, `${costModel}: kein Hinweis allocation.not-agreed`)
    assert.match(n.text, /Mieter t1 \(u1\) trägt laut Mietvertrag die Position „Gartenpflege“ \(500,00 €\) nicht/, costModel)
    assert.doesNotMatch(n.text, /In der Abrechnung von/, costModel)
    assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 50000 }], costModel)
  }
  // Mit Abrechnung bleibt der Satz.
  const [n] = noticesOf(settle({ costItems: [garden({ notAgreedTenancyIds: ['t1'] })] }), 'allocation.not-agreed')
  assert.match(n?.text ?? '', /In der Abrechnung von Mieter t1 \(u1\) fehlt sie\./)
})

// #316 (S1-9, Nachtrag zu #258): § 556 BGB und die Betriebskostenverordnung gelten nur für Wohnraum. Bei Gewerbe (und
// Stellplatz oder Lager mit gewählter Art) ist umlegbar, was der Vertrag bestimmt oder bestimmbar nennt (BGH, Urteil vom
// 08.04.2020, XII ZR 120/18, Leitsatz a). Die Hinweise aus #258 bleiben für Wohnungen; für Gewerbe stehen eigene Codes
// mit derselben Stufe. Verteilt wird unverändert.
const shop = (): SnapshotUnit => unit('u1', { kind: 'gewerbe' })

test('Gewerbe, nicht vereinbart: eigener Hinweis mit XII ZR 120/18 statt § 556 BGB, Beträge wie bei der Wohnung', () => {
  const s = settle({ units: [shop(), unit('u2')], costItems: [garden({ notAgreedTenancyIds: ['t1', 't2'] })] })
  assert.equal(shareOf(s, 't1'), 0)
  assert.deepEqual(partsOf(s), [{ reason: 'notAgreed', cents: 100000 }])
  const [c, ...moreC] = noticesOf(s, 'allocation.not-agreed-commercial')
  assert.ok(c, 'kein Hinweis allocation.not-agreed-commercial')
  assert.equal(moreC.length, 0)
  assert.equal(c.level, 'hint')
  assert.deepEqual(c.subject, { kind: 'tenancy', id: 't1' })
  assert.match(c.text, /Mieter t1 \(u1\) trägt laut Mietvertrag die Position „Gartenpflege“ \(500,00 €\) nicht/)
  assert.match(c.text, /XII ZR 120\/18/)
  // § 556 BGB nur als Vorschrift, die hier nicht gilt; Stütze sind § 535 Abs. 1 Satz 3 BGB und Rn. 13 (Durchsicht).
  assert.doesNotMatch(c.text, /\(§ 556 Abs\. 1 BGB\)/)
  assert.match(c.text, /§ 535 Abs\. 1 Satz 3 BGB/)
  assert.match(c.text, /Rn\. 13/)
  assert.match(c.text, /Gewerbe, Stellplatz oder Lager/)
  assert.doesNotMatch(c.text + c.title, /Gewerberäum|Gewerbemietvertrag/)
  assert.ok(c.terms?.includes('commercialAllocation'))
  // Die Wohnung behält den Hinweis nach § 556 BGB.
  const [w, ...moreW] = noticesOf(s, 'allocation.not-agreed')
  assert.ok(w, 'kein Hinweis allocation.not-agreed für die Wohnung')
  assert.equal(moreW.length, 0)
  assert.deepEqual(w.subject, { kind: 'tenancy', id: 't2' })
  assert.match(w.text, /§ 556 Abs\. 1 BGB/)
})

test('Gewerbe, „Sonstige Betriebskosten“ ohne Antwort: Wohnraum-Hinweis nur für die Wohnung, eigener für das Gewerbe', () => {
  const other = garden({ category: 'Sonstige Betriebskosten', description: 'Dachrinnenreinigung', amountCents: 20000 })
  const s = settle({ units: [shop(), unit('u2')], costItems: [other] })
  assert.equal(shareOf(s, 't1'), 10000)
  assert.equal(shareOf(s, 't2'), 10000)
  const [w, ...moreW] = noticesOf(s, 'allocation.other-unanswered')
  assert.ok(w, 'kein Wohnraum-Hinweis')
  assert.equal(moreW.length, 0)
  assert.match(w.text, /Mieter t2 \(u2\) mit 100,00 €/)
  assert.doesNotMatch(w.text, /Mieter t1/)
  const [c, ...moreC] = noticesOf(s, 'allocation.other-unanswered-commercial')
  assert.ok(c, 'kein Hinweis allocation.other-unanswered-commercial')
  assert.equal(moreC.length, 0)
  assert.equal(c.level, 'hint')
  assert.deepEqual(c.subject, { kind: 'costItem', id: 'k' })
  assert.match(c.text, /„Dachrinnenreinigung“/)
  assert.match(c.text, /Mieter t1 \(u1\) mit 100,00 €/)
  assert.match(c.text, /XII ZR 120\/18/)
  assert.doesNotMatch(c.text + c.title, /Gewerberäum|Gewerbemietvertrag|etwa die Verwaltung/)
  assert.match(c.text, /ob sein Vertrag sie erfasst/)
  assert.doesNotMatch(c.text, /VIII ZR 167\/03|Mieter t2/)
  // Nur Gewerbe: kein Wohnraum-Hinweis.
  const only = settle({ units: [shop(), unit('u2', { kind: 'lager' })], costItems: [other] })
  assert.equal(noticesOf(only, 'allocation.other-unanswered').length, 0)
  assert.equal(noticesOf(only, 'allocation.other-unanswered-commercial').length, 1)
  // Beantwortet: keiner.
  assert.equal(noticesOf(settle({ units: [shop(), unit('u2')], costItems: [{ ...other, namedTenancyIds: ['t1', 't2'] }] }), 'allocation.other-unanswered-commercial').length, 0)
})

test('Gewerbe: Regel commercial-allocation im Rechtsstand nur mit Gewerbe, ohne Art unverändert', () => {
  const codes = (s: ComputedSettlement): string[] => (s.legalBasis?.rules ?? assert.fail("ohne Rechtsstand")).map((r) => r.code)
  assert.ok(codes(settle({ units: [shop(), unit('u2')] })).includes('commercial-allocation'))
  assert.ok(!codes(settle({})).includes('commercial-allocation'))
  assert.ok(!codes(settle({ units: [unit('u1', { kind: 'wohnung' }), unit('u2')] })).includes('commercial-allocation'))
})
