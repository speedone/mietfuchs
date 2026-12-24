// Das Seitenfenster „Jahreswerte und Dokumente“ eines Darlehens (#1148, Schritt 3): je Jahr Zinsen, Tilgung und Restschuld
// laut Bank mit dem Jahresauszug, dazu Sondertilgungen, Zuschüsse, Ablösungen und Dokumente. Anlegen und Bearbeiten
// zeigen im selben Fenster das Formular (Muster InstallmentDrawer). Dokumente sind Belege aus `uploads/`: Derselbe Auszug
// darf an der Kostenposition der Zinsen hängen, deshalb lässt sich auch ein schon abgelegter Beleg wählen.
import { useEffect, useRef, useState } from 'react'
import { storeReceipt } from '../aiUpload'
import { api, errorText, fmtDate, fmtEuro } from '../api'
import { APPROXIMATE_TEXT, centsText, clearYearQuestion, fileYearBody, isCleared, receiptChoices, repaymentText, risingBalances, isShared, newRepaymentForm, newYearForm, removeFileQuestion, repaymentBody, repaymentToForm, savedYear, yearBody, yearToForm, type LoanRepaymentField, type LoanRepaymentForm, type LoanYearField, type LoanYearForm } from '../loanForm'
import { ESTIMATE_TEXT, fixedEnd, fixedEndText, loanTable, missingEnd, type LoanTableRow } from '../loanEstimateView'
import { hasTerms } from '../loanTermsForm'
import { asksForInterest, candidateText, interestCandidates, TAX_STAYS } from '../financingForm'
import { withProperty } from '../property'
import { ifUnchanged, isStale, staleText, type StaleFields } from '../staleRecord'
import { ESTIMATE_WORD } from '../../../shared/loanEstimate.ts'
import { LOAN_ESTIMATE_LIMITS, LOAN_REPAYMENT_LABELS, loanPropertyIds } from '../../../shared/loans.ts'
import { loanYearShares, propertyCents, sharesOnDay } from '../../../shared/loanShares.ts'
import type { CostItem, ItemFinancing, Loan, LoanFile, LoanRepayment, LoanRepaymentKind, LoanYear, Property, UploadEntry } from '../../../shared/types.ts'
import { plural } from '../../../shared/wording.ts'
import { useSaving } from '../useSaving'
import { CardHeader } from './Card'
import Drawer from './Drawer'
import { NoticeBox } from './Notice'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import Table from './Table'
import Term from './Term'

const YEAR_FIELDS: StaleFields = { interestCents: 'Zinsen', principalCents: 'Tilgung', balanceCents: 'Restschuld' }
const REPAYMENT_FIELDS: StaleFields = { kind: 'Art', date: 'Datum', amountCents: 'Betrag', newLoanId: 'Neues Darlehen' }
const REPAYMENT_TEXTS: Record<LoanRepaymentKind, string> = {
  extra: 'Was Sie aus eigenem Geld zusätzlich zur Rate zurückzahlen, auch wenn Sie das Darlehen damit ganz ablösen.',
  grant: 'Ein Zuschuss, der die Schuld mindert, ohne dass Sie zahlen, etwa bei einem Förderdarlehen.',
  payoff: 'Ein neues Darlehen ersetzt dieses, etwa bei einer Umschuldung. Lösen Sie es mit eigenem Geld ab, wählen Sie „Sondertilgung“.',
}
type Mode =
  | { kind: 'list' }
  | { kind: 'year'; saved: LoanYear | null }
  | { kind: 'repayment'; saved: LoanRepayment | null }
  | { kind: 'file' }
  | { kind: 'fileYear'; file: LoanFile }
  // Nach dem ersten Eintrag der Zinsen: schon erfasste Kostenpositionen, die sie enthalten könnten
  | { kind: 'interest'; year: number; candidates: CostItem[]; statement: LoanFile | null }

export default function LoanYearsDrawer({ loan, loans, propertyId, propertyName, properties, today, onClose, onChanged, onStale, onTerms }: {
  loan: Loan
  // Die Darlehen des Objekts, für den Verweis einer Ablösung
  loans: readonly Loan[]
  propertyId: string
  propertyName: string
  properties: readonly Pick<Property, 'id' | 'name'>[]
  today: string
  onClose: () => void
  onChanged: (loan: Loan) => void
  onStale: () => void
  // Zum Abschnitt „Konditionen“ des Darlehens
  onTerms: () => void
}) {
  const [mode, setMode] = useState<Mode>({ kind: 'list' })
  const [year, setYear] = useState<LoanYearForm>(() => newYearForm(loan, today))
  const [repayment, setRepayment] = useState<LoanRepaymentForm>(newRepaymentForm)
  const [file, setFile] = useState<File | null>(null)
  const [receipts, setReceipts] = useState<{ uploads: UploadEntry[]; items: CostItem[] }>({ uploads: [], items: [] })
  const [fileYear, setFileYear] = useState('')
  const [chosen, setChosen] = useState<{ ids: string[]; receipt: boolean }>({ ids: [], receipt: false })
  const errors = useFormError<LoanYearField | LoanRepaymentField | 'fileYear'>()
  const saving = useSaving()
  const confirm = useConfirm()
  const toast = useToast()
  // Der Stand, den das Formular zeigt: bei einem neuen Jahr der leere, sonst überschriebe es ein anderswo eingetragenes.
  const seen = useRef<object | null>(null)
  const base = `/api/loans/${loan.id}`
  const owners = [...new Set([propertyId, ...loanPropertyIds(loan).filter((id) => properties.some((p) => p.id === id))])].join(' ')
  const withFile = mode.kind === 'year' || mode.kind === 'file'

  useEffect(() => {
    if (!withFile) return
    let alive = true
    // Von allen beteiligten Objekten: Der Auszug kann an der Zinsposition eines anderen Hauses hängen
    Promise.all(owners.split(' ').map(async (id) => ({ uploads: await api<UploadEntry[]>(withProperty('/api/uploads', id)), items: await api<CostItem[]>(withProperty('/api/costItems', id)) }))).then(
      (lists) => { if (alive) setReceipts({ uploads: lists.flatMap((l) => l.uploads), items: lists.flatMap((l) => l.items) }) },
      () => { /* dann bleibt das Hochladen */ },
    )
    return () => { alive = false }
  }, [withFile, owners])

  function show(next: Mode) {
    errors.clear()
    setFile(null)
    setMode(next)
  }
  function openYear(saved: LoanYear | null) {
    setYear(saved ? yearToForm(saved) : newYearForm(loan, today))
    seen.current = saved
    show({ kind: 'year', saved })
  }
  function openRepayment(saved: LoanRepayment | null) {
    setRepayment(saved ? repaymentToForm(saved) : newRepaymentForm())
    seen.current = saved
    show({ kind: 'repayment', saved })
  }
  const backToList = () => show({ kind: 'list' })

  function failed(e: unknown, fields: StaleFields) {
    errors.show(staleText(e, seen.current, fields) ?? errorText(e))
    if (isStale(e)) onStale()
  }
  // Hochladen oder den gewählten Beleg nehmen, dann anhängen.
  async function attach(forYear: number | null): Promise<Loan | null> {
    const name = file ? await storeReceipt(file, { propertyId, year: forYear ?? Number(today.slice(0, 4)) }) : year.existing
    if (!name) return null
    const next = await api<Loan>(withProperty(`${base}/files`, propertyId), { method: 'POST', body: JSON.stringify({ file: name, year: forYear }) })
    onChanged(next)
    return next
  }

  // Die Frage nach schon erfassten Zinsen; ohne passende Position oder ohne Antwort des Servers geht es zurück zur Liste.
  async function askForInterest(next: Loan, y: number): Promise<void> {
    const lists = await Promise.all(owners.split(' ').map(async (id) => {
      const [items, decided] = await Promise.all([api<CostItem[]>(withProperty('/api/costItems', id)), api<ItemFinancing[]>(withProperty('/api/item-financing', id))])
      // Verglichen wird der Anteil dieses Objekts, denn ihn trägt man bei mehreren Häusern je Haus ein
      const share = (loanYearShares(next, y)?.parts ?? []).reduce((a, p) => a + (p.propertyId === id ? p.interestCents ?? 0 : 0), 0)
      return interestCandidates(items, decided, y, share)
    })).catch((): CostItem[][] => [])
    const candidates = lists.flat()
    if (candidates.length === 0) { backToList(); return }
    setChosen({ ids: [], receipt: false })
    show({ kind: 'interest', year: y, candidates, statement: next.files.find((f) => f.year === y) ?? null })
  }
  async function saveInterest(m: Extract<Mode, { kind: 'interest' }>) {
    if (chosen.ids.length === 0) { errors.report([{ text: 'Haken Sie mindestens eine Position an, oder wählen Sie „Überspringen“.' }]); return }
    errors.clear()
    const done = new Set<string>()
    try {
      let handed = false
      for (const c of m.candidates.filter((x) => chosen.ids.includes(x.id))) {
        const down = chosen.receipt && m.statement !== null && !c.invoiceFile
        const up: boolean = chosen.receipt && m.statement === null && c.invoiceFile !== undefined && !handed
        await api(withProperty(`/api/costItems/${c.id}/financing`, c.propertyId), { method: 'PUT', body: JSON.stringify({ decision: 'interest', loanId: loan.id, ...(down ? { statementFile: m.statement?.file } : {}), ...(up ? { receiptYear: m.year } : {}), ifUnchanged: {} }) })
        handed ||= up
        done.add(c.id)
      }
      toast(`${chosen.ids.length} ${plural(chosen.ids.length, 'Position', 'Positionen')} zugeordnet.`)
      if (chosen.receipt) onStale()
      backToList()
    } catch (e) {
      // Was schon zugeordnet ist, steht nicht mehr zur Wahl; der Rest bleibt angehakt.
      setMode({ ...m, candidates: m.candidates.filter((c) => !done.has(c.id)) })
      setChosen({ ...chosen, ids: chosen.ids.filter((id) => !done.has(id)) })
      errors.show(errorText(e))
    }
  }

  async function saveYear(saved: LoanYear | null) {
    const checked = yearBody(year, today, { hasFile: file !== null || year.existing !== '', isNew: saved === null, loan: { years: saved && !isCleared(saved) ? [saved] : saved ? [] : loan.years } })
    if ('problems' in checked) { errors.report(checked.problems); return }
    errors.clear()
    const { year: y, values } = checked.body
    const askedBefore = loan.years.find((x) => x.year === y) ?? null
    if (values && isCleared(values) && !(await confirm({ ...clearYearQuestion(y), confirmLabel: 'Entfernen', danger: true }))) return
    try {
      let current: Loan = loan
      if (values) {
        const next = await api<Loan>(withProperty(`${base}/years/${y}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...values, ...ifUnchanged(saved ? seen.current : savedYear({ years: [] }, y)) }) })
        onChanged(next)
        current = next
        // Scheitert danach das Anhängen, bleibt das Formular offen und kennt den gespeicherten Stand.
        seen.current = savedYear(next, y)
        setMode({ kind: 'year', saved: savedYear(next, y) })
      }
      current = await attach(y) ?? current
      toast(values && isCleared(values) ? `Jahreswerte ${y} entfernt.` : `Jahr ${y} gespeichert.`)
      if (asksForInterest(askedBefore, values)) await askForInterest(current, y)
      else backToList()
    } catch (e) { failed(e, YEAR_FIELDS) }
  }
  async function saveRepayment(saved: LoanRepayment | null) {
    const checked = repaymentBody(repayment, today)
    if ('problems' in checked) { errors.report(checked.problems); return }
    errors.clear()
    try {
      onChanged(await api<Loan>(withProperty(`${base}/repayments${saved ? `/${saved.id}` : ''}`, propertyId), { method: saved ? 'PUT' : 'POST', body: JSON.stringify({ ...checked.body, ...(saved ? ifUnchanged(seen.current) : {}) }) }))
      toast(`${LOAN_REPAYMENT_LABELS[checked.body.kind]} gespeichert.`)
      backToList()
    } catch (e) { failed(e, REPAYMENT_FIELDS) }
  }
  async function saveFile() {
    if (!file && year.existing === '') { errors.report([{ field: 'file', text: 'Wählen Sie eine Datei oder einen schon abgelegten Beleg.', short: 'Datei fehlt' }]); return }
    errors.clear()
    try {
      await attach(null)
      toast('Dokument abgelegt.')
      backToList()
    } catch (e) { errors.show(errorText(e)) }
  }
  async function saveFileYear(f: LoanFile) {
    const checked = fileYearBody(fileYear, today)
    if ('problems' in checked) { errors.report(checked.problems); return }
    errors.clear()
    try {
      onChanged(await api<Loan>(withProperty(`${base}/files`, propertyId), { method: 'POST', body: JSON.stringify({ file: f.file, year: checked.body.year }) }))
      toast('Jahr des Dokuments gespeichert.')
      backToList()
    } catch (e) { errors.show(errorText(e)) }
  }
  async function remove(path: string, question: { title: string; message: string }, done: string) {
    if (!(await confirm({ ...question, confirmLabel: 'Löschen', danger: true }))) return
    try {
      onChanged(await api<Loan>(withProperty(`${base}/${path}`, propertyId), { method: 'DELETE' }))
      toast(done)
      backToList()
    } catch (e) { errors.show(errorText(e)) }
  }
  async function removeFile(f: LoanFile) {
    if (!(await confirm({ ...removeFileQuestion(f), confirmLabel: 'Entfernen', danger: true }))) return
    try {
      await api(withProperty(`${base}/files/${encodeURIComponent(f.file)}`, propertyId), { method: 'DELETE' })
      onChanged({ ...loan, files: loan.files.filter((x) => x.file !== f.file) })
      toast('Dokument entfernt.')
    } catch (e) { errors.show(errorText(e)) }
  }

  const submit = mode.kind === 'year' ? () => saveYear(mode.saved) : mode.kind === 'repayment' ? () => saveRepayment(mode.saved) : mode.kind === 'file' ? saveFile : mode.kind === 'fileYear' ? () => saveFileYear(mode.file) : mode.kind === 'interest' ? () => saveInterest(mode) : null
  const savedYearValue = mode.kind === 'year' ? mode.saved : null
  const savedRepayment = mode.kind === 'repayment' ? mode.saved : null
  const title = mode.kind === 'list' ? `Jahreswerte und Dokumente: ${loan.label}`
    : mode.kind === 'year' ? (mode.saved ? `Jahr ${mode.saved.year} bearbeiten` : 'Jahr anlegen')
      : mode.kind === 'file' ? 'Dokument anlegen'
        : mode.kind === 'fileYear' ? 'Jahr des Dokuments ändern'
        : mode.kind === 'interest' ? `Zinsen ${mode.year} schon als Kostenposition erfasst?`
        : mode.saved ? `${LOAN_REPAYMENT_LABELS[mode.saved.kind]} bearbeiten` : 'Zahlung anlegen'
  // Belege des Objekts, die noch nicht an diesem Darlehen liegen
  const choices = receiptChoices(receipts.uploads, receipts.items, new Set(loan.files.map((f) => f.file)))
  const fileFields = (
    <>
      <Field label={mode.kind === 'year' ? 'Jahresauszug der Bank' : 'Datei'} hint="PDF oder Bild. Die Datei steht danach auch unter „Unterlagen“." {...errors.field('file')}>
        <input type="file" aria-label={mode.kind === 'year' ? 'Jahresauszug der Bank' : 'Datei'} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setYear({ ...year, existing: '' }) }} />
      </Field>
      {choices.length > 0 && file === null && (
        <Field label="Oder ein Beleg, der schon in Mietfuchs liegt" hint="Etwa der Auszug, der schon an der Kostenposition der Zinsen hängt." {...errors.field('existing')}>
          <select value={year.existing} onChange={(e) => setYear({ ...year, existing: e.target.value })}>
            <option value="">Keiner</option>
            {choices.map((g) => <optgroup key={g.label} label={g.label}>{g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>)}
          </select>
        </Field>
      )}
    </>
  )

  return (
    <Drawer key={mode.kind} open title={title} width={mode.kind === 'list' ? 920 : 680} cancelLabel={mode.kind === 'list' ? 'Schließen' : mode.kind === 'interest' ? 'Überspringen' : 'Abbrechen'} onClose={mode.kind === 'list' ? onClose : backToList}
      value={mode.kind === 'list' ? null : mode.kind === 'repayment' ? repayment : mode.kind === 'fileYear' ? fileYear : mode.kind === 'interest' ? chosen : { year, file: file?.name ?? null }} busy={saving.busy} errors={errors}
      onSubmit={submit ? () => void saving.run(submit) : undefined}
      actions={submit ? <button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{savedYearValue || savedRepayment || mode.kind === 'fileYear' || mode.kind === 'interest' ? 'Speichern' : 'Anlegen'}</button> : undefined}
      remove={savedYearValue && loan.years.some((y) => y.year === savedYearValue.year)
        ? { onRemove: () => void remove(`years/${savedYearValue.year}`, { title: `Jahreswerte ${savedYearValue.year} löschen?`, message: 'Ein Jahresauszug zu diesem Jahr bleibt. Der Verlauf holt die Werte zurück.' }, `Jahreswerte ${savedYearValue.year} gelöscht.`) }
        : savedRepayment ? { onRemove: () => void remove(`repayments/${savedRepayment.id}`, { title: `${LOAN_REPAYMENT_LABELS[savedRepayment.kind]} vom ${fmtDate(savedRepayment.date)} löschen?`, message: `${fmtEuro(savedRepayment.amountCents)}. Der Verlauf holt sie zurück.` }, 'Zahlung gelöscht.') } : undefined}>
      <div className="stack">
        {mode.kind === 'list' && (
          <LoanYearsList loan={loan} loans={loans} propertyId={propertyId} propertyName={propertyName} today={today} onTerms={onTerms} onYear={openYear} onRepayment={openRepayment} onFile={() => { setYear({ ...year, existing: '' }); show({ kind: 'file' }) }} onFileYear={(f) => { setFileYear(f.year === null ? '' : String(f.year)); show({ kind: 'fileYear', file: f }) }} onRemoveFile={(f) => void removeFile(f)} />
        )}
        {mode.kind === 'year' && (
          <>
            <p className="muted m-0">Die Werte stehen im Jahresauszug der Bank. Was Sie nicht wissen, lassen Sie leer; 0 heißt null Euro.</p>
            {mode.saved
              ? <p className="m-0">{`Jahr ${mode.saved.year}`}</p>
              : <Field label="Jahr" required {...errors.field('year')}><input value={year.year} inputMode="numeric" maxLength={4} onChange={(e) => setYear({ ...year, year: e.target.value })} /></Field>}
            <div className="field-grid">
              <Field label="Zinsen €" hint="Im Jahr gezahlt." {...errors.field('interest')}><input value={year.interest} inputMode="decimal" onChange={(e) => setYear({ ...year, interest: e.target.value })} /></Field>
              <Field label={<><Term id="loanRepayment">Tilgung</Term> €</>} width="s" hint="Ohne Sondertilgung und Tilgungszuschuss." {...errors.field('principal')}><input value={year.principal} inputMode="decimal" onChange={(e) => setYear({ ...year, principal: e.target.value })} /></Field>
              <Field label={<><Term id="remainingDebt">Restschuld</Term> €</>} width="s" hint="Am 31. Dezember." {...errors.field('balance')}><input value={year.balance} inputMode="decimal" onChange={(e) => setYear({ ...year, balance: e.target.value })} /></Field>
            </div>
            {fileFields}
          </>
        )}
        {mode.kind === 'file' && <><p className="muted m-0">Etwa der Darlehensvertrag. Einen Jahresauszug legen Sie beim Jahr ab, dann steht er dort und in „Belege für die Steuer“.</p>{fileFields}</>}
        {mode.kind === 'fileYear' && (
          <>
            <p className="m-0">{mode.file.originalName}</p>
            <Field label="Jahresauszug für das Jahr" hint="Leer lassen, wenn es kein Jahresauszug ist, etwa der Vertrag." {...errors.field('fileYear')}>
              <input value={fileYear} inputMode="numeric" maxLength={4} onChange={(e) => setFileYear(e.target.value)} />
            </Field>
          </>
        )}
        {mode.kind === 'interest' && <InterestQuestion loanLabel={loan.label} year={mode.year} candidates={mode.candidates} hasStatement={mode.statement !== null} chosen={chosen} setChosen={setChosen} />}
        {mode.kind === 'repayment' && (
          <>
            <Field label="Art" required {...errors.field('kind')}>
              <select value={repayment.kind} onChange={(e) => setRepayment({ ...repayment, kind: e.target.value as LoanRepaymentKind })}>
                {(['extra', 'grant', 'payoff'] as const).map((k) => <option key={k} value={k}>{LOAN_REPAYMENT_LABELS[k]}</option>)}
              </select>
            </Field>
            <p className="muted m-0">{REPAYMENT_TEXTS[repayment.kind]}</p>
            {repayment.kind === 'payoff' && (
              <>
                <Field label="Neues Darlehen" hint="Freiwillig. Legen Sie es vorher in der Karte „Darlehen“ an." {...errors.field('newLoanId')}>
                  <select value={repayment.newLoanId} onChange={(e) => setRepayment({ ...repayment, newLoanId: e.target.value })}>
                    <option value="">Keine Angabe</option>
                    {loans.filter((l) => l.id !== loan.id).map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                    {repayment.newLoanId !== '' && !loans.some((l) => l.id === repayment.newLoanId) && <option value={repayment.newLoanId}>Darlehen eines anderen Objekts</option>}
                  </select>
                </Field>
                <p className="muted m-0">Tragen Sie bei diesem Darlehen auch „Ende des Darlehens“ ein. Eine Vorfälligkeitsentschädigung gehört nicht in den Betrag, sie ist eine Kostenposition.</p>
              </>
            )}
            <div className="field-grid">
              <Field label="Datum" required {...errors.field('date')}><input type="date" value={repayment.date} onChange={(e) => setRepayment({ ...repayment, date: e.target.value })} /></Field>
              <Field label="Betrag €" required {...errors.field('amount')}><input value={repayment.amount} inputMode="decimal" onChange={(e) => setRepayment({ ...repayment, amount: e.target.value })} /></Field>
            </div>
          </>
        )}
      </div>
    </Drawer>
  )
}

type Chosen = { ids: string[]; receipt: boolean }
// Exportiert für die Musterseite (pages/Muster.tsx).
export function InterestQuestion({ loanLabel, year, candidates, hasStatement, chosen, setChosen }: { loanLabel: string; year: number; candidates: readonly CostItem[]; hasStatement: boolean; chosen: Chosen; setChosen: (c: Chosen) => void }) {
  const picked = candidates.filter((c) => chosen.ids.includes(c.id))
  // Der Auszug an die Position, wo noch keiner hängt; ohne Auszug umgekehrt der erste Beleg einer Position
  const offer = hasStatement ? picked.some((c) => !c.invoiceFile) : picked.some((c) => c.invoiceFile)
  return (
    <>
      <p className="m-0">{`Haken Sie an, welche Position die Zinsen von „${loanLabel}“ enthält. Im Bericht „Rendite und Geldfluss“ zählen sie dann nur einmal, mit dem Wert der Bank.`}</p>
      <div className="field-group" role="group" aria-label="Kostenpositionen">
        {candidates.map((c) => (
          <label key={c.id} className="checkline"><input type="checkbox" checked={chosen.ids.includes(c.id)}
            onChange={(e) => setChosen({ ...chosen, ids: e.target.checked ? [...chosen.ids, c.id] : chosen.ids.filter((x) => x !== c.id) })} />{candidateText(c)}</label>
        ))}
      </div>
      {offer && (
        <label className="checkline"><input type="checkbox" checked={chosen.receipt} onChange={(e) => setChosen({ ...chosen, receipt: e.target.checked })} />
          {hasStatement ? `Den Jahresauszug ${year} auch als Beleg der Position ablegen, wo noch keiner hängt` : `Den Beleg der Position auch als Jahresauszug ${year} beim Darlehen ablegen`}</label>
      )}
      <p className="muted m-0">{`${TAX_STAYS} Später ändern Sie die Zuordnung im Bericht oder an der Kostenposition.`}</p>
    </>
  )
}

// Exportiert für die Musterseite (pages/Muster.tsx).
export function LoanYearsList({ loan, loans = [], propertyId, propertyName, today, onTerms, onYear, onRepayment, onFile, onFileYear, onRemoveFile }: {
  loan: Loan; loans?: readonly Loan[]; propertyId: string; propertyName: string; today: string
  onTerms: () => void
  onYear: (saved: LoanYear | null) => void
  onRepayment: (saved: LoanRepayment | null) => void
  onFile: () => void
  onFileYear: (f: LoanFile) => void
  onRemoveFile: (f: LoanFile) => void
}) {
  const { rows, estimated, assumption, payoffNotes } = loanTable(loan, propertyId, today)
  const end = fixedEnd(loan, propertyId, today)
  const withTerms = hasTerms(loan.terms)
  const termsLabel = withTerms ? 'Konditionen bearbeiten' : 'Konditionen eintragen'
  const shared = isShared(loan, propertyId)
  const rising = risingBalances(loan)
  // Das Wort „Schätzung“ steht an jeder geschätzten Zahl. Ein Wort für alle Zahlen der Zelle hält die Tabelle schmal genug.
  const guess = (total: number, own: number | null | undefined, finalCents = 0) => {
    const more = [...(own === null || own === undefined ? [] : [`davon hier ${fmtEuro(own)}`]), ...(finalCents > 0 ? [`${own === null || own === undefined ? 'davon' : 'insgesamt'} am Ende ${fmtEuro(finalCents)}`] : [])]
    return <>{fmtEuro(total)}{more.map((t) => <span key={t} className="muted block">{t}</span>)}<span className="muted block">{more.length === 0 ? ESTIMATE_WORD : more.length === 1 ? `beides ${ESTIMATE_WORD}` : `alles ${ESTIMATE_WORD}`}</span></>
  }
  const filesOf = (files: readonly LoanFile[], none: string) => (files.length === 0 ? none : files.map((f) => <a key={f.file} className="block" href={`/uploads/${encodeURIComponent(f.file)}`} target="_blank" rel="noopener">Öffnen<span className="sr-only">{`: ${f.originalName}`}</span></a>))
  // In einer Sammelzeile nennt der Knopf das jüngste abgelaufene Jahr
  const enter = (year: number, named = false) => <button type="button" className="btn small secondary" onClick={() => onYear(savedYear(loan, year))}>{named ? `Bankwert ${year} eintragen` : <>Bankwert eintragen<span className="sr-only">{`: ${year}`}</span></>}</button>
  const tableRow = (r: LoanTableRow) => {
    if (r.kind === 'none') {
      const year = Math.min(r.to, Number(today.slice(0, 4)) - 1)
      return (
        <tr key={r.from}>
          <td data-label="Jahr">{r.from === r.to ? r.from : `${r.from} bis ${r.to}`}</td>
          <td colSpan={3} data-label="Werte"><span className="block">Keine Schätzung möglich.</span><span className="muted">{r.reason}</span></td>
          <td data-label="Auszug">{filesOf(r.files, 'fehlt')}</td>
          <td className="actions">{year >= r.from && enter(year, r.from !== r.to)}</td>
        </tr>
      )
    }
    const row = r.row
    const year = <td data-label="Jahr">{row.year}{row.approximate && <span className="block"><span className="badge gray">Näherung</span></span>}{r.kind === 'estimate' && r.until !== null && <span className="muted block">{`bis ${fmtDate(r.until)}`}</span>}</td>
    if (r.kind === 'estimate') {
      // Der Auszug des laufenden Jahres kommt erst im Januar; bei Auszahlung am 31.12. gibt es für ihr Jahr nichts einzutragen
      const none = r.until !== null ? 'noch keiner' : loan.paidOutOn === `${row.year}-12-31` ? 'keiner nötig' : 'fehlt'
      return (
        <tr key={row.year}>
          {year}
          <td className="num" data-label="Zinsen">{guess(r.row.values.interestCents, row.own?.interestCents)}</td>
          <td className="num" data-label="Tilgung">{guess(r.row.values.principalCents, row.own?.principalCents, r.finalCents)}</td>
          <td className="num" data-label="Restschuld">{guess(r.row.values.balanceCents, row.own?.balanceCents)}</td>
          <td data-label="Auszug">{filesOf(row.files, none)}</td>
          <td className="actions">{none === 'fehlt' && enter(row.year)}</td>
        </tr>
      )
    }
    return (
      <tr key={row.year}>
        {year}
        <td className="num" data-label="Zinsen">{cell(row.values?.interestCents ?? null, row.own?.interestCents)}</td>
        <td className="num" data-label="Tilgung">{cell(row.values?.principalCents ?? null, row.own?.principalCents)}</td>
        <td className="num" data-label="Restschuld">{cell(row.values?.balanceCents ?? null, row.own?.balanceCents)}</td>
        <td data-label="Auszug">{filesOf(row.files, 'fehlt')}</td>
        <td className="actions"><button type="button" className="btn small secondary" onClick={() => onYear(savedYear(loan, row.year))}>✎ Bearbeiten<span className="sr-only">{`: ${row.year}`}</span></button></td>
      </tr>
    )
  }
  // Bei einem geteilten Darlehen steht unter dem Wert der Bank der Anteil des gewählten Objekts.
  const cell = (total: number | null, own: number | null | undefined) => <>{centsText(total)}{own !== null && own !== undefined && <span className="muted block">{`davon hier ${fmtEuro(own)}`}</span>}</>
  const fileLine = (f: LoanFile) => (
    <span className="flex flex-wrap items-baseline gap-2">
      <a href={`/uploads/${encodeURIComponent(f.file)}`} target="_blank" rel="noopener">{f.originalName}</a>
      {f.year !== null && <span className="muted">{`Jahresauszug ${f.year}`}</span>}
      <button type="button" className="btn small ghost" onClick={() => onFileYear(f)}>✎ Jahr ändern<span className="sr-only">{`: ${f.originalName}`}</span></button>
      <button type="button" className="btn small ghost" onClick={() => onRemoveFile(f)}>Vom Darlehen entfernen …<span className="sr-only">{`: ${f.originalName}`}</span></button>
    </span>
  )
  return (
    <>
      <section className="field-group" aria-label="Jahreswerte">
        <CardHeader level={3} title="Jahreswerte" aside={<button type="button" className="btn small secondary" onClick={() => onYear(null)}>+ Jahr anlegen</button>} />
        {rows.length === 0 ? <p className="muted m-0">Noch keine Jahreswerte. Sie stehen im Jahresauszug der Bank: Zinsen, Tilgung und Restschuld am 31. Dezember.</p> : (
          <>
            {shared && <p className="muted m-0">{`„Davon hier“ ist der Anteil von „${propertyName || 'diesem Objekt'}“ nach der Aufteilung.`}</p>}
            <Table className="stacked" aria-label="Jahreswerte">
              <thead><tr><th>Jahr</th><th className="num">Zinsen</th><th className="num">Tilgung</th><th className="num">Restschuld</th><th>Auszug</th><th><span className="sr-only">Aktionen</span></th></tr></thead>
              <tbody>
                {rows.map(tableRow)}
              </tbody>
            </Table>
            {rising.length > 0 && <NoticeBox level="info" title="Restschuld steigt" action="Das kommt vor, etwa bei Auszahlung in Teilen oder gestundeten Zinsen. Eine Aufstockung legen Sie als eigenes Darlehen an. Prüfen Sie sonst die Werte.">{rising.map((t) => <p key={t}>{t}</p>)}</NoticeBox>}
            {rows.some((r) => r.kind !== 'none' && r.row.approximate) && <p className="muted m-0">{APPROXIMATE_TEXT}</p>}
          </>
        )}
        {estimated && <p className="m-0">{ESTIMATE_TEXT}</p>}
        {assumption !== null && <p className="muted m-0">{assumption}</p>}
        {payoffNotes.map((t) => <p key={t} className="m-0">{t}</p>)}
        {end !== null && <p className="m-0">{fixedEndText(end)}</p>}
        {withTerms
          ? <details className="extra-details"><summary>Was die Schätzung nicht abbildet</summary><p className="muted">{`Nicht enthalten sind ${LOAN_ESTIMATE_LIMITS}. Der Wert der Bank kann deshalb abweichen.`}</p></details>
          : <p className="muted m-0">Fehlt der Auszug eines Jahres, kann Mietfuchs die Werte schätzen. Dafür braucht es Sollzins und Rate.</p>}
        <div><button type="button" className="btn small secondary" onClick={onTerms}>{termsLabel}</button></div>
      </section>
      {missingEnd(loan) && <NoticeBox level="info" title="Ist das Darlehen abgelöst?" action="Dann tragen Sie beim Darlehen unter „✎ Bearbeiten“ das „Ende des Darlehens“ ein." />}
      <section className="field-group" aria-label="Sondertilgung, Zuschuss, Ablösung">
        <CardHeader level={3} title="Sondertilgung, Zuschuss, Ablösung" aside={<button type="button" className="btn small secondary" onClick={() => onRepayment(null)}>+ Zahlung anlegen</button>} />
        {loan.repayments.length === 0 ? <p className="muted m-0">Keine eingetragen.</p> : (
          <Table className="stacked" aria-label="Sondertilgung, Zuschuss, Ablösung">
            <thead><tr><th>Datum</th><th>Art</th><th className="num">Betrag</th><th><span className="sr-only">Aktionen</span></th></tr></thead>
            <tbody>
              {loan.repayments.map((r) => (
                <tr key={r.id}>
                  <td data-label="Datum">{fmtDate(r.date)}</td>
                  <td data-label="Art">{repaymentText(r, loans)}</td>
                  <td className="num" data-label="Betrag">{cell(r.amountCents, shared ? propertyCents(sharesOnDay(loan, r.date, r.amountCents), propertyId) : null)}</td>
                  <td className="actions"><button type="button" className="btn small secondary" onClick={() => onRepayment(r)}>✎ Bearbeiten<span className="sr-only">{`: ${repaymentText(r, loans)} vom ${fmtDate(r.date)}`}</span></button></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>
      <section className="field-group" aria-label="Dokumente">
        <CardHeader level={3} title="Dokumente" aside={<button type="button" className="btn small secondary" onClick={onFile}>+ Dokument anlegen</button>} />
        {loan.files.length === 0 ? <p className="muted m-0">Noch keine. Hier stehen die Jahresauszüge und etwa der Darlehensvertrag.</p> : <ul className="m-0">{loan.files.map((f) => <li key={f.file}>{fileLine(f)}</li>)}</ul>}
      </section>
    </>
  )
}
