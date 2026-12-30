// Die Karte „Objekt“ (#92): Was aus dem Formular in den Rumpf von PUT /api/properties wird.
import { describe, expect, test } from 'vitest'
import type { Property } from './types'
import { periodKey } from '../../shared/period.ts'
import { EMPTY_PROPERTY_FORM, inheritedFieldHint, inheritQuestion, fileNumberDigits, SPREAD_REST_LABEL, showsSpreadRest, spreadRestChange, spreadRestNone, spreadRestOptions, hasTaxHeader, headerDateText, propertyBody, propertySummary, propertyRentRows, propertyToForm, hasSelfUse, showsRentedPart, purchaseHints, rentExtraOpen, RENT_EXTRA_PURPOSE, RENT_EXTRA_SUMMARY, STATE_OPTIONS, STATE_UNKNOWN_LABEL, stateFromSelect, stateNote, type PropertyForm } from './propertyForm'

const form = (over: Partial<PropertyForm>): PropertyForm => ({
  name: 'Haus', address: 'Weg 1', kind: 'mfh', own: false, landlordName: '', iban: '', paymentDeadlineDays: '', landlordAddress: '', landlordContact: '', cable: 'unbekannt', tightMarket: 'unbekannt', tightMarketFrom: '', tightMarketTo: '', state: '', rentCap: 'unbekannt', combine: false, rentElsewhere: false, rentElsewhereSaved: false, lockKeys: [], lockKeysSaved: [],
  groundTaxFileNumber: '', purchaseContractOn: '', ownershipTransferOn: '', buildingApplicationOn: '', completedOn: '', taxSaved: EMPTY_PROPERTY_FORM.taxSaved, spreadRestYear: '', spreadRestSaved: '', acquisitionCost: '', acquisitionCostSaved: '', acquisitionWarn: '', acquisitionWarnSaved: '', purchasePrice: '', purchaseCosts: '', rentedPurchasePrice: '', purchaseSaved: EMPTY_PROPERTY_FORM.purchaseSaved, vat: EMPTY_PROPERTY_FORM.vat, vatSaved: {}, ...over,
})

test('ohne Haken gilt für alle drei die Vorgabe', () => {
  expect(propertyBody(form({ landlordName: 'X', iban: 'DE9', paymentDeadlineDays: '7' })))
    .toMatchObject({ landlordName: null, iban: null, paymentDeadlineDays: null })
})

test('mit Haken gilt nur, was eingetragen ist; ein leeres Feld heißt Vorgabe', () => {
  // Wer den Haken setzt, um nur eine andere IBAN einzutragen, soll den Vermieternamen auf der
  // Abrechnung nicht verlieren.
  expect(propertyBody(form({ own: true, iban: ' DE89 3704 0044 0532 0130 00 ' })))
    .toEqual({ name: 'Haus', address: 'Weg 1', kind: 'mfh', landlordName: null, iban: 'DE89370400440532013000', paymentDeadlineDays: null, landlordAddress: null, landlordContact: null, cableBuiltBeforeDec2021: null, tightMarket: null, tightMarketFrom: null, tightMarketTo: null, state: null, rentCapReduced: null, combineSameCategory: false })
})

test('eine Frist, die keine ganze Zahl ab 0 ist, wird abgelehnt', () => {
  expect(propertyBody(form({ own: true, paymentDeadlineDays: '-3' }))).toMatchObject({ error: 'Die Zahlungsfrist ist eine ganze Zahl von Tagen, 0 oder mehr.', field: 'paymentDeadlineDays', short: 'Ganze Zahl von Tagen' })
  expect(propertyBody(form({ own: true, paymentDeadlineDays: '14' }))).toMatchObject({ paymentDeadlineDays: 14 })
})

test('Kabelanlage (#121): ja, nein und unbekannt gehen als true, false und null in den Rumpf und zurück', () => {
  expect(propertyBody(form({ cable: 'vor' }))).toMatchObject({ cableBuiltBeforeDec2021: true })
  expect(propertyBody(form({ cable: 'nach' }))).toMatchObject({ cableBuiltBeforeDec2021: false })
  expect(propertyBody(form({ cable: 'unbekannt' }))).toMatchObject({ cableBuiltBeforeDec2021: null })
  const p = { id: 'o', name: 'Haus', kind: 'mfh' as const, address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
  expect(propertyToForm({ ...p, cableBuiltBeforeDec2021: false }).cable).toBe('nach')
  expect(propertyToForm(p).cable).toBe('unbekannt')
})

test('angespannter Wohnungsmarkt (§ 5d CO2KostAufG): ja mit Geltung, nein und unbekannt hin und zurück', () => {
  expect(propertyBody(form({ tightMarket: 'ja', tightMarketFrom: '2025-07-01', tightMarketTo: '2029-12-31' }))).toMatchObject({ tightMarket: true, tightMarketFrom: '2025-07-01', tightMarketTo: '2029-12-31' })
  expect(propertyBody(form({ tightMarket: 'ja' }))).toMatchObject({ tightMarket: true, tightMarketFrom: null, tightMarketTo: null })
  // Die Geltung gehört nur zu „ja“.
  expect(propertyBody(form({ tightMarket: 'nein', tightMarketFrom: '2025-07-01' }))).toMatchObject({ tightMarket: false, tightMarketFrom: null, tightMarketTo: null })
  expect(propertyBody(form({ tightMarket: 'unbekannt' }))).toMatchObject({ tightMarket: null })
  expect(propertyBody(form({ tightMarket: 'ja', tightMarketFrom: '2030-01-01', tightMarketTo: '2029-12-31' }))).toMatchObject({ error: 'Der Beginn der Verordnung liegt nach dem Ende. Bitte prüfen Sie beide Tage.' })
  const p = { id: 'o', name: 'Haus', kind: 'mfh' as const, address: '', landlordName: null, iban: null, paymentDeadlineDays: null, tightMarket: true, tightMarketFrom: null, tightMarketTo: '2029-12-31' }
  expect([propertyToForm(p).tightMarket, propertyToForm(p).tightMarketFrom, propertyToForm(p).tightMarketTo]).toEqual(['ja', '', '2029-12-31'])
  expect(propertyToForm({ ...p, tightMarket: false }).tightMarket).toBe('nein')
  expect(propertyToForm({ ...p, tightMarket: null }).tightMarket).toBe('unbekannt')
})

test('IBAN (#279): eine neue ungültige wird abgelehnt, eine gültige normiert, eine gespeicherte ungültige geht unverändert mit', () => {
  expect(propertyBody(form({ own: true, iban: 'DE00 3704 0044 0532 0130 00' })))
    .toMatchObject({ error: expect.stringMatching(/^Die abweichende IBAN des Objekts ist nicht gültig\. Die Prüfziffer stimmt nicht.* Bitte prüfen Sie die Angabe\.$/) })
  expect(propertyBody(form({ own: true, iban: 'de02120300000000202051' }))).toMatchObject({ iban: 'DE02120300000000202051' })
  // Gespeichert ungültig, unverändert (auch anders geschrieben): kein Fehler, nicht umgeschrieben
  expect(propertyBody(form({ own: true, iban: 'DE00 3333', address: 'Weg 9' }), 'de003333')).toMatchObject({ iban: 'de003333', address: 'Weg 9' })
  // Ohne Haken prüft nichts, denn es gilt die Vorgabe
  expect(propertyBody(form({ own: false, iban: 'DE00' }))).toMatchObject({ iban: null })
  // Beim Öffnen: gültig in Vierergruppen, ungültig, wie sie ist
  const p = { id: 'o', name: 'Haus', kind: 'mfh' as const, address: '', landlordName: null, paymentDeadlineDays: null }
  expect(propertyToForm({ ...p, iban: 'DE89370400440532013000' }).iban).toBe('DE89 3704 0044 0532 0130 00')
  expect(propertyToForm({ ...p, iban: 'de003333' }).iban).toBe('de003333')
})

test('Bundesland: leer heißt unbekannt (null), ein Kürzel geht unverändert hin und zurück', () => {
  expect(propertyBody(form({ state: '' }))).toMatchObject({ state: null })
  expect(propertyBody(form({ state: 'BY' }))).toMatchObject({ state: 'BY' })
  const p = { id: 'o', name: 'Haus', kind: 'mfh' as const, address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
  expect(propertyToForm(p).state).toBe('')
  expect(propertyToForm({ ...p, state: null }).state).toBe('')
  expect(propertyToForm({ ...p, state: 'SN' }).state).toBe('SN')
})

test('Bundesland: die Auswahl hat leer und die 16 Länder, und jeder gespeicherte Wert steht darin', () => {
  expect(STATE_OPTIONS).toHaveLength(17)
  expect(STATE_OPTIONS[0]).toEqual({ value: '', label: 'unbekannt' })
  expect(STATE_UNKNOWN_LABEL).toBe(STATE_OPTIONS[0]?.label)
  expect(STATE_OPTIONS.find((o) => o.value === 'TH')?.label).toBe('Thüringen')
  expect(stateFromSelect('HB')).toBe('HB')
  expect(stateFromSelect('')).toBe('')
  expect(stateFromSelect('XX')).toBe('')
})

test('Bundesland: Feiertage einzelner Gemeinden werden genannt und nicht mitgezählt', () => {
  expect(stateNote('', 2026)).toBeNull()
  expect(stateNote('NW', 2026)).toBeNull()
  expect(stateNote('BY', 2026)).toMatch(/^In Bayern gelten einige Feiertage nur in einzelnen Gemeinden: Augsburger Friedensfest \(nur im Stadtgebiet Augsburg\); Mariä Himmelfahrt .*Mietfuchs zählt sie bei Fristen nicht mit, im Mietkonto schon\.$/)
  expect(stateNote('SN', 2026)).toMatch(/Fronleichnam/)
  expect(stateNote('TH', 2026)).toMatch(/Fronleichnam \(nur in Gemeinden, in denen er 1994 gesetzlicher Feiertag war/)
})

// UI-Durchsicht M12 (#341): Eine leere Bezeichnung wurde gespeichert, die Seitenleiste zeigte „Ohne Namen“.
test('die Bezeichnung ist Pflicht und wird ohne Leerzeichen am Rand gespeichert', () => {
  expect(propertyBody(form({ name: '  ' }))).toMatchObject({ field: 'name', short: 'Bezeichnung fehlt' })
  expect(propertyBody(form({ name: ' Haus ' }))).toMatchObject({ name: 'Haus' })
})

// Durchsicht zu #346, Schritt 3: alle Angaben auf einmal, und ein Objekt ohne Namen (frische Installation)
// steht mit Vorbelegung in der Karte, damit das erste Speichern nicht an der Pflicht scheitert.
test('alle Angaben auf einmal; ohne Namen ist „Mein Objekt“ vorbelegt', () => {
  const r = propertyBody(form({ name: '', own: true, paymentDeadlineDays: 'x', iban: 'DE00 3704 0044 0532 0130 00' }))
  expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['name', 'iban', 'paymentDeadlineDays'])
  const leer = { id: 'p', name: '', kind: 'mfh', address: 'Weg 1', landlordName: null, iban: null, paymentDeadlineDays: null } as const
  expect(propertyToForm(leer).name).toBe('Mein Objekt')
  expect(propertyBody(propertyToForm(leer))).toMatchObject({ name: 'Mein Objekt' })
  expect(propertyToForm({ ...leer, name: 'Haus A' }).name).toBe('Haus A')
})

const OBJEKT: Property = {
  id: 'o1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null,
  cableBuiltBeforeDec2021: null, tightMarket: null, tightMarketFrom: null, tightMarketTo: null, state: null,
}

test('Karte „Objekt“ zum Lesen: Fehlendes heißt „nicht angegeben“, ohne Abweichung gelten die Einstellungen', () => {
  expect(propertySummary(OBJEKT)).toEqual([
    { label: 'Bezeichnung', value: 'Lindenweg 12' },
    { label: 'Adresse', value: 'nicht angegeben' },
    { label: 'Art', value: 'Mehrfamilienhaus' },
    { label: 'Bundesland', value: 'unbekannt' },
    { label: 'Kabel- oder Antennenanlage', value: 'unbekannt oder keine Anlage' },
    { label: 'Vermieter und Bankverbindung', value: 'wie in den Einstellungen' },
  ])
  // #765: Die Angaben nur für Mieterhöhung und § 43 GModG stehen eigens, unter „Weitere Angaben“.
  expect(propertyRentRows(OBJEKT)).toEqual([
    { label: 'Angespannter Wohnungsmarkt', value: 'unbekannt' },
    { label: 'Kappungsgrenzen-Verordnung', value: 'weiß nicht (Mietfuchs rechnet mit 15 %)' },
  ])
})

test('Karte „Objekt“ zum Lesen: Verordnung mit Geltung, abweichende Angaben einzeln, leere aus den Einstellungen', () => {
  const rows = propertySummary({ ...OBJEKT, state: 'BY', tightMarket: true, tightMarketFrom: '2025-08-01', tightMarketTo: null, iban: 'DE89370400440532013000', paymentDeadlineDays: 14 })
  expect(rows).toContainEqual({ label: 'Bundesland', value: 'Bayern' })
  expect(propertyRentRows({ ...OBJEKT, tightMarket: true, tightMarketFrom: '2025-08-01', tightMarketTo: null })).toContainEqual({ label: 'Angespannter Wohnungsmarkt', value: 'ja, Verordnung seit 01.08.2025' })
  expect(rows).toContainEqual({ label: 'Vermieter', value: 'wie in den Einstellungen' })
  expect(rows).toContainEqual({ label: 'IBAN', value: 'DE89 3704 0044 0532 0130 00' })
  expect(rows).toContainEqual({ label: 'Zahlungsfrist', value: '14 Tage' })
  expect(propertySummary({ ...OBJEKT, iban: 'DE00 3333' })).toContainEqual({ label: 'IBAN', value: 'DE00 3333 (vermutlich falsch eingetragen, bitte prüfen)' })
})

test('Karte „Objekt“ zum Lesen: ein leerer Text heißt „keine“, nicht „wie in den Einstellungen“', () => {
  const rows = propertySummary({ ...OBJEKT, landlordName: '', iban: '' })
  expect(rows).toContainEqual({ label: 'Vermieter', value: 'keine' })
  expect(rows).toContainEqual({ label: 'IBAN', value: 'keine' })
})

// Das Fenster „Objekt anlegen“ hat dieselben Felder wie „Objekt bearbeiten“. Leer gelassen ergibt jede Angabe ihre
// Voreinstellung, also dasselbe Objekt wie vorher aus Name, Art und Adresse allein.
test('neues Objekt: ohne Bezeichnung nichts, sonst jede weitere Angabe auf ihrer Voreinstellung', () => {
  const empty = propertyBody(EMPTY_PROPERTY_FORM)
  if (!('error' in empty)) return expect.fail('ein Objekt ohne Bezeichnung darf nicht angelegt werden')
  expect(empty.problems.map((p) => p.field)).toEqual(['name'])
  expect(propertyBody({ ...EMPTY_PROPERTY_FORM, name: ' Gartenweg 3 ', kind: 'etw', address: ' Gartenweg 3, 12345 Musterstadt ' })).toEqual({
    name: 'Gartenweg 3', address: 'Gartenweg 3, 12345 Musterstadt', kind: 'etw',
    landlordName: null, iban: null, paymentDeadlineDays: null, landlordAddress: null, landlordContact: null,
    cableBuiltBeforeDec2021: null, tightMarket: null, tightMarketFrom: null, tightMarketTo: null, state: null, rentCapReduced: null, combineSameCategory: false,
  })
})

test('Teil 2 von #415: Anschrift und Kontakt des Vermieters am Objekt, wie die übrigen nur mit Haken', () => {
  expect(propertyBody(form({ landlordAddress: 'Am Hang 3, 01067 Dresden' }))).toMatchObject({ landlordAddress: null, landlordContact: null })
  expect(propertyBody(form({ own: true, landlordAddress: ' Am Hang 3, 01067 Dresden ', landlordContact: 'Tel. 0351 1' }))).toMatchObject({ landlordAddress: 'Am Hang 3, 01067 Dresden', landlordContact: 'Tel. 0351 1' })
  const p: Property = { ...OBJEKT, landlordAddress: 'Am Hang 3, 01067 Dresden' }
  expect(propertyToForm(p)).toMatchObject({ own: true, landlordAddress: 'Am Hang 3, 01067 Dresden', landlordContact: '' })
  expect(propertySummary(p)).toContainEqual({ label: 'Anschrift des Vermieters', value: 'Am Hang 3, 01067 Dresden' })
  expect(propertySummary(p)).toContainEqual({ label: 'Kontakt', value: 'wie in den Einstellungen' })
})

// #96 PR 2 (Entwurf B2, B3): Kopf der Anlage V am Objekt. Gesendet wird nur, was sich gegenüber dem Gespeicherten
// geändert hat; ein leerer Abschnitt schickt nichts Neues (die Rümpfe oben bleiben wortgleich).
test('Kopf der Anlage V: leer schickt nichts, Eingetragenes geht mit, Geleertes als null, Unverändertes nicht', () => {
  expect(EMPTY_PROPERTY_FORM).toMatchObject({ groundTaxFileNumber: '', purchaseContractOn: '', ownershipTransferOn: '', buildingApplicationOn: '', completedOn: '' })
  expect(propertyBody(form({}))).not.toHaveProperty('groundTaxFileNumber')
  expect(propertyBody(form({ groundTaxFileNumber: ' 2141/123/45678 ', ownershipTransferOn: '2023-07-01' }))).toMatchObject({ groundTaxFileNumber: '2141/123/45678', ownershipTransferOn: '2023-07-01' })
  const gespeichert = propertyToForm({ ...OBJEKT, groundTaxFileNumber: '123', completedOn: '2020-11-30' })
  expect(gespeichert).toMatchObject({ groundTaxFileNumber: '123', completedOn: '2020-11-30' })
  const unveraendert = propertyBody(gespeichert)
  expect(unveraendert).not.toHaveProperty('groundTaxFileNumber')
  expect(unveraendert).not.toHaveProperty('completedOn')
  expect(propertyBody({ ...gespeichert, groundTaxFileNumber: '', completedOn: '2021-01-15' })).toMatchObject({ groundTaxFileNumber: null, completedOn: '2021-01-15' })
})

test('Kopf der Anlage V: ein Datum in deutscher Schreibweise wird zu ISO, ein ungültiges an seinem Feld gemeldet', () => {
  expect(headerDateText('01.07.2023')).toEqual({ date: '2023-07-01' })
  expect(headerDateText('1.7.2023')).toEqual({ date: '2023-07-01' })
  expect(headerDateText('2023-07-01')).toEqual({ date: '2023-07-01' })
  expect(headerDateText(' ')).toEqual({ date: null })
  expect(headerDateText('31.02.2023')).toHaveProperty('error')
  expect(headerDateText('Juli 2023')).toHaveProperty('error')
  expect(propertyBody(form({ purchaseContractOn: '10.05.2023' }))).toMatchObject({ purchaseContractOn: '2023-05-10' })
  const r = propertyBody(form({ completedOn: '30.11.20', groundTaxFileNumber: '1'.repeat(41) }))
  expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['groundTaxFileNumber', 'completedOn'])
})

test('Kopf der Anlage V: das Aktenzeichen ohne Sonderzeichen, wie der Vordruck es verlangt; der Abschnitt ist offen, wenn etwas eingetragen ist', () => {
  expect(fileNumberDigits('2141/123/45678')).toBe('214112345678')
  expect(fileNumberDigits(' 65 0 12-345.6 ')).toBe('650123456')
  expect(fileNumberDigits('Ab-12')).toBe('Ab12')
  expect(hasTaxHeader(OBJEKT)).toBe(false)
  expect(hasTaxHeader({ ...OBJEKT, completedOn: '2020-11-30' })).toBe(true)
  expect(propertySummary(OBJEKT).some((r) => r.label.includes('Anlage V'))).toBe(false)
  expect(propertySummary({ ...OBJEKT, groundTaxFileNumber: '2141/123/45678', ownershipTransferOn: '2023-07-01' })).toContainEqual({
    label: 'Für die Steuer (Anlage V)', value: 'Aktenzeichen 2141/123/45678, Eigentumsübergang am 01.07.2023',
  })
})

// #262 PR 4 (E-7): das Jahr des vorzeitigen Endes nach § 82b Abs. 2 EStDV am Objekt.
const DACH = { description: 'Dach', period: periodKey('2026-01'), spreadYears: 5 as const, category: 'Nicht umlagefähig', amountCents: 1_000_000 }
const FENSTER = { description: 'Fenster', period: periodKey('2028-01'), spreadYears: 3 as const, category: 'Nicht umlagefähig', amountCents: 300_000 }

test('Ende der Verteilung: nur gesendet, wenn geändert; leer heißt null; Beschriftung und Zusammenfassung', () => {
  expect(SPREAD_REST_LABEL).toBe('Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr')
  expect('spreadRestYear' in (propertyBody(form({})) as object)).toBe(false)
  expect(propertyBody(form({ spreadRestYear: '2027' }))).toMatchObject({ spreadRestYear: 2027 })
  expect(propertyBody(form({ spreadRestYear: '', spreadRestSaved: '2027' }))).toMatchObject({ spreadRestYear: null })
  expect('spreadRestYear' in (propertyBody(form({ spreadRestYear: '2027', spreadRestSaved: '2027' })) as object)).toBe(false)
  const p: Property = { id: 'p', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, spreadRestYear: 2027 }
  expect(propertyToForm(p)).toMatchObject({ spreadRestYear: '2027', spreadRestSaved: '2027' })
  expect(propertySummary(p)).toContainEqual({ label: SPREAD_REST_LABEL, value: '2027' })
  expect(propertySummary({ ...p, spreadRestYear: null }).some((r) => r.label === SPREAD_REST_LABEL)).toBe(false)
  // #1521: das Jahr aus dem Verkauf, auch neben einem älteren eingetragenen; ein späteres wirkt nicht
  const sold = (spreadRestYear: number | null) => propertySummary({ ...p, spreadRestYear, archivedOn: '2028-06-30', archiveReason: 'verkauft' }).find((r) => r.label === SPREAD_REST_LABEL)?.value
  expect([sold(null), sold(2027), sold(2029)]).toEqual(['2028, aus dem Verkauf', '2027; 2028, aus dem Verkauf', '2028, aus dem Verkauf'])
})

test('Ende der Verteilung: Feld nur bei einer verteilten Position oder einem gespeicherten Jahr; Jahre vom ersten Beginn bis zum letzten Ende', () => {
  const plain = { description: 'Grundsteuer', period: periodKey('2026-01'), category: 'Grundsteuer', amountCents: 60_000 }
  expect(showsSpreadRest([plain], '')).toBe(false)
  expect(showsSpreadRest([], '2027')).toBe(true)
  expect(showsSpreadRest([DACH], '')).toBe(true)
  // Eine Wahl, die nie gerechnet wird (Kostenart ohne Verteilung), zählt nicht.
  expect(showsSpreadRest([{ ...plain, spreadYears: 2 as const }], '')).toBe(false)
  expect(spreadRestOptions([DACH, FENSTER], '')).toEqual([2026, 2027, 2028, 2029, 2030])
  // Der angezeigte Wert ist immer der gespeicherte: Ein Jahr außerhalb steht mit in der Auswahl.
  expect(spreadRestOptions([DACH], '2035')).toEqual([2026, 2027, 2028, 2029, 2030, 2035])
  expect(spreadRestOptions([], '2027')).toEqual([2027])
})

test('Ende der Verteilung: die Rückfrage ist die des Servers (spreadRestQuestions)', () => {
  expect(spreadRestChange('', { spreadRestYear: 2027 }, [DACH]).join(' ')).toMatch(/„Dach“: Abzug 2026 bis 2027 \(Rest 2027\) statt 2026 bis 2030\./)
  expect(spreadRestChange('2027', {}, [DACH])).toEqual([])
  expect(spreadRestChange('', { spreadRestYear: 2031 }, [DACH])).toEqual([])
})

test('Kappungsgrenzen-Verordnung (#191): ja, nein und weiß nicht gehen als true, false und null in den Rumpf und zurück', () => {
  expect(propertyBody(form({ rentCap: 'ja' }))).toMatchObject({ rentCapReduced: true })
  expect(propertyBody(form({ rentCap: 'nein' }))).toMatchObject({ rentCapReduced: false })
  expect(propertyBody(form({ rentCap: 'unbekannt' }))).toMatchObject({ rentCapReduced: null })
  const p = { id: 'o', name: 'Haus', kind: 'mfh' as const, address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
  expect(propertyToForm({ ...p, rentCapReduced: true }).rentCap).toBe('ja')
  expect(propertyToForm({ ...p, rentCapReduced: false }).rentCap).toBe('nein')
  expect(propertyToForm(p).rentCap).toBe('unbekannt')
  expect(EMPTY_PROPERTY_FORM.rentCap).toBe('unbekannt')
  expect(propertyRentRows({ ...p, rentCapReduced: true })).toContainEqual({ label: 'Kappungsgrenzen-Verordnung', value: 'ja (15 %)' })
  expect(propertyRentRows(p)).toContainEqual({ label: 'Kappungsgrenzen-Verordnung', value: 'weiß nicht (Mietfuchs rechnet mit 15 %)' })
})

// #765 Punkt 3: Im Formular stehen die beiden Angaben unter einem zugeklappten „Weitere Angaben“; offen nur, wenn eine
// Antwort gespeichert ist (wie beim Kopf der Anlage V). Nacharbeit A5: kein Sprungteil, denn kein Hinweis führt dorthin.
// Nacharbeit B5: Der Titel nennt keinen Paragrafen, der steht im Satz darunter.
test('rentExtraOpen: zu, solange beides „weiß nicht“ ist; offen mit gespeicherter Antwort; Titel ohne Paragraf', () => {
  expect(rentExtraOpen(EMPTY_PROPERTY_FORM)).toBe(false)
  expect(rentExtraOpen({ ...EMPTY_PROPERTY_FORM, tightMarket: 'nein' })).toBe(true)
  expect(rentExtraOpen({ ...EMPTY_PROPERTY_FORM, rentCap: 'ja' })).toBe(true)
  expect(RENT_EXTRA_SUMMARY).toBe('Weitere Angaben - für Mieterhöhung und Heizung')
  expect(RENT_EXTRA_PURPOSE).toMatch(/§ 43 GModG/)
})

// #761 (Durchsicht): Ein anderer Vermieter am Objekt erbt Anschrift, Kontakt und IBAN wie bisher. Sichtbar wird es am Feld, in
// der Karte und in einer Rückfrage beim Speichern; „Übernehmen“ trägt die Werte am Objekt ein (der Druck bleibt gleich).
describe('#761: geerbte Angaben des Vermieters', () => {
  const settings = { landlordName: 'Erika Muster', iban: 'DE02 1203 0000 0000 2020 51', landlordAddress: 'Hauptstr. 1, 12345 Ort', landlordContact: 'Tel. 1' }
  const body = { landlordName: 'Erika und Max Muster', iban: null, landlordAddress: null, landlordContact: null }
  test('Rückfrage nennt die drei geerbten Angaben, Vorwahl „Übernehmen“, mit den Werten zum Eintragen', () => {
    const q = inheritQuestion(body, settings)
    expect(q?.title).toBe('Angaben aus den Einstellungen übernehmen?')
    expect(q?.message).toBe('Für „Erika und Max Muster“ sind am Objekt Anschrift, Kontakt und IBAN leer; Briefe und Abrechnung nennen dann die Angaben aus den Einstellungen (Vermieter „Erika Muster“): Anschrift „Hauptstr. 1, 12345 Ort“, Kontakt „Tel. 1“, IBAN „DE02 1203 0000 0000 2020 51“. Gelten sie auch für diesen Vermieter? „Übernehmen“ trägt sie am Objekt ein; ändern Sie sie später in den Einstellungen, gilt das für dieses Objekt nicht mehr.')
    expect(q).toMatchObject({ confirmLabel: 'Übernehmen', cancelLabel: 'Eigene eintragen', defaultChoice: 'confirm' })
    expect(q?.fill).toEqual({ landlordAddress: 'Hauptstr. 1, 12345 Ort', landlordContact: 'Tel. 1', iban: 'DE02120300000000202051' })
  })
  // Durchsicht: Einzahl bei einer Angabe; gefragt nur, wenn sich Name oder betroffene Felder in diesem Speichern ändern
  // oder das Objekt neu ist. Für Bestände, die schon so stehen, genügt der Hinweis im Cockpit.
  test('#761 Durchsicht: „ist … leer“ bei einer Angabe; nur bei Änderung von Name oder Feldern, oder neu', () => {
    expect(inheritQuestion({ ...body, landlordAddress: 'Am Hang 3', iban: 'DE89' }, settings)?.message).toMatch(/^Für „Erika und Max Muster“ ist am Objekt Kontakt leer;/)
    const stored = { landlordName: 'Erika und Max Muster', iban: null, landlordAddress: null, landlordContact: null }
    expect(inheritQuestion(body, settings, stored)).toBeNull()
    expect(inheritQuestion(body, settings, { ...stored, landlordName: 'Erika Muster' })?.title).toBe('Angaben aus den Einstellungen übernehmen?')
    expect(inheritQuestion(body, settings, { ...stored, landlordAddress: 'Am Hang 3' })?.title).toBe('Angaben aus den Einstellungen übernehmen?')
    expect(inheritQuestion(body, settings, null)?.title).toBe('Angaben aus den Einstellungen übernehmen?')
  })
  test('keine Rückfrage: derselbe Name anders geschrieben, alles eingetragen, ohne Einstellungen', () => {
    expect(inheritQuestion({ ...body, landlordName: ' erika   MUSTER ' }, settings)).toBeNull()
    expect(inheritQuestion({ ...body, landlordAddress: 'Am Hang 3', landlordContact: '', iban: 'DE89' }, settings)).toBeNull()
    expect(inheritQuestion(body, null)).toBeNull()
  })
  test('Feld und Karte nennen den geerbten Wert im Wortlaut', () => {
    expect(inheritedFieldHint('landlordAddress', '', settings)).toBe('Leer: aus den Einstellungen „Hauptstr. 1, 12345 Ort“.')
    expect(inheritedFieldHint('landlordAddress', 'Am Hang 3', settings)).toBeUndefined()
    // #791: auch am Feld „Vermieter“, wie an Anschrift, Kontakt und IBAN
    expect(inheritedFieldHint('landlordName', '', settings)).toBe('Leer: aus den Einstellungen „Erika Muster“.')
    expect(inheritedFieldHint('landlordName', 'Max Muster', settings)).toBeUndefined()
    expect(inheritedFieldHint('landlordName', '', { ...settings, landlordName: '' })).toBeUndefined()
    const p = { id: 'o', name: 'X', kind: 'mfh' as const, address: '', landlordName: 'Erika und Max Muster', iban: null, paymentDeadlineDays: null, landlordAddress: null, landlordContact: null }
    const rows = Object.fromEntries(propertySummary(p, settings).map((r) => [r.label, r.value]))
    expect([rows['Anschrift des Vermieters'], rows.Kontakt, rows.IBAN]).toEqual(['aus den Einstellungen: Hauptstr. 1, 12345 Ort', 'aus den Einstellungen: Tel. 1', 'aus den Einstellungen: DE02 1203 0000 0000 2020 51'])
  })
})

describe('Anschaffungskosten des Gebäudes (#801, PR 7)', () => {
  test('ohne Eingabe nichts im Rumpf, damit ein Speichern ohne Eingabe nichts Neues schickt', () => {
    const body = propertyBody(form({}))
    expect(body).not.toHaveProperty('buildingAcquisitionCostCents')
    expect(body).not.toHaveProperty('acquisitionWarnPercent')
  })
  test('ein Betrag in Cent, leer entfernt, „Warnen ab“ ganze Prozent', () => {
    expect(propertyBody(form({ acquisitionCost: '320.000', acquisitionWarn: '90' }))).toMatchObject({ buildingAcquisitionCostCents: 32_000_000, acquisitionWarnPercent: 90 })
    expect(propertyBody(form({ acquisitionCost: '', acquisitionCostSaved: '320.000,00' }))).toMatchObject({ buildingAcquisitionCostCents: null })
  })
  test('kein Betrag oder kein Prozentsatz: Meldung am Feld', () => {
    const r = propertyBody(form({ acquisitionCost: 'viel', acquisitionWarn: '120' }))
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['acquisitionCost', 'acquisitionWarn'])
  })
  test('der gespeicherte Stand steht im Formular und geht unverändert nicht mit', () => {
    const f = propertyToForm({ name: 'H', address: '', kind: 'mfh', landlordName: null, iban: null, paymentDeadlineDays: null, buildingAcquisitionCostCents: 32_000_000, acquisitionWarnPercent: 75 } as Property)
    expect(f.acquisitionCost).toBe(f.acquisitionCostSaved)
    expect(propertyBody(form({ acquisitionCost: f.acquisitionCost, acquisitionCostSaved: f.acquisitionCostSaved }))).not.toHaveProperty('buildingAcquisitionCostCents')
    expect(propertyBody(form({ acquisitionCost: f.acquisitionCost }))).toMatchObject({ buildingAcquisitionCostCents: 32_000_000 })
    expect(f.acquisitionWarn).toBe('75')
  })
})

describe('Kauf (#1148)', () => {
  const KEYS = ['purchasePriceCents', 'purchaseCostsCents', 'rentedPurchasePriceCents']
  const fieldsOf = (r: ReturnType<typeof propertyBody>) => ('problems' in r ? r.problems.map((p) => p.field) : [])
  test('gesendet wird nur, was sich geändert hat; leer entfernt, Nebenkosten dürfen 0 sein', () => {
    expect(KEYS.filter((k) => k in propertyBody(form({})))).toEqual([])
    const saved = propertyToForm({ name: 'H', address: '', kind: 'mfh', landlordName: null, iban: null, paymentDeadlineDays: null, purchasePriceCents: 40_000_000, purchaseCostsCents: 0 } as Property)
    expect([saved.purchasePrice, saved.purchaseCosts, saved.rentedPurchasePrice]).toEqual(['400.000,00', '0,00', ''])
    expect(KEYS.filter((k) => k in propertyBody(saved))).toEqual([])
    expect(propertyBody({ ...saved, purchasePrice: '', purchaseCosts: '42.000' })).toMatchObject({ purchasePriceCents: null, purchaseCostsCents: 4_200_000 })
    expect(propertyBody(form({ purchaseCosts: '0' }))).toMatchObject({ purchaseCostsCents: 0 })
  })
  test('kein Betrag oder ein vermieteter Teil über dem ganzen Preis: Meldung am Feld', () => {
    expect(fieldsOf(propertyBody(form({ purchasePrice: '0', purchaseCosts: 'viel' })))).toEqual(['purchasePrice', 'purchaseCosts'])
    expect(fieldsOf(propertyBody(form({ purchasePrice: '100', rentedPurchasePrice: '101' })))).toEqual(['rentedPurchasePrice'])
    expect(fieldsOf(propertyBody(form({ purchasePrice: '100', rentedPurchasePrice: '100' })))).toEqual([])
  })
  test('auffällige Beträge: ein Hinweis, keine Sperre', () => {
    const hints = (o: Partial<PropertyForm>) => purchaseHints(form(o)).map((t) => t.replace(/\u00a0/g, ' '))
    expect(hints({ purchasePrice: '400' })).toEqual(['Kaufpreis gesamt: Das sind nur 400,00 €. Fehlen Nullen?'])
    expect(hints({ rentedPurchasePrice: '200' })).toEqual(['Kaufpreis des vermieteten Teils: Das sind nur 200,00 €. Fehlen Nullen?'])
    expect(hints({ purchasePrice: '4.000.000.000' })).toEqual(['Kaufpreis gesamt: Das sind 4.000.000.000,00 €. Sind es zu viele Nullen?'])
    expect(hints({ purchasePrice: '40.000', purchaseCosts: '42.000' })).toEqual(['Die Kaufnebenkosten sind höher als der Kaufpreis. Stimmt das?'])
    expect(hints({ purchasePrice: '400.000', purchaseCosts: '0', rentedPurchasePrice: '200.000' })).toEqual([])
    expect(hints({ purchasePrice: 'x' })).toEqual([])
  })
  test('die Karte nennt den Kauf nur mit einer Angabe', () => {
    const p: Property = { id: 'o', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
    const row = (extra: Partial<Property>) => propertySummary({ ...p, ...extra }).find((r) => r.label === 'Kauf')?.value.replace(/\u00a0/g, ' ')
    expect(row({})).toBeUndefined()
    expect(row({ purchasePriceCents: 40_000_000, purchaseCostsCents: 0 })).toBe('Kaufpreis gesamt 400.000,00 €, Kaufnebenkosten 0,00 €')
  })
  test('nach dem vermieteten Teil fragt das Formular nur bei Eigennutzung oder mit gespeichertem Betrag', () => {
    expect(hasSelfUse([{ participates: true }])).toBe(false)
    expect(hasSelfUse([{ participates: false, selfUsed: true }])).toBe(true)
    expect(hasSelfUse([{ participates: true, usageChanges: [{ from: '2024-01-01', usage: 'eigen' }] }])).toBe(true)
    expect([showsRentedPart(false, form({})), showsRentedPart(true, form({}))]).toEqual([false, true])
    expect(showsRentedPart(false, form({ purchaseSaved: { purchasePrice: '', purchaseCosts: '', rentedPurchasePrice: '1,00' } }))).toBe(true)
  })
})

describe('Umsatzsteuer am Objekt (#316, S1-4.2)', () => {
  const p: Property = { id: 'o', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
  test('ein Objekt ohne Angaben schickt keinen Schlüssel zur Umsatzsteuer', () => {
    for (const body of [propertyBody(propertyToForm(p)), propertyBody({ ...EMPTY_PROPERTY_FORM, name: 'Neu' })]) {
      expect('error' in body).toBe(false)
      expect(['ownVatEntity', 'vatStatus', 'taxNumber', 'vatId'].filter((k) => k in body)).toEqual([])
    }
  })
  test('eigene Angaben gehen mit, ein fehlender Tag ist eine Meldung am Feld', () => {
    const form = propertyToForm(p)
    const body = propertyBody({ ...form, vat: { ...form.vat, own: 'own', steps: [{ from: '2026-07-01', status: 'regular' }] } })
    expect(body).toMatchObject({ ownVatEntity: true, vatStatus: [{ from: '2026-07-01', status: 'regular' }] })
    const bad = propertyBody({ ...form, vat: { ...form.vat, own: 'own', steps: [{ from: '', status: 'regular' }] } })
    expect('error' in bad && bad.problems.map((x) => x.field)).toEqual(['vatStatus.0.from'])
  })
})

// #946: Der Schalter geht als ja oder nein an den Server, gelesen nur bei ja; die Übersicht nennt ihn nur, wenn er an ist.
test('Positionen zusammenfassen: aus dem Objekt ins Formular und zurück, die Übersicht nur bei ja', () => {
  expect(EMPTY_PROPERTY_FORM.combine).toBe(false)
  expect(propertyBody(form({}))).toMatchObject({ combineSameCategory: false })
  expect(propertyBody(form({ combine: true }))).toMatchObject({ combineSameCategory: true })
  const base: Property = { id: 'p', name: 'Haus', address: '', kind: 'mfh', landlordName: null, iban: null, paymentDeadlineDays: null, cableBuiltBeforeDec2021: null, periodRules: { startMonth: 1, changes: [] } }
  expect(propertyToForm(base).combine).toBe(false)
  expect(propertyToForm({ ...base, combineSameCategory: true }).combine).toBe(true)
  const label = 'Abrechnung'
  expect(propertySummary(base).some((r) => r.label === label)).toBe(false)
  expect(propertySummary({ ...base, combineSameCategory: true })).toContainEqual({ label, value: 'Positionen gleicher Kostenart zusammengefasst' })
})

test('Mieteinzug in einem anderen Programm (#1119): gesendet nur bei einer Änderung, die Übersicht nennt den Monat', () => {
  const base = { id: 'o', name: 'Haus', address: 'Weg 1', kind: 'mfh' as const, landlordName: null, iban: null, paymentDeadlineDays: null }
  expect(propertyBody(form({}))).not.toHaveProperty('rentElsewhere')
  expect(propertyBody({ ...form({}), rentElsewhere: true })).toMatchObject({ rentElsewhere: true })
  const stored = propertyToForm({ ...base, rentElsewhereFrom: '2026-07' })
  expect(stored.rentElsewhere).toBe(true)
  expect(propertyBody(stored)).not.toHaveProperty('rentElsewhere')
  expect(propertyBody({ ...stored, rentElsewhere: false })).toMatchObject({ rentElsewhere: false })
  expect(propertySummary({ ...base, rentElsewhereFrom: '2026-07' })).toContainEqual({ label: 'Mieteinzug', value: 'in einem anderen Programm, ab Juli 2026' })
  expect(propertySummary(base).some((r) => r.label === 'Mieteinzug')).toBe(false)
})

// #1521: Ohne Eintrag gilt beim Verkauf das Jahr des Übergangs; Auswahl und Rückfrage rechnen damit.
const SOLD = (year: number) => ({ archivedOn: `${year}-06-30`, archiveReason: 'verkauft' as const })
test('Ende der Verteilung aus dem Verkauf: leere Wahl heißt das Jahr des Verkaufs', () => {
  expect(spreadRestNone(2027)).toBe('2027, aus dem Verkauf')
  expect(spreadRestNone(null)).toBe('nichts davon')
  expect(spreadRestChange('', { spreadRestYear: 2027 }, [DACH], SOLD(2027))).toEqual([])
  // Ein Jahr nach dem Verkauf ändert nichts, eines davor schon
  expect(spreadRestChange('', { spreadRestYear: 2028 }, [DACH], SOLD(2027))).toEqual([])
  expect(spreadRestChange('', { spreadRestYear: 2027 }, [DACH], SOLD(2028)).join(' ')).toMatch(/Abzug 2026 bis 2027 \(Rest 2027\) statt 2026 bis 2028 \(Rest 2028\)\./)
  // Ein Jahr vor der Zahlung verdeckt den Verkauf nicht: nichts ändert sich, nichts zu fragen.
  expect(spreadRestChange('', { spreadRestYear: 2020 }, [DACH], SOLD(2027))).toEqual([])
  expect(spreadRestChange('2028', { spreadRestYear: null }, [DACH], SOLD(2027))).toEqual([])
})
