// Vorwegabzug für Gewerbe (#1015) im Formular der Kostenposition: wann das Feld steht, die Auswahl, das Lesen der Eingabe
// und die Vorschau. Regel und Prüfung stehen in shared/commercialShare.ts, dieselben wie am Server; hier nur, was die
// Oberfläche dazu braucht.
import { BASIS_POINTS_FULL, COMMERCIAL_SHARE_KEYS, allowsCommercialShare, basisPointsText, commercialClosedLabels, commercialClosedPartText, commercialDeduction, commercialShareProblem, sameShare, type CommercialClosedPart } from '../../shared/commercialShare.ts'
import { partShare } from '../../shared/splitPart.ts'
import { roundHalfAway } from '../../shared/vat.ts'
import { KEY_LABELS, type CommercialShare, type CostItem, type Unit } from './types'
import { fmtEuro, parseEuro } from './api'
import type { Problem } from './formProblems'

export type CommercialMode = '' | 'amount' | 'percent'
export type CommercialShareForm = { commercialMode: CommercialMode; commercialValue: string }

// Die Auswahl; jeder gespeicherte Wert steht darin, angezeigt wird also, was gespeichert ist.
export const COMMERCIAL_MODE_OPTIONS: readonly { value: CommercialMode; label: string }[] = [
  { value: '', label: 'Kein Vorwegabzug' },
  { value: 'percent', label: 'Prozentsatz der Rechnung' },
  { value: 'amount', label: 'Fester Betrag' },
]
export const commercialModeOf = (value: string): CommercialMode =>
  COMMERCIAL_MODE_OPTIONS.find((o) => o.value === value)?.value ?? ''

export const COMMERCIAL_SHARE_HINT = 'Zieht diesen Teil vorweg ab und gibt ihn den Gewerbeeinheiten; den Rest verteilt der Schlüssel unter den übrigen Einheiten.'

// Ob im Objekt eine Einheit irgendwann Gewerbe ist (Art oder Staffel der Art).
export const hasCommercialUnit = (units: readonly Pick<Unit, 'kind' | 'kindChanges'>[]): boolean =>
  units.some((u) => u.kind === 'gewerbe' || (u.kindChanges ?? []).some((c) => c.kind === 'gewerbe'))

// Das Feld steht bei einer Position, die einen Vorwegabzug tragen kann, wenn das Objekt eine Gewerbeeinheit hat oder die
// Position schon einen trägt (sonst verschwände eine gespeicherte Angabe unsichtbar).
export function showsCommercialShare(
  form: Pick<CostItem, 'category' | 'key'> & { operatingPower: string } & CommercialShareForm,
  units: readonly Pick<Unit, 'kind' | 'kindChanges'>[],
): boolean {
  const allowed = allowsCommercialShare({ category: form.category, key: form.key, operatingPower: form.operatingPower === '' ? null : 'included' })
  return allowed && (hasCommercialUnit(units) || form.commercialMode !== '')
}

// Die gespeicherte Angabe als Formular: ein Prozentsatz deutsch („12,5“), ein Betrag wie jedes Betragsfeld.
export function commercialFormOf(share: CommercialShare | undefined): CommercialShareForm {
  if (!share) return { commercialMode: '', commercialValue: '' }
  return share.mode === 'percent'
    ? { commercialMode: 'percent', commercialValue: basisPointsText(share.basisPoints) }
    : { commercialMode: 'amount', commercialValue: (share.amountCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
}

// Die Eingabe gelesen: `null` ohne Vorwegabzug, sonst die Angabe oder ein Satz, warum sie sich nicht lesen lässt. Ein
// Prozentsatz hat höchstens zwei Nachkommastellen (`parseEuro` liest sie als Hundertstel).
export function readCommercialShare(f: CommercialShareForm): CommercialShare | null | { unreadable: string } {
  if (f.commercialMode === '') return null
  const raw = f.commercialValue.trim()
  const hundredths = raw === '' ? null : parseEuro(raw)
  if (f.commercialMode === 'percent') {
    return hundredths === null ? { unreadable: 'Den Anteil für Gewerbe bitte als Prozentzahl angeben (z. B. 30 oder 12,5).' } : { mode: 'percent', basisPoints: hundredths }
  }
  return hundredths === null ? { unreadable: 'Den Betrag für Gewerbe bitte als Euro-Betrag angeben (z. B. 250,00).' } : { mode: 'amount', amountCents: hundredths }
}

// Was am Feld steht, wenn die Eingabe nicht gespeichert werden kann; sonst keine Meldung. Die Gutschrift vorher: Der
// Betrag folgt dem Vorzeichen der Position, ein positiver Eintrag bei einer Gutschrift wird als ihr Betrag gelesen.
// `source`: Bearbeitet das Formular einen Teil einer geteilten Rechnung, die Summe der übrigen Teile derselben Quelle;
// dann gilt als Grenze eines festen Betrags die ganze Rechnung (Teil im Formular plus die übrigen), wie am Server.
// `stored` ist der gespeicherte Vorwegabzug des Teils: Wie der Server prüft das Formular die Grenze nur, wenn sich die
// Angabe ändert (Durchsicht S2); nach dem Löschen eines Teils ist die Summe der übrigen kleiner als ein gespeicherter
// fester Betrag, und jedes Speichern des Teils (etwa einer Notiz) wäre sonst gesperrt.
// `others` (zweite Durchsicht, S2): die übrigen Teile mit Zeitraum, für die Vorschau; `carries` sagt, ob ein Teil nach
// Schlüssel und Kostenart einen Vorwegabzug tragen kann (sonst bleibt er ohne, wie am Server).
export type CommercialSourcePart = {
  item: Pick<CostItem, 'id' | 'amountCents' | 'category' | 'key' | 'operatingPower' | 'serviceFrom' | 'serviceTo' | 'sourceId' | 'commercialShare'>
  period: { from: string; to: string } | null
  label: string
  carries: boolean
}
export type CommercialSource = { othersCents: number; stored?: CommercialShare | null; others?: readonly CommercialSourcePart[] }
export function commercialShareProblems(
  form: Pick<CostItem, 'category' | 'key' | 'description'> & { operatingPower: string; amount: string } & CommercialShareForm,
  source: CommercialSource | null = null,
): Problem<'commercialShare'>[] {
  const read = readCommercialShare(form)
  if (read === null) return []
  const problem = 'unreadable' in read ? read.unreadable : (() => {
    const amountCents = parseEuro(form.amount) ?? 0
    const share = signed(read, amountCents)
    const whole = source === null ? {} : { sourceId: 'quelle', wholeCents: sameShare(share, source.stored) ? undefined : amountCents + source.othersCents }
    return commercialShareProblem({ ...form, ...whole, amountCents, operatingPower: form.operatingPower === '' ? null : 'included' }, share)
  })()
  return problem === null ? [] : [{ field: 'commercialShare', short: 'Bitte prüfen', text: `Vorwegabzug für Gewerbe: ${problem}` }]
}

// Bei einer Gutschrift tippt niemand ein Minus vor den Abzug; der Betrag bekommt das Vorzeichen der Rechnung.
export function signed(share: CommercialShare, amountCents: number): CommercialShare {
  return share.mode === 'amount' && amountCents < 0 && share.amountCents > 0 ? { mode: 'amount', amountCents: -share.amountCents } : share
}

// Die gespeicherte Position und ihr Abrechnungszeitraum, wenn das Formular eine bearbeitet: Ist sie ein Teil einer
// geteilten Rechnung (`sourceId`), trägt sie von einem festen Betrag nur den Tagesanteil ihres Zeitraums.
export type CommercialPart = {
  item: Pick<CostItem, 'category' | 'serviceFrom' | 'serviceTo' | 'sourceId'>
  period: { from: string; to: string }
}

// Die Vorschau unter dem Feld: wie viel vorweg geht und was verteilt wird. Leer, solange nichts zu rechnen ist.
// Am Teil einer geteilten Rechnung (Integrationsdurchsicht vor 0.26.0) rechnet sie mit dem Tagesanteil wie die Abrechnung
// (`commercialDeduction`) und nennt den Betrag dieses Teils und den der ganzen Rechnung; der Server schreibt den
// Vorwegabzug an alle Teile derselben Rechnung.
// Zweite Durchsicht, S2: Übrige Teile, die keinen Vorwegabzug tragen können (Schlüssel direkt, andere Kostenart), bleiben
// ohne; die Vorschau rechnet die Summe nur über die Teile, die ihn tragen, und nennt die übrigen in einem Satz.
export function commercialSharePreview(form: { amount: string } & CommercialShareForm, part: CommercialPart | null = null, source: CommercialSource | null = null): string | null {
  const read = readCommercialShare(form)
  const amountCents = parseEuro(form.amount)
  if (read === null || 'unreadable' in read || amountCents === null || amountCents === 0) return null
  const share = signed(read, amountCents)
  const others = part?.item.sourceId !== undefined ? source?.others ?? [] : []
  const without = others.filter((o) => !o.carries)
  // Dritte Durchsicht, K1: Ohne Änderung am Teil bleibt jeder andere, wie er gespeichert ist; eine Änderung gleicht der
  // Server an allen an, die ihn tragen (`commercialChangingParts`). Abweichende nennt die Vorschau.
  const changed = source !== null && !sameShare(source.stored, share)
  const differing = others.filter((o) => o.carries && !changed && !sameShare(o.item.commercialShare, share))
  const notCarried = [without.length === 0 ? '' : withoutSentence(without), ...differing.map(differingSentence)].filter((t) => t !== '').map((t) => ` ${t}`).join('')
  if (share.mode === 'amount' && part !== null && part.item.sourceId !== undefined && partShare(part.item, part.period) !== null) {
    if (Math.sign(share.amountCents) !== Math.sign(amountCents)) return null
    const { cents: deducted, uncappedCents } = commercialDeduction({ ...part.item, amountCents }, share, part.period)
    // Durchsicht K1: Fiele dem Teil nach Tagen mehr zu, als er kostet, sagt es die Vorschau wie `commercial-share.capped`.
    const capped = uncappedCents === deducted ? '' : ` (nach Tagen ${fmtEuro(uncappedCents)}, begrenzt auf den Betrag des Teils; das Gewerbe trägt ${fmtEuro(uncappedCents - deducted)} weniger, als der feste Betrag ergäbe)`
    // Dritte Durchsicht, K2: die Summe der Beträge, die wirklich abgezogen werden, also nach der Kappung je Teil. Ohne
    // Angaben zu den übrigen Teilen (`source`) bleibt es beim festen Betrag.
    const carrying = others.filter((o) => o.carries && !differing.includes(o))
    const sum = carrying.reduce((total, o) => total + (o.period === null ? 0 : commercialDeduction(o.item, share, o.period).cents), deducted)
    const whole = source === null
      ? `${fmtEuro(share.amountCents)} der ganzen Rechnung`
      : without.length === 0 && differing.length === 0
        ? `${fmtEuro(sum)} der ganzen Rechnung`
        : `zusammen ${fmtEuro(sum)} über die Teile, die ihn tragen,`
    return `${fmtEuro(deducted)} dieses Teils${capped}, ${whole} vorweg auf die Gewerbeeinheiten, ${fmtEuro(amountCents - deducted)} dieses Teils verteilt der Schlüssel unter den übrigen Einheiten.${notCarried}`
  }
  const deducted = share.mode === 'percent' ? roundHalfAway((amountCents * share.basisPoints) / BASIS_POINTS_FULL) : share.amountCents
  if (Math.abs(deducted) > Math.abs(amountCents) || (share.mode === 'percent' && (share.basisPoints <= 0 || share.basisPoints > BASIS_POINTS_FULL))) return null
  return `${fmtEuro(deducted)} vorweg auf die Gewerbeeinheiten, ${fmtEuro(amountCents - deducted)} verteilt der Schlüssel unter den übrigen Einheiten.${notCarried}`
}

// „Der Teil 2026 (Schlüssel „Direktzuordnung“) trägt keinen Vorwegabzug.“, bei mehreren „Die Teile … tragen …“.
function withoutSentence(parts: readonly CommercialSourcePart[]): string {
  const named = parts.map((p) => `${p.label} (${whyNotCarried(p.item)})`)
  const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} und ${named[named.length - 1]}`
  return named.length === 1 ? `Der Teil ${list} trägt keinen Vorwegabzug.` : `Die Teile ${list} tragen keinen Vorwegabzug.`
}
// „Der Teil 2025 hat keinen Vorwegabzug.“ bzw. „… einen anderen Vorwegabzug.“ (dritte Durchsicht, K1).
function differingSentence(p: CommercialSourcePart): string {
  return `Der Teil ${p.label} hat ${p.item.commercialShare === undefined ? 'keinen' : 'einen anderen'} Vorwegabzug.`
}
function whyNotCarried(c: CommercialSourcePart['item']): string {
  if (!COMMERCIAL_SHARE_KEYS.includes(c.key)) return `Schlüssel „${KEY_LABELS[c.key]}“`
  if (c.operatingPower !== undefined) return 'Betriebsstrom'
  return `Kostenart „${c.category}“`
}

// Ein fester Betrag ist brutto wie die Rechnung (Durchsicht S3): Zieht man ihn netto ab, trüge das Gewerbe die Steuer
// darauf nicht, und die übrigen Einheiten zahlten sie mit.
export const COMMERCIAL_AMOUNT_GROSS_HINT = 'Betrag brutto wie die Rechnung, also einschließlich Umsatzsteuer, wenn die Rechnung sie enthält.'

// Hinweis am Feld des Werts: die Vorschau, sonst der allgemeine Satz; beim festen Betrag dazu der Satz zur Steuer.
export function commercialValueHint(form: { amount: string } & CommercialShareForm, part: CommercialPart | null = null, source: CommercialSource | null = null): string {
  const base = commercialSharePreview(form, part, source) ?? COMMERCIAL_SHARE_HINT
  return form.commercialMode === 'amount' ? `${base} ${COMMERCIAL_AMOUNT_GROSS_HINT}` : base
}

// Durchsicht S1 (zweite Durchsicht S1 und Kann): Liegt ein Teil derselben Rechnung, auch der bearbeitete, in einer
// abgeschlossenen Abrechnung, lehnt der Server eine Änderung ab, die ihn träfe (409); das Formular sagt es vorher mit
// demselben Satz. Verglichen wird wie am Server mit den Werten der Teile (`commercialClosedLabels`): Trägt der
// abgeschlossene Teil schon den eingegebenen Wert, ändert sich an ihm nichts, und es gibt keine Warnung.
// `stored`: der gespeicherte Vorwegabzug des bearbeiteten Teils (dritte Durchsicht, S1). Gleicht ihm die Eingabe, ändert
// der Server nichts und speichert; dann keine Warnung. Das Feld steht nur, wenn der Teil einen tragen kann.
export function commercialClosedNotice(form: { amount: string } & CommercialShareForm, closedParts: readonly CommercialClosedPart[], stored: CommercialShare | null): string | null {
  if (closedParts.length === 0) return null
  const read = readCommercialShare(form)
  if (read !== null && 'unreadable' in read) return null
  const labels = commercialClosedLabels({ share: stored, carries: true }, closedParts, read === null ? null : signed(read, parseEuro(form.amount) ?? 0))
  return labels.length === 0 ? null : commercialClosedPartText(labels.join(', '))
}
