// Die benannten Abweichungen des Vergleichs mit kernBasis (server/testing/kernelMutate.ts, #1340, #1343) sind eng gefasst,
// in beide Richtungen: Kein anderer Betrag gilt als benannt, und keine Ablehnung einer gültigen Eingabe. Jede Form, die
// eine Durchsicht als zu weit gefunden hat, steht hier mit ihrem Fall.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { namedDeviation, periodKeyRefusal, stricterOnUnreadableDay, tenancyStartSentence, twoRefusals, type Outcome } from '../testing/kernelMutate.ts'

const refusal = (name: string, message: string): Outcome => ({ kind: 'error', name, message })
const value: Outcome = { kind: 'value', text: '{"cents":1}', notFinite: false }
const crash = refusal('TypeError', "Cannot read properties of undefined (reading 'filter')")
const noDay = (text: string): Outcome => refusal('UnreadableDate', `Kein Datum der Form JJJJ-MM-TT: „${text}“.`)
const noSuchDay = (text: string): Outcome => refusal('UnreadableDate', `Kein Datum: „${text}“ hat einen Monat oder Tag, den es nicht gibt.`)
const noMonth = (text: string): Outcome => refusal('UnreadableDate', `Kein Monat der Form JJJJ-MM: „${text}“.`)
const noKey = (text: string): Outcome => refusal('Error', `„${text}“ ist kein Zeitraumschlüssel (JJJJ-MM).`)

// Eine gültige Eingabe: Einzug, offener Auszug, Staffel und Hauswarttätigkeit nach Monaten, Zeitraum.
type Tenancy = { id: string, tenantName: string, start?: unknown, end?: unknown, baseRents: { from?: unknown, monthlyCents: number }[], caretakerTasks: { task: string, from: string, until: string }[] }
const tenancy = (over: Partial<Tenancy> = {}): Tenancy => ({ id: 't', tenantName: 'A', start: '2024-01-01', end: null, baseRents: [{ from: '2024-01', monthlyCents: 50000 }], caretakerTasks: [{ task: 'x', from: '2025-01', until: '2025-06' }], ...over })
const input = (t: Tenancy = tenancy(), more: Record<string, unknown> = {}): unknown[] => [{ year: 2025, tenancies: [t], period: { key: '2025-01', from: '2025-01-01', to: '2025-12-31' }, ...more }]
const VALID = input()

test('Ein anderer Betrag ist nie eine benannte Abweichung', () => {
  const other: Outcome = { kind: 'value', text: '{"cents":2}', notFinite: false }
  assert.equal(namedDeviation(VALID, other, value), false)
  assert.equal(namedDeviation(input(tenancy({ start: '2025-13-01' })), other, value), false)
})

test('Unlesbarer Tag: gilt, wenn die Eingabe den genannten Wert an einem Zeitfeld trägt und er dort ungültig ist', () => {
  assert.equal(stricterOnUnreadableDay(input(tenancy({ start: '2025-13-01' })), noSuchDay('2025-13-01'), value), true)
  assert.equal(stricterOnUnreadableDay(input(tenancy({ start: 'Sommer' })), noDay('Sommer'), crash), true)
  assert.equal(stricterOnUnreadableDay(input(tenancy({ start: '' })), noDay(''), value), true)
  // Ein Monat, wo ein Tag stehen muss, und ein Tag, wo ein Monat stehen muss.
  assert.equal(stricterOnUnreadableDay(input(tenancy({ start: '2025-03' })), noDay('2025-03'), value), true)
  assert.equal(stricterOnUnreadableDay(input(tenancy({ baseRents: [{ from: '2024-01-15', monthlyCents: 1 }] })), noMonth('2024-01-15'), value), true)
  // Ein Pflichtfeld fehlt oder ist null.
  assert.equal(stricterOnUnreadableDay(input(tenancy({ baseRents: [{ monthlyCents: 1 }] })), noMonth('undefined'), value), true)
  assert.equal(stricterOnUnreadableDay([{ readings: [{ meterId: 'm', value: 1 }] }], noDay('undefined'), crash), true)
  assert.equal(stricterOnUnreadableDay([{ readings: [{ meterId: 'm', date: null, value: 1 }] }], noDay('null'), value), true)
  // Ein Feld, das leer sein darf, aber dastehen muss (Endbestand gemessen am): Fehlt es ganz, gilt „undefined“, steht es
  // auf null, ist die Eingabe gültig (Startwert 20, Abwandlung 210; Startwert 21, Abwandlung 1183 am Pflichtfeld).
  assert.equal(stricterOnUnreadableDay([{ chain: [{ quantity: 1 }] }], noDay('undefined'), crash), true)
  assert.equal(stricterOnUnreadableDay([{ chain: [{ quantity: 1, closingMeasuredOn: null }] }], noDay('null'), crash), false)
  assert.equal(stricterOnUnreadableDay([{ co2Refunds: [{ cents: 1 }] }], noDay('undefined'), crash), true)
  // Lehnte der Stand mit einem eigenen Satz ab, ist es keine dieser Abweichungen.
  assert.equal(stricterOnUnreadableDay(input(tenancy({ start: 'Sommer' })), noDay('Sommer'), refusal('Error', 'Beginnmonat 13 liegt nicht zwischen 1 und 12.')), false)
})

test('Form 1: „undefined“ gilt nicht, wenn in der Eingabe kein Pflichtfeld fehlt', () => {
  assert.equal(stricterOnUnreadableDay(VALID, noDay('undefined'), value), false)
  assert.equal(stricterOnUnreadableDay(VALID, noMonth('undefined'), value), false)
})

test('Form 2: Ein gültiger Monat an einem Monatsfeld ist kein krummer Tag', () => {
  // Die Staffel beginnt gültig im Januar 2024, die Hauswarttätigkeit gültig im Januar 2025.
  assert.equal(stricterOnUnreadableDay(VALID, noDay('2024-01'), value), false)
  assert.equal(stricterOnUnreadableDay(VALID, noDay('2025-01'), value), false)
  // Ein Feld, das in keiner Liste steht, gilt nicht.
  assert.equal(stricterOnUnreadableDay([{ irgendwo: [{ from: '2025-03' }] }], noDay('2025-03'), value), false)
})

test('Form 3: Ein offener Auszug (null) ist gültig; „null“ gilt nur an einem Pflichtfeld', () => {
  assert.equal(stricterOnUnreadableDay(VALID, noDay('null'), value), false)
  assert.equal(stricterOnUnreadableDay(input(tenancy({ start: null })), noDay('null'), value), true)
})

test('Ein leerer Text ist nur an einem Pflichtfeld ein Fehler der Eingabe; an einer freiwilligen Angabe heißt er „keine Angabe“', () => {
  assert.equal(stricterOnUnreadableDay(input(tenancy({ end: '' })), noDay(''), value), false, 'leerer Auszug: offen')
  assert.equal(stricterOnUnreadableDay([{ costItems: [{ id: 'c', serviceFrom: '', serviceTo: '' }] }], noDay(''), value), false, 'Leistungszeitraum')
  assert.equal(stricterOnUnreadableDay([{ meters: [{ id: 'm', installedOn: '' }] }], noDay(''), value), false, 'Einbau')
  assert.equal(stricterOnUnreadableDay([{ readings: [{ meterId: 'm', date: '', value: 1 }] }], noDay(''), value), true, 'Ablesung ohne Tag')
})

test('Ein Text, der kein Tag, Monat oder Jahr ist, gilt nur an einem Feld der Listen', () => {
  // Der Abschluss trägt einen Zeitstempel, die Quelle der ortsüblichen Miete einen Namen: beides gültig.
  assert.equal(stricterOnUnreadableDay([{ closedSettlements: [{ closedAt: '2028-09-01T10:00:00.000Z' }] }], noDay('2028-09-01T10:00:00.000Z'), value), false)
  assert.equal(stricterOnUnreadableDay([{ note: [{ basedOn: 'Mietspiegel' }] }], noDay('Mietspiegel'), value), false)
  assert.equal(stricterOnUnreadableDay([{ equipment: [{ id: 'e', removedOn: 'bald' }] }], noDay('bald'), value), false, 'Feld steht in keiner Liste')
  // An einem Tagesfeld und an einem Monatsfeld der Listen gilt er.
  assert.equal(stricterOnUnreadableDay(input(tenancy({ end: 'bald' })), noDay('bald'), value), true)
  assert.equal(stricterOnUnreadableDay(input(tenancy({ baseRents: [{ from: 'bald', monthlyCents: 1 }] })), noMonth('bald'), value), true)
})

test('Form 5: Ein überlaufender Tag (30.02.) zählt im Kern und ist kein krummer Tag', () => {
  assert.equal(stricterOnUnreadableDay(input(tenancy({ start: '2025-02-30' })), noSuchDay('2025-02-30'), value), false)
  assert.equal(stricterOnUnreadableDay(input(tenancy({ start: '2024-01-01' })), noDay('2024-01-01'), value), false)
  // Ein Tag 32 oder ein Monat 13 zählt nicht.
  assert.equal(stricterOnUnreadableDay(input(tenancy({ start: '2025-01-32' })), noSuchDay('2025-01-32'), value), true)
})

test('Ein Wert, den der Kern selbst gebildet hat, gilt nie', () => {
  assert.equal(stricterOnUnreadableDay(VALID, noSuchDay('2025-00-31'), value), false)
  assert.equal(stricterOnUnreadableDay(VALID, refusal('UnreadableDate', 'Kein Tag: NaN lässt sich nicht als Datum schreiben.'), value), false)
  assert.equal(stricterOnUnreadableDay(VALID, refusal('UnreadableDate', 'Kein Monat: -8 lässt sich nicht als Monat schreiben.'), noKey('00-1-05')), false)
})

test('Einzug fehlt: nur der Satz gegen einen Absturz, und nur zum Mietverhältnis ohne lesbaren Einzug', () => {
  const sentence = (name: string): Outcome => refusal('Error', `Beim Mietverhältnis „${name}“ (Wohnung „og“) fehlt der Einzug oder er ist kein Datum. Tragen Sie ihn in den Stammdaten ein; bis dahin lässt sich für dieses Objekt nichts berechnen.`)
  const args = (start: unknown): unknown[] => [{ tenancies: [{ id: 'a', tenantName: 'eigen', start: '2024-01-01' }, { id: 'b', tenantName: 'fremd', ...(start === undefined ? {} : { start }) }] }]
  for (const start of [undefined, null, '', '2025-03', '2025-13-01']) assert.equal(tenancyStartSentence(args(start), sentence('fremd'), crash), true, String(start))
  assert.equal(tenancyStartSentence(args(undefined), sentence('fremd'), noDay('undefined')), true)
  // Der Einzug des genannten Mietverhältnisses ist ein Tag, den der Kern zählt (auch der 30.02.): Der Satz wäre falsch.
  assert.equal(tenancyStartSentence(args('2025-03-01'), sentence('fremd'), crash), false)
  assert.equal(tenancyStartSentence(args('2025-02-30'), sentence('fremd'), crash), false)
  // Genannt ist ein Mietverhältnis, dessen Einzug stimmt, oder eines, das die Eingabe nicht kennt.
  assert.equal(tenancyStartSentence(args(undefined), sentence('eigen'), crash), false)
  assert.equal(tenancyStartSentence(args(undefined), sentence('niemand'), crash), false)
  // Der Stand rechnete oder lehnte mit einem eigenen Satz ab: Das bleibt eine Abweichung.
  assert.equal(namedDeviation(args(undefined), sentence('fremd'), value), false)
  assert.equal(namedDeviation(args(undefined), sentence('fremd'), refusal('Error', 'Beginnmonat 13 liegt nicht zwischen 1 und 12.')), false)
})

test('Zeitraumschlüssel: gilt nur, wenn die Eingabe den genannten Schlüssel trägt', () => {
  // Beide lehnen mit dem Satz ab, der Stand schreibt den Schlüssel anders.
  assert.equal(periodKeyRefusal(input(tenancy(), { year: 20260 }), noKey('20260-01'), noKey('20260-01')), true)
  assert.equal(periodKeyRefusal(input(tenancy(), { year: -1 }), noKey('00-1-01'), noKey('00-1-01')), true)
  assert.equal(periodKeyRefusal([{ period: { key: '2025-01' } }], noKey('undefined-01'), noKey('0NaN-NaN')), true)
  assert.equal(periodKeyRefusal([{ from: '0000-03-15', to: '0000-08-01' }], noKey('0000-03-15'), noKey('00-1-05')), true)
  assert.equal(periodKeyRefusal([{ date: '2025-1-5' }], noKey('2025-1-5'), noKey('0NaN-NaN')), true)
  // Die Steuerübersicht für das Jahr 1 fragt nach dem Vorjahr: Den Tag „0000-01-01“ bildet der Kern aus dem Jahr, das als
  // Zahl unter den Argumenten steht (Startwert 1340, Abwandlung 294). Ohne ein solches Jahr in der Eingabe gilt er nicht.
  assert.equal(periodKeyRefusal([{ properties: [] }, 'h', 1], noKey('0000-01-01'), noKey('00-1-02')), true)
  assert.equal(periodKeyRefusal([{ properties: [] }, 'h', 2025], noKey('0000-01-01'), noKey('00-1-02')), false)
  // Ein Jahr mit Nachkommastellen, mit dem der Stand noch rechnete.
  assert.equal(periodKeyRefusal(input(tenancy(), { year: 2025.5 }), noKey('2025.5-01'), value), true)
  // Dasselbe mit dem Jahr als Zahl unter den Argumenten, wo der Stand einen anderen Satz nannte (Startwert 20, Abwandlung 1697).
  assert.equal(periodKeyRefusal([{ properties: [] }, 'h', 2025.5], noKey('2025.5-01'), refusal('Error', 'Die Steuerübersicht rechnet im Kalenderjahr; dieser Schnappschuss trägt einen anderen Zeitraum.')), true)
  // Form 4: Ein Schlüssel mit Nachkommastellen, den die Eingabe nicht trägt, hat der Kern selbst gebildet.
  assert.equal(periodKeyRefusal(VALID, noKey('1012.5-01'), value), false)
  // Ein gültiger Schlüssel der Eingabe wird abgelehnt: keine benannte Abweichung, auch wenn der Stand ebenfalls ablehnt.
  assert.equal(periodKeyRefusal(VALID, noKey('2025-01'), value), false)
  assert.equal(periodKeyRefusal(VALID, noKey('2025-01'), noKey('00-1-01')), false)
  // Ein ungültiges Jahr, mit dem der Stand rechnete, ohne Nachkommastellen: Abweichung.
  assert.equal(periodKeyRefusal(input(tenancy(), { year: 20260 }), noKey('20260-01'), value), false)
})

test('Zwei unzulässige Angaben zugleich: Jeder der beiden Sätze gilt, aber nur, wenn die Eingabe beide Fehler trägt', () => {
  // Jahr 99999 und ein Monat, wo ein Tag stehen muss (Startwert 4711, Abwandlung 49909).
  const both = input(tenancy({ start: '2025-01' }), { year: 99999 })
  assert.equal(twoRefusals(both, noDay('2025-01'), noKey('99999-01')), true)
  assert.equal(twoRefusals(both, noKey('99999-01'), noDay('2025-01')), true)
  assert.equal(namedDeviation(both, noDay('2025-01'), noKey('99999-01')), true)
  // Nur einer der beiden Fehler in der Eingabe.
  assert.equal(twoRefusals(input(tenancy({ start: '2025-01' })), noDay('2025-01'), noKey('99999-01')), false)
  assert.equal(twoRefusals(input(tenancy(), { year: 99999 }), noDay('2025-01'), noKey('99999-01')), false)
  // Ein Ergebnis auf einer Seite, oder zwei andere Sätze.
  assert.equal(twoRefusals(both, noDay('2025-01'), value), false)
  assert.equal(twoRefusals(both, refusal('Error', 'x'), noKey('99999-01')), false)
})
