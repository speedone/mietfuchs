// Eingaben des Schreibens einer Mieterhöhung (#191, PR 3, shared/rentIncreaseLetter.ts): Pflichtfrage zum qualifizierten
// Mietspiegel (M6), auffindbare Vergleichswohnungen (M7), alle Vermieter und Mieter (S4), Alter des Mietspiegels (S5).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { StepLetter } from '../src/prepaymentSteps.ts'
import { rentIncreaseBasisProblem, rentIncreaseLetterOf, rentSenderWarning, surveyStale } from '../../shared/rentIncreaseLetter.ts'
import type { RentIncreaseLetterInput } from '../../shared/types.ts'

const SURVEY = { name: 'Mietspiegel Musterstadt 2025', asOf: '2025-04', field: 'Baujahr 1950 bis 1964', rangeLowCentsPerM2: 850, rangeHighCentsPerM2: 1100, availableAt: 'www.musterstadt.de' }
const BASE = { recipientName: 'Anna Becker', allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' }
const ok = (x: ReturnType<typeof rentIncreaseLetterOf>): RentIncreaseLetterInput => ('letter' in x ? x.letter : assert.fail(x.problems.map((p) => p.text).join(' ')))
const fields = (x: ReturnType<typeof rentIncreaseLetterOf>): string[] => ('problems' in x ? x.problems.map((p) => p.field) : [])

test('Schreiben: Mietspiegel als Begründung, fremde Felder geleert', () => {
  const letter = ok(rentIncreaseLetterOf({ ...BASE, justification: 'survey', survey: SURVEY, qualifiedSurvey: 'no', expert: { name: 'X', date: '2026-01-01' }, comparables: [{}] }, 'comparison'))
  assert.deepEqual(letter.survey, SURVEY)
  assert.equal(letter.expert, null)
  assert.deepEqual(letter.comparables, [])
  assert.equal(letter.qualified, null)
})

test('Schreiben: qualifizierter Mietspiegel ist Pflichtfrage, „weiß nicht“ sperrt, bei „ja“ mit Angaben auch bei Gutachten', () => {
  assert.deepEqual(fields(rentIncreaseLetterOf({ ...BASE, justification: 'expert', expert: { name: 'Dipl.-Ing. Muster', date: '2026-10-01' } }, 'comparison')), ['qualifiedSurvey'])
  assert.deepEqual(fields(rentIncreaseLetterOf({ ...BASE, justification: 'expert', expert: { name: 'Dipl.-Ing. Muster', date: '2026-10-01' }, qualifiedSurvey: 'unknown' }, 'comparison')), ['qualifiedSurvey'])
  assert.deepEqual(fields(rentIncreaseLetterOf({ ...BASE, justification: 'expert', expert: { name: 'Dipl.-Ing. Muster', date: '2026-10-01' }, qualifiedSurvey: 'yes' }, 'comparison')), ['qualified.name', 'qualified.asOf', 'qualified.field'])
  const letter = ok(rentIncreaseLetterOf({ ...BASE, justification: 'expert', expert: { name: 'Dipl.-Ing. Muster', date: '2026-10-01' }, qualifiedSurvey: 'yes', qualified: SURVEY }, 'comparison'))
  assert.deepEqual(letter.qualified, SURVEY)
})

test('Schreiben: Vergleichswohnungen genau drei, je mit Anschrift, Lage, Fläche und Miete je m²', () => {
  const one = { address: 'Ahornweg 3', location: '1. OG links', areaM2: 58, centsPerM2: 1020 }
  assert.deepEqual(fields(rentIncreaseLetterOf({ ...BASE, justification: 'comparables', qualifiedSurvey: 'no', comparables: [one, one] }, 'comparison')), ['comparables'])
  assert.deepEqual(fields(rentIncreaseLetterOf({ ...BASE, justification: 'comparables', qualifiedSurvey: 'no', comparables: [one, { ...one, location: ' ', areaM2: 0 }, one] }, 'comparison')), ['comparables.1.location', 'comparables.1.areaM2'])
})

test('Schreiben: Spanne nur ganz oder gar nicht, Unterwert nicht über Oberwert', () => {
  assert.deepEqual(fields(rentIncreaseLetterOf({ ...BASE, justification: 'survey', qualifiedSurvey: 'no', survey: { ...SURVEY, rangeHighCentsPerM2: null } }, 'comparison')), ['survey.range'])
  assert.deepEqual(fields(rentIncreaseLetterOf({ ...BASE, justification: 'survey', qualifiedSurvey: 'no', survey: { ...SURVEY, rangeLowCentsPerM2: 1200 } }, 'comparison')), ['survey.range'])
})

test('Schreiben: alle Vermieter und Mieter bestätigt, Empfänger genannt; bei der Indexmiete nur das', () => {
  assert.deepEqual(fields(rentIncreaseLetterOf({ recipientName: ' ', allLandlordsNamed: false, allTenantsNamed: false }, 'index')), ['recipientName', 'allLandlordsNamed', 'allTenantsNamed'])
  const letter = ok(rentIncreaseLetterOf({ ...BASE, justification: 'survey', survey: SURVEY, qualifiedSurvey: 'yes' }, 'index'))
  assert.equal(letter.justification, null)
  assert.equal(letter.survey, null)
  assert.equal(letter.qualifiedSurvey, null)
})

test('Schreiben: ein Mietspiegel gilt nach zwei Jahren als alt (§ 558d Abs. 2 Satz 1 BGB, nur Warnung)', () => {
  assert.equal(surveyStale('2024-11', '2026-11-20'), false)
  assert.equal(surveyStale('2024-10', '2026-11-20'), true)
  assert.equal(surveyStale('', '2026-11-20'), false)
})

test('Schreiben: mehrere Vermieter nur mit ausdrücklicher Angabe, eingefroren mit den Eingaben (Durchsicht S3)', () => {
  assert.equal(ok(rentIncreaseLetterOf({ ...BASE, severalLandlords: true }, 'index')).severalLandlords, true)
  assert.equal(ok(rentIncreaseLetterOf({ ...BASE, severalLandlords: false }, 'index')).severalLandlords, false)
  assert.equal(ok(rentIncreaseLetterOf(BASE, 'index')).severalLandlords, false, 'ohne Angabe ein Vermieter')
})

test('Grundlage: Fassung und Grundgestalt geprüft, sonst ein ganzer Satz statt eines Absturzes (Durchsicht K1)', () => {
  for (const x of [null, 'text', {}, { version: 2 }, { version: 1 }, { version: 1, plan: {}, letter: {}, sender: {}, recipient: [], premises: {}, prepayments: {} }]) {
    assert.match(rentIncreaseBasisProblem(x) ?? '', /^Dieses Schreiben stammt aus einer anderen Fassung von Mietfuchs.*\.$/, JSON.stringify(x))
  }
})

test('Schreiben: ohne Namen des Vermieters eine Warnung mit beiden Auswegen, und die Bestätigung zum Briefkopf ist dann nicht verlangt', () => {
  assert.equal(rentSenderWarning('Max Vermieter', false), null)
  assert.equal(rentSenderWarning('', true), null, 'mit Briefpapier trägt das Papier den Absender')
  const text = rentSenderWarning('  ', false) ?? assert.fail('keine Warnung')
  assert.match(text, /§ 558a Abs\. 1/)
  assert.match(text, /§ 557b Abs\. 3/)
  assert.match(text, /§ 126b BGB/)
  assert.match(text, /„Name des Vermieters“/)
  assert.match(text, /von Hand/)
  assert.doesNotMatch(text, /fehlt die Textform|nichtig|unwirksam/, 'nichts Absolutes: Der Name kann von Hand dazukommen')
  const open = { ...BASE, allLandlordsNamed: false }
  assert.deepEqual(fields(rentIncreaseLetterOf(open, 'index')), ['allLandlordsNamed'])
  assert.equal(ok(rentIncreaseLetterOf(open, 'index', { senderMissing: true })).allLandlordsNamed, false)
  assert.equal(ok(rentIncreaseLetterOf(BASE, 'index', { senderMissing: true })).allLandlordsNamed, true, 'eine gegebene Bestätigung bleibt, wie sie kam')
  assert.deepEqual(fields(rentIncreaseLetterOf({ ...open, allTenantsNamed: false }, 'index', { senderMissing: true })), ['allTenantsNamed'])
})

test('Grundlage (#793): eingefrorene Texte nur als Texte bekannter Bausteine, sonst ein Satz statt eines Absturzes', () => {
  const basis = {
    version: 1, letterDate: '2026-11-20', request: {}, plan: { kind: 'comparison', receivedOn: '2026-11-20' }, letter: { recipientName: 'Anna', comparables: [] },
    sender: { name: 'Max', address: '' }, recipient: [], salutation: 'Guten Tag Anna,', premises: {}, prepayments: {}, sentPlan: null,
  }
  assert.equal(rentIncreaseBasisProblem(basis), null)
  assert.equal(rentIncreaseBasisProblem({ ...basis, texts: { subject: '{Art}', greeting: 'Viele Grüße' } }), null)
  assert.equal(rentIncreaseBasisProblem({ ...basis, letter: { ...basis.letter, texts: { closing: '' } } }), null)
  for (const bad of [{ texts: 'Hallo' }, { texts: { subject: 3 } }, { texts: { verlangen: 'x' } }, { texts: null }, { letter: { ...basis.letter, texts: { intro: 5 } } }, { letter: { ...basis.letter, texts: [] } }]) {
    assert.match(rentIncreaseBasisProblem({ ...basis, ...bad }) ?? '', /^Dieses Schreiben stammt aus einer anderen Fassung/, JSON.stringify(bad))
  }
})

// Praxistest 0.22, Durchsicht S2: Eine mit der Abrechnung angekündigte, noch nicht übernommene Anpassung der Vorauszahlung
// geht in die Grundlage des Schreibens ein. Es zählt nur die jüngste versendete Abrechnung (sentAt). Übernommen ist die
// Ankündigung, sobald die Staffel eine Stufe im Abstand von höchstens zwei Monaten zum angekündigten Monat hat, gleich
// welcher Betrag; beginnt sie erst nach dem Wirksamwerden, steht der Satz neutral ohne Betrag.
test('angekündigte Vorauszahlung: nur versendet, nur die jüngste, übernommen ab zwei Monaten davor (Durchsicht S2, 6)', async () => {
  const { announcedPrepayment } = await import('../src/rentIncreaseSave.ts')
  const t = { id: 't1', prepayments: [{ from: '2020-01', monthlyCents: 22000 }], heatingPrepayments: [] }
  const letter: StepLetter = { tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG', cents: 27300, from: '2027-02' }
  const sent = (letters: StepLetter[], sentAt: string | null = '2026-12-01') => ({ sentAt, letters })
  assert.deepEqual(announcedPrepayment([sent([letter])], t, '2027-03'), { cents: 27300, from: '2027-02' })
  // (a) Nicht versendet: zählt nicht.
  assert.equal(announcedPrepayment([sent([letter], null)], t, '2027-03'), null)
  // (b) Nur die jüngste versendete Abrechnung; nennt sie nichts, gilt nichts, auch wenn eine ältere etwas ankündigte.
  assert.equal(announcedPrepayment([sent([letter], '2025-12-01'), sent([{ ...letter, from: null }], '2026-12-01')], t, '2027-03'), null)
  assert.deepEqual(announcedPrepayment([sent([{ ...letter, cents: 25000, from: '2026-02' }], '2025-12-01'), sent([letter], '2026-12-01')], t, '2027-03'), { cents: 27300, from: '2027-02' })
  // Übernommen mit anderem Betrag und einen Monat später, vor dem Wirksamwerden: nichts zu nennen.
  const taken = { ...t, prepayments: [...t.prepayments, { from: '2027-03', monthlyCents: 26000 }] }
  assert.equal(announcedPrepayment([sent([letter])], taken, '2027-04'), null)
  // Übernommen, aber erst nach dem Wirksamwerden: neutral ohne Betrag.
  assert.deepEqual(announcedPrepayment([sent([letter])], taken, '2027-01'), { neutral: true })
  // Durchsicht 7 zu #1041: Als Übernahme zählt nur eine Stufe höchstens zwei Monate um den angekündigten Monat; eine spätere
  // oder frühere ist keine.
  const far = { ...t, prepayments: [...t.prepayments, { from: '2027-05', monthlyCents: 27300 }] }
  assert.deepEqual(announcedPrepayment([sent([letter])], far, '2027-03'), { cents: 27300, from: '2027-02' })
  const edge = { ...t, prepayments: [...t.prepayments, { from: '2027-04', monthlyCents: 27300 }] }
  assert.deepEqual(announcedPrepayment([sent([letter])], edge, '2027-03'), { neutral: true })
  const before = { ...t, prepayments: [...t.prepayments, { from: '2026-11', monthlyCents: 26000 }] }
  assert.deepEqual(announcedPrepayment([sent([letter])], before, '2027-03'), { cents: 27300, from: '2027-02' })
  // (c) Mit Teil für die Heizung: der Teil geht mit.
  assert.deepEqual(announcedPrepayment([sent([{ ...letter, heatingCents: 7300 }])], t, '2027-03'), { cents: 27300, from: '2027-02', heatingCents: 7300 })
  // Anderer Mieter: nichts.
  assert.equal(announcedPrepayment([sent([{ ...letter, tenancyId: 't2' }])], t, '2027-03'), null)
})

// #1041: Ausstattung je Vergleichswohnung freiwillig (keine Pflichtangabe, Register bgb.rent-comparables-equipment), die
// Wohnung des eigenen Bestands als Kennung (für den Hinweis bei eigener Erhöhung), die Aufschlüsselung zum Einschalten.
// Ohne die Angaben bleibt der Rumpf wie vorher: keine Felder, die vorher nicht da waren.
test('#1041 Schreiben: Ausstattung und Wohnung des Bestands je Vergleichswohnung nur mit Angabe, Aufschlüsselung nur eingeschaltet', () => {
  const one = { address: 'Ahornweg 3', location: '1. OG links', areaM2: 58, centsPerM2: 1020 }
  const plain = ok(rentIncreaseLetterOf({ ...BASE, justification: 'comparables', qualifiedSurvey: 'no', comparables: [{ ...one, equipment: '  ' }, { ...one, unitId: '' }, one] }, 'comparison'))
  assert.deepEqual(plain.comparables, [one, one, one])
  assert.equal('breakdown' in plain, false)
  const rich = ok(rentIncreaseLetterOf({ ...BASE, justification: 'comparables', qualifiedSurvey: 'no', breakdown: true, comparables: [{ ...one, equipment: ' Balkon, Einbauküche ', unitId: 'u7' }, one, one] }, 'comparison'))
  assert.deepEqual(rich.comparables[0], { ...one, equipment: 'Balkon, Einbauküche', unitId: 'u7' })
  assert.equal(rich.breakdown, true)
  // Zu lang ist eine Meldung am Feld; bei einem anderen Begründungsmittel fällt alles weg.
  assert.deepEqual(fields(rentIncreaseLetterOf({ ...BASE, justification: 'comparables', qualifiedSurvey: 'no', comparables: [{ ...one, equipment: 'x'.repeat(301) }, one, one] }, 'comparison')), ['comparables.0.equipment'])
  // Bei der Indexmiete gibt es keine Vergleichswohnungen, die Aufschlüsselung aber auch.
  const index = ok(rentIncreaseLetterOf({ ...BASE, breakdown: true }, 'index'))
  assert.equal(index.breakdown, true)
  assert.equal('breakdown' in ok(rentIncreaseLetterOf({ ...BASE, breakdown: false }, 'index')), false)
})

// Durchsicht 2 zu #1041, M1: Ob der angekündigte Betrag die Heizung enthält, steht in der Grundlage (`coversHeating`),
// abgeleitet wie bei der Übernahme in die Staffel (`stepInputOf`): Eine Abrechnung mit Vorschlag ohne Heizung
// (`suggestionWithoutHeating`, getrennte Heizung) kündigt nur die übrige Vorauszahlung an, sonst gilt der Betrag der ganzen.
test('#1041 angekündigte Vorauszahlung: ob der Betrag die Heizung enthält', async () => {
  const { announcedPrepayment } = await import('../src/rentIncreaseSave.ts')
  const t = { id: 't1', prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }] }
  const letter: StepLetter = { tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG', cents: 23000, from: '2027-01' }
  const sent = (withoutHeating: boolean, l: StepLetter = letter) => [{ sentAt: '2026-12-01', letters: [l], withoutHeating }]
  assert.deepEqual(announcedPrepayment(sent(false), t, '2027-02'), { cents: 23000, from: '2027-01', coversHeating: true })
  assert.deepEqual(announcedPrepayment(sent(true, { ...letter, cents: 17000 }), t, '2027-02'), { cents: 17000, from: '2027-01', coversHeating: false })
  assert.deepEqual(announcedPrepayment(sent(false, { ...letter, heatingCents: 6000 }), t, '2027-02'), { cents: 23000, from: '2027-01', heatingCents: 6000, coversHeating: true })
})

// Durchsicht 2 zu #1041 (a, b): Das Lexikon sagt wie das Fenster, dass beim versandten Verlangen die Miete beim Zugang
// maßgeblich ist, und dass eine geänderte Anschrift oder Lage die Verbindung zur Wohnung aus dem Bestand löst.
test('#1041 Lexikon: eigene Wohnung als Vergleich wie im Fenster', async () => {
  const { GLOSSARY } = await import('../../shared/glossary.ts')
  const text = JSON.stringify(GLOSSARY.rentJustification.more)
  assert.match(text, /versandtes Verlangen ist die Miete beim Zugang maßgeblich/)
  // Durchsicht 3 zu #1041, K5
  assert.match(text, /legen Sie es neu an, sobald die erhöhte Miete gilt/)
  assert.match(text, /Ändern Sie Anschrift oder Lage, verbindet das Fenster die Angabe nicht mehr mit Ihrer Wohnung aus dem Bestand/)
})

// Durchsicht 3 zu #1041, M: Zwei Heizanlagen, nur eine rechnet getrennt ab. Der Vorschlag gilt für das Objekt als „ohne
// Heizung“, für eine Wohnung an der anderen Anlage enthält er ihre Heizung aber (dieselbe Regel wie `otherPlantOnly` der
// Übernahme in die Staffel).
test('#1041 angekündigte Vorauszahlung: andere Anlage rechnet getrennt ab, die eigene nicht', async () => {
  const { announcedPrepayment } = await import('../src/rentIncreaseSave.ts')
  const t = { id: 't1', prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }] }
  const letter: StepLetter = { tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG', cents: 23000, from: '2027-01' }
  const separateAt = (_month: string, tenancyId?: string): boolean => tenancyId === undefined
  const sent = [{ sentAt: '2026-12-01', letters: [letter], withoutHeating: true, periodTo: '2025-12-31', heatingSeparateAt: separateAt }]
  assert.deepEqual(announcedPrepayment(sent, t, '2027-02'), { cents: 23000, from: '2027-01', coversHeating: true })
  // Rechnet die eigene Anlage getrennt ab, bleibt es beim Betrag ohne Heizung.
  const own = [{ ...sent[0], heatingSeparateAt: () => true }]
  assert.deepEqual(announcedPrepayment(own, t, '2027-02'), { cents: 23000, from: '2027-01', coversHeating: false })
})

// Durchsicht 3 zu #1041, S: Was die getrennte Heizkostenabrechnung (Weg d) für die Heizstaffel ankündigt, mit derselben
// Regel für übernommen vor oder nach dem Wirksamwerden, gemessen an der Heizstaffel.
test('#1041 angekündigte Heizvorauszahlung aus der Heizkostenabrechnung', async () => {
  const { announcedHeatingPrepayment } = await import('../src/rentIncreaseSave.ts')
  const t = { id: 't1', prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }] }
  const letter: StepLetter = { tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG', cents: 7500, from: '2027-01' }
  const sent = [{ sentAt: '2026-12-01', letters: [letter] }]
  assert.deepEqual(announcedHeatingPrepayment(sent, t, '2027-02'), { cents: 7500, from: '2027-01' })
  // Eine Stufe der übrigen Vorauszahlung im selben Monat ist keine Übernahme der Heizung.
  assert.deepEqual(announcedHeatingPrepayment(sent, { ...t, prepayments: [...t.prepayments, { from: '2027-01', monthlyCents: 17000 }] }, '2027-02'), { cents: 7500, from: '2027-01' })
  // In die Heizstaffel übernommen vor dem Wirksamwerden: nichts zu nennen.
  assert.equal(announcedHeatingPrepayment(sent, { ...t, heatingPrepayments: [...t.heatingPrepayments, { from: '2027-01', monthlyCents: 7500 }] }, '2027-02'), null)
})

// Durchsicht 4 zu #1041, M1: Bei Weg d (Vorschlag ohne Heizung, die eigene Anlage rechnet getrennt ab) übernimmt eine Stufe
// der Heizstaffel die Ankündigung der Betriebskostenabrechnung nicht; die gehört zur Heizkostenabrechnung.
test('#1041 angekündigte Vorauszahlung: Weg d, eine Heizstufe ist keine Übernahme', async () => {
  const { announcedPrepayment } = await import('../src/rentIncreaseSave.ts')
  const letter: StepLetter = { tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG', cents: 17000, from: '2027-01' }
  const sent = [{ sentAt: '2026-12-01', letters: [letter], withoutHeating: true, periodTo: '2025-12-31', heatingSeparateAt: () => true }]
  const withHeatingStep = (from: string) => ({ id: 't1', prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }, { from, monthlyCents: 7500 }] })
  assert.deepEqual(announcedPrepayment(sent, withHeatingStep('2027-01'), '2027-02'), { cents: 17000, from: '2027-01', coversHeating: false })
  assert.deepEqual(announcedPrepayment(sent, withHeatingStep('2027-03'), '2027-02'), { cents: 17000, from: '2027-01', coversHeating: false })
  // Durchsicht 7 zu #1041 (c): Auch für den Betrag der ganzen Vorauszahlung ist eine Heizstufe keine Übernahme; die
  // Übernahme schreibt die Vorauszahlung.
  const whole = [{ ...sent[0], withoutHeating: false }]
  assert.deepEqual(announcedPrepayment(whole, withHeatingStep('2027-01'), '2027-02'), { cents: 17000, from: '2027-01', coversHeating: true })
})

// Durchsicht 4 zu #1041, S1: Die Ankündigung einer Heizkostenabrechnung zählt nur, wenn die Anlage im angekündigten Monat
// für dieses Mietverhältnis getrennt abrechnet, und nie neben einer Ankündigung der ganzen Vorauszahlung samt Heizung.
test('#1041 angekündigte Heizvorauszahlung: nur bei getrennter Abrechnung', async () => {
  const { announcedHeatingPrepayment } = await import('../src/rentIncreaseSave.ts')
  const t = { id: 't1', prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }] }
  const letter: StepLetter = { tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG', cents: 7500, from: '2025-01' }
  const sent = [{ sentAt: '2024-12-01', letters: [letter] }]
  const endedBefore = (month: string): boolean => month < '2025-01'
  assert.equal(announcedHeatingPrepayment(sent, t, '2027-02', { separateAt: endedBefore }), null)
  assert.deepEqual(announcedHeatingPrepayment(sent, t, '2027-02', { separateAt: () => true }), { cents: 7500, from: '2025-01' })
  // Durchsicht 5: Eine später versandte Betriebskostenabrechnung, die die Heizung einschließt, ist die jüngere Erklärung.
  assert.equal(announcedHeatingPrepayment(sent, t, '2027-02', { separateAt: () => true, coveringSentAt: '2026-12-01' }), null)
  assert.deepEqual(announcedHeatingPrepayment(sent, t, '2027-02', { separateAt: () => true, coveringSentAt: '2024-06-01' }), { cents: 7500, from: '2025-01' })
})

// Durchsicht 5 zu #1041, M2: erst die jüngste Heizkostenabrechnung wählen, dann prüfen; eine ältere rückt nicht nach.
// Ohne Monat (vor #317) ist sie keine Ankündigung (K-d).
test('#1041 Heizvorauszahlung: die jüngste Heizkostenabrechnung zählt', async () => {
  const { announcedHeatingPrepayment } = await import('../src/rentIncreaseSave.ts')
  const t = { id: 't1', prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }] }
  const old: StepLetter = { tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG', cents: 9000, from: '2025-09' }
  const late: StepLetter = { ...old, cents: 8000, from: '2026-09' }
  const separateAt = (month: string): boolean => month <= '2025-12'
  assert.equal(announcedHeatingPrepayment([{ sentAt: '2025-06-15', letters: [old] }, { sentAt: '2026-06-15', letters: [late] }], t, '2027-02', { separateAt }), null)
  assert.equal(announcedHeatingPrepayment([{ sentAt: '2025-06-15', letters: [old] }, { sentAt: '2026-06-15', letters: [{ ...late, from: null }] }], t, '2027-02', { separateAt: () => true }), null)
})

// Durchsicht 4 zu #1041, K1: Deckt der Teil für die Heizung auch Wasser/Abwasser, steht das in der Grundlage.
test('#1041 angekündigte Vorauszahlung: Teil auch für Wasser', async () => {
  const { announcedPrepayment } = await import('../src/rentIncreaseSave.ts')
  const t = { id: 't1', prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }] }
  const letter: StepLetter = { tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG', cents: 23000, from: '2027-01', heatingCents: 6000, coversWater: true }
  const sent = [{ sentAt: '2026-12-01', letters: [letter], withoutHeating: false }]
  assert.deepEqual(announcedPrepayment(sent, t, '2027-02'), { cents: 23000, from: '2027-01', heatingCents: 6000, coversWater: true, coversHeating: true })
})

// Durchsicht 7 zu #1041, Soll 1: Als übernommen gilt nur eine Stufe im Fenster zwei Monate um den angekündigten Monat, nur in
// der Staffel, in die die Übernahme schreibt (Betriebskostenabrechnung: `prepayments`), und nie die erste Stufe des
// Mietverhältnisses (Monat des Beginns). Zahlen der Geldprüfung.
test('#1041 angekündigte Vorauszahlung: übernommen nur im Fenster, in der eigenen Staffel, nicht die erste Stufe', async () => {
  const { announcedPrepayment } = await import('../src/rentIncreaseSave.ts')
  const letter: StepLetter = { tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG', cents: 25000, from: '2027-01' }
  // (a) Eine spätere Stufe aus anderem Grund ist keine Übernahme.
  const later = { id: 't1', start: '2020-01-01', prepayments: [{ from: '2020-01', monthlyCents: 20000 }, { from: '2027-07', monthlyCents: 22000 }], heatingPrepayments: [] }
  assert.deepEqual(announcedPrepayment([{ sentAt: '2026-11-15', letters: [letter], withoutHeating: false }], later, '2027-03'), { cents: 25000, from: '2027-01', coversHeating: true })
  // (b) Die erste Stufe beim Einzug im Fenster ist keine Übernahme.
  const moved = { id: 't1', start: '2025-11-01', prepayments: [{ from: '2025-11', monthlyCents: 15000 }], heatingPrepayments: [] }
  const first: StepLetter = { ...letter, cents: 18000, from: '2026-01' }
  assert.deepEqual(announcedPrepayment([{ sentAt: '2026-03-01', letters: [first], withoutHeating: false }], moved, '2027-03'), { cents: 18000, from: '2026-01', coversHeating: true })
  // (c) Eine Stufe der Heizstaffel übernimmt keine Ankündigung der ganzen Vorauszahlung.
  const heat = { id: 't1', start: '2020-01-01', prepayments: [{ from: '2020-01', monthlyCents: 20000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 8000 }, { from: '2026-12', monthlyCents: 9000 }] }
  const whole: StepLetter = { ...letter, cents: 30000 }
  assert.deepEqual(announcedPrepayment([{ sentAt: '2026-11-15', letters: [whole], withoutHeating: false }], heat, '2027-03'), { cents: 30000, from: '2027-01', coversHeating: true })
  // Eine Stufe im Fenster der eigenen Staffel ist eine Übernahme, auch mit anderem Betrag und zwei Monate später.
  const taken = { ...later, prepayments: [...later.prepayments, { from: '2027-03', monthlyCents: 24000 }] }
  assert.equal(announcedPrepayment([{ sentAt: '2026-11-15', letters: [letter], withoutHeating: false }], taken, '2027-03'), null)
})

// #1052, Durchsicht S10: Eine eingefrorene Ausstattung, die nicht die Gestalt dieser Fassung hat, ist eine fremde Grundlage.
test('#1052 Grundlage mit unlesbarer Ausstattung: fremde Fassung statt Absturz', async () => {
  const { rentIncreaseBasisProblem, FOREIGN_BASIS } = await import('../../shared/rentIncreaseLetter.ts')
  const basis = (equipment: unknown) => ({
    version: 1, letterDate: '2026-11-20', request: {}, plan: { kind: 'comparison', receivedOn: '2026-11-20' },
    letter: { recipientName: 'A', comparables: [], ...(equipment === undefined ? {} : { equipment }) },
    sender: { name: '', address: '' }, recipient: [], salutation: '', premises: {}, prepayments: {}, sentPlan: null,
  })
  assert.equal(rentIncreaseBasisProblem(basis(undefined)), null)
  assert.equal(rentIncreaseBasisProblem(basis([{ group: 'fittings', label: 'Bad', text: 'Bad', atHouse: true }])), null)
  assert.equal(rentIncreaseBasisProblem(basis('Bad')), FOREIGN_BASIS)
  assert.equal(rentIncreaseBasisProblem(basis([{ group: 'kitchen', label: 'Bad', text: 'Bad' }])), FOREIGN_BASIS)
  assert.equal(rentIncreaseBasisProblem(basis([{ group: 'devices', label: 'Bad' }])), FOREIGN_BASIS)
})
