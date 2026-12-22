// Eingaben des Schreibens einer Mieterhöhung im Seitenfenster (#191, PR 3): Texte zu Beträgen und Monaten, Meldungen am
// Feld mit denselben Sätzen wie der Server, Auswahllisten mit allen Werten, Hinweise zu altem Mietspiegel und
// Vergleichswohnungen, Antworten je Stand.
import { expect, test } from 'vitest'
import type { RentComparableCandidate, RentIncreaseBasis, RentIncreasePlan } from './types'
import { consentNote, sendQuestion, comparableUnitOptions, takeComparable, COMPARABLES_RENT_HINT, COMPARABLES_STOCK_HINT, comparablesSourceLine, comparisonFromComparables, draftUnavailable, followComparables, followPlanRange, letterInputsShown, notYetNote, qualifiedSurveyOptions, rentIncreaseDecisions, rentLetterInput, rentLetterStart, rentLetterWarnings, senderNote, undoStep, UNDO_INTRO, DECISION_LABELS, RENT_INCREASE_STATUS_LABELS, decisionQuestion, type RentLetterValue, COMPARABLES_EQUIPMENT_HINT, comparableUseNote, draftFrozenNote, DRAFT_FROZEN_NOTE, editComparable, breakdownLabel, BREAKDOWN_HINT } from './rentIncreaseLetterForm'

const start = rentLetterStart({ tenantName: 'Erika Mustermann' })
const ready: RentLetterValue = {
  ...start, justification: 'survey', qualifiedSurvey: 'no', allLandlordsNamed: true, allTenantsNamed: true,
  survey: { name: 'Mietspiegel Musterstadt', asOf: '4.2023', field: 'Baujahr 1950 bis 1964', low: '8,50', high: '11', availableAt: 'www.musterstadt.de' },
}

test('Vorgaben: Empfänger ist der Mieter, die Frage zum qualifizierten Mietspiegel unbeantwortet und als Option vorhanden', () => {
  expect(start.recipientName).toBe('Erika Mustermann')
  expect(start.qualifiedSurvey).toBe('')
  expect(qualifiedSurveyOptions().map((o) => o.value)).toEqual(['', 'yes', 'no', 'unknown'])
  expect(start.comparables).toHaveLength(3)
})

test('Rumpf: Beträge in Cent, Monat als JJJJ-MM; Meldungen am Feld', () => {
  const ok = rentLetterInput(ready, 'comparison')
  if (!('body' in ok)) throw new Error(ok.problems.map((p) => p.text).join(' '))
  expect(ok.body.survey).toEqual({ name: 'Mietspiegel Musterstadt', asOf: '2023-04', field: 'Baujahr 1950 bis 1964', rangeLowCentsPerM2: 850, rangeHighCentsPerM2: 1100, availableAt: 'www.musterstadt.de' })
  const bad = rentLetterInput({ ...ready, qualifiedSurvey: '', survey: { ...ready.survey, low: 'acht' } }, 'comparison')
  expect('problems' in bad && bad.problems.map((p) => p.field)).toEqual(['survey.range', 'qualifiedSurvey'])
  const comparables = rentLetterInput({ ...ready, justification: 'comparables', comparables: start.comparables.map(() => ({ unitId: '', address: 'Ahornweg 3', location: '', area: '58', perM2: '10,20', equipment: '' })) }, 'comparison')
  expect('problems' in comparables && comparables.problems.map((p) => p.field)).toEqual(['comparables.0.location', 'comparables.1.location', 'comparables.2.location'])
})

test('Hinweise: alter Mietspiegel, Miete über der niedrigsten Vergleichswohnung', () => {
  const ok = rentLetterInput(ready, 'comparison')
  if (!('body' in ok)) throw new Error('Rumpf erwartet')
  expect(rentLetterWarnings(ok.body, null, '2026-11-20').join(' ')).toMatch(/Stand April 2023.*nur verwendet werden, wenn es keinen neueren gibt/)
  const plan: RentIncreasePlan = { ...PLAN_BASE, newCents: 61200, comparison: { centsPerM2: 1020, areaM2: 60, rentCents: 61200, operatingCostsCents: null, limitCents: 61200 } }
  const letter = { ...ok.body, justification: 'comparables' as const, survey: null, comparables: [1020, 1010, 1050].map((c) => ({ address: 'A', location: 'EG', areaM2: 60, centsPerM2: c })) }
  expect(rentLetterWarnings(letter, plan, '2026-11-20').join(' ')).toMatch(/über der niedrigsten Miete der Vergleichswohnungen \(10,10\s€ je m²\)/)
  expect(rentLetterWarnings(letter, { ...plan, newCents: 60600 }, '2026-11-20')).toEqual([])
})

test('Hinweise zu Merkmalen: Zuschläge auf Gutachten oder Mietdatenbank, mehr als 30 % (Durchsicht S1, K6)', () => {
  const ok = rentLetterInput(ready, 'comparison')
  if (!('body' in ok)) throw new Error('Rumpf erwartet')
  const withFeatures = (features: { label: string; centsPerM2: number | null; amount: number }[], centsPerM2: number): RentIncreasePlan => ({ ...PLAN_BASE, newCents: centsPerM2 * 60, comparison: { centsPerM2, areaM2: 60, rentCents: centsPerM2 * 60, operatingCostsCents: null, limitCents: centsPerM2 * 60, baseCentsPerM2: 1000, features: features.map((f) => ({ ...f, kind: 'percent' as const, byTenant: f.centsPerM2 === null })) } })
  const plus5 = withFeatures([{ label: 'Balkon', amount: 500, centsPerM2: 50 }], 1050)
  const expert = { ...ok.body, survey: null, justification: 'expert' as const, expert: { name: 'Dr. Muster', date: '2026-10-01' } }
  expect(rentLetterWarnings(expert, plus5, '2026-11-20').join(' ')).toMatch(/Gutachten.*nennt die Vergleichsmiete der Wohnung selbst.*Zuschläge darüber hinaus trägt (es|sie) nicht/)
  const database = { ...ok.body, survey: null, justification: 'database' as const, database: { name: 'Datenbank Musterstadt', date: '2026-10-01' } }
  expect(rentLetterWarnings(database, plus5, '2026-11-20').join(' ')).toMatch(/Mietdatenbank.*nennt die Vergleichsmiete der Wohnung selbst/)
  // Nur Abschläge oder nur vom Mieter Geschaffenes: kein Hinweis; beim Mietspiegel auch nicht.
  expect(rentLetterWarnings(expert, withFeatures([{ label: 'Lärm', amount: -500, centsPerM2: -50 }], 950), '2026-11-20')).toEqual([])
  expect(rentLetterWarnings(expert, withFeatures([{ label: 'Bad', amount: 500, centsPerM2: null }], 1000), '2026-11-20')).toEqual([])
  expect(rentLetterWarnings({ ...ok.body, survey: null }, plus5, '2026-11-20')).toEqual([])
  // Mehr als 30 % des Ausgangswerts, je Merkmal oder zusammen.
  const survey = { ...ok.body, survey: null }
  expect(rentLetterWarnings(survey, withFeatures([{ label: 'Penthouse', amount: 3100, centsPerM2: 310 }], 1310), '2026-11-20').join(' ')).toMatch(/mehr als 30 % des Ausgangswerts/)
  expect(rentLetterWarnings(survey, withFeatures([{ label: 'A', amount: 2000, centsPerM2: 200 }, { label: 'B', amount: 1100, centsPerM2: 110 }], 1310), '2026-11-20').join(' ')).toMatch(/mehr als 30 % des Ausgangswerts/)
  expect(rentLetterWarnings(survey, withFeatures([{ label: 'A', amount: 3000, centsPerM2: 300 }], 1300), '2026-11-20')).toEqual([])
  expect(rentLetterWarnings(survey, withFeatures([{ label: 'A', amount: -3100, centsPerM2: -310 }], 690), '2026-11-20').join(' ')).toMatch(/mehr als 30 %/)
})

test('Antworten je Stand: Index nur zurücknehmen, nach Ablehnung noch zustimmen, Entwurf keine', () => {
  expect(rentIncreaseDecisions({ kind: 'comparison', status: 'draft' })).toEqual([])
  expect(rentIncreaseDecisions({ kind: 'comparison', status: 'sent' })).toEqual(['agreed', 'partial', 'refused', 'withdrawn'])
  expect(rentIncreaseDecisions({ kind: 'comparison', status: 'refused' })).toEqual(['agreed', 'partial', 'withdrawn'])
  expect(rentIncreaseDecisions({ kind: 'comparison', status: 'agreed' })).toEqual(['withdrawn'])
  expect(rentIncreaseDecisions({ kind: 'index', status: 'sent' })).toEqual(['withdrawn'])
  expect(rentIncreaseDecisions({ kind: 'index', status: 'withdrawn' })).toEqual([])
})

const PLAN_BASE: RentIncreasePlan = {
  kind: 'comparison', state: 'possible', reasons: [], refusals: [], warnings: [], needs: [], currentCents: 50000, currentSince: null, receivedOn: '2026-11-20', today: '2026-11-20', capBaseDay: null,
  earliestReceivedOn: null, effectiveFrom: '2027-02', earliestEffectiveFrom: null, consent: null, cap: null, comparison: null, index: null, maxCents: null,
  newCents: null, steps: [], staggered: null, legalValues: [],
}

test('Spanne des Mietspiegels: aus der Rechnung vorbelegt und mitgeführt, solange nicht eigens geändert (Durchsicht S2)', () => {
  const v = rentLetterStart({ tenantName: 'Erika Mustermann' }, { low: '8,50', high: '9' })
  expect([v.survey.low, v.survey.high, v.qualified.low, v.qualified.high]).toEqual(['8,50', '9', '8,50', '9'])
  const followed = followPlanRange(v, { low: '8,50', high: '9' }, { low: '8,50', high: '9,50' })
  expect(followed.survey.high).toBe('9,50')
  const own = { ...v, survey: { ...v.survey, high: '10' } }
  expect(followPlanRange(own, { low: '8,50', high: '9' }, { low: '8,50', high: '9,50' }).survey.high).toBe('10')
})

test('Hinweis: verlangte Miete je m² über dem Oberwert der Spanne des Mietspiegels (Durchsicht S2)', () => {
  const plan: RentIncreasePlan = { ...PLAN_BASE, newCents: 60000, comparison: { centsPerM2: 1000, areaM2: 60, rentCents: 60000, operatingCostsCents: null, limitCents: 60000 } }
  const survey = { name: 'Mietspiegel Musterstadt', asOf: '2026-04', field: 'Baujahr 1950 bis 1964', rangeLowCentsPerM2: 800, rangeHighCentsPerM2: 900, availableAt: '' }
  const ok = rentLetterInput(ready, 'comparison')
  if (!('body' in ok)) throw new Error('Rumpf erwartet')
  const warnings = rentLetterWarnings({ ...ok.body, survey }, plan, '2026-11-20').join(' ')
  expect(warnings).toMatch(/verlangte Miete von 10,00\s€ je m² liegt über dem Oberwert der Spanne \(9,00\s€ je m²\)/)
  expect(rentLetterWarnings({ ...ok.body, survey: null, justification: 'expert', qualified: survey }, plan, '2026-11-20').join(' ')).toMatch(/Oberwert der Spanne/)
  expect(rentLetterWarnings({ ...ok.body, survey: { ...survey, rangeHighCentsPerM2: 1000 } }, plan, '2026-11-20')).toEqual([])
  // Bei Inklusivmiete zählt die Miete ohne die enthaltenen Betriebskosten.
  const inclusive: RentIncreasePlan = { ...plan, newCents: 62000, comparison: { centsPerM2: 1000, areaM2: 60, rentCents: 60000, operatingCostsCents: 8000, limitCents: 68000 } }
  expect(rentLetterWarnings({ ...ok.body, survey: { ...survey, rangeHighCentsPerM2: 900 } }, inclusive, '2026-11-20')).toEqual([])
})

test('Entwurf zu früh: „Nicht vor dem … zugehen lassen“, sonst nichts (Durchsicht S1)', () => {
  const basis = { plan: { ...PLAN_BASE, state: 'notYet', earliestReceivedOn: '2026-12-02' } } as Pick<RentIncreaseBasis, 'plan'>
  expect(notYetNote({ status: 'draft', basis })).toMatch(/^Nicht vor dem 02\.12\.2026 zugehen lassen\./)
  expect(notYetNote({ status: 'sent', basis })).toBeNull()
  expect(notYetNote({ status: 'draft', basis: { plan: { ...basis.plan, state: 'possible' } } })).toBeNull()
})

test('Absender: Hinweis, wenn der heutige Absender vom eingefrorenen abweicht (Durchsicht K2)', () => {
  const frozen = { name: 'Max Vermieter', address: 'Ahornstraße 3, 12345 Musterstadt' }
  expect(senderNote(frozen, { landlordName: 'Max Vermieter ', landlordAddress: 'Ahornstraße 3, 12345 Musterstadt' })).toBeNull()
  expect(senderNote(frozen, null)).toBeNull()
  expect(senderNote(frozen, { landlordName: 'Erika Vermieterin', landlordAddress: 'Ahornstraße 3, 12345 Musterstadt' })).toMatch(/„Max Vermieter“.*„Erika Vermieterin“/)
  expect(senderNote(frozen, { landlordName: 'Max Vermieter', landlordAddress: 'Birkenweg 1, 12345 Musterstadt' })).toMatch(/Absender/)
})

const plain = (text: string | undefined): string => (text ?? '').replace(/\u00a0/g, ' ')
const UNDO_X = { kind: 'comparison', fromCents: 50000, toCents: 60000, agreedCents: null, effectiveFrom: '2027-02', receivedOn: '2026-11-18' } as const

test('Einen Schritt zurück: Versand ungeschehen, eingetragene Antwort löschen; Entwurf und zurückgezogenes Verlangen haben keinen (#764)', () => {
  expect(undoStep({ ...UNDO_X, status: 'draft' })).toBeNull()
  expect(undoStep({ ...UNDO_X, status: 'withdrawn' })).toBeNull()
  expect(undoStep({ ...UNDO_X, status: 'sent' })?.label).toBe('Versand ungeschehen machen …')
  for (const status of ['agreed', 'partial', 'refused'] as const) expect(undoStep({ ...UNDO_X, status })?.label).toBe('Eingetragene Antwort löschen …')
  expect(UNDO_INTRO).toBe('Falsch eingetragen?')
})

test('Einen Schritt zurück: die Rückfrage nennt, was zurückgenommen wird, in Nutzersprache (#764)', () => {
  const sent = undoStep({ ...UNDO_X, status: 'sent' })?.question
  expect(sent?.title).toBe('Versand ungeschehen machen?')
  expect(sent?.confirmLabel).toBe('Ungeschehen machen')
  expect(sent?.message).toContain('wieder ein Entwurf')
  expect(sent?.message).toContain('18.11.2026')
  expect(sent?.message).toContain('Die Kaltmiete-Staffel ändert sich nicht')
  const index = undoStep({ ...UNDO_X, kind: 'index', status: 'sent' })?.question
  expect(index?.message).toContain('nimmt die Stufe ab Februar 2027 wieder aus der Kaltmiete-Staffel. Haben Sie die Stufe inzwischen geändert oder folgt ihr eine spätere, ändert Mietfuchs nichts und sagt Ihnen, warum.')
  const agreed = undoStep({ ...UNDO_X, status: 'agreed' })?.question
  expect(agreed?.title).toBe('Eingetragene Antwort löschen?')
  expect(agreed?.confirmLabel).toBe('Antwort löschen')
  expect(agreed?.message).toContain('Haben Sie die Stufe inzwischen geändert oder folgt ihr eine spätere')
  expect(agreed?.message).toContain('Eine frühere Ablehnung steht danach nicht mehr da')
  expect(agreed?.message).not.toMatch(/Satz nennt|Entscheidung/)
  expect(undoStep({ ...UNDO_X, status: 'refused' })?.question.message).toContain('Die Kaltmiete bleibt unverändert')
})

test('Einen Schritt zurück: schon erfasste Zahlungen in neuer Höhe stehen als Überzahlung, mit dem Betrag je Monat (#764)', () => {
  expect(plain(undoStep({ ...UNDO_X, status: 'agreed' })?.question.message)).toContain('ab Februar 2027 um 100,00 € je Monat über dem Soll (Überzahlung)')
  expect(plain(undoStep({ ...UNDO_X, status: 'partial', agreedCents: 55000 })?.question.message)).toContain('um 50,00 € je Monat über dem Soll')
  expect(undoStep({ ...UNDO_X, status: 'refused' })?.question.message).not.toContain('Überzahlung')
})

test('Rechtsakt heißt „Verlangen zurückziehen …“, der Stand „Zurückgezogen“ (#764)', () => {
  expect(DECISION_LABELS.withdrawn).toBe('Verlangen zurückziehen …')
  expect(RENT_INCREASE_STATUS_LABELS.withdrawn).toBe('Zurückgezogen')
  const q = decisionQuestion({ kind: 'comparison', toCents: 60000, effectiveFrom: '2027-02' }, 'withdrawn', null)
  expect([q.title, q.confirmLabel]).toEqual(['Verlangen zurückziehen?', 'Zurückziehen'])
})

// ---------- #793: Schreiben schon bei fehlenden Angaben, Vergleichsmiete aus den Vergleichswohnungen ----------

test('Schreiben: bei der Vergleichsmiete auch mit fehlenden Angaben sichtbar, angelegt wird es nur aus „Möglich“ oder „Noch nicht möglich“ (#793)', () => {
  const incomplete: RentIncreasePlan = { ...PLAN_BASE, state: 'incomplete', needs: ['comparisonRent'] }
  expect(letterInputsShown(incomplete, 'comparison')).toBe(true)
  expect(letterInputsShown(incomplete, 'index')).toBe(false)
  expect(letterInputsShown({ ...PLAN_BASE, state: 'blocked' }, 'comparison')).toBe(false)
  expect(letterInputsShown({ ...PLAN_BASE, newCents: 60000 }, 'comparison')).toBe(true)
  expect(letterInputsShown({ ...PLAN_BASE, state: 'notYet', newCents: null }, 'comparison')).toBe(false)
  expect(letterInputsShown(null, 'comparison')).toBe(false)
  expect(draftUnavailable(incomplete)).toMatch(/Angaben fehlen/)
  // Bedienprüfung B3: kein Versprechen, dass danach angelegt wird; die Angaben des Schreibens prüft erst der Klick.
  expect(draftUnavailable(incomplete)).not.toMatch(/Angelegt wird/)
  expect(draftUnavailable(incomplete)).toMatch(/beim Klick/)
  expect(draftUnavailable({ ...PLAN_BASE, newCents: 60000 })).toBeNull()
  expect(draftUnavailable({ ...PLAN_BASE, state: 'notYet', newCents: 60000 })).toBeNull()
  // Ohne neue Miete und bei einer Sperre ebenfalls nicht, auch wenn das Fenster dann gar keinen Knopf zeigt.
  expect(draftUnavailable({ ...PLAN_BASE, newCents: null })).not.toBeNull()
  expect(draftUnavailable({ ...PLAN_BASE, state: 'blocked', newCents: 60000 })).not.toBeNull()
})

test('Vergleichswohnungen: die niedrigste Miete je m² wird die Vergleichsmiete, eine eigene Eingabe bleibt (#793)', () => {
  const flats = (...perM2: string[]): RentLetterValue => ({
    ...start, justification: 'comparables',
    comparables: perM2.map((p) => ({ unitId: '', address: 'Ahornweg 3', location: 'EG', area: '60', perM2: p, equipment: '' })),
  })
  const empty = { comparison: '', comparisonAuto: '' }
  // Erst wenn alle drei eine Miete je m² haben.
  expect(followComparables(empty, flats('10,20', '', '9,80'))).toBe(empty)
  expect(followComparables(empty, flats('10,20', 'zehn', '9,80'))).toBe(empty)
  expect(followComparables(empty, flats('10,20', '0', '9,80'))).toBe(empty)
  const taken = followComparables(empty, flats('10,20', '9,80', '11'))
  expect(taken).toEqual({ comparison: '9,80', comparisonAuto: '9,80' })
  expect(comparisonFromComparables(taken, flats('10,20', '9,80', '11'))).toBe(true)
  // Was das Formular gesetzt hat, folgt den Vergleichswohnungen.
  expect(followComparables(taken, flats('10,20', '10,05', '11'))).toEqual({ comparison: '10,05', comparisonAuto: '10,05' })
  // Unverändert: derselbe Zustand, damit nicht neu gerechnet wird.
  expect(followComparables(taken, flats('10,20', '9,80', '11'))).toBe(taken)
  // Eine eigene Eingabe bleibt, auch wenn sich die Vergleichswohnungen ändern; dann warnt das Schreiben.
  const own = { ...taken, comparison: '10,50' }
  expect(followComparables(own, flats('10,20', '10,05', '11'))).toBe(own)
  expect(comparisonFromComparables(own, flats('10,20', '10,05', '11'))).toBe(false)
  const typedFirst = { comparison: '9,00', comparisonAuto: '' }
  expect(followComparables(typedFirst, flats('10,20', '9,80', '11'))).toBe(typedFirst)
  // Ein anderes Begründungsmittel übernimmt nichts.
  expect(followComparables(empty, { ...flats('10,20', '9,80', '11'), justification: 'survey' })).toBe(empty)
  expect(comparisonFromComparables(taken, { ...flats('10,20', '9,80', '11'), justification: 'survey' })).toBe(false)
  // Größere Beträge in der Schreibweise, die die Rechnung liest.
  expect(followComparables(empty, flats('1.234,50', '1.300', '1.250')).comparison).toBe('1.234,50')
  expect(COMPARABLES_RENT_HINT).toMatch(/niedrigste/)
})

const flatsOf = (...perM2: string[]): RentLetterValue => ({
  ...start, justification: 'comparables',
  comparables: perM2.map((p) => ({ unitId: '', address: 'Ahornweg 3', location: 'EG', area: '60', perM2: p, equipment: '' })),
})

test('Vergleichswohnungen: anderes Begründungsmittel nimmt den übernommenen Wert zurück, nur Änderungen der Wohnungen zählen (Durchsicht S3, K1)', () => {
  const letter = flatsOf('10,20', '9,80', '11')
  const taken = { comparison: '9,80', comparisonAuto: '9,80' }
  // Weg von den Vergleichswohnungen: Der selbst gesetzte Wert geht, eine eigene Eingabe bleibt.
  expect(followComparables(taken, { ...letter, justification: 'survey' }, letter)).toEqual({ comparison: '', comparisonAuto: '' })
  const own = { comparison: '10,50', comparisonAuto: '9,80' }
  expect(followComparables(own, { ...letter, justification: 'survey' }, letter)).toBe(own)
  // Bewusst geleert: Eine andere Eingabe des Schreibens füllt es nicht wieder.
  const cleared = { comparison: '', comparisonAuto: '9,80' }
  expect(followComparables(cleared, { ...letter, recipientName: 'Max Muster' }, letter)).toBe(cleared)
  // Eine Änderung der Wohnungen schon.
  expect(followComparables(cleared, flatsOf('10,20', '9,90', '11'), letter)).toEqual({ comparison: '9,90', comparisonAuto: '9,90' })
})

test('Vergleichswohnungen: eine Zeile unter den Wohnungen sagt, welcher Wert als Vergleichsmiete gilt (Bedienprüfung B1)', () => {
  const letter = flatsOf('10,20', '9,80', '11')
  expect(comparablesSourceLine({ comparison: '9,80', comparisonAuto: '9,80' }, letter)).toMatch(/^Als Vergleichsmiete je m² übernommen: 9,80\s€ \(die niedrigste der drei\)\.$/)
  expect(comparablesSourceLine({ comparison: '10,50', comparisonAuto: '9,80' }, letter)).toMatch(/Ihre eigene Eingabe von 10,50\s€.*niedrigste.*9,80\s€/)
  expect(comparablesSourceLine({ comparison: '', comparisonAuto: '' }, flatsOf('10,20', '', '11'))).toMatch(/Sobald alle drei/)
  expect(comparablesSourceLine({ comparison: '10,50', comparisonAuto: '' }, flatsOf('10,20', '', '11'))).toMatch(/Ihre eigene Eingabe von 10,50\s€/)
  expect(comparablesSourceLine({ comparison: '9,80', comparisonAuto: '9,80' }, { ...letter, justification: 'survey' })).toBeNull()
  // Nachprüfung K-a: Ein selbst gesetzter Wert, der (für einen Durchgang) nicht mehr der niedrigste ist, ist nicht „leer“.
  const stale = comparablesSourceLine({ comparison: '9,80', comparisonAuto: '9,80' }, flatsOf('10,20', '9,90', '11'))
  expect(stale).not.toMatch(/leer/)
  expect(stale).toMatch(/9,80\s€.*niedrigste.*9,90\s€/)
  expect(comparablesSourceLine({ comparison: '', comparisonAuto: '9,80' }, letter)).toMatch(/ist leer/)
})

// ---------- Vergleichswohnungen aus dem eigenen Bestand (#793) ----------

const candidate = (unitId: string, over: Partial<RentComparableCandidate> = {}): RentComparableCandidate => ({
  unitId, propertyName: 'Haus A', sameProperty: true, unitName: `Wohnung ${unitId}`, address: 'Gartenweg 1, 12345 Musterstadt',
  location: '1. OG', areaM2: 61.5, centsPerM2: 1200, rentSince: '2022-03', equipment: '', increaseOpen: false, ...over,
})

test('Bestand: die Auswahl je Vergleichswohnung nennt Wohnung, Objekt, Fläche und Miete je m²; schon gewählte stehen in den anderen nicht', () => {
  const offer = [candidate('a'), candidate('b', { sameProperty: false, propertyName: 'Haus B' })]
  const values = start.comparables.map((c, i) => (i === 1 ? { ...c, unitId: 'a' } : c))
  expect(comparableUnitOptions(offer, values, 0).map((o) => o.value)).toEqual(['', 'b'])
  expect(comparableUnitOptions(offer, values, 1).map((o) => o.value)).toEqual(['', 'a', 'b'])
  const labels = comparableUnitOptions(offer, values, 1).map((o) => o.label)
  expect(labels[0]).toBe('Von Hand eingeben')
  // Durchsicht S2, S5: der Ort (Gemeinde) und seit wann die Miete gilt (§ 558 Abs. 2 BGB: letzte sechs Jahre).
  expect(labels[1]).toMatch(/^Wohnung a \(dieses Objekt, Gartenweg 1, 12345 Musterstadt\): 61,5 m², 12,00\s€ je m² seit 03\.2022$/)
  expect(labels[2]).toMatch(/^Wohnung b \(Haus B, Gartenweg 1, 12345 Musterstadt\)/)
})

test('#1044 Bestand: eine Wohnung der Gruppe trägt es in der Auswahl', () => {
  const labels = comparableUnitOptions([candidate('a', { groupMember: true }), candidate('b')], start.comparables, 0).map((o) => o.label)
  expect(labels[1]).toMatch(/ · gehört zu dieser Gruppe$/)
  expect(labels[2]).not.toMatch(/Gruppe/)
})

test('Bestand: ohne Anschrift des Objekts sagt die Auswahl es', () => {
  const labels = comparableUnitOptions([candidate('a', { address: '' })], start.comparables, 0).map((o) => o.label)
  expect(labels[1]).toMatch(/^Wohnung a \(dieses Objekt, ohne Anschrift\)/)
})

test('Bestand: der Hinweis folgt dem Wortlaut von § 558a Abs. 2 Nr. 4 und § 558 Abs. 2 BGB (Durchsicht S1, S2, S3)', () => {
  expect(COMPARABLES_STOCK_HINT).toContain('„entsprechende Entgelte für einzelne vergleichbare Wohnungen; hierbei genügt die Benennung von drei Wohnungen“')
  expect(COMPARABLES_STOCK_HINT).toContain('Art, Größe, Ausstattung, Beschaffenheit und Lage einschließlich der energetischen Ausstattung und Beschaffenheit')
  expect(COMPARABLES_STOCK_HINT).toContain('in der Gemeinde oder einer vergleichbaren Gemeinde')
  expect(COMPARABLES_STOCK_HINT).toMatch(/durch Gesetz oder im Zusammenhang mit einer Förderzusage festgelegt/)
  expect(COMPARABLES_STOCK_HINT).toMatch(/ohne Namen von Mietern/)
  expect(COMPARABLES_STOCK_HINT).not.toMatch(/Das Gesetz verlangt/)
})

test('Bestand: ein gewählter Wert steht immer in den Optionen, auch wenn die Wohnung nicht mehr angeboten wird oder die Liste noch lädt', () => {
  const values = start.comparables.map((c, i) => (i === 0 ? { ...c, unitId: 'weg' } : c))
  expect(comparableUnitOptions([candidate('a')], values, 0).map((o) => o.value)).toEqual(['', 'weg', 'a'])
  expect(comparableUnitOptions(null, values, 0).map((o) => o.value)).toEqual(['', 'weg'])
})

test('Bestand: übernommen werden Anschrift, Lage, Fläche und Miete je m² in der Schreibweise der Felder; der Rumpf ist gültig', () => {
  const taken = takeComparable(candidate('a'))
  expect(taken).toEqual({ unitId: 'a', address: 'Gartenweg 1, 12345 Musterstadt', location: '1. OG', area: '61,5', perM2: '12,00', equipment: '' })
  const letter: RentLetterValue = { ...ready, justification: 'comparables', comparables: [taken, takeComparable(candidate('b')), takeComparable(candidate('c'))] }
  const ok = rentLetterInput(letter, 'comparison')
  if (!('body' in ok)) throw new Error(ok.problems.map((p) => p.text).join(' '))
  // #1041: Die Wohnung des Bestands geht mit, damit Mietfuchs sie erkennt, wenn sie selbst erhöht werden soll; gedruckt wird sie nicht.
  expect(ok.body.comparables[0]).toEqual({ address: 'Gartenweg 1, 12345 Musterstadt', location: '1. OG', areaM2: 61.5, centsPerM2: 1200, unitId: 'a' })
})

// #1041: Ausstattung je Vergleichswohnung, aus „Ausstattung & Wartung“ vorbelegt und frei änderbar; die Aufschlüsselung
// als Schalter. Ohne beides bleibt der Rumpf wie vorher.
test('#1041 Ausstattung vorbelegt und frei, Aufschlüsselung als Schalter; ohne beides der Rumpf von vorher', () => {
  expect(start.breakdown).toBe(false)
  expect(start.comparables.every((c) => c.equipment === '')).toBe(true)
  const taken = takeComparable(candidate('a', { equipment: 'Einbauküche, Balkon (2)' }))
  expect(taken.equipment).toBe('Einbauküche, Balkon (2)')
  const hand = { unitId: '', address: 'Ahornweg 3', location: 'EG', area: '60', perM2: '10,00', equipment: '' }
  const letter: RentLetterValue = { ...ready, justification: 'comparables', breakdown: true, comparables: [{ ...taken, equipment: ' Einbauküche ' }, hand, { ...hand, location: '1. OG' }] }
  const ok = rentLetterInput(letter, 'comparison')
  if (!('body' in ok)) throw new Error(ok.problems.map((p) => p.text).join(' '))
  expect(ok.body.breakdown).toBe(true)
  expect(ok.body.comparables.map((c) => c.equipment)).toEqual(['Einbauküche', undefined, undefined])
  const before = rentLetterInput({ ...letter, breakdown: false, comparables: [hand, hand, { ...hand, location: '1. OG' }] }, 'comparison')
  if (!('body' in before)) throw new Error('kein Rumpf')
  expect('breakdown' in before.body).toBe(false)
  expect(before.body.comparables[0]).toEqual({ address: 'Ahornweg 3', location: 'EG', areaM2: 60, centsPerM2: 1000 })
  expect(COMPARABLES_EQUIPMENT_HINT).toMatch(/VIII ZR 72\/02/)
  expect(COMPARABLES_EQUIPMENT_HINT).toMatch(/VIII ZR 236\/18/)
  // Durchsicht #1041 K1: wie im Lexikon, der Mieter prüft die Ausstattung selbst nach.
  expect(COMPARABLES_EQUIPMENT_HINT).toContain('Die Ausstattung prüft der Mieter selbst nach (BGH VIII ZR 236/18)')
  expect(COMPARABLES_EQUIPMENT_HINT).not.toMatch(/muss das Schreiben nicht nennen/)
})

// #1041: Eine Wohnung des Bestands mit eigenem offenen Verlangen trägt es in der Auswahl; dient die Wohnung selbst in einem
// offenen Verlangen als Vergleich, sagt es ein Satz mit Mieter, Wohnung und Stand.
test('#1041 offenes Verlangen an einer Vergleichswohnung und Vergleichswohnung in einem offenen Verlangen', () => {
  const labels = comparableUnitOptions([candidate('a', { increaseOpen: true })], start.comparables, 0).map((o) => o.label)
  expect(labels[1]).toMatch(/ · eigene Mieterhöhung offen$/)
  expect(comparableUseNote([])).toBeNull()
  const note = comparableUseNote([
    { increaseId: 'r1', tenancyId: 't1', tenantName: 'Tom Eins', label: 'Haus A, OG rechts', status: 'draft', effectiveFrom: '2027-03' },
    { increaseId: 'r2', tenancyId: 't2', tenantName: 'Uta Zwei', label: 'Haus B, Wohnung 2', status: 'sent', effectiveFrom: '2027-04' },
  ])
  expect(note).toMatch(/^Diese Wohnung dient als Vergleichswohnung im Entwurf an Tom Eins \(Haus A, OG rechts\) und im versandten Verlangen an Uta Zwei \(Haus B, Wohnung 2\)\./)
  expect(note).toMatch(/nicht verboten/)
  // Durchsicht #1041 K7: Beim zugegangenen Verlangen zählt die Miete beim Zugang.
  expect(comparableUseNote([{ increaseId: 'r2', tenancyId: 't2', tenantName: 'Uta Zwei', label: 'Haus B, Wohnung 2', status: 'sent', effectiveFrom: '2027-04' }])).toMatch(/die Miete beim Zugang maßgeblich/)
  expect(comparableUseNote([{ increaseId: 'r1', tenancyId: 't1', tenantName: 'Tom Eins', label: 'Haus A', status: 'draft', effectiveFrom: '2027-03' }])).not.toMatch(/Zugang/)
})

// Durchsicht #1041 K4: Weicht Anschrift oder Lage nach „Aus Ihrem Bestand“ von Hand ab, gilt die Angabe nicht mehr als
// diese Wohnung (`unitId` leer); Fläche, Miete und Ausstattung zu ändern lässt sie stehen.
test('#1041 eigene Anschrift oder Lage löst die Wohnung des Bestands', () => {
  const taken = takeComparable(candidate('a'))
  expect(editComparable(taken, 'perM2', '13,00').unitId).toBe('a')
  expect(editComparable(taken, 'equipment', 'Balkon').unitId).toBe('a')
  expect(editComparable(taken, 'location', '1. OG links').unitId).toBe('')
  expect(editComparable(taken, 'address', 'Ahornweg 3').unitId).toBe('')
  expect(editComparable({ ...taken, unitId: '' }, 'location', 'EG').unitId).toBe('')
})

// Durchsicht #1041 K5: Bei der Indexmiete heißt es „Anpassung“.
test('#1041 Schalter der Aufschlüsselung nach Art', () => {
  expect(breakdownLabel('comparison')).toBe('Aufschlüsselung des Monatsbetrags ohne und mit Erhöhung ins Schreiben')
  expect(breakdownLabel('index')).toBe('Aufschlüsselung des Monatsbetrags ohne und mit Anpassung ins Schreiben')
})

// #1041, Aufgabe 1: Ein angelegter Entwurf übernimmt spätere Änderungen an den Merkmalen nicht.
test('#1041 Satz zum angelegten Entwurf nur, solange ein Entwurf besteht', () => {
  expect(draftFrozenNote([{ status: 'sent' }])).toBeNull()
  expect(draftFrozenNote([{ status: 'draft' }])).toMatch(/löschen Sie den Entwurf und legen ihn neu an/)
  // Durchsicht 2 zu #1041 (c): auch die Beträge der Aufschlüsselung sind eingefroren.
  expect(DRAFT_FROZEN_NOTE).toMatch(/Vorauszahlungen, Pauschale, Stellplatz und Vergütung als Hauswart/)
  // Durchsicht 3 zu #1041, K4: auch der Satz zu den Vorauszahlungen.
  expect(DRAFT_FROZEN_NOTE).toMatch(/Satz zu den Vorauszahlungen/)
})

// Browserprüfung 0.22: Der Satz zu freien Texten stand zweimal untereinander, am Zusatzabsatz und zu Beginn der Texte des
// Schreibens. Er steht nur noch dort.
test('der Hinweis zum Zusatzabsatz wiederholt den Satz zu freien Texten nicht', async () => {
  const { extraParagraphHint } = await import('./rentIncreaseLetterForm')
  const { freeTextHint } = await import('./rentLetterTextsForm')
  for (const kind of ['comparison', 'index'] as const) expect(extraParagraphHint(kind)).not.toContain(freeTextHint(kind))
})

// Praxistest 0.22: „Frühester Zugang 02.05.2017“ stand da, als läge der Tag noch vor dem Vermieter. Liegt er vor heute,
// ist der Zugang sofort möglich; das Datum steht dann nur als Ende der Sperrfrist dabei.
test('ein frühester Zugang in der Vergangenheit heißt „sofort möglich“', async () => {
  const { earliestReceivedText } = await import('./rentIncreaseLetterForm')
  expect(earliestReceivedText('2017-05-02', '2026-12-07')).toBe('sofort möglich (Sperrfrist endete am 02.05.2017)')
  expect(earliestReceivedText('2026-12-07', '2026-12-07')).toBe('07.12.2026')
  expect(earliestReceivedText('2027-03-01', '2026-12-07')).toBe('01.03.2027')
})

// Zehnte Durchsicht (#991): Die Rückfrage zum Versand bestätigt mit dem Verb ihres Knopfs, wie bei der Kaution.
test('sendQuestion bestätigt mit „Als versendet markieren“', () => {
  expect(sendQuestion({ kind: 'comparison', toCents: 80000, effectiveFrom: '2027-03-01' }, '2026-12-16').confirmLabel).toBe('Als versendet markieren')
})

// Durchsicht 7 zu #1041, S2: Der Satz steht über der Tabelle und nennt auch eine mitgeteilte Vorauszahlung, die die Staffeln
// bis zum Monat der Erhöhung noch nicht führen.
test('#1041 Hinweis zur Aufschlüsselung: Satz darüber, mitgeteilte Vorauszahlung', () => {
  expect(BREAKDOWN_HINT).toBe('Eine Tabelle mit Kaltmiete, Stellplatz, Vorauszahlungen und einer mit der Miete verrechneten Vergütung als Hauswart, ohne und mit der Erhöhung; die Vorauszahlungen, wie Ihre Staffeln sie im Monat der Erhöhung führen. Ein Satz darüber sagt, dass das Schreiben die Vorauszahlungen und übrigen Vereinbarungen nicht ändert, und nennt eine mit einer Abrechnung mitgeteilte Vorauszahlung, die Ihre Staffeln bis dahin noch nicht führen.')
})

// #1178: Ohne Antwort nannte die Karte auch nach dem Ende der Zustimmungsfrist nur diese, das Cockpit schon die Klagefrist
test('consentNote ohne Antwort: nach der Zustimmungsfrist die Klagefrist, wie im Cockpit', () => {
  const c = { consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitFrom: '2027-02-02', suitEnd: '2027-04-30' }
  const x = { kind: 'comparison', status: 'sent', receivedOn: '2026-11-20', toCents: 60000, agreedCents: null } as const
  expect(consentNote(x, c, '2027-02-01')).toBe('Zustimmungsfrist bis 01.02.2027')
  expect(consentNote(x, c, '2027-02-02')).toBe('Zustimmungsfrist abgelaufen, Klage ab 02.02.2027 bis 30.04.2027')
  expect(consentNote(x, c, '2027-05-01')).toBe('Klagefrist am 30.04.2027 abgelaufen')
  expect(consentNote({ ...x, kind: 'index' }, c, '2027-02-02')).toBeNull()
})
