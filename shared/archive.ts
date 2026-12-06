// Objekte archivieren (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitt 15;
// Rechtsgrundlagen docs/superpowers/specs/2026-12-05-archivieren-rechtsgrundlagen.md). Regeln für Server und Oberfläche,
// ohne Uhr und Datenzugriff.
//
// **Harte Regel**: Alles mit Jahr oder Frist (Steuer, Steuer-ZIP, Abrechnung, Mietkonto, Fristen abgelaufener Zeiträume)
// richtet sich nach den Daten, nie nach dem Schalter. `archivedOn` wirkt nur auf Auswahllisten und auf Erinnerungen, die
// nach dem Übergang fällig sind (`endsWithTransfer`). Abrechnung, Mietkonto und Steuer lesen es nie (Wächter
// archive-invariant.test.ts).
//
// **`archivedOn` ist der Übergang von Nutzen und Lasten, nicht der Wechsel des Vermieters**: Der Erwerber tritt erst mit
// dem Eigentum ein, also mit der Eintragung im Grundbuch (§ 566 Abs. 1 mit § 873 Abs. 1 BGB, Rechtsgrundlagen 1). Kein
// Text sagt etwas anderes.
import type { ArchiveReason, Property } from './types.ts'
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

// Ein anderer tritt in die Mietverhältnisse ein (Verkauf und Schenkung: § 566 Abs. 1 BGB; Erbe: § 1922 BGB),
// nicht bei Eigennutzung oder Sonstigem
export const passesToAcquirer = (reason: ArchiveReason | null | undefined): boolean => reason === 'verkauft' || reason === 'uebertragen'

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
  // Kaution je Mietverhältnis, das am Übergang läuft, mit Stand über 0
  deposits: readonly { tenancyId: string; tenantName: string; balanceCents: number }[]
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
  // Mietverhältnisse ohne Ende bis zum Übergang, nur wenn ein anderer eintritt (`passesToAcquirer`)
  running?: readonly { tenancyId: string; tenantName: string; unitName: string }[]
  // Mietverhältnisse, die erst nach dem Übergang beginnen, nur wenn ein anderer eintritt (Durchsicht #802, Befund 4)
  following?: readonly { tenancyId: string; tenantName: string; unitName: string; start: string }[]
  // davon mit Vergütung für Hauswarttätigkeiten im Monat nach dem Übergang (Betrag der Staffel)
  caretakerFees?: readonly { tenancyId: string; tenantName: string; monthlyCents: number }[]
  // offene Posten im Mietkonto bis zum Stichtag (Entwurf 15), nur wenn das Objekt ein Mietkonto führt: Rückstand und
  // seine offenen Monate über alle Jahre (`JJJJ-MM`)
  rentArrears?: readonly { tenancyId: string; tenantName: string; cents: number; months: readonly string[] }[]
}
export type ArchiveOpenItem = {
  kind: 'settlement' | 'deposit' | 'inbox' | 'claim' | 'tenancy' | 'caretaker' | 'rent'
  text: string
  norm: string | null
  // Das Mietverhältnis, das der Punkt nennt (Sprung in der Oberfläche)
  tenancyId?: string
}

const monthText = (m: string): string => `${m.slice(5, 7)}/${m.slice(0, 4)}`

// Wem die Nutzungen ab dem Übergang gebühren: beim Kauf das Gesetz (§ 446 Satz 2 BGB), bei Schenkung oder Erbe das, was
// dafür vereinbart oder angeordnet ist (Durchsicht #802, Befund 8: „Ihr Vertrag“ passt nicht zum Erbe).
const usesBasis = (reason: ArchiveReason | null | undefined): string =>
  reason === 'verkauft' ? 'beim Kauf nach § 446 Satz 2 BGB' : 'nach dem, was für die Schenkung oder das Erbe vereinbart oder angeordnet ist'
// Vermieter bleibt der Veräußerer bis zum Eigentumswechsel, der Eintragung im Grundbuch (Rechtsgrundlagen 1; harte Regel
// oben). Beim Erbe gibt es keinen Erwerb durch Eintragung (§ 1922 BGB), deshalb dort nur für die Schenkung.
const landlordUntil = (reason: ArchiveReason | null | undefined): string =>
  reason === 'verkauft' ? 'Vermieter bleiben Sie bis zur Eintragung im Grundbuch.' : 'Bei einer Schenkung bleiben Sie Vermieter bis zur Eintragung im Grundbuch.'
const transferNorm = (reason: ArchiveReason | null | undefined): string =>
  reason === 'verkauft' ? '§ 446 Satz 2, § 566 Abs. 1, § 566a, § 873 Abs. 1 BGB' : '§ 566 Abs. 1, § 566a, § 873 Abs. 1 BGB'

// Rückstand im Mietkonto (Durchsicht #802, Befunde 2, 5, 7). Gemessen am Stichtag `cut` (Übergang, liegt er in der Zukunft,
// heute). Tritt ein anderer ein, gehört dem Veräußerer, was bis zum Übergang fällig war (beim Kauf § 446 Satz 2 BGB, sonst
// nach Vereinbarung); was bis zum Eigentumswechsel (Eintragung) fällig war, bleibt ohnehin ihm (BGH VIII ZR 168/03 unter
// II 1; VIII ZR 219/06 Rn. 13). Der Übergang heißt dabei nie „Wechsel“. Bei Eigennutzung und Sonstigem tritt niemand ein:
// ein neutraler Satz ohne Fundstelle.
function rentArrearItem(f: ArchiveFacts, r: NonNullable<ArchiveFacts['rentArrears']>[number]): ArchiveOpenItem {
  const transferOn = f.transferOn ?? ''
  const cut = f.cut ?? transferOn
  const months = r.months.length > 0 ? ` (${r.months.map(monthText).join(', ')})` : ''
  const later = cut < transferOn ? ` Bis zum Übergang am ${germanDate(transferOn)} kann mehr fällig werden.` : ''
  const head = `Mietkonto ${r.tenantName}: bis zum ${germanDate(cut)} sind ${euro(r.cents)} offen${months}.${later}`
  if (!passesToAcquirer(f.reason)) {
    return { kind: 'rent', tenancyId: r.tenancyId, text: `${head} Das Archivieren ändert daran nichts; fordern Sie es wie bisher ein.`, norm: null }
  }
  const registered = f.reason === 'verkauft'
    ? 'was bis zur Eintragung des Erwerbers im Grundbuch fällig war, fordern Sie als Vermieter ohnehin selbst ein'
    : 'bei einer Schenkung fordern Sie, was bis zur Eintragung im Grundbuch fällig war, als Vermieter ohnehin selbst ein'
  return {
    kind: 'rent',
    tenancyId: r.tenancyId,
    text: `${head} Was bis zum Übergang fällig war, steht Ihnen zu (${usesBasis(f.reason)}); ${registered}.`,
    norm: `${f.reason === 'verkauft' ? '§ 446 Satz 2 BGB; ' : ''}BGH, Urteil vom 03.12.2003, VIII ZR 168/03, unter II 1; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 13`,
  }
}

// Kaution nach Auszug im Cockpit (Durchsicht #802, Befund 3): Endet ein Mietverhältnis eines verkauften oder übertragenen
// Objekts am oder nach dem Übergang, ist das in Mietfuchs das Ende der Sollstellung beim Übergang (Satz „Tragen Sie als
// Auszug den Übergang ein“), kein Auszug beim Veräußerer: Die Kaution geht auf den Erwerber über (§ 566a Satz 1 BGB), sie
// abzurechnen ist nicht seine Aufgabe. Endete es davor, bleibt sie beim Veräußerer (BGH VIII ZR 219/06, Leitsatz a). Nur für
// Erinnerungen; keine Zahl liest es.
export const depositPassesToAcquirer = (end: string, archive: { archivedOn?: string | null; archiveReason?: ArchiveReason | null }): boolean =>
  typeof archive.archivedOn === 'string' && archive.archivedOn !== '' && passesToAcquirer(archive.archiveReason) && end >= archive.archivedOn

export function archiveOpenItems(f: ArchiveFacts): ArchiveOpenItem[] {
  return [
    ...f.openSettlements.map((s): ArchiveOpenItem => ({
      kind: 'settlement',
      text: `Abrechnung ${s.label} ist noch nicht versandt (Frist bis ${germanDate(s.deadline)}). Abgelaufene Zeiträume rechnen Sie ab, auch nach dem Verkauf.`,
      norm: '§ 556 Abs. 3 BGB; BGH, Urteil vom 03.12.2003, VIII ZR 168/03',
    })),
    ...f.deposits.map((d): ArchiveOpenItem => ({
      kind: 'deposit',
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
    // Das Mietende am Übergang endet die Sollstellung des Veräußerers; ohne läuft sie in Mietfuchs weiter (Entscheidung in
    // server/src/CLAUDE.md, „Objekte archivieren“). Mietfuchs setzt es nicht selbst. Die Kaution rechnet der Veräußerer
    // dabei nicht ab, sie geht auf den Erwerber über (§ 566a Satz 1 BGB, Rechtsgrundlagen 1 und 2); deshalb fordert das
    // Cockpit danach keine Kautionsabrechnung (`depositPassesToAcquirer`).
    ...(f.running ?? []).map((t): ArchiveOpenItem => ({
      kind: 'tenancy',
      tenancyId: t.tenancyId,
      text: `Mietverhältnis ${t.tenantName} (${t.unitName}) hat kein Ende bis zum ${germanDate(f.transferOn ?? '')}. Ohne Mietende führen Mietkonto und Steuer Miete und Vorauszahlungen auch danach als Ihre, obwohl ab dem Übergang die Nutzungen dem Erwerber gebühren (${usesBasis(f.reason)}). ${landlordUntil(f.reason)} Tragen Sie beim Mietverhältnis als Auszug den ${germanDate(f.transferOn ?? '')} ein; der Mieter zieht dabei nicht aus. Die Kaution rechnen Sie dann nicht ab, Sie übergeben sie dem Erwerber. Ein Anschreiben, das danach ein Guthaben erstattet, nennt das Mietverhältnis beendet: Passen Sie den Satz an, bevor Sie es versenden.`,
      norm: transferNorm(f.reason),
    })),
    // Ein Mietverhältnis, das erst nach dem Übergang beginnt, führen Mietkonto und Steuer trotzdem als das des Veräußerers.
    // Ein Mietende hilft hier nicht; es gehört nicht in seinen Bestand.
    ...(f.following ?? []).map((t): ArchiveOpenItem => ({
      kind: 'tenancy',
      tenancyId: t.tenancyId,
      text: `Mietverhältnis ${t.tenantName} (${t.unitName}) beginnt am ${germanDate(t.start)}, nach dem Übergang am ${germanDate(f.transferOn ?? '')}; seine Miete gebührt dem Erwerber (${usesBasis(f.reason)}). Mietkonto und Steuer führen sie trotzdem als Ihre. Löschen Sie das Mietverhältnis oder überlassen Sie das Eintragen dem Erwerber; ein Mietende ist hier kein Auszug und nicht der richtige Weg.`,
      norm: transferNorm(f.reason),
    })),
    ...(f.caretakerFees ?? []).map((c): ArchiveOpenItem => ({
      kind: 'caretaker',
      tenancyId: c.tenancyId,
      text: `Hauswart ${c.tenantName}: Ohne Mietende verrechnen Mietkonto und Steuer auch nach dem Übergang ${euro(c.monthlyCents)} im Monat Vergütung mit der Miete, und die Steuer zählt sie als zugeflossene Miete.`,
      norm: null,
    })),
  ]
}

// Die übrigen Sätze der Rückfrage (Entwurf 15): was endet, Steuer, Abrechnung, Vermieterwechsel. `spreadOpen`: Es gibt
// verteilten Erhaltungsaufwand mit Rest nach dem Jahr des Übergangs (§ 82b EStDV). Das Jahr ist nur ein Vorschlag; ob
// „Jahr der Veräußerung“ Vertrag, Übergang oder Eintragung meint, ist nicht belegt (Rechtsgrundlagen 4).
export type ArchiveQuestion = { ends: string[]; tax: string[]; settlement: string[]; landlord: string }
export function archiveQuestion(a: { archivedOn: string; archiveReason: ArchiveReason; spreadOpen: boolean }): ArchiveQuestion {
  const year = a.archivedOn.slice(0, 4)
  const tax = ['Steuer, Steuer-ZIP und Abrechnungen zeigen jedes Jahr mit Zahlungen weiter, gekennzeichnet als archiviert.']
  if (a.spreadOpen) {
    tax.push(`Verteilter Erhaltungsaufwand: Der noch nicht abgesetzte Rest ist im Jahr der Veräußerung abzusetzen bzw. wenn das Gebäude nicht mehr zur Vermietung genutzt wird (§ 82b Abs. 2 EStDV). Vorschlag: ${year}; tragen Sie es unter „Objekt bearbeiten“ bei „Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr“ ein. Welches Jahr genau gilt, klären Sie im Zweifel mit Ihrem Steuerberater.`)
  }
  return {
    ends: [`Prüfpflichten, Erinnerungen und Kalendereinträge, die nach dem ${germanDate(a.archivedOn)} fällig wären, entfallen. Was davor fällig war und offen ist, bleibt im Cockpit.`],
    tax,
    settlement: [
      'Zeiträume, die beim Wechsel abgelaufen sind, rechnen Sie selbst ab, fordern Nachzahlungen und zahlen Guthaben aus, auch wenn die Abrechnung erst danach fällig wird (§ 566 Abs. 1 BGB; BGH, Urteil vom 03.12.2003, VIII ZR 168/03; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 13).',
      'Den laufenden Zeitraum bei bleibenden Mietern regeln Sie bitte im Kaufvertrag.',
    ],
    landlord: 'Der Übergang von Nutzen und Lasten ist nicht der Wechsel des Vermieters: Der Erwerber tritt erst mit der Eintragung im Grundbuch ein (§ 566 Abs. 1, § 873 Abs. 1 BGB).',
  }
}
