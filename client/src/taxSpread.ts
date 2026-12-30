// Die Verteilung nach § 82b EStDV auf der Steuerseite (#262 PR 3, Entwurf
// docs/superpowers/specs/2026-10-30-erhaltungsaufwand-verteilen-design.md, E-5, E-8): die Spalte „verteilt“, der Satz an
// der Zeile, der Block der Zeilen 57 bis 72 und die Texte der Hinweise. Gerechnet ist alles auf dem Server (`taxReport`,
// `deductionPlan` in server/src/outflow.ts); hier wird nur zugeordnet und in Worte gefasst. Die Zeilennummern kommen nur
// aus `anlageVLines` (client/src/anlageV.ts): Für ein Jahr ohne gelesenen Vordruck und für ein Ursprungsjahr, das der
// Vordruck nicht mehr führt, steht keine Nummer da.
//
// § 82b Abs. 1 Satz 1 EStDV: Größere Aufwendungen für die Erhaltung von Gebäuden, die im Zeitpunkt der Leistung nicht zu
// einem Betriebsvermögen gehören und überwiegend Wohnzwecken dienen, kann der Steuerpflichtige abweichend von § 11 Abs. 2
// EStG auf zwei bis fünf Jahre gleichmäßig verteilen. Satz 2: überwiegend Wohnzwecken, wenn die Grundfläche der
// Wohnzwecken dienenden Räume mehr als die Hälfte der gesamten Nutzfläche beträgt. Sätze 3 und 4: Garagen. Abs. 3:
// Miteigentümer verteilen gleich.
import type { Property, PropertyKind, TaxExpenseItem, TaxReport, TaxSpread } from './types'
import { fmtDate, fmtEuro } from './api'
import { ARCHIVE_REASON_LABELS, archivedYear, saleContractSentence, soldYear, SPREAD_PASSED_ON, spreadEndYears } from '../../shared/archive.ts'
import { paidAfterGone } from '../../shared/spread.ts'
import { andList } from '../../shared/wording.ts'
import { anlageVLines } from './anlageV'

export const isSpreadItem = (x: TaxExpenseItem): boolean => x.spread !== undefined || x.spreadFrom !== undefined

// Die Spalte „verteilt“ nur, wenn eine Zeile etwas verschiebt; Zeilen, die sich aufheben (erstes Jahr einer Verteilung und
// Anteil einer anderen), brauchen sie trotzdem, sonst ergäbe die Zeile nicht Betrag = privat + unentgeltlich + verteilt +
// abziehbar.
export const showsDeferred = (report: Pick<TaxReport, 'expenses'>): boolean => report.expenses.items.some((x) => (x.deferredCents ?? 0) !== 0)

// Durchsicht S1: der verschobene Teil nach Vorzeichen. Plus ist im Jahr der Zahlung in Folgejahre verschoben, Minus ein
// Anteil aus einem Vorjahr, der in diesem Jahr abgezogen wird; als ein Saldo hieße ein Folgejahr „-3.333,33 € verschoben“.
export function deferredParts(report: Pick<TaxReport, 'expenses'>): { outCents: number; inCents: number } {
  const d = report.expenses.items.map((x) => x.deferredCents ?? 0)
  return { outCents: d.filter((c) => c > 0).reduce((a, c) => a + c, 0), inCents: -d.filter((c) => c < 0).reduce((a, c) => a + c, 0) }
}
// Nachtrag zur Durchsicht: In der Spalte „verteilt“ steht der Betrag mit Wort statt mit Vorzeichen, damit kein
// unerklärtes Minus dasteht (die Übersicht.csv behält das Vorzeichen, dort gilt die Zeilensumme).
export function deferredCellText(item: Pick<TaxExpenseItem, 'deferredCents' | 'spreadFrom'>): string {
  const d = item.deferredCents ?? 0
  if (d > 0) return `${fmtEuro(d)} in Folgejahre`
  if (d < 0) return `${fmtEuro(-d)} aus ${item.spreadFrom?.outflowYear ?? 'Vorjahren'}`
  return ''
}
export function deferredSumText(report: Pick<TaxReport, 'expenses'>): string {
  const { outCents, inCents } = deferredParts(report)
  return [outCents > 0 ? `${fmtEuro(outCents)} in Folgejahre` : '', inCents > 0 ? `${fmtEuro(inCents)} aus Vorjahren` : ''].filter((x) => x !== '').join(' · ')
}
export const DEFERRED_COLUMN_NOTE = 'Spalte „verteilt“ (§ 82b EStDV): im Jahr der Zahlung der Teil, der in Folgejahre geht; in einem Folgejahr der Anteil aus dem Jahr der Zahlung, der hier abgezogen wird.'

// Der Satz unter der Beschreibung einer Zeile.
export function spreadItemText(item: TaxExpenseItem): string | null {
  if (item.spread) {
    const years = item.spread.rates.map((r) => r.year)
    const head = `auf ${item.spread.years} Jahre verteilt (${years[0]} bis ${years[years.length - 1]})`
    if (item.spread.baseCents === 0) return `${head}: ohne Wirkung, nichts davon abziehbar`
    return `${head}: in diesem Jahr ${fmtEuro(item.spread.rates[0]?.cents ?? 0)}, in die Folgejahre ${fmtEuro(item.deferredCents ?? 0)}`
  }
  const f = item.spreadFrom
  if (!f) return null
  return `Anteil ${f.index} von ${f.of} aus ${f.outflowYear}, Grundlage ${fmtEuro(f.baseCents)} abziehbar; ${f.restAfterCents > 0 ? `danach noch ${fmtEuro(f.restAfterCents)}` : 'danach nichts mehr'}`
}

// ---------- Block „Auf bis zu 5 Jahre zu verteilende Erhaltungsaufwendungen“ (Zeilen 57 bis 72) ----------
//
// Gegliedert wie der Vordruck: die in diesem Jahr begonnenen Verteilungen (57 Gesamtaufwand und davon in diesem Jahr
// abzuziehen, 58 direkt zugeordnet, 59 verhältnismäßig mit Gesamtbetrag und abzugsfähigem Anteil, 60 Summe), dann je
// Ursprungsjahr die übernommenen Anteile (direkt, verhältnismäßig, Summe). Gesamtbetrag ist der Bruttoanteil des Jahres
// (`grossRateCents`), das Ergebnis die Rate von D (`rateCents`), beides vor der Kürzung bei verbilligter Vermietung; die
// steht wie jede andere bei den Zeilen 87/88.
export type SpreadBlockRow = {
  key: string
  kind: 'total' | 'item' | 'sum'
  line: number | null
  code?: number
  label: string
  // Gesamtbetrag (Zeile 57: Gesamtaufwand; verhältnismäßig: Bruttoanteil des Jahres); `null`, wo der Vordruck keinen fragt.
  grossCents: number | null
  percent: number | null
  cents: number
}
export type SpreadBlock = { sections: { key: string; title: string; rows: SpreadBlockRow[] }[]; thisYearCents: number; showsLines: boolean }

// Durchsicht K4/K5: Welche Zahl in welches Feld von Zeile 57 und 59 gehört, sagt die Anleitung nicht ausdrücklich.
export const SPREAD_BLOCK_READING = 'Die Belegung der Felder ist eine Auslegung: Gesamtaufwand und Gesamtbetrag sind der ganze Betrag bzw. sein Anteil an diesem Jahr, das Ergebnis der Anteil des abziehbaren Teils. Der abzugsfähige Anteil ist auf zwei Stellen abgerundet; der Vordruck fragt ganze Euro.'

const how = (direct: boolean): string => (direct ? 'direkt zugeordnet' : 'verhältnismäßig zugeordnet')

export function spreadBlock(report: Pick<TaxReport, 'year' | 'expenses'>): SpreadBlock | null {
  const all = report.expenses.spread
  if (!all) return null
  // Durchsicht S3: Eine Verteilung ohne abziehbaren Teil (D = 0) gehört nicht in die Zeilen 57 bis 72, auch nicht in den
  // Gesamtaufwand von Zeile 57; der Hinweis `spreadNothingDeductible` nennt sie. Übernommene Anteile von 0 gibt es nicht.
  const s = { ...all, started: all.started.filter((x) => x.baseCents > 0) }
  if (s.started.length + s.carried.length === 0) return null
  const year = report.year
  const m = anlageVLines(year)?.maintenance
  const sections: SpreadBlock['sections'] = []
  if (s.started.length > 0) {
    const l = m?.spread
    const sum = (f: (x: TaxSpread['started'][number]) => number) => s.started.reduce((a, x) => a + f(x), 0)
    sections.push({
      key: 'started', title: `In ${year} begonnen`,
      rows: [
        { key: 'started-total', kind: 'total', line: l?.total ?? null, label: `Gesamtaufwand ${year}, davon ${year} abzuziehen`, grossCents: sum((x) => x.amountCents), percent: null, cents: sum((x) => x.grossRateCents) },
        ...[...s.started.filter((x) => x.direct), ...s.started.filter((x) => !x.direct)].map((x): SpreadBlockRow => ({
          key: `started-${x.costItemId}`, kind: 'item', line: (x.direct ? l?.direct : l?.proportional) ?? null, label: `${x.description} (${how(x.direct)})`,
          grossCents: x.direct ? null : x.grossRateCents, percent: x.direct ? null : x.deductiblePercent, cents: x.rateCents,
        })),
        { key: 'started-sum', kind: 'sum', line: l?.sum.line ?? null, ...(l?.sum.code !== undefined ? { code: l.sum.code } : {}), label: `Summe der in ${year} begonnenen Verteilungen`, grossCents: null, percent: null, cents: sum((x) => x.rateCents) },
      ],
    })
  }
  const origins = [...new Set(s.carried.map((x) => x.outflowYear))].sort((a, b) => a - b)
  for (const y0 of origins) {
    const list = s.carried.filter((x) => x.outflowYear === y0)
    const l = m?.spreadFromPriorYears?.find((p) => p.fromYear === y0)
    sections.push({
      key: `from-${y0}`, title: `Anteile aus ${y0}`,
      rows: [
        ...[...list.filter((x) => x.direct), ...list.filter((x) => !x.direct)].map((x): SpreadBlockRow => ({
          key: `from-${y0}-${x.costItemId}`, kind: 'item', line: (x.direct ? l?.direct : l?.proportional) ?? null,
          label: `${x.description} (${x.rest ? 'Rest aus ' : ''}Anteil ${x.index} von ${x.of}, ${how(x.direct)})`,
          grossCents: x.direct ? null : x.grossRateCents, percent: x.direct ? null : x.deductiblePercent, cents: x.rateCents,
        })),
        { key: `from-${y0}-sum`, kind: 'sum', line: l?.sum.line ?? null, ...(l?.sum.code !== undefined ? { code: l.sum.code } : {}), label: `Summe der Anteile aus ${y0}`, grossCents: null, percent: null, cents: list.reduce((a, x) => a + x.rateCents, 0) },
      ],
    })
  }
  return { sections, thisYearCents: s.thisYearCents, showsLines: sections.some((x) => x.rows.some((r) => r.line !== null)) }
}

// ---------- Hinweise (E-8) ----------

const quoted = (d: string): string => `„${d || 'ohne Beschreibung'}“`

// `spreadConditions`: In diesem Jahr beginnt eine Verteilung. Eine Warnung, denn die Voraussetzungen kennt Mietfuchs nur
// zum Teil (Fläche und Eigennutzung, nicht Betriebsvermögen und die Nutzung jeder Fläche).
export function spreadConditionsText(report: Pick<TaxReport, 'year' | 'expenses'>, kind?: PropertyKind): { action: string; more: string } {
  const notAllocable = report.expenses.items.some((x) => x.spread !== undefined && x.category === 'Nicht umlagefähig')
  const where = kind === 'etw'
    ? ' Bei einer Eigentumswohnung misst Mietfuchs das an der Wohnung, nicht am ganzen Haus; Teileigentum wie ein Laden dient nicht Wohnzwecken (Auslegung).'
    : kind === 'sonstiges' ? ' Mietfuchs kennt die Nutzung der Flächen nicht; prüfen Sie den Anteil der Wohnräume selbst.' : ''
  return {
    action: 'Prüfen Sie die Voraussetzungen: Das Gebäude gehört zu Ihrem Privatvermögen und dient überwiegend Wohnzwecken, das heißt, die Wohnräume haben mehr als die Hälfte der gesamten Nutzfläche (§ 82b Abs. 1 Satz 1 und 2 EStDV).' + where +
      (notAllocable ? ' Verteilen lässt sich nur Erhaltungsaufwand; Verwaltungskosten und Zinsen, die ebenfalls unter „Nicht umlagefähig“ stehen, gehören nicht dazu.' : '') +
      ` Die Wahl gehört in die Erklärung dieses Jahres (${report.year}) und bindet die Folgejahre.`,
    more: 'Garagen, die zum Gebäude gehören, zählen ohne Rücksicht auf ihre tatsächliche Nutzung als Wohnräume, soweit in ihnen nicht mehr als ein Personenkraftwagen für jede Wohnung untergestellt werden kann; Räume für weitere Kraftwagen zählen nicht (§ 82b Abs. 1 Satz 3 und 4 EStDV). Eine Ferienwohnung für wechselnde Gäste dient nicht Wohnzwecken (BFH, Urteil vom 04.09.2000, IX R 75/99). Gehört das Gebäude mehreren Eigentümern, verteilen alle auf denselben Zeitraum (§ 82b Abs. 3 EStDV). Für ein Baudenkmal oder ein Gebäude im Sanierungsgebiet gelten eigene Vorschriften mit Bescheinigung (§§ 11a, 11b EStG), die Mietfuchs nicht rechnet.',
  }
}

// `spreadCarried`: Anteile aus Vorjahren. Die Grundlage D je Position, damit der Vermieter sie mit dem Bescheid des Jahres
// der Zahlung vergleicht; Mietfuchs friert abgegebene Jahre nicht ein (Entscheidung U-1).
export function spreadCarriedText(report: Pick<TaxReport, 'expenses'>): string {
  const list = report.expenses.spread?.carried ?? []
  const bases = list.map((x) => `${quoted(x.description)} aus ${x.outflowYear}: Grundlage ${fmtEuro(x.baseCents)}`).join('; ')
  return `Diese Anteile gehören in die Erklärung dieses Jahres; in einem späteren Jahr lässt sich ein vergessener Anteil nicht nachholen, und ist der Bescheid dieses Jahres bestandskräftig, ist er verloren. ${bases}. Weicht eine Grundlage von Ihrem Bescheid für das Jahr der Zahlung ab, etwa weil Sie seither eine Fläche berichtigt haben, gilt für die Erklärung der Wert des Bescheids.`
}

// Die Fundstellen dazu (Durchsicht S2). Das Urteil von 1977 ist nach H 21.1 EStH zitiert, nicht im Volltext gelesen.
export const SPREAD_CARRIED_MORE = 'Kein Anteil lässt sich in ein anderes Jahr übertragen: H 21.1 EStH (BFH, Urteil vom 26.10.1977, VIII R 111/74, BStBl 1978 II S. 367, zitiert nach den Hinweisen). An die einmal getroffene Wahl ist der Steuerpflichtige gebunden: BFH, Urteil vom 27.10.1992, IX R 152/89, Rn. 12 bis 14.'

// `spreadNothingDeductible`: D = 0, etwa direkt der selbstgenutzten Wohnung zugeordnet. Entschieden (Aufgabe aus der
// Durchsicht von PR 2): Die Folgejahre bekommen keine Zeile, denn es gibt nichts abzuziehen; die Verteilung steht nur im
// Jahr der Zahlung, und dieser Hinweis sagt es.
export function spreadNothingDeductibleText(report: Pick<TaxReport, 'expenses'>): string {
  const names = (report.expenses.spread?.started ?? []).filter((x) => x.baseCents === 0).map((x) => quoted(x.description)).join(', ')
  return `${names}: Nichts davon ist abziehbar, die Verteilung hat keine Wirkung, und in den Folgejahren steht nichts. Wählen Sie unter Kosten bei der Position „nicht verteilen“.`
}

// `spreadIgnored`: eine gespeicherte Wahl an einer Position, an der nicht verteilt werden kann (Ablage von Hand,
// wiederhergestellt). Das Formular zeigt dort kein Feld und schickt beim Speichern „nicht verteilen“.
export function spreadIgnoredText(report: Pick<TaxReport, 'spreadIgnored'>): string {
  const names = (report.spreadIgnored ?? []).map((x) => quoted(x.description)).join(', ')
  return `${names}: Für die Steuer ist eine Verteilung gespeichert, an dieser Position wird aber nicht verteilt; verteilen lässt sich nur „Nicht umlagefähig“ oder „Entnahme Erhaltungsrücklage“ mit einem Betrag über 0 €. Die Übersicht zählt den Betrag ganz im Jahr der Zahlung. Speichern Sie die Position unter Kosten einmal; dann entfällt die Angabe.`
}

// ---------- Vorzeitiges Ende (§ 82b Abs. 2 EStDV, #262 PR 4, E-7) ----------
//
// „Wird das Gebäude während des Verteilungszeitraums veräußert, ist der noch nicht berücksichtigte Teil des
// Erhaltungsaufwands im Jahr der Veräußerung als Werbungskosten abzusetzen. Das Gleiche gilt, wenn ein Gebäude in ein
// Betriebsvermögen eingebracht oder nicht mehr zur Einkunftserzielung genutzt wird.“ Das Jahr steht am Objekt
// (`Property.spreadRestYear`, Stammdaten) oder folgt aus dem Verkauf (`spreadEndYears`, #1521), gerechnet wird in `deductionPlan` (server/src/outflow.ts).
const REST_FIELD = '„Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr“'

// `spreadRest`: Im Jahr des Endes trägt der letzte Anteil den ganzen Rest.
// Woher das Jahr kommt: eingetragen, oder aus dem Verkauf (`spreadEndYears`, #1521). In `year` endet eine Verteilung; steht dieses Jahr
// nicht am Objekt, kommt es aus dem Verkauf, auch neben einem älteren eingetragenen.
export type SpreadProperty = Partial<Pick<Property, 'spreadRestYear' | 'archivedOn' | 'archiveReason' | 'saleContractOn'>>
const fromSale = (p: SpreadProperty | null | undefined, year: number): p is SpreadProperty & { archivedOn: string } => p != null && p.spreadRestYear !== year && soldYear(p) === year
const GIVEN_UP = `Wollten Sie schon vor dem Verkauf nicht mehr vermieten, gilt das Jahr, in dem Sie die Vermietung aufgegeben haben (§ 82b Abs. 2 Satz 2 EStDV); tragen Sie es in den Stammdaten beim Objekt ein (${REST_FIELD}).`
function saleSentence(p: SpreadProperty & { archivedOn: string }): string {
  const other = saleContractSentence(p.saleContractOn, p.archivedOn.slice(0, 4))
  const entered = p.spreadRestYear ?? null
  const kept = entered === null ? GIVEN_UP
    : entered > Number(p.archivedOn.slice(0, 4)) ? `Das beim Objekt eingetragene Jahr ${entered} liegt nach dem Verkauf und wirkt nicht. ${GIVEN_UP}`
      : `Das beim Objekt eingetragene Jahr ${entered} gilt weiter für alles, was bis dahin bezahlt war.`
  return `Das Jahr folgt aus dem Verkauf (Übergang am ${fmtDate(p.archivedOn)}).${other} ${kept}`
}
export function spreadRestText(report: Pick<TaxReport, 'year' | 'expenses'>, property?: SpreadProperty | null): string {
  const list = (report.expenses.spread?.carried ?? []).filter((x) => x.rest)
  const rests = list.map((x) => `${quoted(x.description)} aus ${x.outflowYear}: ${fmtEuro(x.rateCents)}`).join('; ')
  const source = fromSale(property, report.year) ? `. ${saleSentence(property)}` : ` (Stammdaten, Objekt: ${REST_FIELD}).`
  return `In ${report.year} endet die Verteilung vorzeitig${source} Abgezogen wird der ganze noch offene Rest: ${rests}. Er steht bei den Anteilen aus Vorjahren; danach folgt nichts mehr.`
}
// Die Fundstellen dazu, eingeklappt. Die Schenkung ist Auslegung (Lexikon `spread82b`, Hilfe am Feld).
export const SPREAD_REST_MORE = 'Der noch nicht abgezogene Teil ist im Jahr des Verkaufs, der Einlage in ein Betriebsvermögen oder des Endes der Vermietung abzuziehen (§ 82b Abs. 2 EStDV). Jahr des Verkaufs ist das Jahr, in dem Nutzen und Lasten übergehen, nicht das des Kaufvertrags (Frotscher/Geurts, EStG, § 11a Rz 44, zur gleich lautenden Vorschrift § 11a Abs. 2 Satz 1 EStG; zu § 82b EStDV selbst liegt keine Fundstelle vor). Wer die Vermietung schon vorher aufgegeben hat, zieht den Rest in jenem Jahr ab (BFH, Urteil vom 25.01.1994, IX R 139/92, BFH/NV 1995 S. 11, zitiert nach BFH, Urteil vom 29.03.1995, X R 81/92). Im Erbfall zieht ihn der Verstorbene im Todesjahr ab, die Erben führen die Verteilung nicht fort (BFH, Urteil vom 10.11.2020, IX R 31/19, BStBl 2021 II S. 474). Bei einer Schenkung ist das eine Auslegung: Wer geschenkt bekommt, führt die Verteilung nicht fort (FG Münster, Urteil vom 15.04.2016, 4 K 422/15 E, und BFH, Urteil vom 13.03.2018, IX R 22/17, beide zu einem Vorbehaltsnießbrauch); zum Abzug beim Schenker sagen beide nichts. R 21.1 Abs. 6 Sätze 2 und 3 EStR 2012, nach denen er fortführen durfte, sind durch das Urteil von 2020 überholt. Fragen Sie im Zweifel Ihren Steuerberater.'

// `spreadRestBeforeStart`: Das Ende liegt im Jahr der Zahlung; die Position wird nicht verteilt (E-7). Ein Ende davor
// wirkt auf die Position nicht (Durchsicht S2) und kommt hier nicht vor.
// Erst nach dem Jahr des Verkaufs oder der Übertragung bezahlt (`gone` in shared/spread.ts): alles in dieser Liste ist es dann.
export const paidAfterTransfer = (report: Pick<TaxReport, 'year'>, property?: SpreadProperty | null): property is SpreadProperty & { archivedOn: string } =>
  property != null && paidAfterGone(spreadEndYears(property), report.year)
export function spreadRestBeforeStartText(report: Pick<TaxReport, 'year' | 'spreadRestBeforeStart'>, property?: SpreadProperty | null): string {
  const names = (report.spreadRestBeforeStart ?? []).map((x) => quoted(x.description)).join(', ')
  if (paidAfterTransfer(report, property)) {
    const sale = property.archiveReason === 'verkauft'
    return `${names}: Erst nach ${sale ? 'dem Verkauf' : 'der Übertragung'} bezahlt (Übergang am ${fmtDate(property.archivedOn)}). Mietfuchs verteilt nicht und setzt den Betrag ganz ${report.year} an, denn § 82b Abs. 1 EStDV stellt auf die Nutzung bei der Zahlung ab (BFH, Urteil vom 29.03.1995, X R 81/92). Das ist ein Schluss daraus; zu genau dieser Lage liegt uns kein Urteil vor. Klären Sie mit Ihrem Steuerberater, ob der Betrag noch als nachträgliche Werbungskosten zählt.`
  }
  return `${names}: Die Verteilung endet im Jahr der Zahlung (${report.year}); die Position wird nicht verteilt und zählt ganz in ${report.year}. ${fromSale(property, report.year) ? saleSentence(property) : `Stimmt das Jahr nicht, berichtigen Sie es in den Stammdaten beim Objekt (${REST_FIELD}).`}`
}

// `spreadEndedBySale` (#1521): Der Verkauf liegt in einem früheren Jahr, und ohne ihn stünde hier noch ein Anteil. Ein ruhiger
// Satz, damit die fehlende Rate auffällt; der Tag des Übergangs trägt die Rechnung.
export function spreadEndedText(report: Pick<TaxReport, 'spreadEndedBySale'>, property?: SpreadProperty | null): string {
  const list = report.spreadEndedBySale ?? []
  const year = list[0]?.restYear
  const names = andList(list.map((x) => `${quoted(x.description)} aus ${x.outflowYear}`))
  const day = property?.archivedOn ? ` (Übergang am ${fmtDate(property.archivedOn)})` : ''
  return `${names}: Der Rest wurde ${year} abgezogen, im Jahr des Verkaufs${day}. Danach folgt kein Anteil mehr. Stimmt der Tag des Übergangs nicht, stellen Sie das Objekt in den Stammdaten wieder her und archivieren Sie es mit dem richtigen Tag.`
}

// `spreadAfterEnd` (#1521): Das Objekt ist archiviert, oder in diesem Jahr ist keine Wohnung mehr vermietet, und verteilter
// Erhaltungsaufwand läuft trotzdem weiter. Beim Verkauf kommt das nur mit einer erst danach bezahlten
// Rechnung vor, denn sonst rechnet Mietfuchs den Rest selbst ab. Ein Ende vor der Zahlung wirkt auf eine
// Position nicht (S2); dort hilft nur die Wahl an der Position. `null`, wenn nichts zu prüfen ist.
// `enter`: Es ist ein Jahr am Objekt einzutragen oder zu prüfen (Knopf „Hier eintragen“).
export const spreadAfterEndText = (...a: Parameters<typeof spreadAfterEnd>): string | null => spreadAfterEnd(...a)?.text ?? null
export function spreadAfterEnd(report: Pick<TaxReport, 'year' | 'expenses' | 'spreadWithoutRental'>, property: SpreadProperty | null): { text: string; enter: boolean } | null {
  const end = property ? archivedYear(property) : null
  const spread = report.expenses.spread
  const rows = [...(spread?.started ?? []).map((x) => ({ ...x, from: report.year })), ...(spread?.carried ?? []).filter((x) => !x.rest).map((x) => ({ ...x, from: x.outflowYear }))]
  const after = (x: { remainingCents: number }): boolean => end !== null && (report.year > end || (report.year === end && x.remainingCents > 0))
  const open = rows.filter((x) => x.baseCents > 0 && (after(x) || report.spreadWithoutRental === true))
  if (open.length === 0) return null
  const list = (xs: typeof open): string => andList(xs.map((x) => `${quoted(x.description)} aus ${x.from}`))
  // Erst nach dem Ende bezahlt: Das Jahr am Objekt wirkt darauf nicht.
  const late = open.filter((x) => end !== null && x.from > end)
  const before = open.filter((x) => !late.includes(x))
  const out: string[] = []
  const reason = property?.archiveReason ?? null
  if (end !== null && property?.archivedOn) out.push(`Das Objekt ist zum ${fmtDate(property.archivedOn)} archiviert${reason ? ` (${ARCHIVE_REASON_LABELS[reason]})` : ''}.`)
  if (report.spreadWithoutRental) out.push(`${report.year} ist keine Wohnung vermietet.`)
  const entered = property?.spreadRestYear ?? null
  // Ein eingetragenes Jahr vor der Zahlung wirkt auf eine Position nicht, kann aber eine ältere richtig beenden: Es gibt nur
  // ein Feld, und wer es überschriebe, zöge dort wieder Raten ab. Nach einem Verkauf kommt das nicht vor.
  const stuck = before.filter((x) => entered !== null && entered < x.from)
  const enter = stuck.length < before.length
  // Der ganze Rest steht nur im Jahr des Endes fest: der Anteil dieses Jahres und alles danach. Später ist er schon abgezogen.
  const selfText = (xs: typeof open): string => {
    const cut = report.expenses.gratuitousCents ? ', vor der Kürzung wegen verbilligter Vermietung' : ''
    if (end !== null && report.year > end) return `Er gehört in die Erklärung für ${end}. Haben Sie ihn dort abgezogen, setzen Sie die hier und in späteren Jahren angezeigten Anteile nicht mehr an.`
    const sums = andList(xs.map((x) => `${quoted(x.description)} ${fmtEuro(x.rateCents + x.remainingCents)}`))
    return `${end === report.year ? `für ${report.year}` : `endete die Vermietung ${report.year}, sind das`} ${sums} statt des Anteils${cut}. Die Anteile, die Mietfuchs in späteren Jahren noch zeigt, setzen Sie dann nicht mehr an.`
  }
  if (before.length > 0) {
    out.push(`Die Anteile laufen weiter: ${list(before)}.`)
    if (entered !== null) out.push(`Beim Objekt ist als Jahr des Endes ${entered} eingetragen.`)
    const ended = end !== null && report.year >= end
    out.push(ended && reason === 'uebertragen' ? SPREAD_PASSED_ON
      : `Vermieten Sie das Gebäude nicht mehr, ${enter && entered === null ? `tragen Sie das Jahr, in dem die Vermietung endete, in den Stammdaten beim Objekt ein (${REST_FIELD}); dort zieht Mietfuchs dann den Rest ab` : 'ist der Rest in dem Jahr abzuziehen, in dem die Vermietung endete'} (§ 82b Abs. 2 Satz 2 EStDV). Vermieten Sie weiter, ist nichts zu tun.`)
    const passed = ended && reason === 'uebertragen'
    if (stuck.length > 0) out.push(`Auf ${list(stuck)} wirkt ${entered} nicht, weil erst danach bezahlt wurde. Hat mit ${entered} eine ältere Verteilung geendet, lassen Sie das Jahr stehen und ziehen den Rest in Ihrer Erklärung selbst ab: ${selfText(stuck)} Sonst berichtigen Sie das Jahr in den Stammdaten beim Objekt (${REST_FIELD}).`)
    if (enter && (passed || entered !== null)) out.push(`${entered !== null ? 'Prüfen Sie das Jahr' : 'Tragen Sie das Jahr ein'}, in den Stammdaten beim Objekt (${REST_FIELD}).`)
  }
  if (late.length > 0) out.push(`Erst danach bezahlt: ${list(late)}. Darauf wirkt das Jahr am Objekt nicht. Ob Sie hier noch verteilen dürfen, klären Sie mit Ihrem Steuerberater; sonst wählen Sie unter Kosten bei der Position „nicht verteilen“.`)
  return { text: out.join(' '), enter }
}

// Im Hinweis `usageChangedInYear` (Durchsicht K2: kein eigener Hinweis): Die Vermietung einer Einheit endet, während eine
// Verteilung läuft, und das Ende am Objekt liegt nicht in diesem Jahr. Mietfuchs ändert die Anteile nicht (der private
// Teil steht im Jahr der Zahlung fest, E-3); ob das Ende nach Abs. 2 eintritt, entscheidet der Vermieter. Sonst `null`.
export function spreadUsageChangedText(report: Pick<TaxReport, 'usageLeftRentalUnits' | 'expenses'>): string | null {
  const units = report.usageLeftRentalUnits ?? []
  const spread = report.expenses.spread
  const runs = (spread?.started.length ?? 0) + (spread?.carried.length ?? 0) > 0
  if (units.length === 0 || !runs || (spread?.carried ?? []).some((x) => x.rest)) return null
  return `Die Vermietung von ${units.join(', ')} endet in diesem Jahr, und Erhaltungsaufwand ist nach § 82b EStDV verteilt. Mietfuchs rechnet die Anteile weiter wie gewählt. Vermieten Sie das Gebäude nicht mehr, ist der Rest in diesem Jahr abzuziehen (§ 82b Abs. 2 EStDV): Tragen Sie das Jahr in den Stammdaten beim Objekt ein (${REST_FIELD}). Vermieten Sie den übrigen Teil weiter, ist womöglich der Anteil dieser Wohnung in diesem Jahr ganz abzuziehen: Zur gleich lautenden Vorschrift § 11a EStG wird das vertreten (Frotscher/Geurts, EStG, § 11a Rz 44, 45), zu § 82b EStDV ist es nicht geklärt. Mietfuchs rechnet das nicht; fragen Sie Ihren Steuerberater.`
}
