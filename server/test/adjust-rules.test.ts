// #947: Vorgaben der Vorlage für die Anpassung der Vorauszahlung (shared/adjustRules.ts): Schwellen für Erhöhung und
// Senkung, jede Richtung abschaltbar, Rundung des Vorschlags auf einen Schritt. Ohne Angabe gilt das bisherige Verhalten.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ADJUST_STEPS, DEFAULT_ADJUST_RULES, effectiveAdjustRules, parseAdjustRules, steppedSuggestion, withheldBy, withheldNote, withheldText,
} from '../../shared/adjustRules.ts'
import { lettersOf } from '../../shared/letter.ts'
import type { AdjustRules, Property, TenancyLetter } from '../../shared/types.ts'
import { calendarYearPeriod, settlementPeriod } from '../../shared/period.ts'

const plain = (s: string | null | undefined): string => (s ?? '').replace(/ /g, ' ')

test('#947: ohne Angabe gelten die Vorgaben von Mietfuchs, das bisherige Verhalten', () => {
  assert.deepEqual(DEFAULT_ADJUST_RULES, { raise: true, lower: true, raiseMinCents: 0, lowerMinCents: 0, stepCents: 100 })
  assert.deepEqual(effectiveAdjustRules(undefined, undefined), DEFAULT_ADJUST_RULES)
  assert.deepEqual(effectiveAdjustRules({}, null), DEFAULT_ADJUST_RULES)
})

test('#947: das Objekt erbt je Angabe von der Vorlage aller Objekte, eine eigene Angabe geht vor', () => {
  const installation = { raise: null, lower: false, raiseMinCents: 500, lowerMinCents: null, stepCents: 500 }
  assert.deepEqual(effectiveAdjustRules(installation, null), { raise: true, lower: false, raiseMinCents: 500, lowerMinCents: 0, stepCents: 500 })
  assert.deepEqual(effectiveAdjustRules(installation, { lower: true, raiseMinCents: null, stepCents: 1000 }), { raise: true, lower: true, raiseMinCents: 500, lowerMinCents: 0, stepCents: 1000 })
})

test('#947: der Vorschlag rundet kaufmännisch auf den Schritt', () => {
  assert.deepEqual([...ADJUST_STEPS], [100, 500, 1000, 2000, 5000])
  assert.equal(steppedSuggestion(10300, 100, null), 10300)
  assert.equal(steppedSuggestion(10300, 500, null), 10500)
  assert.equal(steppedSuggestion(10200, 500, null), 10000)
  assert.equal(steppedSuggestion(10500, 1000, null), 11000)
  // Ohne Vorschlag keiner
  assert.equal(steppedSuggestion(0, 500, null), 0)
})

// Durchsicht S2: Das Runden darf keinen unangemessenen Betrag ergeben. Der gerundete gilt nur, wenn er über 0 liegt und auf
// derselben Seite der bisherigen Vorauszahlung wie der Vorschlag; sonst der auf Euro gerundete Vorschlag.
test('#947, S2: gerundet nur über 0 und auf derselben Seite von „bisher“', () => {
  assert.equal(steppedSuggestion(1200, 5000, 1000), 1200)
  assert.equal(steppedSuggestion(200, 5000, 10000), 200)
  // Nachprüfung S-a: genau auf „bisher“ gerundet heißt keine Änderung, kein Rückfall auf den Euro-Vorschlag
  assert.equal(steppedSuggestion(10300, 1000, 10000), 10000)
  assert.equal(steppedSuggestion(10200, 500, 10000), 10000)
  assert.equal(steppedSuggestion(9800, 500, 10000), 10000)
  assert.equal(steppedSuggestion(14700, 1000, 10000), 15000)
  assert.equal(steppedSuggestion(9600, 500, 10000), 9500)
  // Ohne „bisher“ nur die Grenze 0
  assert.equal(steppedSuggestion(400, 1000, null), 400)
})

test('#947: Erhöhung und Senkung haben je eine Schwelle und lassen sich abschalten', () => {
  const rules = (over: Partial<AdjustRules>): AdjustRules => ({ ...DEFAULT_ADJUST_RULES, ...over })
  assert.equal(withheldBy(DEFAULT_ADJUST_RULES, 10100, 10000), null)
  assert.equal(withheldBy(DEFAULT_ADJUST_RULES, 9900, 10000), null)
  assert.equal(withheldBy(rules({ raise: false }), 10100, 10000), 'raiseOff')
  assert.equal(withheldBy(rules({ raise: false }), 9900, 10000), null)
  assert.equal(withheldBy(rules({ lower: false }), 9900, 10000), 'lowerOff')
  assert.equal(withheldBy(rules({ lower: false }), 10100, 10000), null)
  // „mindestens X €“: genau an der Schwelle wird vorgeschlagen, darunter nicht
  assert.equal(withheldBy(rules({ raiseMinCents: 500 }), 10499, 10000), 'raiseBelow')
  assert.equal(withheldBy(rules({ raiseMinCents: 500 }), 10500, 10000), null)
  assert.equal(withheldBy(rules({ lowerMinCents: 1000 }), 9100, 10000), 'lowerBelow')
  assert.equal(withheldBy(rules({ lowerMinCents: 1000 }), 9000, 10000), null)
  // Gleicher Betrag ist keine Richtung
  assert.equal(withheldBy(rules({ raise: false, lower: false }), 10000, 10000), null)
  assert.match(withheldText({ reason: 'lowerOff', suggestedCents: 9000, beforeCents: 10000, minCents: 0 }), /Senkungen/)
  assert.match(plain(withheldText({ reason: 'raiseBelow', suggestedCents: 10300, beforeCents: 10000, minCents: 500 })), /um 3,00 €.*mindestens 5,00 €/)
  assert.equal(withheldNote('raiseBelow'), 'Brief kündigt keine Anpassung an: unter der Schwelle der Vorlage')
  assert.equal(withheldNote('lowerOff'), 'Brief kündigt keine Anpassung an: die Vorlage schlägt keine Senkungen vor')
  assert.equal(withheldNote('raiseOff'), 'Brief kündigt keine Anpassung an: die Vorlage schlägt keine Erhöhungen vor')
})

test('#947: parseAdjustRules nimmt nur gültige Angaben, `null` heißt „Ebene darüber“', () => {
  assert.deepEqual(parseAdjustRules({ raise: false, lowerMinCents: 500, stepCents: 1000, lower: null }), { rules: { raise: false, lowerMinCents: 500, stepCents: 1000, lower: null } })
  const step = parseAdjustRules({ stepCents: 300 })
  assert.equal(plain('error' in step ? step.error : ''), 'Der Vorschlag rundet auf 1,00 €, 5,00 €, 10,00 €, 20,00 € oder 50,00 €.')
  assert.ok('error' in parseAdjustRules({ raiseMinCents: -1 }))
  assert.ok('error' in parseAdjustRules({ raiseMinCents: 1.5 }))
  assert.ok('error' in parseAdjustRules({ raise: 'ja' }))
  assert.ok('error' in parseAdjustRules({ unbekannt: 1 }))
  assert.ok('error' in parseAdjustRules([]))
})

// ---------- Im Anschreiben (lettersOf) ----------

const house: Property = { id: 'p', name: 'Haus', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }
const settlement = (suggestedMonthlyCents: number) => ({
  statements: [{ tenancyId: 't1', unitId: 'u1', tenantName: 'Erika', unitName: 'EG', persons: 1, days: 365, personDays: 365, periodStart: '2025-01-01', periodEnd: '2025-12-31', rows: [], totalShareCents: 1, total35aCents: 0, prepaymentCents: 0, prepaymentOverridden: false, suggestedMonthlyCents, balanceCents: -1 }],
  period: settlementPeriod(calendarYearPeriod(2025)),
  daysInYear: 365,
})
const letterWith = (suggested: number, rules?: AdjustRules, own: Record<string, TenancyLetter> = {}) => lettersOf(settlement(suggested), {
  settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
  property: house,
  tenancies: [{ id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }], correspondenceAddress: '' }],
  installation: {}, propertyTexts: {}, own, asOf: '2026-03-15',
  ...(rules ? { adjustRules: rules } : {}),
}).t1 ?? assert.fail('kein Anschreiben')

test('#947: unter der Schwelle kündigt das Anschreiben keine Anpassung an, darüber den Vorschlag', () => {
  // Ohne Vorgaben wie bisher
  assert.equal(letterWith(10300).adjustment.newCents, 10300)
  const below = letterWith(10300, { ...DEFAULT_ADJUST_RULES, raiseMinCents: 500 })
  assert.deepEqual([below.adjustment.mode, below.adjustment.newCents, below.adjustment.from], ['none', null, null])
  assert.equal(letterWith(10600, { ...DEFAULT_ADJUST_RULES, raiseMinCents: 500 }).adjustment.newCents, 10600)
  // Die Schwelle der Erhöhung gilt nicht für eine Senkung
  assert.equal(letterWith(9800, { ...DEFAULT_ADJUST_RULES, raiseMinCents: 500 }).adjustment.newCents, 9800)
  assert.equal(letterWith(9800, { ...DEFAULT_ADJUST_RULES, lowerMinCents: 500 }).adjustment.newCents, null)
})

test('#947: eine abgeschaltete Richtung wird nicht vorgeschlagen, die andere schon', () => {
  const noLower = { ...DEFAULT_ADJUST_RULES, lower: false }
  assert.equal(letterWith(9000, noLower).adjustment.newCents, null)
  assert.equal(letterWith(11000, noLower).adjustment.newCents, 11000)
  const noRaise = { ...DEFAULT_ADJUST_RULES, raise: false }
  assert.equal(letterWith(11000, noRaise).adjustment.newCents, null)
  assert.equal(letterWith(9000, noRaise).adjustment.newCents, 9000)
})

test('#947: der Vorschlag im Anschreiben ist auf den Schritt gerundet, die Schwelle misst den gerundeten', () => {
  const step = letterWith(10300, { ...DEFAULT_ADJUST_RULES, stepCents: 500 })
  assert.equal(step.adjustment.newCents, 10500)
  assert.match(plain(step.texts.adjustSuggestion), /auf 105,00 €/)
  // Nachprüfung S-a: 102 € und 98 € runden auf 100 € = bisher; der Brief kündigt nichts an
  for (const cents of [10200, 9800]) {
    const l = letterWith(cents, { ...DEFAULT_ADJUST_RULES, stepCents: 500 })
    assert.deepEqual([l.adjustment.newCents, l.adjustment.withheld], [null, undefined], String(cents))
  }
  // gerundet 10.500, also 5 € mehr: genau die Schwelle
  assert.equal(letterWith(10300, { ...DEFAULT_ADJUST_RULES, stepCents: 500, raiseMinCents: 500 }).adjustment.newCents, 10500)
})

test('#947: eine Wahl am einzelnen Mieter geht jeder Vorgabe vor', () => {
  const off = { ...DEFAULT_ADJUST_RULES, lower: false, raise: false, stepCents: 500 }
  const suggestion = { t1: { texts: {}, adjustment: { mode: 'suggestion' as const, cents: null } } }
  // Der Vorschlag selbst bleibt gerundet; Schwelle und Richtung gelten nur für die Vorgabe
  assert.equal(letterWith(9000, off, suggestion).adjustment.newCents, 9000)
  assert.equal(letterWith(10300, off, suggestion).adjustment.newCents, 10500)
  const custom = { t1: { texts: {}, adjustment: { mode: 'custom' as const, cents: 9500 } } }
  assert.equal(letterWith(9000, off, custom).adjustment.newCents, 9500)
})

test('#947, K2/S1: hält die Vorgabe zurück, nennt der Brief Grund, Vorschlag, „bisher“ und Schwelle', () => {
  const l = letterWith(10300, { ...DEFAULT_ADJUST_RULES, raiseMinCents: 500 })
  assert.deepEqual(l.adjustment.withheld, { reason: 'raiseBelow', suggestedCents: 10300, beforeCents: 10000, minCents: 500 })
  assert.equal(letterWith(10600, { ...DEFAULT_ADJUST_RULES, raiseMinCents: 500 }).adjustment.withheld, undefined)
  assert.equal(letterWith(10300).adjustment.withheld, undefined)
})

test('#947, M1: eine übernommene Stufe, die die Staffel noch trägt, hält keine Vorgabe zurück', () => {
  const taken = { t1: { from: '2026-05', cents: 11000, heatingCents: null } }
  const src = (prepayments: { from: string, monthlyCents: number }[]) => ({
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', end: null, prepayments, correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-08-10', taken,
    adjustRules: { ...DEFAULT_ADJUST_RULES, raise: false },
  })
  const held = lettersOf(settlement(11000), src([{ from: '2024-01', monthlyCents: 10000 }, { from: '2026-05', monthlyCents: 11000 }])).t1 ?? assert.fail('kein Anschreiben')
  assert.deepEqual([held.adjustment.mode, held.adjustment.newCents, held.adjustment.from], ['suggestion', 11000, '2026-05'])
  // Ohne die Stufe in der Staffel gilt die Vorgabe
  const gone = lettersOf(settlement(11000), src([{ from: '2024-01', monthlyCents: 10000 }])).t1 ?? assert.fail('kein Anschreiben')
  assert.equal(gone.adjustment.newCents, null)
})
