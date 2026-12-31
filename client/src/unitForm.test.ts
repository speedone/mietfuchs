import { describe, expect, test } from 'vitest'
import { calendarPeriod, periodKey } from '../../shared/period.ts'
import type { CostItem, HeatingPlant, MeterType, Tenancy, Unit } from './types'
import { usageOf } from './types'
import { EMPTY_UNIT_FORM, buildUnitBody, connectionSummary, connectionTypes, flatIdsWithRooms, parentUnitOptions, roomCountOf, setConnected, unitDeleteBlocked, unitDeleteMessage, roomAreaQuestion, unitMoveLock, unitMoveQuestion, unitPropertyOptions, unitToForm, waterConnectionAsked, zeroAreaUnits, missingAreaCheck, unitKindOptions, areaLabelOf, personsAsked, unitAddressPlaceholder, type UnitForm } from './unitForm'
import { unitWordOf } from './unitWord'

const form = (patch: Partial<UnitForm> = {}): UnitForm => ({
  ...EMPTY_UNIT_FORM, name: 'EG', areaM2: '80', ...patch,
})
const body = (f: UnitForm) => (buildUnitBody(f) as { body: Record<string, unknown> }).body

describe('Nutzungsart schreibt beide Kennzeichen', () => {
  // Widersprüchliche Kombinationen (vermietet und selbstgenutzt) kann die Engine nur
  // abfangen, nicht auflösen - das Formular darf sie gar nicht erst erzeugen.
  test('vermietet', () => {
    expect(body(form({ usage: 'vermietet' }))).toMatchObject({ participates: true, selfUsed: false, selfPersons: null })
  })

  test('Eigennutzung mit Personenzahl', () => {
    expect(body(form({ usage: 'eigen', selfPersons: '2' }))).toMatchObject({ participates: false, selfUsed: true, selfPersons: 2 })
  })

  test('nicht beteiligt', () => {
    expect(body(form({ usage: 'ausgenommen' }))).toMatchObject({ participates: false, selfUsed: false })
  })

  test('die Personenzahl wird verworfen, wenn die Wohnung nicht selbstgenutzt ist', () => {
    expect(body(form({ usage: 'vermietet', selfPersons: '3' })).selfPersons).toBeNull()
  })
})

describe('Rundlauf mit dem Datenmodell', () => {
  const cases: [string, Partial<Unit>][] = [
    ['vermietet', { participates: true }],
    ['eigen', { participates: false, selfUsed: true, selfPersons: 2 }],
    ['ausgenommen', { participates: false }],
  ]

  test('Wohnung → Formular → Rumpf erhält die Nutzungsart', () => {
    for (const [expected, extra] of cases) {
      const u: Unit = { id: 'u1', propertyId: 'objekt-1', name: 'W', areaM2: 80, participates: false, ...extra }
      const f = unitToForm(u)
      expect(f.usage).toBe(expected)
      const b = body(f)
      expect(usageOf({ participates: b.participates as boolean, selfUsed: b.selfUsed as boolean })).toBe(expected)
    }
  })

  test('Altbestand ohne selfUsed gilt als nicht beteiligt, nicht als Eigennutzung', () => {
    // Wichtig für die Migration: die Nutzungsart darf sich nicht von selbst ändern.
    expect(unitToForm({ id: 'u1', propertyId: 'objekt-1', name: 'W', areaM2: 80, participates: false }).usage).toBe('ausgenommen')
  })

  test('deutsche Dezimaltrennung bleibt erhalten', () => {
    const f = unitToForm({ id: 'u1', propertyId: 'objekt-1', name: 'W', areaM2: 80.5, participates: true, rooms: 2.5 })
    expect(f.areaM2).toBe('80,5')
    expect(f.rooms).toBe('2,5')
    expect(body(f).areaM2).toBe(80.5)
  })
})

describe('Validierung', () => {
  test('Name und Wohnfläche sind Pflicht', () => {
    expect(buildUnitBody(form({ name: ' ' }))).toHaveProperty('problems')
    // #346, Schritt 3 (UI-Durchsicht M5): jede Angabe mit ihrem Feld, kein Sammelsatz für Name und Fläche.
    expect(buildUnitBody(form({ name: '', areaM2: '' }))).toMatchObject({ problems: [{ field: 'name', short: 'Name fehlt' }, { field: 'areaM2', short: 'Wohnfläche fehlt' }] })
    expect(buildUnitBody(form({ areaM2: '' }))).toHaveProperty('problems') // 0 m² ist seit #135 erlaubt, leer nicht
    expect(buildUnitBody(form({ areaM2: 'viel' }))).toHaveProperty('problems')
  })

  test('negative Personenzahl wird abgelehnt', () => {
    expect(buildUnitBody(form({ usage: 'eigen', selfPersons: '-2' }))).toHaveProperty('problems')
  })

  test('leere Personenzahl ist erlaubt', () => {
    expect(body(form({ usage: 'eigen', selfPersons: '' })).selfPersons).toBeNull()
  })
})

describe('Miteigentumsanteile (#94)', () => {
  test('werden übernommen, geleert und geprüft', () => {
    const base = { ...EMPTY_UNIT_FORM, name: 'ETW', areaM2: '62' }
    expect(buildUnitBody({ ...base, mea: '124' })).toMatchObject({ body: { mea: 124 } })
    expect(buildUnitBody({ ...base, mea: '' })).toMatchObject({ body: { mea: null } })
    expect(buildUnitBody({ ...base, mea: 'viele' })).toHaveProperty('problems')
    expect(unitToForm({ id: 'u', propertyId: 'objekt-1', name: 'ETW', areaM2: 62, participates: true, mea: 124.5 }).mea).toBe('124,5')
  })
})

describe('Zahlen in deutscher und technischer Schreibweise (#105)', () => {
  const base = { ...EMPTY_UNIT_FORM, name: 'ETW', areaM2: '62' }
  test('Miteigentumsanteile „78.43“ sind 78,43 und nicht 7843', () => {
    expect(buildUnitBody({ ...base, mea: '78.43' })).toMatchObject({ body: { mea: 78.43 } })
    expect(buildUnitBody({ ...base, mea: '78,43' })).toMatchObject({ body: { mea: 78.43 } })
    expect(buildUnitBody({ ...base, mea: '1.000' })).toMatchObject({ body: { mea: 1000 } })
    expect(buildUnitBody({ ...base, mea: '1.000,5' })).toMatchObject({ body: { mea: 1000.5 } })
  })
  test('Wohnfläche „1.200“ sind tausendzweihundert und nicht 1,2', () => {
    expect(buildUnitBody({ ...base, areaM2: '1.200' })).toMatchObject({ body: { areaM2: 1200 } })
    expect(buildUnitBody({ ...base, areaM2: '62.5' })).toMatchObject({ body: { areaM2: 62.5 } })
    expect(buildUnitBody({ ...base, areaM2: '62,55' })).toMatchObject({ body: { areaM2: 62.55 } })
  })
})

describe('Zahlen: falsch gesetzte Punkte neben einem Komma sind kein Wert (Durchsicht zu #105)', () => {
  const base = { ...EMPTY_UNIT_FORM, name: 'ETW', areaM2: '62' }
  test('„78.43,5“ und „1,234.56“ werden abgelehnt statt still falsch gelesen', () => {
    expect(buildUnitBody({ ...base, mea: '78.43,5' })).toHaveProperty('problems')
    expect(buildUnitBody({ ...base, mea: '1,234.56' })).toHaveProperty('problems')
    expect(buildUnitBody({ ...base, mea: '1.234,56' })).toMatchObject({ body: { mea: 1234.56 } })
  })
})

describe('Einheit ohne Anschluss (#117)', () => {
  test('die angehakten Zählertypen gehen in den Rumpf und kommen aus der Wohnung zurück', () => {
    const base = { ...EMPTY_UNIT_FORM, name: 'Garage', areaM2: '15' }
    expect(buildUnitBody({ ...base, noConnection: ['kaltwasser'] })).toMatchObject({ body: { noConnection: ['kaltwasser'] } })
    expect(buildUnitBody(base)).toMatchObject({ body: { noConnection: [] } })
    expect(unitToForm({ id: 'g', propertyId: 'objekt-1', name: 'Garage', areaM2: 15, participates: true, noConnection: ['strom'] }).noConnection).toEqual(['strom'])
  })
})

describe('Wohnfläche 0 m² für Garage, Stellplatz oder Lager (#135)', () => {
  test('0 m² ist erlaubt und wird als 0 gespeichert', () => {
    expect(body(form({ name: 'Garage', areaM2: '0' })).areaM2).toBe(0)
  })

  // #1615: Ein bewohntes Zimmer mit 0 m² wird beanstandet, nicht gesperrt; ein Bestand mit 0 m² bleibt speicherbar.
  test('bei einem bewohnten Zimmer fragt das Formular nach, sonst nicht', () => {
    const room = form({ name: 'Zimmer 2', areaM2: '0', parentUnitId: 'wg' })
    // Neues Zimmer z2 neben Zimmern derselben Wohnung; „Fremd“ liegt in einer anderen.
    const other = (id: string, areaM2: number, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id, areaM2, participates: true, parentUnitId: 'wg', ...over })
    const stranger = other('Fremd', 30, { parentUnitId: 'andere' })
    const text = (units: Unit[], over: Partial<UnitForm> = {}): string => roomAreaQuestion({ ...room, ...over }, units)?.message ?? ''
    expect(roomAreaQuestion(room, [other('z1', 20)])?.title).toBe('Zimmer 2 ohne Fläche speichern?')
    expect(text([other('z1', 20), stranger])).toMatch(/durchschnittlichen Fläche der übrigen beteiligten Zimmer/)
    // Keines hat eine Fläche: Es gibt keinen Durchschnitt, geteilt wird zu gleichen Teilen. Die Fläche eines unbeteiligten Raums zählt nicht.
    for (const list of [[other('z1', 0), stranger], [other('z1', 0), other('Kammer', 5, { participates: false })]]) {
      expect(text(list)).toMatch(/zu gleichen Teilen/)
      expect(text(list)).not.toMatch(/durchschnittlich/)
    }
    // Das erste Zimmer der Wohnung: weder Durchschnitt noch gleiche Teile
    for (const list of [[], [stranger], [other('Kammer', 5, { participates: false })]]) expect(text(list)).toMatch(/^Das Zimmer hat 0 m²\. Hat die Wohnung mehrere Zimmer, /)
    // Das Zimmer selbst ist kein übriges
    expect(text([other('z2', 20)], { id: 'z2' })).not.toMatch(/durchschnittlich/)
    expect(body(room).areaM2).toBe(0)
    expect(roomAreaQuestion({ ...room, usage: 'eigen' }, [])).not.toBeNull()
    expect(roomAreaQuestion({ ...room, usage: 'ausgenommen', usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }, [])).not.toBeNull()
    for (const quiet of [{ areaM2: '12' }, { usage: 'ausgenommen' as const }, { parentUnitId: '' }]) expect(roomAreaQuestion({ ...room, ...quiet }, [])).toBeNull()
  })

  test('ein schon mit 0 m² gespeichertes Zimmer fragt nur nach, wenn Fläche, Nutzung oder Wohnung sich ändern (#1615)', () => {
    const saved: Unit = { id: 'z2', propertyId: 'p', name: 'Zimmer 2', areaM2: 0, participates: true, parentUnitId: 'wg', usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] }
    const asks = (over: Partial<UnitForm>, was: Unit = saved): boolean => roomAreaQuestion({ ...unitToForm(was), ...over }, [was]) !== null
    expect(asks({})).toBe(false)
    expect(asks({ name: 'Zimmer hinten', notes: 'neu', areaM2: '0,0' })).toBe(false)
    expect(asks({ usage: 'eigen' })).toBe(true)
    expect(asks({ usageChanges: [] })).toBe(true)
    expect(asks({ usageChanges: [{ from: '2025-08-01', usage: 'eigen' }] })).toBe(true)
    expect(asks({ parentUnitId: 'andere' })).toBe(true)
    expect(asks({ areaM2: '0' }, { ...saved, areaM2: 12 })).toBe(true)
  })

  test('negative Fläche bleibt verboten', () => {
    expect(buildUnitBody(form({ areaM2: '-5' }))).toHaveProperty('problems')
  })

  test('eine leere Fläche bleibt verboten, sie ist keine Angabe von 0 m²', () => {
    expect(buildUnitBody(form({ areaM2: '' }))).toHaveProperty('problems')
    expect(buildUnitBody(form({ areaM2: 'abc' }))).toHaveProperty('problems')
  })
})

describe('Cockpit: Wohnungen mit 0 m² (#135)', () => {
  // Ob eine Einheit Garage-artig ist, entscheidet der Server (`garageLikeUnitIds` der Abrechnung,
  // isGarageLike in calc.ts); das Cockpit übernimmt es, damit es keine zweite Regel gibt.
  const u = (name: string, areaM2: number, over: Partial<Unit> = {}): Unit => ({ id: name, propertyId: 'p', name, areaM2, participates: true, ...over })
  const units = [u('EG', 80), u('Garage', 0), u('OG', 0), u('Lager', 0, { participates: false })]
  test('Garage 0 m² mit Inklusivmiete und 0 Personen: laut Server Garage-artig, also grün', () => {
    expect(zeroAreaUnits(units, ['Garage'])).toEqual({ zero: [units[1]], missing: [units[2]] })
  })
  test('eine vor #135 abgeschlossene Abrechnung kennt die Einstufung nicht: jede 0 m² gilt als fehlend', () => {
    expect(zeroAreaUnits(units, undefined).missing.map((x) => x.name)).toEqual(['Garage', 'OG'])
  })
})

// #142: Die Löschfrage nannte nur die Mietverhältnisse; mit der Wohnung gehen auch Zähler,
// Ablesungen, Zahlungen und ihre Anteile an Kostenpositionen.
describe('Löschfrage einer Wohnung', () => {
  const none = { tenancies: 0, meters: 0, readings: 0, payments: 0, costItemLinks: 0, directCostItems: 0, fuelDeliveries: 0, rooms: 0, documents: 0, documentsKeptAnyway: 0, equipment: 0, reminders: 0, works: 0, damages: 0, loans: 0, certificates: [] }

  test('nennt alles, was mitgelöscht wird, mit Anzahl', () => {
    expect(unitDeleteMessage({ tenancies: 2, meters: 1, readings: 5, payments: 24, costItemLinks: 3, directCostItems: 0, fuelDeliveries: 0, rooms: 0, documents: 0, documentsKeptAnyway: 0, equipment: 0, reminders: 0, works: 0, damages: 0, loans: 0, certificates: [] })).toBe(
      'Mit der Wohnung werden gelöscht: 2 Mietverhältnisse, 1 Zähler, 5 Ablesungen, 24 Zahlungen und 3 Angaben an Kostenpositionen ' +
        '(vereinbarte Anteile, Teilnahmen, Einzelbeträge). Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.',
    )
  })

  test('Einzahl, und was nicht da ist, steht nicht da', () => {
    expect(unitDeleteMessage({ ...none, tenancies: 1, payments: 1 })).toBe(
      'Mit der Wohnung werden gelöscht: 1 Mietverhältnis und 1 Zahlung. Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.',
    )
    expect(unitDeleteMessage(none)).toBe('An der Wohnung hängt nichts weiter. Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.')
  })

  test('direkt zugeordnete Rechnungen bleiben und gehen an den Vermieter', () => {
    expect(unitDeleteMessage({ ...none, directCostItems: 2 })).toBe(
      'An der Wohnung hängt nichts weiter. 2 direkt zugeordnete Kostenpositionen bleiben erhalten; ihren Betrag trägt danach der Vermieter. ' +
        'Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.',
    )
  })

  test('Ausstattung der Wohnung wird mitgelöscht (#801)', () => {
    expect(unitDeleteMessage({ ...none, meters: 1, equipment: 3 })).toMatch(/^Mit der Wohnung werden gelöscht: 1 Zähler und 3 Teile der Ausstattung\. /)
    expect(unitDeleteMessage({ ...none, equipment: 1 })).toMatch(/^Mit der Wohnung werden gelöscht: 1 Teil der Ausstattung\. /)
    // #801, PR 4: eigene Termine der Wohnung fallen mit ihr
    expect(unitDeleteMessage({ ...none, equipment: 1, reminders: 2, works: 0 })).toMatch(/^Mit der Wohnung werden gelöscht: 1 Teil der Ausstattung und 2 eigene Termine\. /)
    // #801, PR 7: Schäden an der Wohnung fallen mit ihr; Arbeiten und Dokumente daran verlieren nur den Verweis.
    expect(unitDeleteMessage({ ...none, damages: 2 })).toMatch(/^Mit der Wohnung werden gelöscht: 2 erfasste Schäden und Meldungen\. /)
    expect(unitDeleteMessage({ ...none, damages: 1 })).toMatch(/^Mit der Wohnung werden gelöscht: 1 erfasster Schaden oder Meldung\. /)
    expect(unitDeleteMessage({ ...none, reminders: 1 })).toMatch(/^Mit der Wohnung werden gelöscht: 1 eigener Termin\. /)
  })

  test('Dokumente der Wohnung bleiben zusammen in einem Ordner „(gelöscht)“ unter Haus allgemein (#802, Entwurf 5.1a)', () => {
    expect(unitDeleteMessage({ ...none, documents: 3 })).toMatch(/^An der Wohnung hängt nichts weiter\. 3 Dokumente der Wohnung und ihrer Mietverhältnisse bleiben erhalten, danach zusammen in einem Ordner „\(gelöscht\)“ unter Haus allgemein\. /)
    expect(unitDeleteMessage({ ...none, documents: 1 })).toMatch(/ 1 Dokument der Wohnung oder ihrer Mietverhältnisse bleibt erhalten, danach in einem Ordner „\(gelöscht\)“ unter Haus allgemein\. /)
  })

  test('#1074: ein Energieausweis, der für die Wohnung gilt, bleibt; die Rückfrage nennt die Zuordnung', () => {
    const cert = { name: '„Vorderhaus“ (ausgestellt 2020)', sole: false }
    expect(unitDeleteMessage({ ...none, certificates: [cert] })).toContain(' Der Energieausweis „Vorderhaus“ (ausgestellt 2020) bleibt erhalten, ohne die Zuordnung der Wohnung.')
    expect(unitDeleteMessage({ ...none, certificates: [{ ...cert, sole: true }] })).toContain('ohne die Zuordnung der Wohnung; er gilt danach für keine Wohnung mehr.')
    expect(unitDeleteMessage(none)).not.toMatch(/Energieausweis/)
  })
  test('ein Darlehen bleibt, sein Anteil fällt ans ganze Objekt (#1148)', () => {
    expect(unitDeleteMessage({ ...none, loans: 1 })).toMatch(/ 1 Darlehen bleibt erhalten; der Anteil der Wohnung zählt danach zum ganzen Objekt\. /)
    expect(unitDeleteMessage({ ...none, loans: 2 })).toMatch(/ 2 Darlehen bleiben erhalten; /)
    expect(unitDeleteMessage(none)).not.toMatch(/Darlehen/)
    // #1313
    expect(unitDeleteMessage({ ...none, parkingLinks: 1 })).toMatch(/ 1 Mietverhältnis einer anderen Einheit nennt sie als Stellplatz; dort bleiben Bezeichnung und Miete stehen, die Zuordnung entfällt\. /)
  })

  test('Rechnungen einer Etagenheizung sperren das Löschen, und die Oberfläche sagt es vorher (Integrationsdurchsicht S1)', () => {
    expect(unitDeleteBlocked({ ...none, fuelDeliveries: 2 })).toBe(
      'An der Wohnung hängen 2 Rechnungen der Etagenheizung. Sie belegen Brennstoffkosten und CO₂-Aufteilung und bleiben deshalb; ' +
        'die Wohnung lässt sich erst löschen, wenn Sie die Rechnungen auf der Seite Heizkosten unter „Lieferungen“ gelöscht haben.',
    )
    expect(unitDeleteBlocked({ ...none, fuelDeliveries: 1 })).toMatch(/^An der Wohnung hängt 1 Rechnung der Etagenheizung\. Sie belegt /)
    expect(unitDeleteBlocked(none)).toBeNull()
    expect(unitDeleteBlocked(null)).toBeNull()
  })

  test('nennt Kautionsbuchungen und abgeschlossene Abrechnungen der Mietverhältnisse, und was sich in Mietkonto und Steuer ändert', () => {
    expect(unitDeleteMessage({ ...none, tenancies: 1, payments: 12 }, { depositEntries: 1, closed: ['2025'] })).toBe(
      'Mit der Wohnung werden gelöscht: 1 Mietverhältnis, 12 Zahlungen und 1 Kautionsbuchung. ' +
        'Mietkonto und Steuerübersicht zeigen diese Zahlungen danach nicht mehr, auch für frühere Jahre. ' +
        'Ein Mietverhältnis der Wohnung steht in einer abgeschlossenen Abrechnung (zuletzt 2025); sie bleibt, wie sie ist, führt Wohnung und Mieter aber nicht mehr, sobald Sie sie wieder öffnen. ' +
        'Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.',
    )
    expect(unitDeleteMessage({ ...none, tenancies: 1 }, { depositEntries: 0, closed: [] })).toBe(
      'Mit der Wohnung werden gelöscht: 1 Mietverhältnis. Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.',
    )
  })

  test('ohne Zählung (Server nicht erreichbar) die vollständige Liste ohne Zahlen', () => {
    expect(unitDeleteMessage(null)).toBe(
      'Mit der Wohnung werden auch ihre Mietverhältnisse, Zähler, Ablesungen und Zahlungen gelöscht, dazu ihre Anteile an ' +
        'Kostenpositionen. Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.',
    )
  })
})

// Anschlüsse einer Einheit, positiv gefragt (#142): angehakt heißt angeschlossen, gespeichert wird
// unverändert nur die Ausnahme in `noConnection`.
describe('Anschlüsse einer Einheit', () => {
  test('angeboten werden nur die Zählerarten des Objekts, dazu jede schon gesetzte Ausnahme', () => {
    const m = (type: MeterType, unitId: string | null = 'u1') => ({ type, unitId })
    expect(connectionTypes([], [])).toEqual([])
    expect(connectionTypes([m('kaltwasser'), m('kaltwasser')], [])).toEqual(['kaltwasser'])
    expect(connectionTypes([m('kaltwasser')], ['waerme'])).toEqual(['kaltwasser', 'waerme'])
    expect(connectionTypes([m('sonstig'), m('waerme'), m('kaltwasser', null)], [])).toEqual(['kaltwasser', 'waerme', 'sonstig'])
    // Strom nur mit einem Stromzähler an einer Einheit; der Allgemeinstrom (Hauptzähler) gehört dem Haus.
    expect(connectionTypes([m('strom', null)], [])).toEqual([])
    expect(connectionTypes([m('strom', null)], ['strom'])).toEqual(['strom'])
    expect(connectionTypes([m('strom', 'u1')], [])).toEqual(['strom'])
  })

  test('Häkchen entfernen setzt genau diese Ausnahme, Häkchen setzen nimmt sie zurück', () => {
    const f = { ...EMPTY_UNIT_FORM, name: 'Garage', areaM2: '15' }
    const ohneWasser = setConnected(f, 'kaltwasser', false)
    expect(ohneWasser.noConnection).toEqual(['kaltwasser'])
    expect(setConnected(ohneWasser, 'kaltwasser', false).noConnection).toEqual(['kaltwasser'])
    expect(setConnected(ohneWasser, 'kaltwasser', true).noConnection).toEqual([])
  })

  test('die Zusammenfassung nennt eine Ausnahme, sonst nichts', () => {
    expect(connectionSummary([])).toBe('')
    expect(connectionSummary(['kaltwasser'])).toBe('ohne Wasseranschluss')
    expect(connectionSummary(['kaltwasser', 'waerme'])).toBe('ohne Wasser- und Wärmeanschluss')
    expect(connectionSummary(['sonstig'])).toBe('ohne Anschluss für Sonstiges')
  })

  test('Warmwasser ist ein eigener Anschluss, Heizkostenverteiler sind keiner (Heizung PR 4)', () => {
    const m = (type: MeterType, unitId: string | null = 'u1') => ({ type, unitId })
    expect(connectionTypes([m('warmwasser'), m('kaltwasser'), m('hkv')], [])).toEqual(['kaltwasser', 'warmwasser'])
    expect(connectionSummary(['warmwasser'])).toBe('ohne Warmwasseranschluss')
  })

  // Integrationsdurchsicht zu #690 (#749): Ohne Warmwasseranschluss nimmt eine Wohnung am Topf Warmwasser der eigenen
  // Heizkostenabrechnung nicht teil, auch ohne Warmwasserzähler im Objekt. Dann muss der Haken erreichbar sein.
  test('#690: Warmwasser wird angeboten, wenn eine selbst abgerechnete Anlage mit Warmwasser die Wohnung versorgt', () => {
    const m = (type: MeterType, unitId: string | null = 'u1') => ({ type, unitId })
    const plant = (over: Partial<Pick<HeatingPlant, 'method' | 'hotWater' | 'selfSpans' | 'units' | 'endsOn'>> = {}) =>
      ({ method: 'self', hotWater: 'separate', selfSpans: [], units: null, endsOn: null, ...over }) as Pick<HeatingPlant, 'method' | 'hotWater' | 'selfSpans' | 'units' | 'endsOn'>
    const unit = { id: 'u1', noConnection: [] }
    expect(waterConnectionAsked([plant()], unit)).toBe(true)
    expect(connectionTypes([m('kaltwasser'), m('waerme')], [], { water: waterConnectionAsked([plant()], unit) })).toEqual(['kaltwasser', 'warmwasser', 'waerme'])
    // Ohne Warmwasser, beim Messdienst, bei einer beendeten Anlage oder einer, die die Wohnung nicht versorgt: keine Frage.
    expect(waterConnectionAsked([plant({ hotWater: 'none' })], unit)).toBe(false)
    expect(waterConnectionAsked([plant({ hotWater: 'none', selfSpans: [{ from: '2025-01', until: null, hotWater: 'combined' }] })], unit)).toBe(true)
    expect(waterConnectionAsked([plant({ method: 'service' })], unit)).toBe(false)
    expect(waterConnectionAsked([plant({ method: 'manual' })], unit)).toBe(false)
    expect(waterConnectionAsked([plant({ endsOn: '2024-12-31' })], unit)).toBe(false)
    expect(waterConnectionAsked([plant({ units: [{ unitId: 'u2' }] as HeatingPlant['units'] })], unit)).toBe(false)
    // Eine neue Wohnung (ohne Kennung) versorgt eine Anlage ohne Liste.
    expect(waterConnectionAsked([plant()], { noConnection: [] })).toBe(true)
    expect(connectionTypes([m('kaltwasser')], [], { water: false })).toEqual(['kaltwasser'])
  })
})

describe('Cockpit: fehlende Fläche oder leere Einheit mit 0 m² (Endprüfung rc.4)', () => {
  // Eine leere Einheit mit 0 m² kann eine Garage sein. „Wohnfläche ergänzen“ als Befehl machte sie
  // beim Personenschlüssel zum Leerstand (#177), und der Vermieter trüge mehr. Deshalb eine Frage.
  const u = (name: string, over: Partial<Unit> = {}): Unit => ({ id: name, propertyId: 'p', name, areaM2: 0, participates: true, ...over })
  const t = (unitId: string, start: string, end: string | null): Tenancy => ({
    id: `t-${unitId}`, unitId, tenantName: 'M', persons: 2, personHistory: [{ from: start, persons: 2 }], start, end,
    prepayments: [], prepaymentOverrides: {}, baseRents: [],
  })
  test('leere Einheit ohne Mietverhältnis im Jahr: eine bedingte Frage, kein Befehl', () => {
    expect(missingAreaCheck([u('G')], [t('G', '2020-01-01', '2024-12-31')], 2025)).toEqual({
      cta: 'Fläche prüfen',
      detail: 'G hat 0 m² und im Jahr keine Bewohner. Ist G eine Wohnung, tragen Sie die Wohnfläche ein; eine Garage oder ein Stellplatz bleibt bei 0 m².',
    })
  })
  test('mehrere leere Einheiten', () => {
    expect(missingAreaCheck([u('G1'), u('G2')], [], 2025).detail).toBe(
      'G1 und G2 haben 0 m² und im Jahr keine Bewohner. Ist eine davon eine Wohnung, tragen Sie dort die Wohnfläche ein; eine Garage oder ein Stellplatz bleibt bei 0 m².')
  })
  test('bewohnte Einheit mit 0 m²: der bisherige eindeutige Text', () => {
    expect(missingAreaCheck([u('OG')], [t('OG', '2025-07-01', null)], 2025)).toEqual({ cta: 'Wohnfläche ergänzen', detail: 'Wohnfläche fehlt bei: OG' })
  })
  test('selbstgenutzt mit eigenen Personen gilt als bewohnt', () => {
    expect(missingAreaCheck([u('EG', { participates: false, selfUsed: true, selfPersons: 2 })], [], 2025).detail).toBe('Wohnfläche fehlt bei: EG')
  })
  test('selbstgenutzt ohne Personenzahl: der Befehl, wie der Server (keine Garage)', () => {
    expect(missingAreaCheck([u('EG', { participates: false, selfUsed: true })], [], 2025).detail).toBe('Wohnfläche fehlt bei: EG')
    expect(missingAreaCheck([u('EG', { participates: false, selfUsed: true, selfPersons: undefined })], [], 2025).cta).toBe('Wohnfläche ergänzen')
  })
  test('mit einer Position nach Fläche: der Hinweis der Abrechnung wird angekündigt', () => {
    const flaeche = (over: Partial<CostItem> = {}): CostItem => ({ id: 'c', propertyId: 'p', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 1000, key: 'area', ...over })
    const satz = 'G hat 0 m² und im Jahr keine Bewohner. Ist G eine Wohnung, tragen Sie die Wohnfläche ein; eine Garage oder ein Stellplatz bleibt bei 0 m².'
    expect(missingAreaCheck([u('G')], [], 2025, [flaeche()]).detail).toBe(`${satz} Bei Positionen nach Wohnfläche weist die Abrechnung trotzdem darauf hin.`)
    // Nicht bei anderem Schlüssel, nicht umlagefähig oder ohne G als Teilnehmer
    expect(missingAreaCheck([u('G')], [], 2025, [flaeche({ key: 'persons' })]).detail).toBe(satz)
    expect(missingAreaCheck([u('G')], [], 2025, [flaeche({ category: 'Nicht umlagefähig' })]).detail).toBe(satz)
    expect(missingAreaCheck([u('G')], [], 2025, [flaeche({ participantUnitIds: ['EG'] })]).detail).toBe(satz)
  })
  test('beides zugleich: der Befehl für die bewohnte, die Frage für die leere', () => {
    expect(missingAreaCheck([u('OG'), u('G')], [t('OG', '2020-01-01', null)], 2025)).toEqual({
      cta: 'Wohnfläche ergänzen',
      detail: 'Wohnfläche fehlt bei: OG. G hat 0 m² und im Jahr keine Bewohner. Ist G eine Wohnung, tragen Sie die Wohnfläche ein; eine Garage oder ein Stellplatz bleibt bei 0 m².',
    })
  })
})

// Zimmer einer Wohnung (#573): Das Feld „Liegt als Zimmer in der Wohnung“ bietet nur, was der Server annimmt.
describe('Zimmer einer Wohnung', () => {
  const unit = (id: string, patch: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p1', name: id, areaM2: 20, participates: true, ...patch })
  const rent = (unitId: string): Tenancy => ({
    id: `t-${unitId}`, unitId, tenantName: 'M', persons: 1, personHistory: [], start: '2025-01-01', end: null,
    prepayments: [], prepaymentOverrides: {}, baseRents: [],
  })
  const none = { tenancies: 0, meters: 0, readings: 0, payments: 0, costItemLinks: 0, directCostItems: 0, fuelDeliveries: 0, rooms: 0, documents: 0, documentsKeptAnyway: 0, equipment: 0, reminders: 0, works: 0, damages: 0, loans: 0, certificates: [] }

  test('der Rumpf trägt die Wohnung, leer heißt keine (null löscht einen alten Verweis)', () => {
    expect(body(form({ parentUnitId: 'wg' })).parentUnitId).toBe('wg')
    expect(body(form({ parentUnitId: '' })).parentUnitId).toBeNull()
    expect(body(EMPTY_UNIT_FORM_WITH_NAME()).parentUnitId).toBeNull()
  })

  test('Rundlauf: Wohnung → Formular → Rumpf behält den Verweis', () => {
    const f = unitToForm({ ...unit('z1'), parentUnitId: 'wg' })
    expect(f.parentUnitId).toBe('wg')
    expect(body(f).parentUnitId).toBe('wg')
    expect(unitToForm(unit('z2')).parentUnitId).toBe('')
    expect(unitToForm({ ...unit('z3'), parentUnitId: null }).parentUnitId).toBe('')
  })

  test('angeboten werden Wohnungen ohne Verweis, ohne Mietverhältnis, nicht die Einheit selbst', () => {
    const units = [unit('wg'), unit('z1', { parentUnitId: 'wg' }), unit('eg'), unit('og')]
    const ids = (self: string) => parentUnitOptions(units, [rent('eg')], [], self, '').map((o) => o.id)
    // z1 liegt selbst in einer Wohnung (ein Zimmer ist keine Wohnung), eg hat ein Mietverhältnis, og ist die Einheit selbst.
    expect(ids('og')).toEqual(['wg'])
    expect(ids('neu')).toEqual(['wg', 'og'])
  })

  test('nicht angeboten: selbstgenutzt, Nutzungswechsel, Wärme- oder Warmwasserzähler an der Wohnung', () => {
    const units = [
      unit('eigen', { participates: false, selfUsed: true }),
      unit('wechsel', { usageChanges: [{ from: '2026-01-01', usage: 'eigen' }] }),
      unit('heiz'), unit('ok'),
    ]
    const meters = [{ type: 'waerme' as const, unitId: 'heiz' }, { type: 'kaltwasser' as const, unitId: 'ok' }]
    expect(parentUnitOptions(units, [], meters, 'neu', '').map((o) => o.id)).toEqual(['ok'])
  })

  test('nicht angeboten: eine Wohnung, die eine Kostenposition als Empfänger nennt (guardRooms, apartmentProblems)', () => {
    const units = [unit('a'), unit('b'), unit('c'), unit('d'), unit('e'), unit('f'), unit('ok')]
    const item = (patch: Partial<CostItem>): CostItem => ({ id: 'c', propertyId: 'p1', period: periodKey('2025-01'), category: 'Wasser/Abwasser', description: 'x', amountCents: 100, key: 'area', ...patch })
    const items = [
      item({ key: 'direct', directUnitId: 'a' }),
      item({ participantUnitIds: ['b'] }),
      item({ key: 'custom', customShares: { c: 50 } }),
      item({ selfAmounts: { d: 100 } }),
      item({ key: 'meter', meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: ['e'], subMeters: [] } }),
      item({ key: 'meter', meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'standard', unitIds: null, subMeters: [{ meterId: 'm', target: { key: 'area', unitIds: ['f'] } }] } }),
    ]
    expect(parentUnitOptions(units, [], [], 'neu', '', items).map((o) => o.id)).toEqual(['ok'])
  })

  test('eine Wohnung mit eigenen Zimmern liegt in keiner anderen: keine Auswahl', () => {
    const units = [unit('wg'), unit('z1', { parentUnitId: 'wg' }), unit('eg')]
    expect(parentUnitOptions(units, [], [], 'wg', '')).toEqual([])
  })

  test('der gespeicherte Verweis steht immer in der Auswahl, damit sie zeigt, was gespeichert ist', () => {
    const units = [unit('wg', { name: 'WG Nord' }), unit('z1', { parentUnitId: 'wg' })]
    // Die Wohnung hat inzwischen ein Mietverhältnis (Bestand von früher): Sie bleibt gewählt sichtbar.
    expect(parentUnitOptions(units, [rent('wg')], [], 'z1', 'wg').map((o) => o.id)).toEqual(['wg'])
    // Ein Verweis ins Leere (gelöschte Wohnung) bleibt ebenfalls sichtbar.
    expect(parentUnitOptions(units, [], [], 'z1', 'weg').map((o) => o.id)).toContain('weg')
  })

  test('Wohnungen mit Zimmern', () => {
    const units = [unit('wg'), unit('z1', { parentUnitId: 'wg' }), unit('z2', { parentUnitId: 'wg' }), unit('eg'), unit('x', { parentUnitId: 'weg' })]
    expect([...flatIdsWithRooms(units)]).toEqual(['wg'])
    expect(roomCountOf(units, 'wg')).toBe(2)
    expect(roomCountOf(units, 'eg')).toBe(0)
  })

  test('Löschfrage: Zimmer sperren das Löschen, die Oberfläche sagt es vorher und nennt keine Zahlen wie „nichts hängt dran“', () => {
    expect(unitDeleteBlocked({ ...none, rooms: 2 })).toBe(
      'In der Wohnung liegen 2 Zimmer. Löschen oder lösen Sie zuerst die Zimmer, damit keines ohne Wohnung zurückbleibt; ' +
        'dann lässt sich die Wohnung löschen.',
    )
    expect(unitDeleteBlocked({ ...none, rooms: 1 })).toMatch(/^In der Wohnung liegt 1 Zimmer\. /)
    // Beides zusammen: beide Gründe stehen da.
    const both = unitDeleteBlocked({ ...none, rooms: 1, fuelDeliveries: 1 })
    expect(both).toMatch(/Zimmer/)
    expect(both).toMatch(/Etagenheizung/)
  })

  test('Löschfrage: das Zimmer selbst löscht sich wie jede Einheit', () => {
    expect(unitDeleteMessage(none)).toBe('An der Wohnung hängt nichts weiter. Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen: gleich danach für sich allein, später nur zusammen mit allem, was Sie seither geändert haben, längstens zwölf Monate lang und nicht über den Abschluss einer Abrechnung, ein eingespieltes Backup oder ein Update von Mietfuchs hinweg.')
  })

  test('eine Wohnung mit Zimmern hat Nutzung, Personen und Nutzungswechsel nicht: Rumpf ohne Eigennutzung', () => {
    expect(body(form({ usage: 'vermietet', parentUnitId: '' }))).toMatchObject({ selfUsed: false, usageChanges: [] })
  })
})
const EMPTY_UNIT_FORM_WITH_NAME = (): UnitForm => form()

// ---------- Wohnung in ein anderes Objekt verschieben (#180) ----------

describe('Objekt einer Wohnung (#180)', () => {
  const A = { id: 'objekt-1', name: 'Rosenstraße 1' }
  const B = { id: 'objekt-2', name: 'Gartenweg 3' }

  test('mit nur einem Objekt gibt es keine Auswahl: wer ein Haus vermietet, sieht nichts davon', () => {
    expect(unitPropertyOptions([A], 'objekt-1')).toEqual([])
    expect(unitPropertyOptions([], '')).toEqual([])
  })

  test('ab zwei Objekten alle, und das gespeicherte steht immer darin', () => {
    expect(unitPropertyOptions([A, B], 'objekt-1')).toEqual([A, B])
    // Ein Objekt ohne Namen bekommt eine Bezeichnung statt einer leeren Zeile.
    expect(unitPropertyOptions([A, { id: 'objekt-3', name: '  ' }], 'objekt-1').map((o) => o.name)).toEqual(['Rosenstraße 1', 'Objekt ohne Namen'])
    // Sonst zeigte die Auswahl den ersten Eintrag und speicherte ein anderes Objekt als das sichtbare.
    expect(unitPropertyOptions([A, B], 'weg')).toEqual([A, B, { id: 'weg', name: 'unbekanntes Objekt' }])
  })

  test('das Objekt kommt aus der Wohnung und geht nur beim Bearbeiten mit', () => {
    const f = unitToForm({ id: 'u1', propertyId: 'objekt-2', name: 'W', areaM2: 80, participates: true })
    expect(f.propertyId).toBe('objekt-2')
    // Nur ein gewähltes anderes Objekt geht mit (Durchsicht #180): Ein Formular mit veraltetem Stand schickte sonst das
    // alte Objekt und verschöbe eine inzwischen anderswo verschobene Wohnung still zurück.
    const built = (x: UnitForm, saved?: string) => (buildUnitBody(x, saved) as { body: Record<string, unknown> }).body
    expect(built(f, 'objekt-2')).not.toHaveProperty('propertyId')
    expect(built(f)).not.toHaveProperty('propertyId')
    expect(built(f, 'objekt-1').propertyId).toBe('objekt-2')
    // Eine neue Wohnung legt die Route im gewählten Objekt an; der Rumpf nennt keines.
    expect(body(form())).not.toHaveProperty('propertyId')
  })

  test('Zimmer und Wohnungen mit Zimmern wechseln nicht, der Satz sagt warum', () => {
    expect(unitMoveLock({ parentUnitId: '' }, false)).toBeNull()
    expect(unitMoveLock({ parentUnitId: 'wg' }, false)).toMatch(/Zimmer bleibt im Objekt seiner Wohnung/)
    expect(unitMoveLock({ parentUnitId: '' }, true)).toMatch(/Wohnung mit Zimmern/)
  })

  test('die Rückfrage nennt beide Objekte und was mitwandert; ohne Wechsel keine', () => {
    const props = [A, B]
    expect(unitMoveQuestion({ name: 'EG', from: 'objekt-1', to: 'objekt-1', tenancies: 2 }, props)).toBeNull()
    const q = unitMoveQuestion({ name: 'EG', from: 'objekt-1', to: 'objekt-2', tenancies: 2 }, props)
    expect(q?.title).toBe('Wohnung „EG“ nach „Gartenweg 3“ verschieben?')
    expect(q?.confirmLabel).toBe('Verschieben')
    expect(q?.message).toMatch(/von „Rosenstraße 1“ nach „Gartenweg 3“/)
    expect(q?.message).toMatch(/ihre 2 Mietverhältnisse samt Zahlungen/)
    expect(q?.message).toMatch(/abgeschlossene Abrechnung/)
    expect(unitMoveQuestion({ name: 'EG', from: 'objekt-1', to: 'objekt-2', tenancies: 1 }, props)?.message).toMatch(/ihr Mietverhältnis samt/)
    expect(unitMoveQuestion({ name: 'EG', from: 'objekt-1', to: 'objekt-2', tenancies: 0 }, props)?.message).not.toMatch(/Mietverhältnis/)
  })
})

// ---------- Art der Einheit (#316, #697; Umsatzsteuer Stufe 1, Plan S1-1.2) ----------

describe('Art der Einheit', () => {
  test('ohne Wahl ist das Feld leer und der Rumpf trägt null', () => {
    const u: Unit = { id: 'u1', propertyId: 'p', name: 'Garage 1', areaM2: 0, participates: true }
    expect(unitToForm(u).kind).toBe('')
    expect(body(form()).kind).toBeNull()
    expect(body(form()).kindChanges).toEqual([])
  })

  test('gewählt: ins Formular und zurück, Staffel nach Datum', () => {
    const u: Unit = { id: 'u1', propertyId: 'p', name: 'EG', areaM2: 90, participates: true, kind: 'gewerbe', kindChanges: [{ from: '2027-01-01', kind: 'wohnung' }] }
    const f = unitToForm(u)
    expect(f.kind).toBe('gewerbe')
    expect(f.kindChanges).toEqual([{ from: '2027-01-01', kind: 'wohnung' }])
    const b = body({ ...f, kindChanges: [{ from: '2028-01-01', kind: 'lager' }, ...f.kindChanges] })
    expect(b.kind).toBe('gewerbe')
    expect(b.kindChanges).toEqual([{ from: '2027-01-01', kind: 'wohnung' }, { from: '2028-01-01', kind: 'lager' }])
  })

  test('ein Zimmer erbt die Art der Wohnung und schickt keine eigene', () => {
    const b = body(form({ parentUnitId: 'w', kind: 'gewerbe', kindChanges: [{ from: '2027-01-01', kind: 'wohnung' }] }))
    expect(b.kind).toBeNull()
    expect(b.kindChanges).toEqual([])
  })

  test('Umbau ohne Tag, doppelt oder ohne Änderung meldet sich an der Zeile', () => {
    const r = buildUnitBody(form({ kind: 'gewerbe', kindChanges: [{ from: '', kind: 'wohnung' }] }))
    expect('problems' in r && r.problems.map((p) => [p.field, p.short])).toEqual([['kindChange.0', 'Datum fehlt']])
    const same = buildUnitBody(form({ kind: 'gewerbe', kindChanges: [{ from: '2027-01-01', kind: 'gewerbe' }] }))
    expect('problems' in same && same.problems.map((p) => [p.field, p.short])).toEqual([['kindChange.0', 'Keine Änderung']])
    const twice = buildUnitBody(form({ kind: 'gewerbe', kindChanges: [{ from: '2027-01-01', kind: 'wohnung' }, { from: '2027-01-01', kind: 'lager' }] }))
    expect('problems' in twice && twice.problems.map((p) => [p.field, p.short])).toEqual([['kindChange.1', 'Tag doppelt']])
  })

  test('die Auswahl bietet „nicht gewählt“ und die vier Arten', () => {
    expect(unitKindOptions().map((o) => [o.value, o.label])).toEqual([
      ['', 'nicht gewählt'], ['wohnung', 'Wohnung'], ['gewerbe', 'Gewerbe (Laden, Praxis, Büro)'], ['stellplatz', 'Stellplatz oder Garage'], ['lager', 'Lager oder Keller'],
    ])
  })

  test('bei Gewerbe heißt die Fläche Nutzfläche, Personen entfallen', () => {
    expect(areaLabelOf('gewerbe')).toBe('Nutzfläche (m²)')
    expect(areaLabelOf('')).toBe('Wohnfläche (m²)')
    expect(areaLabelOf('wohnung')).toBe('Wohnfläche (m²)')
    expect(personsAsked('gewerbe')).toBe(false)
    expect(personsAsked('')).toBe(true)
    expect(body(form({ kind: 'gewerbe', usage: 'eigen', selfPersons: '2' })).selfPersons).toBeNull()
    expect(body(form({ usage: 'eigen', selfPersons: '2' })).selfPersons).toBe(2)
  })
})

// #881: Formular und Meldungen einer Einheit nennen sie nach ihrer Art; ohne Art wörtlich wie bisher.
describe('#881: Einheit nach ihrer Art', () => {
  const none = { tenancies: 0, meters: 0, readings: 0, payments: 0, costItemLinks: 0, directCostItems: 0, fuelDeliveries: 0, rooms: 0, documents: 0, documentsKeptAnyway: 0, equipment: 0, reminders: 0, works: 0, damages: 0, loans: 0, certificates: [] }
  test('Name fehlt: die Meldung nennt die gewählte Art', () => {
    const problems = (kind: UnitForm['kind']) => { const r = buildUnitBody({ ...EMPTY_UNIT_FORM, areaM2: '0', kind }); return 'problems' in r ? r.problems : [] }
    expect(problems('').find((p) => p.field === 'name')?.text).toBe('Wohnung: Geben Sie einen Namen ein, etwa „OG links“.')
    expect(problems('gewerbe').find((p) => p.field === 'name')?.text).toBe('Gewerbeeinheit: Geben Sie einen Namen ein, etwa „OG links“.')
    expect(problems('stellplatz').find((p) => p.field === 'name')?.text).toBe('Stellplatz: Geben Sie einen Namen ein, etwa „Stellplatz 3“.')
  })
  test('Löschfrage nach Art', () => {
    const s = unitWordOf('stellplatz')
    expect(unitDeleteMessage(none, undefined, s)).toMatch(/^Am Stellplatz hängt nichts weiter\. /)
    expect(unitDeleteMessage({ ...none, tenancies: 1 }, undefined, s)).toMatch(/^Mit dem Stellplatz werden gelöscht: 1 Mietverhältnis\. /)
    expect(unitDeleteMessage(null, undefined, s)).toMatch(/^Mit dem Stellplatz werden auch seine Mietverhältnisse, /)
    expect(unitDeleteMessage({ ...none, documents: 2 }, undefined, unitWordOf('lager'))).toMatch(/ 2 Dokumente des Lagers und seiner Mietverhältnisse bleiben erhalten/)
    expect(unitDeleteMessage({ ...none, tenancies: 1 }, { depositEntries: 0, closed: ['2025'] }, unitWordOf('gewerbe'))).toMatch(/Ein Mietverhältnis der Gewerbeeinheit steht in einer abgeschlossenen Abrechnung \(zuletzt 2025\); sie bleibt, wie sie ist, führt Gewerbeeinheit und Mieter aber nicht mehr/)
    expect(unitDeleteMessage({ ...none, tenancies: 1 }, { depositEntries: 0, closed: ['2025'] })).toMatch(/Ein Mietverhältnis der Wohnung steht .* führt Wohnung und Mieter aber nicht mehr/)
  })
  test('Rechnung der Etagenheizung sperrt das Löschen: nach Art', () => {
    expect(unitDeleteBlocked({ ...none, fuelDeliveries: 1 }, unitWordOf('gewerbe'))).toBe('An der Gewerbeeinheit hängt 1 Rechnung der Etagenheizung. Sie belegt Brennstoffkosten und CO₂-Aufteilung und bleibt deshalb; die Gewerbeeinheit lässt sich erst löschen, wenn Sie die Rechnung auf der Seite Heizkosten unter „Lieferungen“ gelöscht haben.')
    expect(unitDeleteBlocked({ ...none, fuelDeliveries: 2 }, unitWordOf('lager'))).toMatch(/^Am Lager hängen 2 Rechnungen .* das Lager lässt sich erst löschen/)
    expect(unitDeleteBlocked({ ...none, fuelDeliveries: 1 })).toMatch(/^An der Wohnung hängt 1 Rechnung/)
  })
  test('Verschieben in ein anderes Objekt: Titel und Satz nach Art', () => {
    const props = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]
    const q = unitMoveQuestion({ name: 'P1', from: 'a', to: 'b', tenancies: 1 }, props, unitWordOf('stellplatz'))
    expect(q?.title).toBe('Stellplatz „P1“ nach „B“ verschieben?')
    expect(q?.message).toBe('Der Stellplatz wechselt von „A“ nach „B“. Mit ihm wandern seine Angaben (Fläche, Nutzung, Anschlüsse) und sein Mietverhältnis samt Zahlungen, Staffeln und Kaution. ' +
      'Zähler, Kostenpositionen und Heizanlage gehören zum bisherigen Objekt. Hängt daran noch etwas, oder nennt eine abgeschlossene Abrechnung den Stellplatz, lehnt Mietfuchs den Wechsel mit Begründung ab, und es wird nichts gespeichert.')
    expect(unitMoveQuestion({ name: 'L', from: 'a', to: 'b', tenancies: 2 }, props, unitWordOf('lager'))?.message).toMatch(/^Das Lager wechselt .* Mit ihm wandern seine Angaben \(Fläche, Nutzung, Anschlüsse\) und seine 2 Mietverhältnisse/)
    expect(unitMoveQuestion({ name: 'W', from: 'a', to: 'b', tenancies: 0 }, props)?.message).toMatch(/^Die Wohnung wechselt von „A“ nach „B“\. Mit ihr wandern ihre Angaben \(Fläche, Nutzung, Anschlüsse\)\. /)
  })
})

// #881, Durchsicht S3, S4, K4
describe('#881: Durchsicht der Einheit nach Art', () => {
  const none = { tenancies: 0, meters: 0, readings: 0, payments: 0, costItemLinks: 0, directCostItems: 0, fuelDeliveries: 0, rooms: 0, documents: 0, documentsKeptAnyway: 0, equipment: 0, reminders: 0, works: 0, damages: 0, loans: 0, certificates: [] }
  test('S3: Zimmer und Etagenheizung sperren mit demselben Wort', () => {
    expect(unitDeleteBlocked({ ...none, rooms: 2, fuelDeliveries: 1 }, unitWordOf('gewerbe'))).toBe(
      'In der Gewerbeeinheit liegen 2 Zimmer. Löschen oder lösen Sie zuerst die Zimmer, damit keines ohne Gewerbeeinheit zurückbleibt; dann lässt sich die Gewerbeeinheit löschen. ' +
      'An der Gewerbeeinheit hängt 1 Rechnung der Etagenheizung. Sie belegt Brennstoffkosten und CO₂-Aufteilung und bleibt deshalb; die Gewerbeeinheit lässt sich erst löschen, wenn Sie die Rechnung auf der Seite Heizkosten unter „Lieferungen“ gelöscht haben.')
    expect(unitDeleteBlocked({ ...none, rooms: 1 })).toBe('In der Wohnung liegt 1 Zimmer. Löschen oder lösen Sie zuerst die Zimmer, damit keines ohne Wohnung zurückbleibt; dann lässt sich die Wohnung löschen.')
  })
  const problems = (patch: Partial<UnitForm>) => { const r = buildUnitBody({ ...EMPTY_UNIT_FORM, ...patch }); return 'problems' in r ? r.problems : [] }
  test('S4: die Flächenmeldung heißt wie das Feld', () => {
    expect(problems({ name: 'Laden', kind: 'gewerbe' }).find((p) => p.field === 'areaM2')).toEqual({ field: 'areaM2', short: 'Nutzfläche fehlt', text: 'Nutzfläche: Geben Sie die Fläche in m² ein, 0 für Garage, Stellplatz oder Lager.' })
    expect(problems({ name: 'Laden', kind: 'gewerbe', areaM2: 'x' }).find((p) => p.field === 'areaM2')?.text).toBe('Nutzfläche: Geben Sie die Fläche als Zahl ein, etwa 85,5; 0 für Garage, Stellplatz oder Lager.')
    expect(problems({ name: 'OG' }).find((p) => p.field === 'areaM2')).toEqual({ field: 'areaM2', short: 'Wohnfläche fehlt', text: 'Wohnfläche: Geben Sie die Fläche in m² ein, 0 für Garage, Stellplatz oder Lager.' })
  })
  test('K4: das Namensbeispiel passt zur Art', () => {
    expect(problems({ kind: 'stellplatz', areaM2: '0' }).find((p) => p.field === 'name')?.text).toBe('Stellplatz: Geben Sie einen Namen ein, etwa „Stellplatz 3“.')
    expect(problems({ kind: 'lager', areaM2: '0' }).find((p) => p.field === 'name')?.text).toBe('Lager: Geben Sie einen Namen ein, etwa „Keller 2“.')
  })
})

test('#964: Anschrift des Eingangs: aus dem Bestand ins Formular, getrimmt in den Rumpf, leer heißt die des Objekts (null)', () => {
  const f = unitToForm({ id: 'u1', propertyId: 'objekt-1', name: 'W', areaM2: 80, participates: true, address: 'Lindenweg 12a' })
  expect(f.address).toBe('Lindenweg 12a')
  expect(EMPTY_UNIT_FORM.address).toBe('')
  expect(body({ ...EMPTY_UNIT_FORM, name: 'W', areaM2: '80', address: '  Lindenweg 12a ' }).address).toBe('Lindenweg 12a')
  expect(body({ ...EMPTY_UNIT_FORM, name: 'W', areaM2: '80', address: '  ' }).address).toBeNull()
})

test('Durchsicht M1: Platzhalter der Anschrift des Eingangs; ein Zimmer zeigt die seiner Wohnung', () => {
  const property = { address: 'Lindenweg 10, 12345 Musterstadt' }
  const units = [{ id: 'f', address: 'Lindenweg 12a' }]
  expect(unitAddressPlaceholder({ parentUnitId: '' }, units, property)).toBe('leer: Lindenweg 10, 12345 Musterstadt')
  expect(unitAddressPlaceholder({ parentUnitId: 'f' }, units, property)).toBe('leer: Lindenweg 12a, 12345 Musterstadt')
  expect(unitAddressPlaceholder({ parentUnitId: '' }, units, { address: '' })).toBe('z. B. Lindenweg 12a')
})

test('Durchsicht K6: beim Verschieben nennt die Rückfrage eine eingetragene Anschrift des Eingangs', () => {
  const props = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]
  expect(unitMoveQuestion({ name: 'EG', from: 'a', to: 'b', tenancies: 0, address: ' Lindenweg 12a ' }, props)?.message)
    .toMatch(/Die Anschrift des Eingangs „Lindenweg 12a“ bleibt eingetragen; passt sie nicht zum neuen Objekt, ändern oder leeren Sie sie\.$/)
  expect(unitMoveQuestion({ name: 'EG', from: 'a', to: 'b', tenancies: 0, address: '' }, props)?.message).not.toMatch(/Anschrift/)
})

test('#1199: Leerstandsmiete aus dem Bestand ins Formular, sortiert in den Rumpf; leer heißt keine (null)', () => {
  const u: Unit = { id: 'a', propertyId: 'p', name: 'OG', areaM2: 60, participates: true, vacancyRents: [{ from: '2025-01', monthlyCents: 65000 }] }
  const form = unitToForm(u)
  expect(form.vacancyRents).toEqual([{ from: '2025-01', amount: '650,00' }])
  const built = buildUnitBody({ ...form, vacancyRents: [...form.vacancyRents, { from: '03.2023', amount: '1.200' }] })
  expect('body' in built && built.body.vacancyRents).toEqual([{ from: '2023-03', monthlyCents: 120000 }, { from: '2025-01', monthlyCents: 65000 }])
  const none = buildUnitBody({ ...form, vacancyRents: [] })
  expect('body' in none && none.body.vacancyRents).toBeNull()
})

test('#1199: Leerstandsmiete nennt fehlende, ungültige und doppelte Angaben je Zeile am Feld', () => {
  const form = { ...EMPTY_UNIT_FORM, name: 'OG', areaM2: '60', vacancyRents: [{ from: '', amount: '700' }, { from: '2025-01', amount: '0' }, { from: 'Januar 2025', amount: '700' }, { from: '13.2025', amount: '' }, { from: '', amount: '' }] }
  const built = buildUnitBody(form)
  expect('problems' in built && built.problems.map((p) => [p.field, p.short])).toEqual([
    ['vacancyRent.0.from', 'Monat fehlt'], ['vacancyRent.1.amount', 'Kein Betrag'], ['vacancyRent.2.from', 'Monat doppelt'], ['vacancyRent.3.from', 'Monat 13 gibt es nicht'], ['vacancyRent.3.amount', 'Betrag fehlt'],
  ])
})
