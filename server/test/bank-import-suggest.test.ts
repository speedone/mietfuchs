// Vorschlag zu einer Rückfrage beim Einlesen (#188, Nachtrag 13.11.): Name und Betrag passen zu genau einem
// Mietverhältnis.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nameTokens, purposeNamesNumber, suggestForQuestion, type SuggestTenancy } from '../src/bank/importSuggest.ts'
import type { BankImportQuestion } from '../../shared/types.ts'

type EntryQuestion = Extract<BankImportQuestion, { type: 'entry' }>

const question = (o: Partial<EntryQuestion> = {}): EntryQuestion => ({
  type: 'entry', key: 'k', bookingDate: '2026-01-02', amountCents: 128000, counterpartyName: 'Familie Yilmaz', counterpartyIban: 'DE00', purpose: 'Miete', ...o,
})
const TENANCIES: SuggestTenancy[] = [
  { id: 'y', tenantName: 'Familie Yilmaz', start: '2016-02-01', end: null },
  { id: 'a', tenantName: 'Anna Becker', start: '2019-04-01', end: null },
  { id: 'j', tenantName: 'Jonas Hartmann', start: '2021-09-01', end: '2025-06-30' },
]
const SOLL: Record<string, number> = { 'y|2026-01': 128000, 'a|2025-12': 93000, 'a|2026-01': 93000, 'j|2026-01': 74000 }
const soll = (id: string, month: string) => SOLL[`${id}|${month}`] ?? null

test('Vorschlag: Name und Betrag passen zu genau einem Mietverhältnis', () => {
  assert.deepEqual(suggestForQuestion(question(), TENANCIES, soll), { tenancyId: 'y', reason: 'Name und Betrag passen zu Familie Yilmaz.' })
})

test('Vorschlag: Reihenfolge der Namen, Komma, Umlaute in Umschrift und Anrede ändern nichts', () => {
  assert.deepEqual(nameTokens('Familie Yılmaz'), nameTokens('YILMAZ'))
  assert.equal(suggestForQuestion(question({ counterpartyName: 'BECKER, ANNA', amountCents: 93000 }), TENANCIES, soll)?.tenancyId, 'a')
  assert.deepEqual(nameTokens('Jürgen Müller-Weiß'), nameTokens('Juergen Mueller Weiss'))
  assert.equal(suggestForQuestion(question({ counterpartyName: 'Herrn Dr. Anna Becker', amountCents: 93000 }), TENANCIES, soll)?.tenancyId, 'a')
})

test('Vorschlag: kein Vorschlag bei anderem Betrag, fremdem Namen, nur Vornamen oder ohne Namen', () => {
  assert.equal(suggestForQuestion(question({ amountCents: 100000 }), TENANCIES, soll), null)
  assert.equal(suggestForQuestion(question({ counterpartyName: 'Arbeitgeber AG' }), TENANCIES, soll), null)
  assert.equal(suggestForQuestion(question({ counterpartyName: 'Anna Schmidt', amountCents: 93000 }), TENANCIES, soll), null)
  assert.equal(suggestForQuestion(question({ counterpartyName: null }), TENANCIES, soll), null)
})

test('Vorschlag: zwei Mietverhältnisse mit passendem Namen und Betrag ergeben keinen', () => {
  const twice: SuggestTenancy[] = [...TENANCIES, { id: 'y2', tenantName: 'Yilmaz', start: '2020-01-01', end: null }]
  const sollTwice = (id: string, month: string) => (id === 'y2' ? 128000 : soll(id, month))
  assert.equal(suggestForQuestion(question(), twice, sollTwice), null)
})

test('Vorschlag: ein beendetes Mietverhältnis zählt nur bis drei Monate nach dem Ende', () => {
  const late = question({ counterpartyName: 'Jonas Hartmann', amountCents: 74000 })
  assert.equal(suggestForQuestion(late, TENANCIES, soll), null)
  assert.equal(suggestForQuestion({ ...late, bookingDate: '2025-07-15' }, TENANCIES, (id, m) => (id === 'j' && m === '2025-06' ? 74000 : null))?.tenancyId, 'j')
})

test('Vorschlag: die Miete des Vormonats oder des Folgemonats passt auch', () => {
  // Am 30.12. für Januar, am 5.1. für Dezember
  const nextOnly = (id: string, m: string) => (id === 'y' && m === '2026-01' ? 128000 : null)
  assert.equal(suggestForQuestion(question({ bookingDate: '2025-12-30' }), TENANCIES, nextOnly)?.tenancyId, 'y')
  const prevOnly = (id: string, m: string) => (id === 'y' && m === '2025-12' ? 128000 : null)
  assert.equal(suggestForQuestion(question({ bookingDate: '2026-01-05' }), TENANCIES, prevOnly)?.tenancyId, 'y')
})

test('Vorschlag: ein Ausgang bekommt keinen', () => {
  assert.equal(suggestForQuestion(question({ amountCents: -128000 }), TENANCIES, soll), null)
})

// #1085: Mieternummer im Verwendungszweck. Ein Eingang von unbekannter IBAN, dessen Zweck die Nummer genau eines
// Mietverhältnisses nennt, bekommt dieses vorgeschlagen, auch ohne passenden Namen oder Betrag.
const NUMBERED: SuggestTenancy[] = [
  { id: 'y', tenantName: 'Familie Yilmaz', start: '2016-02-01', end: null, tenantNumber: 'W-4711' },
  { id: 'a', tenantName: 'Anna Becker', start: '2019-04-01', end: null, tenantNumber: '4712' },
  { id: 'j', tenantName: 'Jonas Hartmann', start: '2021-09-01', end: '2025-06-30', tenantNumber: '4713' },
  { id: 'k', tenantName: 'Karl Klein', start: '2020-01-01', end: null, tenantNumber: '12' },
  { id: 'z', tenantName: 'Zora Jahr', start: '2020-01-01', end: null, tenantNumber: '2025' },
]
const stranger = (purpose: string, o: Partial<EntryQuestion> = {}) => question({ counterpartyName: 'Hans Zahler', amountCents: 55555, purpose, ...o })

test('Mieternummer: genau eine Nummer im Zweck schlägt ihr Mietverhältnis vor, mit der Nummer als Grund', () => {
  assert.deepEqual(suggestForQuestion(stranger('Miete Januar Mieternummer W-4711'), NUMBERED, soll),
    { tenancyId: 'y', reason: 'Mieternummer W-4711 im Verwendungszweck passt zu Familie Yilmaz.' })
  assert.equal(suggestForQuestion(stranger('4712 Miete'), NUMBERED, soll)?.tenancyId, 'a')
  // Groß und Klein wie im Hinweis am Feld (client/src/tenantNumber.ts)
  assert.equal(suggestForQuestion(stranger('miete w-4711'), NUMBERED, soll)?.tenancyId, 'y')
})

test('Mieternummer: ohne Nummern bleibt alles wie bisher', () => {
  assert.equal(suggestForQuestion(stranger('Miete 4711'), TENANCIES, soll), null)
  assert.deepEqual(suggestForQuestion(question({ purpose: 'Miete W-4711' }), TENANCIES, soll), { tenancyId: 'y', reason: 'Name und Betrag passen zu Familie Yilmaz.' })
  const blank: SuggestTenancy[] = TENANCIES.map((t) => ({ ...t, tenantNumber: '  ' }))
  assert.equal(suggestForQuestion(stranger('Miete'), blank, soll), null)
})

test('Mieternummer: dieselbe Nummer an zwei Mietverhältnissen (auch in einem anderen Objekt) ergibt keinen Vorschlag aus der Nummer', () => {
  const twice: SuggestTenancy[] = [...NUMBERED, { id: 'y2', tenantName: 'Neue Mieterin', start: '2024-01-01', end: null, tenantNumber: 'w-4711 ' }]
  assert.equal(suggestForQuestion(stranger('Miete W-4711'), twice, soll), null)
  // Name und Betrag gelten dann weiter.
  assert.equal(suggestForQuestion(question({ purpose: 'Miete W-4711' }), twice, soll)?.tenancyId, 'y')
})

// Integrationsdurchsicht 0.27.0, K6: „M 17“ und „M  17“ sind dieselbe Nummer, wie bei der Suche im Zweck (mehrfacher
// Leerraum zählt wie einer). Sonst galten sie als zwei verschiedene, und auch Name und Betrag schlugen nichts mehr vor.
test('Mieternummer: dieselbe Nummer mit verschieden viel Leerraum gilt als dieselbe', () => {
  const spaced: SuggestTenancy[] = [...TENANCIES, { id: 'm1', tenantName: 'Mia Eins', start: '2020-01-01', end: null, tenantNumber: 'M 17' },
    { id: 'm2', tenantName: 'Max Zwei', start: '2020-01-01', end: null, tenantNumber: 'M  17' }]
  assert.equal(suggestForQuestion(stranger('Miete M 17'), spaced, soll), null, 'die Nummer sagt nichts')
  assert.deepEqual(suggestForQuestion(question({ purpose: 'Miete M 17' }), spaced, soll), { tenancyId: 'y', reason: 'Name und Betrag passen zu Familie Yilmaz.' })
})

test('Mieternummer: nennt der Zweck die Nummern zweier Mietverhältnisse, kein Vorschlag', () => {
  assert.equal(suggestForQuestion(stranger('Miete W-4711 und 4712'), NUMBERED, soll), null)
})

test('Mieternummer: widersprechen Nummer und Name samt Betrag einander, kein Vorschlag', () => {
  // Name und Betrag zeigen auf Familie Yilmaz, die Nummer auf Anna Becker.
  assert.equal(suggestForQuestion(question({ purpose: 'Miete 4712' }), NUMBERED, soll), null)
  // Zeigen beide auf dasselbe, nennt der Grund die Nummer.
  assert.deepEqual(suggestForQuestion(question({ purpose: 'Miete W-4711' }), NUMBERED, soll),
    { tenancyId: 'y', reason: 'Mieternummer W-4711 im Verwendungszweck passt zu Familie Yilmaz.' })
})

test('Mieternummer: ein längst beendetes oder noch nicht begonnenes Mietverhältnis wird nicht vorgeschlagen', () => {
  assert.equal(suggestForQuestion(stranger('Miete 4713'), NUMBERED, soll), null)
  assert.equal(suggestForQuestion(stranger('Miete 4713', { bookingDate: '2025-07-15' }), NUMBERED, soll)?.tenancyId, 'j')
  const later: SuggestTenancy[] = [{ id: 'n', tenantName: 'Nora Neu', start: '2026-06-01', end: null, tenantNumber: '4714' }]
  assert.equal(suggestForQuestion(stranger('Miete 4714'), later, soll), null)
})

test('Mieternummer: ein Ausgang bekommt keinen Vorschlag', () => {
  assert.equal(suggestForQuestion(stranger('Rückzahlung 4712', { amountCents: -1000 }), NUMBERED, soll), null)
})

test('Mieternummer: eine kürzere Nummer innerhalb einer längeren zählt nicht', () => {
  const nested: SuggestTenancy[] = [
    { id: 'm', tenantName: 'Mia Lang', start: '2020-01-01', end: null, tenantNumber: 'M-170' },
    { id: 'n', tenantName: 'Nils Kurz', start: '2020-01-01', end: null, tenantNumber: '170' },
  ]
  assert.equal(suggestForQuestion(stranger('Miete M-170'), nested, soll)?.tenancyId, 'm')
  assert.equal(suggestForQuestion(stranger('Miete 170'), nested, soll)?.tenancyId, 'n')
})

test('Mieternummer: als ganzes Wort, nie in IBAN, Datum, Betrag oder einer längeren Zahl', () => {
  const cases: [string, string, boolean][] = [
    ['Miete 4712', '4712', true],
    ['4712', '4712', true],
    ['Miete,4712;Januar', '4712', true],
    ['Mieter-Nr. 4712', '4712', true],
    ['Nr.4712', '4712', true],
    ['(4712)', '4712', true],
    ['EREF+4712 SVWZ+Miete', '4712', true],
    ['Miete 47123', '4712', false],
    ['Miete 14712', '4712', false],
    ['Miete A4712', '4712', false],
    ['Miete 4712B', '4712', false],
    ['Miete 4712-2', '4712', false],
    ['Miete 3-4712', '4712', false],
    ['IBAN DE89370400440532013000', '0532', false],
    ['IBAN DE89 3704 0044 0532 0130 00', '0532', false],
    ['IBAN+DE89 3704 0044 0532 0130 00 Miete', '3704', false],
    ['IBAN NO93 8601 1117 947', '1117', false],
    ['Whg MN12 4711 2025', '4711', true],
    ['iban de89 3704 0044 0532 0130 00', '0532', false],
    ['IBANDE89 3704 0044 0532 0130 00', '0532', false],
    ['MIETE NR12 4712 2025 JANUAR', '4712', false],
    ['Betrag 1.234,56', '234', false],
    ['Betrag 4712,00', '4712', false],
    ['850 EUR', '850', false],
    ['850EUR', '850', false],
    ['EUR 850', '850', false],
    ['850 €', '850', false],
    ['850,- Euro', '850', false],
    ['vom 01.12.2026', '12', false],
    ['vom 2026-12-01', '12', false],
    ['um 12:30', '12', false],
    ['Miete 12/2026', '12', false],
    ['Miete 12.2026', '12', false],
    // Ein- und zweistellige Nummern und solche, die wie ein Jahr aussehen, nur direkt hinter dem Wort der Mieternummer.
    ['Miete 12', '12', false],
    ['Whg Nr 12', '12', false],
    ['2 Personen', '2', false],
    ['Mieternummer 12', '12', true],
    ['Mieter-Nr.: 12', '12', true],
    ['MNr. 12 Miete', '12', true],
    ['Kd.-Nr. 12', '12', true],
    ['Zimmer Nr 12', '12', false],
    ['Vermieter-Nr. 12', '12', false],
    ['Miete Dezember 2025', '2025', false],
    ['Mieternr 2025', '2025', true],
    ['Mieternummer: 12.2026', '12', false],
    // Mit Buchstaben oder ab drei Ziffern reicht das ganze Wort.
    ['Miete Whg EG', 'EG', false],
    ['Haus A Whg 3', 'A', false],
    ['Mieternummer EG', 'EG', true],
    ['Miete Haus West', 'WEST', false],
    ['Mieternr. West', 'WEST', true],
    ['Miete A12', 'A12', true],
    ['Miete 007', '007', true],
    ['Miete W 12', 'W 12', true],
    ['Miete W  12', 'W 12', true],
  ]
  for (const [purpose, number, expected] of cases) assert.equal(purposeNamesNumber(purpose, number), expected, `${number} in „${purpose}“`)
})

test('Mieternummer: kurze Nummern ohne das Wort davor schlagen nichts vor', () => {
  assert.equal(suggestForQuestion(stranger('Miete 12'), NUMBERED, soll), null)
  assert.equal(suggestForQuestion(stranger('Mieternummer 12'), NUMBERED, soll)?.tenancyId, 'k')
  assert.equal(suggestForQuestion(stranger('Miete Dezember 2025'), NUMBERED, soll), null)
})

test('Mieternummer: geht die Nummer beim Mieterwechsel mit, zählt das längst beendete Mietverhältnis nicht als doppelt', () => {
  const moved: SuggestTenancy[] = [
    { id: 'alt', tenantName: 'Alte Mieterin', start: '2015-01-01', end: '2024-12-31', tenantNumber: 'W-4711' },
    { id: 'neu', tenantName: 'Neuer Mieter', start: '2025-01-01', end: null, tenantNumber: 'w-4711' },
  ]
  assert.equal(suggestForQuestion(stranger('Miete W-4711'), moved, soll)?.tenancyId, 'neu')
  // Kurz nach dem Wechsel laufen beide noch im Zeitfenster: kein Vorschlag aus der Nummer.
  assert.equal(suggestForQuestion(stranger('Miete W-4711', { bookingDate: '2025-02-03' }), moved, soll), null)
})

// Nachzug zu #1374: Ein Mietverhältnis, dessen Objekt sich nicht rechnen lässt (unlesbarer Einzug), hat kein Soll und fiele
// deshalb still aus der Suche; das andere mit demselben Namen stünde als eindeutig da. Passt ein gesperrtes nach Name oder
// Nummer, bleibt die Frage leer. (Nach IBAN fragt die Vorschau gar nicht erst, Regel 1 oben in importSuggest.ts.)
test('#1374: passt ein gesperrtes Mietverhältnis nach Name oder Nummer, belegt die Rückfrage kein anderes vor', () => {
  const twice: SuggestTenancy[] = [
    { id: 'h1', tenantName: 'Erika Schmidt', start: '2025-01-01', end: null },
    { id: 'h2', tenantName: 'Erika Schmidt', start: '2025-13-01', end: null, tenantNumber: 'W-4711' },
    { id: 'x', tenantName: 'Anna Becker', start: '2025-01-01', end: null, tenantNumber: 'W-9' },
  ]
  const rent = (id: string) => (id === 'h2' ? null : 85000)
  const q = question({ bookingDate: '2025-06-03', amountCents: 85000, counterpartyName: 'Erika Schmidt' })
  const blocked = new Set(['h2'])
  // Ohne die Sperre (beide lesbar, gleiche Miete) ist es ohnehin mehrdeutig; mit ihr darf Haus 1 nicht eindeutig werden
  assert.equal(suggestForQuestion(q, twice, rent, blocked), null)
  // Die Nummer des gesperrten im Zweck: weder dieses noch eines nach Name und Betrag
  assert.equal(suggestForQuestion({ ...q, counterpartyName: 'Sozialamt', purpose: 'Miete W-4711' }, twice, rent, blocked), null)
  assert.equal(suggestForQuestion({ ...q, counterpartyName: 'Anna Becker', purpose: 'Miete W-4711' }, twice, rent, blocked), null)
  // Wer zu keinem gesperrten passt, bekommt seinen Vorschlag weiter
  assert.equal(suggestForQuestion({ ...q, counterpartyName: 'Anna Becker' }, twice, rent, blocked)?.tenancyId, 'x')
  assert.equal(suggestForQuestion({ ...q, counterpartyName: 'Sozialamt', purpose: 'Miete W-9' }, twice, rent, blocked)?.tenancyId, 'x')
})
