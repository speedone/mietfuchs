// Cockpit-Prüfungen (#142): Nicht umlagefähige Positionen werden nie verteilt; ihr gespeicherter
// Schlüssel darf deshalb weder Ablesungen verlangen noch die Verteilbasis prüfen lassen.
import { calendarPeriod } from '../../shared/period.ts'
import { expect, test } from 'vitest'
import type { CostItem, Tenancy, Unit } from './types'
import { participatingUnits, cockpitSubtitle, itemsDetail, meterTypesInUse, tenanciesDetail, usesUnitBasis, countsByUnits, missingSincePrevious, condoWithoutHousingMoney, selfWithoutPersons, selfPersonsCheck, nextStep } from './cockpitChecks'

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
    .toBe('Versendet am 02.03.2026; noch offen: „Belege vollständig“.')
  expect(cockpitSubtitle({ loaded: true, fresh: false, open: [], closed: true, sentAt: '2026-03-02' })).toBe('Versendet am 02.03.2026; nichts mehr offen.')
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
// ihren Anteil mit. Das Cockpit nennt es unter denselben Bedingungen wie die Berechnung (`basis.self-no-persons`).
const flat = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id.toUpperCase(), areaM2: 60, participates: false, selfUsed: true, ...over })
const lease = (unitId: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id: `t-${unitId}`, unitId, tenantName: 'Mieter', persons: 2, personHistory: [{ from: '2025-01-01', persons: 2 }], start: '2024-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const year = { from: '2025-01-01', to: '2025-12-31' }
const refuse = item('Müllabfuhr', { key: 'persons' })

test('Eigennutzung ohne Personenzahl bei einer Position nach Personenzahl: die Wohnung wird genannt', () => {
  const rented = { ...flat('og'), participates: true, selfUsed: false }
  expect(selfWithoutPersons([flat('eg'), rented], [lease('og')], [refuse], year.from, year.to).map((u) => u.id)).toEqual(['eg'])
})

test('Eigennutzung ohne Personenzahl: nichts zu nennen, wenn die Berechnung nicht warnt', () => {
  const rented = { ...flat('og'), participates: true, selfUsed: false }
  const call = (units: Unit[], tenancies: Tenancy[], items: CostItem[]) => selfWithoutPersons(units, tenancies, items, year.from, year.to)
  // Personenzahl vorhanden
  expect(call([flat('eg', { selfPersons: 2 }), rented], [lease('og')], [refuse])).toEqual([])
  // keine Position nach Personenzahl (oder nicht umlagefähig)
  expect(call([flat('eg'), rented], [lease('og')], [item('Grundsteuer', { key: 'area' })])).toEqual([])
  expect(call([flat('eg'), rented], [lease('og')], [item('Nicht umlagefähig', { key: 'persons' })])).toEqual([])
  // die Position verteilt nur auf andere Wohnungen
  expect(call([flat('eg'), rented], [lease('og')], [item('Müllabfuhr', { key: 'persons', participantUnitIds: ['og'] })])).toEqual([])
  // vermietet statt selbst genutzt
  expect(call([rented], [lease('og')], [refuse])).toEqual([])
  // ohne jede Personenzahl bei den Mietern fehlt die ganze Basis (`item.no-basis`), nicht die eigene Wohnung
  expect(call([flat('eg'), rented], [lease('og', { persons: 0, personHistory: [{ from: '2024-01-01', persons: 0 }] })], [refuse])).toEqual([])
})

test('Eigennutzung ohne Personenzahl: Nutzungswechsel zählt nach dem Zeitraum', () => {
  const rented = { ...flat('og'), participates: true, selfUsed: false }
  // erst ab 2026 selbst genutzt: 2025 nichts, 2026 die Wohnung
  const later = { ...rented, id: 'dg', name: 'DG', usageChanges: [{ from: '2026-01-01', usage: 'eigen' as const }] }
  expect(selfWithoutPersons([later], [lease('dg'), lease('og')], [refuse], '2025-01-01', '2025-12-31')).toEqual([])
  expect(selfWithoutPersons([later], [lease('og')], [refuse], '2026-01-01', '2026-12-31').map((u) => u.id)).toEqual(['dg'])
  // bis Mitte 2025 selbst genutzt, danach vermietet: im Jahr an mindestens einem Tag selbst genutzt
  const gone = { ...flat('eg'), usageChanges: [{ from: '2025-07-01', usage: 'vermietet' as const }] }
  expect(selfWithoutPersons([gone], [lease('og')], [refuse], year.from, year.to).map((u) => u.id)).toEqual(['eg'])
})

test('Zeile „Verteilbasis“ bei Eigennutzung ohne Personenzahl: Satz in Nutzersprache mit dem Folgeschaden', () => {
  const check = selfPersonsCheck([flat('eg')])
  expect(check.cta).toBe('Personenzahl eintragen')
  expect(check.detail).toBe('Für EG fehlt die Personenzahl des eigenen Haushalts. Die Mieter tragen sonst bei Kosten nach Personenzahl den Anteil Ihrer eigenen Wohnung mit.')
  expect(selfPersonsCheck([flat('eg'), flat('dg')]).detail).toBe('Für EG und DG fehlt die Personenzahl des eigenen Haushalts. Die Mieter tragen sonst bei Kosten nach Personenzahl den Anteil Ihrer eigenen Wohnungen mit.')
})

test('Nächster Schritt: zuerst, was eine Zahl ändert, dann der Rest', () => {
  const c = (title: string, level: 'rot' | 'gelb' | 'gruen', over: { tab?: 'stammdaten'; changesNumbers?: true } = {}) => ({ title, level, ...over })
  const list = [c('Belege', 'gelb', { tab: 'stammdaten' }), c('Verteilbasis', 'gelb', { tab: 'stammdaten', changesNumbers: true }), c('Fertig', 'gruen')]
  expect(nextStep(list)?.title).toBe('Verteilbasis')
  expect(nextStep([c('Belege', 'gelb', { tab: 'stammdaten' }), c('Zähler', 'rot', { tab: 'stammdaten' })])?.title).toBe('Zähler')
  expect(nextStep([c('Belege', 'gelb', { tab: 'stammdaten' })])?.title).toBe('Belege')
  expect(nextStep([c('Fertig', 'gruen')])).toBeUndefined()
})
