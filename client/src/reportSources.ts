// Was ein Bericht vom gemeinsamen Filter versteht (#1144, Entwurf docs/superpowers/specs/2026-12-22-berichte-filter-design.md).
// Jeder Bericht hat hier seinen Eintrag: Daraus entsteht seine Leiste (ReportBar), die Seite „Berichte“ nennt ihn bei den gesetzten
// Filtern, und die Kontextzeile folgt seiner Wahl.
import type { ReportViewId } from './reports'
import { localToday } from './periodForm'

// `calendar` Kalenderjahr, `period` Abrechnungszeitraum, `day` Stand heute: genau eine Zählweise je Bericht, damit nie zwei
// zusammen addiert werden. `each`: Ein Vergleich nennt sie je Spalte und addiert keine mit einer anderen.
export type ReportCounts = 'calendar' | 'period' | 'day' | 'each'
export type DimensionId = 'usage' | 'area' | 'cost' | 'alloc' | 'free' | 'result' | 'stage' | 'claim' | 'increase' | 'rent' | 'deposit' | 'depositHeld' | 'depositStatus' | 'depositForm' | 'item' | 'age' | 'meter' | 'meterPlace'
export type GroupingId = 'none' | 'property' | 'category' | 'status' | 'unit' | 'tenant' | 'kind'
export type ReportScope = {
  counts: ReportCounts
  // Was er vom Zeitraum versteht: nichts, ein Jahr oder mehrere
  time: 'none' | 'year' | 'years'
  dims: readonly DimensionId[]
  // Außer „Keine Gruppen“
  groupings: readonly Exclude<GroupingId, 'none'>[]
  // Mehrere Objekte zuerst zusammen statt nach Objekt gruppiert
  ungrouped?: true
  // Die Gruppe ohne Wahl bei einem Objekt, wo „Keine Gruppen“ zu wenig zeigte
  single?: Exclude<GroupingId, 'none' | 'property'>
  // Mehrere Jahre zur Wahl, ohne Wahl aber nur das eine wie bei `year`: Jedes weitere lädt nach
  oneYear?: true
  // Ein Vergleich: Ohne Wahl gelten alle Objekte, eines allein ist keine Auswahl
  compares?: true
  // „Filter“ auch bei einem Haus mit wenigen Zeilen, sobald es von einem dieser Merkmale zwei Werte gibt („ohne Angabe“ zählt nicht)
  filterFrom?: readonly Exclude<DimensionId, 'area'>[]
  // Wie gezählt wird, unter der Leiste; ohne Angabe der Satz zur Zählweise
  countsText?: (range: { from: number; to: number } | null) => string
  // Das Jahr ohne eigene Wahl, wo es nicht das der Seitenleiste ist: `lastYear` das Vorjahr (gemeldet wird rückwirkend),
  // `past` das der Seitenleiste, aber nie ein künftiges
  start?: 'lastYear' | 'past'
  // Unter „Alle“ auch archivierte Objekte, obwohl der Bericht den Stand heute zeigt: Dort kann noch etwas offen sein
  archived?: true
  // Jahre vor und nach heute zur Wahl; ohne Angabe die der Seitenleiste
  span?: { back: number; ahead: number }
  // Warum ein Merkmal hier nicht gilt, wo der übliche Grund nicht passt
  missing?: Partial<Record<DimensionId, string>>
}

export const REPORT_SOURCES: Record<ReportViewId, ReportScope> = {
  costsByUnit: { counts: 'calendar', time: 'year', dims: ['usage', 'area', 'cost', 'alloc'], groupings: ['property', 'category'] },
  tenantResults: { counts: 'period', time: 'year', dims: ['result', 'stage', 'usage', 'area'], groupings: ['property', 'status'], filterFrom: ['result'] },
  vacancy: {
    counts: 'calendar', time: 'year', dims: ['usage', 'area'], groupings: ['property'], start: 'past', span: { back: 20, ahead: 0 },
    countsText: () => 'Zählt die Tage im Kalenderjahr, im laufenden bis heute.', missing: { free: 'zählt freie Tage im ganzen Jahr' },
  },
  // Je Objekt eine eigene Meldung mit allen Wohnungen: nichts zu filtern oder zu gruppieren
  wasteReport: {
    counts: 'calendar', time: 'year', dims: [], groupings: [], start: 'lastYear', span: { back: 20, ahead: 1 },
    countsText: () => 'Zählt an einem Tag je Monat des Kalenderjahres.', missing: { usage: 'gemeldet werden alle Wohnungen', area: 'gemeldet werden alle Wohnungen', free: 'freie Wohnungen stehen mit 0 da' },
  },
  // Zuerst die Summe je Jahr, wie der Bericht sie für alle Objekte immer zeigte
  surplus: { counts: 'calendar', time: 'years', dims: [], groupings: ['property'], ungrouped: true, missing: { usage: 'die Anlage V gilt dem ganzen Objekt', area: 'die Anlage V gilt dem ganzen Objekt', cost: 'die Anlage V gilt dem ganzen Objekt', alloc: 'die Anlage V gilt dem ganzen Objekt' } },
  maintenance: { counts: 'calendar', time: 'years', dims: ['usage', 'area', 'cost'], groupings: ['property'], missing: { alloc: 'zählt nur Erhaltung' } },
  // Die Zeiträume gehören zu dem Jahr, in dem sie beginnen
  costPerM2: { counts: 'period', time: 'years', dims: ['cost', 'alloc'], groupings: ['property'], missing: { usage: 'zählt das ganze Haus', area: 'zählt das ganze Haus' } },
  resultHistory: { counts: 'period', time: 'years', dims: ['result', 'stage', 'usage', 'area'], groupings: ['property'], filterFrom: ['result'] },
  rentHistory: {
    counts: 'day', time: 'years', dims: ['area'], groupings: ['property'], missing: { usage: 'zeigt nur Wohnraum' },
    // Ohne das laufende Jahr gibt es keine Spalte „heute“
    countsText: (range) => { const year = Number(localToday().slice(0, 4)); return `Zählt je Jahr den Stand am 1. Januar${range === null || (range.from <= year && year <= range.to) ? ', dazu heute' : ''}.` },
  },
  // #1145: Kosten, Forderungen und Mieterhöhungen, bis dahin nur Links auf die Arbeitsseiten
  costsOverview: { counts: 'period', time: 'year', dims: ['cost', 'alloc'], groupings: ['property'], missing: { usage: 'zählt das ganze Haus', area: 'zählt das ganze Haus' } },
  settlementClaims: {
    counts: 'calendar', time: 'year', dims: ['result', 'claim', 'usage', 'area'], groupings: ['property', 'status'], filterFrom: ['claim'],
    countsText: () => 'Zeigt Abrechnungen, deren Zeitraum im Kalenderjahr endet oder die darin versandt, abgeschlossen oder bezahlt wurden, bis zum laufenden Jahr auch früher versandte oder abgeschlossene, die noch offen sind. Was offen ist: Stand heute.',
    missing: { stage: 'zählt nur abgeschlossene' },
  },
  rentIncreases: { counts: 'day', time: 'none', dims: ['increase', 'area'], groupings: ['property', 'status'], filterFrom: ['increase'], missing: { usage: 'zeigt nur Wohnraum' } },
  // Was heute offen ist, gleich welcher Art. Archivierte zählen mit, solange dort etwas offen ist
  openItems: {
    counts: 'day', time: 'none', dims: ['item', 'age', 'usage', 'area'], groupings: ['property', 'kind'], filterFrom: ['item'], archived: true,
    missing: { rent: 'zeigt nur, was offen ist', claim: 'zeigt nur, was offen ist' },
  },
  rentIncome: {
    counts: 'calendar', time: 'years', oneYear: true, dims: ['rent', 'usage', 'area'], groupings: ['property', 'unit', 'tenant'], single: 'tenant',
    countsText: () => 'Zählt nach Kalenderjahr. Eine Zahlung steht bei dem Monat, für den sie zählt.',
  },
  // #1147: aus den Ablesungen, je Objekt sein Abrechnungszeitraum
  consumption: { counts: 'period', time: 'year', dims: ['meter', 'usage', 'area'], groupings: ['property'], filterFrom: ['meter'] },
  // #1262: zuerst je Zählerart eine Tabelle über alle Objekte, denn gemeldet wird je Sparte
  meters: { counts: 'day', time: 'none', dims: ['meter', 'meterPlace', 'usage', 'area'], groupings: ['property'], ungrouped: true, filterFrom: ['meterPlace', 'meter'] },
  // Kein Merkmal: Gefiltert wird im Bericht hinter jeder Spalte
  comparison: {
    counts: 'each', time: 'year', dims: [], groupings: [], compares: true, start: 'lastYear', span: { back: 20, ahead: 0 },
    countsText: () => 'Jede Spalte nennt, was sie zählt: ein Kalenderjahr, einen Abrechnungszeitraum oder einen Tag.',
    missing: { usage: 'vergleicht ganze Objekte', area: 'vergleicht ganze Objekte', cost: 'vergleicht ganze Objekte', alloc: 'vergleicht ganze Objekte' },
  },
  deposits: { counts: 'day', time: 'none', dims: ['depositHeld', 'depositStatus', 'depositForm', 'deposit', 'usage', 'area'], groupings: ['property', 'status'], filterFrom: ['depositHeld', 'depositForm'], archived: true },
  // #1148: Rendite aus der vereinbarten Miete, Geldfluss aus Zahlungen
  propertyReturn: {
    counts: 'calendar', time: 'years', dims: [], groupings: ['property'], countsText: () => 'Zählt nach Kalenderjahr: in der Mietrendite die vereinbarte Miete, im Geldfluss die Zahlungen nach ihrem Tag.',
    missing: { usage: 'der Kaufpreis gilt dem ganzen Objekt', area: 'der Kaufpreis gilt dem ganzen Objekt' },
  },
  occupancy: { counts: 'day', time: 'none', dims: ['usage', 'area', 'free'], groupings: ['property', 'status'], filterFrom: ['usage'] },
}
