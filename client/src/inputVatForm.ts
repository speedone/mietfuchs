// Enthaltene Umsatzsteuer an der Kostenposition (#316, Plan S1-4.3, Spezifikation Abschnitt 4 „An der Kostenposition“,
// 6.1, 15.1). Rein, ohne React; InputVatField rendert nur. **Wer keine Umsatzsteuer hat, sieht nichts**: Das Feld steht
// nur im Objekt mit einem Mietverhältnis mit Umsatzsteuer im Zeitraum der Position, oder wenn schon eine Angabe gespeichert
// ist (`showsInputVat`). Leer heißt „nicht angegeben“; die Abrechnung meldet das (S1-6a), hier wird nichts erzwungen.
//
// „19 % herausrechnen“ ist round(Betrag × 19 / 119) (UStAE 10.1 Abs. 3 Satz 4: Entgelt = Betrag ohne Steuer). Die Sätze
// der Knöpfe kommen aus dem Register am Rechnungsdatum, sonst am Ende des Leistungszeitraums (E25). „Aus Teilbeträgen“:
// Netto je Satz, Steuer je Satz round(netto × Satz / 100), Netto und Steuer zusammen treffen den Betrag.
import type { CostItem, CostKey, Tenancy, Unit, VatByRate } from './types'
import { fmtEuro, parseEuro } from './api'
import { valueAt } from '../../shared/law/register.ts'
import { ustgReducedRate, ustgStandardRate } from '../../shared/law/ustg.ts'
import { hasVatTenancyIn, inputVatAssumedNone, isMunicipalCategory, roundHalfAway } from '../../shared/vat.ts'

export type InputVatChoice = '' | 'amount' | 'rate' | 'none' | 'parts'
export type InputVatPartForm = { rate: number; net: string }
// `saved` (Durchsicht S1-4, I8): die gespeicherte Steuer mit dem Betrag, zu dem sie gehört. Solange Betrag und Auswahl
// unverändert sind, gibt `inputVatOf` sie zurück, wie sie steht: Ein Teil einer aufgeteilten Rechnung trägt seinen Anteil
// (`splitInputVatParts`), der aus dem Betrag des Teils neu gerechnet um einen Cent abwiche oder die Probe der Teilbeträge
// nicht bestünde.
export type InputVatForm = { choice: InputVatChoice; amount: string; rate: number | null; parts: InputVatPartForm[]; invoiceDate: string; saved?: InputVatSaved }
export type InputVat = { inputVatCents: number | null; inputVatByRate: VatByRate[] | null }
export type InputVatSaved = InputVat & { amountCents: number }

export const EMPTY_INPUT_VAT_FORM: InputVatForm = { choice: '', amount: '', rate: null, parts: [], invoiceDate: '' }
export const INPUT_VAT_LABEL = 'Darin enthaltene Umsatzsteuer'
export const INVOICE_DATE_LABEL = 'Rechnungsdatum'
export const INPUT_VAT_HINT = 'Leer heißt „nicht angegeben“. Mietfuchs braucht die Angabe für die Abrechnung an Mieter mit Umsatzsteuer, rechnet mit Ihren Angaben und ersetzt keine Steuerberatung.'
// Spezifikation 6.1: entscheidend ist der Aussteller, nicht die Kostenart; deshalb keine Vermutung im Text.
// #889: Hinweise am Feld „Betrag €“ der Kostenposition. Ohne Feld zur Umsatzsteuer steht nur die Gutschrift (wie bisher).
export const CREDIT_HINT = 'Eine Gutschrift mit Minus eintragen, z. B. -54,00.'
// Durchsicht: kein „also mit Umsatzsteuer“ (Grundsteuer, Versicherung, Kleinunternehmer bekämen sonst 19 % aufgeschlagen)
// und kein „wie auf dem Beleg“ (ein Teil einer aufgeteilten Rechnung trägt nur seinen Anteil).
export const GROSS_AMOUNT_HINT = 'Brutto, also mit der Umsatzsteuer, die der Beleg ausweist, nicht netto. Weist er keine aus (etwa Grundsteuer, Versicherung, Kleinunternehmer), gilt der Betrag, wie er dasteht. Die enthaltene Steuer rechnet Mietfuchs mit Ihrer Angabe unter „Darin enthaltene Umsatzsteuer“ heraus.'
export const NACHTRAGEN_NOTE = 'Positionen ohne Angabe ergänzen Sie gesammelt über „Umsatzsteuer nachtragen …“ an der Karte der Kostenpositionen.'
export const MUNICIPAL_ASK = 'Weist der Bescheid oder die Rechnung Umsatzsteuer aus? Entscheidend ist, wer sie ausstellt, nicht die Kostenart. Tragen Sie ein, was dort steht.'
export const INPUT_VAT_CHOICE_OPTIONS: readonly { value: InputVatChoice; label: string }[] = [
  { value: '', label: 'nicht angegeben' },
  { value: 'none', label: 'keine' },
  { value: 'rate', label: 'herausgerechnet mit Satz' },
  { value: 'amount', label: 'Betrag' },
  { value: 'parts', label: 'aus Teilbeträgen' },
]

// Gebühren (E13, Spezifikation 6.1): Müll, Straßenreinigung, Niederschlagswasser, Wasser/Abwasser. Nie still vorbelegt,
// stattdessen die Frage nach dem Bescheid (`vat.municipal-ask`).
export const municipalAsk = (category: string): boolean => isMunicipalCategory(category)

// „keine“ vorbelegt (6.1, 15.1): Grundsteuer, Versicherung und Schlüssel „laut Gemeinschaftsabrechnung“ (dieser auch bei
// einer Gebühr). Dieselbe Regel, nach der die Abrechnung eine Position ohne Angabe nicht meldet (shared/vat.ts).
export const presetNone = (item: { category: string; key: CostKey | '' }): boolean => inputVatAssumedNone(item)

const rateOn = (param: typeof ustgStandardRate, day: string, fallback: number): number => {
  try {
    return valueAt(param, day)
  } catch {
    return fallback
  }
}
const isDay = (v: string | null | undefined): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

// E25: Regelsatz und ermäßigter Satz am Rechnungsdatum, sonst am Ende der Leistung, sonst am Ende des Zeitraums. Bei
// Wasser/Abwasser steht der ermäßigte zuerst (§ 12 Abs. 2 Nr. 1 UStG mit Anlage 2 Nr. 34, Wasser), vorausgewählt ist nie
// einer.
export function rateButtons(category: string, at: { invoiceDate: string; serviceTo: string | null | undefined; periodTo: string }): { rate: number; label: string }[] {
  const day = isDay(at.invoiceDate) ? at.invoiceDate : isDay(at.serviceTo) ? at.serviceTo : at.periodTo
  const standard = rateOn(ustgStandardRate, day, 19)
  const reduced = rateOn(ustgReducedRate, day, 7)
  const buttons = [standard, reduced].map((rate) => ({ rate, label: `${rate} % herausrechnen` }))
  return category === 'Wasser/Abwasser' ? buttons.reverse() : buttons
}

const euroText = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Mit `amountCents` merkt sich das Formular die gespeicherte Steuer (`saved`).
export function inputVatFormOf(stored: Partial<Pick<CostItem, 'inputVatCents' | 'inputVatByRate' | 'invoiceDate' | 'amountCents'>>): InputVatForm {
  const form = choiceOf(stored)
  const cents = stored.inputVatCents ?? null
  if (cents === null || typeof stored.amountCents !== 'number') return form
  return { ...form, saved: { amountCents: stored.amountCents, inputVatCents: cents, inputVatByRate: stored.inputVatByRate ?? null } }
}

function choiceOf(stored: Partial<Pick<CostItem, 'inputVatCents' | 'inputVatByRate' | 'invoiceDate'>>): InputVatForm {
  const invoiceDate = stored.invoiceDate ?? ''
  const cents = stored.inputVatCents ?? null
  const rates = stored.inputVatByRate ?? null
  if (cents === null) return { ...EMPTY_INPUT_VAT_FORM, invoiceDate }
  if (cents === 0 && rates === null) return { ...EMPTY_INPUT_VAT_FORM, choice: 'none', invoiceDate }
  const only = rates?.length === 1 ? rates[0] : undefined
  if (only !== undefined && only.included) return { ...EMPTY_INPUT_VAT_FORM, choice: 'rate', rate: only.rate, invoiceDate }
  if (rates !== null && rates.every((r) => !r.included)) {
    return { ...EMPTY_INPUT_VAT_FORM, choice: 'parts', parts: rates.map((r) => ({ rate: r.rate, net: euroText(r.netCents) })), invoiceDate }
  }
  return { ...EMPTY_INPUT_VAT_FORM, choice: 'amount', amount: euroText(cents), invoiceDate }
}

const outOfRange = (vat: number, amount: number): boolean => (amount >= 0 ? vat < 0 || vat > amount : vat > 0 || vat < amount)

// Die Auswahl ohne Rechnungsdatum: Das Datum ändert die Steuer nicht.
const choiceKey = (f: InputVatForm): string => JSON.stringify([f.choice, f.amount, f.rate, f.parts.map((p) => [p.rate, p.net])])
const unchanged = (f: InputVatForm, amountCents: number): InputVat | null => {
  const s = f.saved
  if (s === undefined || s.amountCents !== amountCents || choiceKey(f) !== choiceKey(choiceOf(s))) return null
  return { inputVatCents: s.inputVatCents, inputVatByRate: s.inputVatByRate }
}

export function inputVatOf(f: InputVatForm, amountCents: number): InputVat | { problem: string } {
  const kept = unchanged(f, amountCents)
  if (kept !== null) return kept
  switch (f.choice) {
    case '':
      return { inputVatCents: null, inputVatByRate: null }
    case 'none':
      return { inputVatCents: 0, inputVatByRate: null }
    case 'rate': {
      if (f.rate === null) return { problem: 'Umsatzsteuer: Wählen Sie den Satz, mit dem die Steuer herausgerechnet wird.' }
      const vat = roundHalfAway((amountCents * f.rate) / (100 + f.rate))
      return { inputVatCents: vat, inputVatByRate: [{ rate: f.rate, included: true, netCents: amountCents - vat, vatCents: vat }] }
    }
    case 'amount': {
      const vat = parseEuro(f.amount)
      if (vat === null) return { problem: 'Umsatzsteuer: Geben Sie den Betrag in Euro an, etwa 38,00.' }
      const signed = amountCents < 0 && vat > 0 ? -vat : vat
      if (outOfRange(signed, amountCents)) return { problem: 'Umsatzsteuer: Die enthaltene Umsatzsteuer liegt zwischen 0 € und dem Betrag der Rechnung.' }
      return { inputVatCents: signed, inputVatByRate: null }
    }
    case 'parts': {
      const rows: VatByRate[] = []
      for (const p of f.parts) {
        const net = parseEuro(p.net)
        if (net === null) return { problem: `Umsatzsteuer: Geben Sie das Netto zu ${p.rate} % in Euro an.` }
        rows.push({ rate: p.rate, included: false, netCents: net, vatCents: roundHalfAway((net * p.rate) / 100) })
      }
      if (rows.length === 0) return { problem: 'Umsatzsteuer: Tragen Sie mindestens einen Teilbetrag ein.' }
      const gross = rows.reduce((s, r) => s + r.netCents + r.vatCents, 0)
      if (gross !== amountCents) return { problem: `Umsatzsteuer: Die Teilbeträge ergeben mit Steuer ${fmtEuro(gross)}, die Rechnung lautet auf ${fmtEuro(amountCents)}. Bitte prüfen Sie die Teilbeträge.` }
      const vat = rows.reduce((s, r) => s + r.vatCents, 0)
      return { inputVatCents: vat, inputVatByRate: rows }
    }
  }
}

// Hat das Objekt ein Mietverhältnis mit Umsatzsteuer im Zeitraum? Dieselbe Regel wie der Eingang (shared/vat.ts).
export { hasVatTenancyIn }

export function showsInputVat(
  propertyHasVatTenancyIn: (from: string, to: string) => boolean,
  item: Partial<Pick<CostItem, 'serviceFrom' | 'serviceTo' | 'inputVatCents'>>,
  period: { from: string; to: string },
): boolean {
  if (item.inputVatCents != null) return true
  const from = isDay(item.serviceFrom) && isDay(item.serviceTo) ? item.serviceFrom : period.from
  const to = isDay(item.serviceFrom) && isDay(item.serviceTo) ? item.serviceTo : period.to
  return propertyHasVatTenancyIn(from, to)
}

// ---------- Sammelerfassung (Stelle 68, UstNachtragen) ----------
// Alle Positionen des Zeitraums, für die das Feld erscheint, mit ihrer Angabe; ohne Angabe bei Grundsteuer, Versicherung
// und Gemeinschaftsabrechnung „keine“ vorbelegt (sichtbar, gespeichert erst mit „Speichern“). Gesendet wird nur, was
// sich gegenüber dem Gespeicherten ändert, alles in einem Rumpf (`PUT /api/cost-items/input-vat`, eine Gruppe im Verlauf).
export type NachtragenRow = {
  id: string; description: string; category: string; key: CostKey; amountCents: number; serviceTo: string | null
  form: InputVatForm; saved: InputVat & { invoiceDate: string | null }
}
export type NachtragenItem = InputVat & { id: string; invoiceDate: string | null }

export function nachtragenRows(items: readonly CostItem[], propertyHasVatTenancyIn: (from: string, to: string) => boolean, period: { key: string; from: string; to: string }): NachtragenRow[] {
  return items.filter((c) => c.period === period.key && showsInputVat(propertyHasVatTenancyIn, c, period)).map((c) => {
    const stored = inputVatFormOf(c)
    const form = stored.choice === '' && presetNone({ category: c.category, key: c.key }) ? { ...stored, choice: 'none' as const } : stored
    return {
      id: c.id, description: c.description, category: c.category, key: c.key, amountCents: c.amountCents, serviceTo: c.serviceTo ?? null, form,
      saved: { inputVatCents: c.inputVatCents ?? null, inputVatByRate: c.inputVatByRate ?? null, invoiceDate: c.invoiceDate ?? null },
    }
  })
}

export function nachtragenBody(rows: readonly NachtragenRow[]): { body: { items: NachtragenItem[] } } | { problems: { id: string; text: string }[] } {
  const problems: { id: string; text: string }[] = []
  const out: NachtragenItem[] = []
  for (const r of rows) {
    const vat = inputVatOf(r.form, r.amountCents)
    if ('problem' in vat) {
      problems.push({ id: r.id, text: `${r.description}: ${vat.problem}` })
      continue
    }
    const next: NachtragenItem = { id: r.id, ...vat, invoiceDate: r.form.invoiceDate === '' ? null : r.form.invoiceDate }
    const same = next.inputVatCents === r.saved.inputVatCents && next.invoiceDate === r.saved.invoiceDate
      && JSON.stringify(next.inputVatByRate) === JSON.stringify(r.saved.inputVatByRate)
    if (!same) out.push(next)
  }
  return problems.length > 0 ? { problems } : { body: { items: out } }
}
