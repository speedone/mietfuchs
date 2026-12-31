import { expect, test } from 'vitest'
import { cheapRentCards, cutTexts, ownedText, percentText, buildDirectCharges, buildLocalRents, directChargeStart, directChargeToForm, emptyDirectChargeForm, emptyLocalRentForm, localRentToForm, rentedUnits, verdictText, withoutLocalRent } from './cheapRent'
import type { CheapRentTenancy, Tenancy, Unit } from './types'

const unit = (over: Partial<Unit> = {}): Unit => ({ id: 'a', propertyId: 'p', name: 'DG', areaM2: 60, participates: true, ...over })
const alt = { from: '2023-01', monthlyCents: 80000, source: 'Mietspiegel 2023', sourceDate: '2022-04-01' }

test('Ortsübliche Miete: alle fehlenden Angaben auf einmal, je mit Feld', () => {
  const r = buildLocalRents({ ...emptyLocalRentForm('a', 2025), from: '' }, [unit()])
  expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['from', 'amount', 'source', 'sourceDate'])
})

test('Ortsübliche Miete: ein neuer Eintrag kommt sortiert in die Staffel, derselbe Monat wird ersetzt', () => {
  const u = unit({ localRents: [alt, { ...alt, from: '2025-01', monthlyCents: 1 }] })
  const r = buildLocalRents({ unitId: 'a', originalFrom: '', from: '01.2025', amount: '900,00', source: ' Mietspiegel 2025 ', sourceDate: '2024-04-01' }, [u])
  expect(r).toEqual({ unitId: 'a', localRents: [alt, { from: '2025-01', monthlyCents: 90000, source: 'Mietspiegel 2025', sourceDate: '2024-04-01' }] })
})

test('Ortsübliche Miete: beim Bearbeiten fällt der bisherige Monat weg, wenn er geändert wird', () => {
  const u = unit({ localRents: [alt] })
  const r = buildLocalRents({ ...localRentToForm('a', alt), from: '2024-01' }, [u])
  expect('localRents' in r && r.localRents.map((e) => e.from)).toEqual(['2024-01'])
  expect(withoutLocalRent(u, '2023-01')).toEqual([])
})

test('Ortsübliche Miete: nur vermietete Wohnungen, und ein Betrag von 0 € ist keiner', () => {
  expect(rentedUnits([unit(), unit({ id: 'e', participates: false, selfUsed: true })]).map((u) => u.id)).toEqual(['a'])
  const r = buildLocalRents({ unitId: 'a', originalFrom: '', from: '2025-01', amount: '0', source: 'x', sourceDate: '2024-01-01' }, [unit()])
  expect('problems' in r && r.problems.map((p) => p.short)).toEqual(['Kein Betrag'])
})

const t = (over: Partial<CheapRentTenancy>): CheapRentTenancy => ({
  tenancyId: 't', tenantName: 'Tochter', days: 365, baseRentCents: 240000, chargesCents: 0, chargesSource: 'settlement', directChargesCents: 0, entgeltCents: 240000,
  comparisonCents: 1080000, quotePercent: 22.22, verdict: 'split', missingMonths: [], ...over,
})
const law = { split: 50, paid: 66, cite: '§ 21 Abs. 2 EStG', text: '' }

test('Quote: die Sätze nennen Zahlen und Grenzen aus dem Bericht', () => {
  expect(verdictText(t({}), law)).toMatch(/2\.400,00\s€.*10\.800,00\s€ = 22,22 %\. Unter 50 %: .*kürzt sie\./)
  // Kauf oder Verkauf im Jahr (#1167): Der Betrag ist nur ein Teil der Umlagen aus der Abrechnung
  expect(verdictText(t({ chargesSource: 'settlement' }), law)).toContain('Umlagen laut Abrechnung des Jahres')
  expect(verdictText(t({ chargesSource: 'settlement' }), law, true)).toContain('Umlagen laut Abrechnung, davon in Ihrer Besitzzeit')
  expect(verdictText(t({ verdict: 'forecast', quotePercent: 61.11 }), law)).toMatch(/Zwischen 50 und unter 66 %: .*Totalüberschussprognose/)
  expect(verdictText(t({ verdict: 'paid', quotePercent: 70 }), law)).toMatch(/Ab 66 % gilt die Vermietung als entgeltlich/)
  expect(verdictText(t({ verdict: 'lowerBound' }), law)).toMatch(/heizt selbst/)
  expect(verdictText(t({ verdict: 'incomplete', quotePercent: null, missingMonths: [1, 2] }), law)).toBe('Tochter: Für Januar, Februar fehlt die ortsübliche Miete; Mietfuchs rechnet die Quote nicht.')
})

// Direkt an Dritte gezahlte Kosten (#257, Entscheidung in PR #422)
const ten = (over: Partial<Tenancy> = {}): Tenancy => ({
  id: 't', unitId: 'a', tenantName: 'Tochter', persons: 1, personHistory: [], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})

test('Direkt gezahlte Kosten: Monat und Betrag sind Pflicht, 0 € ist erlaubt, Staffel sortiert', () => {
  const leer = buildDirectCharges({ ...emptyDirectChargeForm('t', ''), from: '' }, [ten()])
  expect('problems' in leer && leer.problems.map((p) => p.field)).toEqual(['from', 'amount'])
  const t = ten({ directCharges: [{ from: '2025-07', monthlyCents: 1 }] })
  expect(buildDirectCharges({ tenancyId: 't', originalFrom: '', from: '01.2025', amount: '150' }, [t]))
    .toEqual({ tenancyId: 't', directCharges: [{ from: '2025-01', monthlyCents: 15000 }, { from: '2025-07', monthlyCents: 1 }] })
  expect(buildDirectCharges({ tenancyId: 't', originalFrom: '', from: '2025-01', amount: '0' }, [ten()]))
    .toEqual({ tenancyId: 't', directCharges: [{ from: '2025-01', monthlyCents: 0 }] })
  const geaendert = buildDirectCharges({ ...directChargeToForm('t', { from: '2025-07', monthlyCents: 1 }), from: '2025-08' }, [t])
  expect('directCharges' in geaendert && geaendert.directCharges.map((e) => e.from)).toEqual(['2025-08'])
})

test('Quote: direkt gezahlte Kosten stehen im Satz, ohne Eintrag fragt die Untergrenze danach', () => {
  expect(verdictText(t({ directChargesCents: 180000, entgeltCents: 420000 }), law)).toMatch(/direkt an Dritte gezahlt 1\.800,00\s€/)
  expect(verdictText(t({ verdict: 'lowerBound' }), law)).toMatch(/Tragen Sie ein, was er unmittelbar an den Versorger zahlt/)
})

test('Quote: War die Wohnung zeitweise nicht in der Abrechnung, nennt der Satz Zeit, Grund und was zu tun ist (#1423)', () => {
  const text = verdictText(t({ verdict: 'lowerBound', quotePercent: 52.39, unbilled: [{ from: '2025-07-01', to: '2025-12-31' }] }), law)
  expect(text).toMatch(/= 52,39 %\. Vom 01\.07\.2025 bis 31\.12\.2025 fehlen die Umlagen: .*nur eine Untergrenze\. Bis Sie das eintragen, kürzt Mietfuchs nicht, und Sie ziehen womöglich zu viel ab\./)
  expect(text).toMatch(/Tragen Sie unter „Direkt gezahlte Kosten“ ab .*2025 ein, .*oder 0 €/)
  expect(text).not.toMatch(/heizt selbst/)
  // Kann auch das Höchste an der Einordnung nichts ändern, wird gekürzt, und der Hinweis bleibt.
  const cut = verdictText(t({ verdict: 'split', quotePercent: 9.98, unbilled: [{ from: '2025-12-31', to: '2025-12-31' }] }), law)
  expect(cut).toMatch(/Mietfuchs kürzt sie\. Vom 31\.12\.2025 bis 31\.12\.2025 .*bliebe es dabei.*Tragen Sie unter „Direkt gezahlte Kosten“/)
  expect(verdictText(t({ verdict: 'split' }), law)).toMatch(/Mietfuchs kürzt sie\.$/)
  expect(verdictText(t({ chargesSource: 'settlement', prepaidOutsideCents: 30000 }), law)).toMatch(/Umlagen laut Abrechnung des Jahres und vereinbarten Vorauszahlungen von 300,00\s€ für die Zeit außerhalb der Abrechnung, zusammen/)
})

// ---------- Durchsicht von PR #422 ----------

test('K3: auch eine vermietete Wohnung außerhalb der Abrechnungseinheit; nur die selbstgenutzte nicht', () => {
  expect(rentedUnits([unit({ id: 'g', participates: false, selfUsed: false }), unit({ id: 'e', participates: false, selfUsed: true })]).map((u) => u.id)).toEqual(['g'])
})

test('S2: bei der Prognose nennt der Satz die Folge einer negativen Prognose', () => {
  expect(verdictText(t({ verdict: 'forecast', quotePercent: 61.11 }), law)).toMatch(/Fällt sie negativ aus, sind die Werbungskosten nur zum entgeltlichen Teil abziehbar/)
})

test('S3: der entgeltliche Anteil wird abgeschnitten, nicht gerundet', () => {
  expect(percentText(0.499999)).toBe('49,99 %')
  expect(percentText(0.66)).toBe('66 %')
})

test('#829 Quote: ein Stellplatz als eigener Posten steht in der Aufstellung des Entgelts', () => {
  const text = verdictText(t({ parkingRentCents: 60000, entgeltCents: 300000 }), law).replace(/\u00a0/g, ' ')
  expect(text).toMatch(/Entgelt 3\.000,00 € \(Kaltmiete 2\.400,00 €, Stellplatz 600,00 €, /)
  expect(verdictText(t({}), law)).not.toMatch(/Stellplatz/)
})

test('Kauf oder Verkauf: Der Bericht sagt, für welche Zeit oder aus welchem Jahr die Quote gilt', () => {
  const report = { law: null, units: [] }
  expect(ownedText(report, 2026)).toBeNull()
  expect(ownedText({ ...report, owned: { from: '2026-07-01', to: '2026-12-31' } }, 2026)).toBe('Kauf oder Verkauf im Jahr: Quote und Kürzung gelten für die Zeit Ihres Besitzes, 01.07.2026 bis 31.12.2026.')
  expect(ownedText({ ...report, quoteYear: 2025 }, 2026)).toMatch(/gilt die Quote aus 2025/)
  expect(ownedText({ ...report, quoteYear: null }, 2026)).toMatch(/kürzt die Kosten 2026 deshalb nicht/)
})

test('Karte trennt, was für frühere und was für heutige Mieter gilt; die Abschreibung folgt nur der heutigen Quote (#1604)', () => {
  const report = { law: null, units: [] }
  const alt = { tenancyId: 'alt', tenantName: 'Alt', year: 2025, quotePercent: 25, gratuitousCents: 45000 }
  const unit = { unitId: 'a', unitName: 'DG', paidFactor: 1, gratuitousCents: 45000, unallocated: [], sources: [], tenancies: [], earlier: [alt] }
  const only = cutTexts(unit, report, 2026).join('\n').replace(/\u00a0/g, ' ')
  expect(only).toMatch(/Davon 450,00 € für Alt: .*Quote aus 2025, 25 %/)
  expect(only).not.toMatch(/entgeltlich 100 %|nach derselben Quote/)
  expect(only).toMatch(/Abschreibung .* zählen nur die Mietverhältnisse von 2026/)
  const both = cutTexts({ ...unit, paidFactor: 0.4, gratuitousCents: 75000 }, report, 2026).join('\n').replace(/\u00a0/g, ' ')
  expect(both).toMatch(/Davon 300,00 € für die Mietverhältnisse von 2026 \(entgeltlich 40 %\)/)
  expect(both).toMatch(/Abschreibung .* nur nach der Quote von 2026 \(entgeltlich 40 %\)/)
  const { earlier: _, ...plain } = unit
  expect(cutTexts({ ...plain, paidFactor: 0.4 }, report, 2026).join()).toMatch(/entgeltlich 40 %\).*nach derselben Quote/)
  // Nach dem Verkauf ohne Quote des letzten Jahres, aber mit gekürztem Vormieter: Der Satz sagt nicht, es sei nichts gekürzt.
  const sold = { law: null, units: [unit], quoteYear: null }
  expect(ownedText(sold, 2027)).not.toMatch(/deshalb nicht;/)
  expect(cheapRentCards(sold).map((u) => u.unitId)).toEqual(['a'])
})

test('Quote: Endet die Zeit ohne Umlagen im Jahr, sagt der Satz, dass der Betrag weitergilt und wann er enden muss (#1423)', () => {
  const spans = [{ from: '2025-01-01', to: '2025-06-30', until: '2025-07' }]
  for (const verdict of ['lowerBound', 'split'] as const) {
    expect(verdictText(t({ verdict, unbilled: spans }), law)).toMatch(/läuft sonst weiter: Tragen Sie ab Juli 2025 ein, .*oder 0 €\./)
  }
  // Bis zum Jahresende: Es gibt nichts zu beenden.
  expect(verdictText(t({ verdict: 'lowerBound', unbilled: [{ from: '2025-07-01', to: '2025-12-31' }] }), law)).not.toMatch(/läuft sonst weiter/)
})

test('Quote: Heizt der Mieter selbst und ist die Wohnung zeitweise außerhalb, verlangt derselbe Satz beide Einträge', () => {
  const spans = [{ from: '2025-07-01', to: '2025-12-31' }]
  expect(verdictText(t({ verdict: 'lowerBound', unbilled: spans, heatingFrom: '2025-01' }), law)).toMatch(/Tragen Sie unter „Direkt gezahlte Kosten“ ab Juli 2025 ein, .*Der Mieter heizt außerdem selbst: Tragen Sie dort auch ab Januar 2025 ein, was er im Monat unmittelbar an den Versorger zahlt/)
  // Der Eintrag für die Zeit außerhalb ist da, der für die Heizung fehlt noch: Der neue Eintrag beginnt dort.
  const rest = t({ verdict: 'lowerBound', heatingFrom: '2025-01' })
  expect(verdictText(rest, law)).toMatch(/nur eine Untergrenze\. .*ab Januar 2025 ein/)
  expect(directChargeStart(rest, 2025)).toBe('2025-01')
  // Derselbe Monat: ein Betrag für beides
  expect(verdictText(t({ verdict: 'lowerBound', unbilled: spans, heatingFrom: '2025-07' }), law)).toMatch(/heizt selbst: Rechnen Sie mit, was er/)
})

test('Quote: Zählen Vorauszahlung und eigener Eintrag für dieselbe Zeit, steht es bei jeder Einordnung (#1423)', () => {
  for (const verdict of ['split', 'forecast', 'paid'] as const) {
    expect(verdictText(t({ verdict, directWithPrepaidCents: 240000 }), law)).toMatch(/dazu 2\.400,00\s€, die Sie unter „Direkt gezahlte Kosten“ eingetragen haben\. Meinen beide dieselbe Zahlung, löschen Sie den Eintrag/)
  }
  expect(verdictText(t({}), law)).not.toMatch(/dieselbe Zahlung/)
})

test('Direkt gezahlte Kosten: Ein neuer Eintrag beginnt in dem Monat, den der Satz verlangt, sonst im Januar', () => {
  expect(directChargeStart(t({ unbilled: [{ from: '2025-07-15', to: '2025-12-31' }] }), 2025)).toBe('2025-07')
  expect([directChargeStart(t({}), 2025), directChargeStart(undefined, 2025)]).toEqual(['2025-01', '2025-01'])
})
