// Vorwegabzug für Gewerbe (#1015) im Formular der Kostenposition: wann das Feld steht, die Auswahl, das Lesen der Eingabe
// und die Vorschau. Regel und Prüfung stehen in shared/commercialShare.ts, dieselben wie am Server; hier nur, was die
// Oberfläche dazu braucht.
import { BASIS_POINTS_FULL, allowsCommercialShare, basisPointsText, commercialClosedPartText, commercialDeduction, commercialShareProblem } from '../../shared/commercialShare.ts'
import { partShare } from '../../shared/splitPart.ts'
import { roundHalfAway } from '../../shared/vat.ts'
import type { CommercialShare, CostItem, Unit } from './types'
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
export type CommercialSource = { othersCents: number; stored?: CommercialShare | null }
const sameShare = (a: CommercialShare | null | undefined, b: CommercialShare | null | undefined): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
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
export function commercialSharePreview(form: { amount: string } & CommercialShareForm, part: CommercialPart | null = null): string | null {
  const read = readCommercialShare(form)
  const amountCents = parseEuro(form.amount)
  if (read === null || 'unreadable' in read || amountCents === null || amountCents === 0) return null
  const share = signed(read, amountCents)
  if (share.mode === 'amount' && part !== null && part.item.sourceId !== undefined && partShare(part.item, part.period) !== null) {
    if (Math.sign(share.amountCents) !== Math.sign(amountCents)) return null
    const { cents: deducted, uncappedCents } = commercialDeduction({ ...part.item, amountCents }, share, part.period)
    // Durchsicht K1: Fiele dem Teil nach Tagen mehr zu, als er kostet, sagt es die Vorschau wie `commercial-share.capped`.
    const capped = uncappedCents === deducted ? '' : ` (nach Tagen ${fmtEuro(uncappedCents)}, begrenzt auf den Betrag des Teils; das Gewerbe trägt ${fmtEuro(uncappedCents - deducted)} weniger, als der feste Betrag ergäbe)`
    return `${fmtEuro(deducted)} dieses Teils${capped}, ${fmtEuro(share.amountCents)} der ganzen Rechnung vorweg auf die Gewerbeeinheiten, ${fmtEuro(amountCents - deducted)} dieses Teils verteilt der Schlüssel unter den übrigen Einheiten.`
  }
  const deducted = share.mode === 'percent' ? roundHalfAway((amountCents * share.basisPoints) / BASIS_POINTS_FULL) : share.amountCents
  if (Math.abs(deducted) > Math.abs(amountCents) || (share.mode === 'percent' && (share.basisPoints <= 0 || share.basisPoints > BASIS_POINTS_FULL))) return null
  return `${fmtEuro(deducted)} vorweg auf die Gewerbeeinheiten, ${fmtEuro(amountCents - deducted)} verteilt der Schlüssel unter den übrigen Einheiten.`
}

// Ein fester Betrag ist brutto wie die Rechnung (Durchsicht S3): Zieht man ihn netto ab, trüge das Gewerbe die Steuer
// darauf nicht, und die übrigen Einheiten zahlten sie mit.
export const COMMERCIAL_AMOUNT_GROSS_HINT = 'Betrag brutto wie die Rechnung, also einschließlich Umsatzsteuer, wenn die Rechnung sie enthält.'

// Hinweis am Feld des Werts: die Vorschau, sonst der allgemeine Satz; beim festen Betrag dazu der Satz zur Steuer.
export function commercialValueHint(form: { amount: string } & CommercialShareForm, part: CommercialPart | null = null): string {
  const base = commercialSharePreview(form, part) ?? COMMERCIAL_SHARE_HINT
  return form.commercialMode === 'amount' ? `${base} ${COMMERCIAL_AMOUNT_GROSS_HINT}` : base
}

// Durchsicht S1: Liegt ein anderer Teil derselben Rechnung in einer abgeschlossenen Abrechnung, lehnt der Server jede
// Änderung des Vorwegabzugs ab (409); das Formular sagt es vorher mit demselben Satz, sobald die Eingabe vom gespeicherten
// Vorwegabzug abweicht. `closedLabels`: die Zeiträume dieser Teile in Worten.
export function commercialClosedNotice(form: { amount: string } & CommercialShareForm, stored: CommercialShare | null | undefined, closedLabels: readonly string[]): string | null {
  if (closedLabels.length === 0) return null
  const read = readCommercialShare(form)
  if (read !== null && 'unreadable' in read) return null
  const share = read === null ? null : signed(read, parseEuro(form.amount) ?? 0)
  if (sameShare(share, stored)) return null
  return commercialClosedPartText(closedLabels.join(', '))
}
