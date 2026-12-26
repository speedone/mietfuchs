// Die Seite „Berichte“ (#1099, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md; bis #1128 „Auswertungen“): ein Wegweiser zu
// den Ansichten, die verstreut auf Kosten, Abrechnung, Mietkonto, Stammdaten, Steuer und Cockpit liegen, nach Fragen
// geordnet. Die Seite rechnet nichts; ein Eintrag `report` öffnet seinen Bericht in der Seite, ein Eintrag `link` springt in die
// vorhandene Ansicht einer Arbeitsseite, die bleibt, wo sie ist. Ohne DOM prüfbar (reports.test.ts).
//
// **Ein Verzeichnis, das wächst** (#1100, #1101): Ein neuer Bericht ist ein Eintrag der Art `report` in `REPORTS`, seine
// Kennung kommt in `ReportViewId`, sein Baustein in `REPORT_VIEWS` (reportViews.tsx). Ohne Gruppe steht er unter „Neue
// Berichte“, mit Gruppe unter seiner Frage. Sonst ändert sich nichts.
import { splitTarget, tabLabel, viewLabel, type NavTarget, type PAGE_VIEWS } from './nav'

// Was die Seite vom Bestand weiß: Wohnungen, Mietverhältnisse und Zähler des gewählten Objekts, und wie viele Objekte es ohne archivierte gibt.
export type ReportStock = { units: number; tenancies: number; properties: number; meters: number }

export type ReportGroupId = 'vergleich' | 'kosten' | 'abrechnung' | 'zahlungen' | 'miete' | 'rendite' | 'belegung' | 'steuer' | 'neu'
export const REPORT_GROUPS: readonly { id: ReportGroupId; title: string }[] = [
  // Erst ab zwei Objekten zu sehen
  { id: 'vergleich', title: 'Wie stehen meine Objekte da?' },
  { id: 'kosten', title: 'Was kostet mein Haus?' },
  { id: 'abrechnung', title: 'Was ergibt die Abrechnung?' },
  { id: 'zahlungen', title: 'Zahlen die Mieter?' },
  { id: 'miete', title: 'Wo ist Luft bei der Miete?' },
  { id: 'rendite', title: 'Was bringt mein Haus ein?' },
  { id: 'belegung', title: 'Wie ist belegt?' },
  { id: 'steuer', title: 'Steuer' },
  // Platz für neue Berichte (#1100 Überschuss je Objekt, #1101 Betriebskosten je m²); ohne Eintrag unsichtbar
  { id: 'neu', title: 'Neue Berichte' },
]

// Ob die Ansicht zum Bestand passt: zeigen, mit Grund statt Knopf (es fehlt eine Voraussetzung, die man anlegen kann) oder gar nicht,
// wenn sie für diesen Bestand keine Frage beantwortet.
export type ReportFit = 'show' | 'hide' | { reason: string }

type ReportBase = {
  id: string
  group: ReportGroupId
  title: string
  // Ein Satz, höchstens 140 Zeichen (S37)
  text: string
  fits?: (stock: ReportStock) => ReportFit
}
// Ein Sprung in eine vorhandene Ansicht, seit #1145 nur noch die Anlage V: Dort gibt man auch ein, was in ihr steht.
export type ReportLink = ReportBase & { kind: 'link'; target: NavTarget }
// Die Kennungen der Berichte mit eigenem Baustein, je eine in REPORT_VIEWS (reportViews.tsx).
// `tenantResultsAll` ist seit #1144 nur noch ein Sprungziel: „Ergebnis je Mieter“ mit allen Objekten (Berichte.tsx)
export type ReportViewId = Exclude<keyof typeof PAGE_VIEWS.berichte, 'tenantResultsAll'>
// Ein Bericht mit eigenem Baustein (reportViews.tsx), geöffnet aus seiner Kachel.
export type ReportView<V extends string = ReportViewId> = ReportBase & { kind: 'report'; view: V }
export type ReportEntry = ReportLink | ReportView

const NO_UNIT = 'Erst mit einer Wohnung in den Stammdaten.'
const NO_TENANCY = 'Erst mit einem Mietverhältnis.'
const needsUnit = (s: ReportStock): ReportFit => (s.units > 0 ? 'show' : { reason: NO_UNIT })
const needsTenancy = (s: ReportStock): ReportFit => (s.tenancies > 0 ? 'show' : { reason: NO_TENANCY })
const needsMeter = (s: ReportStock): ReportFit => (s.meters > 0 ? 'show' : { reason: 'Erst mit einem Zähler auf der Seite „Zähler“.' })

export const REPORTS: readonly ReportEntry[] = [
  {
    kind: 'report', id: 'comparison', group: 'vergleich', title: 'Objektvergleich',
    text: 'Miete und Betriebskosten je m², Leerstand, Instandhaltung und Überschuss Ihrer Objekte nebeneinander, für ein Jahr.',
    view: 'comparison', fits: (s) => (s.properties >= 2 ? 'show' : 'hide'),
  },
  {
    kind: 'report', id: 'costsOverview', group: 'kosten', title: 'Kosten im Überblick und zum Vorjahr',
    text: 'Die Kosten des Zeitraums nach Kostenart, daneben das Vorjahr und was sich geändert hat, mit dem Anteil der Mieter.',
    view: 'costsOverview',
  },
  {
    kind: 'report', id: 'costsByUnit', group: 'kosten', title: 'Kosten je Wohnung',
    text: 'Betriebskosten und Erhaltung je Wohnung im Kalenderjahr, als Diagramm und Tabelle.',
    view: 'costsByUnit', fits: needsUnit,
  },
  {
    // #1147
    kind: 'report', id: 'consumption', group: 'kosten', title: 'Verbrauch je Wohnung',
    text: 'Wasser, Wärme und Strom je Wohnung aus den Ablesungen, mit Veränderung zum Vorjahr und den Lücken in den Ablesungen.',
    view: 'consumption', fits: needsMeter,
  },
  {
    // #1262
    kind: 'report', id: 'meters', group: 'kosten', title: 'Zähler',
    text: 'Alle Zähler nach Zählerart mit Nummer und letztem Stand, auf Wunsch mit leerer Spalte zum Ablesen; auch nur Hauptzähler und leere Wohnungen.',
    view: 'meters', fits: needsMeter,
  },
  {
    kind: 'report', id: 'maintenance', group: 'kosten', title: 'Instandhaltung je Objekt',
    text: 'Nicht umlagefähige Kosten (auch Verwaltung) je Jahr und Wohnung, Mittel je m² als Obergrenze; Wartung in Betriebskosten ohne Betrag.',
    view: 'maintenance', fits: needsUnit,
  },
  {
    kind: 'report', id: 'tenantResults', group: 'abrechnung', title: 'Ergebnis je Mieter',
    text: 'Nachzahlung oder Guthaben und neue Vorauszahlung jedes Mieters im Abrechnungsjahr, für ein Objekt oder alle.',
    view: 'tenantResults', fits: needsTenancy,
  },
  {
    // #1109: neben „Nachzahlungen und Guthaben je Jahr“ (was davon beglichen ist) die Ergebnisse selbst über die Jahre
    kind: 'report', id: 'resultHistory', group: 'abrechnung', title: 'Ergebnisse der Abrechnungen über die Jahre',
    text: 'Nachzahlung oder Guthaben jedes Mieters in allen Abrechnungszeiträumen, Betriebs- und Heizkosten getrennt, mit Summe je Zeitraum.',
    view: 'resultHistory', fits: needsTenancy,
  },
  {
    // #1146: Was herauskam und ob es beglichen ist, auch Erledigtes; was heute offen ist, steht mit der Miete unter „Offene Posten“
    kind: 'report', id: 'settlementClaims', group: 'abrechnung', title: 'Nachzahlungen und Guthaben je Jahr',
    text: 'Aus den abgeschlossenen Abrechnungen eines Kalenderjahrs, auch schon Beglichenes: wer wann was gezahlt oder zurückbekommen hat.',
    view: 'settlementClaims', fits: needsTenancy,
  },
  {
    kind: 'report', id: 'openItems', group: 'zahlungen', title: 'Offene Posten',
    text: 'Was Mieter heute schulden: Miete, Nachzahlungen, Forderungen und Raten, mit Fälligkeit und Alter. Guthaben stehen getrennt.',
    view: 'openItems', fits: needsTenancy,
  },
  {
    kind: 'report', id: 'rentIncome', group: 'zahlungen', title: 'Mieteinnahmen',
    text: 'Vereinbarte, gezahlte und offene Miete je Monat oder Jahr, nach Objekt, Wohnung oder Mieter.',
    view: 'rentIncome', fits: needsTenancy,
  },
  {
    kind: 'report', id: 'deposits', group: 'zahlungen', title: 'Kautionen',
    text: 'Vereinbarte Kaution, Ein- und Auszahlungen und was heute bei Ihnen liegt, auch von ausgezogenen Mietern.',
    view: 'deposits', fits: needsTenancy,
  },
  {
    kind: 'report', id: 'rentIncreases', group: 'miete', title: 'Mieterhöhungen im Überblick',
    text: 'Je Mietverhältnis, ab wann eine Erhöhung möglich ist und wie viel die Kappungsgrenze erlaubt.',
    view: 'rentIncreases', fits: needsTenancy,
  },
  {
    kind: 'report', id: 'rentHistory', group: 'miete', title: 'Miete im Verlauf',
    text: 'Kaltmiete und Kaltmiete je m² je Wohnung am 1. Januar jedes Jahres und heute, mit letzter Änderung und Abstand je m².',
    view: 'rentHistory', fits: needsTenancy,
  },
  // #1148
  {
    kind: 'report', id: 'propertyReturn', group: 'rendite', title: 'Rendite und Geldfluss',
    text: 'Je Kalenderjahr die Mietrendite vor und nach Kosten und der Geldfluss: was nach Kosten und Raten übrig bleibt.',
    view: 'propertyReturn', fits: needsTenancy,
  },
  {
    kind: 'report', id: 'occupancy', group: 'belegung', title: 'Belegung',
    text: 'Welche Wohnung und welcher Stellplatz frei oder vermietet ist, an wen und seit oder ab wann, mit der Kaltmiete von heute.',
    view: 'occupancy', fits: needsUnit,
  },
  {
    kind: 'report', id: 'wasteReport', group: 'belegung', title: 'Müllmeldung',
    text: 'Personen je Wohnung und Monat, mit Summe je Eingang und für das Objekt, oder nur die Summen.',
    view: 'wasteReport', fits: needsUnit,
  },
  // #1108: Leerstand nach der Regel der Belegung, Schätzung der entgangenen Miete, Rückstand aus dem Mietkonto
  {
    kind: 'report', id: 'vacancy', group: 'belegung', title: 'Leerstand und Mietausfall',
    text: 'Freie Tage je Einheit im Kalenderjahr und die entgangene Kaltmiete als Schätzung.',
    view: 'vacancy', fits: needsUnit,
  },
  {
    kind: 'link', id: 'anlageV', group: 'steuer', title: 'Anlage V',
    text: 'Einnahmen, Werbungskosten und Überschuss des Objekts im Kalenderjahr, zum Übertragen in die Anlage V.',
    target: 'steuer',
  },
  // #1100: die Zahlen der Steuer über alle Kalenderjahre, keine eigene Rechnung
  {
    kind: 'report', id: 'surplus', group: 'steuer', title: 'Überschuss je Objekt über die Jahre',
    text: 'Einnahmen, Werbungskosten und Überschuss nach Anlage V je Kalenderjahr, mit Veränderung zum Vorjahr.',
    view: 'surplus',
  },
  { kind: 'report', id: 'costPerM2', group: 'kosten', title: 'Betriebskosten je m² im Verlauf', text: 'Je Abrechnungszeitraum die Kosten je Kostenart und je m², mit Veränderung zum Zeitraum davor.', view: 'costPerM2', fits: needsUnit },
]

// Der Ort der Ansicht, wie Navigation und Reiter ihn nennen: „Seite · Reiter“.
export function whereOf(entry: ReportLink): string {
  const { tab, view } = splitTarget(entry.target)
  return view === null ? tabLabel(tab) : `${tabLabel(tab)} · ${viewLabel(tab, view)}`
}

export type ReportTile<E> = { entry: E; reason: string | null }
export type ReportSection<E> = { id: ReportGroupId; title: string; tiles: ReportTile<E>[] }

// Die Abschnitte der Seite in der Reihenfolge der Fragen; eine Gruppe ohne Kachel fehlt.
export function reportSections<E extends ReportLink | ReportView<string>>(stock: ReportStock, entries: readonly E[]): ReportSection<E>[]
export function reportSections(stock: ReportStock): ReportSection<ReportEntry>[]
export function reportSections(stock: ReportStock, entries: readonly (ReportLink | ReportView<string>)[] = REPORTS): ReportSection<ReportLink | ReportView<string>>[] {
  return REPORT_GROUPS.flatMap((g) => {
    const tiles = entries.filter((e) => e.group === g.id).flatMap((entry) => {
      const fit = entry.fits?.(stock) ?? 'show'
      return fit === 'hide' ? [] : [{ entry, reason: fit === 'show' ? null : fit.reason }]
    })
    return tiles.length > 0 ? [{ id: g.id, title: g.title, tiles }] : []
  })
}
