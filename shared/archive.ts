// Objekte archivieren (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitt 15;
// Rechtsgrundlagen docs/superpowers/specs/2026-12-05-archivieren-rechtsgrundlagen.md). Regeln für Server und Oberfläche,
// ohne Uhr und Datenzugriff.
//
// **Harte Regel**: Alles mit Jahr oder Frist (Steuer, Steuer-ZIP, Abrechnung, Mietkonto, Fristen abgelaufener Zeiträume)
// richtet sich nach den Daten, nie nach dem Schalter. `archivedOn` wirkt auf Auswahllisten und auf Erinnerungen, die
// nach dem Übergang fällig sind (`endsWithTransfer`). **Eine Ausnahme** (#1161): Bei „verkauft“ und „übertragen“ endet das
// Mietkonto mit dem Übergang, an genau einer Stelle (`rentTransferMonth`, gelesen von `snapshotFor`). Abrechnung und
// Steuer lesen die Felder nie selbst (Wächter archive-invariant.test.ts).
//
// **`archivedOn` ist der Übergang von Nutzen und Lasten, nicht der Wechsel des Vermieters**: Der Erwerber tritt erst mit
// dem Eigentum ein, also mit der Eintragung im Grundbuch (§ 566 Abs. 1 mit § 873 Abs. 1 BGB, Rechtsgrundlagen 1). Kein
// Text sagt etwas anderes.
import type { ArchiveReason, Property } from './types.ts'
import { FIRST_YEAR, rentDueOn } from './rentDue.ts'
import { estgPrivateSaleYears } from './law/estg.ts'
import { practicePrivateSaleMarginMonths } from './law/practice.ts'
import { germanDate, shiftMonths, valueAt } from './law/register.ts'
import { euro } from './costItem.ts'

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
  const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))
  return `${String(Math.floor(k / 12)).padStart(4, '0')}-${String((k % 12) + 1).padStart(2, '0')}`
}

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
  if (soldOn > shiftMonths(acquiredOn, years * 12 + margin)) return null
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
  openSettlements: readonly { label: string; deadline: string }[]
  // Kaution mit Bestand je Mietverhältnis; `endedOn`, wenn es vor dem Übergang endete (dann rechnet der Veräußerer ab)
  deposits: readonly { tenancyId: string; tenantName: string; balanceCents: number; endedOn?: string }[]
  // Belege im Eingang ohne Position, die zum Objekt gehören
  inboxCount: number
  // offene Posten aus Abrechnungen
  openClaims: readonly { tenancyId: string; tenantName: string; cents: number }[]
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
  kind: 'settlement' | 'deposit' | 'inbox' | 'claim' | 'tenancy' | 'installment' | 'rent'
  text: string
  norm: string | null
  // Das Mietverhältnis, das der Punkt nennt (Sprung in der Oberfläche)
  tenancyId?: string
}

const monthText = (m: string): string => `${m.slice(5, 7)}/${m.slice(0, 4)}`

// Wem die Nutzungen ab dem Übergang gebühren (rechtliche Nachprüfung #802, S1, K1, K2): beim Kauf dem Käufer ab der
// Übergabe (§ 446 Satz 2 BGB), die Miete des laufenden Monats zeitanteilig (§ 101 Nr. 2 Halbs. 2 BGB), beides nur, sofern
// der Kaufvertrag nichts anderes regelt. Bei einer Übertragung das, was dafür vereinbart oder angeordnet ist (Durchsicht
// #802, Befund 8); deshalb dort nur „in der Regel“.
const usesBasis = (reason: ArchiveReason | null | undefined): string =>
  reason === 'verkauft'
    ? 'beim Kauf nach § 446 Satz 2 und § 101 Nr. 2 BGB, sofern der Kaufvertrag nichts anderes regelt'
    : 'nach dem, was für die Übertragung vereinbart oder angeordnet ist'
const usually = (reason: ArchiveReason | null | undefined): string => (reason === 'verkauft' ? '' : 'in der Regel ')
const transferNorm = (reason: ArchiveReason | null | undefined): string =>
  reason === 'verkauft' ? '§ 446 Satz 2, § 101 Nr. 2, § 566 Abs. 1, § 566a, § 873 Abs. 1 BGB' : '§ 566 Abs. 1, § 566a, § 873 Abs. 1 BGB'

// Rückstand im Mietkonto (Durchsicht #802, Befunde 2, 5, 7). Gemessen am Stichtag `cut` (Übergang, liegt er in der Zukunft,
// heute). Tritt ein anderer ein, gebührt dem Veräußerer die Miete für die Zeit bis zum Übergang (beim Kauf § 446 Satz 2
// mit § 101 Nr. 2 BGB, sofern der Kaufvertrag nichts anderes regelt, sonst nach Vereinbarung); was bis zum
// Eigentumswechsel (Eintragung) fällig war, fordert er ohnehin selbst ein (BGH VIII ZR 168/03 unter II 1; VIII ZR 219/06
// Rn. 13). Der Übergang heißt dabei nie „Wechsel“. Bei Eigennutzung und Sonstigem tritt niemand ein: ein neutraler Satz
// ohne Fundstelle.
function rentArrearItem(f: ArchiveFacts, r: NonNullable<ArchiveFacts['rentArrears']>[number]): ArchiveOpenItem {
  const transferOn = f.transferOn ?? ''
  const cut = f.cut ?? transferOn
  const months = r.months.length > 0 ? ` (${r.months.map(monthText).join(', ')})` : ''
  const later = cut < transferOn ? ` Bis zum Übergang am ${germanDate(transferOn)} kann mehr fällig werden.` : ''
  const head = `Mietkonto ${r.tenantName}: bis zum ${germanDate(cut)} sind ${euro(r.cents)} offen${months}.${later}`
  if (!passesToAcquirer(f.reason)) {
    return { kind: 'rent', tenancyId: r.tenancyId, text: `${head} Das Archivieren ändert daran nichts; fordern Sie es wie bisher ein.`, norm: null }
  }
  const split = f.reason === 'verkauft' ? '; liegt der Übergang im Monat, nach Tagen geteilt' : ''
  return {
    kind: 'rent',
    tenancyId: r.tenancyId,
    text: `${head} Die Miete für die Zeit bis zum Übergang steht Ihnen ${usually(f.reason)}zu (${usesBasis(f.reason)}${split}); was bis zur Eintragung des Erwerbers im Grundbuch fällig war, fordern Sie als Vermieter ohnehin selbst ein.`,
    norm: `${f.reason === 'verkauft' ? '§ 446 Satz 2, § 101 Nr. 2 BGB; ' : ''}BGH, Urteil vom 03.12.2003, VIII ZR 168/03, unter II 1; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 13`,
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

// Kaution eines Mietverhältnisses, das vor dem Übergang endete (Praxistest vor 0.22): Sie bleibt beim Veräußerer, denn in
// das Abwicklungsverhältnis und die Kautionsabrede eines vor dem Eigentumswechsel ausgezogenen Mieters tritt der Erwerber
// nicht ein (BGH VIII ZR 219/06, Leitsatz a, Rn. 8 bis 11; Rechtsgrundlagen 1). Ohne Übergang auf einen anderen ist sie
// ohnehin Sache des Vermieters.
function depositOfEnded(f: ArchiveFacts, d: { tenancyId: string; tenantName: string; balanceCents: number; endedOn: string }): ArchiveOpenItem {
  const head = `Kaution ${d.tenantName}: ${euro(d.balanceCents)}. Das Mietverhältnis endete am ${germanDate(d.endedOn)}, vor dem Übergang; die Kaution rechnen Sie selbst mit dem Mieter ab.`
  if (!passesToAcquirer(f.reason)) return { kind: 'deposit', tenancyId: d.tenancyId, text: head, norm: null }
  return {
    kind: 'deposit',
    tenancyId: d.tenancyId,
    text: `${head} Der Erwerber tritt in die Kautionsabrede eines vor seinem Eintritt ausgezogenen Mieters nicht ein; übergeben Sie ihm diese Kaution nicht.`,
    norm: 'BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Leitsatz a, Rn. 8 bis 11',
  }
}

export function archiveOpenItems(f: ArchiveFacts): ArchiveOpenItem[] {
  return [
    ...f.openSettlements.map((s): ArchiveOpenItem => ({
      kind: 'settlement',
      text: `Abrechnung ${s.label} ist noch nicht versandt (Frist bis ${germanDate(s.deadline)}). Abgelaufene Zeiträume rechnen Sie ab, auch nach dem Verkauf.`,
      norm: '§ 556 Abs. 3 BGB; BGH, Urteil vom 03.12.2003, VIII ZR 168/03',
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
      text: `Offener Posten ${c.tenantName}: ${euro(Math.abs(c.cents))} ${c.cents > 0 ? 'Nachzahlung' : 'Guthaben'} aus einer Abrechnung.`,
      norm: null,
    })),
    ...(f.rentArrears ?? []).map((r): ArchiveOpenItem => rentArrearItem(f, r)),
    // Ein Mietverhältnis, das erst nach dem Übergang beginnt, gehört nicht in den Bestand des Veräußerers. Ein Mietende
    // hilft hier nicht.
    ...(f.following ?? []).map((t): ArchiveOpenItem => ({
      kind: 'tenancy',
      tenancyId: t.tenancyId,
      text: `Mietverhältnis ${t.tenantName} (${t.unitName}) beginnt am ${germanDate(t.start)}, nach dem Übergang am ${germanDate(f.transferOn ?? '')}; seine Miete gebührt ${usually(f.reason)}dem Erwerber (${usesBasis(f.reason)}). Das Mietkonto führt sie nicht als offen. Löschen Sie das Mietverhältnis oder überlassen Sie das Eintragen dem Erwerber; ein Mietende ist hier kein Auszug und nicht der richtige Weg.`,
      norm: transferNorm(f.reason),
    })),
    ...(f.installments ?? []).map((p): ArchiveOpenItem => ({
      kind: 'installment',
      tenancyId: p.tenancyId,
      text: `Ratenvereinbarung ${p.tenantName}: Sie nennt Mieten ab ${monthText(p.from)}. Diese Mieten gebühren nach dem Übergang ${usually(f.reason)}dem Erwerber und stehen im Mietkonto nicht mehr offen. Prüfen Sie die Vereinbarung und ändern oder löschen Sie sie.`,
      norm: null,
    })),
  ]
}

// Die übrigen Sätze der Rückfrage (Entwurf 15): was endet, Steuer, Abrechnung, Vermieterwechsel. `spreadOpen`: Es gibt
// verteilten Erhaltungsaufwand mit Rest nach dem Jahr des Übergangs (§ 82b EStDV). Das Jahr ist nur ein Vorschlag; ob
// „Jahr der Veräußerung“ Vertrag, Übergang oder Eintragung meint, ist nicht belegt (Rechtsgrundlagen 4).
// `ledger` (#1161): was sich im Mietkonto ändert, mit den Monaten aus `rentTransferMonth`.
export type ArchiveQuestion = { ends: string[]; ledger: string[]; tax: string[]; settlement: string[]; landlord: string }
function ledgerSentences(a: { archivedOn: string; archiveReason: ArchiveReason; state?: Property['state'] }): string[] {
  const from = rentTransferMonth(a)
  if (from === null) return ['Am Mietkonto ändert sich nichts: Läuft ein Mietverhältnis weiter, stehen seine Mieten weiter als fällig da.']
  const k = Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 2
  const last = `${String(Math.floor(k / 12)).padStart(4, '0')}-${String((k % 12) + 1).padStart(2, '0')}`
  const day = Number(a.archivedOn.slice(8, 10))
  const split = a.archivedOn.slice(0, 7) === last && shiftDay(a.archivedOn).slice(0, 7) === last
  return [
    `Das Mietkonto führt Ihre Mieten bis ${monthText(last)}. Ab ${monthText(from)} steht dort nichts mehr offen, auch wenn ein Mietverhältnis weiterläuft; diese Mieten gebühren ${usually(a.archiveReason)}dem Erwerber (${usesBasis(a.archiveReason)}). Einen Auszug tragen Sie dafür nicht ein. Was bis ${monthText(last)} offen ist, bleibt offen.`,
    ...(split ? [`Die Miete für ${monthText(last)} führt das Mietkonto ganz als Ihre, denn der gesetzliche Fälligkeitstag (dritter Werktag) war am ${germanDate(a.archivedOn)} schon erreicht. ${a.archiveReason === 'verkauft' ? 'Sofern der Kaufvertrag nichts anderes regelt, teilen Sie sie mit dem Erwerber nach Tagen (§ 101 Nr. 2 BGB).' : 'Ob Sie sie mit dem Erwerber teilen, richtet sich nach Ihrer Vereinbarung.'}`]
      : day > 1 && a.archivedOn.slice(0, 7) === from ? [`Die Miete für ${monthText(from)} rechnet das Mietkonto schon dem Erwerber zu, denn der gesetzliche Fälligkeitstag (dritter Werktag) lag nach dem ${germanDate(a.archivedOn)}.`] : []),
    'Geht danach noch Miete bei Ihnen ein, etwa bis zur Eintragung im Grundbuch, erfassen Sie sie wie bisher. Sie tilgt zuerst einen Rückstand, dann den Monat der Zahlung, und zählt in der Steuer als Einnahme.',
    ...(a.archiveReason === 'uebertragen' ? ['Haben Sie sich bei der Übertragung den Nießbrauch vorbehalten, gebühren die Mieten weiter Ihnen (§ 1030 Abs. 1 BGB). Archivieren Sie das Objekt dann nicht.'] : []),
  ]
}
const shiftDay = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
export function archiveQuestion(a: { archivedOn: string; archiveReason: ArchiveReason; spreadOpen: boolean; state?: Property['state'] }): ArchiveQuestion {
  const year = a.archivedOn.slice(0, 4)
  const tax = ['Steuer, Steuer-ZIP und Abrechnungen zeigen jedes Jahr mit Zahlungen weiter, gekennzeichnet als archiviert.']
  if (a.spreadOpen) {
    tax.push(`Verteilter Erhaltungsaufwand: Der noch nicht abgesetzte Rest ist im Jahr der Veräußerung abzusetzen bzw. wenn das Gebäude nicht mehr zur Vermietung genutzt wird (§ 82b Abs. 2 EStDV). Vorschlag: ${year}; tragen Sie es unter „Objekt bearbeiten“ bei „Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr“ ein. Welches Jahr genau gilt, klären Sie im Zweifel mit Ihrem Steuerberater.`)
  }
  return {
    ends: [`Prüfpflichten, Erinnerungen und Kalendereinträge, die nach dem ${germanDate(a.archivedOn)} fällig wären, entfallen. Was davor fällig war und offen ist, bleibt im Cockpit.`],
    ledger: ledgerSentences(a),
    tax,
    settlement: [
      'Zeiträume, die beim Wechsel abgelaufen sind, rechnen Sie selbst ab, fordern Nachzahlungen und zahlen Guthaben aus, auch wenn die Abrechnung erst danach fällig wird (§ 566 Abs. 1 BGB; BGH, Urteil vom 03.12.2003, VIII ZR 168/03; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 13).',
      'Den laufenden Zeitraum bei bleibenden Mietern regeln Sie bitte im Kaufvertrag.',
    ],
    landlord: 'Der Übergang von Nutzen und Lasten ist nicht der Wechsel des Vermieters: Der Erwerber tritt erst mit der Eintragung im Grundbuch ein (§ 566 Abs. 1, § 873 Abs. 1 BGB).',
  }
}
