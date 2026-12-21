// Nebenkostenmodell am Mietverhältnis (#93), die Seite der Oberfläche.
import { describe, expect, test } from 'vitest'
import { DELETE_UNDO } from './unitForm'
import { parseMonthText } from './monthText'
import { COST_MODEL_LABELS, HEATING_MODEL_LABELS, SELF_SUPPLY_TENANCY_HINT, depositLimitHint, unitKindAtStart, parkingKindLeft, buildPersonHistory, buildSchedule, costModelBadge, costModelBody, defaultTenancyUnitId, notSettledText, overlapQuestion, parsePersons, partialMonthNote, prepaymentColumn, scheduleField, scheduleMonthText, showsFlatRates, startsSchedule, EMPTY_RENT_DUE, legalRentDue, rentDueBody, rentDueFormOf, rentDueHint, rentDueOptions, rentDueProblems, tenancyCostLinks, documentsOnDelete, tenancyDeleteMessage, tenancyRequired, personsRequired, scheduleNow, scheduleText, scheduleDay, prepaymentNow } from './tenancyModel'
import type { Tenancy, Unit } from './types'
import { fmtEuro } from './api'

test('die Staffel der Pauschale erscheint nur bei einer Pauschale', () => {
  expect(showsFlatRates('flatRate', 'settlement')).toBe(true)
  expect(showsFlatRates('settlement', 'flatRate')).toBe(true)
  expect(showsFlatRates('inclusive', undefined)).toBe(false)
})

test('„Abrechnung“ wird als null gespeichert, damit ohne Angabe dasselbe gilt wie vorher', () => {
  expect(costModelBody('settlement', 'inclusive')).toEqual({ costModel: null, heatingModel: 'inclusive' })
})

test('der Hinweis „Ohne Abrechnung“ nennt das Modell in Worten', () => {
  expect(notSettledText({ tenancyId: 't', tenantName: 'Jonas Schulz', unitName: 'OG', costModel: 'flatRate', heatingModel: 'settlement' }))
    .toBe('Jonas Schulz (OG): Betriebskosten als Pauschale')
  expect(notSettledText({ tenancyId: 't', tenantName: 'A', unitName: 'EG', costModel: 'inclusive', heatingModel: 'inclusive' }))
    .toBe('A (EG): Betriebskosten in der Miete enthalten, Heizung in der Miete enthalten')
  expect(Object.keys(COST_MODEL_LABELS)).toEqual(['settlement', 'flatRate', 'inclusive'])
  // Integrationsdurchsicht 0.13.0, S1: ganz in einer Zeit ohne Vermietung.
  expect(notSettledText({ tenancyId: 't', tenantName: 'A', unitName: 'EG', costModel: 'settlement', heatingModel: 'settlement', usageConflict: { prepaymentCents: 100000 } }))
    .toBe('A (EG): ganz in einer Zeit, in der die Einheit nicht vermietet ist; keine Abrechnung, Vorauszahlungen von 1.000,00\u00a0€ werden nicht angerechnet')
})

// #135: Eine vermietete Garage hat keine Bewohner. 0 Personen muss gehen, sonst steht sie mit einer
// erfundenen Person in der Verteilbasis des Personenschlüssels.
test('Personenzahl: 0 und ganze Zahlen sind erlaubt, negativ, gebrochen und leer nicht', () => {
  expect(parsePersons('0')).toBe(0)
  expect(parsePersons('3')).toBe(3)
  expect(parsePersons(' 2 ')).toBe(2)
  expect(parsePersons('')).toBeNull()
  expect(parsePersons('  ')).toBeNull()
  expect(parsePersons('-1')).toBeNull()
  expect(parsePersons('1,5')).toBeNull()
  expect(parsePersons('1.5')).toBeNull()
  expect(parsePersons('zwei')).toBeNull()
})

test('Personen-Staffel: 0 Personen wird übernommen, die erste Zeile ohne Datum gilt ab Einzug', () => {
  expect(buildPersonHistory([{ from: '', persons: '0' }], '2025-03-01')).toEqual({ personHistory: [{ from: '2025-03-01', persons: 0 }] })
})

test('Personen-Staffel: die Meldung nennt, was erlaubt ist', () => {
  const result = buildPersonHistory([{ from: '', persons: '-1' }], '2025-03-01')
  if (!('error' in result)) return expect.fail('negative Personenzahl angenommen')
  expect(result.error).toMatch(/0/)
  expect(result.error).toMatch(/ganze Zahl/)
})

test('Personen-Staffel: sortiert nach Datum, eine spätere Zeile ohne Datum ist ein Fehler', () => {
  expect(buildPersonHistory([{ from: '2025-07-01', persons: '1' }, { from: '2025-01-01', persons: '2' }], '2025-01-01'))
    .toEqual({ personHistory: [{ from: '2025-01-01', persons: 2 }, { from: '2025-07-01', persons: 1 }] })
  expect(buildPersonHistory([{ from: '', persons: '1' }, { from: '', persons: '2' }], '2025-01-01')).toHaveProperty('error')
  expect(buildPersonHistory([], '2025-01-01')).toHaveProperty('error')
})

test('neues Mietverhältnis: vorgewählt wird die erste vermietbare Wohnung ohne laufendes Mietverhältnis (#142)', () => {
  const units: Unit[] = [
    { id: 'eigen', propertyId: 'p', name: 'EG', areaM2: 80, participates: false, selfUsed: true },
    { id: 'belegt', propertyId: 'p', name: 'OG', areaM2: 60, participates: true },
    { id: 'frei', propertyId: 'p', name: 'DG', areaM2: 40, participates: true },
  ]
  const ten = (unitId: string, end: string | null): Tenancy => ({ id: unitId, unitId, tenantName: 'X', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
  const heute = '2026-10-01'
  expect(defaultTenancyUnitId(units, [ten('belegt', null)], heute)).toBe('frei')
  // ein beendetes Mietverhältnis belegt die Wohnung nicht mehr
  expect(defaultTenancyUnitId(units, [ten('belegt', '2025-06-30')], heute)).toBe('belegt')
  // alle vermietbaren belegt: die erste vermietbare, nie die selbstgenutzte
  expect(defaultTenancyUnitId(units, [ten('belegt', null), ten('frei', null)], heute)).toBe('belegt')
  // gar keine vermietbare: die erste Wohnung, wie bisher
  expect(defaultTenancyUnitId([units[0] as Unit], [], heute)).toBe('eigen')
  expect(defaultTenancyUnitId([], [], heute)).toBe('')
})

// #142: Die Liste der Mietverhältnisse zeigte das Nebenkostenmodell nicht.
test('Kennzeichen des Nebenkostenmodells in der Liste: nichts bei Abrechnung, sonst knapp', () => {
  expect(costModelBadge(undefined, undefined)).toBeNull()
  expect(costModelBadge(null, null)).toBeNull()
  expect(costModelBadge('settlement', 'settlement')).toBeNull()
  expect(costModelBadge('flatRate', 'flatRate')).toBe('Pauschale')
  expect(costModelBadge('inclusive', 'inclusive')).toBe('inklusiv')
  expect(costModelBadge('flatRate', null)).toBe('kalt pauschal · Heizung abgerechnet')
  expect(costModelBadge(null, 'inclusive')).toBe('kalt abgerechnet · Heizung inklusiv')
  expect(costModelBadge('inclusive', 'flatRate')).toBe('kalt inklusiv · Heizung pauschal')
})

// #204: Zwei Mietverhältnisse derselben Wohnung, die sich überschneiden, berechnen die Wohnung für
// die gemeinsamen Tage doppelt. Beim Speichern fragt die Oberfläche nach; der Server lehnt nicht ab.
test('Rückfrage bei Überschneidung: nennt Mieter und Zeitraum deutsch, gesiezt; sonst keine', () => {
  const ten = (id: string, unitId: string, tenantName: string, start: string, end: string | null) =>
    ({ id, unitId, tenantName, start, end }) as Tenancy
  const bestand = [ten('x', 'A', 'Xaver', '2023-01-01', '2025-09-30'), ten('z', 'B', 'Zora', '2020-01-01', null)]
  const q = overlapQuestion({ unitId: 'A', start: '2025-09-01', end: null }, bestand)
  expect(q?.title).toBe('Mietverhältnisse überschneiden sich')
  expect(q?.message).toContain('„Xaver“ vom 01.09.2025 bis 30.09.2025')
  expect(q?.message).toContain('Trotzdem speichern?')
  expect(q?.message).toMatch(/Sie/)
  expect(q?.confirmLabel).toBe('Trotzdem speichern')
  // offener gemeinsamer Zeitraum
  expect(overlapQuestion({ unitId: 'B', start: '2025-03-01', end: null }, bestand)?.message).toContain('„Zora“ ab dem 01.03.2025')
  // lückenlos, andere Wohnung, das Mietverhältnis selbst beim Bearbeiten: keine Rückfrage
  expect(overlapQuestion({ unitId: 'A', start: '2025-10-01', end: null }, bestand)).toBeNull()
  expect(overlapQuestion({ unitId: 'C', start: '2025-01-01', end: null }, bestand)).toBeNull()
  expect(overlapQuestion({ id: 'x', unitId: 'A', start: '2023-01-01', end: '2025-12-31' }, bestand)).toBeNull()
  // ohne Einzug (Formular unvollständig) keine Rückfrage, das meldet die Prüfung davor
  expect(overlapQuestion({ unitId: 'A', start: '', end: null }, bestand)).toBeNull()
})

// Sichtprüfung E12: Nach dem Aufteilen für die getrennte Heizkostenabrechnung zeigte die Spalte
// „Vorauszahlung je Monat“ nur die übrige Vorauszahlung, und es sah aus, als sei sie gesunken.
test('die Spalte Vorauszahlung nennt die Heizvorauszahlung daneben', () => {
  const t = { prepayments: [{ from: '2024-01', monthlyCents: 28000 }, { from: '2025-05', monthlyCents: 16500 }], heatingPrepayments: [{ from: '2025-05', monthlyCents: 11500 }] }
  expect(prepaymentColumn(t)).toEqual([
    { label: 'ab 01/2024:', amount: '280,00\u00a0€' },
    { label: 'ab 05/2025:', amount: '165,00\u00a0€' },
    { label: '+ Heizung ab 05/2025:', amount: '115,00\u00a0€' },
  ])
  expect(prepaymentColumn({ prepayments: [{ from: '2024-01', monthlyCents: 28000 }] })).toEqual([{ label: null, amount: '280,00\u00a0€' }])
  expect(prepaymentColumn({ prepayments: [{ from: '2024-01', monthlyCents: 28000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 9000 }] })).toEqual([
    { label: null, amount: '280,00\u00a0€' },
    { label: '+ Heizung:', amount: '90,00\u00a0€' },
  ])
})

test('Mieter heizt selbst (Heizung PR 19): nur bei der Heizung wählbar, gespeichert wie gewählt, ohne Pauschale', () => {
  expect(Object.keys(HEATING_MODEL_LABELS)).toEqual(['settlement', 'flatRate', 'inclusive', 'selfSupply'])
  expect(Object.keys(COST_MODEL_LABELS)).not.toContain('selfSupply')
  expect(HEATING_MODEL_LABELS.selfSupply).toBe('Mieter heizt selbst (eigener Vertrag für Brennstoff, Wärme oder Strom)')
  expect(costModelBody('settlement', 'selfSupply')).toEqual({ costModel: null, heatingModel: 'selfSupply' })
  expect(showsFlatRates('settlement', 'selfSupply')).toBe(false)
  expect(costModelBadge(null, 'selfSupply')).toBe('Heizung selbst')
  expect(costModelBadge('flatRate', 'selfSupply')).toBe('kalt pauschal · Heizung selbst')
  // § 6 Abs. 2 Satz 6 CO2KostAufG: die Hinweispflicht steht unter der Auswahl (Prüfung M1).
  expect(SELF_SUPPLY_TENANCY_HINT).toMatch(/Wartung und Betriebsstrom, die Sie tragen, rechnet Mietfuchs weiter ab/)
  expect(SELF_SUPPLY_TENANCY_HINT).toMatch(/in Textform auf den Erstattungsanspruch und auf die Pflicht nach § 43 Abs\. 1 GModG hinweisen \(§ 6 Abs\. 2 Satz 6 CO2KostAufG\)/)
  expect(SELF_SUPPLY_TENANCY_HINT).toMatch(/12 Monaten/)
})

// Die eine Stelle, die einen Monat liest, ist parseMonthText (Durchsicht K4: parseScheduleMonth entfällt).
const scheduleKey = (text: string): string | null => {
  const r = parseMonthText(text)
  return r.kind === 'month' ? r.key : null
}

test('Monat einer Staffel: auch in deutscher Schreibweise, wie sie Safari und Firefox ohne Monatsauswahl bekommen', () => {
  // Chrome liefert aus der Monatsauswahl immer JJJJ-MM
  expect(scheduleKey('2026-01')).toBe('2026-01')
  // Safari auf dem Mac und Firefox zeigen ein Textfeld; dort tippt man, was man kennt
  expect(scheduleKey('01.2026')).toBe('2026-01')
  expect(scheduleKey('1.2026')).toBe('2026-01')
  expect(scheduleKey('10/2026')).toBe('2026-10')
  expect(scheduleKey(' 01.01.2026 ')).toBe('2026-01')
  expect(scheduleKey('1.10.2026')).toBe('2026-10')
  expect(scheduleKey('2026-10-01')).toBe('2026-10')
})

test('Monat einer Staffel: ein Tag mitten im Monat und Unsinn werden nicht gedeutet', () => {
  // Eine Staffel gilt ab Monatsanfang; „15.10.2026“ still als Oktober zu lesen, hieße raten
  expect(scheduleKey('15.10.2026')).toBeNull()
  expect(scheduleKey('2026-10-15')).toBeNull()
  expect(scheduleKey('13.2026')).toBeNull()
  expect(scheduleKey('00.2026')).toBeNull()
  // seit dem Monatsfeld (#346, Schritt 5) auch mit Namen
  expect(scheduleKey('Januar 2026')).toBe('2026-01')
  expect(scheduleKey('26-01')).toBeNull()
  expect(scheduleKey('')).toBeNull()
  // ein Jahr außerhalb von 1900 bis 2100 ist ein Tippfehler
  expect(scheduleKey('01.0026')).toBeNull()
  expect(scheduleKey('01.2206')).toBeNull()
  expect(scheduleKey('01.2100')).toBe('2100-01')
})

test('Monat einer Staffel zur Anzeige: JJJJ-MM wird MM.JJJJ und lässt sich wieder lesen', () => {
  expect(scheduleMonthText('2026-01')).toBe('01.2026')
  expect(scheduleKey(scheduleMonthText('2026-10'))).toBe('2026-10')
  expect(scheduleMonthText('')).toBe('')
})

// Durchsicht von #287: „+ Mieterhöhung ab Monat …“, 900 € eingetragen, den Monat stehen lassen.
// Die neue Zeile galt dann „ab Einzug“, gesendet wurden zwei Einträge zum Einzugsmonat, und nach
// „es gilt der letzte Eintrag“ galten 900 € rückwirkend ab Einzug. „Ab Einzug“ gibt es deshalb nur
// in der ersten Zeile einer Staffel; in jeder weiteren ist ein fehlender Monat ein Fehler.
test('Staffel aus dem Formular: nur die erste Zeile darf ohne Monat ab Einzug gelten', () => {
  expect(buildSchedule([{ from: '', amount: '800,00' }], '2025-02-01', 'baseRent')).toEqual({ schedule: [{ from: '2025-02', monthlyCents: 80000 }] })
  expect(buildSchedule([{ from: '02.2025', amount: '800,00' }, { from: '', amount: '900,00' }], '2025-02-01', 'baseRent'))
    .toEqual({ problems: [{ field: 'baseRent.1.from', short: 'Monat fehlt', text: 'Kaltmiete, Zeile 2: Geben Sie den Monat ein, ab dem der Betrag gilt.' }] })
  expect(buildSchedule([{ from: '', amount: '150,00' }, { from: '', amount: '170,00' }], '2025-02-01', 'prepayment'))
    .toEqual({ problems: [{ field: 'prepayment.1.from', short: 'Monat fehlt', text: 'Vorauszahlung, Zeile 2: Geben Sie den Monat ein, ab dem der Betrag gilt.' }] })
  expect(buildSchedule([{ from: '01.2025', amount: '90,00' }, { from: '', amount: '95,00' }], '2025-01-01', 'flatRate'))
    .toEqual({ problems: [{ field: 'flatRate.1.from', short: 'Monat fehlt', text: 'Pauschale, Zeile 2: Geben Sie den Monat ein, ab dem der Betrag gilt.' }] })
  expect(buildSchedule([{ from: '05.2025', amount: '120,00' }, { from: '', amount: '130,00' }], '2025-01-01', 'heatingPrepayment'))
    .toEqual({ problems: [{ field: 'heatingPrepayment.1.from', short: 'Monat fehlt', text: 'Heizvorauszahlung, Zeile 2: Geben Sie den Monat ein, ab dem der Betrag gilt.' }] })
  // mit Monat: gilt ab diesem Monat
  expect(buildSchedule([{ from: '02.2025', amount: '800,00' }, { from: '01.2026', amount: '900,00' }], '2025-02-01', 'baseRent'))
    .toEqual({ schedule: [{ from: '2025-02', monthlyCents: 80000 }, { from: '2026-01', monthlyCents: 90000 }] })
  // ganz leere Zeilen fallen weg, wo sie auch stehen
  expect(buildSchedule([{ from: '', amount: '' }, { from: '', amount: ' ' }], '2025-02-01', 'baseRent')).toEqual({ schedule: [] })
})

test('Staffel aus dem Formular: zwei Zeilen zum selben Monat werden nicht still zusammengelegt', () => {
  // Die erste ohne Monat gilt ab Einzug; eine zweite mit dem Einzugsmonat überschriebe sie rückwirkend.
  expect(buildSchedule([{ from: '', amount: '800,00' }, { from: '02.2025', amount: '900,00' }], '2025-02-01', 'baseRent'))
    .toEqual({ problems: [{ field: 'baseRent.1.from', short: 'Monat doppelt', text: 'Kaltmiete, Zeile 2: Eine andere Zeile gilt schon ab Februar 2025. Geben Sie jeder Zeile einen eigenen Monat.' }] })
})

test('Staffel aus dem Formular: Monat und Betrag werden geprüft', () => {
  expect(buildSchedule([{ from: '03.', amount: '800,00' }], '2025-02-01', 'baseRent'))
    .toEqual({ problems: [{ field: 'baseRent.0.from', short: 'Jahr fehlt', text: 'Kaltmiete, Zeile 1: Geben Sie zum Monat auch das Jahr ein, etwa „3.2025“.' }] })
  // in einer weiteren Zeile gibt es kein „ab Einzug“, also auch keinen Hinweis darauf
  expect(buildSchedule([{ from: '02.2025', amount: '800,00' }, { from: '.2026', amount: '900,00' }], '2025-02-01', 'baseRent'))
    .toEqual({ problems: [{ field: 'baseRent.1.from', short: 'Monat fehlt', text: 'Kaltmiete, Zeile 2: Geben Sie zum Jahr auch den Monat ein, etwa „3.2025“.' }] })
  expect(buildSchedule([{ from: '02.2025', amount: 'viel' }], '2025-02-01', 'baseRent')).toEqual({ problems: [{ field: 'baseRent.0.amount', short: 'Kein Betrag', text: 'Kaltmiete, Zeile 1: Geben Sie den Betrag je Monat ein, etwa „800,00“.' }] })
  expect(buildSchedule([{ from: '02.2025', amount: '-5,00' }], '2025-02-01', 'heatingPrepayment')).toEqual({ problems: [{ field: 'heatingPrepayment.0.amount', short: 'Betrag negativ', text: 'Heizvorauszahlung, Zeile 1: Geben Sie den Betrag je Monat ein, etwa „800,00“.' }] })
  // alle Angaben auf einmal, je mit ihrem Feld (#346, Schritt 5)
  expect(buildSchedule([{ from: '13.2025', amount: 'viel' }, { from: '', amount: '900,00' }], '2025-02-01', 'baseRent')).toEqual({ problems: [
    { field: 'baseRent.0.from', short: 'Monat 13 gibt es nicht', text: 'Kaltmiete, Zeile 1: Den Monat 13 gibt es nicht. Geben Sie den Monat als Zahl von 1 bis 12 ein, etwa „3.2025“.' },
    { field: 'baseRent.0.amount', short: 'Kein Betrag', text: 'Kaltmiete, Zeile 1: Geben Sie den Betrag je Monat ein, etwa „800,00“.' },
    { field: 'baseRent.1.from', short: 'Monat fehlt', text: 'Kaltmiete, Zeile 2: Geben Sie den Monat ein, ab dem der Betrag gilt.' },
  ] })
  expect(scheduleField('flatRate', 3, 'amount')).toBe('flatRate.3.amount')
})

// Durchsicht von #287: Ein gespeicherter Altwert vor 1900 (oder nach 2100) steht im Feld, wie er ist, und
// das Speichern sagt, was am Jahr nicht stimmt, statt „Bitte noch das Jahr wählen“.
test('Staffel: ein gespeichertes Jahr außerhalb von 1900 bis 2100 heißt so, am Feld und mit Ort', () => {
  expect(buildSchedule([{ from: scheduleMonthText('1899-05'), amount: '800,00' }], '2025-02-01', 'baseRent')).toEqual({ problems: [
    { field: 'baseRent.0.from', short: 'Jahr außerhalb 1900 bis 2100', text: 'Kaltmiete, Zeile 1: Das Jahr 1899 liegt außerhalb von 1900 bis 2100. Bitte prüfen Sie das Jahr.' },
  ] })
})

test('Personen-Staffel: auch dort gilt nur die erste Zeile ohne Datum ab Einzug', () => {
  expect(buildPersonHistory([{ from: '', persons: '2' }, { from: '', persons: '3' }], '2025-02-01')).toEqual({ error: 'Bitte Personen-Staffel prüfen: Jede weitere Zeile braucht ein Datum.' })
})

// Durchsicht von fix/monatsauswahl, Kann 1: Eine weitere Stufe mit einem Monat vor dem Einzug galt
// still nie (vertipptes Jahr bei einer Mieterhöhung).
test('Staffel aus dem Formular: eine weitere Stufe vor dem Einzug wird gemeldet', () => {
  expect(buildSchedule([{ from: '02.2025', amount: '800,00' }, { from: '03.2015', amount: '900,00' }], '2025-02-01', 'baseRent'))
    .toEqual({ problems: [{ field: 'baseRent.1.from', short: 'Vor dem Einzug', text: 'Kaltmiete, Zeile 2: Die Zeile ab März 2015 liegt vor dem Einzug (Februar 2025) und gälte deshalb nie. Bitte prüfen Sie Monat und Jahr.' }] })
  // die erste Stufe vor dem Einzug gilt ab Einzug, wie bisher
  expect(buildSchedule([{ from: '01.2024', amount: '800,00' }], '2025-02-01', 'baseRent')).toEqual({ schedule: [{ from: '2024-01', monthlyCents: 80000 }] })
})

// Kann 2: „erste Zeile“ ist die erste Stufe, nicht die erste Position im Formular.
test('Staffel aus dem Formular: leere Zeilen davor zählen nicht, die erste Zeile mit Betrag ist die erste Stufe', () => {
  expect(buildSchedule([{ from: '', amount: '' }, { from: '', amount: '800,00' }], '2025-02-01', 'baseRent')).toEqual({ schedule: [{ from: '2025-02', monthlyCents: 80000 }] })
  expect(startsSchedule([{ from: '', amount: '' }, { from: '', amount: '800,00' }], 1)).toBe(true)
  expect(startsSchedule([{ from: '02.2025', amount: '800,00' }, { from: '', amount: '' }], 1)).toBe(false)
  expect(startsSchedule([{ from: '', amount: '' }], 0)).toBe(true)
})

// Kann 3: Ein gespeicherter Wert mit Tag ('2024-02-15') ist kein Monat der Staffel. Die Berechnung
// vergleicht Text ('2024-02-15' > '2024-02'), er gälte dort erst ab März; ihn hier als Februar zu
// lesen, verschöbe beim nächsten Speichern still die Staffel. Er wird angezeigt, nicht gedeutet.
test('Staffel: ein gespeicherter Wert, der kein Monat ist, wird gemeldet und nicht gedeutet', () => {
  // scheduleMonthText lässt ihn stehen; das Monatsfeld zeigt ihn so, wie er gespeichert ist
  expect(scheduleMonthText('2024-02-15')).toBe('2024-02-15')
  expect(buildSchedule([{ from: scheduleMonthText('2024-02-15'), amount: '800,00' }], '2024-01-01', 'baseRent')).toEqual({ problems: [
    { field: 'baseRent.0.from', short: 'Nur Monat und Jahr', text: 'Kaltmiete, Zeile 1: Hier zählt nur der Monat ab dem Ersten. Geben Sie Monat und Jahr ohne Tag ein, etwa „3.2025“.' },
  ] })
})

// N15 aus #341: Bei einer Pauschale stand in der Spalte nur „-“, obwohl monatlich ein Betrag gezahlt wird.
test('die Spalte Vorauszahlung nennt eine Pauschale mit ihrem Betrag', () => {
  expect(prepaymentColumn({ prepayments: [], flatRates: [{ from: '2024-01', monthlyCents: 6000 }] })).toEqual([{ label: 'Pauschale:', amount: '60,00 €' }])
  expect(prepaymentColumn({ prepayments: [{ from: '2024-01', monthlyCents: 20000 }], flatRates: [{ from: '2024-01', monthlyCents: 5000 }, { from: '2025-07', monthlyCents: 5500 }] })).toEqual([
    { label: null, amount: '200,00 €' },
    { label: 'Pauschale ab 01/2024:', amount: '50,00 €' },
    { label: 'Pauschale ab 07/2025:', amount: '55,00 €' },
  ])
})

test('Anteil im angebrochenen Monat: Einzug am 15. zeigt Tage und Betrag wie die Abrechnung', () => {
  const rows = [{ from: '', amount: '150,00' }]
  expect(partialMonthNote(rows, '2026-10-15', '', 'prepayment')?.replace(/\s/g, ' '))
    .toBe('Einzug am 15.10.2026: Im Oktober 2026 zählen 17 von 31 Tagen, also 82,26 € statt 150,00 €.')
})

test('Anteil im angebrochenen Monat: nichts bei vollen Monaten, Rate 0 oder unfertigen Angaben', () => {
  expect(partialMonthNote([{ from: '', amount: '150,00' }], '2026-10-01', '2027-03-31', 'prepayment')).toBeNull()
  expect(partialMonthNote([{ from: '', amount: '0' }], '2026-10-15', '', 'prepayment')).toBeNull()
  expect(partialMonthNote([{ from: '', amount: '' }], '2026-10-15', '', 'prepayment')).toBeNull()
  expect(partialMonthNote([{ from: '', amount: '150,00' }], '', '', 'prepayment')).toBeNull()
})

test('Anteil im angebrochenen Monat: Auszug mit der dann geltenden Staffelstufe, Ein- und Auszug im selben Monat', () => {
  const rows = [{ from: '', amount: '150,00' }, { from: '01.2027', amount: '180,00' }]
  expect(partialMonthNote(rows, '2026-10-15', '2027-03-10', 'prepayment')?.replace(/\s/g, ' '))
    .toBe('Einzug am 15.10.2026: Im Oktober 2026 zählen 17 von 31 Tagen, also 82,26 € statt 150,00 €. Auszug am 10.03.2027: Im März 2027 zählen 10 von 31 Tagen, also 58,06 € statt 180,00 €.')
  expect(partialMonthNote([{ from: '', amount: '310,00' }], '2026-10-05', '2026-10-14', 'baseRent')?.replace(/\s/g, ' '))
    .toBe('Einzug am 05.10.2026, Auszug am 14.10.2026: Im Oktober 2026 zählen 10 von 31 Tagen, also 100,00 € statt 310,00 €.')
})

test('Anteil im angebrochenen Monat: kein Satz bei Auszug vor Einzug, denn die Abrechnung rechnet dann 0 €', () => {
  expect(partialMonthNote([{ from: '', amount: '150,00' }], '2026-10-15', '2026-09-30', 'prepayment')).toBeNull()
})

test('Anteil im angebrochenen Monat: eine Stufe ab dem Auszugsmonat gilt im Auszugsmonat', () => {
  const rows = [{ from: '', amount: '150,00' }, { from: '03.2027', amount: '180,00' }]
  expect(partialMonthNote(rows, '2026-10-01', '2027-03-10', 'prepayment')?.replace(/\s/g, ' '))
    .toBe('Auszug am 10.03.2027: Im März 2027 zählen 10 von 31 Tagen, also 58,06 € statt 180,00 €.')
})

// #334: Fälligkeit der Miete am Mietverhältnis.
test('Fälligkeit: „Wie im Gesetz“ nennt die Regel des Mietverhältnisses, Grenzfall 01.09.2001', () => {
  expect(legalRentDue({ start: '2001-09-02', contractDate: '' })).toBe('startWorkday')
  expect(legalRentDue({ start: '2001-09-02', contractDate: '2001-09-01' })).toBe('inArrears')
  expect(legalRentDue({ start: '', contractDate: '' })).toBe('startWorkday')
  // Kurze Einträge (Browserlauf: am Handy abgeschnitten); was „Wie im Gesetz“ heißt, steht im Hinweis.
  expect(rentDueOptions().map((o) => o.label)).toEqual(['Wie im Gesetz', 'Zu Beginn, spätestens am 3. Werktag', 'An einem festen Tag des Monats', 'Nach Ablauf des Monats'])
  expect(Math.max(...rentDueOptions().map((o) => o.label.length))).toBeLessThanOrEqual(36)
  expect(rentDueHint({ ...EMPTY_RENT_DUE, start: '2020-01-01', contractDate: '' })).toMatch(/^Wie im Gesetz heißt hier: zu Beginn des Monats, spätestens am dritten Werktag/)
  expect(rentDueHint({ ...EMPTY_RENT_DUE, start: '1990-01-01', contractDate: '' })).toMatch(/Art\. 229 § 3 Abs\. 1 Nr\. 7 EGBGB/)
  expect(rentDueHint({ ...EMPTY_RENT_DUE, rentDue: 'dayOfMonth', start: '2020-01-01', contractDate: '' })).toMatch(/§ 193 BGB/)
})

test('Fälligkeit: der Tag ist Pflicht beim festen Tag, ganz von 1 bis 31', () => {
  expect(rentDueProblems({ rentDue: 'dayOfMonth', rentDueDay: '', firstRentAtStart: false }).map((p) => p.short)).toEqual(['Tag fehlt'])
  for (const day of ['0', '32', '1,5', 'x']) expect(rentDueProblems({ rentDue: 'dayOfMonth', rentDueDay: day, firstRentAtStart: false }).map((p) => p.field), day).toEqual(['rentDueDay'])
  expect(rentDueProblems({ rentDue: 'dayOfMonth', rentDueDay: ' 31 ', firstRentAtStart: false })).toEqual([])
  expect(rentDueProblems({ rentDue: 'startWorkday', rentDueDay: 'egal', firstRentAtStart: false })).toEqual([])
})

test('Fälligkeit: gesendet wird nur, was sich geändert hat', () => {
  const stored = { rentDue: 'dayOfMonth' as const, rentDueDay: 15, firstRentAtStart: true }
  expect(rentDueBody(rentDueFormOf(stored), stored)).toEqual({})
  expect(rentDueBody({ ...rentDueFormOf(stored), rentDueDay: '20' }, stored)).toEqual({ rentDueDay: 20 })
  expect(rentDueBody({ ...rentDueFormOf(stored), rentDue: 'inArrears' }, stored)).toEqual({ rentDue: 'inArrears' })
  expect(rentDueBody({ ...rentDueFormOf(stored), rentDue: '' }, stored)).toEqual({ rentDue: null })
  expect(rentDueBody({ ...rentDueFormOf(stored), firstRentAtStart: false }, stored)).toEqual({ firstRentAtStart: false })
  // Neu angelegt: nichts bei „Wie im Gesetz“, sonst Regel und Tag.
  expect(rentDueBody(EMPTY_RENT_DUE, undefined)).toEqual({})
  expect(rentDueBody({ rentDue: 'dayOfMonth', rentDueDay: '3', firstRentAtStart: false }, undefined)).toEqual({ rentDue: 'dayOfMonth', rentDueDay: 3 })
  expect(rentDueFormOf({})).toEqual(EMPTY_RENT_DUE)
})

// ---------- Kaution (#228): Hinweis zur Höhe nach § 551 Abs. 1 BGB ----------

test('#829 Hinweis zur Kaution: der Stellplatz als eigener Posten zählt mit', () => {
  const form = { deposit: '1.950,00', start: '2025-03-01', baseRents: [{ from: '', amount: '600,00' }], costModel: 'settlement' as const, heatingModel: 'settlement' as const }
  expect(depositLimitHint({ ...form, parking: 'separate', parkingRents: [{ from: '', amount: '50,00' }] })).toBeNull()
  expect(depositLimitHint({ ...form, deposit: '1.950,01', parking: 'separate', parkingRents: [{ from: '', amount: '50,00' }] })?.replace(/\u00a0/g, ' ')).toMatch(/\(1\.950,00 €\)/)
  expect(depositLimitHint({ ...form, parking: 'included', parkingRents: [{ from: '', amount: '50,00' }] })?.replace(/\u00a0/g, ' ')).toMatch(/\(1\.800,00 €\)/)
})

test('Hinweis über drei Monatsmieten: über der Grenze der Satz mit Betrag, sonst nichts', () => {
  const form = { deposit: '2.500,00', start: '2025-03-01', baseRents: [{ from: '', amount: '800,00' }], costModel: 'settlement' as const, heatingModel: 'settlement' as const }
  expect(depositLimitHint(form)?.replace(/\u00a0/g, ' ')).toBe('Mehr als drei Monatsmieten ohne Betriebskosten (2.400,00 €). § 551 Abs. 1 BGB erlaubt höchstens das Dreifache.')
  expect(depositLimitHint({ ...form, deposit: '2.400,00' })).toBeNull()
  expect(depositLimitHint({ ...form, deposit: '' })).toBeNull()
  expect(depositLimitHint({ ...form, deposit: 'viel' })).toBeNull()
  // Eine spätere Staffel ändert die Grenze nicht; maßgeblich ist die Miete am Beginn.
  expect(depositLimitHint({ ...form, baseRents: [{ from: '', amount: '800,00' }, { from: '03/2026', amount: '900,00' }] })).not.toBeNull()
  expect(depositLimitHint({ ...form, deposit: '2.700,00', baseRents: [{ from: '', amount: '900,00' }] })).toBeNull()
})

test('Hinweis über drei Monatsmieten: kein Hinweis bei teilweise inklusiver Miete oder ohne Kaltmiete', () => {
  const form = { deposit: '9.000,00', start: '2025-03-01', baseRents: [{ from: '', amount: '800,00' }], costModel: 'inclusive' as const, heatingModel: 'settlement' as const }
  expect(depositLimitHint(form)).toBeNull()
  expect(depositLimitHint({ ...form, costModel: 'settlement', baseRents: [] })).toBeNull()
  expect(depositLimitHint({ ...form, costModel: 'settlement', baseRents: [{ from: '', amount: 'x' }] })).toBeNull()
  // Inklusivmiete: die ganze Miete zählt.
  expect(depositLimitHint({ ...form, deposit: '2.500,00', heatingModel: 'inclusive' })).not.toBeNull()
})

// #761: „Personen“ war mit 2 vorbelegt und wurde ohne Eingabe gespeichert; die Zahl geht in den Personenschlüssel ein.
test('#761: Personen sind Pflicht; ohne Eingabe meldet das Formular es am Feld, 0 ist eine Angabe', () => {
  const form = { tenantName: 'A', unitId: 'u1', start: '2025-06-01', personHistory: [{ persons: '' }] }
  expect(tenancyRequired(form)).toEqual([
    { field: 'persons', short: 'Personenzahl fehlt', text: 'Personen: Geben Sie die Zahl der Personen ein. Personen bitte als ganze Zahl ab 0 angeben; 0 für Garage, Stellplatz oder Lager.' },
  ])
  expect(tenancyRequired({ ...form, personHistory: [{ persons: '0' }] })).toEqual([])
  expect(tenancyRequired({ ...form, personHistory: [{ persons: '3' }, { persons: '' }] })).toEqual([])
})

// #880: Die Einheit fragt bei Gewerbe keine Personen, das Mietverhältnis verlangte sie trotzdem. Ohne Wohnzweck (Gewerbe,
// Stellplatz, Lager; Art am Einzug) ist die Personenzahl keine Pflicht; leer gelassen gilt 0, wie bisher die Eingabe 0.
test('#880: Einheit ohne Wohnzweck: Personen keine Pflicht, leer wird 0', () => {
  const form = { tenantName: 'A', unitId: 'u1', start: '2025-06-01', personHistory: [{ persons: '' }] }
  for (const kind of ['gewerbe', 'stellplatz', 'lager'] as const) {
    expect(personsRequired(kind)).toBe(false)
    expect(tenancyRequired(form, undefined, kind)).toEqual([])
    expect(buildPersonHistory([{ from: '', persons: '' }], '2025-06-01', kind)).toEqual({ personHistory: [{ from: '2025-06-01', persons: 0 }] })
  }
  // Eine Angabe bleibt eine Angabe; eine weitere Zeile der Staffel braucht ihre Zahl weiter.
  expect(buildPersonHistory([{ from: '', persons: '2' }], '2025-06-01', 'gewerbe')).toEqual({ personHistory: [{ from: '2025-06-01', persons: 2 }] })
  expect(buildPersonHistory([{ from: '', persons: '' }, { from: '2025-09-01', persons: '' }], '2025-06-01', 'gewerbe')).toHaveProperty('error')
  // Wohnung und nicht gewählte Art: Pflicht wie bisher.
  for (const kind of ['wohnung', null] as const) {
    expect(personsRequired(kind)).toBe(true)
    expect(tenancyRequired(form, undefined, kind).map((p) => p.field)).toEqual(['persons'])
    expect(buildPersonHistory([{ from: '', persons: '' }], '2025-06-01', kind)).toHaveProperty('error')
  }
})

// Auszug vor Einzug: Der Mieter stünde in keiner Abrechnung, sein Anteil liefe als Leerstand zum Vermieter.
test('Pflichtangaben: ein Auszug vor dem Einzug wird am Feld „Auszug“ gemeldet', () => {
  const form = { tenantName: 'A', unitId: 'u1', start: '2025-06-01', end: '2025-03-31' }
  expect(tenancyRequired(form)).toEqual([
    { field: 'end', short: 'Auszug vor Einzug', text: 'Auszug: Der Auszug (31.03.2025) liegt vor dem Einzug (01.06.2025). Bitte prüfen Sie beide Daten.' },
  ])
  expect(tenancyRequired({ ...form, end: '2025-06-01' })).toEqual([])
  expect(tenancyRequired({ ...form, end: '' })).toEqual([])
  // Krumm, nicht kaputt: Steht es so im Bestand und bleibt unverändert, lässt sich das Übrige speichern.
  expect(tenancyRequired(form, { start: '2025-06-01', end: '2025-03-31' })).toEqual([])
  expect(tenancyRequired({ ...form, end: '2025-04-30' }, { start: '2025-06-01', end: '2025-03-31' }).map((p) => p.field)).toEqual(['end'])
})

const UNDO = 'Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.'
const INSTEAD = 'Ist der Mieter nur ausgezogen, löschen Sie nicht: Tragen Sie beim Mietverhältnis den Auszug ein, dann bleibt alles erhalten.'

const ELSE = 'Dazu alle weiteren Angaben zu diesem Mietverhältnis, etwa eigene Texte im Anschreiben und CO₂-Erstattungen.'
const facts = { paymentDates: [], depositEntries: 0, closed: [], costItemLinks: 0, bankLinks: 0, rentIncreases: 0 }

test('Löschfrage eines Mietverhältnisses: Zahlungen mit Zeitraum, Kautionsbuchungen, Abschluss, Folgen, Ausweg, Verlauf', () => {
  const dates = Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}-03`)
  expect(tenancyDeleteMessage({ ...facts, paymentDates: dates, depositEntries: 1, closed: ['2025'] })).toBe(
    `Mit dem Mietverhältnis werden gelöscht: 12 Zahlungen (03.01.2025 bis 03.12.2025) und 1 Kautionsbuchung. ${ELSE} ` +
      'Mietkonto und Steuerübersicht für 2025 zeigen diese Zahlungen danach nicht mehr, die eingenommene Miete sinkt dort entsprechend. ' +
      'Das Mietverhältnis steht in einer abgeschlossenen Abrechnung (zuletzt 2025); sie bleibt, wie sie ist, führt den Mieter aber nicht mehr, sobald Sie sie wieder öffnen. ' +
      `${INSTEAD} ${UNDO}`,
  )
})

// Durchsicht, Sollte 3: Mit dem Mietverhältnis fallen auch Angaben an Kostenpositionen (das ändert eine offene
// Abrechnung), Zuordnungen zum Kontoauszug und Mieterhöhungen weg; die Frage behauptet keine Vollständigkeit.
test('Löschfrage eines Mietverhältnisses: Angaben an Kostenpositionen, Zuordnungen zum Kontoauszug, Mieterhöhungen', () => {
  expect(tenancyDeleteMessage({ ...facts, paymentDates: ['2025-01-03', '2025-02-03'], costItemLinks: 3, bankLinks: 2, rentIncreases: 1 })).toBe(
    'Mit dem Mietverhältnis werden gelöscht: 2 Zahlungen (03.01.2025 bis 03.02.2025), 2 Zuordnungen zum Kontoauszug, 1 Mieterhöhung und ' +
      `3 Angaben an Kostenpositionen (Einzelbeträge, Angaben zum Mietvertrag). ${ELSE} ` +
      'Mietkonto und Steuerübersicht für 2025 zeigen diese Zahlungen danach nicht mehr, die eingenommene Miete sinkt dort entsprechend. ' +
      'Eine offene Abrechnung rechnet danach ohne die Angaben an den Kostenpositionen. ' +
      `${INSTEAD} ${UNDO}`,
  )
  expect(tenancyDeleteMessage({ ...facts, costItemLinks: 1, bankLinks: 1 })).toBe(
    `Mit dem Mietverhältnis werden gelöscht: 1 Zuordnung zum Kontoauszug und 1 Angabe an einer Kostenposition (Einzelbeträge, Angaben zum Mietvertrag). ${ELSE} ` +
      'Eine offene Abrechnung rechnet danach ohne die Angaben an den Kostenpositionen. ' +
      `${INSTEAD} ${UNDO}`,
  )
})

test('Löschfrage eines Mietverhältnisses: Einzahl, mehrere Jahre, nichts dran, ohne Antwort des Servers', () => {
  expect(tenancyDeleteMessage({ ...facts, paymentDates: ['2024-12-30'], depositEntries: 2 })).toBe(
    `Mit dem Mietverhältnis werden gelöscht: 1 Zahlung (vom 30.12.2024) und 2 Kautionsbuchungen. ${ELSE} ` +
      'Mietkonto und Steuerübersicht für 2024 zeigen diese Zahlungen danach nicht mehr, die eingenommene Miete sinkt dort entsprechend. ' +
      `${INSTEAD} ${UNDO}`,
  )
  expect(tenancyDeleteMessage({ ...facts, paymentDates: ['2025-01-03', '2022-05-01', '2023-01-01'], closed: ['2024', 'Heizkosten 07/2023 bis 06/2024'] })).toBe(
    `Mit dem Mietverhältnis werden gelöscht: 3 Zahlungen (01.05.2022 bis 03.01.2025). ${ELSE} ` +
      'Mietkonto und Steuerübersicht für 2022 bis 2025 zeigen diese Zahlungen danach nicht mehr, die eingenommene Miete sinkt dort entsprechend. ' +
      'Das Mietverhältnis steht in einer abgeschlossenen Abrechnung (zuletzt 2024 und Heizkosten 07/2023 bis 06/2024); sie bleibt, wie sie ist, führt den Mieter aber nicht mehr, sobald Sie sie wieder öffnen. ' +
      `${INSTEAD} ${UNDO}`,
  )
  expect(tenancyDeleteMessage(facts)).toBe(
    `Gelöscht werden das Mietverhältnis und alle Angaben dazu; Zahlungen, Kautionsbuchungen oder Angaben an Kostenpositionen hängen nicht daran. ${INSTEAD} ${UNDO}`,
  )
  // Ließen sich Zahlungen oder Abschlüsse nicht laden, steht die vollständige Liste ohne Zahlen da.
  expect(tenancyDeleteMessage({ ...facts, paymentDates: null, closed: null, rentIncreases: null })).toBe(
    'Mit dem Mietverhältnis werden auch seine Zahlungen samt Zuordnungen zum Kontoauszug, seine Kautionsbuchungen, Mieterhöhungen und alle weiteren Angaben zu diesem Mietverhältnis gelöscht. ' +
      'Mietkonto und Steuerübersicht der betroffenen Jahre zeigen diese Zahlungen danach nicht mehr, die eingenommene Miete sinkt dort entsprechend. ' +
      'Steht das Mietverhältnis in einer abgeschlossenen Abrechnung, bleibt sie, wie sie ist, führt den Mieter aber nicht mehr, sobald Sie sie wieder öffnen. ' +
      `${INSTEAD} ${UNDO}`,
  )
})

test('Angaben an Kostenpositionen eines Mietverhältnisses: auch „Schlüssel nach Geräten vereinbart“ (#801)', () => {
  expect(tenancyCostLinks('t1', [
    { tenancyAmounts: { t1: 100 }, notAgreedTenancyIds: ['t1'], namedTenancyIds: null },
    { tenancyAmounts: null, keyAgreedTenancyIds: ['t1', 't2'] },
    { tenancyAmounts: null, keyAgreedTenancyIds: ['t2'] },
  ])).toBe(3)
})

// Unterlagen (#802, Entwurf 5.1a): Beim Löschen von Mietverhältnis und Wohnung bleiben die Dokumente (Voreinstellung);
// „mitlöschen“ gibt es nur, wenn danach etwas tatsächlich gelöscht würde, und die Rückfrage nennt, was trotzdem bleibt.
describe('Dokumente beim Löschen', () => {
  test('ohne Dokumente keine Wahl', () => {
    expect(documentsOnDelete('tenancy', { documents: 0, documentsKeptAnyway: 0 })).toBeNull()
    // Eine Antwort ohne die Zahl (ältere Fassung des Servers) ist keine Wahl, sonst hieße der Knopf „Löschen, Dokumente behalten“
    expect(documentsOnDelete('unit', {} as { documents: number; documentsKeptAnyway: number })).toBeNull()
  })
  test('ohne Zahl der Dokumente (ältere Antwort) keine Wahl und kein „Dokumente behalten“', () => {
    expect(documentsOnDelete('unit', {} as { documents: number; documentsKeptAnyway: number })).toBeNull()
  })
  test('Voreinstellung behalten, mitlöschen nennt, was trotzdem bleibt', () => {
    const choice = documentsOnDelete('tenancy', { documents: 3, documentsKeptAnyway: 1 })
    expect(choice?.keep).toBe('3 Dokumente bleiben erhalten, zusammen im Ordner „Mietverhältnis ab … (gelöscht)“ unter der Wohnung.')
    expect(choice?.deleteLabel).toBe('Dokumente mitlöschen …')
    expect(choice?.deleteMessage).toBe('Gelöscht werden das Mietverhältnis und 2 seiner Dokumente; ihre Dateien liegen danach zwölf Monate im Papierkorb. 1 Dokument bleibt, weil es aufzubewahren oder gesperrt ist, im Ordner „Mietverhältnis ab … (gelöscht)“.')
  })
  // Durchsicht S7: wie beim Löschen der Wohnung (unitForm.ts) steht der Satz zu den Dokumenten vor „Rückgängig …“
  test('der Satz zu den Dokumenten steht in der Rückfrage vor dem Hinweis auf „Rückgängig“', () => {
    const keep = '3 Dokumente bleiben erhalten, zusammen im Ordner „Mietverhältnis ab … (gelöscht)“ unter der Wohnung.'
    const message = tenancyDeleteMessage({ ...facts, documents: keep })
    expect(message.endsWith(`${keep} ${DELETE_UNDO}`)).toBe(true)
    expect(message.split(keep)).toHaveLength(2)
  })
  test('ist alles aufzubewahren, gibt es kein Mitlöschen', () => {
    const choice = documentsOnDelete('unit', { documents: 1, documentsKeptAnyway: 1 })
    expect(choice?.keep).toBe('1 Dokument bleibt erhalten, im Ordner „<Wohnung> (gelöscht)“ unter Haus allgemein.')
    expect(choice?.deleteLabel).toBeNull()
  })
})

test('#316 E26 Kaution bei Gewerbe, Stellplatz oder Lager: keine Grenze, nur der Satz mit Fundstelle', () => {
  const form = { deposit: '5.000,00', start: '2025-03-01', baseRents: [{ from: '', amount: '800,00' }], costModel: 'settlement' as const, heatingModel: 'settlement' as const }
  const text = 'Die Grenze von drei Monatsmieten gilt nur für Wohnraum (§ 551, § 578 BGB).'
  expect(depositLimitHint(form, 'gewerbe')).toBe(text)
  expect(depositLimitHint({ ...form, deposit: '100,00' }, 'stellplatz')).toBe(text)
  expect(depositLimitHint({ ...form, deposit: '' }, 'lager')).toBeNull()
  // Art nicht gewählt oder Wohnung: wie heute.
  expect(depositLimitHint(form, null)).toMatch(/§ 551 Abs\. 1 BGB erlaubt höchstens das Dreifache/)
  expect(depositLimitHint(form, 'wohnung')).toMatch(/§ 551 Abs\. 1 BGB erlaubt höchstens das Dreifache/)
})

test('#316 Art am Einzug: Umbau zählt ab Tag, ein Zimmer fragt die Wohnung', () => {
  const units = [
    { id: 'l', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' as const, kindChanges: [{ from: '2026-01-01', kind: 'wohnung' as const }] },
    { id: 'z', name: 'Zimmer', areaM2: 20, participates: true, parentUnitId: 'l' },
  ]
  expect(unitKindAtStart(units, 'l', '2025-03-01', '2026-12-05')).toBe('gewerbe')
  expect(unitKindAtStart(units, 'l', '2026-03-01', '2026-12-05')).toBe('wohnung')
  expect(unitKindAtStart(units, 'z', '2025-03-01', '2026-12-05')).toBe('gewerbe')
  expect(unitKindAtStart(units, 'z', '', '2026-12-05')).toBe('wohnung')
  expect(unitKindAtStart(units, 'x', '2025-03-01', '2026-12-05')).toBeNull()
})

// #890, Nachprüfung 3: Geht die Einheit während einer Stufe „Stellplatz mit Umsatzsteuer“ per Staffel der Art vom
// Stellplatz weg, warnt auch das Formular (Abrechnung und Mietkonto warnen schon).
test('#890 Art weg vom Stellplatz während einer Stufe parking', () => {
  const unit = (kindChanges: { from: string; kind: 'wohnung' | 'stellplatz' }[]) => [{ id: 'g', name: 'Garage', areaM2: 0, participates: true, kind: 'stellplatz' as const, kindChanges }]
  const parking = { from: '2026-01', treatment: 'parking' as const, onTop: 'yes' as const, amountsBasis: 'net' as const, optedAreaM2: null, endReason: null, consentOn: null }
  const ended = { ...parking, from: '2026-07', treatment: 'exempt' as const, onTop: 'no' as const, endReason: 'usageLeft' as const }
  expect(parkingKindLeft(unit([]), 'g', [parking], '2026-01-01', '2026-12-13')).toBe(false)
  expect(parkingKindLeft(unit([{ from: '2026-09-15', kind: 'wohnung' }]), 'g', [parking], '2026-01-01', '2026-12-13')).toBe(true)
  // Nach dem Ende der Stufe zählt der Umbau nicht.
  expect(parkingKindLeft(unit([{ from: '2026-09-15', kind: 'wohnung' }]), 'g', [parking, ended], '2026-01-01', '2026-12-13')).toBe(false)
  // Ohne Stufe parking nichts.
  expect(parkingKindLeft(unit([{ from: '2026-09-15', kind: 'wohnung' }]), 'g', [{ ...parking, treatment: 'opted' }], '2026-01-01', '2026-12-13')).toBe(false)
})

// #991 Schritt 3: Die Tabelle der Mietverhältnisse zeigt den heutigen Wert; eine kommende Änderung bleibt sichtbar,
// die ganze Staffel steht im Fenster. Ein beendetes Mietverhältnis zeigt den Wert am Auszug.
test('Staffel in der Tabelle: heutiger Wert, die nächste Änderung mit Pfeil', () => {
  // Gespeichert wird der Monat (`'JJJJ-MM'`, shared/types.ts), verglichen mit dem Tag
  const rents = [{ from: '2025-01', monthlyCents: 60000 }, { from: '2026-03', monthlyCents: 65000 }, { from: '2027-03', monthlyCents: 68000 }, { from: '2028-03', monthlyCents: 70000 }]
  expect(scheduleNow(rents, '2026-12-16')).toEqual({ current: rents[1], next: rents[2] })
  expect(scheduleNow(rents, '2030-01-01')).toEqual({ current: rents[3], next: null })
  expect(scheduleNow(rents, '2024-06-01')).toEqual({ current: null, next: rents[0] })
  expect(scheduleNow([], '2026-12-16')).toEqual({ current: null, next: null })
  expect(scheduleNow([rents[2]!, rents[0]!], '2026-12-16')).toEqual({ current: rents[0], next: rents[2] })
  const euro = (r: { monthlyCents: number }) => fmtEuro(r.monthlyCents)
  expect(scheduleText(rents, '2026-12-16', euro, 'month')).toBe(`${fmtEuro(65000)} → ${fmtEuro(68000)} ab 03/2027`)
  expect(scheduleText(rents, '2030-01-01', euro, 'month')).toBe(fmtEuro(70000))
  expect(scheduleText(rents, '2024-06-01', euro, 'month')).toBe(`${fmtEuro(60000)} ab 01/2025`)
  expect(scheduleText([], '2026-12-16', euro, 'month')).toBeNull()
  // Die Stufe des laufenden Monats gilt schon am Ersten (wie `rateAtMonth`)
  expect(scheduleText(rents, '2027-03-01', euro, 'month')).toBe(`${fmtEuro(68000)} → ${fmtEuro(70000)} ab 03/2028`)
  expect(scheduleText(rents, '2027-02-28', euro, 'month')).toBe(`${fmtEuro(65000)} → ${fmtEuro(68000)} ab 03/2027`)
  // Durchsicht: Eine Stufe nach dem Auszug gilt nie und steht nicht da; eine im Monat des Auszugs schon
  expect(scheduleText(rents, '2026-12-16', euro, 'month', '2027-02-28')).toBe(fmtEuro(65000))
  expect(scheduleText(rents, '2026-12-16', euro, 'month', '2027-03-15')).toBe(`${fmtEuro(65000)} → ${fmtEuro(68000)} ab 03/2027`)
  const persons = [{ from: '2025-01-01', persons: 2 }, { from: '2027-02-15', persons: 3 }]
  expect(scheduleText(persons, '2026-12-16', (p) => String(p.persons), 'day')).toBe('2 → 3 ab 15.02.2027')
})

test('Stand der Tabelle: heute, bei einem beendeten Mietverhältnis der Auszug', () => {
  expect(scheduleDay({ end: null }, '2026-12-16')).toBe('2026-12-16')
  expect(scheduleDay({ end: '2027-05-31' }, '2026-12-16')).toBe('2026-12-16')
  expect(scheduleDay({ end: '2025-05-31' }, '2026-12-16')).toBe('2025-05-31')
})

test('Vorauszahlung in der Tabelle: je Staffel der heutige Wert, Heizung und Pauschale mit ihrer Beschriftung', () => {
  const t = {
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }, { from: '2027-01', monthlyCents: 17000 }],
    heatingPrepayments: [{ from: '2025-01', monthlyCents: 9000 }],
    flatRates: [{ from: '2025-01', monthlyCents: 2000 }],
  }
  expect(prepaymentNow(t, '2026-12-16')).toEqual([
    { label: null, amount: `${fmtEuro(15000)} → ${fmtEuro(17000)} ab 01/2027` },
    { label: '+ Heizung:', amount: fmtEuro(9000) },
    { label: 'Pauschale:', amount: fmtEuro(2000) },
  ])
  expect(prepaymentNow({ prepayments: [] }, '2026-12-16')).toEqual([])
  // Auszug vor der nächsten Stufe: nur der Wert bis dahin
  expect(prepaymentNow(t, '2026-12-16', '2026-12-31')[0]).toEqual({ label: null, amount: fmtEuro(15000) })
})

// Durchsicht S5 zu #982: Mit dem Mietverhältnis fallen seine Zuordnungen als Kleinreparatur weg; waren davon welche
// bezahlt, zählt die Steuerübersicht diese Erstattungen nicht mehr als Einnahme.
test('Löschfrage eines Mietverhältnisses: Kleinreparaturen und ihre Folge für die Steuer (#982, Durchsicht S5)', () => {
  expect(tenancyDeleteMessage({ ...facts, smallRepairs: { count: 2, paid: 1 } })).toBe(
    `Mit dem Mietverhältnis werden gelöscht: 2 Zuordnungen als Kleinreparatur. ${ELSE} ` +
      'Die Steuerübersicht zählt die bezahlten Kleinreparaturen danach nicht mehr als Einnahme. ' +
      `${INSTEAD} ${UNDO}`,
  )
  expect(tenancyDeleteMessage({ ...facts, smallRepairs: { count: 1, paid: 0 } })).toBe(
    `Mit dem Mietverhältnis werden gelöscht: 1 Zuordnung als Kleinreparatur. ${ELSE} ${INSTEAD} ${UNDO}`,
  )
})
