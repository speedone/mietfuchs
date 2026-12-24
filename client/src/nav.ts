// Die Seiten der Oberfläche und ihre Navigation (#991, Schritt 5; Konzept 2026-12-16 Abschnitt 1): erst der Überblick,
// dann Abschnitte nach dem, was man tut: „Laufend“ (übers Jahr), „Jahresabschluss“ und „Haus & Verträge“,
// danach „Berichte“ für sich (#1128); Einstellungen und Hilfe stehen abgesetzt am Fuß (`foot`), denn sie sind keine Arbeitsphase. Was früher eigene Einträge
// waren (Kontoauszug, Kostenvergleich, Verlauf), sind Reiter ihrer Seite (`PAGE_VIEWS`). Eigene Datei, damit die
// Anleitungen der Hilfe (#164) ihre Sprünge gegen dieselben Kennungen prüfen können.

import type { GuidePage } from '../../shared/guides.ts'

export type Tab =
  | 'cockpit' | 'zaehler' | 'kosten' | 'mietkonto'
  | 'heizkosten' | 'abrechnung' | 'steuer' | 'berichte'
  | 'stammdaten' | 'unterlagen' | 'wartung' | 'eingang' | 'einstellungen' | 'hilfe'

// Die Liniensymbole der Navigation: Kennung hier, die Grafik in components/NavIcon.tsx (eigene Zeichnung, kein Paket).
export const NAV_ICONS = [
  'gauge', 'inbox', 'meter', 'receipt', 'wallet', 'flame', 'letter', 'calculator', 'chart', 'house', 'folder', 'wrench', 'gear', 'help',
  // Kein Eintrag der Navigation: der Knopf „Suchen …“ der globalen Suche (#1060) in Seitenleiste und Kopf am Handy
  'search',
] as const
export type NavIconName = (typeof NAV_ICONS)[number]

// `short` ist die Beschriftung in der unteren Leiste am Handy (#346, Schritt 9), wo fünf Einträge
// nebeneinander stehen; fehlt sie, gilt `label`.
export type NavItem = { id: Tab; label: string; icon: NavIconName; short?: string }
// `divider`: eine Gruppe ohne Überschrift mitten in der Liste, mit einer Linie abgesetzt (#1128, „Berichte“).
export type NavGroup = { section?: string; foot?: boolean; divider?: boolean; items: NavItem[] }
export const NAV: NavGroup[] = [
  { items: [{ id: 'cockpit', label: 'Cockpit', icon: 'gauge' }] },
  {
    section: 'Laufend',
    items: [
      // Der Eingang (#802, Entwurf 2026-12-05 Abschnitte 4 und 8, vorher Seite „Belege“ mit den Ansichten Eingang und
      // Ordner): eine Ablage für jede Datei, Rechnung oder Dokument, und die Arbeitsliste. Den Ordner der Belege zeigen
      // die Unterlagen in der Ansicht „Nach Kostenart“. Am Handy heißt er in der unteren Leiste ebenso (Bedienprüfung #991: zwei Namen für eine Seite).
      { id: 'eingang', label: 'Eingang', icon: 'inbox' },
      { id: 'zaehler', label: 'Zähler', icon: 'meter' },
      // Mit den Reitern Positionen, Überblick & Vorjahr (#991, Schritt 4, vorher die Seite „Kostenvergleich“) und Kosten je
      // Wohnung (#1010, vorher eine Karte im Überblick).
      { id: 'kosten', label: 'Kosten', icon: 'receipt' },
      // Mit den Reitern Zahlungen, Kontoauszug (#188, vorher eine eigene Seite) und Kautionen (#991, Schritt 4).
      { id: 'mietkonto', label: 'Mietkonto', icon: 'wallet' },
    ],
  },
  {
    section: 'Jahresabschluss',
    items: [
      // Heizung PR 6 (Entwurf 11.4): erst ab einer Heizanlage sichtbar, siehe `navFor`.
      { id: 'heizkosten', label: 'Heizkosten', icon: 'flame' },
      { id: 'abrechnung', label: 'Abrechnung', icon: 'letter' },
      { id: 'steuer', label: 'Steuer (Anlage V)', icon: 'calculator' },
    ],
  },
  {
    section: 'Haus & Verträge',
    items: [
      { id: 'stammdaten', label: 'Stammdaten', icon: 'house' },
      // Die Unterlagen (#802, Entwurf 2026-12-05 Abschnitt 4): Baum je Objekt, Wohnung und Mietverhältnis mit eigenen
      // Ordnern, Suche, Sichten und ZIP; vorher die Seite „Dokumente“ (Sprungziel `dokumente` leitet weiter). Kein
      // zweiter Belegeingang.
      { id: 'unterlagen', label: 'Unterlagen', icon: 'folder' },
      // Ausstattung und, ab PR 4, Prüfungen und Termine (#801).
      { id: 'wartung', label: 'Ausstattung & Wartung', icon: 'wrench' },
    ],
  },
  // Die Berichte (#1099, bis #1128 „Auswertungen“ im Jahresabschluss): der Ort für alles, was man nur liest, druckt oder
  // exportiert. Für sich nach den Arbeitsphasen, denn Belegung, Müllmeldung und Leerstand braucht man das ganze Jahr,
  // nicht nur zum Abschluss; die Seite ändert nichts.
  { divider: true, items: [{ id: 'berichte', label: 'Berichte', icon: 'chart' }] },
  {
    foot: true,
    items: [
      // Mit dem Reiter „Verlauf“ (#991, Schritt 2, vorher ein eigener Eintrag).
      { id: 'einstellungen', label: 'Einstellungen', icon: 'gear' },
      { id: 'hilfe', label: 'Hilfe & Begriffe', icon: 'help' },
    ],
  },
]

// Die beiden Ansichten über die Belege (#490): der Eingang (eigene Seite) und der Ordner, seit #802 die Ansicht „Nach
// Kostenart“ der Unterlagen. Ein Sprung in den Ordner heißt `unterlagen:ordner`.
export type BelegeView = 'eingang' | 'ordner'

// Reiter einer Seite, in die ein Sprung führen kann (#991): Kennung und Beschriftung. Ein Ziel heißt `seite:reiter`.
// `unterlagen:ordner` ist kein Reiter, sondern die Ansicht „Nach Kostenart“; App.tsx führt sie eigens. Die Beschriftungen
// stehen hier und nicht bei der Seite, weil scripts/browser-check.mjs diese Datei unmittelbar mit Node lädt: nav.ts
// importiert zur Laufzeit nichts aus dem Client (maintenanceView.ts übernimmt die Reiter der Wartung von hier).
export const PAGE_VIEWS = {
  wartung: { anstehend: 'Anstehend', geraete: 'Geräte', erledigt: 'Erledigt & Schäden', dienstleister: 'Dienstleister' },
  unterlagen: { ordner: 'Nach Kostenart' },
  // Mietkonto und Kosten in Reitern (#991, Schritt 4); vorher die Seiten „Kontoauszug“ und „Kostenvergleich“.
  mietkonto: { zahlungen: 'Zahlungen', kontoauszug: 'Kontoauszug', kautionen: 'Kautionen' },
  // #1010: „vergleich“ hieß „Vergleich zum Vorjahr“ und trug auch „Kosten je Wohnung“; die Kennung bleibt für gemerkte
  // Wahl und Sprünge.
  kosten: { positionen: 'Positionen', vergleich: 'Überblick & Vorjahr' },
  // Die Berichte mit eigenem Baustein (#1128, Schritt 2): je einer eine Ansicht der Seite, Kennung wie `ReportViewId`
  // (reports.ts), Beschriftung wie der Titel der Kachel (reports.test.ts prüft beides).
  berichte: {
    surplus: 'Überschuss je Objekt über die Jahre', costPerM2: 'Betriebskosten je m² im Verlauf', rentHistory: 'Miete im Verlauf',
    vacancy: 'Leerstand und Mietausfall', resultHistory: 'Ergebnisse der Abrechnungen über die Jahre', maintenance: 'Instandhaltung je Objekt',
    // #1128, Schritt 3: vorher ein Reiter der Kosten bzw. Fenster in Abrechnung und Stammdaten
    costsByUnit: 'Kosten je Wohnung', tenantResults: 'Ergebnis je Mieter', occupancy: 'Belegung', wasteReport: 'Müllmeldung',
    // #1145: vorher nur Links auf die Arbeitsseiten
    costsOverview: 'Kosten im Überblick und zum Vorjahr', settlementClaims: 'Nachzahlungen und Guthaben je Jahr', rentIncreases: 'Mieterhöhungen im Überblick',
    deposits: 'Kautionen',
    // #1146
    openItems: 'Offene Posten', rentIncome: 'Mieteinnahmen', comparison: 'Objektvergleich',
    // #1147
    consumption: 'Verbrauch je Wohnung',
    // #1262
    meters: 'Zähler',
    // #1148
    propertyReturn: 'Rendite und Geldfluss',
    // #1144: kein eigener Bericht mehr, öffnet „Ergebnis je Mieter“ mit allen Objekten (Knopf unter „Mehr“ der Abrechnung)
    tenantResultsAll: 'Ergebnis aller Objekte',
  },
  // Die Stammdaten in Reitern (#991, Schritt 3)
  stammdaten: { objekt: 'Objekt', wohnungen: 'Wohnungen', mietverhaeltnisse: 'Mietverhältnisse', heizung: 'Heizung' },
  // Die Einstellungen in Reitern (#991, Schritt 2); der Verlauf (#318) ist seitdem einer davon, kein Eintrag der Navigation.
  einstellungen: {
    briefe: 'Vermieter & Briefe', ki: 'KI-Belegauswertung', daten: 'Daten & Sicherung', verlauf: 'Verlauf',
    zugang: 'Zugang & Geräte', ueber: 'Über Mietfuchs',
  },
} as const satisfies Partial<Record<Tab, Readonly<Record<string, string>>>>
type ViewPage = keyof typeof PAGE_VIEWS
export type NavTarget = Tab | { [P in ViewPage]: `${P}:${keyof (typeof PAGE_VIEWS)[P] & string}` }[ViewPage]

// Frühere Kennungen, die noch in einem Sprung stehen können (gemerkte Anleitung, alter Tab): die Seite „Dokumente“,
// die Seite „Belege“ mit ihren Ansichten (#802) und die Seiten „Verlauf“, „Kontoauszug“ und „Kostenvergleich“ (seit #991
// Reiter von Einstellungen, Mietkonto und Kosten).
export const RENAMED: Readonly<Record<string, NavTarget>> = {
  dokumente: 'unterlagen', belege: 'eingang', 'belege:eingang': 'eingang', 'belege:ordner': 'unterlagen:ordner',
  verlauf: 'einstellungen:verlauf', kontoauszug: 'mietkonto:kontoauszug', uebersicht: 'kosten:vergleich',
  // #1128: die frühere Seite „Auswertungen“
  auswertungen: 'berichte',
  // #1128, Schritt 3: der frühere dritte Reiter der Kosten (#1010), jetzt ein Bericht
  'kosten:wohnungen': 'berichte:costsByUnit',
}

const viewsOf = (tab: string): Readonly<Record<string, string>> | undefined =>
  Object.hasOwn(PAGE_VIEWS, tab) ? PAGE_VIEWS[tab as ViewPage] : undefined

// Ein Ziel ist eine Seite der Navigation, wo sie Reiter hat auch mit einem davon. Ungültiges wirft: Ein Tippfehler fiele
// sonst still auf die falsche Seite (Durchsicht S4).
export function splitTarget(target: NavTarget | string): { tab: Tab; view: string | null } {
  const [raw = '', view, ...rest] = (RENAMED[target] ?? target).split(':')
  const known = NAV.some((g) => g.items.some((i) => i.id === raw))
  const views = viewsOf(raw)
  if (!known || rest.length > 0 || (view !== undefined && !(views && Object.hasOwn(views, view)))) {
    throw new Error(`Unbekanntes Ziel: ${target}`)
  }
  return { tab: raw as Tab, view: view ?? null }
}

// Die Beschriftung eines Reiters, wie sie über der Seite steht.
export function viewLabel(tab: Tab, view: string): string {
  const views = viewsOf(tab)
  if (!views || !Object.hasOwn(views, view)) throw new Error(`Unbekannter Reiter: ${tab}:${view}`)
  return views[view] ?? view
}

// Jede Seite einer Anleitung ist eine Seite der Navigation; sonst übersetzt diese Zeile nicht.
const guidePageAsTab = (p: GuidePage): Tab => p

// Die Beschriftung einer Seite, wie sie in der Navigation steht.
export function pageLabel(p: GuidePage): string {
  return tabLabel(guidePageAsTab(p))
}

// Wohin der Knopf eines Schritts der Anleitung führt (#991): die Seite, mit Reiter `seite:reiter`; ohne Seite nirgends.
// Ein Reiter, den die Seite nicht hat, wirft wie jedes ungültige Ziel (Wächter S36 prüft alle Anleitungen).
export function guideStepTarget(s: { page?: GuidePage; view?: string }): NavTarget | null {
  if (!s.page) return null
  if (s.view === undefined) return s.page
  const target = `${s.page}:${s.view}`
  splitTarget(target)
  return target as NavTarget
}

// Die Beschriftung des Knopfs: Seite, mit Reiter „Seite · Reiter“.
export function guideStepLabel(s: { page?: GuidePage; view?: string }): string {
  if (!s.page) return ''
  return s.view === undefined ? pageLabel(s.page) : `${pageLabel(s.page)} · ${viewLabel(guidePageAsTab(s.page), s.view)}`
}

// Die Seite Heizkosten gibt es erst ab einer Heizanlage (Entwurf 11.1, 11.4): Wer keine hat, sieht
// keine neue Seite.
export function navFor(hasHeatingPlant: boolean): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.id !== 'heizkosten' || hasHeatingPlant) }))
}

// Die untere Leiste am Handy (#346, Schritt 9): die Wege, die man vor Ort mit dem Handy geht
// (Zähler ablesen, Beleg fotografieren), dazu „Mehr“ für das Menüblatt. Die Einträge kommen aus NAV,
// damit es keine zweite Liste gibt; ein Wächter in uiRules.test.ts verbietet sie anderswo.
export const BOTTOM_TABS: readonly Tab[] = ['cockpit', 'eingang', 'kosten', 'mietkonto']

export function bottomNav(): NavItem[] {
  const items = NAV.flatMap((g) => g.items)
  return BOTTOM_TABS.map((id) => {
    const item = items.find((i) => i.id === id)
    if (!item) throw new Error(`${id} fehlt in NAV`)
    return item
  })
}

// Die Beschriftung einer Seite, wie sie im Kopf am Handy steht.
export function tabLabel(tab: Tab): string {
  return NAV.flatMap((g) => g.items).find((i) => i.id === tab)?.label ?? tab
}
