// Darlehen (#1148, Schritt 3): Formulare und Texte der Karte „Darlehen“ (LoansCard, LoanDrawer, LoanYearsDrawer), ohne React.
// Die Aufteilung prüft `splitProblem` (shared/loans.ts), Anteile rechnet shared/loanShares.ts; hier steht nur, was das
// Formular daraus macht. **Ohne „Auf mehrere aufteilen“ gehört das Darlehen ganz zu einem Haus oder einer Wohnung**
// („Gehört zu“, #1312), voreingestellt ist das gewählte Objekt. Ein einziger Teil ohne Betrag heißt „das ganze Darlehen“ (`amountCents: null`), er folgt dem Betrag.
import { dayText, fmtDate, fmtEuro, parseEuro } from './api'
import { unreadableLoanDay, unreadableLoanDayText } from '../../shared/loanEstimate.ts'
import { readDay } from '../../shared/readDay.ts'
import type { Checked, Problem } from './formProblems'
import { ibanForSave, ibanToInput } from './ibanField'
import { centsInput } from './installmentForm'
import { zerosHint } from './propertyForm'
import { startYearOf } from '../../shared/period.ts'
import { IBAN_LABELS } from '../../shared/iban.ts'
import { lastBalance, loanYearShares, propertyCents, splitAt, type LoanYearShares } from '../../shared/loanShares.ts'
import { isWhole, LOAN_REPAYMENT_LABELS, LOAN_REST_LABEL, loanPropertyIds, partKey, splitCents, splitProblem, wholeSplit } from '../../shared/loans.ts'
import { andList } from '../../shared/wording.ts'
import { settledBy } from '../../shared/loanLife.ts'
import { newTermForm, termsBody, termsToForm, type LoanTermField, type LoanTermForm } from './loanTermsForm'
import type { CostItem, Loan, LoanFile, LoanPart, LoanRepayment, LoanRepaymentKind, LoanSplit, LoanYear, Property, Unit, UploadEntry } from '../../shared/types.ts'

export type LoanPartForm = { place: string; amount: string }
export type LoanSplitForm = { validFrom: string; parts: LoanPartForm[] }
export type LoanForm = {
  label: string; lender: string; iban: string; amount: string; paidOutOn: string; firstPaymentOn: string; endsOn: string; fixedUntil: string; note: string
  // Warum sich der Darlehensbetrag ändert; gefragt nur, wenn `amountRaised` es verlangt
  amountChange: '' | 'wrong' | 'raised'
  divided: boolean
  // Solange aufgeteilt wird: wozu das Darlehen vorher ganz gehörte, für den Weg zurück; sonst leer
  wholeBefore: string
  splits: LoanSplitForm[]
  // Konditionen (loanTermsForm.ts); `fixedUntil` oben gehört zur letzten Stufe
  terms: LoanTermForm[]
}
export type LoanField = 'label' | 'iban' | 'amount' | 'amountChange' | 'paidOutOn' | 'firstPaymentOn' | 'endsOn' | 'fixedUntil' | 'splits' | LoanTermField | `from-${number}` | `place-${number}-${number}` | `part-${number}-${number}`

const euroInput = (cents: number | null): string => (cents === null ? '' : centsInput(cents))
const NO_PART: LoanPartForm = { place: '', amount: '' }
// Der Platz eines Teils als Wert des Auswahlfelds: `<Objekt>/` das ganze Objekt, `<Objekt>/<Wohnung>` eine Wohnung.
const placeOf = (place: string): Pick<LoanPart, 'propertyId' | 'unitId'> => {
  const at = place.indexOf('/')
  return { propertyId: place.slice(0, at), unitId: place.slice(at + 1) || null }
}
const splitsToForm = (splits: readonly LoanSplit[]): LoanSplitForm[] =>
  splits.map((s) => ({ validFrom: s.validFrom ?? '', parts: s.parts.map((p) => ({ place: partKey(p), amount: euroInput(p.amountCents) })) }))

export const newLoanForm = (propertyId: string): LoanForm => ({
  label: '', lender: '', iban: '', amount: '', paidOutOn: '', firstPaymentOn: '', endsOn: '', fixedUntil: '', note: '', amountChange: '', divided: false, wholeBefore: '', splits: splitsToForm(wholeSplit(propertyId)), terms: [newTermForm()],
})
export const loanToForm = (loan: Loan): LoanForm => ({
  label: loan.label, lender: loan.lender ?? '', iban: ibanToInput(loan.iban), amount: euroInput(loan.amountCents), paidOutOn: loan.paidOutOn ?? '', firstPaymentOn: loan.firstPaymentOn ?? '', endsOn: loan.endsOn ?? '',
  fixedUntil: loan.terms.at(-1)?.fixedUntil ?? '', note: loan.note ?? '', amountChange: '',
  divided: !(loan.splits.length === 1 && loan.splits[0] !== undefined && isWhole(loan.splits[0])),
  wholeBefore: '',
  splits: splitsToForm(loan.splits), terms: termsToForm(loan.terms),
})

const placeBefore = (form: LoanForm): string => (form.divided ? form.wholeBefore : wholePlace(form))
// „Auf mehrere aufteilen“: Der bisherige Teil bleibt, daneben eine leere Zeile.
export const divide = (form: LoanForm): LoanForm => ({ ...form, divided: true, wholeBefore: placeBefore(form), splits: form.splits.map((s, i) => (i === 0 ? { ...s, parts: [...s.parts, NO_PART] } : s)) })
// Zurück zur vorigen Wahl; ein aufgeteilt gespeichertes Darlehen hat keine, dort ist es das gewählte Objekt.
export const undividedPlace = (form: LoanForm, propertyId: string): string => form.wholeBefore || partKey({ propertyId, unitId: null })
export const undivide = (form: LoanForm, propertyId: string): LoanForm => setWholePlace({ ...form, divided: false, wholeBefore: '' }, undividedPlace(form, propertyId))
// „Gehört zu“: das ganze Darlehen bei einem Haus oder einer Wohnung, für alle Jahre
export const wholePlace = (form: LoanForm): string => form.splits[0]?.parts[0]?.place ?? ''
export const setWholePlace = (form: LoanForm, place: string): LoanForm => ({ ...form, splits: [{ validFrom: '', parts: [{ place, amount: '' }] }] })
// Objekte, die nach dem Speichern nicht mehr beteiligt wären: Dort erfasste Zinsen bleiben stehen (#1312)
export const leftProperties = (form: LoanForm, stored: Pick<Loan, 'splits'> | null): string[] => {
  const now = new Set(form.splits.flatMap((s) => s.parts.map((p) => placeOf(p.place).propertyId)))
  return stored ? loanPropertyIds(stored).filter((id) => !now.has(id)) : []
}
// Meldung nach dem Speichern. Mit einem einzigen Objekt gibt es nichts zu nennen.
export function savedText(done: string, loan: Pick<Loan, 'splits'>, properties: readonly Pick<Property, 'id' | 'name'>[]): string {
  const names = loanPropertyIds(loan).flatMap((id) => properties.filter((p) => p.id === id).map((p) => `„${nameOf(p.name)}“`))
  return properties.length < 2 || names.length === 0 ? done : `${done} Es steht bei ${andList(names)}.`
}
const withSplit = (form: LoanForm, i: number, change: (s: LoanSplitForm) => LoanSplitForm): LoanForm => ({ ...form, splits: form.splits.map((s, k) => (k === i ? change(s) : s)) })
export const setSplitFrom = (form: LoanForm, i: number, validFrom: string): LoanForm => withSplit(form, i, (s) => ({ ...s, validFrom }))
export const setPart = (form: LoanForm, i: number, k: number, patch: Partial<LoanPartForm>): LoanForm => withSplit(form, i, (s) => ({ ...s, parts: s.parts.map((p, n) => (n === k ? { ...p, ...patch } : p)) }))
export const addPart = (form: LoanForm, i: number): LoanForm => withSplit(form, i, (s) => ({ ...s, parts: [...s.parts, NO_PART] }))
export const removePart = (form: LoanForm, i: number, k: number): LoanForm => withSplit(form, i, (s) => ({ ...s, parts: s.parts.filter((_, n) => n !== k) }))
// Eine neue Stufe übernimmt die Teile der letzten; geändert wird nur, was sich ab dem Tag ändert.
export const addSplit = (form: LoanForm): LoanForm => ({ ...form, divided: true, wholeBefore: placeBefore(form), splits: [...form.splits, { validFrom: '', parts: (form.splits.at(-1)?.parts ?? []).map((p) => ({ ...p })) }] })
export const removeSplit = (form: LoanForm, i: number): LoanForm => ({ ...form, splits: form.splits.filter((_, k) => k !== i) })

// Was von einer Stufe übrig bleibt, solange getippt wird; `null`, wenn es noch nichts zu rechnen gibt.
export function restText(form: LoanForm, i: number): { text: string; over: boolean } | null {
  const total = parseEuro(form.amount)
  const parts = form.splits[i]?.parts ?? []
  if (parts.length === 0) return { text: `Ganz ${LOAN_REST_LABEL}.`, over: false }
  if (parts.length === 1 && parts[0]?.amount.trim() === '') return { text: 'Ohne Betrag gehört das ganze Darlehen dazu.', over: false }
  if (total === null || total <= 0) return { text: 'Tragen Sie oben den Darlehensbetrag ein, dann steht hier der Rest.', over: false }
  const sum = parts.reduce((a, p) => a + (parseEuro(p.amount) ?? 0), 0)
  if (sum > total) return { text: `${fmtEuro(sum - total)} zu viel: Die Teile ergeben ${fmtEuro(sum)}, das Darlehen ${fmtEuro(total)}.`, over: true }
  return { text: sum === total ? 'Vollständig aufgeteilt, kein Rest.' : `Rest: ${fmtEuro(total - sum)}, ${LOAN_REST_LABEL}.`, over: false }
}

// ---------- Geänderter Darlehensbetrag ----------
//
// Die Aufteilung bezieht sich auf den ursprünglichen Betrag, und zwar für alle Jahre: Wer den Betrag nach einer Aufstockung
// erhöht, verschöbe still die Anteile früherer Jahre. Deshalb fragt das Fenster, sobald es etwas zu verschieben gibt.

export type AmountChange = 'raised' | 'lowered' | null
export function amountChangeOf(form: Pick<LoanForm, 'amount'>, loan: Pick<Loan, 'amountCents' | 'years' | 'splits' | 'repayments'> | null): AmountChange {
  const next = parseEuro(form.amount)
  if (!loan || loan.amountCents === null || next === null || next <= 0 || next === loan.amountCents) return null
  if (loan.years.length === 0 && loan.repayments.length === 0 && loan.splits.length < 2) return null
  return next > loan.amountCents ? 'raised' : 'lowered'
}
// Aufgestockt: Dieses Darlehen behält seinen Betrag, der Mehrbetrag wird ein zweites.
export const isTopUp = (form: LoanForm, loan: Loan | null): boolean => amountChangeOf(form, loan) === 'raised' && form.amountChange === 'raised'
export const effectiveForm = (form: LoanForm, loan: Loan | null): LoanForm => (isTopUp(form, loan) ? { ...form, amount: euroInput(loan?.amountCents ?? null) } : form)
export function topUpForm(form: LoanForm, loan: Loan, propertyId: string): LoanForm {
  return {
    ...newLoanForm(propertyId), label: `${form.label.trim().slice(0, 100)} (Aufstockung)`, lender: form.lender, iban: form.iban,
    amount: euroInput((parseEuro(form.amount) ?? 0) - (loan.amountCents ?? 0)),
  }
}
export const amountHint = (form: Pick<LoanForm, 'amount'>): string | null => zerosHint('Darlehensbetrag', parseEuro(form.amount))

export type LoanBody = Pick<Loan, 'label' | 'lender' | 'iban' | 'amountCents' | 'paidOutOn' | 'firstPaymentOn' | 'endsOn' | 'note' | 'splits' | 'terms'>

export function loanBody(input: LoanForm, loan: Loan | null): Checked<LoanBody, LoanField> {
  const problems: Problem<LoanField>[] = []
  if (amountChangeOf(input, loan) === 'raised' && input.amountChange === '') problems.push({ field: 'amountChange', text: 'Der Darlehensbetrag ist höher als bisher. Wählen Sie, ob er falsch eingetragen war oder das Darlehen aufgestockt wurde.', short: 'Bitte wählen' })
  const form = effectiveForm(input, loan)
  const label = form.label.trim()
  if (label === '') problems.push({ field: 'label', text: 'Geben Sie dem Darlehen eine Bezeichnung, etwa „Kauf 2019“.', short: 'Bezeichnung fehlt' })
  const iban = ibanForSave(form.iban, loan?.iban, IBAN_LABELS.loan)
  if ('error' in iban) problems.push({ field: 'iban', text: iban.error, short: 'IBAN ungültig' })
  const amountCents = form.amount.trim() === '' ? null : parseEuro(form.amount)
  const badAmount = form.amount.trim() !== '' && (amountCents === null || amountCents <= 0)
  if (badAmount) problems.push({ field: 'amount', text: 'Darlehensbetrag: Geben Sie einen Betrag über null ein, etwa 200.000.', short: 'Betrag unlesbar oder null' })
  if (form.paidOutOn && form.firstPaymentOn && form.firstPaymentOn < form.paidOutOn) problems.push({ field: 'firstPaymentOn', text: 'Die erste Rate liegt vor der Auszahlung. Prüfen Sie beide Tage.', short: 'liegt vor der Auszahlung' })
  if (form.paidOutOn && form.endsOn && form.endsOn < form.paidOutOn) problems.push({ field: 'endsOn', text: 'Das Ende des Darlehens liegt vor der Auszahlung. Prüfen Sie beide Tage.', short: 'liegt vor der Auszahlung' })
  const terms = termsBody(form, (p) => { problems.push(p) })
  let partsOk = true
  const splits = form.splits.map((s, i): LoanSplit => {
    if (i > 0 && s.validFrom === '') {
      partsOk = false
      problems.push({ field: `from-${i}`, text: `${i + 1}. Aufteilung: Tragen Sie ein, ab welchem Tag sie gilt.`, short: 'Tag fehlt' })
    }
    return {
      validFrom: i === 0 ? null : s.validFrom,
      parts: s.parts.map((p, k): LoanPart => {
        const cents = p.amount.trim() === '' ? null : parseEuro(p.amount)
        if (p.place === '') {
          partsOk = false
          problems.push({ field: `place-${i}-${k}`, text: `${k + 1}. Teil: Wählen Sie das Objekt oder die Wohnung, oder entfernen Sie die Zeile.`, short: 'Bitte wählen' })
        }
        if (form.divided && ((p.amount.trim() === '' && s.parts.length > 1) || (p.amount.trim() !== '' && (cents === null || cents <= 0)))) {
          partsOk = false
          problems.push({ field: `part-${i}-${k}`, text: `${k + 1}. Teil: Geben Sie den Betrag ein, der auf diesen Teil entfällt.`, short: 'Betrag fehlt oder ist unlesbar' })
        }
        return { ...placeOf(p.place), amountCents: cents }
      }),
    }
  })
  if (partsOk && !badAmount) {
    const sorted = [...splits].sort((a, b) => ((a.validFrom ?? '') < (b.validFrom ?? '') ? -1 : (a.validFrom ?? '') > (b.validFrom ?? '') ? 1 : 0))
    const problem = splitProblem(amountCents, sorted)
    // Fehlt nur der Betrag, gehört die Meldung an sein Feld. Bei einer Aufstockung steht im Feld ein anderer Betrag, als hier gilt.
    if (problem !== null && isTopUp(input, loan)) problems.push({ field: 'splits', text: `${problem} Hier gilt der bisherige Betrag von ${fmtEuro(amountCents ?? 0)}; was der Mehrbetrag bezahlt hat, teilen Sie im zweiten Darlehen auf.` })
    else if (problem !== null) problems.push(amountCents === null && sorted.some((s) => s.parts.some((p) => p.amountCents !== null)) ? { field: 'amount', text: problem, short: 'Betrag fehlt' } : { field: 'splits', text: problem })
  }
  if (problems.length > 0) return { problems }
  return {
    body: {
      label, lender: form.lender.trim() || null, iban: 'value' in iban ? iban.value || null : null, amountCents, paidOutOn: form.paidOutOn || null, firstPaymentOn: form.firstPaymentOn || null, endsOn: form.endsOn || null,
      note: form.note.trim() || null, splits, terms,
    },
  }
}

// ---------- Auswahl „Objekt oder Wohnung“ ----------

export type PlaceOption = { value: string; label: string }
export type PlaceGroup = { label: string; options: PlaceOption[] }
const nameOf = (name: string | undefined): string => name || 'Ohne Namen'
// Der gespeicherte Wert fehlt nie (`keep`): Laden die Wohnungen noch oder scheitert es, bleibt er wählbar.
export function placeGroups(properties: readonly Pick<Property, 'id' | 'name'>[], units: readonly Pick<Unit, 'id' | 'name' | 'propertyId'>[], keep: readonly string[]): PlaceGroup[] {
  const groups = properties.map((p) => ({
    label: nameOf(p.name),
    options: [{ value: partKey({ propertyId: p.id, unitId: null }), label: `${nameOf(p.name)}: ganzes Objekt` },
      ...units.filter((u) => u.propertyId === p.id).map((u) => ({ value: partKey({ propertyId: p.id, unitId: u.id }), label: `${nameOf(p.name)}: ${nameOf(u.name)}` }))],
  }))
  const known = new Set(groups.flatMap((g) => g.options.map((o) => o.value)))
  const missing = [...new Set(keep.filter((v) => v !== '' && !known.has(v)))]
  return missing.length === 0 ? groups : [...groups, { label: 'Gespeichert', options: missing.map((value) => {
    const { propertyId } = placeOf(value)
    return { value, label: `${nameOf(properties.find((p) => p.id === propertyId)?.name)}: gespeicherte Wohnung` }
  }) }]
}

// ---------- Karte ----------

// Ob vom Darlehen je etwas anderes zugeordnet ist als das ganze an das Objekt; sonst nennt die Oberfläche keinen Anteil.
export const isShared = (loan: Pick<Loan, 'splits'>, propertyId: string): boolean =>
  loan.splits.some((s) => !isWhole(s) || s.parts[0]?.propertyId !== propertyId)

// Die anderen Objekte, an denen das Darlehen beteiligt ist oder war
export const otherProperties = (loan: Pick<Loan, 'splits'>, propertyId: string, properties: readonly Pick<Property, 'id' | 'name'>[]): string[] =>
  loanPropertyIds(loan).filter((id) => id !== propertyId).map((id) => nameOf(properties.find((p) => p.id === id)?.name))

// #1398: ein gespeicherter Tag, den es nicht gibt, mit dem Weg zum Berichtigen
export function unreadableLoanText(loan: Loan): string | null {
  const day = unreadableLoanDay(loan)
  return day === null ? null : unreadableLoanDayText(day, day.field === 'split' ? 'Mietfuchs rechnet, als gäbe es diese Aufteilung nicht.'
    : day.field === 'fixedUntil' ? 'Deshalb erinnert Mietfuchs nicht an das Ende der Zinsbindung und schätzt nichts.'
      : day.field === 'paidOutOn' || day.field === 'endsOn' ? 'Mietfuchs rechnet, als wäre er nicht angegeben, und schätzt nichts.' : 'Deshalb schätzt Mietfuchs nichts.')
}

export type LoanSummary = { share: string | null; balance: string; fixedUntil: string | null; ended: string | null; paidOffOn: string | null; overAmount: boolean }
export function loanSummary(loan: Loan, propertyId: string, today: string): LoanSummary {
  const shared = isShared(loan, propertyId)
  const split = splitAt(loan.splits, today)
  const own = split?.parts.filter((p) => p.propertyId === propertyId) ?? []
  const amount = loan.amountCents
  const share = !shared ? (amount === null ? null : `${fmtEuro(amount)}, ganz für dieses Objekt`)
    : own.length === 0 ? 'derzeit kein Anteil an diesem Objekt'
    : own.some((p) => p.amountCents === null) ? `das ganze Darlehen${amount === null ? '' : ` (${fmtEuro(amount)})`}`
    : `${fmtEuro(splitCents({ parts: own }))} von ${fmtEuro(amount ?? 0)}`
  const last = lastBalance(loan)
  const balance = last === null ? 'noch keine Restschuld eingetragen'
    : shared ? `${fmtEuro(propertyCents(last.shares, propertyId))} von ${fmtEuro(last.cents)} am 31.12.${last.year}` : `${fmtEuro(last.cents)} am 31.12.${last.year}`
  const fixed = loan.terms.at(-1)?.fixedUntil ?? null
  const payoff = settledBy(loan)?.date ?? null
  const end = readDay(loan.endsOn)
  return {
    paidOffOn: payoff === null ? null : fmtDate(payoff),
    share, balance, fixedUntil: fixed === null ? null : dayText(fixed), ended: end !== null && end < today ? fmtDate(end) : null,
    // Kein Fehler (etwa gestundete Zinsen), aber meist ein Tippfehler
    overAmount: amount !== null && last !== null && last.cents > amount,
  }
}

// ---------- Jahreswerte ----------

export type LoanYearForm = { year: string; interest: string; principal: string; balance: string; existing: string }
export type LoanYearField = 'year' | 'interest' | 'principal' | 'balance' | 'file' | 'existing'
const emptyYear = (year: number): LoanYear => ({ year, interestCents: null, principalCents: null, balanceCents: null })
export const savedYear = (loan: Pick<Loan, 'years'>, year: number): LoanYear => loan.years.find((y) => y.year === year) ?? emptyYear(year)

// Vorgeschlagen wird das letzte abgeschlossene Jahr ohne Werte, höchstens das Vorjahr.
export function newYearForm(loan: Pick<Loan, 'years'>, today: string): LoanYearForm {
  const lastYear = Number(today.slice(0, 4)) - 1
  const year = loan.years.some((y) => y.year === lastYear) ? '' : String(lastYear)
  return { year, interest: '', principal: '', balance: '', existing: '' }
}
export const yearToForm = (y: LoanYear): LoanYearForm => ({ year: String(y.year), interest: euroInput(y.interestCents), principal: euroInput(y.principalCents), balance: euroInput(y.balanceCents), existing: '' })

function centsField<F extends string>(text: string, field: F, what: string, problems: Problem<F>[]): number | null {
  if (text.trim() === '') return null
  const cents = parseEuro(text)
  if (cents === null || cents < 0) problems.push({ field, text: `${what}: Geben Sie einen Betrag ab 0 ein, etwa 1.234,56.`, short: 'Betrag unlesbar' })
  return cents
}
// `values: null` im Ergebnis: Es ist nur ein Auszug anzuhängen. Alle drei geleert, wo schon Werte standen, schickt drei Mal
// `null` (`isCleared`): Der Server entfernt die Werte, der Auszug bleibt. Leer heißt „nicht bekannt“, 0 heißt null Euro.
export const isCleared = (v: Omit<LoanYear, 'year'>): boolean => v.interestCents === null && v.principalCents === null && v.balanceCents === null
export const clearYearQuestion = (year: number): { title: string; message: string } => ({
  title: `Jahreswerte ${year} entfernen?`,
  message: 'Zinsen, Tilgung und Restschuld sind leer. Mietfuchs entfernt die gespeicherten Werte dieses Jahres; ein Jahresauszug bleibt. Der Verlauf holt sie zurück.',
})
export function yearBody(form: LoanYearForm, today: string, opts: { hasFile: boolean; isNew: boolean; loan: Pick<Loan, 'years'> }): Checked<{ year: number; values: Omit<LoanYear, 'year'> | null }, LoanYearField> {
  const problems: Problem<LoanYearField>[] = []
  const year = /^\d{4}$/.test(form.year.trim()) ? Number(form.year.trim()) : null
  const thisYear = Number(today.slice(0, 4))
  if (year === null || year < 1950) problems.push({ field: 'year', text: 'Jahr: Geben Sie es vierstellig ein, etwa 2025.', short: 'Jahr fehlt oder ist unlesbar' })
  else if (year > thisYear) problems.push({ field: 'year', text: `Jahr: ${year} liegt in der Zukunft. Jahreswerte stehen erst im Jahresauszug der Bank.`, short: 'liegt in der Zukunft' })
  else if (opts.isNew && opts.loan.years.some((y) => y.year === year)) problems.push({ field: 'year', text: `Für ${year} gibt es schon Werte. Schließen Sie das Formular und bearbeiten Sie das Jahr in der Liste.`, short: 'schon eingetragen' })
  const values = {
    interestCents: centsField(form.interest, 'interest', 'Zinsen', problems),
    principalCents: centsField(form.principal, 'principal', 'Tilgung', problems),
    balanceCents: centsField(form.balance, 'balance', 'Restschuld', problems),
  }
  const empty = form.interest.trim() === '' && form.principal.trim() === '' && form.balance.trim() === ''
  const clears = empty && !opts.isNew && opts.loan.years.some((y) => y.year === year)
  if (empty && !clears && !opts.hasFile) problems.push({ field: 'interest', text: 'Tragen Sie mindestens einen Wert ein: Zinsen, Tilgung oder Restschuld. Steht im Auszug null Euro, tragen Sie 0 ein.', short: 'Wert fehlt' })
  if (problems.length > 0 || year === null) return { problems }
  return { body: { year, values: empty && !clears ? null : values } }
}

export type LoanYearRow = { year: number; values: LoanYear | null; files: LoanFile[]; own: Omit<LoanYear, 'year'> | null; approximate: boolean }
// Der Anteil des Objekts an den Werten eines Jahres, `null` bei einem ungeteilten Darlehen
export function ownOfYear(loan: Loan, propertyId: string, values: LoanYear, sharesOf = (): LoanYearShares | null => loanYearShares({ ...loan, years: [values] }, values.year)): Pick<LoanYearRow, 'own' | 'approximate'> {
  const shares = isShared(loan, propertyId) ? sharesOf() : null
  if (shares === null) return { own: null, approximate: false }
  const mine = shares.parts.filter((p) => p.propertyId === propertyId)
  const sum = (key: 'interestCents' | 'principalCents' | 'balanceCents'): number | null => (values[key] === null ? null : mine.reduce((a, p) => a + (p[key] ?? 0), 0))
  return { own: { interestCents: sum('interestCents'), principalCents: sum('principalCents'), balanceCents: sum('balanceCents') }, approximate: shares.approximate }
}
// Ein Jahr steht in der Liste, sobald es Werte oder einen Auszug hat, das jüngste zuerst. `own` nur bei einem geteilten Darlehen.
export function yearRows(loan: Loan, propertyId: string): LoanYearRow[] {
  const years = [...new Set([...loan.years.map((y) => y.year), ...loan.files.flatMap((f) => (f.year === null ? [] : [f.year]))])].sort((a, b) => b - a)
  return years.map((year) => {
    const values = loan.years.find((y) => y.year === year) ?? null
    return { year, values, files: loan.files.filter((f) => f.year === year), ...(values === null ? { own: null, approximate: false } : ownOfYear(loan, propertyId, values)) }
  })
}
export const centsText = (cents: number | null): string => (cents === null ? 'nicht eingetragen' : fmtEuro(cents))
export const APPROXIMATE_TEXT = 'Näherung: Die Aufteilung hat sich in diesem Jahr geändert. Zinsen und Tilgung sind nach Tagen geteilt, denn die Bank nennt nur die Summe des Jahres.'

// ---------- Belege, die schon in Mietfuchs liegen ----------

export type ReceiptChoiceGroup = { label: string; options: { value: string; label: string }[] }
// Zur Wahl als Jahresauszug oder Dokument: zuerst die Belege an Kostenpositionen (der Auszug hängt oft schon an der Position
// der Zinsen, deshalb die nicht umlagefähigen zuerst), dann die übrigen. Was schon an diesem Darlehen liegt, fehlt.
export function receiptChoices(uploads: readonly UploadEntry[], items: readonly CostItem[], attached: ReadonlySet<string>): ReceiptChoiceGroup[] {
  const byFile = new Map<string, CostItem>()
  const byId = new Map(items.map((c) => [c.id, c]))
  const rank = (c: CostItem): number => (c.category === 'Nicht umlagefähig' ? 0 : 1)
  for (const c of items) {
    const there = c.invoiceFile ? byFile.get(c.invoiceFile) : undefined
    if (c.invoiceFile && (!there || rank(c) < rank(there))) byFile.set(c.invoiceFile, c)
  }
  const seen = new Set<string>()
  const booked: { rank: number; year: number; value: string; label: string }[] = []
  const rest: { value: string; label: string }[] = []
  for (const u of uploads) {
    if (u.kind === 'meterPhoto' || attached.has(u.file) || seen.has(u.file)) continue
    seen.add(u.file)
    const name = u.originalName || u.file
    const item = byFile.get(u.file) ?? u.bookedItemIds.map((id) => byId.get(id)).find((c) => c !== undefined)
    if (item) booked.push({ rank: rank(item), year: startYearOf(item.period), value: u.file, label: `${name} - ${item.description || item.category} ${startYearOf(item.period)}` })
    else rest.push({ value: u.file, label: `${name}${u.year === null ? '' : ` (${u.year})`}` })
  }
  booked.sort((a, b) => a.rank - b.rank || b.year - a.year)
  return [{ label: 'An einer Kostenposition', options: booked.map(({ value, label }) => ({ value, label })) }, { label: 'Weitere Belege', options: rest }].filter((g) => g.options.length > 0)
}

// Das Jahr eines abgelegten Dokuments: leer ist kein Jahresauszug, etwa der Vertrag.
export function fileYearBody(text: string, today: string): Checked<{ year: number | null }, 'fileYear'> {
  const t = text.trim()
  if (t === '') return { body: { year: null } }
  const year = /^\d{4}$/.test(t) ? Number(t) : null
  if (year === null || year < 1950) return { problems: [{ field: 'fileYear', text: 'Jahr: Geben Sie es vierstellig ein, etwa 2025, oder lassen Sie es leer.', short: 'Jahr unlesbar' }] }
  if (year > Number(today.slice(0, 4))) return { problems: [{ field: 'fileYear', text: `Jahr: ${year} liegt in der Zukunft.`, short: 'liegt in der Zukunft' }] }
  return { body: { year } }
}

// ---------- Sondertilgung, Tilgungszuschuss und Ablösung ----------

export type LoanRepaymentForm = { kind: LoanRepaymentKind; date: string; amount: string; newLoanId: string }
export type LoanRepaymentField = 'kind' | 'date' | 'amount' | 'newLoanId'
export const newRepaymentForm = (): LoanRepaymentForm => ({ kind: 'extra', date: '', amount: '', newLoanId: '' })
export const repaymentToForm = (r: LoanRepayment): LoanRepaymentForm => ({ kind: r.kind, date: r.date, amount: centsInput(r.amountCents), newLoanId: r.newLoanId ?? '' })
// Wie eine Zahlung in der Liste heißt, die Ablösung mit dem neuen Darlehen, wenn es bekannt ist
export const repaymentText = (r: LoanRepayment, loans: readonly Pick<Loan, 'id' | 'label'>[]): string => {
  const next = r.newLoanId === null ? undefined : loans.find((l) => l.id === r.newLoanId)
  return next ? `${LOAN_REPAYMENT_LABELS[r.kind]} durch „${next.label}“` : LOAN_REPAYMENT_LABELS[r.kind]
}
export function repaymentBody(form: LoanRepaymentForm, today: string): Checked<Omit<LoanRepayment, 'id'>, LoanRepaymentField> {
  const problems: Problem<LoanRepaymentField>[] = []
  const what = LOAN_REPAYMENT_LABELS[form.kind]
  if (form.date === '') problems.push({ field: 'date', text: `${what}: Geben Sie den Tag der Buchung bei der Bank ein.`, short: 'Datum fehlt' })
  else if (form.date > today) problems.push({ field: 'date', text: `${what}: Der Tag liegt in der Zukunft. Tragen Sie die Zahlung ein, wenn die Bank sie gebucht hat.`, short: 'liegt in der Zukunft' })
  const amountCents = parseEuro(form.amount)
  if (amountCents === null || amountCents <= 0) problems.push({ field: 'amount', text: `${what}: Geben Sie einen Betrag über null ein.`, short: 'Betrag fehlt oder ist unlesbar' })
  if (problems.length > 0 || amountCents === null) return { problems }
  return { body: { kind: form.kind, date: form.date, amountCents, newLoanId: form.kind === 'payoff' ? form.newLoanId || null : null } }
}

// ---------- Löschen ----------

export function removeLoanQuestion(loan: Loan): { title: string; message: string } {
  const gone = loan.files.filter((f) => !f.inUse).length
  const kept = loan.files.length - gone
  const others = new Set(loan.splits.flatMap((s) => s.parts.map((p) => p.propertyId))).size > 1
  return {
    title: `Darlehen „${loan.label}“ löschen?`,
    message: [
      `Gelöscht werden auch Aufteilung, Jahreswerte, Sondertilgungen, Zuschüsse und Ablösungen${others ? ', auch bei den anderen beteiligten Objekten' : ''}.`,
      gone > 0 ? `${gone === 1 ? '1 Dokument kommt' : `${gone} Dokumente kommen`} in den Papierkorb.` : '',
      kept > 0 ? `${kept === 1 ? '1 Dokument hängt' : `${kept} Dokumente hängen`} noch an einer Kostenposition oder einem anderen Darlehen und ${kept === 1 ? 'bleibt' : 'bleiben'}.` : '',
      'Der Verlauf holt alles zurück.',
    ].filter(Boolean).join(' '),
  }
}
export const removeFileQuestion = (f: LoanFile): { title: string; message: string } => ({
  title: `„${f.originalName}“ vom Darlehen entfernen?`,
  message: f.inUse ? 'Das Dokument hängt noch an einer Kostenposition oder einem anderen Darlehen und bleibt dort.' : 'Das Dokument kommt in den Papierkorb. Der Verlauf holt es zurück.',
})
