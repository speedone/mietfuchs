// Das Anschreiben zur Abrechnung (#415): Platzhalter prüfen und einsetzen, Bausteine wählen, und dass
// die Vorgaben die Sätze wortgleich drucken, die bis #415 fest unter der Aufstellung standen.
import test from 'node:test'
import { secondPrepaymentLabel } from '../../shared/heatingModel.ts'
import { euro } from '../../shared/costItem.ts'
import { planOffsets } from '../src/letterOffset.ts'
import assert from 'node:assert/strict'
import {
  adjustedCents, adjustmentHint, buildLetter, chooseLetterBlocks, DEFAULT_LETTER_TEXTS, LETTER_BLOCK_IDS, LETTER_FIELDS, mergeLetterTexts, parseLetterAdjustment,
  exceedsOnePage, lettersOf, tenantAccountText, ASK_ACCOUNT, prepaymentBeforeAt, parseLetterTexts, sameAmountHint, printsLetter, renderLetterText, resolveTemplate, SAMPLE_LETTER_VALUES, statementBlocks, suggestionBasis, creditTextUnused, backPaymentTextUnused, templateProblems, withLaterFields, type LetterFacts,
} from '../../shared/letter.ts'
import type { LetterAdjustment, LetterBlock, Property, Settings, Tenancy } from '../../shared/types.ts'
import { calendarYearPeriod, periodKey, settlementPeriod } from '../../shared/period.ts'

const facts = (over: Partial<LetterFacts> = {}): LetterFacts => ({
  tenantName: 'Erika Mustermann',
  unitName: 'EG links',
  propertyName: 'Lindenweg 12',
  title: 'Nebenkostenabrechnung 2025',
  periodStart: '2025-01-01',
  periodEnd: '2025-12-31',
  totalShareCents: 124000,
  prepaymentCents: 120000,
  balanceCents: -4000,
  paymentDeadlineDays: 30,
  iban: 'DE02120300000000202051',
  landlordName: 'Max Vermieter',
  prepaymentKind: 'monatliche Nebenkostenvorauszahlung',
  prepaymentBeforeCents: 10000,
  basis: 'ein Zwölftel Ihrer Jahreskosten, gerundet',
  ...over,
})
// Beträge formatiert Intl mit geschütztem Leerzeichen vor dem €; verglichen wird der Wortlaut.
const plain = (s: string | null | undefined): string => (s ?? '').replace(/\u00a0/g, ' ')
const suggestion: LetterAdjustment = { mode: 'suggestion', cents: null }
const letter = (over: Partial<LetterFacts> = {}, adjustment: LetterAdjustment = suggestion, suggestedCents = 10500) =>
  buildLetter({ texts: DEFAULT_LETTER_TEXTS, facts: facts(over), adjustment, suggestedCents, from: '2027-01' })

test('ein unbekannter Platzhalter ist eine Meldung, nie ein leerer Text', () => {
  assert.deepEqual(templateProblems('intro', 'Guten Tag {Nam}'), ['Den Platzhalter {Nam} gibt es nicht. Wählen Sie einen aus der Liste unter dem Feld.'])
  assert.deepEqual(templateProblems('intro', 'Guten Tag {Name}'), [])
  // Der neue Betrag gibt es nur, wo eine Anpassung angekündigt wird.
  assert.match(templateProblems('intro', '{VorauszahlungNeu}')[0] ?? '', /im Baustein „Einleitung“ nicht/)
  assert.deepEqual(templateProblems('adjustCustom', '{VorauszahlungNeu}'), [])
  assert.match(templateProblems('intro', 'Kosten { 12')[0] ?? '', /Geschweifte Klammern/)
  // Unbekannt bleibt beim Einsetzen stehen, statt still zu verschwinden.
  assert.equal(resolveTemplate('Hallo {Nam}', { Name: 'X' }), 'Hallo {Nam}')
})

test('jede Vorgabe enthält nur bekannte Platzhalter, und jeder Platzhalter hat ein Beispiel', () => {
  for (const b of LETTER_BLOCK_IDS) assert.deepEqual(templateProblems(b, DEFAULT_LETTER_TEXTS[b]), [], b)
  for (const f of LETTER_FIELDS) assert.notEqual(f.example, '', f.id)
})

test('die Vorgaben drucken die bisherigen Sätze wortgleich', () => {
  const back = letter()
  assert.equal(plain(back.texts.backPayment),
    'Es ergibt sich eine Nachzahlung von 40,00 €. Bitte überweisen Sie den Betrag innerhalb von 30 Tagen nach Zugang dieser Abrechnung auf das Konto DE02 1203 0000 0000 2020 51 (Max Vermieter).')
  // Ohne IBAN entfiel der Teil mit dem Konto, ohne Vermieter der Name in Klammern.
  assert.equal(plain(letter({ iban: '' }).texts.backPayment),
    'Es ergibt sich eine Nachzahlung von 40,00 €. Bitte überweisen Sie den Betrag innerhalb von 30 Tagen nach Zugang dieser Abrechnung.')
  assert.equal(plain(letter({ landlordName: '' }).texts.backPayment),
    'Es ergibt sich eine Nachzahlung von 40,00 €. Bitte überweisen Sie den Betrag innerhalb von 30 Tagen nach Zugang dieser Abrechnung auf das Konto DE02 1203 0000 0000 2020 51.')
  // Ohne Zahlungsfrist galten 30 Tage.
  assert.match(plain(letter({ paymentDeadlineDays: 0 }).texts.backPayment), /innerhalb von 30 Tagen/)
  assert.match(plain(letter({ paymentDeadlineDays: 14 }).texts.backPayment), /innerhalb von 14 Tagen/)
  assert.equal(plain(letter({ balanceCents: 2550 }).texts.credit),
    'Es ergibt sich ein Guthaben von 25,50 €. Der Betrag wird Ihnen erstattet bzw. mit der nächsten Mietzahlung verrechnet.')
  assert.equal(plain(back.texts.adjustSuggestion),
    'Auf Basis dieser Abrechnung wird die monatliche Nebenkostenvorauszahlung gemäß § 560 Abs. 4 BGB ab Januar 2027 auf 105,00 € angepasst (ein Zwölftel Ihrer Jahreskosten, gerundet).')
  assert.equal(plain(back.texts.receipts), 'Die zugrunde liegenden Belege können nach Terminvereinbarung eingesehen werden.')
  assert.equal(plain(renderLetterText(back.texts.attachments, { date: '2026-03-15', attachments: 3 })), 'Kopien der zugrunde liegenden Belege sind als Anlage beigefügt (3 Belege).')
  assert.equal(plain(renderLetterText(back.texts.attachments, { date: '2026-03-15', attachments: 1 })), 'Kopien der zugrunde liegenden Belege sind als Anlage beigefügt (1 Beleg).')
})

test('Mietfuchs wählt die Bausteine nach dem Ergebnis und der Anpassung', () => {
  const back = letter()
  assert.deepEqual(chooseLetterBlocks(back, -4000, 0), ['subject', 'salutation', 'intro', 'backPayment', 'adjustSuggestion', 'receipts', 'closing', 'greeting', 'signature'])
  assert.deepEqual(chooseLetterBlocks(letter({ balanceCents: 1 }), 1, 2).filter((b) => ['credit', 'backPayment', 'balanced', 'receipts', 'attachments'].includes(b)), ['credit', 'attachments'])
  assert.ok(chooseLetterBlocks(letter({ balanceCents: 0 }), 0, 0).includes('balanced'))
  // Keine Anpassung, ein Vorschlag von 0 € (wie bisher nicht angekündigt) und ein eigener Betrag.
  assert.ok(!chooseLetterBlocks(letter({}, { mode: 'none', cents: null }), -4000, 0).some((b) => b.startsWith('adjust')))
  assert.ok(!chooseLetterBlocks(letter({}, suggestion, 0), -4000, 0).some((b) => b.startsWith('adjust')))
  const custom = letter({}, { mode: 'custom', cents: 12000 })
  assert.ok(chooseLetterBlocks(custom, -4000, 0).includes('adjustCustom'))
  assert.match(plain(custom.texts.adjustCustom), /auf 120,00 € angepasst\.$/)
  // Ein leerer Baustein erscheint nicht.
  const noClosing = buildLetter({ texts: mergeLetterTexts({ closing: '' }), facts: facts(), adjustment: suggestion, suggestedCents: 10500, from: '2027-01' })
  assert.ok(!chooseLetterBlocks(noClosing, -4000, 0).includes('closing'))
})

test('Ebenen: die oberste, die einen Baustein führt, gilt', () => {
  const merged = mergeLetterTexts({ greeting: 'Viele Grüße' }, null, { greeting: 'Herzliche Grüße', closing: 'Danke.' })
  assert.equal(merged.greeting, 'Herzliche Grüße')
  assert.equal(merged.closing, 'Danke.')
  assert.equal(merged.salutation, DEFAULT_LETTER_TEXTS.salutation)
})

test('Datum und Zahl der Belege bleiben für den Druck stehen', () => {
  const l = buildLetter({ texts: mergeLetterTexts({ intro: 'Stand {Datum}, {Name}' }), facts: facts(), adjustment: suggestion, suggestedCents: 10500, from: '2027-01' })
  assert.equal(l.texts.intro, 'Stand {Datum}, Erika Mustermann')
  assert.equal(plain(renderLetterText(l.texts.intro, { date: '2026-03-15', attachments: 0 })), 'Stand 15.03.2026, Erika Mustermann')
})

test('Anpassung: neuer Betrag und Hinweis über dem Vorschlag', () => {
  assert.equal(adjustedCents({ mode: 'none', cents: null }, 10500), null)
  assert.equal(adjustedCents(suggestion, 10500), 10500)
  assert.equal(adjustedCents({ mode: 'custom', cents: 9000 }, 10500), 9000)
  assert.equal(adjustmentHint('custom', 9000, 10500), null)
  assert.match(plain(adjustmentHint('custom', 12000, 10500)), /über dem Vorschlag von 105,00 €.*§ 560 Abs\. 4 BGB.*angemessene Höhe/)
})

test('Rümpfe werden geprüft', () => {
  assert.deepEqual(parseLetterTexts({ greeting: 'Gruß\r\n', closing: null }), { texts: { greeting: 'Gruß', closing: null } })
  assert.match(String(Reflect.get(parseLetterTexts({ foo: 'x' }), 'error')), /Baustein „foo“/)
  assert.match(String(Reflect.get(parseLetterTexts({ intro: '{Nam}' }), 'error')), /Einleitung.*\{Nam\}/)
  assert.deepEqual(parseLetterAdjustment({ mode: 'custom', cents: 12000 }), { mode: 'custom', cents: 12000, from: null })
  assert.deepEqual(parseLetterAdjustment({ mode: 'suggestion', cents: 5 }), { mode: 'suggestion', cents: null, from: null })
  assert.ok('error' in (parseLetterAdjustment({ mode: 'custom', cents: -1 }) ?? {}))
  assert.equal(parseLetterAdjustment(null), null)
})

// Durchsicht zu #421
test('K2: ein Wert mit geschweiften Klammern wird nie als Platzhalter gelesen, auch nicht beim Druck', () => {
  const l = letter({ tenantName: 'Max {Datum} {Nam}' })
  assert.equal(renderLetterText(l.texts.salutation, { date: '2026-03-15', attachments: 0 }), 'Guten Tag Max {Datum} {Nam},')
})

test('K4: ohne Vorschlag kein Hinweis „über dem Vorschlag“', () => {
  assert.equal(adjustmentHint('custom', 12000, 0), null)
})

test('S2: Absender, Rücksendeangabe und Anschrift stehen im Anschreiben und frieren mit ein', () => {
  const out = lettersOf({
    statements: [{ tenancyId: 't1', unitId: 'u1', tenantName: 'Erika', unitName: 'EG', persons: 1, days: 365, personDays: 365, periodStart: '2025-01-01', periodEnd: '2025-12-31', rows: [], totalShareCents: 1, total35aCents: 0, prepaymentCents: 0, prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: -1 }],
    period: settlementPeriod(calendarYearPeriod(2025)),
    daysInYear: 365,
  }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: { id: 'p', name: 'Haus', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null },
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  })
  const l = out.t1
  if (!l) return assert.fail('kein Anschreiben')
  assert.deepEqual(l.sender, { name: 'Max', returnLine: 'Max · Haus · Lindenweg 12, 12345 Musterstadt', address: '', contact: '', footer: 'Max' })
  // Die Lage der Wohnung gehört in Betreff und Kopf der Abrechnung, nicht in die postalische Anschrift (#415, Druck).
  assert.deepEqual(l.recipient, ['Erika', 'Lindenweg 12', '12345 Musterstadt'])
})

// Einander ausschließende Bausteine (#691 Guthaben laufend und nach dem Auszug, #945 Nachzahlung per Überweisung und per
// Lastschrift): Nie stehen zwei aus einer Gruppe im Brief; gezählt wird je Gruppe der längere.
const EXCLUSIVE: readonly (readonly LetterBlock[])[] = [['credit', 'creditMovedOut', 'creditOffset'], ['backPayment', 'backPaymentDebit']]
function allDefaultsExceed(texts: Record<LetterBlock, string>): boolean {
  const grouped = EXCLUSIVE.flat()
  const rest = LETTER_BLOCK_IDS.filter((b) => !grouped.includes(b)).map((b) => texts[b])
  const longest = EXCLUSIVE.map((g) => g.map((b) => texts[b]).reduce((x, y) => (y.length > x.length ? y : x)))
  return exceedsOnePage([...rest, ...longest])
}
test('S3: ein Anschreiben, das nicht auf eine Seite passt, wird erkannt', () => {
  // Alle Vorgaben zusammen, obwohl Guthaben, Nachzahlung und Ausgleich einander ausschließen.
  assert.equal(allDefaultsExceed(DEFAULT_LETTER_TEXTS), false)
  // Jede Fassung einer Gruppe passt auch einzeln
  for (const credit of EXCLUSIVE[0] ?? []) for (const back of EXCLUSIVE[1] ?? []) {
    const grouped = EXCLUSIVE.flat()
    const texts = [...LETTER_BLOCK_IDS.filter((b) => !grouped.includes(b)).map((b) => DEFAULT_LETTER_TEXTS[b]), DEFAULT_LETTER_TEXTS[credit], DEFAULT_LETTER_TEXTS[back]]
    assert.equal(exceedsOnePage(texts), false, `${credit} mit ${back}`)
  }
  // Der Wächter sieht jede Fassung: Ein verlängerter Satz zur Nachzahlung per Überweisung macht ihn rot (#945, Durchsicht).
  for (const b of EXCLUSIVE.flat()) {
    assert.equal(allDefaultsExceed({ ...DEFAULT_LETTER_TEXTS, [b]: `${DEFAULT_LETTER_TEXTS[b]} ${'Wort '.repeat(80)}` }), true, b)
  }
  assert.equal(exceedsOnePage([...Object.values(DEFAULT_LETTER_TEXTS), 'Wort '.repeat(700)]), true)
  assert.equal(exceedsOnePage(Array.from({ length: 30 }, () => 'Kurzer Absatz.')), true)
})

// ---------- Teil 2 von #415 ----------

test('Teil 2: {Anrede} nimmt die Anrede des Mietverhältnisses, sonst „Guten Tag {Name},“', () => {
  assert.equal(DEFAULT_LETTER_TEXTS.salutation, '{Anrede}')
  assert.deepEqual(templateProblems('salutation', '{Anrede}'), [])
  assert.equal(letter().texts.salutation, 'Guten Tag Erika Mustermann,')
  assert.equal(letter({ salutation: 'Sehr geehrte Frau Mustermann' }).texts.salutation, 'Sehr geehrte Frau Mustermann,')
  // Ein eigenes Satzzeichen am Ende bleibt; Leerzeichen zählen nicht als Anrede.
  assert.equal(letter({ salutation: 'Liebe Erika!' }).texts.salutation, 'Liebe Erika!')
  assert.equal(letter({ salutation: 'Hallo Erika,' }).texts.salutation, 'Hallo Erika,')
  assert.equal(letter({ salutation: '   ' }).texts.salutation, 'Guten Tag Erika Mustermann,')
})

const oneStatement = {
  statements: [{ tenancyId: 't1', unitId: 'u1', tenantName: 'Erika', unitName: 'EG', persons: 1, days: 365, personDays: 365, periodStart: '2025-01-01', periodEnd: '2025-12-31', rows: [], totalShareCents: 1, total35aCents: 0, prepaymentCents: 0, prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: -1 }],
  period: settlementPeriod(calendarYearPeriod(2025)),
  daysInYear: 365,
}
const house: Property = { id: 'p', name: 'Haus', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }

test('Druck: Anschrift und Wohnfläche der Wohnung stehen im Anschreiben und frieren mit ein', () => {
  const src = (units?: { id: string, areaM2: number }[]) => lettersOf(oneStatement, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '' }],
    ...(units ? { units } : {}),
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  assert.deepEqual(src([{ id: 'u1', areaM2: 72 }]).premises, { address: 'Lindenweg 12, 12345 Musterstadt', areaM2: 72 })
  // Ohne Fläche (Garage) oder ohne bekannte Wohnung keine Fläche.
  assert.deepEqual(src([{ id: 'u1', areaM2: 0 }]).premises, { address: 'Lindenweg 12, 12345 Musterstadt', areaM2: null })
  assert.deepEqual(src().premises, { address: 'Lindenweg 12, 12345 Musterstadt', areaM2: null })
})

test('Teil 2: die Anschrift des Vermieters steht in Rücksendeangabe und Fußzeile, am Objekt abweichend', () => {
  const src = (settings: Partial<Settings>, property: Partial<Property> = {}, tenancy: Partial<Tenancy> = {}) => lettersOf(oneStatement, {
    settings: { landlordName: 'Max', iban: 'DE02120300000000202051', paymentDeadlineDays: 30, ...settings },
    property: { ...house, ...property },
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '', ...tenancy }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  const withAddress = src({ landlordAddress: 'Hauptstr. 1, 10115 Berlin', landlordContact: 'Tel. 030 123456' })
  assert.deepEqual(withAddress.sender, {
    name: 'Max',
    returnLine: 'Max · Hauptstr. 1, 10115 Berlin',
    address: 'Hauptstr. 1, 10115 Berlin',
    contact: 'Tel. 030 123456',
    footer: 'Max · Hauptstr. 1, 10115 Berlin · Tel. 030 123456 · IBAN DE02 1203 0000 0000 2020 51',
  })
  // Ohne Anschrift wie bisher: Vermieter, Objekt und Adresse des Objekts.
  assert.equal(src({}).sender?.returnLine, 'Max · Haus · Lindenweg 12, 12345 Musterstadt')
  assert.equal(src({}).sender?.address, '')
  // Am Objekt abweichend; eine leere Angabe am Objekt heißt „keine“, `null` „die Vorgabe gilt“.
  assert.equal(src({ landlordAddress: 'Hauptstr. 1, 10115 Berlin' }, { landlordAddress: 'Am Hang 3, 01067 Dresden' }).sender?.returnLine, 'Max · Am Hang 3, 01067 Dresden')
  assert.equal(src({ landlordAddress: 'Hauptstr. 1, 10115 Berlin' }, { landlordAddress: null }).sender?.returnLine, 'Max · Hauptstr. 1, 10115 Berlin')
  assert.equal(src({ landlordAddress: 'Hauptstr. 1, 10115 Berlin' }, { landlordAddress: '' }).sender?.returnLine, 'Max · Haus · Lindenweg 12, 12345 Musterstadt')
  // Die Anrede des Mietverhältnisses kommt ins Anschreiben.
  assert.equal(src({}, {}, { letterSalutation: 'Sehr geehrte Frau Becker' }).texts.salutation, 'Sehr geehrte Frau Becker,')
})

test('Teil 2: Anschreiben mitdrucken: Objekt vor Einstellungen, ohne Angabe an', () => {
  assert.equal(printsLetter(null, {}), true)
  assert.equal(printsLetter({ printLetter: null }, { printLetter: false }), false)
  assert.equal(printsLetter({ printLetter: true }, { printLetter: false }), true)
  assert.equal(printsLetter({ printLetter: false }, {}), false)
})

test('Teil 2: ohne Anschreiben stehen Ergebnis, Anpassung und Belegeinsicht unter der Aufstellung', () => {
  assert.deepEqual(statementBlocks(letter(), -4000, 0), ['backPayment', 'adjustSuggestion', 'receipts'])
  assert.deepEqual(statementBlocks(letter({ balanceCents: 0 }, { mode: 'none', cents: null }), 0, 2), ['balanced', 'attachments'])
})

// Durchsicht zu PR #427, K8
test('K8: ein Fragezeichen am Ende der Anrede bekommt kein Komma', () => {
  assert.equal(letter({ salutation: 'Wie geht es Ihnen?' }).texts.salutation, 'Wie geht es Ihnen?')
})

test('K8: eine Zeile oder ein Ja/Nein falscher Art ist ein eigener Fehler mit 400', async () => {
  const { LetterInputError, nullableBoolean, nullableLine } = await import('../src/db/repository.ts')
  assert.throws(() => nullableLine(5, 'Die Anschrift'), (e: unknown) => e instanceof LetterInputError && e.status === 400 && /Die Anschrift ist kein Text/.test(e.message))
  assert.throws(() => nullableBoolean('ja', '„Anschreiben mitdrucken“'), (e: unknown) => e instanceof LetterInputError && e.status === 400)
})

// ---------- #317: der Monat der Anpassung ----------

test('#317: das Schreiben nennt den Monat, ab dem die Vorauszahlung angepasst wird', () => {
  assert.match(DEFAULT_LETTER_TEXTS.adjustSuggestion, /ab \{AnpassungAb\} auf/)
  assert.match(DEFAULT_LETTER_TEXTS.adjustCustom, /ab \{AnpassungAb\} auf/)
  assert.doesNotMatch(DEFAULT_LETTER_TEXTS.adjustSuggestion, /übernächsten/)
  assert.deepEqual(templateProblems('adjustCustom', '{AnpassungAb}'), [])
  assert.match(templateProblems('intro', '{AnpassungAb}')[0] ?? '', /im Baustein „Einleitung“ nicht/)
  const l = letter()
  assert.equal(l.adjustment.from, '2027-01')
  assert.equal(l.values.AnpassungAb, 'Januar 2027')
  assert.equal(plain(letter({}, { mode: 'custom', cents: 9000 }).texts.adjustCustom),
    'Auf Basis dieser Abrechnung wird die monatliche Nebenkostenvorauszahlung gemäß § 560 Abs. 4 BGB ab Januar 2027 auf 90,00 € angepasst.')
  // Ohne Anpassung kein Monat.
  assert.equal(letter({}, { mode: 'none', cents: null }).adjustment.from, null)
})

test('#317: Vorgabe ist der übernächste Monat nach dem Tag des Briefs, je Mieter abweichend', () => {
  const tenancy = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }], correspondenceAddress: '' }
  const st = { ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: 5000 })) }
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, tenancies: [tenancy], installation: {}, propertyTexts: {} }
  assert.equal(lettersOf(st, { ...base, own: {}, asOf: '2026-10-30' }).t1?.adjustment.from, '2026-12')
  assert.equal(lettersOf(st, { ...base, own: {}, asOf: '2026-11-01' }).t1?.adjustment.from, '2027-01')
  const own = { t1: { texts: {}, adjustment: { mode: 'suggestion' as const, cents: null, from: '2027-03' } } }
  const l = lettersOf(st, { ...base, own, asOf: '2026-10-30' }).t1
  assert.equal(l?.adjustment.from, '2027-03')
  assert.match(plain(l?.texts.adjustSuggestion), /ab März 2027 auf 50,00 €/)
})

test('#317: der Monat der Anpassung wird geprüft', () => {
  assert.deepEqual(parseLetterAdjustment({ mode: 'suggestion', from: '2027-01' }), { mode: 'suggestion', cents: null, from: '2027-01' })
  assert.deepEqual(parseLetterAdjustment({ mode: 'custom', cents: 100, from: null }), { mode: 'custom', cents: 100, from: null })
  assert.deepEqual(parseLetterAdjustment({ mode: 'custom', cents: 100 }), { mode: 'custom', cents: 100, from: null })
  for (const from of ['2027-13', '2027-1', 'Januar', 2027]) {
    const r = parseLetterAdjustment({ mode: 'suggestion', from })
    assert.ok(r !== null && 'error' in r, String(from))
  }
})

// Durchsicht zu PR #435, M1 (2): Die Vorgabe liegt nie im abgerechneten Zeitraum, auch wenn der Brief früh entsteht.
test('M1: die Vorgabe des Monats liegt nach dem abgerechneten Zeitraum', () => {
  const tenancy = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }], correspondenceAddress: '' }
  const st = { ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: 5000 })) }
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, tenancies: [tenancy], installation: {}, propertyTexts: {}, own: {} }
  // Zeitraum 2025, Brief im März 2025: übernächster Monat wäre Mai 2025, es gilt Januar 2026.
  assert.equal(lettersOf(st, { ...base, asOf: '2025-03-01' }).t1?.adjustment.from, '2026-01')
  assert.equal(lettersOf(st, { ...base, asOf: '2025-12-15' }).t1?.adjustment.from, '2026-02')
})

// Systemprüfung: „auf 160,00 € angepasst“, obwohl der Mieter 160 € schon zahlt. Verglichen wird mit der Staffel am Ende des
// Zeitraums und im Monat der Anpassung; ein eingefrorenes Anschreiben (mit Betrag im Stand) druckt seinen Satz weiter.
test('keine Anpassung im Anschreiben, wenn der neue Betrag am Ende des Zeitraums galt und im Monat der Anpassung weiter gilt', () => {
  const st = { ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: 16000 })) }
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, installation: {}, propertyTexts: {}, asOf: '2026-11-01' }
  const tenancy = (prepayments: { from: string, monthlyCents: number }[]) => ({ id: 't1', end: null, prepayments, correspondenceAddress: '' })
  const blocks = (l: ReturnType<typeof lettersOf>[string] | undefined) => (l ? chooseLetterBlocks(l, -1, 0).filter((b) => b.startsWith('adjust')) : assert.fail('Anschreiben fehlt'))

  // Vorschlag gleich der Vorauszahlung: kein Satz, kein Betrag, kein Monat.
  const same = lettersOf(st, { ...base, tenancies: [tenancy([{ from: '2024-01', monthlyCents: 16000 }])], own: {} }).t1
  assert.deepEqual(blocks(same), [])
  assert.deepEqual(same?.adjustment, { mode: 'suggestion', newCents: null, from: null })
  // Anders als die Vorauszahlung: wie bisher.
  const other = lettersOf(st, { ...base, tenancies: [tenancy([{ from: '2024-01', monthlyCents: 15000 }])], own: {} }).t1
  assert.deepEqual(blocks(other), ['adjustSuggestion'])
  assert.equal(other?.adjustment.newCents, 16000)
  // Durchsicht (M1): Im Zeitraum 150 €, seit Januar 2026 schon 160 € (von Hand oder übernommen): Die Stufe nach dem
  // Zeitraum ist die Anpassung selbst, der Brief erklärt sie weiter.
  const raised = lettersOf(st, { ...base, tenancies: [tenancy([{ from: '2024-01', monthlyCents: 15000 }, { from: '2026-01', monthlyCents: 16000 }])], own: {} }).t1
  assert.deepEqual(blocks(raised), ['adjustSuggestion'])
  // Im Zeitraum 160 €, danach gesenkt: Der Vorschlag weicht vom laufenden Betrag ab.
  const lowered = lettersOf(st, { ...base, tenancies: [tenancy([{ from: '2024-01', monthlyCents: 16000 }, { from: '2026-06', monthlyCents: 15000 }])], own: {} }).t1
  assert.deepEqual(blocks(lowered), ['adjustSuggestion'])
  // Eine Stufe erst nach dem Monat der Anpassung zählt nicht.
  const later = lettersOf(st, { ...base, tenancies: [tenancy([{ from: '2024-01', monthlyCents: 15000 }, { from: '2027-06', monthlyCents: 16000 }])], own: {} }).t1
  assert.deepEqual(blocks(later), ['adjustSuggestion'])
  // Ein eigener Betrag gleich der Vorauszahlung ebenso; ein anderer wird angekündigt.
  const own = (cents: number) => ({ t1: { texts: {}, adjustment: { mode: 'custom' as const, cents, from: null } } })
  assert.deepEqual(blocks(lettersOf(st, { ...base, tenancies: [tenancy([{ from: '2024-01', monthlyCents: 15000 }])], own: own(15000) }).t1), [])
  assert.deepEqual(blocks(lettersOf(st, { ...base, tenancies: [tenancy([{ from: '2024-01', monthlyCents: 15000 }])], own: own(15500) }).t1), ['adjustCustom'])
  // Ohne Mietverhältnis in den Daten (Testattrappe) wird nicht verglichen.
  assert.deepEqual(blocks(lettersOf(st, { ...base, tenancies: [], own: {} }).t1), ['adjustSuggestion'])
})

test('ein eingefrorenes Anschreiben mit angekündigtem Betrag druckt den Satz weiter, auch bei gleichem Betrag', () => {
  const frozen = letter({ prepaymentBeforeCents: 10500 })
  assert.equal(frozen.values.VorauszahlungBisher, frozen.values.VorauszahlungNeu)
  assert.ok(chooseLetterBlocks(frozen, -4000, 0).includes('adjustSuggestion'))
})

test('das Seitenfenster sagt, wenn der gewählte Betrag ohnehin gilt', () => {
  assert.equal(sameAmountHint(16000, 15000, '2027-01'), null)
  assert.equal(sameAmountHint(null, 15000, '2027-01'), null)
  assert.equal(sameAmountHint(16000, null, '2027-01'), null)
  assert.match(plain(sameAmountHint(16000, 16000, '2027-01')), /160,00 € .*Januar 2027 ohnehin.*kündigt.*keine Anpassung an/)
})

// ---------- Zahlungs-QR-Code (#624) ----------

test('#624: der Verwendungszweck ist ein Baustein mit Vorgabe {Name}, {Wohnung}, {Abrechnung}', async () => {
  const { LETTER_BLOCKS } = await import('../../shared/letter.ts')
  assert.equal(DEFAULT_LETTER_TEXTS.paymentPurpose, '{Name}, {Wohnung}, {Abrechnung}')
  const block = LETTER_BLOCKS.find((b) => b.id === 'paymentPurpose') ?? assert.fail('Baustein fehlt')
  assert.equal(block.label, 'Verwendungszweck (QR-Code)')
  assert.equal(block.multiline, false)
  assert.deepEqual(templateProblems('paymentPurpose', DEFAULT_LETTER_TEXTS.paymentPurpose), [])
})

test('#624: der Verwendungszweck ist kein Absatz', () => {
  for (const balance of [-4000, 4000, 0]) {
    const l = letter({ balanceCents: balance })
    assert.ok(!chooseLetterBlocks(l, balance, 0).includes('paymentPurpose'), String(balance))
    assert.ok(!statementBlocks(l, balance, 0).includes('paymentPurpose'), String(balance))
  }
})

test('#624: lettersOf setzt den Verwendungszweck ein, Ebenen wie jeder Baustein', () => {
  const src = (installation = {}, propertyTexts = {}, own = {}) => lettersOf(oneStatement, {
    settings: { landlordName: 'Max', iban: 'DE02120300000000202051', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '' }],
    installation, propertyTexts, own, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  assert.equal(src().texts.paymentPurpose, 'Erika, EG, Betriebskostenabrechnung 2025')
  assert.equal(src({ paymentPurpose: 'NK {Wohnung}' }).texts.paymentPurpose, 'NK EG')
  assert.equal(src({ paymentPurpose: 'NK {Wohnung}' }, { paymentPurpose: 'Haus {Name}' }).texts.paymentPurpose, 'Haus Erika')
  assert.equal(src({ paymentPurpose: 'NK {Wohnung}' }, { paymentPurpose: 'Haus {Name}' }, { t1: { texts: { paymentPurpose: 'Kd 4711' } } }).texts.paymentPurpose, 'Kd 4711')
})

test('#624: abweichende IBAN und Vermieter am Objekt stehen im Anschreiben', () => {
  const l = lettersOf(oneStatement, {
    settings: { landlordName: 'Max', iban: 'DE02120300000000202051', paymentDeadlineDays: 30 },
    property: { ...house, iban: 'AT611904300234573201', landlordName: 'Erbengemeinschaft Becker' },
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  assert.equal(l.values.IBAN, 'AT61 1904 3002 3457 3201')
  assert.equal(l.values.Vermieter, 'Erbengemeinschaft Becker')
})

test('#624: der QR-Kasten zählt zur Seitenlänge', async () => {
  const { PAYMENT_QR_LINES } = await import('../../shared/letter.ts')
  assert.equal(PAYMENT_QR_LINES, 8)
  const paragraphs = Array.from({ length: 16 }, () => 'Kurzer Absatz.')
  assert.equal(exceedsOnePage(paragraphs), false)
  assert.equal(exceedsOnePage(paragraphs, PAYMENT_QR_LINES), true)
})

// #704 Teil 2: Führt ein Mietverhältnis die Vorauszahlung in zwei Staffeln (Heizung und übrige Nebenkosten) und gilt der
// neue Betrag beiden (Gesamtabrechnung), nennt das Anschreiben auch die beiden Teile. Ohne Aufteilung bleibt jeder Satz
// wortgleich; die Summe ist der bisherige Vorschlag.
test('#704: Anpassung je Teil: Satz mit Heizung und übrigen Betriebskosten, nur bei zwei Staffeln; sonst wortgleich wie vorher', () => {
  const st = (heating: number | undefined) => ({ ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: 29200, ...(heating === undefined ? {} : { suggestedHeatingMonthlyCents: heating }) })) })
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, installation: {}, propertyTexts: {}, asOf: '2026-11-01' }
  const split = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 18000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 12000 }], correspondenceAddress: '' }
  const one = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 30000 }], correspondenceAddress: '' }

  const l = lettersOf(st(12500), { ...base, tenancies: [split], own: {} }).t1 ?? assert.fail('Anschreiben fehlt')
  assert.deepEqual(l.adjustment, { mode: 'suggestion', newCents: 29200, from: '2027-01', heatingCents: 12500, beforeCents: 30000, heatingBeforeCents: 12000 })
  assert.equal(plain(l.values.Aufteilung), 'Davon entfallen 125,00 € auf Heizung und Warmwasser (bisher 120,00 €) und 167,00 € auf die übrigen Betriebskosten (bisher 180,00 €).')
  assert.match(plain(l.texts.adjustSuggestion), /auf 292,00 € angepasst \(.*\)\. Davon entfallen 125,00 € auf Heizung und Warmwasser \(bisher 120,00 €\) und 167,00 € auf die übrigen Betriebskosten \(bisher 180,00 €\)\.$/)

  // Ohne zweite Staffel: kein Teil, der Satz wie vorher.
  const single = lettersOf(st(undefined), { ...base, tenancies: [one], own: {} }).t1 ?? assert.fail('Anschreiben fehlt')
  assert.deepEqual([single.adjustment.heatingCents ?? null, single.values.Aufteilung], [null, ''])
  assert.equal(plain(single.texts.adjustSuggestion), plain(resolveTemplate('Auf Basis dieser Abrechnung wird die {Vorauszahlungsart} gemäß § 560 Abs. 4 BGB ab {AnpassungAb} auf {VorauszahlungNeu} angepasst ({Grundlage}).', single.values)))
  // Ein Vorschlag mit Heizanteil, aber die Staffel ist inzwischen zusammengeführt: kein Teil.
  assert.equal(lettersOf(st(12500), { ...base, tenancies: [one], own: {} }).t1?.adjustment.heatingCents ?? null, null)
  // Zwei Staffeln, aber ein Stand ohne Heizanteil (vor #704 gerechnet): kein Teil, nichts geraten.
  assert.equal(lettersOf(st(undefined), { ...base, tenancies: [split], own: {} }).t1?.adjustment.heatingCents ?? null, null)

  // Eigener Betrag mit eigenem Heizanteil; ohne Angabe kein Teil.
  const custom = (adjustment: LetterAdjustment) => lettersOf(st(12500), { ...base, tenancies: [split], own: { t1: { texts: {}, adjustment } } }).t1 ?? assert.fail('Anschreiben fehlt')
  const own = custom({ mode: 'custom', cents: 31000, heatingCents: 14000 })
  assert.deepEqual(own.adjustment, { mode: 'custom', newCents: 31000, from: '2027-01', heatingCents: 14000, beforeCents: 30000, heatingBeforeCents: 12000 })
  assert.match(plain(own.texts.adjustCustom), /auf 310,00 € angepasst\. Davon entfallen 140,00 € auf Heizung und Warmwasser \(bisher 120,00 €\) und 170,00 € auf die übrigen Betriebskosten \(bisher 180,00 €\)\.$/)
  assert.deepEqual([custom({ mode: 'custom', cents: 31000 }).adjustment.heatingCents ?? null, custom({ mode: 'custom', cents: 31000 }).values.Aufteilung], [null, ''])

  // Gleiche Summe, andere Teile: Das ist eine Anpassung. Gleiche Summe und gleiche Teile: keine.
  const shifted = custom({ mode: 'custom', cents: 30000, heatingCents: 14000 })
  assert.deepEqual([shifted.adjustment.newCents, shifted.adjustment.heatingCents], [30000, 14000])
  const unchanged = custom({ mode: 'custom', cents: 30000, heatingCents: 12000 })
  assert.deepEqual([unchanged.adjustment.newCents, unchanged.adjustment.heatingCents ?? null, unchanged.values.Aufteilung], [null, null, ''])
})

test('#704: der eigene Heizanteil wird geprüft: nur beim eigenen Betrag, ganze Cent, nicht über dem Betrag', () => {
  assert.deepEqual(parseLetterAdjustment({ mode: 'custom', cents: 31000, heatingCents: 14000 }), { mode: 'custom', cents: 31000, from: null, heatingCents: 14000 })
  assert.deepEqual(parseLetterAdjustment({ mode: 'custom', cents: 31000 }), { mode: 'custom', cents: 31000, from: null })
  assert.deepEqual(parseLetterAdjustment({ mode: 'custom', cents: 31000, heatingCents: null }), { mode: 'custom', cents: 31000, from: null })
  assert.deepEqual(parseLetterAdjustment({ mode: 'suggestion', cents: null, heatingCents: 14000 }), { mode: 'suggestion', cents: null, from: null })
  assert.match(String(Reflect.get(parseLetterAdjustment({ mode: 'custom', cents: 31000, heatingCents: 32000 }) ?? {}, 'error')), /Der Teil für Heizung und Warmwasser liegt über der neuen Vorauszahlung/)
  assert.match(String(Reflect.get(parseLetterAdjustment({ mode: 'custom', cents: 31000, heatingCents: -1 }) ?? {}, 'error')), /Teil für Heizung und Warmwasser/)
  assert.match(String(Reflect.get(parseLetterAdjustment({ mode: 'custom', cents: 31000, heatingCents: 1.5 }) ?? {}, 'error')), /Teil für Heizung und Warmwasser/)
})

// Durchsicht von #704 Teil 2: Brief, Übersicht und Übernahme sagen dasselbe. Teile nennt der Brief nur, wenn es sie im Monat
// der Anpassung gibt (K2) und sein Text sie nennen kann (K4); sonst friert auch kein Teil ein.
test('#704: keine Teile, wo der Brief sie nicht nennt: Heizstaffel im Monat der Anpassung 0, oder eigener Text ohne {Aufteilung}', () => {
  const st = { ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: 29200, suggestedHeatingMonthlyCents: 12500 })) }
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, installation: {}, propertyTexts: {}, asOf: '2026-11-01' }
  const split = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 18000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 12000 }], correspondenceAddress: '' }
  // Seit Januar 2026 wieder zusammengeführt: Im Monat der Anpassung gibt es keine Heizvorauszahlung mehr.
  const merged = { ...split, prepayments: [...split.prepayments, { from: '2026-01', monthlyCents: 30000 }], heatingPrepayments: [...split.heatingPrepayments, { from: '2026-01', monthlyCents: 0 }] }
  const gone = lettersOf(st, { ...base, tenancies: [merged], own: {} }).t1 ?? assert.fail('Anschreiben fehlt')
  assert.deepEqual([gone.adjustment.newCents, gone.adjustment.heatingCents ?? null, gone.values.Aufteilung], [29200, null, ''])
  // Eigener Text ohne den Platzhalter, auf jeder Ebene: der Brief nennt die Teile nicht, also gibt es keine.
  const text = 'Neue Vorauszahlung ab {AnpassungAb}: {VorauszahlungNeu}.'
  for (const level of [{ installation: { adjustSuggestion: text } }, { propertyTexts: { adjustSuggestion: text } }, { own: { t1: { texts: { adjustSuggestion: text }, adjustment: null } } }]) {
    const l = lettersOf(st, { ...base, tenancies: [split], own: {}, ...level }).t1 ?? assert.fail('Anschreiben fehlt')
    assert.deepEqual([l.adjustment.newCents, l.adjustment.heatingCents ?? null], [29200, null])
    assert.equal(plain(l.texts.adjustSuggestion), 'Neue Vorauszahlung ab Januar 2027: 292,00 €.')
  }
  // Gleiche Summe, andere Teile, aber der Text nennt sie nicht: keine Anpassung auf den Betrag, der schon gilt.
  const same = lettersOf(st, { ...base, tenancies: [split], own: { t1: { texts: { adjustCustom: text }, adjustment: { mode: 'custom', cents: 30000, heatingCents: 14000 } } } }).t1 ?? assert.fail('Anschreiben fehlt')
  assert.deepEqual([same.adjustment.newCents, same.adjustment.heatingCents ?? null], [null, null])
})

test('#704: die Beispielwerte der Vorschau nennen keine Teile; wer nicht aufteilt, liest den Satz nie', () => {
  assert.equal(SAMPLE_LETTER_VALUES.Aufteilung, '')
  assert.doesNotMatch(resolveTemplate(DEFAULT_LETTER_TEXTS.adjustSuggestion, SAMPLE_LETTER_VALUES), /Davon entfallen|\{Aufteilung\}/)
})

// #712: Deckt die zweite Vorauszahlung laut Aufstellung auch Wasser/Abwasser, nennt der Satz zu den Teilen sie so, und
// das Schreiben trägt die Angabe neben dem Teil (für Übersicht und Übernahme). Ohne die Angabe bleibt alles wortgleich.
test('#712: Anpassung je Teil mit Wasser/Abwasser: Satz, Angabe am Schreiben und Meldungen nennen den zweiten Teil so', () => {
  const st = (coversWater: boolean) => ({ ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: 34200, suggestedHeatingMonthlyCents: coversWater ? 17500 : 12500, ...(coversWater ? { secondPrepaymentCoversWater: true } : {}) })) })
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, installation: {}, propertyTexts: {}, asOf: '2026-11-01' }
  const split = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 18000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 12000 }], correspondenceAddress: '' }
  const l = lettersOf(st(true), { ...base, tenancies: [split], own: {} }).t1 ?? assert.fail('Anschreiben fehlt')
  assert.deepEqual(l.adjustment, { mode: 'suggestion', newCents: 34200, from: '2027-01', heatingCents: 17500, coversWater: true, beforeCents: 30000, heatingBeforeCents: 12000 })
  assert.equal(plain(l.values.Aufteilung), 'Davon entfallen 175,00 € auf Heizung, Warmwasser und Wasser/Abwasser (bisher 120,00 €) und 167,00 € auf die übrigen Betriebskosten (bisher 180,00 €).')
  // ohne die Angabe wie vor #712, und ohne das Feld am Schreiben
  const plainLetter = lettersOf(st(false), { ...base, tenancies: [split], own: {} }).t1 ?? assert.fail('Anschreiben fehlt')
  assert.deepEqual(plainLetter.adjustment, { mode: 'suggestion', newCents: 34200, from: '2027-01', heatingCents: 12500, beforeCents: 30000, heatingBeforeCents: 12000 })
  assert.equal(plain(plainLetter.values.Aufteilung), 'Davon entfallen 125,00 € auf Heizung und Warmwasser (bisher 120,00 €) und 217,00 € auf die übrigen Betriebskosten (bisher 180,00 €).')
  // Nennt das Schreiben keine Teile, trägt es auch die Angabe nicht.
  const none = lettersOf(st(true), { ...base, tenancies: [{ ...split, heatingPrepayments: [] }], own: {} }).t1 ?? assert.fail('Anschreiben fehlt')
  assert.deepEqual([none.adjustment.heatingCents ?? null, none.adjustment.coversWater ?? null], [null, null])
  // Die Meldungen zum eigenen Teil
  assert.equal(Reflect.get(parseLetterAdjustment({ mode: 'custom', cents: 31000, heatingCents: 32000 }, true) ?? {}, 'error'), 'Der Teil für Heizung, Warmwasser und Wasser/Abwasser liegt über der neuen Vorauszahlung.')
  assert.equal(Reflect.get(parseLetterAdjustment({ mode: 'custom', cents: 31000, heatingCents: -1 }, true) ?? {}, 'error'), 'Bitte nennen Sie den Teil für Heizung, Warmwasser und Wasser/Abwasser als Betrag in Euro, nicht negativ.')
  assert.deepEqual(parseLetterAdjustment({ mode: 'custom', cents: 31000, heatingCents: 19000 }, true), { mode: 'custom', cents: 31000, from: null, heatingCents: 19000 })
})

test('#712: die eine Stelle für die Bezeichnung des zweiten Teils', () => {
  assert.deepEqual([secondPrepaymentLabel(false), secondPrepaymentLabel(false, 'prepayment'), secondPrepaymentLabel(false, 'short')], ['Heizung und Warmwasser', 'Heizvorauszahlung', 'Heizung'])
  assert.deepEqual([secondPrepaymentLabel(undefined), secondPrepaymentLabel(null, 'prepayment')], ['Heizung und Warmwasser', 'Heizvorauszahlung'])
  assert.deepEqual([secondPrepaymentLabel(true), secondPrepaymentLabel(true, 'prepayment'), secondPrepaymentLabel(true, 'short')],
    ['Heizung, Warmwasser und Wasser/Abwasser', 'Vorauszahlung für Heizung, Warmwasser und Wasser/Abwasser', 'Heizung, Warmwasser und Wasser/Abwasser'])
})

// Der Satz zum Vorschlag folgt der Angabe der Berechnung (`suggestionScaling`, #691), nicht dem Zeitraum; durch die
// Berechnung geprüft in calc-vorschlag-satz.test.ts. Hier: `lettersOf` reicht sie in {Grundlage} durch, und ohne die
// Angabe (ein vorher eingefrorener Stand, LegacyStatement.tsx) bleibt der Satz, wie er war.
test('Satz zum Vorschlag: aus der Angabe der Berechnung, ohne sie wie bisher nach den Tagen', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const of = (scaling: 'none' | 'days' | 'mixed' | undefined) => lettersOf({
    statements: [{ ...st, days: 120, periodStart: '2025-01-01', periodEnd: '2025-04-30', totalShareCents: 17754, suggestedMonthlyCents: 4500, ...(scaling ? { suggestionScaling: scaling } : {}) }],
    period: settlementPeriod({ key: periodKey('2025-01'), from: '2025-01-01', to: '2025-04-30', short: true }),
    daysInYear: 120,
  }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  assert.equal(of('days').values.Grundlage, 'Ihr Anteil für 120 Tage, auf ein volles Jahr hochgerechnet, davon ein Zwölftel, gerundet')
  assert.match(plain(of('days').texts.adjustSuggestion), /auf 45,00 € angepasst \(Ihr Anteil für 120 Tage, auf ein volles Jahr hochgerechnet, davon ein Zwölftel, gerundet\)/)
  assert.equal(of('none').values.Grundlage, 'ein Zwölftel Ihrer Jahreskosten, gerundet')
  assert.equal(of('mixed').values.Grundlage, 'Kosten, die nur einen Teil des Jahres betreffen, auf ein volles Jahr hochgerechnet, von der Summe ein Zwölftel, gerundet')
  assert.equal(of(undefined).values.Grundlage, 'ein Zwölftel Ihrer Jahreskosten, gerundet')
  assert.equal(suggestionBasis({ days: 120 }, 120), 'ein Zwölftel Ihrer Jahreskosten, gerundet')
  assert.equal(suggestionBasis({ days: 306 }, 365), 'Ihr Anteil für 306 Tage, auf ein volles Jahr hochgerechnet, davon ein Zwölftel, gerundet')
})

// #691: Ein ausgezogener Mieter hat keine nächste Mietzahlung, mit der sich ein Guthaben verrechnen ließe. Für ihn gilt ein
// eigener Baustein, der nach der Bankverbindung fragt. Ausgezogen heißt: Das Mietverhältnis endet im abgerechneten Zeitraum
// oder vor dem Tag des Briefs. Ein vorher eingefrorenes Anschreiben kennt die Angabe nicht und druckt den bisherigen Satz.
test('#691: Guthaben bei beendetem Mietverhältnis: eigener Baustein, der nach der Bankverbindung fragt', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const of = (end: string | null, asOf = '2026-03-15') => lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: 4000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', end, prepayments: [], correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: {}, asOf,
  }).t1 ?? assert.fail('kein Anschreiben')
  // #903, #897: die Vorgabe trägt Platzhalter; ohne IBAN und ohne offene Kaution druckt sie wortgleich wie vorher (unten)
  assert.equal(DEFAULT_LETTER_TEXTS.creditMovedOut, 'Es ergibt sich ein Guthaben von {Betrag}. Da Ihr Mietverhältnis beendet ist, wird es Ihnen überwiesen; {BankverbindungMieter} {Kaution}')
  const moved = of('2025-08-31')
  assert.equal(moved.ended, true)
  assert.deepEqual(chooseLetterBlocks(moved, 4000, 0).filter((b) => b === 'credit' || b === 'creditMovedOut'), ['creditMovedOut'])
  assert.deepEqual(statementBlocks(moved, 4000, 0).filter((b) => b === 'credit' || b === 'creditMovedOut'), ['creditMovedOut'])
  assert.equal(plain(moved.texts.creditMovedOut), 'Es ergibt sich ein Guthaben von 40,00 €. Da Ihr Mietverhältnis beendet ist, wird es Ihnen überwiesen; bitte teilen Sie dafür Ihre Bankverbindung mit.')
  // Nach dem Zeitraum, aber vor dem Brief ausgezogen: ebenso
  assert.equal(of('2026-01-31').ended, true)
  // Läuft weiter oder endet erst nach dem Brief: der bisherige Satz, und die Angabe fehlt (wie bei einem vorher eingefrorenen)
  for (const end of [null, '2026-06-30']) {
    const running = of(end)
    assert.equal(running.ended, undefined)
    assert.deepEqual(chooseLetterBlocks(running, 4000, 0).filter((b) => b === 'credit' || b === 'creditMovedOut'), ['credit'])
  }
  // Nur beim Guthaben: Nachzahlung und Ausgleich bleiben
  assert.equal(chooseLetterBlocks(moved, -4000, 0).includes('backPayment'), true)
  assert.equal(chooseLetterBlocks(moved, 0, 0).includes('balanced'), true)
  // Ein geleerter Baustein erscheint nicht, wie jeder andere
  assert.equal(chooseLetterBlocks({ ...moved, texts: { ...moved.texts, creditMovedOut: '' } }, 4000, 0).some((b) => b === 'credit' || b === 'creditMovedOut'), false)
})

// #691, Durchsicht: Ein eigener Text zum Guthaben, den der Vermieter für genau dieses Mietverhältnis geschrieben hat, gilt
// auch nach dem Auszug, solange es dort keinen eigenen zum Guthaben nach dem Auszug gibt. Keine Datenanweisung.
test('#691: eigener Text des Mieters zum Guthaben gilt nach dem Auszug, ein eigener nach dem Auszug geht vor', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const of = (texts: Record<string, string>) => lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: 4000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', end: '2025-08-31', prepayments: [], correspondenceAddress: '' }],
    installation: { creditMovedOut: 'Vorlage nach dem Auszug: {Betrag}.' }, propertyTexts: {}, own: { t1: { texts, adjustment: null } }, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  assert.equal(plain(of({ credit: 'Frau Erika bekommt {Betrag} bar zurück.' }).texts.creditMovedOut), 'Frau Erika bekommt 40,00 € bar zurück.')
  assert.equal(plain(of({ credit: 'Bar zurück: {Betrag}.', creditMovedOut: 'Überweisung: {Betrag}.' }).texts.creditMovedOut), 'Überweisung: 40,00 €.')
  // Ohne eigenen Text des Mieters gilt die Vorlage
  assert.equal(plain(of({}).texts.creditMovedOut), 'Vorlage nach dem Auszug: 40,00 €.')
})

test('#691: eigener Text zum Guthaben nur in Vorlage oder Objekt, keiner nach dem Auszug: das wird genannt', () => {
  assert.equal(creditTextUnused({ installation: { credit: 'Eigener Satz' }, property: null, own: null }), true)
  assert.equal(creditTextUnused({ installation: {}, property: { credit: 'Eigener Satz' }, own: {} }), true)
  assert.equal(creditTextUnused({ installation: { credit: 'Eigener Satz', creditMovedOut: 'Auch nach dem Auszug' }, property: null, own: null }), false)
  assert.equal(creditTextUnused({ installation: { credit: 'Eigener Satz' }, property: { creditMovedOut: 'Objekt' }, own: null }), false)
  // Der eigene Text des Mieters gilt ohnehin (vorheriger Test)
  assert.equal(creditTextUnused({ installation: { credit: 'Eigener Satz' }, property: null, own: { credit: 'Mieter' } }), false)
  assert.equal(creditTextUnused({ installation: {}, property: null, own: null }), false)
})

// #691, Durchsicht: Zieht der Mieter im selben Objekt in eine andere Wohnung um, ist er nicht ausgezogen; die nächste
// Mietzahlung gibt es weiter. Gleicher Mieter heißt gleicher Name (das Modell kennt keine Person), ohne Groß und Klein und
// Leerraum.
test('#691: Umzug im Haus ist kein Auszug: späteres, laufendes Mietverhältnis desselben Mieters im selben Objekt', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const old = { id: 't1', unitId: 'u1', tenantName: 'Erika  Mustermann', start: '2020-01-01', end: '2025-06-30', prepayments: [], correspondenceAddress: '' }
  const of = (next: { tenantName: string, unitId: string, start?: string, end?: string | null }) => lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: 4000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [old, { id: 't2', start: '2025-07-01', end: null, prepayments: [], correspondenceAddress: '', ...next }],
    units: [{ id: 'u1', areaM2: 60, propertyId: 'p' }, { id: 'u2', areaM2: 80, propertyId: 'p' }, { id: 'x1', areaM2: 50, propertyId: 'anderes' }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  assert.equal(of({ tenantName: 'erika mustermann', unitId: 'u2' }).ended, undefined)
  // Nachprüfung: Der neue Vertrag beginnt vor dem Ende des alten (Überschneidung beim Umzug): ebenso kein Auszug
  assert.equal(of({ tenantName: 'Erika Mustermann', unitId: 'u2', start: '2025-06-15' }).ended, undefined)
  // Ein Vertrag, der vor dem alten begann, zählt nicht
  assert.equal(of({ tenantName: 'Erika Mustermann', unitId: 'u2', start: '2019-01-01' }).ended, true)
  // Ein anderer Mieter, ein anderes Objekt, ein Mietverhältnis, das am Tag des Briefs schon wieder beendet ist oder noch nicht begonnen hat: ausgezogen
  assert.equal(of({ tenantName: 'Paul Richter', unitId: 'u2' }).ended, true)
  assert.equal(of({ tenantName: 'Erika Mustermann', unitId: 'x1' }).ended, true)
  assert.equal(of({ tenantName: 'Erika Mustermann', unitId: 'u2', end: '2026-01-31' }).ended, true)
  assert.equal(of({ tenantName: 'Erika Mustermann', unitId: 'u2', start: '2026-05-01' }).ended, true)
})

// #651: Die Übersicht aller Objekte ruft `lettersOf` je Objekt mit denselben eingefrorenen Listen des Bestands, und der
// Index wird wiederverwendet. Ein neuer Stand (andere Mietverhältnisse oder Wohnungen bei denselben Positionen) und eine
// Liste, die nicht eingefroren ist und sich ändert, rechnen neu.
test('#651: das Nachschlagen der Anschreiben gilt nur für dieselben eingefrorenen Listen', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  type Lease = { id: string, unitId: string, tenantName: string, start: string, end: string | null, prepayments: never[], correspondenceAddress: string }
  const old: Lease = { id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', start: '2020-01-01', end: '2025-06-30', prepayments: [], correspondenceAddress: '' }
  const next: Lease = { id: 't2', unitId: 'u2', tenantName: 'Erika Mustermann', start: '2025-07-01', end: null, prepayments: [], correspondenceAddress: '' }
  const units = Object.freeze([Object.freeze({ id: 'u1', areaM2: 60, propertyId: 'p' }), Object.freeze({ id: 'u2', areaM2: 80, propertyId: 'p' })])
  const costItems = Object.freeze([])
  const ended = (tenancies: readonly Lease[], u: readonly { id: string, areaM2: number, propertyId: string }[] = units) => (lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: 4000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house, tenancies: [...tenancies], units: [...u], costItems: [...costItems],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')).ended
  // Mit den Listen selbst statt Kopien: eingefroren, also im Index gemerkt
  const frozen = (tenancies: readonly Lease[], u: readonly { id: string, areaM2: number, propertyId: string }[] = units) => (lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: 4000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house, tenancies, units: u, costItems,
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')).ended
  Object.freeze(old)
  Object.freeze(next)
  const stays = Object.freeze([old, next])
  const alone = Object.freeze([old])
  assert.equal(frozen(stays), undefined)
  assert.equal(frozen(stays), undefined)
  // Dieselben Positionen, andere Mietverhältnisse: nicht der gemerkte Index
  assert.equal(frozen(alone), true)
  assert.equal(frozen(stays), undefined)
  // Andere Wohnungen: u2 liegt jetzt in einem anderen Objekt
  assert.equal(frozen(stays, Object.freeze([Object.freeze({ id: 'u1', areaM2: 60, propertyId: 'p' }), Object.freeze({ id: 'u2', areaM2: 80, propertyId: 'anderes' })])), true)
  // Nur die Liste eingefroren, die Einträge nicht: ein geänderter Eintrag zählt (Durchsicht)
  const shallowNext: Lease = { ...next }
  const shallow = Object.freeze([{ ...old }, shallowNext])
  assert.equal(frozen(shallow), undefined)
  shallowNext.tenantName = 'Paul Richter'
  assert.equal(frozen(shallow), true)
  // Nicht eingefroren: jede Änderung zählt
  const loose = [old, next]
  assert.equal(frozen(loose), undefined)
  loose.pop()
  assert.equal(frozen(loose), true)
  assert.equal(ended(stays), undefined)
})

// #762, Befund 1: „bisher“ im Brief ist die Rate im Monat vor dem Beginn der neuen Vorauszahlung, dieselbe Zahl wie
// `adjustment.beforeCents` der Übersicht „Ergebnis je Mieter“ (#773). Eine Stufe der Staffel nach dem Zeitraum gilt schon;
// die Rate am Ende des Zeitraums zahlt der Mieter längst nicht mehr.
test('#762: „bisher“ ist die Rate im Monat vor der neuen Vorauszahlung, im Platzhalter, im Satz zu den Teilen und in der Angabe', () => {
  const st = { ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: 29200, suggestedHeatingMonthlyCents: 12500 })) }
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, installation: {}, propertyTexts: {}, asOf: '2026-11-01' }
  // Im Zeitraum 180 € + 120 €, ab Juni 2026 200 € + 130 €; der Brief kündigt ab Januar 2027 an.
  const split = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 18000 }, { from: '2026-06', monthlyCents: 20000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 12000 }, { from: '2026-06', monthlyCents: 13000 }], correspondenceAddress: '' }
  const own = { t1: { texts: { adjustSuggestion: 'Bisher {VorauszahlungBisher}, ab {AnpassungAb} {VorauszahlungNeu}. {Aufteilung}' }, adjustment: { mode: 'suggestion' as const, cents: null } } }
  const l = lettersOf(st, { ...base, tenancies: [split], own }).t1 ?? assert.fail('Anschreiben fehlt')
  assert.deepEqual(l.adjustment, { mode: 'suggestion', newCents: 29200, from: '2027-01', heatingCents: 12500, beforeCents: 33000, heatingBeforeCents: 13000 })
  assert.equal(plain(l.values.VorauszahlungBisher), '330,00 €')
  assert.equal(plain(l.texts.adjustSuggestion), 'Bisher 330,00 €, ab Januar 2027 292,00 €. Davon entfallen 125,00 € auf Heizung und Warmwasser (bisher 130,00 €) und 167,00 € auf die übrigen Betriebskosten (bisher 200,00 €).')
  // Eine Stufe ab dem Monat der Anpassung (übernommen) ändert das „bisher“ nicht: Es ist der Monat davor.
  const taken = { ...split, prepayments: [...split.prepayments, { from: '2027-01', monthlyCents: 16700 }], heatingPrepayments: [...split.heatingPrepayments, { from: '2027-01', monthlyCents: 12500 }] }
  const after = lettersOf(st, { ...base, tenancies: [taken], own }).t1 ?? assert.fail('Anschreiben fehlt')
  assert.deepEqual([after.adjustment.newCents, after.adjustment.beforeCents, plain(after.values.VorauszahlungBisher)], [29200, 33000, '330,00 €'])
  // Ohne Stufe nach dem Zeitraum wie bisher: die Rate am Ende des Zeitraums.
  const flat = { ...split, prepayments: [{ from: '2024-01', monthlyCents: 18000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 12000 }] }
  assert.equal(plain((lettersOf(st, { ...base, tenancies: [flat], own }).t1 ?? assert.fail('Anschreiben fehlt')).values.VorauszahlungBisher), '300,00 €')
})

// #762, Befund 2: Endet das Mietverhältnis vor dem Beginn der neuen Vorauszahlung, gibt es keine Anpassung: kein Baustein,
// kein Betrag, kein Monat. Maßgeblich ist, ob es am ersten Tag des Monats `from` noch besteht (dieselbe Regel wie die
// Sperre von „In die Staffel übernehmen“). Gilt auch für einen eigenen Betrag.
test('#762: keine Anpassung für ein Mietverhältnis, das vor dem Beginn der neuen Vorauszahlung endet', () => {
  const st = { ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: 5000 })) }
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, installation: {}, propertyTexts: {}, asOf: '2026-03-10' }
  const of = (end: string | null, adjustment?: LetterAdjustment) => lettersOf(st, {
    ...base, tenancies: [{ id: 't1', end, prepayments: [{ from: '2024-01', monthlyCents: 4000 }], correspondenceAddress: '' }],
    own: adjustment ? { t1: { texts: {}, adjustment } } : {},
  }).t1 ?? assert.fail('Anschreiben fehlt')
  const blocks = (l: ReturnType<typeof of>) => chooseLetterBlocks(l, -1, 0).filter((b) => b.startsWith('adjust'))
  // Vorgabe des Monats: Mai 2026. Ende im April (letzter Tag des Monats davor), im März, am 31.12. des Zeitraums.
  for (const end of ['2026-04-30', '2026-03-31', '2025-12-31']) {
    for (const adjustment of [undefined, { mode: 'custom' as const, cents: 6000 }]) {
      const l = of(end, adjustment)
      assert.deepEqual([blocks(l), l.adjustment.newCents, l.adjustment.from, l.adjustment.beforeCents], [[], null, null, undefined], `${end} ${adjustment?.mode ?? 'Vorgabe'}`)
    }
  }
  // Besteht es am 1. Mai noch, bleibt die Anpassung, auch wenn das Ende bekannt ist.
  assert.deepEqual(blocks(of('2026-05-01')), ['adjustSuggestion'])
  assert.deepEqual(blocks(of('2026-05-01', { mode: 'custom', cents: 6000 })), ['adjustCustom'])
  // Ein eigener früherer Monat, in dem es noch besteht: angekündigt.
  const april = of('2026-04-30', { mode: 'suggestion', cents: null, from: '2026-04' })
  assert.deepEqual([blocks(april), april.adjustment.from, april.adjustment.beforeCents], [['adjustSuggestion'], '2026-04', 4000])
  // „bisher“ nennt nach dem Ende die Rate im letzten Monat des Mietverhältnisses.
  assert.equal(plain(of('2026-03-31').values.VorauszahlungBisher), '40,00 €')
})

// #762, Durchsicht M1, Invariante über zufällige Staffeln (fester Startwert): Kündigt der Brief eine Anpassung an, ist
// „bisher“ nie gleich „neu“ (Summe, oder bei genannten Teilen der Teil für Heizung), und Brief (Platzhalter, Satz zu den
// Teilen), Angabe für die Übersicht (`adjustment.beforeCents`) und Seitenfenster (`prepaymentBeforeAt`) nennen dieselbe Zahl.
test('#762 M1: Invariante: angekündigt heißt bisher ≠ neu, und Brief, Übersicht und Seitenfenster nennen dieselbe Zahl', () => {
  let seed = 762
  const rnd = (): number => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296 }
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] ?? assert.fail('leer')
  const months = ['2025-03', '2025-11', '2026-01', '2026-02', '2026-04', '2026-05', '2026-06', '2026-09', '2027-01', '2027-03']
  const amounts = [4000, 4500, 5000, 6000]
  const steps = () => [{ from: '2024-01', monthlyCents: pick(amounts) }, ...Array.from({ length: Math.floor(rnd() * 4) }, () => ({ from: pick(months), monthlyCents: pick(amounts) }))]
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)).filter((e, i, all) => all.findIndex((x) => x.from === e.from) === i)
  let announced = 0
  for (let run = 0; run < 3000; run++) {
    const split = rnd() < 0.4
    const tenancy = { id: 't1', end: rnd() < 0.2 ? pick(['2025-12-31', '2026-03-31', '2026-06-30', '2027-01-31']) : null, prepayments: steps(), ...(split ? { heatingPrepayments: steps() } : {}), correspondenceAddress: '' }
    const suggested = pick([0, ...amounts, 9000, 10000])
    const st = { ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: suggested, ...(split && suggested > 4000 ? { suggestedHeatingMonthlyCents: pick([2000, 4000]) } : {}) })) }
    const mode = pick(['suggestion', 'custom'] as const)
    const custom = pick([...amounts, 9000, 10000])
    const adjustment: LetterAdjustment = mode === 'custom' ? { mode, cents: custom, ...(split && rnd() < 0.7 ? { heatingCents: pick([2000, 4000, 4500]) } : {}), ...(rnd() < 0.3 ? { from: pick(['2026-02', '2026-05', '2026-07']) } : {}) } : { mode, cents: null, ...(rnd() < 0.3 ? { from: pick(['2026-02', '2026-05', '2026-07']) } : {}) }
    const asOf = pick(['2026-01-15', '2026-03-10', '2026-08-10', '2026-11-30'])
    const settlement = st
    const l = lettersOf(settlement, { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, installation: {}, propertyTexts: {}, asOf, tenancies: [tenancy],
      own: { t1: { texts: { adjustSuggestion: '{VorauszahlungBisher} {Aufteilung}', adjustCustom: '{VorauszahlungBisher} {Aufteilung}' }, adjustment } } }).t1 ?? assert.fail('Anschreiben fehlt')
    const where = JSON.stringify({ run, tenancy, suggested, adjustment, asOf })
    const a = l.adjustment
    if (a.newCents === null) continue
    announced += 1
    const before = a.beforeCents ?? assert.fail(`kein „bisher“: ${where}`)
    const heating = a.heatingCents ?? null
    assert.ok(before !== a.newCents || (heating !== null && a.heatingBeforeCents !== heating), `bisher = neu: ${JSON.stringify(a)} ${where}`)
    assert.equal(plain(l.values.VorauszahlungBisher), plain(euro(before)), where)
    const side = prepaymentBeforeAt({ ...settlement, suggestionWithoutHeating: false }, settlement.statements[0] ?? assert.fail('kein Mieter'), tenancy, a.from ?? assert.fail('kein Monat'), { cents: a.newCents, heatingCents: heating })
    assert.equal(side?.cents, before, where)
    if (heating !== null) {
      assert.equal(side?.heatingCents, a.heatingBeforeCents, where)
      assert.match(plain(l.values.Aufteilung), new RegExp(`\\(bisher ${plain(euro(a.heatingBeforeCents ?? -1)).replace('.', '\\.')}\\)`), where)
    }
  }
  assert.ok(announced > 500, `zu wenige angekündigte Fälle: ${announced}`)
})

// ---------- #316, E26: Anpassung bei Gewerbe ----------

test('#316: Anpassung bei Gewerbe nach Ihrem Vertrag statt § 560 Abs. 4 BGB, Wohnung und ohne Wahl wie heute', () => {
  const tenancy = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }], correspondenceAddress: '' }
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, tenancies: [tenancy], installation: {}, propertyTexts: {}, own: {}, asOf: '2026-11-01' }
  const withKind = (unitKind?: 'gewerbe' | 'wohnung') => ({ ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, suggestedMonthlyCents: 5000, ...(unitKind ? { unitKind } : {}) })) })
  const shop = lettersOf(withKind('gewerbe'), base).t1?.texts.adjustSuggestion ?? assert.fail('kein Anschreiben')
  assert.match(shop, /nach Ihrem Vertrag ab Januar 2027/)
  assert.doesNotMatch(shop, /§ 560/)
  assert.match(lettersOf(withKind('wohnung'), base).t1?.texts.adjustSuggestion ?? '', /gemäß § 560 Abs\. 4 BGB/)
  assert.match(lettersOf(withKind(), base).t1?.texts.adjustSuggestion ?? '', /gemäß § 560 Abs\. 4 BGB/)
})

// ---------- Umsatzsteuer: Anschreiben und Rechnung (#316, S1-6b) ----------
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { caseC, caseCOption, VAT_CASE_YEAR, type OptionVariant } from '../testing/vatCases.ts'
import { invoiceFooter, invoiceLines, invoiceMark, invoiceSummary, isVatInvoice } from '../../shared/letter.ts'

const vatLetters = (o: OptionVariant = {}, option = true, taxNumber: string | null = '12/345/67890') => {
  const src = option ? caseCOption(o) : caseC({ option: false })
  const s = computeSettlement(snapshotOf(src, VAT_CASE_YEAR))
  const letters = lettersOf(s, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30, taxNumber }, property: null,
    tenancies: src.tenancies.map((t) => ({ id: t.id, end: t.end, prepayments: t.prepayments, correspondenceAddress: '' })),
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-01',
  })
  return { s, letters }
}
const stOf = (s: ReturnType<typeof computeSettlement>, id: string) => s.statements.find((st) => st.tenancyId === id) ?? assert.fail(`${id} fehlt`)

test('USt: Anschreiben Laden C1: Kosten 2.737,00 €, Ergebnis netto 100,00 € und Steuer 19,00 €, Steuernummer', () => {
  const l = vatLetters().letters['t-laden'] ?? assert.fail('kein Anschreiben')
  assert.equal(plain(l.values.Kosten), '2.737,00 €')
  assert.equal(plain(l.values.Betrag), '119,00 €')
  assert.equal(plain(l.values.ErgebnisNetto), '100,00 €')
  assert.equal(plain(l.values.ErgebnisUmsatzsteuer), '19,00 €')
  assert.equal(l.values.SteuernummerVermieter, '12/345/67890')
  assert.equal(l.values.Rechnungsnummer, '', 'vor S1-7 gibt es keine Rechnungsnummer')
})

test('USt: Vorschlag netto (adjustment.basis net) steht im Brief mit „zuzüglich Umsatzsteuer“', () => {
  const l = vatLetters().letters['t-laden'] ?? assert.fail('kein Anschreiben')
  assert.equal(l.adjustment.basis, 'net')
  assert.equal(plain(l.values.VorauszahlungNeu), '192,00 € zuzüglich Umsatzsteuer')
  assert.match(plain(l.texts.adjustSuggestion), /auf 192,00 € zuzüglich Umsatzsteuer angepasst/)
})

test('USt: Vorschlag brutto bei nicht vereinbartem Zuschlag ohne Zusatz', () => {
  const vat = [{ from: '2020-01', treatment: 'opted' as const, onTop: 'no' as const, amountsBasis: 'gross' as const, optedAreaM2: null, endReason: null, consentOn: null }]
  const l = vatLetters({ vat }).letters['t-laden'] ?? assert.fail('kein Anschreiben')
  assert.equal(plain(l.values.VorauszahlungNeu), '209,00 €')
})

test('USt: Wohnungsmieter W1 im Objekt mit Laden: Werte wie ohne Umsatzsteuer, neue Platzhalter leer', () => {
  const withShop = vatLetters().letters['t-w1'] ?? assert.fail('kein Anschreiben')
  const without = vatLetters({}, false).letters['t-w1'] ?? assert.fail('kein Anschreiben')
  assert.deepEqual(withShop.texts, without.texts)
  for (const f of ['Rechnungsnummer', 'ErgebnisNetto', 'ErgebnisUmsatzsteuer', 'SteuernummerVermieter'] as const) assert.equal(withShop.values[f], '', f)
  assert.equal(plain(withShop.values.Kosten), plain(euro(stOf(vatLetters().s, 't-w1').totalShareCents)))
})

test('USt: Druck Laden C1: Rechnung mit Summe netto, Steuer 19 % auf 2.300,00, brutto, Vorauszahlungen netto, Steuer, brutto', () => {
  const st = stOf(vatLetters().s, 't-laden')
  assert.equal(isVatInvoice(st), true)
  assert.deepEqual(invoiceSummary(st).map((r) => [plain(r.label), r.cents]), [
    ['Entgelt (Summe netto)', 230000],
    ['Umsatzsteuer 19 % auf 2.300,00 €', 43700],
    ['Rechnungsbetrag brutto', 273700],
    ['Vorauszahlungen netto', 240000],
    ['Umsatzsteuer auf die Vorauszahlungen', 45600],
    ['Vorauszahlungen brutto', 285600],
    ['Guthaben netto', 10000],
    ['Umsatzsteuer im Guthaben', 1900],
    ['Guthaben brutto', 11900],
  ])
  const lines = invoiceLines(st)
  assert.equal(lines.reduce((a, l) => a + l.grossCents, 0), st.totalShareCents)
  assert.equal(lines.reduce((a, l) => a + l.vatCents, 0), 20400)
  for (const l of lines) assert.equal(l.grossCents - l.vatCents, l.netCents)
})

test('USt: C1b zieht nur „bereits gezahlt 2.856,00 €“ ab, ohne Steuer der Vorauszahlungen, Ergebnis nur brutto', () => {
  const st = stOf(vatLetters({ invoiced: false }).s, 't-laden')
  assert.deepEqual(invoiceSummary(st).map((r) => [plain(r.label), r.cents]).slice(3), [['bereits gezahlt', 285600], ['Guthaben', 11900]])
})

test('USt: offene Abrechnung druckt „Entwurf, keine Rechnung“; Fußsatz erst mit Rechnungsnummer, wörtlich', () => {
  const st = stOf(vatLetters().s, 't-laden')
  assert.equal(invoiceMark(st, false), 'Entwurf, keine Rechnung')
  assert.equal(invoiceMark(st, true), 'Keine Rechnung im Sinne des § 14 UStG (Rechnungsnummer fehlt)')
  assert.equal(invoiceFooter(st, true), '')
  const issued = { ...st, invoice: { number: 'LW-2025-B-0001', kind: 'B' as const, issuedAt: '2026-03-01', corrects: null, eInvoiceFile: 'x.xml' } }
  assert.equal(invoiceFooter(issued, true), 'Diese Abrechnung ist eine Rechnung. Die maßgebliche Fassung ist die E-Rechnung Nr. LW-2025-B-0001.')
  assert.equal(invoiceFooter(issued, false), 'Diese Abrechnung ist eine Rechnung im Sinne des § 14 UStG.')
})

test('USt: Wohnungsmieter drucken wie heute: keine Rechnung, kein Vermerk', () => {
  const st = stOf(vatLetters().s, 't-w1')
  assert.equal(isVatInvoice(st), false)
  assert.equal(invoiceMark(st, false), null)
  assert.deepEqual(invoiceSummary(st), [])
})

// ---------- Durchsicht von S1-6b: eine Rechnung, ein Netto, Vorzeichen, offene Vorauszahlungen, Vermerk ----------
import { invoiceColumns, invoiceNotes, INVOICE_NO_NUMBER_MARK, vatIdentLabel } from '../../shared/letter.ts'
const optedStep = (from: string, over: Partial<NonNullable<OptionVariant['vat']>[number]> = {}): NonNullable<OptionVariant['vat']> =>
  [{ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null, ...over }]
const summaryOf = (o: OptionVariant) => {
  const st = stOf(vatLetters(o).s, 't-laden')
  return { st, rows: invoiceSummary(st).map((r) => [plain(r.label), r.cents] as const) }
}

test('Durchsicht M1: „zuzüglich“ (C1): Spalten Vorsteuer und Entgelt, darunter Entgelt, Umsatzsteuer auf, Rechnungsbetrag', () => {
  const { st, rows } = summaryOf({})
  assert.equal(invoiceColumns(st), true)
  assert.deepEqual(rows.slice(0, 3), [['Entgelt (Summe netto)', 230000], ['Umsatzsteuer 19 % auf 2.300,00 €', 43700], ['Rechnungsbetrag brutto', 273700]])
  // Die Spalte netto der Zeilen ergibt genau das Entgelt der Zusammenfassung.
  assert.equal(invoiceLines(st).reduce((a, l) => a + l.netCents, 0), 230000)
  assert.ok(!rows.some(([l]) => l.startsWith('darin Umsatzsteuer')), 'die Vorsteuer heißt nie „darin Umsatzsteuer“')
})

test('Durchsicht M1: „enthalten“ (C6): keine Spalten, Summe Ihrer Kosten brutto, darin Umsatzsteuer, Entgelt netto', () => {
  const { st, rows } = summaryOf({ vat: optedStep('2020-01', { onTop: 'no', amountsBasis: 'gross' }) })
  assert.equal(invoiceColumns(st), false)
  assert.deepEqual(rows.slice(0, 3), [['Summe Ihrer Kosten (brutto)', 250400], ['darin Umsatzsteuer 19 %', 39980], ['Entgelt netto', 210420]])
  assert.deepEqual(rows.slice(3, 6), [['Vorauszahlungen netto', 201684], ['Umsatzsteuer in den Vorauszahlungen', 38316], ['Vorauszahlungen brutto', 240000]])
  // Kein zweiter Nettowert: 2.300,00 (Kosten ohne Vorsteuer) steht nirgends.
  assert.ok(!rows.some(([, c]) => c === 230000))
})

test('Durchsicht M2, S1: G1 (Option ab Juli): Teile mit eigenem Wort, steuerfreier Teil hergeleitet, Spalten entfallen', () => {
  const { st, rows } = summaryOf({ vat: optedStep('2025-07') })
  assert.equal(invoiceColumns(st), false, 'die Spalte netto passte nicht zur Zusammenfassung (E24)')
  assert.deepEqual(rows, [
    ['Ihre Kosten (brutto)', 250400],
    ['davon steuerfrei nach § 4 Nr. 12 UStG', 125200],
    ['davon steuerpflichtig', 125200],
    ['abzüglich Vorsteuer aus den Rechnungen, anteilig', 10200],
    ['Entgelt (Summe netto)', 115000],
    ['Umsatzsteuer 19 % auf 1.150,00 €', 21850],
    ['zuzüglich steuerfreier Teil', 125200],
    ['Rechnungsbetrag brutto', 262050],
    ['Vorauszahlungen netto', 240000],
    ['Umsatzsteuer auf die Vorauszahlungen', 22800],
    ['Vorauszahlungen brutto', 262800],
    ['Nachzahlung netto', 200],
    ['Erstattung Umsatzsteuer', 950],
    ['Guthaben', 750],
  ])
  assert.deepEqual(invoiceNotes(st), [], 'Nachprüfung: die Zeile „zuzüglich steuerfreier Teil“ ersetzt den Satz')
})

test('Durchsicht M2: Platzhalter des Briefs bei G1 tragen je ihr Wort, bei gleichem Vorzeichen nur den Betrag', () => {
  const g1 = vatLetters({ vat: optedStep('2025-07') }).letters['t-laden'] ?? assert.fail('kein Anschreiben')
  assert.equal(plain(g1.values.ErgebnisNetto), 'Nachzahlung 2,00 €')
  assert.equal(plain(g1.values.ErgebnisUmsatzsteuer), 'Erstattung 9,50 €')
  const c1 = vatLetters().letters['t-laden'] ?? assert.fail('kein Anschreiben')
  assert.equal(plain(c1.values.ErgebnisNetto), '100,00 €')
})

test('Durchsicht S2: „Umsatzsteuer im Guthaben“, „in der Nachzahlung“, „im Ergebnis“', () => {
  const wordsOf = (o: OptionVariant) => summaryOf(o).rows.map(([l]) => l).filter((l) => l.startsWith('Umsatzsteuer i'))
  assert.deepEqual(wordsOf({}), ['Umsatzsteuer im Guthaben'])
  assert.deepEqual(wordsOf({ vat: optedStep('2020-01', { onTop: 'no', amountsBasis: 'gross' }) }), ['Umsatzsteuer in den Vorauszahlungen', 'Umsatzsteuer in der Nachzahlung'])
  // Alle Vorzeichen des Ergebnisses an einem Stand mit nachgestelltem Saldo: gleiches Vorzeichen „im/in der“, ausgeglichen
  // „im Ergebnis“, verschiedenes je ein eigenes Wort.
  const st = stOf(vatLetters().s, 't-laden')
  const c = st.charge ?? assert.fail('kein charge')
  const tail = (net: number, vat: number) => invoiceSummary({ ...st, charge: { ...c, balance: { grossCents: net + vat, netCents: net, vatCents: vat } } }).slice(-3).map((r) => [plain(r.label), r.cents])
  assert.deepEqual(tail(10000, 1900), [['Guthaben netto', 10000], ['Umsatzsteuer im Guthaben', 1900], ['Guthaben brutto', 11900]])
  assert.deepEqual(tail(-10000, -1900), [['Nachzahlung netto', 10000], ['Umsatzsteuer in der Nachzahlung', 1900], ['Nachzahlung brutto', 11900]])
  assert.deepEqual(tail(0, 0), [['Ergebnis netto', 0], ['Umsatzsteuer im Ergebnis', 0], ['Ergebnis brutto', 0]])
  assert.deepEqual(tail(-200, 950), [['Nachzahlung netto', 200], ['Erstattung Umsatzsteuer', 950], ['Guthaben', 750]])
  assert.deepEqual(tail(200, -950), [['Guthaben netto', 200], ['Nachzahlung Umsatzsteuer', 950], ['Nachzahlung', 750]])
  assert.deepEqual(tail(-950, 950), [['Nachzahlung netto', 950], ['Erstattung Umsatzsteuer', 950], ['Ergebnis', 0]])
})

const signed = (st: Parameters<typeof invoiceSummary>[0]) => invoiceSummary(st).map((r) => [plain(r.label), r.sign ?? '', r.cents, r.strong === true] as const)

test('Nachprüfung M3: Dezember offen (C1): Rechenweg mit Richtung bis zum Ergebnis wie im Brief', () => {
  const { s, letters } = vatLetters({ unpaid: ['2025-12'] })
  const st = stOf(s, 't-laden')
  assert.deepEqual(signed(st).slice(2), [
    ['Rechnungsbetrag brutto', '', 273700, true],
    ['abzüglich gezahlte Vorauszahlungen', '−', 261800, false],
    ['davon netto', '', 220000, false],
    ['davon Umsatzsteuer', '', 41800, false],
    ['noch zu zahlen laut Rechnung', '', 11900, false],
    ['abzüglich vereinbarte, noch nicht gezahlte Vorauszahlungen (im Mietkonto offen)', '−', 23800, false],
    ['Ergebnis der Abrechnung: Guthaben', '', 11900, true],
  ])
  assert.equal(plain((letters['t-laden'] ?? assert.fail('kein Anschreiben')).values.Betrag), '119,00 €')
  assert.deepEqual(invoiceNotes(st).map(plain), [
    'Abgesetzt sind die gezahlten Vorauszahlungen mit ihrer Umsatzsteuer (§ 14 Abs. 5 Satz 2 UStG).',
    'Die Vorauszahlungen über 238,00 € sind noch offen; mit dem Guthaben verrechnet bleiben 119,00 € zu zahlen.',
  ])
})

test('Nachprüfung M3: C6 mit offenem Dezember: zu zahlen 304,00, abzüglich offen 200,00, Nachzahlung 104,00', () => {
  const st = stOf(vatLetters({ vat: optedStep('2020-01', { onTop: 'no', amountsBasis: 'gross' }), unpaid: ['2025-12'] }).s, 't-laden')
  assert.deepEqual(signed(st).slice(-6), [
    ['abzüglich gezahlte Vorauszahlungen', '−', 220000, false],
    ['davon netto', '', 184877, false],
    ['davon Umsatzsteuer', '', 35123, false],
    ['noch zu zahlen laut Rechnung', '', 30400, false],
    ['abzüglich vereinbarte, noch nicht gezahlte Vorauszahlungen (im Mietkonto offen)', '−', 20000, false],
    ['Ergebnis der Abrechnung: Nachzahlung', '', 10400, true],
  ])
  assert.equal(plain(invoiceNotes(st)[1]), 'Die Vorauszahlungen über 200,00 € sind noch offen; zusammen mit der Nachzahlung sind 304,00 € zu zahlen.')
})

test('Nachtrag M3: direkt vor „abzüglich gezahlte …“ steht der Rechnungsbetrag brutto, auch bei „enthalten“ und G1', () => {
  const cases = [
    vatLetters({ unpaid: ['2025-12'] }),
    vatLetters({ vat: optedStep('2020-01', { onTop: 'no', amountsBasis: 'gross' }), unpaid: ['2025-12'] }),
    vatLetters({ vat: optedStep('2025-07'), unpaid: ['2025-12'] }),
    vatLetters({ unpaid: ['2025-12'], invoiced: false }),
  ]
  for (const { s } of cases) {
    const st = stOf(s, 't-laden')
    const rows = signed(st)
    const i = rows.findIndex(([l]) => l.startsWith('abzüglich gezahlte') || l === 'abzüglich bereits gezahlt')
    assert.ok(i > 0, 'Abzugszeile fehlt')
    assert.deepEqual(rows[i - 1], ['Rechnungsbetrag brutto', '', (st.charge ?? assert.fail('kein charge')).costsCents, true])
    assert.equal(rows.filter(([l]) => l === 'Rechnungsbetrag brutto').length, 1)
  }
})

test('Nachprüfung M3: Richtungswörter über alle Lagen (erstatten, ausgeglichen, zuzüglich)', () => {
  const st = stOf(vatLetters({ unpaid: ['2025-12'] }).s, 't-laden')
  const c = st.charge ?? assert.fail('kein charge')
  // Gezahlt, offen und Kosten nachgestellt; Saldo = gezahlt + offen − Kosten.
  const at = (paid: number, open: number) => {
    const charge = { ...c, prepayment: { ...c.prepayment, grossCents: paid, openGrossCents: open }, balance: { ...c.balance, grossCents: paid + open - c.costsCents } }
    const x = { ...st, charge }
    return { rows: signed(x).slice(-3).map(([l, sg, cents]) => [l, sg, cents]), note: plain(invoiceNotes(x).at(-1)) }
  }
  // Gezahlt über den Kosten: zu erstatten, das Offene kommt hinzu.
  assert.deepEqual(at(283700, 23800), {
    rows: [['zu erstatten laut Rechnung', '', 10000], ['zuzüglich vereinbarte, noch nicht gezahlte Vorauszahlungen (im Mietkonto offen)', '+', 23800], ['Ergebnis der Abrechnung: Guthaben', '', 33800]],
    note: 'Die Vorauszahlungen über 238,00 € sind noch offen; mit dem Guthaben verrechnet bleiben 100,00 € zu erstatten.',
  })
  // Gezahlt genau die Kosten.
  assert.deepEqual(at(273700, 23800).rows[0], ['laut Rechnung ausgeglichen', '', 0])
  assert.equal(at(273700, 23800).note, 'Die Vorauszahlungen über 238,00 € sind noch offen; mit dem Guthaben verrechnet ist nichts mehr zu zahlen.')
  // Ergebnis ausgeglichen: das Offene ist genau zu zahlen.
  assert.deepEqual(at(249900, 23800).rows[2], ['Ergebnis der Abrechnung: ausgeglichen', '', 0])
  assert.equal(at(249900, 23800).note, 'Die Vorauszahlungen über 238,00 € sind noch offen und zu zahlen.')
})

test('Nachprüfung N1: Fundstelle § 14 Abs. 5 Satz 2 UStG nur mit Rechnung über die Vorauszahlungen', () => {
  const st = stOf(vatLetters({ unpaid: ['2025-12'] }).s, 't-laden')
  assert.match(invoiceNotes(st)[0] ?? '', /§ 14 Abs\. 5 Satz 2 UStG/)
  const c1b = stOf(vatLetters({ unpaid: ['2025-12'], invoiced: false }).s, 't-laden')
  assert.ok(!invoiceNotes(c1b).some((n) => n.includes('§ 14')), 'C1b ohne Fundstelle')
  // Auch nachgestellt mit offenem Betrag ohne `invoiced`: keine Fundstelle, „bereits gezahlt“ statt netto und Steuer.
  const c = st.charge ?? assert.fail('kein charge')
  const plainC1b = { ...st, charge: { ...c, prepayment: { ...c.prepayment, invoiced: false } } }
  assert.ok(!invoiceNotes(plainC1b).some((n) => n.includes('§ 14')))
  assert.deepEqual(signed(plainC1b).slice(3, 5).map(([l, sg]) => [l, sg]), [['abzüglich bereits gezahlt', '−'], ['noch zu zahlen laut Rechnung', '']])
})

test('Durchsicht M4: offen „Entwurf, keine Rechnung“, abgeschlossen ohne Nummer „Keine Rechnung … (Rechnungsnummer fehlt)“, mit Nummer nichts', () => {
  const st = stOf(vatLetters().s, 't-laden')
  assert.equal(invoiceMark(st, false), 'Entwurf, keine Rechnung')
  assert.equal(invoiceMark(st, true), 'Keine Rechnung im Sinne des § 14 UStG (Rechnungsnummer fehlt)')
  assert.equal(INVOICE_NO_NUMBER_MARK, 'Keine Rechnung im Sinne des § 14 UStG (Rechnungsnummer fehlt)')
  const issued = { ...st, invoice: { number: 'LW-2025-B-0001', kind: 'B' as const, issuedAt: '2026-03-01', corrects: null, eInvoiceFile: null } }
  assert.equal(invoiceMark(issued, true), null)
  assert.equal(invoiceMark(stOf(vatLetters().s, 't-w1'), true), null)
})

test('Durchsicht K1: Kopfzeile „USt-IdNr.“ für eine USt-IdNr., sonst „Steuernummer“', () => {
  assert.equal(vatIdentLabel('DE123456789'), 'USt-IdNr.')
  assert.equal(vatIdentLabel('de 123456789'), 'USt-IdNr.')
  assert.equal(vatIdentLabel('12/345/67890'), 'Steuernummer')
  const l = vatLetters({}, true, null)
  assert.equal(l.letters['t-laden']?.values.SteuernummerVermieter, '')
})

test('Durchsicht K4: Platzhalter der Umsatzsteuer im Vorlagen-Editor nur mit Steuerstaffel bzw. Status', async () => {
  const { fieldsFor, letterVatFieldsFor, installationVatFields } = await import('../../shared/letter.ts')
  const vatIds = ['Rechnungsnummer', 'SteuernummerVermieter', 'ErgebnisNetto', 'ErgebnisUmsatzsteuer']
  const ids = (vat: boolean) => fieldsFor('backPayment', vat).map((f) => f.id)
  assert.deepEqual(ids(false).filter((id) => vatIds.includes(id)), [])
  assert.deepEqual(ids(true).filter((id) => vatIds.includes(id)), vatIds)
  assert.equal(letterVatFieldsFor([{ vat: [] }, {}]), false)
  assert.equal(letterVatFieldsFor([{ vat: optedStep('2025-07', { treatment: 'exempt' }) }]), false)
  assert.equal(letterVatFieldsFor([{}, { vat: optedStep('2025-07') }]), true)
  assert.equal(installationVatFields({}, [{}]), false)
  assert.equal(installationVatFields({ vatStatus: [{ from: '2025-01-01', status: 'none' }] }, []), false)
  assert.equal(installationVatFields({}, [{ vatStatus: [{ from: '2025-01-01', status: 'regular' }] }]), true)
})

// Durchsicht Recht S1-7, R2: Weicht der Stand von der geltenden Rechnung ab (Rücknahme ohne Zustimmung, Berichtigung
// wartet), ist das Papier keine Rechnung; der Vermerk nennt die Rechnung, die maßgeblich bleibt. Auch ohne Steuer im Stand.
test('R2: abweichender Stand druckt „keine Rechnung“ mit der maßgeblichen Rechnung, keinen Fußsatz', () => {
  const st = stOf(vatLetters().s, 't-laden')
  const standing = { ...st, invoiceStanding: { number: 'ABCD-B-2025-EFGH-20270101120000', issuedOn: '2027-01-01' } }
  assert.equal(invoiceMark(standing, true), 'Keine Rechnung: Diese Abrechnung weicht von der Rechnung Nr. ABCD-B-2025-EFGH-20270101120000 vom 01.01.2027 ab. Maßgeblich bleibt diese Rechnung, bis sie berichtigt ist.')
  assert.equal(invoiceFooter(standing, true), '')
  const w1 = { ...stOf(vatLetters().s, 't-w1'), invoiceStanding: standing.invoiceStanding }
  assert.match(invoiceMark(w1, true) ?? '', /^Keine Rechnung: /)
})

// Praxistest 0.22: Das Anschreiben an einen Laden hieß „…, Wohnung EG Laden“. Mit gewählter Art Gewerbe, Stellplatz oder
// Lager nennt die Vorgabe des Betreffs die Art; eine Wohnung und eine Einheit ohne gewählte Art bleiben wie bisher.
test('Praxistest 0.22: Betreff nennt bei Gewerbe die Art statt „Wohnung“', () => {
  const tenancy = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }], correspondenceAddress: '' }
  const base = { settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house, tenancies: [tenancy], installation: {}, propertyTexts: {}, own: {}, asOf: '2026-11-01' }
  const withKind = (unitKind?: 'gewerbe' | 'wohnung' | 'stellplatz') => ({ ...oneStatement, statements: oneStatement.statements.map((x) => ({ ...x, ...(unitKind ? { unitKind } : {}) })) })
  const subject = (k?: 'gewerbe' | 'wohnung' | 'stellplatz') => lettersOf(withKind(k), base).t1?.texts.subject ?? assert.fail('kein Anschreiben')
  assert.equal(subject('gewerbe'), 'Betriebskostenabrechnung 2025, Gewerbeeinheit EG')
  assert.equal(subject('stellplatz'), 'Betriebskostenabrechnung 2025, Stellplatz EG')
  assert.equal(subject('wohnung'), 'Betriebskostenabrechnung 2025, Wohnung EG')
  assert.equal(subject(), 'Betriebskostenabrechnung 2025, Wohnung EG')
})

// #903: Ist am Mietverhältnis eine IBAN hinterlegt, nennt das Guthaben nach dem Auszug ihre letzten vier Stellen (Wortlaut
// wie der Brief zur Kaution, client/src/depositLetter.ts) und bittet nur um Nachricht bei einem anderen Konto; ohne IBAN
// wortgleich wie bisher. Nie die ganze IBAN. Eigene Texte und eingefrorene Anschreiben bleiben, wie sie sind.
test('#903: Guthaben nach dem Auszug nennt die Endung der hinterlegten IBAN, ohne IBAN wie bisher', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const of = (iban: string | undefined, installation: Record<string, string> = {}) => lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: 4000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', end: '2025-08-31', prepayments: [], correspondenceAddress: '', ...(iban === undefined ? {} : { iban }) }],
    installation, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  const before = 'Es ergibt sich ein Guthaben von 40,00 €. Da Ihr Mietverhältnis beendet ist, wird es Ihnen überwiesen; bitte teilen Sie dafür Ihre Bankverbindung mit.'
  for (const none of [undefined, '', '   ']) assert.equal(plain(of(none).texts.creditMovedOut), before)
  const withIban = of('de02 1203 0000 0000 2020 51')
  assert.equal(plain(withIban.texts.creditMovedOut), 'Es ergibt sich ein Guthaben von 40,00 €. Da Ihr Mietverhältnis beendet ist, wird es Ihnen überwiesen; als Ihre Bankverbindung ist das Konto mit der IBAN-Endung 2051 hinterlegt. Bitte teilen Sie mit, falls der Betrag auf ein anderes Konto gehen soll.')
  assert.equal(JSON.stringify(withIban).includes('DE02'), false, 'nie die ganze IBAN, auch nicht in den Werten')
  // Ein eigener Text ohne den Platzhalter bleibt wortgleich
  assert.equal(plain(of('DE02120300000000202051', { creditMovedOut: 'Wir überweisen {Betrag}.' }).texts.creditMovedOut), 'Wir überweisen 40,00 €.')
  // Der Platzhalter gehört nur zum Guthaben nach dem Auszug
  assert.deepEqual(templateProblems('creditMovedOut', '{BankverbindungMieter}'), [])
  assert.equal(templateProblems('credit', '{BankverbindungMieter}').length, 1)
  assert.equal(templateProblems('backPayment', '{BankverbindungMieter}').length, 1)
  // Die Vorschau der Vorlage zeigt den Satz ohne IBAN
  assert.equal(plain(resolveTemplate(DEFAULT_LETTER_TEXTS.creditMovedOut, { ...SAMPLE_LETTER_VALUES, Betrag: '40,00 €' })), before)
})

// #897 Punkt 2: Nach dem Ende des Mietverhältnisses ein neutraler Satz zur Kaution, wenn laut Buchungen (oder ohne Buchungen
// laut gespeichertem Stand) noch eine Kaution in Geld beim Vermieter liegt. Keine Rechtsfolge, keine Verrechnung: Ob die
// Kaution eine Nachforderung sichert, hängt an der Sicherungsabrede (BGH VIII ZR 71/05).
test('#897: Satz zur Kaution nur nach dem Auszug und solange eine Kaution in Geld nicht abgerechnet ist', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const SENTENCE = 'Über Ihre Kaution wird gesondert abgerechnet.'
  type T = Partial<Pick<Tenancy, 'depositCents' | 'depositStatus' | 'depositForm'>> & { end?: string | null }
  const entry = (kind: 'received' | 'refunded' | 'applied', amountCents: number) => ({ id: `${kind}${amountCents}`, tenancyId: 't1', date: '2020-01-01', kind, amountCents, ...(kind === 'applied' ? { purpose: 'settlement' as const } : {}) })
  const of = (balanceCents: number, t: T, deposits: ReturnType<typeof entry>[] | undefined, installation: Record<string, string> = {}) => lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents }] }, {
    settings: { landlordName: 'Max', iban: 'DE02120300000000202051', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', prepayments: [], correspondenceAddress: '', ...t, end: t.end === undefined ? '2025-08-31' : t.end }],
    ...(deposits === undefined ? {} : { deposits }),
    installation, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  const paid = [entry('received', 150000)]
  // Ausgezogen, Kaution liegt noch: in allen drei Ergebnissen am Ende des Absatzes
  assert.equal(plain(of(-4000, {}, paid).texts.backPayment), `Es ergibt sich eine Nachzahlung von 40,00 €. Bitte überweisen Sie den Betrag innerhalb von 30 Tagen nach Zugang dieser Abrechnung auf das Konto DE02 1203 0000 0000 2020 51 (Max). ${SENTENCE}`)
  assert.equal(plain(of(4000, {}, paid).texts.creditMovedOut), `Es ergibt sich ein Guthaben von 40,00 €. Da Ihr Mietverhältnis beendet ist, wird es Ihnen überwiesen; bitte teilen Sie dafür Ihre Bankverbindung mit. ${SENTENCE}`)
  assert.equal(plain(of(0, {}, paid).texts.balanced), `Ihre Vorauszahlungen decken Ihre Kosten genau; es ergibt sich weder eine Nachzahlung noch ein Guthaben. ${SENTENCE}`)
  assert.equal(plain(of(-4000, { depositForm: 'account' }, paid).texts.backPayment).endsWith(SENTENCE), true)
  assert.equal(plain(of(-4000, { depositForm: 'other' }, paid).texts.backPayment).endsWith(SENTENCE), true)
  // Ohne Buchungen zählt der gespeicherte Stand
  assert.equal(plain(of(-4000, { depositStatus: 'erhalten' }, []).texts.backPayment).endsWith(SENTENCE), true)
  assert.equal(plain(of(-4000, { depositStatus: 'teilweise' }, []).texts.backPayment).endsWith(SENTENCE), true)
  const without = 'Es ergibt sich eine Nachzahlung von 40,00 €. Bitte überweisen Sie den Betrag innerhalb von 30 Tagen nach Zugang dieser Abrechnung auf das Konto DE02 1203 0000 0000 2020 51 (Max).'
  for (const [why, letter] of [
    ['läuft weiter', of(-4000, { end: null }, paid)],
    ['endet erst nach dem Brief', of(-4000, { end: '2026-06-30' }, paid)],
    ['ausgezahlt', of(-4000, {}, [...paid, entry('refunded', 150000)])],
    ['ganz verrechnet', of(-4000, {}, [...paid, entry('applied', 150000)])],
    ['nur vereinbart, nie eingegangen', of(-4000, { depositCents: 150000 }, [])],
    ['gespeichert offen', of(-4000, { depositStatus: 'offen' }, [])],
    ['gespeichert zurückgezahlt', of(-4000, { depositStatus: 'zurückgezahlt' }, [])],
    ['verpfändetes Sparbuch', of(-4000, { depositForm: 'pledged' }, paid)],
    ['Bürgschaft', of(-4000, { depositForm: 'guarantee', depositStatus: 'erhalten' }, [])],
    ['Buchungen unbekannt', of(-4000, { depositStatus: 'erhalten' }, undefined)],
  ] as const) assert.equal(plain(letter.texts.backPayment), without, why)
  // Eigene Texte ohne den Platzhalter bleiben wortgleich
  assert.equal(plain(of(-4000, {}, paid, { backPayment: 'Bitte zahlen Sie {Betrag}.' }).texts.backPayment), 'Bitte zahlen Sie 40,00 €.')
  // Nur in den drei Bausteinen des Ergebnisses
  for (const b of ['creditMovedOut', 'backPayment', 'balanced'] as const) assert.deepEqual(templateProblems(b, '{Kaution}'), [])
  for (const b of ['credit', 'intro', 'closing'] as const) assert.equal(templateProblems(b, '{Kaution}').length, 1)
  // Die Vorschau der Vorlage zeigt ihn nicht: Wer keinen ausgezogenen Mieter hat, merkt nichts.
  assert.equal(SAMPLE_LETTER_VALUES.Kaution, '')
})

// Durchsicht S2: Die Endung steht nur bei einer gültigen IBAN; ein freier Text im Feld ergäbe sonst „IBAN-Endung trag“.
test('#903, Durchsicht S2: nur eine gültige IBAN ergibt die Endung, sonst die Bitte um die Bankverbindung', () => {
  for (const bad of ['siehe Mietvertrag', 'DE12', '123', 'DE02120300000000202052']) assert.equal(tenantAccountText(bad), ASK_ACCOUNT, bad)
  assert.match(tenantAccountText('DE02 1203 0000 0000 2020 51'), /IBAN-Endung 2051 hinterlegt/)
})

// Durchsicht S1 und K3 zum Satz zur Kaution: Bei einem verkauften oder übertragenen Objekt, dessen Mietverhältnis am oder nach
// dem Übergang endet, kann die Kaution auf den Erwerber übergegangen sein (§ 566a BGB): kein Satz. Buchungen nach dem Tag
// des Briefs zählen nicht; eine vorab gebuchte Rückzahlung nähme den Satz sonst zu früh weg.
test('#897, Durchsicht S1 und K3: kein Satz bei Übergang auf den Erwerber; Buchungen nach dem Brief zählen nicht', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const SENTENCE = 'Über Ihre Kaution wird gesondert abgerechnet.'
  const paid = { id: 'r', tenancyId: 't1', date: '2020-01-01', kind: 'received' as const, amountCents: 150000 }
  const of = (property: Property, deposits: (typeof paid | { id: string; tenancyId: string; date: string; kind: 'refunded'; amountCents: number })[]) => lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: -4000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property,
    tenancies: [{ id: 't1', end: '2025-08-31', prepayments: [], correspondenceAddress: '' }],
    deposits, installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  const has = (l: ReturnType<typeof of>) => plain(l.texts.backPayment).endsWith(SENTENCE)
  assert.equal(has(of({ ...house, archivedOn: '2025-08-31', archiveReason: 'verkauft' }, [paid])), false, 'Ende am Übergang')
  assert.equal(has(of({ ...house, archivedOn: '2025-07-01', archiveReason: 'uebertragen' }, [paid])), false, 'Ende nach dem Übergang')
  // Ende vor dem Übergang oder ohne Übergang auf einen anderen: Die Kaution bleibt Sache des Vermieters
  assert.equal(has(of({ ...house, archivedOn: '2025-09-30', archiveReason: 'verkauft' }, [paid])), true, 'Ende vor dem Übergang')
  assert.equal(has(of({ ...house, archivedOn: '2025-08-31', archiveReason: 'selbstgenutzt' }, [paid])), true, 'selbst genutzt')
  // Rückzahlung erst nach dem Tag des Briefs gebucht: Am Tag des Briefs liegt die Kaution noch da
  assert.equal(has(of(house, [paid, { id: 'z', tenancyId: 't1', date: '2026-04-01', kind: 'refunded', amountCents: 150000 }])), true, 'Rückzahlung später')
  assert.equal(has(of(house, [paid, { id: 'z', tenancyId: 't1', date: '2026-03-15', kind: 'refunded', amountCents: 150000 }])), false, 'Rückzahlung am Tag des Briefs')
})

// Durchsicht K2: Die Beschriftung des Chips sagt, dass der Platzhalter einen Satz nach „;“ fortsetzt und klein beginnt.
test('#903, Durchsicht K2: Beschriftung von {BankverbindungMieter} nennt Semikolon und kleinen Anfang', () => {
  const label = LETTER_FIELDS.find((f) => f.id === 'BankverbindungMieter')?.label ?? assert.fail('kein Platzhalter')
  assert.match(label, /nach „;“/)
  assert.match(label, /klein/)
})

// #945: Zahlt der Mieter per SEPA-Lastschrift (`Tenancy.paymentMethod 'lastschrift'`), sagt das Anschreiben bei einer
// Nachzahlung, dass der Betrag zum genannten Tag eingezogen wird (Baustein `backPaymentDebit`), statt um Überweisung zu
// bitten. Die Abrechnung ist dann die Vorabankündigung: Betrag und Fälligkeitstag, mindestens 14 Kalendertage vor dem Einzug
// versandt (SEPA Core Direct Debit Rulebook EPC016-06, PT-04.02). Ohne Angabe (Überweisung) und eingefroren wie bisher.
test('#945: Nachzahlung bei Lastschrift kündigt den Einzug mit Betrag, Tag und IBAN-Endung an', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  type T = Partial<Pick<Tenancy, 'iban' | 'paymentMethod'>>
  const of = (balanceCents: number, t: T, installation: Record<string, string> = {}) => lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents }] }, {
    settings: { landlordName: 'Max', iban: 'DE02120300000000202051', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '', ...t }],
    installation, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  const debit = of(-4000, { paymentMethod: 'lastschrift', iban: 'DE89370400440532013000' })
  assert.equal(debit.debit, true)
  assert.deepEqual(chooseLetterBlocks(debit, -4000, 0).filter((b) => b.startsWith('backPayment')), ['backPaymentDebit'])
  assert.deepEqual(statementBlocks(debit, -4000, 0).filter((b) => b.startsWith('backPayment')), ['backPaymentDebit'])
  // Der Tag entsteht erst beim Druck: Datum des Briefs plus Zahlungsfrist, mindestens 14 Tage
  const print = { date: '2026-03-15', attachments: 0, deadlineDays: 30 }
  assert.equal(plain(renderLetterText(debit.texts.backPaymentDebit, print)),
    'Es ergibt sich eine Nachzahlung von 40,00 €. Sie wird am 14.04.2026 per Lastschrift von Ihrem Konto mit der IBAN-Endung 3000 eingezogen. Bitte melden Sie vorher eine geänderte Bankverbindung.')
  assert.equal(plain(renderLetterText('{Einzugstag}', { ...print, deadlineDays: 7 })), '29.03.2026', 'nie früher als 14 Tage nach dem Brief')
  assert.equal(plain(renderLetterText('{Einzugstag}', { date: '2026-03-15', attachments: 0 })), '14.04.2026', 'ohne Frist 30 Tage')
  assert.equal(JSON.stringify(debit).includes('DE89'), false, 'nie die ganze IBAN')
  // Ohne gültige IBAN am Mietverhältnis nur „von Ihrem Konto“
  assert.equal(plain(renderLetterText(of(-4000, { paymentMethod: 'lastschrift' }).texts.backPaymentDebit, print)).includes('per Lastschrift von Ihrem Konto eingezogen.'), true)
  // Guthaben und ausgeglichen wie bisher
  assert.deepEqual(chooseLetterBlocks(of(4000, { paymentMethod: 'lastschrift' }), 4000, 0).filter((b) => b.startsWith('credit')), ['credit'])
  // Überweisung (auch ohne Angabe): wie bisher, Werte und Texte unverändert
  for (const t of [{}, { paymentMethod: 'ueberweisung' as const }]) {
    const transfer = of(-4000, { iban: 'DE89370400440532013000', ...t })
    assert.equal(transfer.debit, undefined)
    assert.deepEqual(chooseLetterBlocks(transfer, -4000, 0).filter((b) => b.startsWith('backPayment')), ['backPayment'])
    assert.equal(Object.hasOwn(transfer.values, 'Einzugskonto'), false)
  }
  // Ein vorher eingefrorenes Anschreiben kennt weder Angabe noch Baustein: Es druckt die Nachzahlung wie zugestellt.
  const { debit: _debit, ...frozen } = debit
  const old = { ...frozen, texts: Object.fromEntries(Object.entries(frozen.texts).filter(([b]) => b !== 'backPaymentDebit')) as typeof frozen.texts }
  assert.deepEqual(chooseLetterBlocks(old, -4000, 0).filter((b) => b.startsWith('backPayment')), ['backPayment'])
  // Platzhalter nur in diesem Baustein; ein eigener Text gilt
  assert.deepEqual(templateProblems('backPaymentDebit', '{Einzugstag} {Einzugskonto} {Betrag} {Kaution}'), [])
  assert.equal(templateProblems('backPayment', '{Einzugstag}').length, 1)
  assert.equal(templateProblems('credit', '{Einzugskonto}').length, 1)
  assert.equal(plain(of(-4000, { paymentMethod: 'lastschrift' }, { backPaymentDebit: 'Wir buchen {Betrag} ab.' }).texts.backPaymentDebit), 'Wir buchen 40,00 € ab.')
  // Vorschau der Vorlage: mit Beispiel
  assert.equal(plain(resolveTemplate(DEFAULT_LETTER_TEXTS.backPaymentDebit, SAMPLE_LETTER_VALUES)).includes('{'), false)
})

// #945, Durchsicht: Ein eigener Text zur Nachzahlung (Vorlage, Objekt oder Mieter) gilt bei Lastschrift nicht; steht auf keiner
// Ebene ein eigener zu „Nachzahlung bei Lastschrift“, druckt die Vorgabe, und „Zu prüfen“ soll es sagen. Übertragen wird nichts.
test('#945: eigener Text zur Nachzahlung gilt bei Lastschrift nicht (backPaymentTextUnused)', () => {
  assert.equal(backPaymentTextUnused({ installation: { backPayment: 'Eigener Satz' }, property: null, own: null }), true)
  assert.equal(backPaymentTextUnused({ installation: {}, property: { backPayment: 'Objekt' }, own: {} }), true)
  assert.equal(backPaymentTextUnused({ installation: {}, property: null, own: { backPayment: 'Mieter' } }), true, 'auch der des Mieters wird nicht übertragen')
  assert.equal(backPaymentTextUnused({ installation: { backPayment: 'Eigener Satz' }, property: { backPaymentDebit: 'Lastschrift' }, own: null }), false)
  assert.equal(backPaymentTextUnused({ installation: { backPayment: 'Eigener Satz' }, property: null, own: { backPaymentDebit: '' } }), false, 'bewusst geleert ist eigener Text')
  assert.equal(backPaymentTextUnused({ installation: {}, property: null, own: null }), false)
  // Der Brief nimmt den eigenen Text zur Nachzahlung nicht in den Baustein der Lastschrift
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const letter = lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: -4000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house,
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '', paymentMethod: 'lastschrift' }],
    installation: { backPayment: 'Bitte zahlen Sie {Betrag} bar.' }, propertyTexts: {}, own: { t1: { texts: { backPayment: 'Mieter zahlt bar.' }, adjustment: null } }, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  assert.match(plain(letter.texts.backPaymentDebit), /per Lastschrift/)
})

// #1013: Aufrechnung eines Guthabens gegen offene Grundmiete im Anschreiben. Der Baustein `creditOffset` ist nie
// vorgewählt: Er erscheint nur, wenn am Mieter die Aufrechnung gewählt ist (`TenancyLetter.offset`), die Abrechnung ein
// Guthaben ergibt und am Tag des Briefs Grundmiete eines fälligen Monats offen ist (`LetterSource.openBaseRent`). Die
// Monate stehen einzeln da, älteste zuerst, bis das Guthaben aufgebraucht ist (§ 396 Abs. 1 BGB: Der Aufrechnende bestimmt).
test('#1013: Aufrechnung nur bei Wahl, Guthaben und offener Grundmiete; Monate einzeln, älteste zuerst', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  type Open = readonly { month: string; cents: number }[]
  const of = (balanceCents: number, open: Open | undefined, chosen: boolean, over: { end?: string | null; prepaymentArrears?: boolean; installation?: Record<string, string> } = {}) =>
    lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents }], ...(over.prepaymentArrears ? { prepaymentArrears: [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', agreedCents: 1200, paidCents: 0, openCents: 1200 }] } : {}) }, {
      settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
      property: house,
      tenancies: [{ id: 't1', end: over.end ?? null, prepayments: [], correspondenceAddress: '' }],
      installation: over.installation ?? {}, propertyTexts: {}, own: chosen ? { t1: { texts: {}, adjustment: null, offset: true } } : {}, asOf: '2026-03-15',
      ...(open === undefined ? {} : { openBaseRent: { t1: open } }),
    }).t1 ?? assert.fail('kein Anschreiben')
  const twoMonths: Open = [{ month: '2026-01', cents: 50000 }, { month: '2026-02', cents: 50000 }]
  const blockOf = (l: ReturnType<typeof of>, balance: number) => chooseLetterBlocks(l, balance, 0).filter((b) => b.startsWith('credit'))

  // Guthaben größer als die offene Grundmiete: beide Monate, der Rest wird erstattet
  const more = of(120000, twoMonths, true)
  assert.deepEqual(more.offset, { months: twoMonths, cents: 100000, creditCents: 120000, openAfterCents: 0 })
  assert.deepEqual(blockOf(more, 120000), ['creditOffset'])
  assert.deepEqual(statementBlocks(more, 120000, 0).filter((b) => b.startsWith('credit')), ['creditOffset'])
  assert.equal(plain(more.texts.creditOffset),
    'Es ergibt sich ein Guthaben von 1.200,00 €. Gegen Ihren Anspruch darauf rechne ich hiermit mit der offenen Grundmiete für Januar 2026 in Höhe von 500,00 € und für Februar 2026 in Höhe von 500,00 € auf. Den verbleibenden Betrag von 200,00 € erstatte ich Ihnen.')
  // Guthaben kleiner: der älteste Monat ganz, der nächste zum Teil, danach bleibt Grundmiete offen
  const less = of(70000, twoMonths, true)
  assert.deepEqual(less.offset, { months: [{ month: '2026-01', cents: 50000 }, { month: '2026-02', cents: 20000 }], cents: 70000, creditCents: 70000, openAfterCents: 30000 })
  assert.match(plain(less.texts.creditOffset), /für Januar 2026 in Höhe von 500,00 € und für Februar 2026 in Höhe von 200,00 € auf\./)
  assert.match(plain(less.texts.creditOffset), /Von der offenen Grundmiete bleiben danach 300,00 € offen\. Bitte überweisen Sie diesen Betrag innerhalb von 30 Tagen nach Zugang dieses Schreibens\.$/)
  // Genau gleich: ausgeglichen
  const same = of(50000, [{ month: '2026-01', cents: 50000 }], true)
  assert.match(plain(same.texts.creditOffset), /für Januar 2026 in Höhe von 500,00 € auf\. Damit sind Ihr Guthaben und die genannte Miete ausgeglichen\.$/)
  // Auch nach dem Auszug: Die Aufrechnung ersetzt dann „Guthaben nach dem Auszug“
  const moved = of(120000, twoMonths, true, { end: '2025-12-31' })
  assert.equal(moved.ended, true)
  assert.deepEqual(blockOf(moved, 120000), ['creditOffset'])

  // Nie vorgewählt: ohne Wahl wie bisher, Werte und Texte ohne die neuen Platzhalter
  const unchosen = of(120000, twoMonths, false)
  assert.equal(unchosen.offset, undefined)
  assert.deepEqual(blockOf(unchosen, 120000), ['credit'])
  assert.equal(Object.hasOwn(unchosen.values, 'Aufrechnung'), false)
  assert.equal(Object.hasOwn(unchosen.values, 'AufrechnungRest'), false)
  // Gewählt, aber nicht möglich: Nachzahlung, ausgeglichen, keine offene Grundmiete, keine Angabe
  for (const [balance, open] of [[-4000, twoMonths], [0, twoMonths], [120000, []], [120000, undefined]] as const) {
    const l = of(balance, open, true)
    assert.equal(l.offset, undefined, `${balance} ${JSON.stringify(open)}`)
    assert.equal(chooseLetterBlocks(l, balance, 0).includes('creditOffset'), false)
  }
  // Gegenprüfung 2: Rechnet die Abrechnung offene Vorauszahlungen als gezahlt an („vereinbarte ansetzen“), steckt ein Teil des
  // Guthabens in Geld, das der Mieter nie gezahlt hat; dann keine Aufrechnung.
  assert.equal(of(120000, twoMonths, true, { prepaymentArrears: true }).offset, undefined)
  // Ein vorher eingefrorenes Anschreiben kennt den Baustein nicht
  const { offset: _o, ...frozen } = more
  assert.deepEqual(blockOf(frozen, 120000), ['credit'])

  // Platzhalter nur in diesem Baustein; ein eigener Text gilt
  assert.deepEqual(templateProblems('creditOffset', '{Betrag} {Aufrechnung} {AufrechnungRest}'), [])
  assert.equal(templateProblems('credit', '{Aufrechnung}').length, 1)
  assert.equal(templateProblems('creditMovedOut', '{AufrechnungRest}').length, 1)
  assert.equal(plain(of(120000, twoMonths, true, { installation: { creditOffset: 'Aufgerechnet {Aufrechnung}.' } }).texts.creditOffset), 'Aufgerechnet für Januar 2026 in Höhe von 500,00 € und für Februar 2026 in Höhe von 500,00 €.')
  assert.equal(plain(resolveTemplate(DEFAULT_LETTER_TEXTS.creditOffset, SAMPLE_LETTER_VALUES)).includes('{'), false)
  assert.equal(LETTER_BLOCK_IDS.includes('creditOffset'), true)
})

// Durchsicht S5: Nach dem Auszug ersetzt `creditOffset` den Baustein `creditMovedOut`; die Sätze zur Bankverbindung des
// Mieters und zur Kaution bleiben. Bleibt Grundmiete offen, nennt der Satz Frist und Konto wie `backPayment`.
test('#1013 S5: Aufrechnung nach dem Auszug behält Bankverbindung und Kaution; ein Rest nennt Frist und Konto', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const of = (balanceCents: number, end: string | null, iban: string) => lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents }] }, {
    settings: { landlordName: 'Max', iban, paymentDeadlineDays: 14 },
    property: house,
    tenancies: [{ id: 't1', end, prepayments: [], correspondenceAddress: '', iban: 'DE89370400440532013000' }],
    deposits: [{ id: 'd1', tenancyId: 't1', date: '2020-01-01', kind: 'received', amountCents: 150000 }],
    installation: {}, propertyTexts: {}, own: { t1: { texts: {}, adjustment: null, offset: true } }, asOf: '2026-03-15',
    openBaseRent: { t1: [{ month: '2025-11', cents: 50000 }] },
  }).t1 ?? assert.fail('kein Anschreiben')
  // Guthaben bleibt: Erstattung mit der Bankverbindung des Mieters, dann der Satz zur Kaution
  assert.equal(plain(of(80000, '2025-12-31', '').texts.creditOffset),
    'Es ergibt sich ein Guthaben von 800,00 €. Gegen Ihren Anspruch darauf rechne ich hiermit mit der offenen Grundmiete für November 2025 in Höhe von 500,00 € auf. Den verbleibenden Betrag von 300,00 € überweise ich Ihnen; als Ihre Bankverbindung ist das Konto mit der IBAN-Endung 3000 hinterlegt. Bitte teilen Sie mit, falls der Betrag auf ein anderes Konto gehen soll. Über Ihre Kaution wird gesondert abgerechnet.')
  // Grundmiete bleibt offen: Frist und Konto wie bei der Nachzahlung
  assert.equal(plain(of(20000, '2025-12-31', 'DE02120300000000202051').texts.creditOffset),
    'Es ergibt sich ein Guthaben von 200,00 €. Gegen Ihren Anspruch darauf rechne ich hiermit mit der offenen Grundmiete für November 2025 in Höhe von 200,00 € auf. Von der offenen Grundmiete bleiben danach 300,00 € offen. Bitte überweisen Sie diesen Betrag innerhalb von 14 Tagen nach Zugang dieses Schreibens auf das Konto DE02 1203 0000 0000 2020 51 (Max). Über Ihre Kaution wird gesondert abgerechnet.')
  // Laufendes Mietverhältnis: Erstattung wie bisher, kein Satz zur Kaution
  assert.equal(plain(of(80000, null, '').texts.creditOffset).endsWith('Den verbleibenden Betrag von 300,00 € erstatte ich Ihnen.'), true)
})

test('#1013: drei Monate stehen als Aufzählung mit „und“ vor dem letzten', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const l = lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: 90000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: house,
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: { t1: { texts: {}, adjustment: null, offset: true } }, asOf: '2026-03-15',
    openBaseRent: { t1: [{ month: '2025-12', cents: 30000 }, { month: '2026-01', cents: 30000 }, { month: '2026-02', cents: 30000 }] },
  }).t1 ?? assert.fail('kein Anschreiben')
  assert.equal(plain(l.values.Aufrechnung), 'für Dezember 2025 in Höhe von 300,00 €, für Januar 2026 in Höhe von 300,00 € und für Februar 2026 in Höhe von 300,00 €')
})

// #1013, Gegenprüfung (Kann): Die Rückfrage vergleicht das Guthaben beim Versand mit dem Guthaben des Briefs, nicht mit dem
// aufgerechneten Betrag; sonst schwiege sie, wenn der Rest, den der Brief zur Auszahlung nennt, schon ausgezahlt ist.
test('#1013: Rückfrage zum Guthaben vergleicht mit dem Guthaben im Brief', () => {
  const letters = { t: { offset: { months: [{ month: '2026-01', cents: 30000 }], cents: 30000, creditCents: 60000, openAfterCents: 0 } } }
  const plans = planOffsets(letters, new Map([['t', 'M']]), () => [{ month: '2026-01', cents: 30000 }], () => 40000)
  assert.deepEqual(plans[0]?.credit, { frozenCents: 60000, openCents: 40000 })
  assert.deepEqual(plans[0]?.months, [{ month: '2026-01', cents: 30000 }])
  const same = planOffsets(letters, new Map([['t', 'M']]), () => [{ month: '2026-01', cents: 30000 }], () => 60000)
  assert.equal(same[0]?.credit, undefined)
})

// #1011: {Mieternummer} setzt die Nummer des Mietverhältnisses ein, in jedem Baustein (auch im Verwendungszweck). Ohne
// Nummer leer, und dann steht sie nicht in den Werten: Ein Anschreiben ohne Nummer bleibt wortgleich wie vorher.
test('#1011: {Mieternummer} setzt die Mieternummer ein, ohne Nummer leer und nicht in den Werten', () => {
  const [st] = oneStatement.statements
  if (!st) return assert.fail('kein Mieter')
  const of = (tenantNumber: string | undefined, installation: Record<string, string> = {}) => lettersOf({ ...oneStatement, statements: [{ ...st, balanceCents: -4000 }] }, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
    property: house,
    tenancies: [{ id: 't1', end: null, prepayments: [], correspondenceAddress: '', ...(tenantNumber === undefined ? {} : { tenantNumber }) }],
    installation, propertyTexts: {}, own: {}, asOf: '2026-03-15',
  }).t1 ?? assert.fail('kein Anschreiben')
  const own = { paymentPurpose: 'NK 2025 {Mieternummer}', subject: 'Abrechnung, Mieternummer {Mieternummer}' }
  const withNumber = of('M-4711', own)
  assert.equal(withNumber.texts.paymentPurpose, 'NK 2025 M-4711')
  assert.equal(withNumber.texts.subject, 'Abrechnung, Mieternummer M-4711')
  assert.equal(withNumber.values.Mieternummer, 'M-4711')
  const without = of(undefined, own)
  assert.equal(without.texts.paymentPurpose, 'NK 2025')
  assert.equal('Mieternummer' in without.values, false, 'ohne Nummer nicht in den Werten')
  // Die Vorgaben nennen die Nummer nicht: ein Anschreiben mit Nummer druckt dieselben Texte wie ohne
  assert.deepEqual(of('M-4711').texts, of(undefined).texts)
  // In jedem Baustein erlaubt
  for (const b of LETTER_BLOCK_IDS) assert.deepEqual(templateProblems(b, '{Mieternummer}'), [], b)
  // Ein vorher eingefrorenes Anschreiben kennt den Platzhalter nicht: die Vorschau setzt ihn leer
  assert.equal(withLaterFields({}).Mieternummer, '')
})
