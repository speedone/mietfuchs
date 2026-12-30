// Objekte archivieren (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitt 15;
// Rechtsgrundlagen docs/superpowers/specs/2026-12-05-archivieren-rechtsgrundlagen.md). Regeln für Server und Oberfläche,
// ohne Uhr und Datenzugriff.
//
// **Harte Regel**: Alles mit Jahr oder Frist (Steuer, Steuer-ZIP, Abrechnung, Mietkonto, Fristen abgelaufener Zeiträume)
// richtet sich nach den Daten, nie nach dem Schalter. `archivedOn` wirkt auf Auswahllisten und auf Erinnerungen, die
// nach dem Übergang fällig sind (`endsWithTransfer`). **Eine Ausnahme** (#1161): Bei „verkauft“ und „übertragen“ endet das
// Mietkonto mit dem Übergang, an genau einer Stelle (`rentTransferMonth`, gelesen von `snapshotFor`). **Eine zweite**
// (#1521): Bei „verkauft“ endet die Verteilung von Erhaltungsaufwand im Jahr des Übergangs (`spreadEndYears`, gelesen von
// `taxReportFor`). Abrechnung und Steuer lesen die Felder nie selbst (Wächter archive-invariant.test.ts).
//
// **`archivedOn` ist der Übergang von Nutzen und Lasten, nicht der Wechsel des Vermieters**: Der Erwerber tritt erst mit
// dem Eigentum ein, also mit der Eintragung im Grundbuch (§ 566 Abs. 1 mit § 873 Abs. 1 BGB, Rechtsgrundlagen 1). Kein
// Text sagt etwas anderes.
import type { ArchiveReason, Property } from './types.ts'
import { FIRST_YEAR, rentDueOn } from './rentDue.ts'
import { estgPrivateSaleYears } from './law/estg.ts'
import { practicePrivateSaleMarginMonths } from './law/practice.ts'
import { germanDate, valueAt } from './law/register.ts'
import { dayAfter } from './time/day.ts'
import { addMonths, monthNumber, shiftMonths } from './time/month.ts'
import { euro } from './costItem.ts'
import { monthSpanText } from './heatingPeriod.ts'
import { andList } from './wording.ts'

export const ARCHIVE_REASON_LABELS: Readonly<Record<ArchiveReason, string>> = {
  verkauft: 'verkauft',
  uebertragen: 'übertragen (Schenkung, Erbe)',
  selbstgenutzt: 'selbst genutzt',
  sonstiges: 'sonstiges',
}

// Ein anderer tritt in die Mietverhältnisse ein, mit seiner Eintragung im Grundbuch (§ 566 Abs. 1 BGB): beim Verkauf und
// bei einer Übertragung durch Vertrag (Schenkung, auch vorweggenommene Erbfolge, Vermächtnis oder Erbauseinandersetzung).
// Der Erbfall selbst (§ 1922 BGB) geht ohne Eintragung über, archiviert aber kaum der Erblasser. Nicht bei Eigennutzung
// oder Sonstigem.
export const passesToAcquirer = (reason: ArchiveReason | null | undefined): boolean => reason === 'verkauft' || reason === 'uebertragen'

// Ab welchem Monat ('JJJJ-MM') die Mieten eines verkauften oder übertragenen Objekts dem Erwerber gebühren (#1161); `null`
// ohne Übergang und bei jedem anderen oder fehlenden Grund (dann bleibt der Vermieter derselbe, bzw. Mietfuchs weiß es
// nicht). Ganze Monate: Der Monat des Übergangs bleibt beim bisherigen Vermieter, wenn die Miete am Tag des Übergangs nach
// dem Gesetz schon fällig war (dritter Werktag, § 556b Abs. 1 BGB), denn eine vorher fällige Miete schuldet der Mieter ihm
// (BGH VIII ZR 168/03 unter II 1). Sonst gehört er dem Erwerber; so ergeben der 30.06. und der 01.07. dasselbe. Der
// Ausgleich nach Tagen (§ 101 Nr. 2 BGB) läuft zwischen Veräußerer und Erwerber, nicht über den Mieter. Hintergrund:
// docs/entwicklung/mietkonto.md, „Verkauftes Objekt“.
export function rentTransferMonth(p: Partial<Pick<Property, 'archivedOn' | 'archiveReason' | 'state'>>): string | null {
  const day = p.archivedOn
  if (typeof day !== 'string' || day === '' || !passesToAcquirer(p.archiveReason)) return null
  const month = day.slice(0, 7)
  // Vor den bekannten Feiertagen: der dritte Tag des Monats.
  const dueOn = Number(day.slice(0, 4)) < FIRST_YEAR ? `${month}-03` : rentDueOn({ start: `${FIRST_YEAR}-01-01`, end: null, rentDue: 'startWorkday' }, month, p.state ?? null)
  if (day < dueOn) return month
  return addMonths(month, 1)
}

// In welchem Jahr der Rest verteilten Erhaltungsaufwands auf einmal abgezogen wird (§ 82b Abs. 2 EStDV, #1521); leer ohne
// Ende. Es gilt das frühere von eingetragenem Jahr (`spreadRestYear`) und Verkauf, das nicht vor der Zahlung liegt
// (`spreadEndFor`, je Position). Von selbst folgt es allein aus dem Verkauf (Satz 1), denn nur dort steht das Ende fest: „übertragen“ ist bei der
// Schenkung eine Auslegung, und nach „selbst genutzt“ und „sonstiges“ kann noch vermietet sein (Satz 2). Dort fragt die Steuerseite nach (`spreadAfterEndText`). Das Jahr ist das des Übergangs von
// Nutzen und Lasten, nicht das des Kaufvertrags: so Frotscher/Geurts, EStG, § 11a Rz 44, ein Kommentar zur Parallelnorm § 11a Abs. 2
// Satz 1 EStG mit demselben Wortlaut; zu § 82b EStDV selbst liegt keine Fundstelle vor. Wer schon vor dem Verkauf nicht mehr
// vermieten wollte, trägt das Jahr der Aufgabe ein (Satz 2; BFH, 25.01.1994, IX R 139/92, zitiert nach X R 81/92).
export type SpreadEnd = Partial<Pick<Property, 'spreadRestYear' | 'archivedOn' | 'archiveReason'>>
export const archivedYear = (p: Pick<SpreadEnd, 'archivedOn'>): number | null =>
  (typeof p.archivedOn === 'string' && /^\d{4}-/.test(p.archivedOn) ? Number(p.archivedOn.slice(0, 4)) : null)
export const soldYear = (p: SpreadEnd): number | null => (p.archiveReason === 'verkauft' ? archivedYear(p) : null)
export const spreadEndYears = (p: SpreadEnd): { years: number[]; gone: number | null } =>
  ({ years: [p.spreadRestYear ?? null, soldYear(p)].filter((y) => y !== null), gone: passesToAcquirer(p.archiveReason) ? archivedYear(p) : null })

export const isArchived = (p: Pick<Property, 'archivedOn'>): boolean => typeof p.archivedOn === 'string' && p.archivedOn !== ''

// Eine Erinnerung oder Pflicht, die nach dem Übergang fällig ist, endet mit ihm; was davor fällig war und offen ist,
// bleibt ein offener Punkt.
export const endsWithTransfer = (dueOn: string, archivedOn: string | null | undefined): boolean =>
  typeof archivedOn === 'string' && archivedOn !== '' && dueOn > archivedOn

// Hinweis zu § 23 EStG beim Grund „verkauft“ (Rechtsgrundlagen 3.3): Anschaffung ist der Kaufvertrag beim Erwerb, ohne
// ihn der Übergang damals (liegt später, also eher zu oft als zu selten), und der Satz nennt ihn als Übergang. Veräußerung ist der Verkaufsvertrag; ohne ihn
// misst der Übergang jetzt, mit `practice.private-sale-margin-months` Spielraum, und der Satz nennt die Verträge als
// maßgeblich. Nur ein Hinweis zur Steuerberatung; Mietfuchs rechnet keinen Gewinn und prüft keine Ausnahme.
export type PrivateSaleHint = { acquiredOn: string; soldOn: string; soldOnIsContract: boolean; text: string; norm: string }
export function privateSaleHint(p: {
  purchaseContractOn?: string | null
  ownershipTransferOn?: string | null
  archiveReason?: ArchiveReason | null
  archivedOn?: string | null
  saleContractOn?: string | null
}): PrivateSaleHint | null {
  if (p.archiveReason !== 'verkauft') return null
  const acquiredOn = p.purchaseContractOn ?? p.ownershipTransferOn ?? null
  const soldOn = p.saleContractOn ?? p.archivedOn ?? null
  if (!acquiredOn || !soldOn) return null
  const soldOnIsContract = typeof p.saleContractOn === 'string' && p.saleContractOn !== ''
  const years = valueAt(estgPrivateSaleYears, acquiredOn)
  const margin = soldOnIsContract ? 0 : valueAt(practicePrivateSaleMarginMonths, soldOn)
  if (soldOn > shiftMonths(acquiredOn, margin + years * 12)) return null
  const norm = '§ 23 Abs. 1 Satz 1 Nr. 1 Satz 1 und Satz 3, Abs. 3 Satz 5 EStG; BFH, Urteil vom 10.02.2015, IX R 23/13'
  // Benannt wird, was bekannt ist: der Übergang heißt nie „Kaufvertrag“ (Durchsicht)
  const acquiredIsContract = typeof p.purchaseContractOn === 'string' && p.purchaseContractOn !== ''
  const acquired = `${acquiredIsContract ? 'Kaufvertrag' : 'Übergang'} beim Erwerb ${germanDate(acquiredOn)}`
  const sold = `${soldOnIsContract ? 'Kaufvertrag' : 'Übergang'} beim Verkauf ${germanDate(soldOn)}`
  const which = acquiredIsContract && soldOnIsContract
    ? `${acquired}, ${sold}.`
    : `${acquired}, ${sold}; maßgeblich sind die Tage der beiden Kaufverträge.`
  // Ausnahme im Wortlaut von § 23 Abs. 1 Satz 1 Nr. 1 Satz 3 EStG
  const text = `Liegen zwischen dem Kaufvertrag beim Erwerb und dem Kaufvertrag beim Verkauf nicht mehr als ${years} Jahre, kann der Gewinn steuerpflichtig sein (§ 23 EStG). Ausgenommen ist eine Wohnung, die Sie zwischen Anschaffung und Verkauf ausschließlich oder im Jahr des Verkaufs und in den beiden Jahren davor selbst bewohnt haben. ${which} Besprechen Sie das bitte mit Ihrem Steuerberater.`
  return { acquiredOn, soldOn, soldOnIsContract, text, norm }
}

// Was beim Archivieren offen bleibt und danach im Cockpit steht (Entwurf 15, Rückfrage). Die Fakten sammelt der Server
// (`GET /api/properties/:id/archive-check`).
export type ArchiveFacts = {
  // abgelaufene Zeiträume ohne versandte Abrechnung, mit Frist
  // `missing` (#699): die Mieter, denen sie noch fehlt, während andere sie haben
  // `heating`: eine getrennte Heizkostenabrechnung
  openSettlements: readonly { label: string; deadline: string; missing?: readonly string[]; heating?: boolean }[]
  // offene Einwendungen gegen eine Abrechnung (#1016)
  objections?: readonly { tenancyId: string; tenantName: string; label: string; receivedOn: string; heating: boolean }[]
  // Kaution mit Bestand je Mietverhältnis; `endedOn`, wenn es vor dem Übergang endete (dann rechnet der Veräußerer ab)
  deposits: readonly { tenancyId: string; tenantName: string; balanceCents: number; endedOn?: string }[]
  // Belege im Eingang ohne Position, die zum Objekt gehören
  inboxCount: number
  // offene Posten aus Abrechnungen; `label` nennt die Abrechnung („Abrechnung 2025“)
  openClaims: readonly { tenancyId: string; tenantName: string; cents: number; label: string }[]
  // Integrationsdurchsicht 0.22 (Geld): der Übergang, an dem die folgenden Punkte gemessen sind
  transferOn?: string
  // Stichtag des Rückstands: der Übergang, liegt er in der Zukunft, heute (Durchsicht #802, Befund 5)
  cut?: string
  // Grund (gespeichert oder im Fenster gewählt): entscheidet über die Sätze zu Rückstand und Mietverhältnissen
  reason?: ArchiveReason | null
  // Mietverhältnisse, die erst nach dem Übergang beginnen, nur wenn ein anderer eintritt (Durchsicht #802, Befund 4)
  following?: readonly { tenancyId: string; tenantName: string; unitName: string; start: string }[]
  // Ratenvereinbarungen über einen Mietrückstand, die Mieten ab dem Monat `from` nennen, der dem Erwerber gebührt (#1161)
  installments?: readonly { tenancyId: string; tenantName: string; from: string }[]
  // offene Posten im Mietkonto bis zum Stichtag (Entwurf 15), nur wenn das Objekt ein Mietkonto führt: Rückstand und
  // seine offenen Monate über alle Jahre (`JJJJ-MM`)
  rentArrears?: readonly { tenancyId: string; tenantName: string; cents: number; months: readonly string[] }[]
}
export type ArchiveOpenItem = {
  kind: 'settlement' | 'objection' | 'deposit' | 'inbox' | 'claim' | 'tenancy' | 'installment' | 'rent'
  text: string
  norm: string | null
  // Der Rechtssatz zum Rückstand, bei jedem Mieter derselbe; das Fenster zeigt ihn einmal über der Liste (#1161)
  lead?: { text: string; norm: string | null }
  // Das Mietverhältnis, das der Punkt nennt (Sprung in der Oberfläche)
  tenancyId?: string
}

const monthText = (m: string): string => monthSpanText([m])
// Zusammenhängende Monate als Spanne: „Oktober 2025, Dezember 2025 bis Februar 2026“.
const monthRuns = (months: readonly string[]): string => {
  const at = monthNumber
  const runs: string[][] = []
  for (const m of months) {
    const run = runs.at(-1)
    if (run && at(m) === at(run.at(-1) ?? '') + 1) run.push(m)
    else runs.push([m])
  }
  return runs.map(monthSpanText).join(', ')
}

// Wem die Nutzungen ab dem Übergang gebühren (rechtliche Nachprüfung #802, S1, K1, K2): beim Kauf dem Käufer ab der
// Übergabe (§ 446 Satz 2 BGB), die Miete des laufenden Monats zeitanteilig (§ 101 Nr. 2 Halbs. 2 BGB), beides nur, sofern
// der Kaufvertrag nichts anderes regelt. Bei einer Übertragung das, was dafür vereinbart oder angeordnet ist (Durchsicht
// #802, Befund 8); deshalb dort nur „in der Regel“.
const usesBasis = (reason: ArchiveReason | null | undefined): string =>
  reason === 'verkauft'
    ? '§ 446 Satz 2 BGB, sofern der Kaufvertrag nichts anderes regelt'
    : 'nach dem, was für die Übertragung vereinbart oder angeordnet ist'
const usually = (reason: ArchiveReason | null | undefined): string => (reason === 'verkauft' ? '' : 'in der Regel ')
const transferNorm = (reason: ArchiveReason | null | undefined): string =>
  reason === 'verkauft' ? '§ 446 Satz 2, § 101 Nr. 2, § 566 Abs. 1, § 566a, § 873 Abs. 1 BGB' : '§ 566 Abs. 1, § 566a, § 873 Abs. 1 BGB'

// Rückstand im Mietkonto (Durchsicht #802, Befunde 2, 5, 7), je Mieter ein Punkt mit Betrag und Monaten; der Rechtssatz
// (`lead`) ist bei allen derselbe. Gemessen am Stichtag `cut` (Übergang, liegt er in der Zukunft, heute). Was bis zum
// Eigentumswechsel (Eintragung) fällig war, fordert der Veräußerer selbst ein (BGH VIII ZR 168/03 unter II 1; VIII ZR
// 219/06 Rn. 13). Der Übergang heißt dabei nie „Wechsel“. Bei Eigennutzung und Sonstigem tritt niemand ein: ein neutraler
// Satz ohne Fundstelle.
function rentArrearItem(f: ArchiveFacts, r: NonNullable<ArchiveFacts['rentArrears']>[number]): ArchiveOpenItem {
  const months = r.months.length > 0 ? ` (${monthRuns(r.months)})` : ''
  return { kind: 'rent', tenancyId: r.tenancyId, text: `${r.tenantName}: ${euro(r.cents)}${months}`, norm: null, lead: rentLead(f) }
}
function rentLead(f: ArchiveFacts): { text: string; norm: string | null } {
  const transferOn = f.transferOn ?? ''
  const cut = f.cut ?? transferOn
  const later = cut < transferOn ? ` Bis zum Übergang am ${germanDate(transferOn)} kann mehr fällig werden.` : ''
  const head = `Mietrückstände bis zum ${germanDate(cut)}.${later}`
  if (!passesToAcquirer(f.reason)) return { text: `${head} Fordern Sie sie wie bisher ein.`, norm: null }
  return {
    text: `${head} Was vor der Eintragung des Erwerbers im Grundbuch fällig war, fordern Sie selbst ein, soweit nicht abgetreten.`,
    norm: 'BGH, Urteil vom 03.12.2003, VIII ZR 168/03, unter II 1; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 13',
  }
}

// Kaution nach Mietende im Cockpit (Durchsicht #802, Befund 3; rechtliche Nachprüfung M1): Endet ein Mietverhältnis eines
// verkauften oder übertragenen Objekts am oder nach dem Übergang, kann das ein echter Auszug sein oder das Ende der
// Sollstellung beim Übergang (so riet es die Rückfrage bis 0.27), und der Übergang ist nicht die Eintragung.
// Ist der Mieter vor der Eintragung des Erwerbers ausgezogen, rechnet der Veräußerer ab (BGH VIII ZR 219/06, Leitsatz a);
// wohnt er weiter, geht die Kaution über (§ 566a BGB). Beides kennt Mietfuchs nicht: Der Eintrag bleibt, mit Kennzeichen
// und einem Satz, der beide Wege nennt; unterdrückt wird nichts (harte Regel oben). Nur für Erinnerungen; keine Zahl liest es.
export const depositMayPassToAcquirer = (end: string, archive: { archivedOn?: string | null; archiveReason?: ArchiveReason | null }): boolean =>
  typeof archive.archivedOn === 'string' && archive.archivedOn !== '' && passesToAcquirer(archive.archiveReason) && end >= archive.archivedOn

// Darf eine Übergabe der Kaution an den Erwerber gebucht werden (#1169)? Der Satz der Ablehnung oder `null`. Nur nach Verkauf
// oder Übertragung. Der Tag der Übergabe bleibt frei: Sie kann vor wie nach dem Übergang von Nutzen und Lasten liegen. Eine
// Regel für Buchung, Auswahl und Kontoauszug.
type ArchiveState = { archivedOn?: string | null; archiveReason?: ArchiveReason | null }
export const handOverProblem = (archive: ArchiveState): string | null =>
  archive.archivedOn && passesToAcquirer(archive.archiveReason) ? null
    : 'Eine Kaution übergeben Sie nur, wenn das Objekt verkauft oder übertragen ist. Archivieren Sie es zuerst mit diesem Grund: in den Stammdaten in der Karte „Objekt“ unter „Mehr“ bei „Archivieren …“.'

// Endete das Mietverhältnis vor dem Übergang, fragt die Oberfläche vor der Übergabe nach und sperrt nicht: Nicht ein tritt der
// Erwerber nur, wenn der Mieter vor dem Eigentumswechsel auch ausgezogen ist (BGH VIII ZR 219/06, Leitsatz a, Rn. 8). Wohnt er
// trotz Vertragsende noch dort, soll er nach wohl herrschender Meinung in das Abwicklungsverhältnis eintreten (Rn. 9). Weder
// Auszug noch Eintragung kennt Mietfuchs.
export const handOverQuestion = (tenancy: { end: string | null }, archive: ArchiveState): string | null =>
  tenancy.end === null || !archive.archivedOn || handOverProblem(archive) !== null || tenancy.end >= archive.archivedOn ? null
    : `Das Mietverhältnis endete am ${germanDate(tenancy.end)}, vor dem Übergang am ${germanDate(archive.archivedOn)}. Ist der Mieter ausgezogen, bevor der Erwerber im Grundbuch eingetragen wurde, tritt dieser nicht in die Kaution ein, und Sie rechnen sie selbst mit dem Mieter ab (BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Leitsatz a). Buchen Sie die Übergabe nur, wenn Sie das Geld wirklich weitergegeben haben.`

// Kaution eines Mietverhältnisses, das vor dem Übergang endete (Praxistest vor 0.22): Ist der Mieter auch vor dem
// Eigentumswechsel ausgezogen, bleibt sie beim Veräußerer; sonst tritt der Erwerber ein (wie `handOverQuestion`, dort die
// Fundstellen). Beides kennt Mietfuchs nicht, der Satz nennt deshalb beide Wege. Ohne Übergang auf einen anderen ist sie ohnehin
// Sache des Vermieters.
function depositOfEnded(f: ArchiveFacts, d: { tenancyId: string; tenantName: string; balanceCents: number; endedOn: string }): ArchiveOpenItem {
  const head = `Kaution ${d.tenantName}: ${euro(d.balanceCents)}. Das Mietverhältnis endete am ${germanDate(d.endedOn)}, vor dem Übergang`
  if (!passesToAcquirer(f.reason)) return { kind: 'deposit', tenancyId: d.tenancyId, text: `${head}; die Kaution rechnen Sie selbst mit dem Mieter ab.`, norm: null }
  return {
    kind: 'deposit',
    tenancyId: d.tenancyId,
    text: `${head}. Ist der Mieter ausgezogen, bevor der Erwerber im Grundbuch eingetragen wurde, rechnen Sie sie selbst mit dem Mieter ab und übergeben sie nicht; der Erwerber tritt in die Kautionsabrede dann nicht ein. War der Mieter da noch in der Wohnung, tritt der Erwerber nach überwiegender Ansicht ein.`,
    norm: 'BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Leitsatz a, Rn. 8 bis 11',
  }
}

export function archiveOpenItems(f: ArchiveFacts): ArchiveOpenItem[] {
  return [
    ...f.openSettlements.map((s): ArchiveOpenItem => ({
      kind: 'settlement',
      text: `${s.heating ? 'Heizkostenabrechnung' : 'Abrechnung'} ${s.label} ist ${s.missing?.length ? `an ${andList(s.missing)} ` : ''}noch nicht versandt (Frist bis ${germanDate(s.deadline)}).`,
      norm: '§ 556 Abs. 3 BGB',
    })),
    ...(f.objections ?? []).map((o): ArchiveOpenItem => ({
      kind: 'objection',
      tenancyId: o.tenancyId,
      text: `Offene Einwendung von ${o.tenantName} gegen die ${o.heating ? 'Heizkostenabrechnung' : 'Abrechnung'} ${o.label}, eingegangen am ${germanDate(o.receivedOn)}.`,
      norm: null,
    })),
    ...f.deposits.map((d): ArchiveOpenItem => (d.endedOn !== undefined ? depositOfEnded(f, { ...d, endedOn: d.endedOn }) : {
      kind: 'deposit',
      tenancyId: d.tenancyId,
      text: `Kaution ${d.tenantName}: ${euro(d.balanceCents)}. Übergeben Sie sie dem Erwerber und belegen Sie die Übergabe; erhält der Mieter sie von ihm nicht, haften Sie weiter.`,
      norm: '§ 566a BGB; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 8 bis 13',
    })),
    ...(f.inboxCount > 0 ? [{
      kind: 'inbox' as const,
      text: `${f.inboxCount === 1 ? '1 Beleg' : `${f.inboxCount} Belege`} im Eingang ohne Position.`,
      norm: null,
    }] : []),
    ...f.openClaims.map((c): ArchiveOpenItem => ({
      kind: 'claim',
      text: `Offener Posten ${c.tenantName}: ${euro(Math.abs(c.cents))} ${c.cents > 0 ? 'Nachzahlung' : 'Guthaben'} aus der ${c.label}.`,
      norm: null,
    })),
    ...(f.rentArrears ?? []).map((r): ArchiveOpenItem => rentArrearItem(f, r)),
    // Ein Mietverhältnis, das erst nach dem Übergang beginnt, gehört nicht in den Bestand des Veräußerers. Ein Mietende
    // hilft hier nicht.
    ...(f.following ?? []).map((t): ArchiveOpenItem => ({
      kind: 'tenancy',
      tenancyId: t.tenancyId,
      text: `Mietverhältnis ${t.tenantName} (${t.unitName}) beginnt am ${germanDate(t.start)}, nach dem Übergang am ${germanDate(f.transferOn ?? '')}; seine Miete gebührt ${usually(f.reason)}dem Erwerber (${usesBasis(f.reason)}). Löschen Sie es oder überlassen Sie es dem Erwerber; ein Mietende wäre falsch, denn es ist kein Auszug.`,
      norm: transferNorm(f.reason),
    })),
    ...(f.installments ?? []).map((p): ArchiveOpenItem => ({
      kind: 'installment',
      tenancyId: p.tenancyId,
      text: `Ratenvereinbarung ${p.tenantName}: Sie nennt Mieten ab ${monthText(p.from)}, die ${usually(f.reason)}dem Erwerber gebühren. Löschen Sie sie, und legen Sie über einen älteren Rückstand eine neue an.`,
      norm: null,
    })),
  ]
}

// Die übrigen Sätze der Rückfrage (Entwurf 15): was endet, Steuer, Abrechnung, Vermieterwechsel. `spreadOpen`: Es gibt
// verteilten Erhaltungsaufwand mit Rest nach dem Jahr des Übergangs (§ 82b EStDV). Beim Verkauf rechnet Mietfuchs den Rest
// dann in diesem Jahr (`spreadEndYears`), sonst ist das Jahr ein Vorschlag; `spreadPaidAfter`: Es gibt verteilten, der erst nach
// diesem Jahr bezahlt ist (`paidAfterGone`), das rechnet Mietfuchs auch bei „übertragen“ von selbst um; `spreadRestYear` ist das schon eingetragene. Liegt
// es vor dem Übergang, gilt es nur für bis dahin bezahlte Rechnungen.
// `ledger` (#1161): was sich im Mietkonto ändert, mit den Monaten aus `rentTransferMonth`.
export type ArchiveQuestion = { ends: string[]; ledger: string[]; tax: string[]; settlement: string[] }
function ledgerSentences(a: { archivedOn: string; archiveReason: ArchiveReason; state?: Property['state'] }): string[] {
  const from = rentTransferMonth(a)
  if (from === null) return ['Am Mietkonto ändert sich nichts: Läuft ein Mietverhältnis weiter, stehen seine Mieten weiter als fällig da.']
  const last = addMonths(from, -1)
  const day = Number(a.archivedOn.slice(8, 10))
  const split = a.archivedOn.slice(0, 7) === last && dayAfter(a.archivedOn).slice(0, 7) === last
  const sale = a.archiveReason === 'verkauft'
  return [
    `Ihre letzte Miete im Mietkonto ist die für ${monthText(last)}. Ab ${monthText(from)} steht nichts mehr offen, auch wenn der Mieter bleibt: Diese Mieten gebühren ${usually(a.archiveReason)}dem Erwerber${sale ? ` (${usesBasis(a.archiveReason)})` : ''}. Einen Auszug tragen Sie nicht ein; ältere Rückstände bleiben offen.`,
    ...(split ? [`Die Miete für ${monthText(last)} zählt ganz als Ihre, denn sie war am ${germanDate(a.archivedOn)} gesetzlich schon fällig. ${sale ? 'Teilen Sie sie mit dem Erwerber nach Tagen (§ 101 Nr. 2 BGB), sofern der Kaufvertrag nichts anderes regelt.' : 'Ob Sie sie mit dem Erwerber teilen, richtet sich nach Ihrer Vereinbarung.'}`]
      : day > 1 && a.archivedOn.slice(0, 7) === from ? [`Die Miete für ${monthText(from)} zählt schon zum Erwerber, denn sie war am ${germanDate(a.archivedOn)} gesetzlich noch nicht fällig.`] : []),
    'Bis der Erwerber im Grundbuch steht, bleiben Sie Vermieter (§ 566 Abs. 1, § 873 Abs. 1 BGB). Zahlt ein Mieter in dieser Zeit nicht, zeigt Mietfuchs das nicht mehr; klären Sie mit dem Erwerber, wer einfordert. Miete, die noch bei Ihnen eingeht, erfassen Sie wie bisher.',
    ...(a.archiveReason === 'uebertragen' ? ['Haben Sie sich den Nießbrauch vorbehalten, gebühren die Mieten weiter Ihnen (§ 1030 Abs. 1 BGB). Archivieren Sie das Objekt dann nicht.'] : []),
  ]
}
const SPREAD_FIELD = 'unter „Objekt bearbeiten“ bei „Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr“'
// Erbfall und Schenkung, für Archivierfenster und Steuerseite. Die Fußnote der EStR zu R 21.1 Abs. 6: „Absatz 6 Satz 2 und 3
// überholt durch BFH vom 10.11.2020 (BStBl II 2021 S. 474)“.
export const SPREAD_PASSED_ON = 'Im Erbfall gehört der noch nicht abgezogene Rest in die letzte Steuererklärung des Verstorbenen; die Erben führen die Verteilung nicht fort (BFH, Urteil vom 10.11.2020, IX R 31/19). Bei einer Schenkung führt der Beschenkte die Verteilung nicht fort (FG Münster, Urteil vom 15.04.2016, 4 K 422/15 E, und BFH, Urteil vom 13.03.2018, IX R 22/17, beide zu einem Vorbehaltsnießbrauch). Dass Sie den Rest im Jahr der Übertragung abziehen, ist eine Auslegung. Die Richtlinie, nach der der Beschenkte fortführen durfte (R 21.1 Abs. 6 Sätze 2 und 3 EStR), ist laut den amtlichen Hinweisen überholt.'
// Ein Kaufvertrag aus einem anderen Jahr als der Übergang; auch auf der Steuerseite.
export const saleContractSentence = (saleContractOn: string | null | undefined, year: string): string =>
  (saleContractOn && saleContractOn.slice(0, 4) !== year ? ` Der Kaufvertrag ist von ${saleContractOn.slice(0, 4)}; maßgeblich ist der Übergang, nicht der Vertrag.` : '')
function spreadSentence(reason: ArchiveReason, year: string, entered: number | null, contract: string | null): string {
  const lead = 'Verteilter Erhaltungsaufwand: '
  const ask = 'Welches Jahr genau gilt, klären Sie im Zweifel mit Ihrem Steuerberater.'
  const older = entered !== null && entered < Number(year)
  const kept = older ? ` Beim Objekt ist ${entered} eingetragen; das gilt weiter für alles, was bis dahin bezahlt war.` : ''
  const later = entered !== null && entered > Number(year) && reason === 'verkauft' ? ` Beim Objekt ist ${entered} eingetragen; nach dem Verkauf wirkt dieses Jahr nicht.` : ''
  if (entered !== null && !older && later === '') return `${lead}Der noch nicht abgesetzte Rest ist im Jahr des Endes abzusetzen (§ 82b Abs. 2 EStDV). Beim Objekt ist dafür ${entered} eingetragen, und dabei bleibt es; ändern können Sie es ${SPREAD_FIELD}. ${ask}`
  if (reason === 'verkauft') return `${lead}Mietfuchs setzt den noch nicht abgesetzten Rest ${year} auf einmal ab, im Jahr des Übergangs; danach folgt kein Anteil mehr (§ 82b Abs. 2 Satz 1 EStDV).${saleContractSentence(contract, year)}${kept}${later}${kept ? '' : ` Wollten Sie schon vor dem Verkauf nicht mehr vermieten, gilt das Jahr, in dem Sie die Vermietung aufgegeben haben (Satz 2); tragen Sie es ${SPREAD_FIELD} ein.`} Haben Sie die Steuererklärung für ${year} oder ein späteres Jahr schon abgegeben, vergleichen Sie die Zahlen. ${ask}`
  const why = reason === 'uebertragen'
    ? SPREAD_PASSED_ON
    : 'Vermieten Sie das Gebäude nicht mehr, ist der noch nicht abgesetzte Rest in dem Jahr abzusetzen, in dem die Vermietung endet (§ 82b Abs. 2 Satz 2 EStDV).'
  const byHand = reason === 'uebertragen' ? 'Den Rest zieht Mietfuchs nicht von selbst ab.' : 'Mietfuchs stellt das nicht von selbst um.'
  if (older) return `${lead}${why} ${byHand}${kept} Ersetzen Sie es nur, wenn damit keine Verteilung geendet hat; sonst ziehen Sie den Rest in Ihrer Erklärung selbst ab. ${ask}`
  return `${lead}${why} ${byHand} Vorschlag: ${year}; tragen Sie es ${SPREAD_FIELD} ein. ${ask}`
}
export function archiveQuestion(a: { archivedOn: string; archiveReason: ArchiveReason; spreadOpen: boolean; spreadPaidAfter?: boolean; spreadRestYear?: number | null; saleContractOn?: string | null; state?: Property['state'] }): ArchiveQuestion {
  const year = a.archivedOn.slice(0, 4)
  const tax = ['Steuer, Steuer-ZIP und Abrechnungen zeigen jedes Jahr mit Zahlungen weiter.']
  if (rentTransferMonth(a) !== null) tax.push('Miete, die nach dem Übergang noch bei Ihnen eingeht, zählt dort als Einnahme. Geben Sie sie an den Erwerber weiter, klären Sie mit Ihrem Steuerberater, bei wem sie zählt.')
  if (a.spreadOpen) tax.push(spreadSentence(a.archiveReason, year, a.spreadRestYear ?? null, a.saleContractOn ?? null))
  if (a.spreadPaidAfter && passesToAcquirer(a.archiveReason)) tax.push(`${a.spreadOpen ? '' : 'Verteilter Erhaltungsaufwand: '}Was erst nach ${year} bezahlt ist, verteilt Mietfuchs danach nicht mehr; es zählt ganz im Jahr der Zahlung. Klären Sie mit Ihrem Steuerberater, ob es noch nachträgliche Werbungskosten sind. Haben Sie die Steuererklärung für ein solches Jahr schon abgegeben, vergleichen Sie die Zahlen.`)
  return {
    ends: [`Prüfpflichten, Erinnerungen und Kalendereinträge, die nach dem ${germanDate(a.archivedOn)} fällig wären, entfallen. Was davor fällig war und offen ist, bleibt im Cockpit.`],
    ledger: ledgerSentences(a),
    tax,
    settlement: [
      'Zeiträume, die beim Wechsel abgelaufen sind, rechnen Sie selbst ab, mit Nachzahlung und Guthaben, auch wenn die Frist erst danach endet (BGH, Urteil vom 03.12.2003, VIII ZR 168/03).',
      'Den laufenden Zeitraum bei bleibenden Mietern regeln Sie bitte im Kaufvertrag.',
    ],
  }
}
