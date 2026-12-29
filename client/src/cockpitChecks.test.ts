import { parsePeriodKey } from '../../shared/period.ts'
// Cockpit-Prüfungen (#142): Nicht umlagefähige Positionen werden nie verteilt; ihr gespeicherter
// Schlüssel darf deshalb weder Ablesungen verlangen noch die Verteilbasis prüfen lassen.
import { calendarPeriod } from '../../shared/period.ts'
import { describe, expect, it, test } from 'vitest'
import type { CostItem, Notice, Unit } from './types'
import { afterCloseChecks, openClaimsOf, type OpenClaim, participatingUnits, cockpitSubtitle, itemsDetail, meterTypesInUse, tenanciesDetail, usesUnitBasis, countsByUnits, missingSincePrevious, condoWithoutHousingMoney, selfWithoutPersonsId, selfUnitsWithoutPersons, selfPersonsCheck, nextStep, landlordCheck, vatOptionUnconfirmed } from './cockpitChecks'

const item = (category: string, patch: Partial<CostItem>): CostItem => ({
  id: category, propertyId: 'p', period: calendarPeriod(2025), category, description: category, amountCents: 100, key: 'area', ...patch,
})

test('verbrauchsabhängige Umlage: nur umlagefähige Positionen mit Verbrauchsschlüssel zählen', () => {
  expect(meterTypesInUse([item('Wasser/Abwasser', { key: 'meter', meterType: 'kaltwasser' })])).toEqual(new Set(['kaltwasser']))
  expect(meterTypesInUse([
    item('Nicht umlagefähig', { key: 'meter', meterType: 'kaltwasser' }),
    item('Zuführung Erhaltungsrücklage', { key: 'meter', meterType: 'waerme' }),
  ])).toEqual(new Set())
})

test('Verteilbasis: nur umlagefähige Positionen nach Fläche, Einheiten, Personen oder Gemeinschaft zählen', () => {
  expect(usesUnitBasis([item('Grundsteuer', { key: 'area' })])).toBe(true)
  expect(usesUnitBasis([item('Hauswart', { key: 'direct' })])).toBe(false)
  expect(usesUnitBasis([item('Nicht umlagefähig', { key: 'area' }), item('Zuführung Erhaltungsrücklage', { key: 'persons' })])).toBe(false)
  // Befund N2 aus #341 (Durchsicht): Zählt eine Einheit bei einer Position nach Einheiten mit? Nur ohne
  // Teilnehmerliste oder als Teilnehmer, und nur bei umlagefähigen Positionen.
  expect(countsByUnits([item('Grundsteuer', { key: 'units' })], 'g1')).toBe(true)
  expect(countsByUnits([item('Grundsteuer', { key: 'units', participantUnitIds: null })], 'g1')).toBe(true)
  expect(countsByUnits([item('Nicht umlagefähig', { key: 'units' }), item('Grundsteuer', { key: 'area' })], 'g1')).toBe(false)
  expect(countsByUnits([item('Müllabfuhr', { key: 'units', participantUnitIds: ['eg', 'og'] })], 'g1')).toBe(false)
  expect(countsByUnits([item('Müllabfuhr', { key: 'units', participantUnitIds: ['eg', 'g1'] })], 'g1')).toBe(true)
})

// Ein- und Mehrzahl statt „Mietverhältnis(se)“, „Wohnung(en)“, „Position(en)“ und „Belegdatei(en)“ (#180).
test('Zeile „Mietverhältnisse & Flächen“: Ein- und Mehrzahl, Aufzählung mit „und“', () => {
  expect(tenanciesDetail(1, 0, 1, [])).toBe('1 Mietverhältnis · 1 beteiligte Wohnung · vollständig')
  // Befund N2 aus #341: „0 m² und 0 Personen: G1 und G2“ stand ohne Kontext da. Die Zeile sagt jetzt,
  // warum das in Ordnung ist: Einheiten ohne Wohnfläche und ohne Bewohner tragen bei Fläche und Personen nichts;
  // beim Schlüssel nach Einheiten zählen sie je als eine Einheit mit (calc.ts, `basisUnits`).
  expect(tenanciesDetail(3, 1, 2, ['G1', 'G2'])).toBe('3 Mietverhältnisse, davon 1 ohne Abrechnung · 2 beteiligte Wohnungen · '
    + 'G1 und G2 ohne Wohnfläche und ohne Bewohner (etwa Garage oder Stellplatz): Bei Fläche und Personen zählen sie nicht mit')
  expect(tenanciesDetail(3, 0, 3, ['Garage 1'], ['Garage 1'])).toBe('3 Mietverhältnisse · 3 beteiligte Wohnungen · '
    + 'Garage 1 ohne Wohnfläche und ohne Bewohner (etwa Garage oder Stellplatz): Bei Fläche und Personen zählt sie nicht mit, nach Einheiten als eine Einheit')
  expect(tenanciesDetail(3, 0, 3, ['G1', 'G2'], ['G1', 'G2'])).toMatch(/zählen sie nicht mit, nach Einheiten je als eine Einheit$/)
  // Nur G1 nimmt an der Position nach Einheiten teil: Der Zusatz nennt nur G1.
  expect(tenanciesDetail(3, 0, 3, ['G1', 'G2'], ['G1'])).toMatch(/zählen sie nicht mit, nach Einheiten zählt G1 als eine Einheit$/)
  expect(tenanciesDetail(3, 0, 3, ['G1', 'G2', 'G3'], ['G1', 'G3'])).toMatch(/nach Einheiten zählen G1 und G3 je als eine Einheit$/)
})

// fmtEuro setzt ein geschütztes Leerzeichen vor das Eurozeichen.
const plain = (s: string) => s.replace(/\u00a0/g, ' ')

test('Zeile „Kosten erfasst“: Ein- und Mehrzahl', () => {
  expect(plain(itemsDetail(1, 12345, 0))).toBe('1 Position · Summe 123,45 €')
  expect(plain(itemsDetail(12, 100, 1))).toBe('12 Positionen · Summe 1,00 € · 1 Belegdatei')
  expect(plain(itemsDetail(12, 100, 3))).toBe('12 Positionen · Summe 1,00 € · 3 Belegdateien')
})

// #180: Beim Erststart zeigt das Cockpit keine Checkliste, sondern zwei Knöpfe zum Anfangen.
// Eine Zahl offener Punkte, die nirgends aufgezählt sind, ließe den Vermieter ratlos zurück.
test('Unterzeile beim Erststart nennt keine Zahl offener Punkte, sondern den ersten Schritt', () => {
  const text = cockpitSubtitle({ loaded: true, fresh: true, open: ['a', 'b', 'c', 'd'] })
  expect(text).not.toMatch(/\d/)
  expect(text).not.toMatch(/offen/)
  expect(text).toMatch(/Stammdaten/)
  // Mit dem ersten Schritt aus emptyStock.ts nennt die Zeile genau diesen (#346, N12).
  expect(cockpitSubtitle({ loaded: true, fresh: true, open: [], start: 'Legen Sie zuerst eine Wohnung an.' })).toBe('Legen Sie zuerst eine Wohnung an.')
})

test('Unterzeile mit Checkliste: Zahl offener Punkte in Ein- und Mehrzahl, sonst bereit', () => {
  expect(cockpitSubtitle({ loaded: false, fresh: false, open: [] })).toBe('Lade Abrechnungsstand …')
  expect(cockpitSubtitle({ loaded: true, fresh: false, open: [] })).toBe('Nichts mehr offen.')
  expect(cockpitSubtitle({ loaded: true, fresh: false, open: ['Kosten erfasst'] })).toBe('Noch 1 Punkt offen.')
  expect(cockpitSubtitle({ loaded: true, fresh: false, open: ['a', 'b', 'c'] })).toBe('Noch 3 Punkte offen.')
})

// #409: Ob alle Rechnungen des Jahres vorliegen, weiß nur der Vermieter. Eine Rechnung, die nie erfasst
// wurde, sieht keine Prüfung; die Zeile darf deshalb weder „vollständig“ noch „versandfertig“ versprechen.
test('Unterzeile verspricht keine Vollständigkeit, die Mietfuchs nicht kennen kann (#409)', () => {
  for (const open of [[], ['Abgeschlossen & versendet'], ['a', 'b']]) {
    expect(cockpitSubtitle({ loaded: true, fresh: false, open })).not.toMatch(/vollständig|versandfertig|bereit/)
  }
})

// #409: Eine Kostenart, die es im Vorjahr gab und jetzt nicht, ist eine fehlende Rechnung oder eine
// Antwort wert. Vorher übersprang der Vergleich sie, weil er nur über die Kostenarten des Jahres lief.
test('Kostenarten des Vorjahres, die im Jahr fehlen (#409)', () => {
  const prev = [item('Grundsteuer', {}), item('Wasser/Abwasser', {}), item('Heizung und Warmwasser', {}), item('Nicht umlagefähig', {})]
  expect(missingSincePrevious([item('Grundsteuer', {})], prev)).toEqual(['Wasser/Abwasser', 'Heizung und Warmwasser'])
  expect(missingSincePrevious(prev, prev)).toEqual([])
  // Ohne Vorjahr fehlt nichts; nicht umlagefähige Positionen gehören nicht in die Abrechnung des Mieters.
  expect(missingSincePrevious([item('Grundsteuer', {})], [])).toEqual([])
  expect(missingSincePrevious([], [item('Nicht umlagefähig', {})])).toEqual([])
  // Eine Kostenart mehrfach im Vorjahr: einmal genannt.
  expect(missingSincePrevious([], [item('Heizung und Warmwasser', {}), item('Heizung und Warmwasser', { id: 'h2' })])).toEqual(['Heizung und Warmwasser'])
})

// #409: Bei einer Eigentumswohnung stehen alle umlagefähigen Kosten außer der Grundsteuer in der
// Hausgeldabrechnung (shared/assessment.ts). Ist nur die Grundsteuer erfasst, fehlt sie noch.
test('Eigentumswohnung ohne Positionen aus der Hausgeldabrechnung (#409)', () => {
  expect(condoWithoutHousingMoney('etw', [item('Grundsteuer', {})])).toBe(true)
  expect(condoWithoutHousingMoney('etw', [item('Grundsteuer', {}), item('Nicht umlagefähig', {})])).toBe(true)
  expect(condoWithoutHousingMoney('etw', [item('Grundsteuer', {}), item('Beleuchtung/Allgemeinstrom', { key: 'external' })])).toBe(false)
  // Durchsicht zu #409, Befund 2: ohne Grundsteuer ist „Erfasst ist nur die Grundsteuer“ falsch.
  expect(condoWithoutHousingMoney('etw', [item('Nicht umlagefähig', {})])).toBe(false)
  // Ohne Kosten sagt schon „Kosten erfasst“, dass nichts da ist.
  expect(condoWithoutHousingMoney('etw', [])).toBe(false)
  expect(condoWithoutHousingMoney('mfh', [item('Grundsteuer', {})])).toBe(false)
  expect(condoWithoutHousingMoney(undefined, [item('Grundsteuer', {})])).toBe(false)
})

// UI-Durchsicht M9 (#341): Nach dem Versand ist nichts mehr „versandfertig“ zu machen.
test('Unterzeile nach Abschluss und Versand nennt den Stand und die offenen Punkte beim Namen', () => {
  expect(cockpitSubtitle({ loaded: true, fresh: false, open: ['Belege vollständig'], closed: true, sentAt: '2026-03-02' }))
    .toBe('Versendet am 02.03.2026; noch zu tun: „Belege vollständig“.')
  expect(cockpitSubtitle({ loaded: true, fresh: false, open: [], closed: true, sentAt: '2026-03-02' })).toBe('Versendet am 02.03.2026; nichts mehr zu tun.')
  // Durchsicht S2: keine Doppelung der Zeile, und die Frist läuft weiter
  expect(cockpitSubtitle({ loaded: true, fresh: false, open: ['Abgeschlossen & versendet'], closed: true, deadline: '2026-12-31' }))
    .toBe('Abgeschlossen, Versanddatum fehlt (Frist am 31.12.2026).')
  // Nach Ablauf der Frist versendet: das steht da, statt still „nichts mehr offen“
  expect(cockpitSubtitle({ loaded: true, fresh: false, open: ['Abgeschlossen & versendet'], closed: true, sentAt: '2027-01-05', deadline: '2026-12-31' }))
    .toBe('Versendet am 05.01.2027, nach Ablauf der Frist (31.12.2026).')
  for (const text of [cockpitSubtitle({ loaded: true, fresh: false, open: ['x'], closed: true }), cockpitSubtitle({ loaded: true, fresh: false, open: ['x'], closed: true, sentAt: '2026-03-02' })]) {
    expect(text).not.toMatch(/versandfertig/)
  }
})

test('Beteiligte Wohnungen: eine Wohnung mit Zimmern zählt nicht neben ihren Zimmern (#573, Gesamtdurchsicht D4)', () => {
  const u = (id: string, participates: boolean, parentUnitId?: string) => ({ id, participates, ...(parentUnitId ? { parentUnitId } : {}) })
  const list = [u('a', true), u('wg', true), u('z1', true, 'wg'), u('z2', true, 'wg'), u('leer', false)]
  expect(participatingUnits(list).map((x) => x.id)).toEqual(['a', 'z1', 'z2'])
})

test('Kontoauszug (#188): Zeile zu nicht zugeordneten Umsätzen, Einzahl richtig, keine bei 0', async () => {
  const { bankOpenText } = await import('./cockpitChecks')
  expect(bankOpenText(3)).toBe('3 Umsätze aus dem Kontoauszug sind noch nicht zugeordnet.')
  expect(bankOpenText(1)).toBe('1 Umsatz aus dem Kontoauszug ist noch nicht zugeordnet.')
  expect(bankOpenText(0)).toBeNull()
})

// Erste Schritte (#447): Die Angaben des Vermieters gehörten zu keinem Schritt; „Absender fehlt“ stand erst auf der
// Seite Abrechnung. Durchsicht: Die Zeile ist in jedem Zustand eine Hilfe (`hint`), denn ob Briefpapier den Absender
// trägt, weiß das Cockpit nicht, und der Nenner des Fortschritts soll nicht springen.
test('Zeile „Vermieter und Bankverbindung“: immer eine Hilfe; ohne Namen gelb, mit eigener Unterschrift oder Namen grün, Anschrift und IBAN nur genannt', async () => {
  const { landlordCheck, LANDLORD_CHECK } = await import('./cockpitChecks')
  const none = landlordCheck({ landlordName: ' ', landlordAddress: '', iban: '' }, false)
  expect(none).toMatchObject({ level: 'gelb', hint: true, cta: 'Vermieter eintragen' })
  expect(none.detail).toMatch(/Name des Vermieters fehlt/)
  expect(none.detail).toMatch(/in den Einstellungen/)
  // Stimmt mit und ohne Briefpapier (`senderMissing` nimmt Briefpapier aus, das Cockpit lädt es nicht)
  expect(none.detail).toMatch(/Briefpapier/)
  expect(none.detail).not.toMatch(/IBAN/)
  expect(landlordCheck({ landlordName: '', landlordAddress: '', iban: '' }, true).detail).toMatch(/beim Objekt/)
  // Eine eigene Unterschrift im Anschreiben nennt den Erklärenden (wie `senderMissing`): nichts zu tun
  const signed = landlordCheck({ landlordName: '', landlordAddress: '', iban: '' }, false, true)
  expect(signed).toMatchObject({ level: 'gruen', hint: true })
  expect(signed.cta).toBeUndefined()
  expect(signed.detail).toMatch(/eigene Unterschrift/)
  expect(signed.detail).not.toMatch(/weder Absender noch Unterschrift/)
  // Ohne Anschrift grün mit ruhigem Satz, kein offener Punkt für bestehende Nutzer
  const noAddress = landlordCheck({ landlordName: 'Erika Muster', landlordAddress: '', iban: 'DE89370400440532013000' }, false)
  expect(noAddress).toEqual({ level: 'gruen', hint: true, detail: 'Erika Muster · ohne eigene Anschrift, die Rücksendeangabe nennt die Adresse des Objekts · IBAN eingetragen' })
  expect(landlordCheck({ landlordName: 'Erika Muster', landlordAddress: 'Weg 1, 12345 Ort', iban: ' ' }, false))
    .toEqual({ level: 'gruen', hint: true, detail: 'Erika Muster · Weg 1, 12345 Ort · keine IBAN eingetragen' })
  expect(LANDLORD_CHECK).toBe('Vermieter und Bankverbindung')
})

test('Zeile „Kosten erfasst“ ohne Kosten nennt beide Wege: Beleg hochladen oder von Hand erfassen', async () => {
  const { noCostsDetail } = await import('./cockpitChecks')
  const text = noCostsDetail('2025')
  expect(text).toMatch(/^Für 2025 sind noch keine Kosten erfasst\./)
  expect(text).toMatch(/Belege/)
  expect(text).toContain('auf der Seite Kosten mit „+ Kostenposition anlegen“')
})

// #755: Eine selbst genutzte Wohnung ohne Personenzahl trägt bei einer Position nach Personenzahl nichts, die Mieter tragen
// ihren Anteil mit. Das Cockpit liest den Hinweis `basis.self-no-persons` der Berechnung und baut ihre Bedingung nicht nach.
const notice = (over: Partial<Notice> = {}): Notice => ({ code: 'basis.self-no-persons', level: 'warning', title: 'Personenzahl der eigenen Wohnung fehlt', text: '…', subject: { kind: 'unit', id: 'eg' }, ...over })

test('Hinweis der Berechnung zur Eigennutzung ohne Personenzahl: die Wohnung aus dem Gegenstand', () => {
  expect(selfWithoutPersonsId({ notices: [notice()] })).toBe('eg')
  expect(selfWithoutPersonsId({ notices: [notice({ code: 'basis.self-no-area' }), notice({ subject: { kind: 'unit', id: 'dg' } })] })).toBe('dg')
})

test('Hinweis zur Eigennutzung: ohne ihn, ohne Gegenstand oder bei einer Abrechnung vor #112 nichts', () => {
  expect(selfWithoutPersonsId({ notices: [] })).toBeNull()
  expect(selfWithoutPersonsId({})).toBeNull()
  expect(selfWithoutPersonsId({ notices: [notice({ code: 'basis.self-no-area' })] })).toBeNull()
  expect(selfWithoutPersonsId({ notices: [notice({ subject: undefined })] })).toBeNull()
  expect(selfWithoutPersonsId({ notices: [notice({ subject: { kind: 'tenancy', id: 't1' } })] })).toBeNull()
})

const selfFlat = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id.toUpperCase(), areaM2: 60, participates: false, selfUsed: true, ...over })

test('Eigennutzung ohne Personenzahl: der Hinweis löst aus, das Cockpit nennt alle selbst genutzten Wohnungen ohne Personenzahl', () => {
  const units = [selfFlat('eg'), selfFlat('dg'), selfFlat('og', { selfPersons: 2 }), selfFlat('ug', { participates: true, selfUsed: false })]
  expect(selfUnitsWithoutPersons(units, 'eg', '2025-01-01', '2025-12-31').map((u) => u.id)).toEqual(['eg', 'dg'])
  // eine Wohnung, die erst später selbst genutzt wird, gehört nicht in dieses Jahr
  const later = selfFlat('ug', { participates: true, selfUsed: false, usageChanges: [{ from: '2026-01-01', usage: 'eigen' }] })
  expect(selfUnitsWithoutPersons([selfFlat('eg'), later], 'eg', '2025-01-01', '2025-12-31').map((u) => u.id)).toEqual(['eg'])
  // Der Gegenstand des Hinweises gilt allein, wenn er nicht in der eigenen Liste steht; ohne ihn keine Wohnung
  expect(selfUnitsWithoutPersons([selfFlat('eg', { selfPersons: 2 }), selfFlat('dg')], 'eg', '2025-01-01', '2025-12-31').map((u) => u.id)).toEqual(['eg'])
  expect(selfUnitsWithoutPersons([selfFlat('dg')], 'weg', '2025-01-01', '2025-12-31')).toEqual([])
  // #1416: Auch ein selbst genutztes Zimmer, dessen Wohnungszähler nach Personen geteilt wird, ist Gegenstand des Hinweises
  expect(selfUnitsWithoutPersons([selfFlat('z2', { parentUnitId: 'w' }), selfFlat('eg', { selfPersons: 2 })], 'z2', '2025-01-01', '2025-12-31').map((u) => u.id)).toEqual(['z2'])
})

test('Zeile „Verteilbasis“ bei Eigennutzung ohne Personenzahl: Satz in Nutzersprache mit dem Folgeschaden', () => {
  const check = selfPersonsCheck(['EG'], false)
  expect(check.cta).toBe('Personenzahl eintragen')
  expect(check.detail).toBe('Für EG fehlt die Personenzahl des eigenen Haushalts. Die Mieter tragen sonst bei Kosten nach Personenzahl (auch wo ein Zähler nach Personen auf Zimmer geteilt wird) den Anteil Ihrer eigenen Wohnung mit; was wegen Leerstand bei Ihnen bleibt, ist dann in der Anlage V nicht abziehbar.')
  expect(selfPersonsCheck(['EG', 'DG'], false).detail).toBe('Für EG und DG fehlt die Personenzahl des eigenen Haushalts. Die Mieter tragen sonst bei Kosten nach Personenzahl (auch wo ein Zähler nach Personen auf Zimmer geteilt wird) den Anteil Ihrer eigenen Wohnungen mit; was wegen Leerstand bei Ihnen bleibt, ist dann in der Anlage V nicht abziehbar.')
})

test('Zeile „Verteilbasis“ bei abgeschlossener Abrechnung: Vergangenheit, der vorhandene Weg „Wieder öffnen“, kein neuer Rat', () => {
  const check = selfPersonsCheck(['EG'], true)
  expect(check.cta).toBe('Wohnung ansehen')
  expect(check.detail).toBe('In der abgeschlossenen Abrechnung fehlte für EG die Personenzahl des eigenen Haushalts; die Mieter haben bei Kosten nach Personenzahl (auch wo ein Zähler nach Personen auf Zimmer geteilt wird) den Anteil Ihrer eigenen Wohnung mitgetragen. Die Abrechnung bleibt, wie sie ist; mit „Wieder öffnen“ auf der Seite Abrechnung lässt sie sich ändern.')
  expect(selfPersonsCheck(['EG', 'DG'], true).cta).toBe('Wohnungen ansehen')
  // #1416: Sind es Zimmer, heißt es Zimmer
  expect(selfPersonsCheck(['Zimmer 2 in der Wohnung W'], false, true).detail).toBe('Für Zimmer 2 in der Wohnung W fehlt die Personenzahl des eigenen Haushalts. Die Mieter tragen sonst bei Kosten nach Personenzahl (auch wo ein Zähler nach Personen auf Zimmer geteilt wird) den Anteil Ihres eigenen Zimmers mit; was wegen Leerstand bei Ihnen bleibt, ist dann in der Anlage V nicht abziehbar.')
  expect(selfPersonsCheck(['Zimmer 2 in der Wohnung W'], true, true).cta).toBe('Zimmer ansehen')
})

test('Nächster Schritt: zuerst, was eine Zahl ändert, dann der Rest', () => {
  const c = (title: string, level: 'rot' | 'gelb' | 'gruen', over: { tab?: 'stammdaten'; changesNumbers?: true } = {}) => ({ title, level, ...over })
  const list = [c('Belege', 'gelb', { tab: 'stammdaten' }), c('Verteilbasis', 'gelb', { tab: 'stammdaten', changesNumbers: true }), c('Fertig', 'gruen')]
  expect(nextStep(list)?.title).toBe('Verteilbasis')
  expect(nextStep([c('Belege', 'gelb', { tab: 'stammdaten' }), c('Zähler', 'rot', { tab: 'stammdaten' })])?.title).toBe('Zähler')
  expect(nextStep([c('Belege', 'gelb', { tab: 'stammdaten' })])?.title).toBe('Belege')
  expect(nextStep([c('Fertig', 'gruen')])).toBeUndefined()
})

// #761: Bestand mit anderem Vermieter am Objekt und geerbten Angaben: ein Hinweis (zählt nicht als offen) mit den Werten.
test('#761: anderer Vermieter mit geerbten Angaben: Hinweis mit Werten und Frage, sonst wie bisher', () => {
  const inherited = [{ field: 'landlordAddress' as const, label: 'Anschrift', value: 'Hauptstr. 1, 12345 Ort' }, { field: 'iban' as const, label: 'IBAN', value: 'DE02 1203 0000 0000 2020 51' }]
  const c = landlordCheck({ landlordName: 'Erika und Max Muster', landlordAddress: 'Hauptstr. 1, 12345 Ort', iban: 'DE02120300000000202051' }, true, false, inherited)
  expect(c).toEqual({ level: 'gelb', hint: true, cta: 'Angaben prüfen', detail: 'Am Objekt steht ein anderer Vermieter als in den Einstellungen; Anschrift und Bankverbindung kommen aus den Einstellungen: Anschrift „Hauptstr. 1, 12345 Ort“, IBAN „DE02 1203 0000 0000 2020 51“. Stimmt das?' })
  expect(landlordCheck({ landlordName: 'Erika und Max Muster', landlordAddress: 'Hauptstr. 1, 12345 Ort', iban: 'DE02' }, true, false, []).level).toBe('gruen')
})

// #762, Punkt 3: Nach dem Abschluss sagt das Cockpit, was als Nächstes zu tun ist (Versand, Übernahme der Vorauszahlung,
// Zahlungen), und der „Nächste Schritt“ nennt das vor den übrigen gelben Punkten.
const claim = (over: Partial<OpenClaim> = {}): OpenClaim => ({ tenancyId: 't1', tenantName: 'Anna Becker', kind: 'operating', label: 'Abrechnung 2025', dueCents: 14054, openCents: 14054, unassignedCents: 0, ...over })
test('#762: nach dem Versand: Übernahme der Vorauszahlung (mit Sprung zur Karte) und Zahlungen aus den offenen Posten', () => {
  const step = (tenancyId: string, tenantName: string, state: 'pending' | 'taken' | 'blocked') => ({ tenancyId, tenantName, state })
  const claims = [claim(), claim({ tenancyId: 't2', tenantName: 'Familie Yilmaz', dueCents: -18044, openCents: -18044 }), claim({ tenancyId: 't2', tenantName: 'Familie Yilmaz', kind: 'heating', label: 'Heizkosten 2024/2025', dueCents: 3000, openCents: 3000 })]
  const after = afterCloseChecks({ sentAt: '2026-03-10', steps: [step('t1', 'Anna Becker', 'pending'), step('t2', 'Familie Yilmaz', 'taken')], claims })
  expect(after.map((c) => [c.title, c.level, c.tab])).toEqual([
    ['Vorauszahlung in die Staffel übernehmen', 'gelb', 'abrechnung'],
    ['Zahlungen aus der Abrechnung', 'gelb', 'mietkonto'],
  ])
  expect(after[0]?.focus).toEqual({ kind: 'section', section: 'prepaymentSteps' })
  // Bedienwege (#991): Die Zeile führt zur Karte der Posten, nicht nur auf die Seite
  expect(after[1]?.focus).toEqual({ kind: 'section', section: 'settlementClaims' })
  expect(after[0]?.detail).toMatch(/^Der Brief kündigt für Anna Becker eine neue Vorauszahlung an/)
  // Heizkostenposten zählen mit
  expect(after[1]?.detail.replace(/[\u00a0\u202f]/g, ' ')).toBe('Anna Becker (Abrechnung 2025): Nachzahlung 140,54 € noch nicht gebucht; Familie Yilmaz (Abrechnung 2025): Guthaben 180,44 € noch nicht ausgezahlt; Familie Yilmaz (Heizkosten 2024/2025): Nachzahlung 30,00 € noch nicht gebucht. Erfassen Sie sie im Mietkonto als Zahlung der Art „Abrechnung“, sobald sie fließen.')
  // Alles gebucht: grün, mit den Abrechnungen beim Namen; vor dem Versand nichts; ohne Posten keine Zeile
  const done = afterCloseChecks({ sentAt: '2026-03-10', steps: [step('t1', 'Anna Becker', 'taken')], claims: [claim({ openCents: 0 }), claim({ kind: 'heating', label: 'Heizkosten 2024/2025', openCents: 0 })] })
  expect(done.map((c) => c.level)).toEqual(['gruen', 'gruen'])
  expect(done[1]?.detail).toBe('Alle Nachzahlungen und Guthaben aus Abrechnung 2025 und Heizkosten 2024/2025 sind gebucht.')
  expect(afterCloseChecks({ sentAt: null, steps: [step('t1', 'Anna Becker', 'pending')], claims })).toEqual([])
  expect(afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [] })).toEqual([])
  // Eine Quelle: nextStep nimmt sie vor den übrigen gelben Punkten
  const belege = { title: 'Belege vollständig', level: 'gelb', tab: 'unterlagen:ordner' }
  expect(nextStep([belege, ...after])?.title).toBe('Vorauszahlung in die Staffel übernehmen')
  expect(nextStep([belege, ...done])?.title).toBe('Belege vollständig')
})

test('#762: zu viel gebucht und nicht zugeordnet sind eigene Sätze und nie „alle gebucht“', () => {
  const over = afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [claim({ openCents: -2000 }), claim({ tenancyId: 't2', tenantName: 'Lea', dueCents: -12166, openCents: 1000 })] })
  expect(over[0]?.level).toBe('gelb')
  // Durchsicht B1: Eine zugeordnete Zahlung zählt ganz, auch wenn das Ergebnis nach dem Wiederöffnen kleiner ist; der Satz
  // sagt, was zu tun ist (erstatten, zurückfordern), und nennt Ergebnis 0 nicht Guthaben.
  expect(over[0]?.detail.replace(/[\u00a0\u202f]/g, ' ')).toBe('Anna Becker (Abrechnung 2025): 20,00 € mehr gezahlt, als die Nachzahlung beträgt, zu erstatten; Lea (Abrechnung 2025): 10,00 € mehr ausgezahlt, als das Guthaben beträgt, zurückzufordern. Erfassen Sie den Ausgleich im Mietkonto als Zahlung der Art „Abrechnung“ oder prüfen Sie die Zahlungen dort.')
  const zero = afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [claim({ dueCents: 0, openCents: 11900 })] })
  expect(zero[0]?.detail.replace(/[\u00a0\u202f]/g, ' ')).toMatch(/^Anna Becker \(Abrechnung 2025\): 119,00 € ausgezahlt, obwohl die Abrechnung jetzt ausgeglichen ist, zurückzufordern\./)
  const loose = afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [claim({ openCents: 0, unassignedCents: 3000 })] })
  expect(loose[0]?.level).toBe('gelb')
  expect(loose[0]?.detail.replace(/[\u00a0\u202f]/g, ' ')).toBe('Anna Becker: Zahlungen „Abrechnung“ über 30,00 € gehören zu keiner abgeschlossenen Abrechnung.')
})

// #762 nach #763: die Posten des Cockpits aus der Antwort von `GET /api/settlement-claims`, nur dieses Objekts und Zeitraums
// samt getrennter Heizkosten, deren Heizperiode darin endet; nicht zugeordnete Zahlungen je Mietverhältnis.
const key = (k: string) => parsePeriodKey(k) ?? expect.fail(`kein Schlüssel ${k}`)
test('#762: offene Posten aus den Posten des Servers', () => {
  const base = { designation: 'x', unitName: 'EG', tenancyEnd: null, sentAt: '2026-03-10', closedOn: '2026-03-09', payments: [] }
  const claims = {
    claims: [
      { ...base, key: 'a', tenancyId: 't1', tenantName: 'Anna', label: 'Abrechnung 2025', source: { kind: 'property' as const, propertyId: 'p1', period: key('2025-01') }, periodTo: '2025-12-31', dueCents: 5000, openCents: 5000 },
      { ...base, key: 'b', tenancyId: 't1', tenantName: 'Anna', label: 'Heizkosten 2024/2025', source: { kind: 'heating' as const, plantId: 'h1', propertyId: 'p1', period: key('2024-07') }, periodTo: '2025-06-30', dueCents: -2000, openCents: 0 },
      { ...base, key: 'c', tenancyId: 't1', tenantName: 'Anna', label: 'Abrechnung 2024', source: { kind: 'property' as const, propertyId: 'p1', period: key('2024-01') }, periodTo: '2024-12-31', dueCents: 900, openCents: 900 },
      { ...base, key: 'd', tenancyId: 't9', tenantName: 'Fremd', label: 'Abrechnung 2025', source: { kind: 'property' as const, propertyId: 'p2', period: key('2025-01') }, periodTo: '2025-12-31', dueCents: 100, openCents: 100 },
    ],
    unassigned: [{ paymentId: 'z', tenancyId: 't1', tenantName: 'Anna', unitName: 'EG', date: '2026-04-01', cents: 3000 }],
  }
  const got = openClaimsOf(claims, 'p1', { key: '2025-01', from: '2025-01-01', to: '2025-12-31' })
  expect(got.map((c) => [c.label, c.kind, c.openCents, c.unassignedCents])).toEqual([['Abrechnung 2025', 'operating', 5000, 3000], ['Heizkosten 2024/2025', 'heating', 0, 3000]])
  expect(openClaimsOf(null, 'p1', { key: '2025-01', from: '2025-01-01', to: '2025-12-31' })).toEqual([])
})

test('#790 dritte Durchsicht S2: nachgezahlte Vorauszahlungen sind kein „mehr gebucht“, sondern noch auszuzahlen', () => {
  const paidAll = afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [claim({ dueCents: 30000, laterCents: 10000, openCents: -10000 })] })
  expect(paidAll[0]?.detail.replace(/[\u00a0\u202f]/g, ' ')).toBe('Anna Becker (Abrechnung 2025): nachgezahlte Vorauszahlungen 100,00 € noch nicht ausgezahlt. Erfassen Sie sie im Mietkonto als Zahlung der Art „Abrechnung“, sobald sie fließen.')
  const credit = afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [claim({ dueCents: -5000, laterCents: 10000, openCents: -15000 })] })
  expect(credit[0]?.detail.replace(/[\u00a0\u202f]/g, ' ')).toBe('Anna Becker (Abrechnung 2025): Guthaben und nachgezahlte Vorauszahlungen 150,00 € noch nicht ausgezahlt. Erfassen Sie sie im Mietkonto als Zahlung der Art „Abrechnung“, sobald sie fließen.')
})

test('#790 vierte Durchsicht S3: was sich mit dem Rückstand im Mietkonto ausgleicht, ist nicht „noch nicht ausgezahlt“', () => {
  const text = (c: OpenClaim) => afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [c] })[0]?.detail.replace(/[  ]/g, ' ')
  expect(text(claim({ dueCents: 20000, laterCents: 10000, openCents: -10000, offsetCents: 10000 }))).toBe('Anna Becker (Abrechnung 2025): nachgezahlte Vorauszahlungen 100,00 € gleichen sich mit dem Rückstand im Mietkonto aus; nichts auszuzahlen, solange der Rückstand besteht.')
  expect(text(claim({ dueCents: 20000, laterCents: 10000, openCents: -10000, offsetCents: 4000 }))).toBe('Anna Becker (Abrechnung 2025): nachgezahlte Vorauszahlungen 60,00 € noch nicht ausgezahlt. Erfassen Sie sie im Mietkonto als Zahlung der Art „Abrechnung“, sobald sie fließen. Anna Becker (Abrechnung 2025): nachgezahlte Vorauszahlungen 40,00 € gleichen sich mit dem Rückstand im Mietkonto aus; nichts auszuzahlen, solange der Rückstand besteht.')
})

// Zweite Durchsicht, 6: Ist der Rest größer als das Ergebnis (zugeordnete Zahlung nach dem Wiederöffnen), nennt der Satz
// beides, statt den Rest „Nachzahlung“ bzw. „Guthaben“ zu nennen.
test('Zweite Durchsicht 6: Rest größer als das Ergebnis in derselben Richtung', () => {
  const plain = (s: string | undefined) => (s ?? '').replace(/[  ]/g, ' ')
  const back = afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [claim({ dueCents: 10400, openCents: 22300 })] })
  expect(plain(back[0]?.detail)).toMatch(/^Anna Becker \(Abrechnung 2025\): Nachzahlung 104,00 € und eine zugeordnete Auszahlung, zusammen 223,00 € noch nicht gebucht\./)
  const credit = afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [claim({ dueCents: -5000, openCents: -12000 })] })
  expect(plain(credit[0]?.detail)).toMatch(/^Anna Becker \(Abrechnung 2025\): Guthaben 50,00 € und eine zugeordnete Zahlung des Mieters, zusammen 120,00 € noch nicht ausgezahlt\./)
  // Gleich groß oder kleiner wie bisher
  expect(plain(afterCloseChecks({ sentAt: '2026-03-10', steps: null, claims: [claim({ dueCents: 30000, openCents: 20000 })] })[0]?.detail)).toMatch(/^Anna Becker \(Abrechnung 2025\): Nachzahlung 200,00 € noch nicht gebucht/)
})

describe('vatOptionUnconfirmed (#316, vat.option-unconfirmed)', () => {
  const opted = { from: '2026-07', treatment: 'opted' as const, onTop: 'yes' as const, amountsBasis: 'net' as const, optedAreaM2: null, endReason: null, consentOn: null }
  it('nennt eine Option ohne Bestätigung im neuen Jahr', () => {
    const t = { id: 't', tenantName: 'Bäckerei Korn', end: null, vat: [opted], vatConfirmations: [{ year: 2026, answer: 'yes' as const, areaM2: null, confirmedOn: '2026-07-01' }] }
    const check = vatOptionUnconfirmed([t], '2027-01-10')
    expect(check?.level).toBe('gelb')
    expect(check?.detail).toMatch(/Bäckerei Korn/)
    expect(check?.detail).toMatch(/§ 9 Abs\. 2 UStG/)
    expect(vatOptionUnconfirmed([t], '2026-12-31')).toBeNull()
  })
  it('ohne Option, nach dem Ende und nach einer Stufe ohne Steuer keine Zeile', () => {
    expect(vatOptionUnconfirmed([{ id: 't', tenantName: 'A', end: null }], '2027-01-10')).toBeNull()
    expect(vatOptionUnconfirmed([{ id: 't', tenantName: 'A', end: '2026-12-31', vat: [opted] }], '2027-01-10')).toBeNull()
    expect(vatOptionUnconfirmed([{ id: 't', tenantName: 'A', end: null, vat: [opted, { ...opted, from: '2027-01', treatment: 'exempt', onTop: 'no' }] }], '2027-01-10')).toBeNull()
  })
  it('Antwort „Nein oder weiß nicht“ für das Jahr ist eine Antwort: kein Hinweis (Durchsicht S1-4)', () => {
    const t = { id: 't', tenantName: 'A', end: null, vat: [opted], vatConfirmations: [{ year: 2027, answer: 'no' as const, areaM2: null, confirmedOn: '2027-01-05' }] }
    expect(vatOptionUnconfirmed([t], '2027-01-10')).toBeNull()
    // Eine Antwort des Vorjahres zählt im neuen Jahr nicht.
    expect(vatOptionUnconfirmed([t], '2028-01-10')?.tenancyIds).toEqual(['t'])
  })
})

test('#699: Fehlt der Versand noch an einzelne, nennt die Unterzeile sie mit der Frist', () => {
  expect(cockpitSubtitle({ loaded: true, fresh: false, open: ['Abgeschlossen & versendet'], closed: true, missing: ['Berger'], deadline: '2026-12-31' })).toBe('Noch nicht versendet an Berger (Frist am 31.12.2026).')
})
