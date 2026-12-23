// § 35a EStG nach Art getrennt (#698): Vorschlag nach Kostenart und Bezeichnung, die Summen je Art in der Abrechnung.
// Kein Betrag ändert sich; die Summen je Art ergeben zusammen genau `total35aCents`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CATEGORIES } from '../../shared/categories.ts'
import { LABOR_35A_KINDS, readLabor35aKind, suggestLabor35aKind, type Labor35aGroup } from '../../shared/labor35a.ts'
import { LABOR_35A_SOURCE } from '../../shared/law/labor35a.ts'
import { calendarPeriod } from '../../shared/period.ts'
import type { Labor35aKind } from '../../shared/types.ts'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource } from '../src/snapshot.ts'

const item = (id: string, over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({
  id, period: calendarPeriod(2025), category: 'Gartenpflege', description: id, amountCents: 100_00, key: 'area', ...over,
})
const source = (costItems: SnapshotCostItem[], areas: number[] = [70, 50]): SnapshotSource => ({
  units: areas.map((areaM2, i) => ({ id: `w${i}`, name: `Wohnung ${i}`, areaM2, participates: true })),
  tenancies: areas.map((_, i) => ({
    id: `t${i}`, unitId: `w${i}`, tenantName: `Mieter ${i}`, persons: i + 1, personHistory: [{ from: '2025-01-01', persons: i + 1 }], start: '2025-01-01', end: null,
    prepayments: [], prepaymentOverrides: {}, baseRents: [],
  })),
  costItems, meters: [], readings: [], payments: [], closedSettlements: [],
})
const settle = (items: SnapshotCostItem[], areas?: number[]) => computeSettlement(snapshotOf(source(items, areas), 2025))

test('#698 Vorschlag: je Kostenart nach Anlage 1 des BMF-Schreibens', () => {
  const expected: Record<string, Labor35aKind> = {
    // Straßenreinigung nicht (nur Gehweg), Heizung, Wasser und Strom nicht (dort auch Miete, Ablesung, Abrechnung)
    Gartenpflege: 'dienstleistung', Gebäudereinigung: 'dienstleistung', Hauswart: 'dienstleistung', Schornsteinfeger: 'handwerk', Aufzug: 'handwerk',
  }
  for (const c of CATEGORIES) assert.equal(suggestLabor35aKind(c, ''), expected[c] ?? null, c)
  assert.match(LABOR_35A_SOURCE.cite, /BMF-Schreiben vom 09\.11\.2016.*geändert durch BMF-Schreiben vom 01\.09\.2021.*Anlage 1/)
})

test('#698 Vorschlag: die Bezeichnung entscheidet, wo sie eindeutig in der Anlage steht, sonst bleibt es offen', () => {
  const cases: [string, string, Labor35aKind | null][] = [
    ['Gebäudereinigung', 'Dachrinnenreinigung', 'handwerk'],
    ['Sonstige Betriebskosten', 'Dachrinnenreinigung', 'handwerk'],
    ['Sonstige Betriebskosten', 'Wartung Feuerlöscher', 'handwerk'],
    ['Sonstige Betriebskosten', 'Wartung Rauchwarnmelder', 'handwerk'],
    // Fassung vom 01.09.2021: Straßenreinigung und Winterdienst nur auf dem Gehweg
    ['Sonstige Betriebskosten', 'Winterdienst', null],
    ['Sonstige Betriebskosten', 'Winterdienst Gehweg', 'dienstleistung'],
    ['Straßenreinigung', 'Gehwegreinigung', 'dienstleistung'],
    ['Straßenreinigung', 'Fahrbahnreinigung', null],
    ['Straßenreinigung', 'Straßenreinigungsgebühr der Stadt', null],
    ['Straßenreinigung', 'Winterdienst Fahrbahn und Gehweg', null],
    ['Hauswart', 'Hausmeister mit Winterdienst', 'dienstleistung'],
    // Garten und Gebäude: Gestaltung, Zaun und Pflaster sind Handwerk, Pflege nicht; „Gärtner“ im Einzelfall
    ['Gartenpflege', 'Gartengestaltung', 'handwerk'],
    ['Gartenpflege', 'Neuer Zaun', 'handwerk'],
    ['Gartenpflege', 'Gärtner', null],
    ['Gartenpflege', 'Gärtner, Rasen mähen', 'dienstleistung'],
    ['Gartenpflege', 'Hecken schneiden', 'dienstleistung'],
    ['Gartenpflege', 'Baumfällung', null],
    ['Gartenpflege', 'Grünschnittabfuhr', null],
    ['Gebäudereinigung', 'Fassadenreinigung', null],
    ['Gebäudereinigung', 'Graffitibeseitigung', 'handwerk'],
    // Wasser und Heizung: Wartung und Prüfung ja, Miete, Ablesung, Abrechnung und Abfuhr nie
    ['Wasser/Abwasser', 'Legionellenprüfung', 'handwerk'],
    ['Wasser/Abwasser', 'Miete Wasserzähler', null],
    ['Wasser/Abwasser', 'Austausch Wasserzähler', 'handwerk'],
    ['Wasser/Abwasser', 'Fäkalienabfuhr', null],
    ['Heizung und Warmwasser', 'Heizungswartung', 'handwerk'],
    ['Heizung und Warmwasser', 'Heizkostenabrechnung Messdienst', null],
    ['Heizung und Warmwasser', 'Miete und Wartung Rauchwarnmelder', null],
    ['Aufzug', 'Aufzug, TÜV', 'handwerk'],
    // Wortgrenzen
    ['Sonstige Betriebskosten', 'normaler Aufwand', null],
    ['Sonstige Betriebskosten', 'Urlaubsvertretung', null],
    ['Sonstige Betriebskosten', 'Scheckeinreichung', null],
    ['Sonstige Betriebskosten', 'nach Erwartung', null],
    ['Sonstige Betriebskosten', 'Belegprüfung', null],
    ['Sonstige Betriebskosten', 'Mieterwechsel', null],
    ['Sonstige Betriebskosten', 'Maler', 'handwerk'],
    ['Sonstige Betriebskosten', 'Treppenhausreinigung', 'dienstleistung'],
    ['Sonstige Betriebskosten', 'Diverses', null],
    ['Gartenpflege', 'Pflasterarbeiten Hof', 'handwerk'],
    // Beides in einer Rechnung: kein Vorschlag
    ['Hauswart', 'Hausmeister inkl. Dachrinnenreinigung', null],
    ['Hauswart', 'Hausmeister, Reparatur Haustür', null],
    // „Abgrenzung im Einzelfall“
    ['Gebäudereinigung', 'Schädlingsbekämpfung', null],
    ['Sonstige Betriebskosten', 'Taubenabwehr', null],
    // Nicht begünstigt: kein Vorschlag
    ['Heizung und Warmwasser', 'Ablesung und Abrechnung', null],
    ['Aufzug', 'Aufzugnotruf', null],
  ]
  for (const [category, description, kind] of cases) assert.equal(suggestLabor35aKind(category, description), kind, `${category}: ${description}`)
})

// Durchsicht #698: Beschreibungen, wie sie auf Rechnungen stehen, je `Kostenart|Beschreibung`. Vorgeschlagen wird nur, was die
// Anlage 1 eindeutig beantwortet; die dritte Liste ist die wichtigere.
const DESCRIPTIONS: [Labor35aKind | null, string[]][] = [
  ['dienstleistung', [
    'Hauswart|Hausmeister Januar bis Dezember', 'Gartenpflege|Garten', 'Gartenpflege|Rasenmähen Saison', 'Gartenpflege|Heckenschnitt',
    'Gebäudereinigung|Treppenhaus wöchentlich', 'Straßenreinigung|Winterdienst Gehweg', 'Versicherung|Wachdienst Kosten', 'Hauswart|Hausmeister Müller',
    'Straßenreinigung|Winterdienst auf dem Gehweg', 'Gartenpflege|Rasen mähen', 'Gebäudereinigung|Treppenhausreinigung',
  ]],
  ['handwerk', [
    'Gartenpflege|Wege pflastern', 'Gartenpflege|Hofpflasterung', 'Schornsteinfeger|Kehrgebühr und Messung', 'Schornsteinfeger|Kehren',
    'Aufzug|Vollwartung', 'Aufzug|TÜV Hauptprüfung', 'Heizung und Warmwasser|Wartung Heizung', 'Heizung und Warmwasser|Wartungsvertrag Therme',
    'Heizung und Warmwasser|Tankprüfung', 'Heizung und Warmwasser|Legionellenprüfung', 'Wasser/Abwasser|Einbau Wasserzähler', 'Wasser/Abwasser|Hebeanlage Wartung',
    'Antenne/Kabel|Wartung Satellitenanlage', 'Sonstige Betriebskosten|Dachrinnenreinigung', 'Sonstige Betriebskosten|Rauchmelder Wartung', 'Sonstige Betriebskosten|Rauchmelderprüfung',
    'Sonstige Betriebskosten|Umzäunung Mülltonnen', 'Sonstige Betriebskosten|Blitzschutzprüfung', 'Gartenpflege|Terrassenüberdachung', 'Heizung und Warmwasser|Wartung',
    'Heizung und Warmwasser|Erdgas und Wartung Heizung', 'Schornsteinfeger|Schornsteinfeger 2025', 'Schornsteinfeger|Feuerstättenschau und Abgasmessung', 'Aufzug|Wartung Aufzug, 4 Termine',
  ]],
  [null, [
    'Hauswart|Hausmeisterdienst ohne Wartung', 'Hauswart|Hausmeister, keine Reparaturen', 'Hauswart|Hausmeisterservice Maler GmbH', 'Hauswart|Hausverwaltung',
    'Hauswart|Verwaltung und Hauswart', 'Hauswart|Notdienst Wochenende', 'Hauswart|Material Hausmeister', 'Hauswart|Austausch Türschloss',
    'Hauswart|Schlüsseldienst', 'Hauswart|Glühbirnen', 'Hauswart|Hausmeister Streusalz', 'Hauswart|Concierge',
    'Hauswart|Heizungswartung durch Hausmeister', 'Gartenpflege|Gartenbau Zaunkönig GmbH, Pflege', 'Gartenpflege|Gartenpflege Firma Zaun', 'Gartenpflege|Baumpflege',
    'Gartenpflege|Spielplatzprüfung', 'Gartenpflege|Spielsand austauschen', 'Gartenpflege|Rollrasen verlegen', 'Gartenpflege|Terrasse neu',
    'Gartenpflege|Teich angelegt', 'Gartenpflege|Gartenhaus Aufbau', 'Gartenpflege|Bewässerungsanlage', 'Gartenpflege|Grünschnitt Entsorgung',
    'Gartenpflege|Pflanzen und Dünger', 'Gartenpflege|Rasenmäher Reparatur', 'Gartenpflege|Brunnenbohrung', 'Gebäudereinigung|Reinigungsmittel',
    'Gebäudereinigung|Glasreinigung', 'Gebäudereinigung|Dachreinigung', 'Gebäudereinigung|Teppichreinigung', 'Gebäudereinigung|Mülltonnenreinigung',
    'Gebäudereinigung|Grundreinigung nach Umbau', 'Gebäudereinigung|Firma Blitzsauber Meier', 'Gebäudereinigung|Taubenabwehr', 'Gebäudereinigung|Rattenbekämpfung',
    'Gebäudereinigung|Wespennest', 'Gebäudereinigung|Ungezieferbekämpfung', 'Gebäudereinigung|Schimmelbeseitigung', 'Gebäudereinigung|Kanalreinigung',
    'Gebäudereinigung|Lüftungsreinigung', 'Gebäudereinigung|Entrümpelung Keller', 'Gebäudereinigung|Mattenservice', 'Schornsteinfeger|Feuerstättenbescheid',
    'Schornsteinfeger|Energieberatung', 'Aufzug|Strom Aufzug', 'Aufzug|Aufzugstrom', 'Aufzug|Aufzugwärter',
    'Aufzug|Aufzug Reinigung', 'Aufzug|Notrufsystem', 'Aufzug|Fernüberwachung', 'Heizung und Warmwasser|Gaslieferung',
    'Heizung und Warmwasser|Heizöl', 'Heizung und Warmwasser|Gerätemiete und Wartung', 'Heizung und Warmwasser|Ohne Wartung: Gas', 'Heizung und Warmwasser|Austausch Heizkostenverteiler',
    'Heizung und Warmwasser|Eichservice', 'Wasser/Abwasser|Frischwasser', 'Wasser/Abwasser|Zählertausch', 'Wasser/Abwasser|Abwassergebühr',
    'Straßenreinigung|Reinigung Gehweg und Fahrbahn', 'Straßenreinigung|Gehweg', 'Straßenreinigung|Winterdienst Parkplatz', 'Straßenreinigung|Gehwegreinigung Stadt Gebühr',
    'Müllabfuhr|Tonnenservice Hausmeister', 'Müllabfuhr|Mülltonnen rausstellen', 'Versicherung|Wohngebäude', 'Versicherung|Montagefehlerversicherung',
    'Allgemeinstrom|Austausch Leuchtmittel', 'Allgemeinstrom|Beleuchtung Treppenhaus', 'Antenne/Kabel|Kabelgebühr', 'Sonstige Betriebskosten|Miete und Wartung Rauchmelder',
    'Sonstige Betriebskosten|Wartungsfreie Feuerlöscher Kauf', 'Sonstige Betriebskosten|Prüfung der Abrechnung', 'Sonstige Betriebskosten|Steuerberater Prüfung', 'Sonstige Betriebskosten|Bankgebühren',
    'Sonstige Betriebskosten|Fensterputzer', 'Sonstige Betriebskosten|Pförtner', 'Sonstige Betriebskosten|Hausmeisterwohnung Renovierung', 'Sonstige Betriebskosten|E-Check',
    'Heizung und Warmwasser|Prüfung der Unterlagen', 'Aufzug|Prüfung der Unterlagen', 'Aufzug|Austausch Leuchtmittel', 'Gartenpflege|Gartenpflege und Terrasse neu',
    'Straßenreinigung|Gehweg erneuern',
  ]],
]
test('#698 Vorschlag: übliche Beschreibungen, im Zweifel keiner', () => {
  const wrong = DESCRIPTIONS.flatMap(([kind, rows]) => rows.flatMap((row) => {
    const [category = '', description = ''] = row.split('|')
    const got = suggestLabor35aKind(category, description)
    return got === kind ? [] : [`${row}: ${got}`]
  }))
  assert.deepEqual(wrong, [])
})

test('#698 Vorschlag: eine Anstellung wird nie vorgeschlagen, Minijob ist Dienstleistung (Rdnr. 7, 11)', () => {
  for (const c of CATEGORIES) for (const d of ['', 'Hausmeister angestellt', 'Minijob Hausmeister']) assert.notEqual(suggestLabor35aKind(c, d), 'beschaeftigung')
  assert.equal(suggestLabor35aKind('Sonstige Betriebskosten', 'Minijob Treppenhaus'), 'dienstleistung')
})

test('#698 Art lesen: nur bekannte Werte', () => {
  for (const k of LABOR_35A_KINDS) assert.equal(readLabor35aKind(k), k)
  for (const v of [null, undefined, '', 'minijob', 1, {}]) assert.equal(readLabor35aKind(v), undefined)
})

test('#698 Abrechnung: Zwischensumme je Art, ohne Angabe steht für sich', () => {
  const s = settle([
    item('garten', { labor35aCents: 60_00, labor35aKind: 'dienstleistung' }),
    item('dach', { labor35aCents: 24_00, labor35aKind: 'handwerk' }),
    item('offen', { labor35aCents: 12_00 }),
    item('ohne Lohn', { labor35aKind: 'handwerk' }),
  ])
  const st = s.statements[0]!
  assert.deepEqual(st.total35aByKind, { dienstleistung: 35_00, handwerk: 14_00, ohneAngabe: 7_00 })
  assert.equal(st.total35aCents, 56_00)
  assert.deepEqual(st.rows.map((r) => r.labor35aKind), ['dienstleistung', 'handwerk', undefined, undefined])
})

test('#698 Abrechnung: ohne jede Art fehlen die neuen Felder ganz, wie in jedem alten Abschluss', () => {
  const st = settle([item('a', { labor35aCents: 60_00 }), item('b', { labor35aKind: 'handwerk' })]).statements[0]!
  assert.equal('total35aByKind' in st, false)
  assert.equal(st.rows.some((r) => 'labor35aKind' in r), false)
})

test('#698 Abrechnung: ein ungültiger Lohnanteil trägt keine Art', () => {
  const st = settle([item('a', { labor35aCents: 900_00, labor35aKind: 'handwerk' })]).statements[0]!
  assert.equal('total35aByKind' in st, false)
})

// Fester Startwert (Mulberry32), damit ein Fehlschlag wiederholbar ist.
function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('#698 Invariante: Summen je Art ergeben centgenau die Summe, und die Art ändert keinen Betrag', () => {
  const r = random(698)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!
  for (let round = 0; round < 300; round++) {
    const areas = Array.from({ length: 1 + Math.floor(r() * 5) }, () => 20 + Math.floor(r() * 9000) / 100)
    const items = Array.from({ length: 1 + Math.floor(r() * 7) }, (_, i) => {
      const amountCents = Math.floor(r() * 300_000) - 20_000 || 1
      const labor = r() < 0.8 ? Math.floor(r() * Math.abs(amountCents) * 1.1) : 0
      return item(`k${i}`, {
        amountCents, key: pick(['area', 'persons', 'units'] as const), category: pick(['Gartenpflege', 'Aufzug', 'Nicht umlagefähig', 'Hauswart']),
        ...(labor > 0 ? { labor35aCents: labor } : {}), ...(r() < 0.7 ? { labor35aKind: pick(LABOR_35A_KINDS) } : {}),
      })
    })
    const withKinds = settle(items, areas)
    const without = settle(items.map(({ labor35aKind: _kind, ...rest }) => rest), areas)
    for (const st of withKinds.statements) {
      const byKind = st.total35aByKind
      const kinds = new Set(st.rows.filter((x) => (x.labor35aCents ?? 0) > 0).map((x) => x.labor35aKind).filter(Boolean))
      assert.equal(byKind !== undefined, kinds.size > 0, `Runde ${round}`)
      if (byKind === undefined) continue
      assert.equal(Object.values(byKind).reduce((a, c) => a + c, 0), st.total35aCents, `Runde ${round}`)
      for (const [kind, cents] of Object.entries(byKind)) {
        assert.ok(cents > 0)
        assert.equal(cents, st.rows.filter((x) => (x.labor35aKind ?? 'ohneAngabe') === (kind as Labor35aGroup)).reduce((a, x) => a + (x.labor35aCents ?? 0), 0))
      }
    }
    const stripped = JSON.parse(JSON.stringify(withKinds, (k, v: unknown) => (k === 'total35aByKind' || k === 'labor35aKind' ? undefined : v)))
    assert.deepEqual(stripped, JSON.parse(JSON.stringify(without)), `Runde ${round}: Die Art ändert keinen Betrag`)
  }
})
