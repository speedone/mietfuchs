// Logik der Seite „Kontoauszug“ (#188, Teil 3): aus dem Vorschlag des Servers die Vorauswahl einer Zeile, aus den Zeilen
// die Entscheidungen, Auswahllisten und Sätze. Rechnet kein Geld; Vorschlag, offener Betrag und Ergebnis kommen fertig
// vom Server. Nichts davon wird im Browser abgelegt: Private Umsätze stehen nur in den Rückfragen der Vorschau.

import { fmtEuro } from './api'
import { CLAIM_WITH_ARREARS_LABEL } from './tenantClaimForm'
import type { Problem } from './formProblems'
import { parseMonthText } from './monthText'
import { formatIban } from '../../shared/iban.ts'
import { andList } from '../../shared/wording.ts'
import type { BankForeignDay, BankOpenDays } from '../../shared/types.ts'
import type { BankAccountInfo, BankDuplicates, BankOpenLineInfo, BankRefusedInfo, BankImportDecision, BankImportLine, BankImportQuestion, BankLinkDecision, BankLinkTarget, BankSetAside, BankTransactionView } from './types'

export type RowTarget = 'rent' | 'settlement' | 'claim' | 'depositReceived' | 'depositRefunded' | 'depositHandedOver' | 'existingPayment' | 'existingDeposit'

// Ein Teil einer Zeile: ein Umsatz lässt sich auf mehrere Mietverhältnisse aufteilen.
// `key` ist fest je Teil (Durchsicht Teil 3, W2: ein Feld darf beim Entfernen nicht den Text eines anderen Teils
// behalten); `amountText` ist die Eingabe im Betragsfeld, solange sie nicht als Betrag lesbar ist.
// `month` (#693): der Monat laut Verwendungszweck einer Mietzahlung, wie das Monatsfeld ihn meldet ('JJJJ-MM' oder der
// Text, solange er kein Monat ist); fehlt ohne Monat. Vorbelegt nur aus dem Vorschlag des Servers.
// `settlement` (#763): die Abrechnung, für die der Vorschlag die Zahlung bestimmt (`designatedSettlement`); geht nur bei Art
// „Abrechnung“ mit, gesehen und geändert wird sie danach im Fenster der Zahlung im Mietkonto.
// `followsRest` (#791): ein mit „+ weiterer Teil“ angelegter Teil trägt den Rest, bis sein eigener Betrag geändert wird.
// `claim` (#1035, #900): die sonstige Forderung einer Zahlung der Art „Forderung“ (`designatedClaim`); bei dieser Art Pflicht.
export type RowPart = { key: string; tenancyId: string | null; target: RowTarget | null; refId?: string; amountCents: number; amountText?: string; month?: string; settlement?: string; claim?: string; followsRest?: true }
export type BankRow = { tx: BankTransactionView; parts: RowPart[]; selected: boolean; setAside: BankSetAside | null }

export const BANK_TARGET_OPTIONS: readonly { value: RowTarget; label: string }[] = [
  { value: 'rent', label: 'Miete' },
  { value: 'settlement', label: 'Nachzahlung oder Guthaben' },
  { value: 'claim', label: 'Forderung (Kleinreparatur, Schaden …)' },
  { value: 'depositReceived', label: 'Kaution erhalten' },
  { value: 'depositRefunded', label: 'Kaution zurückgezahlt' },
  { value: 'depositHandedOver', label: 'Kaution an den Erwerber übergeben' },
  { value: 'existingPayment', label: 'mit erfasster Zahlung verknüpfen' },
  { value: 'existingDeposit', label: 'mit erfasster Kautionsbuchung verknüpfen' },
]

export const SET_ASIDE_OPTIONS: readonly { value: BankSetAside; label: string }[] = [
  { value: 'transfer', label: 'Umbuchung zwischen eigenen Konten' },
  { value: 'notRental', label: 'gehört nicht zur Vermietung' },
  { value: 'other', label: 'Sonstiges' },
]

function rowTargetOf(target: BankLinkTarget): { target: RowTarget; refId?: string; month?: string; settlement?: string; claim?: string } {
  switch (target.type) {
    case 'newPayment': return target.kind === 'tenantClaim' ? { target: 'claim', ...(target.designatedClaim ? { claim: target.designatedClaim } : {}) } : target.kind === 'settlement' ? { target: 'settlement', ...(target.designatedSettlement ? { settlement: target.designatedSettlement } : {}) } : { target: 'rent', ...(target.designatedMonth ? { month: target.designatedMonth } : {}) }
    case 'deposit': return { target: target.kind === 'received' ? 'depositReceived' : target.kind === 'refunded' ? 'depositRefunded' : 'depositHandedOver' }
    case 'existingPayment': return { target: 'existingPayment', refId: target.paymentId }
    case 'existingDeposit': return { target: 'existingDeposit', refId: target.depositEntryId }
  }
}

function linkTargetOf(part: RowPart): BankLinkTarget | null {
  switch (part.target) {
    case 'rent': {
      const month = parseMonthText(part.month ?? '')
      return { type: 'newPayment', kind: 'rent', ...(month.kind === 'month' ? { designatedMonth: month.key } : {}) }
    }
    case 'settlement': return { type: 'newPayment', kind: 'settlement', ...(part.settlement ? { designatedSettlement: part.settlement } : {}) }
    case 'claim': return part.claim ? { type: 'newPayment', kind: 'tenantClaim', designatedClaim: part.claim } : null
    case 'depositReceived': return { type: 'deposit', kind: 'received' }
    case 'depositRefunded': return { type: 'deposit', kind: 'refunded' }
    case 'depositHandedOver': return { type: 'deposit', kind: 'handedOver' }
    case 'existingPayment': return part.refId ? { type: 'existingPayment', paymentId: part.refId } : null
    case 'existingDeposit': return part.refId ? { type: 'existingDeposit', depositEntryId: part.refId } : null
    case null: return null
  }
}

// Die Wirkung eines Monats in einem Satz, am Feld, sobald einer eingetragen ist (#693).
export const BANK_MONTH_HINT = 'Mit Monat tilgt die Zahlung diesen Monat statt der ältesten offenen Forderung. Das ändert auch, was die Steuerübersicht als Miete und als Umlagen zählt.'

// Der Monat, den der Server für diesen Teil aus dem Zweck vorschlägt (#693), oder null. Steht er noch so im Feld, trägt
// es das Kennzeichen „Vorschlag aus dem Zweck“.
export function suggestedMonth(tx: BankTransactionView, part: Pick<RowPart, 'key'>): string | null {
  return initialRow(tx).parts.find((p) => p.key === part.key)?.month ?? null
}

// Warum eine Zeile keinen Vorschlag hat (#769), je Grund ein Satz. Fehlt die Angabe, gilt ein neutraler Satz. Nennt nur
// vorhandene Wege: die Auswahl der Zeile und das Feld „Mieter-IBAN“ in den Stammdaten.
export function noSuggestionText(tx: Pick<BankTransactionView, 'noSuggestion' | 'amountCents'> & Partial<Pick<BankTransactionView, 'reversal'>>, tenancies: readonly { id: string; label: string }[]): string {
  const why = tx.noSuggestion
  if (why === undefined) return 'Kein Mietverhältnis vorgeschlagen. Bitte wählen Sie das Mietverhältnis.'
  if (why.reason === 'ambiguous') {
    // Ab drei Mietverhältnissen nennt die Auswahl der Zeile sie; der Satz zählt nur.
    const labels = ambiguousTenancies(tx, tenancies).map((t) => t.label)
    const who = why.tenancyIds.length >= 3 || labels.length === 0 ? ` bei ${why.tenancyIds.length} Mietverhältnissen` : ` bei mehreren Mietverhältnissen: ${labels.join('; ')}`
    // Stufe 3 (#769): Ein als Miete gebuchter Eingang ist das Vorbild für den nächsten gleichen Betrag; nur bei Eingängen.
    const remember = tx.amountCents > 0 ? ' Wenn Sie ihn als Miete buchen, schlägt Mietfuchs einen späteren Eingang über genau denselben Betrag beim selben Mietverhältnis vor.' : ''
    return `Diese IBAN steht${who}. Der Betrag entscheidet nicht eindeutig. Bitte wählen Sie.${remember}`
  }
  // #1119: Die Miete führt ein anderes Programm; sie hier zu buchen, zählte sie doppelt.
  if (why.reason === 'rentElsewhere') {
    const label = tenancies.find((t) => t.id === why.tenancyIds[0])?.label
    return `${tx.amountCents < 0 ? 'Vermutlich eine Rücklastschrift' : 'Vermutlich eine Miete'}${label === undefined ? '' : ` von ${label}`}. Die Mieten dieses Objekts ziehen Sie in einem anderen Programm ein; legen Sie den Umsatz unter „Beiseitelegen“ beiseite. Ist es etwas anderes, wählen Sie das Mietverhältnis.`
  }
  // #1374: Die IBAN steht (auch) bei einem Mietverhältnis, dessen Objekt sich nicht rechnen lässt. Ohne dessen Soll wäre ein
  // Vorschlag für ein anderes geraten; den Satz mit dem Mietverhältnis ohne Einzug nennt die Seite oben.
  if (why.reason === 'unreadableStart') {
    const label = tenancies.find((t) => t.id === why.tenancyIds[0])?.label
    return `Kein Vorschlag: Die IBAN steht bei ${label ?? 'einem Mietverhältnis'}, und für dessen Objekt lässt sich nichts berechnen, weil bei einem Mietverhältnis der Einzug fehlt oder kein Datum ist. Tragen Sie ihn in den Stammdaten ein, oder wählen Sie das Mietverhältnis selbst.`
  }
  // #1512: eine Rückgabe ohne eindeutige Miete
  if (why.reason === 'returned') {
    if (tx.amountCents > 0) return `Eine Überweisung an den Mieter kam vermutlich zurück. Das ist keine Miete.${why.recordedRentOn ? ` Am ${germanDay(why.recordedRentOn)} ist eine Miete über denselben Betrag erfasst. Ist es diese Zahlung, löschen Sie sie im Mietkonto unter „Zahlungen“, bevor Sie den Umsatz buchen.` : ''} Wählen Sie die Art der Zahlung, die zurückkam, etwa „Nachzahlung oder Guthaben“ oder Kaution. Kam ein Guthaben zurück, wählen Sie danach im Mietkonto bei der Zahlung unter „Für Abrechnung“ die Abrechnung, sonst gilt es weiter als ausgezahlt.`
    if (why.rest) return 'Rest einer Rückgabe, vermutlich das Entgelt der Bank. Er ist keine Miete: Legen Sie ihn unter „Beiseitelegen“ beiseite. Tragen Sie es selbst, erfassen Sie es auf der Seite Kosten als „Nicht umlagefähig“. Verlangen Sie es vom Mieter, erfassen Sie dafür eine Forderung im Mietkonto.'
    return 'Eine Zahlung des Mieters ging vermutlich zurück, aber keine erfasste Miete passt eindeutig. Ging eine Miete zurück, wählen Sie „Miete“, bei einer Nachzahlung „Nachzahlung oder Guthaben“ mit der Abrechnung. Haben Sie selbst Geld ausgezahlt, wählen Sie, wofür.'
  }
  // #1558: „fehlt“ und „steht nirgends“ sind zwei Lagen; nur die zweite behebt die IBAN am Mietverhältnis
  if (tx.amountCents < 0 && isReturned(tx)) return `Eine Zahlung an Sie ging vermutlich zurück. ${why.reason === 'noIban' ? 'Der Umsatz nennt keine IBAN.' : 'Ihre IBAN steht bei keinem Mietverhältnis.'} War es eine Miete, wählen Sie das Mietverhältnis und die Art „Miete“.`
  // Ein Ausgang ohne Bezug ist meist ein Einkauf: Hier die IBAN beim Mietverhältnis einzutragen hieße, künftig jede Abbuchung
  // dorthin als Auszahlung an den Mieter vorzuschlagen.
  if (tx.amountCents < 0) return 'Ausgang ohne Bezug zu einem Mietverhältnis. Gehört er nicht zur Vermietung, legen Sie ihn unter „Beiseitelegen“ beiseite.'
  if (why.reason === 'noIban') return 'Der Umsatz nennt keine IBAN. Bitte wählen Sie das Mietverhältnis.'
  // Ohne jedes Mietverhältnis ist die Auswahl der Zeile leer: dann zuerst anlegen (#769).
  if (tenancies.length === 0) return 'Diese IBAN steht bei keinem Mietverhältnis. Legen Sie in den Stammdaten das Mietverhältnis an und tragen Sie die IBAN dort unter „Weitere Angaben“ bei „Mieter-IBAN“ ein, dann erkennt Mietfuchs sie.'
  return 'Diese IBAN steht bei keinem Mietverhältnis. Wählen Sie das Mietverhältnis aus; die IBAN tragen Sie in den Stammdaten beim Mietverhältnis unter „Weitere Angaben“ bei „Mieter-IBAN“ ein, dann erkennt Mietfuchs sie künftig.'
}

// Der Grund eines Vorschlags für die Spalte Ampel. Teilt er den Umsatz auf mehrere Mietverhältnisse auf (#769, die Mieten
// mehrerer Mietverhältnisse mit derselben IBAN in einer Überweisung), nennt der Satz sie mit ihren Beschriftungen; der
// Server kennt die Beschriftungen nicht. Sonst gilt sein Satz.
export function suggestionText(tx: Pick<BankTransactionView, 'suggestion'>, tenancies: readonly { id: string; label: string }[]): string {
  const s = tx.suggestion
  if (s === null) return ''
  // Nachprüfung 3: Gelb, weil der Betrag auch zu einem anderen Mietverhältnis mit dieser IBAN gehören kann: das erste mit
  // Beschriftung, bei mehreren „oder einem weiteren“. Kurz, die Spalte ist am Handy schmal.
  if (s.doubt) {
    const first = tenancies.find((t) => t.id === s.doubt?.tenancyIds[0])
    if (first === undefined) return s.reason
    return `${s.doubt.reason}. Der Betrag könnte auch zu ${first.label}${s.doubt.tenancyIds.length > 1 ? ' oder einem weiteren' : ''} gehören. Bitte prüfen Sie.`
  }
  const ids = [...new Set((s.parts ?? []).map((p) => p.tenancyId ?? s.tenancyId))]
  const named = ids.flatMap((id) => tenancies.filter((t) => t.id === id).slice(0, 1).map((t) => t.label))
  if (ids.length < 2 || named.length !== ids.length) return s.reason
  const list = `${named.slice(0, -1).join('; ')} und ${named[named.length - 1]}`
  return `Betrag wie die Monatsmieten von ${list} zusammen. Bitte prüfen Sie.`
}

// Die Mietverhältnisse, bei denen die IBAN eines mehrdeutigen Umsatzes steht (#769); sonst keine.
export function ambiguousTenancies<T extends { id: string }>(tx: Pick<BankTransactionView, 'noSuggestion'>, tenancies: readonly T[]): T[] {
  const why = tx.noSuggestion
  return why?.reason === 'ambiguous' ? tenancies.filter((t) => why.tenancyIds.includes(t.id)) : []
}

export function initialRow(tx: BankTransactionView): BankRow {
  const s = tx.suggestion
  const key = `${tx.id}:0`
  // Ein Vorschlag mit Teilen (#308, Miete und Nachzahlung) wird zur Aufteilung. Die Kennungen weiterer Teile tragen ein
  // „v“, damit sie nie mit denen von „+ weiterer Teil“ zusammenfallen (Zähler in BankOpenTable.tsx).
  if (s?.parts && s.parts.length > 0) {
    // #769: Bei einer Sammelüberweisung nennt jeder Teil sein Mietverhältnis; ohne Angabe gilt das des Vorschlags.
    const parts = s.parts.map((p, i): RowPart => ({ key: i === 0 ? key : `${tx.id}:v${i}`, tenancyId: p.tenancyId ?? s.tenancyId, ...rowTargetOf(p.target), amountCents: p.amountCents }))
    return { tx, parts, selected: false, setAside: null }
  }
  // #1512: Bei einer Rückgabe steht das Mietverhältnis fest, offen ist nur die Art
  const returned = tx.noSuggestion?.reason === 'returned' ? tx.noSuggestion.tenancyIds[0] ?? null : null
  const part: RowPart = s ? { key, tenancyId: s.tenancyId, ...rowTargetOf(s.target), amountCents: tx.openCents } : { key, tenancyId: returned, target: null, amountCents: tx.openCents }
  return { tx, parts: [part], selected: false, setAside: null }
}

// Warum eine Zeile so nicht buchbar ist, oder null. Ob die Teile den Umsatz übersteigen, sagt der Server.
export function rowProblem(row: BankRow): string | null {
  if (row.setAside) return null
  if (row.parts.some((p) => p.amountText !== undefined)) return 'Bitte prüfen Sie den Betrag eines Teils.'
  if (row.parts.some((p) => p.tenancyId !== null && p.target === 'claim' && !p.claim)) {
    return row.tx.openCents < 0 ? 'Bitte wählen Sie bei „Für Forderung“, welche zu viel gezahlte Forderung Sie erstatten.' : 'Bitte wählen Sie bei „Für Forderung“, auf welche Forderung der Mieter gezahlt hat.'
  }
  if (row.parts.some((p) => p.tenancyId === null || linkTargetOf(p) === null)) return 'Bitte wählen Sie Mietverhältnis und Art.'
  if (row.parts.some((p) => p.amountCents === 0)) return 'Ein Teil über 0 € lässt sich nicht buchen.'
  // Durchsicht #791: Das Betragsfeld zeigt den Betrag ohne Vorzeichen; ein Teil gegen die Richtung des Umsatzes fiele dort
  // nicht auf und scheiterte erst am Server.
  if (row.parts.some((p) => Math.sign(p.amountCents) !== Math.sign(row.tx.openCents))) return 'Ein Teil hat ein anderes Vorzeichen als der Umsatz. Bitte prüfen Sie die Beträge.'
  // Ein Text im Monatsfeld, der kein Monat ist, bucht nie still ohne Monat (#693).
  if (row.parts.some((p) => p.target === 'rent' && parseMonthText(p.month ?? '').kind === 'invalid')) return 'Bitte prüfen Sie den Monat laut Verwendungszweck.'
  return null
}

export function decisionsOf(rows: readonly BankRow[]): BankLinkDecision[] {
  return rows.filter((r) => r.selected && rowProblem(r) === null).map((r): BankLinkDecision => {
    if (r.setAside) return { transactionId: r.tx.id, setAside: r.setAside }
    return { transactionId: r.tx.id, parts: r.parts.map((p) => ({ tenancyId: p.tenancyId ?? '', amountCents: p.amountCents, target: linkTargetOf(p) ?? { type: 'newPayment', kind: 'rent' } })) }
  })
}

// Mit mehreren Teilen, und wo der Vorschlag nur einen Teil des Umsatzes nimmt (#1512, Rückgabe mit Entgelt der Bank)
export const showsAmounts = (row: BankRow): boolean => row.parts.length > 1 || (row.tx.suggestion?.parts?.length === 1)

// Einen Teil entfernen; bleibt nur einer, trägt er wieder den ganzen offenen Betrag (Durchsicht Teil 3, W1), bei einer Rückgabe
// mit Entgelt wieder den vorgeschlagenen: Sonst sähe die
// Zeile aus wie vor dem Aufteilen und buchte doch nur einen Teil.
export function removePart(row: BankRow, index: number): BankRow {
  const parts = row.parts.filter((_, k) => k !== index)
  const only = parts.length === 1 ? parts[0] : undefined
  if (only) {
    const { amountText: _drop, ...rest } = only
    return { ...row, parts: [{ ...rest, amountCents: (showsAmounts({ ...row, parts: [] }) ? row.tx.suggestion?.parts?.[0]?.amountCents : undefined) ?? row.tx.openCents }] }
  }
  return { ...row, parts: withFollowerRest(row, parts) }
}

// Der Rest für einen Folgeteil; nie gegen die Richtung des Umsatzes (Durchsicht #791: Teil 1 über dem Umsatz ergab sonst
// −150,00, angezeigt als „150,00“), dann 0.
const restOf = (row: BankRow, parts: readonly RowPart[]): number => {
  const rest = row.tx.openCents - parts.reduce((a, p) => a + p.amountCents, 0)
  return Math.sign(rest) === Math.sign(row.tx.openCents) ? rest : 0
}
// Ein unberührter Folgeteil bekommt den Rest der übrigen Teile.
function withFollowerRest(row: BankRow, parts: RowPart[]): RowPart[] {
  const follower = parts.findIndex((p) => p.followsRest)
  if (follower < 0) return parts
  const others = parts.filter((_, k) => k !== follower)
  return parts.map((p, k) => (k === follower ? { ...p, amountCents: restOf(row, others) } : p))
}

// „+ weiterer Teil“ (#791): Der neue Teil trägt den Rest und folgt ihm, solange sein eigener Betrag unberührt ist. Sonst
// stand bei einem ersten Teil über den vollen Betrag ein zweiter mit 0,00, der auch nach dem Kürzen des ersten so blieb.
export function addPart(row: BankRow, key: string): BankRow {
  return { ...row, parts: [...row.parts, { key, tenancyId: null, target: null, amountCents: restOf(row, row.parts), followsRest: true }] }
}

// Einen Teil ändern. Wer den Betrag eines Teils anfasst, beendet dessen Folgen; ändert sich der Betrag eines anderen
// Teils, bekommt ein folgender Teil den neuen Rest.
export function changePart(row: BankRow, index: number, patch: Partial<RowPart>): BankRow {
  const ownAmount = 'amountCents' in patch || 'amountText' in patch
  const parts = row.parts.map((p, k) => {
    if (k !== index) return p
    const next = { ...p, ...patch }
    // Durchsicht S2 zu #1035: Die gewählte Forderung gehört zum bisherigen Mietverhältnis.
    if ('tenancyId' in patch && patch.tenancyId !== p.tenancyId && !('claim' in patch)) delete next.claim
    if (next.amountText === undefined) delete next.amountText
    if (next.month === undefined) delete next.month
    if (ownAmount || next.followsRest === undefined) delete next.followsRest
    return next
  })
  return { ...row, parts: 'amountCents' in patch ? withFollowerRest(row, parts) : parts }
}

// Ob eine Zeile noch genau so steht, wie der Server sie vorschlägt.
export const isUntouched = (row: BankRow): boolean => row.setAside === null && JSON.stringify(row.parts) === JSON.stringify(initialRow(row.tx).parts)

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

// „Alle grünen übernehmen“ nimmt nur grüne Zeilen, die noch wie vorgeschlagen stehen (Durchsicht Teil 3, W3): Eine
// abweichende Wahl, etwa „gehört nicht zur Vermietung“, übergeht der Sammelknopf nie.
export const untouchedGreen = (rows: readonly BankRow[]): BankRow[] => rows.filter((r) => r.tx.suggestion?.light === 'green' && isUntouched(r))

// Was die Rückfrage dazu nennt: je Art eine Zeile mit Anzahl und Betrag (#1517), damit keine Kaution unbemerkt als Miete gilt.
export function greenKinds(rows: readonly BankRow[]): string[] {
  const parts = rows.flatMap((r) => r.parts)
  return BANK_TARGET_OPTIONS.flatMap((o) => {
    const own = parts.filter((p) => p.target === o.value)
    return own.length === 0 ? [] : [`${o.label}: ${plural(own.length, 'Umsatz', 'Umsätze')}, ${fmtEuro(own.reduce((a, p) => a + p.amountCents, 0))}`]
  })
}

const isReturned = (tx: Partial<Pick<BankTransactionView, 'noSuggestion' | 'reversal'>>): boolean =>
  tx.reversal === true || tx.noSuggestion?.reason === 'returned' || (tx.noSuggestion !== undefined && 'returned' in tx.noSuggestion)

// „Alle Ausgänge ohne Vorschlag beiseitelegen“ (Nachtrag 13.11.): nur Ausgänge ohne Vorschlag, die noch unberührt und
// nicht teilweise zugeordnet sind. Gedacht für das Konto nur für die Vermietung, auf dem jeder Ausgang einzeln steht. Ein
// Eingang ohne Vorschlag (etwa die erste Miete eines neuen Zahlers) bleibt offen, den soll jemand ansehen (Durchsicht). Ebenso
// eine Rückgabe (#1512): Beiseitegelegt gälte die zurückgegangene Miete weiter als bezahlt.
export const untouchedWithoutSuggestion = (rows: readonly BankRow[]): BankRow[] =>
  rows.filter((r) => r.tx.suggestion === null && r.tx.openCents < 0 && r.tx.links.length === 0 && !isReturned(r.tx) && isUntouched(r))

export const greenRows = (txs: readonly BankTransactionView[]): BankTransactionView[] => txs.filter((t) => t.suggestion?.light === 'green')

// Die Arten, die zur Richtung des Umsatzes passen; „verknüpfen“ nur, wenn der Server eine erfasste Buchung vorschlägt.
// Der gewählte Wert steht immer in der Liste, sonst zeigte das Auswahlfeld etwas anderes, als gesendet wird.
// Auf eine Forderung zahlt der Mieter (#1035); bei einem Ausgang nur, wenn das Mietverhältnis eine zu viel gezahlte hat
// (`refundable`), deren Erstattung er ist (#1086, Integrationsdurchsicht 0.27.0, S1). „An den Erwerber übergeben“ (#1169) nur,
// wo der Server die Übergabe zulässt (`mayHandOver`).
export const CLAIM_REFUND_LABEL = 'Forderung: Erstattung des zu viel Gezahlten'
export function targetOptionsFor(tx: BankTransactionView, chosen: RowTarget | null = null, refundable = false, withArrears = false, mayHandOver = false): { value: RowTarget; label: string }[] {
  const incoming = tx.openCents > 0
  const wanted = new Set<RowTarget>(['rent', 'settlement', ...(incoming ? ['claim' as const, 'depositReceived' as const] : [...(refundable ? ['claim' as const] : []), 'depositRefunded' as const, ...(mayHandOver ? ['depositHandedOver' as const] : [])])])
  const t = tx.suggestion?.target.type
  if (t === 'existingPayment') wanted.add('existingPayment')
  if (t === 'existingDeposit') wanted.add('existingDeposit')
  if (chosen) wanted.add(chosen)
  return BANK_TARGET_OPTIONS.filter((o) => wanted.has(o.value)).map((o) => (o.value !== 'claim' || (incoming && !withArrears) ? o : { ...o, label: incoming ? CLAIM_WITH_ARREARS_LABEL : CLAIM_REFUND_LABEL }))
}

const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

// Vorschau und Mitteilung beim Einlesen (Systemprüfung, Durchsicht): Der Satz des Servers sagt „übernommen“, gebucht wird
// aber erst unter „Offene Umsätze“. Beide Sätze entstehen deshalb hier aus den Zahlen der Antwort, mit demselben Wort:
// die Vorschau sagt, was das Einlesen tun wird, die Mitteilung, was geschah und was als Nächstes zu tun ist. Auf dem
// Mischkonto sind die gezählten Umsätze die der Vermietung.
export type ImportSummary = { stored: number; knownDays: number; pending: number; open?: number; settled?: number; alreadyImportedOn?: string; openDays?: BankOpenDays; foreign?: number; refused?: number; balances?: true }
// `csv`: Eine Umsatzliste ist kein Tagesauszug, der offene Tag kommt mit der nächsten Datei (#1018)
const importParts = (summary: ImportSummary, csv: boolean) => {
  const next = csv ? 'mit Ihrer nächsten Datei' : 'mit dem Tagesauszug'
  const { stored, knownDays, pending, open = 0, settled = 0 } = summary
  const more = [
    ...(knownDays > 0 ? [knownDays === 1 ? '1 Tag ist schon eingelesen' : `${knownDays} Tage sind schon eingelesen`] : []),
    ...(open > 0 ? [open === 1 ? '1 Umsatz mit offener Frage bleibt zurück' : `${open} Umsätze mit offener Frage bleiben zurück`] : []),
    ...(settled > 0 ? [settled === 1 ? '1 Umsatz stand schon da' : `${settled} Umsätze standen schon da`] : []),
    ...(pending > 0 ? [pending === 1 ? `1 Umsatz kommt ${next}` : `${pending} Umsätze kommen ${next}`] : []),
  ]
  return { count: stored === 1 ? '1 Umsatz' : `${stored} Umsätze`, more: more.length > 0 ? ` (${more.join(', ')})` : '' }
}
const alreadyImportedText = (iso: string): string => `Dieser Auszug wurde am ${germanDay(iso)} schon eingelesen.`
function previewText(summary: ImportSummary, csv = false): string {
  if (summary.alreadyImportedOn) return alreadyImportedText(summary.alreadyImportedOn)
  const { count, more } = importParts(summary, csv)
  const verb = summary.stored === 1 ? 'wird' : 'werden'
  return summary.stored > 0 ? `${count} ${verb} eingelesen; gebucht wird dabei noch nichts${more}.` : `${count} ${verb} eingelesen${more}.`
}
function doneText(summary: ImportSummary, csv = false): string {
  if (summary.alreadyImportedOn) return alreadyImportedText(summary.alreadyImportedOn)
  const { count, more } = importParts(summary, csv)
  if (summary.stored <= 0) return `${count} eingelesen${more}.`
  return `${count} eingelesen, gebucht ist noch nichts${more}. Ordnen Sie ${summary.stored === 1 ? 'ihn' : 'sie'} unter „Offene Umsätze“ zu und klicken Sie dort auf „Buchen“.`
}
// Ausgelassene Tage (#1018): Ohne den Hinweis begänne die nächste Datei womöglich erst danach, und die Umsätze fehlten unbemerkt
export function openDaysText(open: BankOpenDays): string {
  const shown = open.days.slice(0, 5).map((d) => `der ${germanDay(d)}`)
  const rest = open.days.length - shown.length
  return `Noch nicht eingelesen ${open.days.length === 1 ? 'ist' : 'sind'} ${andList([...shown, ...(rest > 0 ? [`${rest} weitere Tage`] : [])])}. Laden Sie die nächste Datei ab dem ${germanDay(open.from)} herunter, sonst fehlen Umsätze.`
}
// Buchungen in fremder Währung (#1387), nur Tag und Anzahl: Betrag und Währung nannte die Vorschau. Ob eine inzwischen in Euro
// dasteht, sieht der Vermieter nach und erledigt den Hinweis; `done` sind die Tage, die er so abgehakt hat.
export function foreignDaysView(all: readonly BankForeignDay[]): { text: string; lines: { day: string; text: string }[]; way: string; done: string[] } | null {
  if (all.length === 0) return null
  const days = all.filter((d) => !d.done)
  const total = days.reduce((sum, d) => sum + d.count, 0)
  const one = total === 1
  const line = ({ count, rest }: BankForeignDay): string => {
    const what = count === 1 ? 'ein Umsatz' : `${count} Umsätze`
    if (!rest) return `${what}, Betrag in Euro noch nicht bekannt`
    const amount = `ein ${rest.cents < 0 ? 'Ausgang' : 'Eingang'} von ${fmtEuro(Math.abs(rest.cents))}`
    if (rest.shared) return `${what}, laut den Salden mit den übrigen in fremder Währung vom ${germanDay(rest.fromDate)} bis ${germanDay(rest.toDate)} zusammen ${amount}`
    return count === 1 ? `laut den Salden ${amount}` : `${what}, laut den Salden zusammen ${amount}`
  }
  return {
    text: `${one ? 'Ein Auszug zeigt einen Umsatz in fremder Währung, den' : `Ihre Auszüge zeigen ${total} Umsätze in fremder Währung, die`} Mietfuchs daraus nicht in Euro übernehmen konnte:`,
    lines: days.map((d) => ({ day: d.day, text: `${germanDay(d.day)}: ${line(d)}` })),
    way: `${one ? 'Gehört er' : 'Gehört einer'} zur Vermietung, sehen Sie zuerst nach, ob er unter „Offene Umsätze“ oder „Erledigte Umsätze“ schon in Euro dasteht. Fehlt er, erfassen Sie ihn von Hand mit dem Betrag in Euro: Mieteingänge im Mietkonto mit „+ Zahlung anlegen“, Ausgaben auf der Seite „Kosten“, wenn sie dort nicht schon als Kostenposition stehen. Klicken Sie danach auf „Erledigt“, ebenso, wenn er nicht zur Vermietung gehört.${days.some((d) => !d.rest) ? ' Ist der Betrag noch nicht bekannt, lesen Sie zuerst einen Auszug mit Anfangs- und Endsaldo (MT940 oder camt.053) ein: Er kann den Umsatz noch in Euro bringen.' : ''}`,
    done: all.filter((d) => d.done).map((d) => d.day),
  }
}
const withOpen = (text: string, summary: ImportSummary): string => (summary.openDays ? `${text} ${openDaysText(summary.openDays)}` : text)
export const importPreviewText = (summary: ImportSummary, csv = false): string => withOpen(previewText(summary, csv) + (summary.balances ? ' Neu sind Anfangs- und Endsaldo: Damit prüft Mietfuchs, ob das Konto lückenlos eingelesen ist.' : ''), summary)
const foreignDoneText = (n: number): string => ` ${n === 1 ? 'Eine Buchung in fremder Währung ist nicht dabei; der Hinweis dazu steht' : `${n} Buchungen in fremder Währung sind nicht dabei; die Hinweise dazu stehen`} in der Karte „Konten“.`
export const importDoneText = (summary: ImportSummary, csv = false): string => withOpen(doneText(summary, csv) + (summary.balances ? ' Anfangs- und Endsaldo sind jetzt gemerkt; ob das Konto lückenlos eingelesen ist, steht in der Karte „Konten“.' : ''), summary) + (summary.foreign ? foreignDoneText(summary.foreign) : '')
  + (!summary.refused ? '' : ` ${summary.refused === 1 ? 'Ein Auszug ist nicht übernommen; der Hinweis dazu steht' : `${summary.refused} Auszüge sind nicht übernommen; die Hinweise dazu stehen`} in der Karte „Konten“.`)

// Abgelehnte Auszüge (#1409): welche Datei, welcher Zeitraum und wie der Hinweis wieder geht
export function refusedView(refused: readonly BankRefusedInfo[]): { text: string; lines: { id: string; text: string }[]; way: string } {
  const one = refused.length === 1
  return {
    text: `${one ? 'Diesen Auszug' : 'Diese Auszüge'} hat Mietfuchs nicht übernommen, weil Anfangssaldo, Umsätze und Endsaldo nicht zusammenpassten. Umsätze daraus können fehlen:`,
    lines: refused.map((r) => ({ id: r.id, text: `${r.fromDate === r.toDate ? germanDay(r.fromDate) : `${germanDay(r.fromDate)} bis ${germanDay(r.toDate)}`}, aus „${r.innerName ? `${r.innerName}“ in „` : ''}${r.fileName}“` })),
    way: `Laden Sie für diese Tage bei Ihrer Bank noch einmal einen Auszug mit Anfangs- und Endsaldo herunter (MT940 oder camt.053), wenn möglich über einen kürzeren Zeitraum, und lesen Sie ihn ein; sind alle Tage enthalten, geht der Hinweis von selbst. Haben Sie die Umsätze auf anderem Weg erfasst oder brauchen Sie die Tage nicht, klicken Sie auf „Erledigt“.`,
  }
}

// Wortlaut der Spec: nie „Einnahmen vollständig“, nur ob das Konto lückenlos eingelesen ist. Mit offener Frage (#1324) fehlt
// vielleicht ein Umsatz; dann schließen nur die Auszüge aneinander an.
export function coverageText(a: Pick<BankAccountInfo, 'coverage' | 'openLines' | 'foreignDays'>): string {
  const c = a.coverage
  const open = (r: { from: string; to: string }): string => `Die Auszüge vom ${germanDay(r.from)} bis ${germanDay(r.to)} schließen aneinander an, aber es sind noch Umsätze offen.`
  // #1403: Der Import, der diese Tage brachte, ist zurückgenommen. Geht jeder anderen Aussage vor, denn der Weg ist sicher
  if (c !== null && 'lost' in c) {
    const [first = '', last = first] = [c.lost.days[0], c.lost.days.at(-1)]
    const when = c.lost.days.length > 3 ? `von ${c.lost.days.length} Tagen zwischen ${germanDay(first)} und ${germanDay(last)}`
      : `vom ${c.lost.days.map(germanDay).join(', ').replace(/, ([^,]*)$/, ' und $1')}`
    return `Das Konto ist nicht lückenlos: Die Umsätze ${when} kamen aus einem Import, den Sie zurückgenommen haben. Lesen Sie „${c.lost.fileName}“ noch einmal ein, die Datei enthält sie.`
  }
  if (c !== null && 'from' in c && a.openLines?.length) return open(c)
  // #1384: In einem Auszug ergeben Anfangssaldo und eingelesene Umsätze nicht den Endsaldo. Ein Sachverhalt, eine Meldung: Sind
  // Umsätze offen (#1324), erklärt das die Differenz, und die Karte dazu nennt den Weg.
  if (c !== null && 'unbalanced' in c) {
    if (a.openLines?.length) return open(c.chain)
    const u = c.unbalanced
    const span = u.fromDate === u.toDate ? `vom ${germanDay(u.fromDate)}` : `vom ${germanDay(u.fromDate)} bis ${germanDay(u.toDate)}`
    // Neutral: Das Vorzeichen der Differenz sagt nicht, ob etwas fehlt oder doppelt dasteht (ein fehlender Ausgang macht sie
    // positiv). Der Weg nennt zuerst nur, was nichts kostet; zurücknehmen geht erst nach dem Lösen, und wer dabei die Zahlung
    // löscht, verliert sie. Die Schritte danach stehen ausführlich in der Anleitung (guides.ts, `bankStatement`).
    const k = u.candidate
    const direction = u.differenceCents > 0 ? 'Eingang' : 'Ausgang'
    // #1404: Der doppelte kam aus einer CSV-Datei oder einem Tagesbericht. Diese Datei ist zurückzunehmen; den Auszug noch einmal
    // einzulesen, hülfe nicht. Er kommt danach zuerst, damit beim Einlesen der anderen die Rückfrage kommt.
    if (k?.fileName) {
      const [times, real] = k.count === 2 ? ['zweimal', 'zwei Zahlungen'] : [`${k.count}-mal`, `${k.count} Zahlungen`]
      return `Im Auszug ${span} („${u.fileName}“) weichen die eingelesenen Umsätze um ${fmtEuro(Math.abs(u.differenceCents))} von den Salden ab: Am ${germanDay(k.bookingDate)} steht ein ${direction} über genau diesen Betrag ${times} da, mindestens einmal aus „${k.fileName}“. Prüfen Sie am Auszug Ihrer Bank, ob es wirklich ${real} waren.`
        + ` Steht dort eine weniger, sichern Sie Ihre Daten, lösen Sie die Zuordnungen der Umsätze aus „${k.fileName}“ mit „Lösen, Zahlung behalten“ und nehmen Sie diesen Import unten mit „Zurücknehmen …“ zurück. Lesen Sie danach zuerst „${u.fileName}“ und dann „${k.fileName}“ neu ein. Fragt die Vorschau nach diesem Umsatz, antworten Sie „Das ist eine Zahlung“ oder „Nein, weglassen“. Löschen Sie zuletzt im Mietkonto die Zahlung, die doppelt erfasst ist.`
    }
    // Auch zwei gleiche Umsätze können beide echt sein; der Satz fragt deshalb und rät nicht zum Löschen
    const hint = !k ? '' : ` Ein Anhaltspunkt: Am ${germanDay(k.bookingDate)} steht ein ${direction} über genau diesen Betrag ${k.count === 2 ? 'zweimal' : `${k.count}-mal`} mit demselben Text da. Prüfen Sie am Auszug Ihrer Bank, ob es wirklich ${k.count === 2 ? 'zwei' : k.count} waren.`
    return `Im Auszug ${span} („${u.fileName}“) weichen die eingelesenen Umsätze um ${fmtEuro(Math.abs(u.differenceCents))} von den Salden ab: Dort fehlt ein Umsatz, oder einer steht doppelt da.${hint}`
      + ' Lesen Sie die Datei zuerst noch einmal ein: Das holt einen fehlenden Umsatz nach und ändert sonst nichts. Bleibt der Hinweis, sichern Sie Ihre Daten, lösen Sie die Zuordnungen dieses Auszugs mit „Lösen, Zahlung behalten“, nehmen Sie ihn unten mit „Zurücknehmen …“ zurück und lesen Sie ihn neu ein; die Anleitung „Kontoauszug einlesen und Mieteingänge zuordnen“ nennt die Schritte.'
  }
  if (c === null) return 'Ob das Konto lückenlos eingelesen ist, lässt sich erst mit Auszügen sagen, die Anfangs- und Endsaldo nennen.'
  // #1387: Lückenlos wäre zu viel gesagt, solange dazwischen ein Hinweis zu fremder Währung offen ist. Der Tag kann neben dem
  // Auszug liegen, in dessen Salden die Buchung steckt; dann zählt dessen Zeitraum.
  if ('from' in c && a.foreignDays?.some((d) => !d.done && c.from <= (d.rest?.toDate ?? d.day) && (d.rest?.fromDate ?? d.day) <= c.to)) return `Die Auszüge vom ${germanDay(c.from)} bis ${germanDay(c.to)} schließen aneinander an, aber es ist noch ein Hinweis zu fremder Währung offen.`
  if ('from' in c) return `Konto lückenlos eingelesen vom ${germanDay(c.from)} bis ${germanDay(c.to)}.`
  // #1383: Zwei Auszüge überschneiden sich, aber der Saldo des späteren passt nicht zu den Umsätzen davor
  if (c.overlapping) {
    const days = c.gapAfter === c.gapBefore ? `am ${germanDay(c.gapAfter)}` : `vom ${germanDay(c.gapAfter)} bis ${germanDay(c.gapBefore)}`
    return `Zwei Auszüge überschneiden sich ${days}, ihre Salden passen aber nicht zu den eingelesenen Umsätzen. Fehlt dort ein Umsatz, lesen Sie einen Auszug ein, der diese Tage ganz enthält, etwa den Monatsauszug. Steht einer doppelt da, nennt Mietfuchs ihn bei diesem Konto eigens, mit dem Auszug, den Sie dafür zurücknehmen.`
  }
  return `Zwischen ${germanDay(c.gapAfter)} und ${germanDay(c.gapBefore)} fehlt ein Auszug oder die Salden schließen nicht an.`
}

// Umsätze mit offener Frage (#1324): was fehlt und wo man antwortet. Die Antwort gibt man beim Einlesen derselben Datei.
export function openLinesView(lines: readonly BankOpenLineInfo[]): { title: string; text: string; lines: { id: string; text: string }[]; way: string } {
  const total = lines.reduce((sum, l) => sum + l.count, 0)
  const files = [...new Set(lines.map((l) => `„${l.fileName}“`))]
  const what = (l: BankOpenLineInfo): string => l.amountCents === null
    ? (l.count === 1 ? 'ein Umsatz, der nicht zur Vermietung gehört' : `${l.count} Umsätze, die nicht zur Vermietung gehören`)
    : `${l.count > 1 ? `${l.count}-mal ` : ''}${fmtEuro(l.amountCents)}`
  return {
    title: total === 1 ? '1 Umsatz mit offener Frage' : `${total} Umsätze mit offener Frage`,
    text: total === 1 ? 'Dieser Umsatz ist nicht eingelesen, weil er vielleicht schon dasteht:' : 'Diese Umsätze sind nicht eingelesen, weil sie vielleicht schon dastehen:',
    lines: lines.map((l) => ({ id: l.id, text: `${germanDay(l.bookingDate)}: ${what(l)}` })),
    way: `Lesen Sie ${files.join(' und ')} noch einmal ein und beantworten Sie dort ${total === 1 ? 'die Frage' : 'die Fragen'}.`,
  }
}

// Doppelt gespeicherte Umsätze aus einem ZIP (#1324): Was los ist und was zu tun ist. Ohne Beweis durch die Salden ist es eine
// Frage. Ist aus dem Import schon gebucht, ließe er sich erst nach dem Lösen jeder Zuordnung zurücknehmen; kürzer ist es, nur
// die doppelten Umsätze zu berichtigen.
export function duplicatesView(d: BankDuplicates): { title: string; text: string; lines: string[]; way: string } {
  const one = d.transactions.length === 1
  const lines = d.transactions.map((t) => [`${germanDay(t.bookingDate)}: ${fmtEuro(t.amountCents)}`, t.counterpartyName, t.purpose].filter(Boolean).join(', ') + (t.times > 1 ? ` (${t.times}-mal gespeichert)` : ''))
  const cause = `In „${d.fileName}“ standen dieselben Tage in zwei Auszügen`
  const way = d.booked === 0
    ? `nehmen Sie den Import „${germanDay(d.fromDate)} bis ${germanDay(d.toDate)}, ${d.fileName}“ unten mit „Zurücknehmen …“ zurück und lesen Sie die Datei neu ein. Gebucht ist daraus noch nichts.`
    : 'öffnen Sie unter „Offene Umsätze“ die Liste „Erledigte Umsätze zeigen“. Ist ein Umsatz dort mehrfach gebucht, lösen Sie die überzähligen Zuordnungen mit „Lösen …“ und wählen Sie „Lösen und Zahlung löschen“. Danach stehen sie unter „Offene Umsätze“, dort wieder mit einem Vorschlag: Übernehmen Sie ihn nicht, sonst ist die Zahlung noch einmal gebucht. Wählen Sie bei „Beiseitelegen“ „Sonstiges“ und klicken Sie erst dann auf „Buchen“.'
  return d.certain
    ? {
        title: one ? 'Umsatz mehrfach gespeichert' : 'Umsätze mehrfach gespeichert',
        text: `${cause}, und eine frühere Version von Mietfuchs hat beide übernommen. Die Salden Ihrer Bank zeigen, dass ${one ? 'dieser Umsatz zu oft dasteht' : 'diese Umsätze zu oft dastehen'}.`,
        lines, way: `So berichtigen Sie es: Bitte ${way}`,
      }
    : {
        title: one ? 'Steht dieser Umsatz zu oft da?' : 'Stehen diese Umsätze zu oft da?',
        text: `Vielleicht standen in „${d.fileName}“ dieselben Tage in zwei Auszügen, und eine frühere Version von Mietfuchs hat beide übernommen. Bitte vergleichen Sie mit Ihrem Konto. Sind es dort wirklich mehrere gleiche Umsätze, müssen Sie nichts tun.`,
        lines, way: `Steht dort nur einer: Bitte ${way}`,
      }
}

// `extra`: der Text im Feld „Wie viele davon …“ bei mehreren gleichen Umsätzen
export type QuestionAnswer = { separate?: boolean; extra?: string; accept?: boolean; rental?: boolean; as?: 'rent' | 'deposit' | 'private'; tenancyId?: string; rememberPayer?: boolean; rememberAuto?: boolean }
export const questionKey = (q: BankImportQuestion): string => (q.type === 'account' ? `account:${q.iban ?? q.otherId ?? ''}` : `${q.type}:${q.key}`)

// Die Frage, ob zwei Auszüge denselben Umsatz zeigen (#1324): was dasteht und die beiden Antworten. `separate`: Die Antwort
// übernimmt den Umsatz zusätzlich.
const LINE_HINT = 'Sie können auch ohne Antwort einlesen: Dieser Umsatz bleibt dann zurück, steht unter „Konten“ als offen, und beim nächsten Einlesen der Datei wird wieder gefragt.'
// Ob eine Zahlung zum Privaten gehört, zeigt das Konto nicht: Dann hilft das Nachzählen nicht (#1459)
export const lineHintOf = (questions: readonly BankImportQuestion[]): string =>
  questions.every((q) => q.type !== 'line' || q.privateSum) ? LINE_HINT : `Sehen Sie auf Ihrem Konto nach, wie oft die Zahlung dort steht. ${LINE_HINT}`
type LineQuestion = Extract<BankImportQuestion, { type: 'line' }>
// Gefragt wird nach der Gesamtzahl, außer bei einer einzelnen Zeile mit höchstens einem Gegenstück: Dafür genügen zwei Antworten
const asksTotal = (q: LineQuestion): q is LineQuestion & { counted: number } => q.counted !== undefined && !q.others && (q.count > 1 || q.counted > 1 || (q.counted === 1 && !q.other))
export function lineQuestionView(q: LineQuestion): { title: string; text: string; places: string[]; options: { separate: boolean; label: string }[]; field?: string; hint?: string } {
  const who = (l: BankImportLine): string => l.counterpartyName ?? (l.counterpartyIban ? formatIban(l.counterpartyIban) : l.parts > 0 ? `Sammelbuchung mit ${l.parts} Posten` : 'ohne Namen')
  // Steckt das Gegenstück in einer Tagessumme, ist außer der Stelle nichts bekannt
  const known = (l: BankImportLine): boolean => l.counterpartyName !== null || l.counterpartyIban !== null || l.purpose !== '' || l.parts > 0
  const placeText = (l: BankImportLine): string => (known(l) || l === q ? `${l.place}: ${[who(l), l.purpose].filter(Boolean).join(', ')}` : l.place)
  const places = [...(q.other ? [q.other] : []), q, ...(q.also ?? [])].map(placeText)
  // Als Posten einer Sammelbuchung steht der Betrag dort nicht für sich (#1570)
  const inBatch = [q.other, q, ...(q.also ?? [])].find((l) => l?.batchCents !== undefined)?.batchCents
  const batchHint = inBatch === undefined ? '' : ` Auf Ihrem Konto kann der Betrag in der Sammelbuchung über ${fmtEuro(inBatch)} stecken.`
  // Wer auf seinem Konto nachsieht, zählt alle: Die Frage sagt deshalb, was schon da ist, und zählt es mit (#1449)
  if (asksTotal(q)) {
    return {
      title: `${germanDay(q.bookingDate)}: ${fmtEuro(q.amountCents)}`, places, options: [], field: 'Wie oft steht sie insgesamt auf Ihrem Konto?',
      text: q.counted > 0 ? `Mietfuchs hat diese Zahlung schon ${q.counted === 1 ? 'einmal' : `${q.counted}-mal`}, diese Datei mitgerechnet. Vielleicht gibt es sie öfter.${batchHint}` : `Diese Zahlung steht an mehreren Stellen. Vielleicht ist es immer dieselbe.${batchHint}`,
      hint: `Eine Zahl von ${q.counted} bis ${q.counted + q.count}.${q.counted > 0 ? ' Zählen Sie alle mit, auch schon eingelesene.' : ''}`,
    }
  }
  // Ob die Zahlung in der Tagessumme steckt, weiß auch der Vermieter nicht: Er entscheidet, ob sie zur Vermietung gehört (#1459)
  if (q.privateSum) {
    const text = `Ihre privaten Umsätze stehen in Mietfuchs nur als Tagessumme. ${q.count > 1 ? 'Diese Zahlungen könnten' : 'Diese Zahlung könnte'} schon darin stecken.`
    return q.count > 1
      ? { title: `${germanDay(q.bookingDate)}: ${q.count}-mal ${fmtEuro(q.amountCents)}`, text, places, options: [], field: 'Wie viele davon sollen einzeln übernommen werden?' }
      : { title: `${germanDay(q.bookingDate)}: ${fmtEuro(q.amountCents)}`, text: `${text} Soll sie einzeln übernommen werden?`, places, options: [{ separate: true, label: 'Ja, übernehmen' }, { separate: false, label: 'Nein, sie ist privat' }] }
  }
  const title = `${germanDay(q.bookingDate)}: ${q.count > 1 ? `${q.count}-mal ` : ''}${fmtEuro(q.amountCents)}`
  // Eine Datei nennt die Summe einer Sammelbuchung, die andere ihre einzelnen Beträge (#1570): Jede für sich sucht man auf dem Konto vergebens
  if (q.others) {
    const [first] = q.others
    const text = q.others.length > 1
      ? 'Der Betrag ist die Summe von Umsätzen, die an anderer Stelle einzeln stehen. Vielleicht ist es dasselbe Geld, als Sammelbuchung zusammengefasst.'
      : `Zusammen mit anderen ergibt ${q.count > 1 ? 'dieser Betrag' : 'dieser Umsatz'} genau die Buchung über ${fmtEuro(first?.amountCents ?? 0)}, die an anderer Stelle steht. Vielleicht ist es dasselbe Geld, einmal zusammengefasst und einmal einzeln.`
    const all = [...q.others.map((o) => `${placeText(o)} (${fmtEuro(o.amountCents)})`), ...places]
    return q.count > 1
      ? { title, text, places: all, options: [], field: 'Wie viele davon sind zusätzliche Zahlungen?' }
      : { title, text, places: all, options: [{ separate: false, label: 'Dasselbe Geld, weglassen' }, { separate: true, label: 'Zusätzliche Zahlung, übernehmen' }] }
  }
  // Viele gleiche Zeilen sind eine Frage mit Anzahl
  if (q.count > 1) {
    return q.other
      ? { title, text: `Diese ${q.count} gleichen Umsätze stehen an zwei Stellen. Vielleicht sind es dieselben.`, places, options: [], field: 'Wie viele davon sind zusätzliche Zahlungen?' }
      : { title, text: `Zwei Auszüge zeigen diesen Tag, aber nur in einem stehen diese ${q.count} gleichen Umsätze.`, places, options: [], field: 'Wie viele davon stehen auf Ihrem Konto?' }
  }
  return q.other
    ? {
        title, text: `Dieser Umsatz steht an zwei Stellen. Ist es derselbe?${batchHint}`, places,
        options: [{ separate: false, label: 'Das ist eine Zahlung' }, { separate: true, label: 'Das sind zwei Zahlungen' }],
      }
    : {
        title, text: 'Zwei Auszüge zeigen diesen Tag, aber nur in einem steht dieser Umsatz. Steht er auf Ihrem Konto?', places,
        options: [{ separate: true, label: 'Ja, übernehmen' }, { separate: false, label: 'Nein, weglassen' }],
      }
}

// Von wie viel bis wie viel die Antwort gehen darf
const rangeOf = (q: LineQuestion): [from: number, to: number] => (asksTotal(q) ? [q.counted, q.counted + q.count] : [0, q.count])

// Wie viele nach der eingetragenen Anzahl dazukommen; `null`: keine ganze Zahl im erlaubten Bereich, `undefined`: noch nichts eingetragen
function extraOf(q: LineQuestion, a: QuestionAnswer | undefined): number | null | undefined {
  const text = a?.extra?.trim() ?? ''
  if (text === '') return undefined
  const [from, to] = rangeOf(q)
  return /^\d{1,6}$/.test(text) && Number(text) >= from && Number(text) <= to ? Number(text) - from : null
}

// Jede andere Rückfrage braucht eine Antwort; „Mieteingang“ und „Kaution“ brauchen ein Mietverhältnis nur, wenn das Konto als Zahler
// gemerkt werden soll (#769).

// Die Sätze am Feld „Mietverhältnis“ des Einlesefensters (#769).
export const LATER_OPTION = 'später zuordnen'
export const LATER_HINT = 'Der Eingang steht danach unter „Offene Umsätze“ und wird dort zugeordnet.'
export const NO_TENANCY_YET = 'Noch kein Mietverhältnis angelegt; der Eingang steht danach unter „Offene Umsätze“.'
export function questionProblems(questions: readonly BankImportQuestion[], answers: Readonly<Record<string, QuestionAnswer>>): Problem[] {
  const out: Problem[] = []
  for (const q of questions) {
    const key = questionKey(q)
    if (q.type === 'line') { // ohne Antwort hält sie das Einlesen der übrigen Umsätze nicht auf
      if (extraOf(q, answers[key]) === null) {
        const [from, to] = rangeOf(q)
        // Auf dem Konto kann schon eine weitere stehen, die noch in keiner Datei war
        const more = asksTotal(q) && /^\d{1,6}$/.test(answers[key]?.extra?.trim() ?? '') && Number(answers[key]?.extra) > to
        // Mitgezählt ist auch, was mit dieser Datei sicher kommt
        const less = asksTotal(q) && /^\d{1,6}$/.test(answers[key]?.extra?.trim() ?? '') && Number(answers[key]?.extra) < from
        const text = `Bitte eine ganze Zahl von ${from} bis ${to}.${less ? ` ${from === 1 ? 'Eine hat' : `${from} hat`} Mietfuchs schon, diese Datei mitgerechnet.` : ''}${more ? ` Stehen mehr auf Ihrem Konto, tragen Sie ${to} ein; die übrigen kommen mit einer späteren Datei.` : ''}`
        out.push({ field: key, text, short: text })
      }
      continue
    }
    const a = answers[key]
    if (q.type === 'account') {
      if (a?.accept === undefined) out.push({ field: key, text: `Bitte sagen Sie, ob ${q.iban ? formatIban(q.iban) : q.otherId ?? 'das Konto'} Ihr Konto für Mieteingänge ist.`, short: 'Bitte wählen Sie.' })
    } else if (!a?.as) {
      out.push({ field: key, text: `Bitte sagen Sie, was der Eingang vom ${germanDay(q.bookingDate)} ist.`, short: 'Bitte wählen Sie.' })
    } else if (a.as !== 'private' && a.rememberPayer === true && !a.tenancyId) {
      // #769: Das Mietverhältnis ist nur nötig, um den Zahler zu merken. Sonst gilt „später zuordnen“: Der Server speichert
      // den Eingang auch ohne, und er steht danach unter „Offene Umsätze“.
      out.push({ field: key, text: `Zum Merken des Kontos wählen Sie bitte das Mietverhältnis zum Eingang vom ${germanDay(q.bookingDate)}, oder nehmen Sie den Haken bei „Dieses Konto als Zahler merken“ weg.`, short: 'Bitte wählen Sie das Mietverhältnis.' })
    }
  }
  return out
}

// Was am Fuß des Einlesefensters steht, solange „Einlesen“ gesperrt ist (#1524): die Stelle, die wirklich offen ist.
// `columnsOpen`, `fileOpen`: Spalten oder Rückfragen zur CSV-Datei selbst
export function importBlockText({ columnsOpen, fileOpen, questions, answers }: {
  columnsOpen: boolean; fileOpen: boolean; questions: readonly BankImportQuestion[]; answers: Readonly<Record<string, QuestionAnswer>>
}): string {
  if (columnsOpen) return 'Bitte prüfen Sie zuerst die Spalten.'
  if (fileOpen) return 'Bitte beantworten Sie zuerst die Rückfragen zur Datei.'
  const open = questionProblems(questions, answers)
  const account = questions.find((q) => q.type === 'account' && answers[questionKey(q)]?.accept === undefined)
  if (account?.type === 'account') return `Bitte wählen Sie noch unter „Konto“, ob ${account.iban ? formatIban(account.iban) : account.otherId ?? 'das Konto'} Ihr Konto für Mieteingänge ist.`
  const entries = questions.filter((q) => q.type === 'entry' && answers[questionKey(q)]?.as === undefined)
  const [entry] = entries
  if (entry?.type === 'entry') return entries.length === 1 ? `Bitte sagen Sie noch, was der Eingang vom ${germanDay(entry.bookingDate)} ist.` : `Bitte sagen Sie noch, was die ${entries.length.toLocaleString('de-DE')} offenen Eingänge sind.`
  const other = open.find((p) => !p.field?.startsWith('line:'))
  return other ? other.text : open.length > 0 ? 'Bitte berichtigen Sie zuerst die Anzahl.' : 'In dieser Datei ist nichts einzulesen.'
}

// Vorschläge des Servers stehen als Antwort in den Feldern, und „Einlesen“ bestätigt sie. Das muss dastehen, sonst hält man die
// Fragen für unbeantwortet (#1524). `null`, wenn keiner mehr unverändert ist.
export function prefilledText(questions: readonly BankImportQuestion[], answers: Readonly<Record<string, QuestionAnswer>>): string | null {
  const n = questions.filter((q) => {
    const a = answers[questionKey(q)]
    return q.type === 'entry' && q.suggestion && a?.as === 'rent' && a.tenancyId === q.suggestion.tenancyId
  }).length
  return n === 0 ? null : `${n === 1 ? 'Einen Eingang' : `${n.toLocaleString('de-DE')} Eingänge`} hat Mietfuchs schon beantwortet. Bitte prüfen Sie ${n === 1 ? 'den Vorschlag' : 'die Vorschläge'} unten. Gebucht wird beim Einlesen nichts; das Mietverhältnis können Sie danach unter „Offene Umsätze“ noch ändern.`
}
// #1559: Für die Gutschrift eines Versorgers passt keine der drei Antworten; der Satz nennt den Weg, eine Buchungsart dafür gibt es nicht.
export const REFUND_ENTRY_HINT = 'Eine Erstattung oder Gutschrift, etwa der Stadtwerke oder einer Versicherung, ist kein Mieteingang: Wählen Sie „privat“ und erfassen Sie sie auf der Seite Kosten als Kostenposition mit Minus, damit sie die Abrechnung mindert.'
export const LATER_ENTRY_HINT = 'Wissen Sie nur noch nicht, zu welchem Mietverhältnis ein Eingang gehört, wählen Sie „Mieteingang“ und lassen „später zuordnen“ stehen. Das holen Sie danach unter „Offene Umsätze“ nach.'

// Worin sich die beiden Antworten zum Konto unterscheiden (#1524). Der zweite Satz ist die Bestätigung, ohne die kein Konto jeden
// Umsatz speichert: Dass es auch private trifft, muss darin stehen.
export const ACCOUNT_MIXED_HINT = 'Darüber laufen auch private Umsätze. Mietfuchs fragt bei unbekannten Eingängen nach und merkt sich von Privatem nur die Tagessumme.'
export const ACCOUNT_RENTAL_HINT = 'Darüber läuft nichts Privates. Mietfuchs fragt nicht nach und speichert jeden Umsatz einzeln, auch einen privaten, falls doch einer dabei ist.'
export const ACCOUNT_DOUBT_HINT = 'Sind Sie unsicher, wählen Sie „Ja, mein Konto für Mieteingänge“. Umstellen können Sie das später in der Karte „Konten“.'

// Die Antworten als Entscheidungen für den Server.
export function importDecisionsOf(questions: readonly BankImportQuestion[], answers: Readonly<Record<string, QuestionAnswer>>): BankImportDecision[] {
  return questions.flatMap((q): BankImportDecision[] => {
    const a = answers[questionKey(q)]
    if (q.type === 'account') return a?.accept === undefined ? [] : [{ type: 'account' as const, iban: q.iban ?? q.otherId ?? '', accept: a.accept, ...(a.accept && a.rental ? { rental: true } : {}) }]
    if (q.type === 'line' && (asksTotal(q) || q.count > 1)) {
      const extra = extraOf(q, a)
      return extra === undefined || extra === null ? [] : [{ type: 'line' as const, key: q.key, separate: extra > 0, ...(extra > 0 ? { extra } : {}) }]
    }
    if (q.type === 'line') return a?.separate === undefined ? [] : [{ type: 'line' as const, key: q.key, separate: a.separate }]
    if (!a?.as) return []
    return [{ type: 'entry' as const, key: q.key, as: a.as, ...(a.tenancyId ? { tenancyId: a.tenancyId } : {}), ...(a.rememberPayer && (a.as === 'rent' || a.as === 'deposit') ? { rememberPayer: true } : {}) }]
  })
}

// Konto umbenennen und entfernen (#764). Die Bezeichnung prüft der Server genauso (db/bank.ts, `updateBankAccount`).
export const ACCOUNT_LABEL_PROBLEM = 'Bitte geben Sie dem Konto eine Bezeichnung mit höchstens 100 Zeichen.'
export const accountLabelProblem = (text: string): string | null => (text.trim() === '' || text.trim().length > 100 ? ACCOUNT_LABEL_PROBLEM : null)

// Warum sich ein Konto noch nicht entfernen lässt: Es hängen noch Importe daran (mit ihnen ihre Umsätze und Zuordnungen).
// `null`, wenn nichts mehr daran hängt. Das Zurücknehmen des letzten Imports lässt das Konto stehen.
export function accountRemoveBlock(a: Pick<BankAccountInfo, 'imports'>): string | null {
  const n = a.imports.length
  if (n === 0) return null
  return `${n === 1 ? 'Es hängt noch 1 eingelesener Auszug daran' : `Es hängen noch ${n} eingelesene Auszüge daran`}. Nehmen Sie zuerst alle Importe mit „Zurücknehmen …“ zurück; sind Umsätze daraus zugeordnet, lösen Sie diese Zuordnungen auf dieser Seite vorher.`
}
