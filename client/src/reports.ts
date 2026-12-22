// Die Seite „Berichte“ (#1099, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md; bis #1128 „Auswertungen“): ein Wegweiser zu
// den Ansichten, die verstreut auf Kosten, Abrechnung, Mietkonto, Stammdaten, Steuer und Cockpit liegen, nach Fragen
// geordnet. Die Seite rechnet nichts; jede Kachel springt in die vorhandene Ansicht (Seite, Reiter oder Fenster), die
// bleibt, wo sie ist. Ohne DOM prüfbar (reports.test.ts).
//
// **Ein Verzeichnis, das wächst** (#1100, #1101): Ein neuer Bericht ist ein Eintrag der Art `report` in `REPORTS`, seine
// Kennung kommt in `ReportViewId`, sein Baustein in `REPORT_VIEWS` (reportViews.tsx). Ohne Gruppe steht er unter „Neue
// Berichte“, mit Gruppe unter seiner Frage. Sonst ändert sich nichts.
import { splitTarget, tabLabel, viewLabel, type NavTarget } from './nav'
import { drawerTarget, RENT_ARREARS_TARGET, SETTLEMENT_CLAIMS_TARGET } from './jumpTargets'
import type { JumpTarget } from './focus'

// Was die Seite vom Bestand weiß: nicht archivierte Objekte, Wohnungen und Mietverhältnisse des gewählten Objekts.
export type ReportStock = { activeProperties: number; units: number; tenancies: number }

export type ReportGroupId = 'kosten' | 'abrechnung' | 'zahlungen' | 'miete' | 'belegung' | 'steuer' | 'neu'
export const REPORT_GROUPS: readonly { id: ReportGroupId; title: string }[] = [
  { id: 'kosten', title: 'Was kostet mein Haus?' },
  { id: 'abrechnung', title: 'Was ergibt die Abrechnung?' },
  { id: 'zahlungen', title: 'Zahlen die Mieter?' },
  { id: 'miete', title: 'Wo ist Luft bei der Miete?' },
  { id: 'belegung', title: 'Wie ist belegt?' },
  { id: 'steuer', title: 'Steuer' },
  // Platz für neue Berichte (#1100 Überschuss je Objekt, #1101 Betriebskosten je m²); ohne Eintrag unsichtbar
  { id: 'neu', title: 'Neue Berichte' },
]

// Ob die Ansicht zum Bestand passt: zeigen, weglassen (sie ergäbe nichts, etwa „alle Objekte“ bei einem) oder mit Grund
// statt Knopf (es fehlt eine Voraussetzung, die man anlegen kann).
export type ReportFit = 'show' | 'hide' | { reason: string }

type ReportBase = {
  id: string
  group: ReportGroupId
  title: string
  // Ein Satz, höchstens 140 Zeichen (S37)
  text: string
  fits?: (stock: ReportStock) => ReportFit
}
// Ein Sprung in eine vorhandene Ansicht. `where` nur, wenn sich der Ort nicht aus dem Ziel ergibt (Cockpit „Alle Objekte“).
export type ReportLink = ReportBase & { kind: 'link'; target: NavTarget; focus?: JumpTarget; where?: string }
// Die Kennungen der Berichte mit eigenem Baustein, je eine mit Baustein in REPORT_VIEWS (reportViews.tsx).
export type ReportViewId = 'surplus' | 'costPerM2' | 'rentHistory' | 'vacancy' | 'resultHistory' | 'maintenance'
// Ein Bericht mit eigenem Baustein (reportViews.tsx), geöffnet aus ihrer Kachel.
export type ReportView<V extends string = ReportViewId> = ReportBase & { kind: 'report'; view: V }
export type ReportEntry = ReportLink | ReportView

const NO_UNIT = 'Erst mit einer Wohnung in den Stammdaten.'
const NO_TENANCY = 'Erst mit einem Mietverhältnis.'
const needsUnit = (s: ReportStock): ReportFit => (s.units > 0 ? 'show' : { reason: NO_UNIT })
const needsTenancy = (s: ReportStock): ReportFit => (s.tenancies > 0 ? 'show' : { reason: NO_TENANCY })
// „Alle Objekte“ erst ab zwei nicht archivierten, wie die Fenster und das Cockpit selbst
const needsMany = (s: ReportStock): ReportFit => (s.activeProperties >= 2 ? 'show' : 'hide')

export const REPORTS: readonly ReportEntry[] = [
  {
    kind: 'link', id: 'costsOverview', group: 'kosten', title: 'Kosten im Überblick und zum Vorjahr',
    text: 'Die Kosten des Zeitraums nach Kostenart, daneben das Vorjahr und was sich geändert hat.',
    target: 'kosten:vergleich',
  },
  {
    kind: 'link', id: 'costsByUnit', group: 'kosten', title: 'Kosten je Wohnung',
    text: 'Betriebskosten und Erhaltung je Wohnung im Kalenderjahr, als Diagramm und Tabelle.',
    target: 'kosten:wohnungen', fits: needsUnit,
  },
  {
    kind: 'report', id: 'maintenance', group: 'kosten', title: 'Instandhaltung je Objekt',
    text: 'Nicht umlagefähige Kosten (auch Verwaltung) je Jahr und Wohnung, Mittel je m² als Obergrenze; Wartung in Betriebskosten ohne Betrag.',
    view: 'maintenance', fits: needsUnit,
  },
  {
    kind: 'link', id: 'tenantResults', group: 'abrechnung', title: 'Ergebnis je Mieter',
    text: 'Nachzahlung oder Guthaben und neue Vorauszahlung jedes Mieters im gewählten Zeitraum, zum Ansehen und Drucken.',
    target: 'abrechnung', focus: drawerTarget('tenantOverview'), fits: needsTenancy,
  },
  {
    kind: 'link', id: 'tenantResultsAll', group: 'abrechnung', title: 'Ergebnis aller Objekte',
    text: 'Nachzahlungen, Guthaben und neue Vorauszahlungen der Mieter aller Objekte auf einem Blatt.',
    target: 'abrechnung', focus: drawerTarget('tenantOverviewAll'), fits: needsMany,
  },
  {
    // #1109: neben „Nachzahlungen und Guthaben aus Abrechnungen“ (offene Posten im Mietkonto) die Ergebnisse selbst über die Jahre
    kind: 'report', id: 'resultHistory', group: 'abrechnung', title: 'Ergebnisse der Abrechnungen über die Jahre',
    text: 'Nachzahlung oder Guthaben jedes Mieters in allen Abrechnungszeiträumen, Betriebs- und Heizkosten getrennt, mit Summe je Zeitraum.',
    view: 'resultHistory', fits: needsTenancy,
  },
  {
    kind: 'link', id: 'rentArrears', group: 'zahlungen', title: 'Mietrückstände',
    text: 'Was heute fällig und noch offen ist, je Mieter über alle Objekte.',
    target: 'cockpit', focus: RENT_ARREARS_TARGET, where: 'Cockpit · Alle Objekte', fits: needsMany,
  },
  {
    kind: 'link', id: 'payments', group: 'zahlungen', title: 'Zahlungen je Monat',
    text: 'Soll und gezahlte Miete je Mieter und Monat im Kalenderjahr, mit offenen Rückständen.',
    target: 'mietkonto:zahlungen', fits: needsTenancy,
  },
  {
    kind: 'link', id: 'settlementClaims', group: 'zahlungen', title: 'Nachzahlungen und Guthaben aus Abrechnungen',
    text: 'Was aus den abgeschlossenen Abrechnungen im gewählten Kalenderjahr noch offen ist: Nachzahlungen und Guthaben je Mieter.',
    target: 'mietkonto:zahlungen', focus: SETTLEMENT_CLAIMS_TARGET, fits: needsTenancy,
  },
  {
    kind: 'link', id: 'deposits', group: 'zahlungen', title: 'Kautionen',
    text: 'Alle Kautionen mit Ein- und Auszahlungen und dem Stand heute.',
    target: 'mietkonto:kautionen', fits: needsTenancy,
  },
  {
    kind: 'link', id: 'rentIncreases', group: 'miete', title: 'Mieterhöhungen im Überblick',
    text: 'Je Mietverhältnis, ab wann eine Erhöhung möglich ist und wie viel die Kappungsgrenze erlaubt.',
    target: 'stammdaten:mietverhaeltnisse', focus: drawerTarget('rentIncreaseOverview'), fits: needsTenancy,
  },
  {
    kind: 'report', id: 'rentHistory', group: 'miete', title: 'Miete im Verlauf',
    text: 'Kaltmiete und Kaltmiete je m² je Wohnung am 1. Januar jedes Jahres und heute, mit letzter Änderung und Abstand je m².',
    view: 'rentHistory', fits: needsTenancy,
  },
  {
    kind: 'link', id: 'occupancy', group: 'belegung', title: 'Belegung',
    text: 'Welche Wohnungen frei oder vermietet sind und ab wann, je Wohnung die Mieter mit Zeitraum und Kaltmiete.',
    target: 'stammdaten:wohnungen', focus: drawerTarget('occupancy'), fits: needsUnit,
  },
  {
    kind: 'link', id: 'wasteReport', group: 'belegung', title: 'Müllmeldung',
    text: 'Personen je Wohnung und Monat, mit Summe je Eingang und für das Objekt.',
    target: 'stammdaten:wohnungen', focus: drawerTarget('wasteReport'), fits: needsUnit,
  },
  // #1108: Leerstand nach der Regel der Belegung, Schätzung der entgangenen Miete, Rückstand aus dem Mietkonto
  {
    kind: 'report', id: 'vacancy', group: 'belegung', title: 'Leerstand und Mietausfall',
    text: 'Freie Tage je Einheit im Kalenderjahr, entgangene Kaltmiete als Schätzung und Mietrückstand laut Mietkonto.',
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
  if (entry.where) return entry.where
  const { tab, view } = splitTarget(entry.target)
  return view === null ? tabLabel(tab) : `${tabLabel(tab)} · ${viewLabel(tab, view)}`
}

export type ReportTile<E> = { entry: E; reason: string | null }
export type ReportSection<E> = { id: ReportGroupId; title: string; tiles: ReportTile<E>[] }

// Die Abschnitte der Seite in der Reihenfolge der Fragen; was nicht passt, fehlt, eine Gruppe ohne Kachel ebenso.
export function reportSections<E extends ReportLink | ReportView<string>>(stock: ReportStock, entries: readonly E[]): ReportSection<E>[]
export function reportSections(stock: ReportStock): ReportSection<ReportEntry>[]
export function reportSections(stock: ReportStock, entries: readonly (ReportLink | ReportView<string>)[] = REPORTS): ReportSection<ReportLink | ReportView<string>>[] {
  return REPORT_GROUPS.flatMap((g) => {
    const tiles = entries.filter((e) => e.group === g.id).flatMap((entry) => {
      const fit = entry.fits?.(stock) ?? 'show'
      if (fit === 'hide') return []
      return [{ entry, reason: fit === 'show' ? null : fit.reason }]
    })
    return tiles.length > 0 ? [{ id: g.id, title: g.title, tiles }] : []
  })
}
