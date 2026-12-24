// Das Seitenfenster „Jahreswerte und Dokumente“ eines Darlehens (#1148, Schritt 3): je Jahr Zinsen, Tilgung und Restschuld
// laut Bank mit dem Jahresauszug, dazu Sondertilgungen und Tilgungszuschüsse und weitere Dokumente. Anlegen und Bearbeiten
// zeigen im selben Fenster das Formular (Muster InstallmentDrawer). Dokumente sind Belege aus `uploads/`: Derselbe Auszug
// darf an der Kostenposition der Zinsen hängen, deshalb lässt sich auch ein schon abgelegter Beleg wählen.
import { useEffect, useRef, useState } from 'react'
import { storeReceipt } from '../aiUpload'
import { api, errorText, fmtDate, fmtEuro } from '../api'
import { APPROXIMATE_TEXT, centsText, isShared, newRepaymentForm, newYearForm, removeFileQuestion, repaymentBody, repaymentToForm, savedYear, yearBody, yearRows, yearToForm, type LoanRepaymentField, type LoanRepaymentForm, type LoanYearField, type LoanYearForm } from '../loanForm'
import { withProperty } from '../property'
import { ifUnchanged, isStale, staleText, type StaleFields } from '../staleRecord'
import { LOAN_REPAYMENT_LABELS } from '../../../shared/loans.ts'
import { sharesOnDay, propertyCents } from '../../../shared/loanShares.ts'
import type { Loan, LoanFile, LoanRepayment, LoanRepaymentKind, LoanYear, UploadEntry } from '../../../shared/types.ts'
import { useSaving } from '../useSaving'
import { CardHeader } from './Card'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import Table from './Table'
import Term from './Term'

const YEAR_FIELDS: StaleFields = { interestCents: 'Zinsen', principalCents: 'Tilgung', balanceCents: 'Restschuld' }
const REPAYMENT_FIELDS: StaleFields = { kind: 'Art', date: 'Datum', amountCents: 'Betrag' }
type Mode =
  | { kind: 'list' }
  | { kind: 'year'; saved: LoanYear | null }
  | { kind: 'repayment'; saved: LoanRepayment | null }
  | { kind: 'file' }

export default function LoanYearsDrawer({ loan, propertyId, propertyName, today, onClose, onChanged, onStale }: {
  loan: Loan
  propertyId: string
  propertyName: string
  today: string
  onClose: () => void
  onChanged: (loan: Loan) => void
  onStale: () => void
}) {
  const [mode, setMode] = useState<Mode>({ kind: 'list' })
  const [year, setYear] = useState<LoanYearForm>(() => newYearForm(loan, today))
  const [repayment, setRepayment] = useState<LoanRepaymentForm>(newRepaymentForm)
  const [file, setFile] = useState<File | null>(null)
  const [receipts, setReceipts] = useState<UploadEntry[]>([])
  const errors = useFormError<LoanYearField | LoanRepaymentField>()
  const saving = useSaving()
  const confirm = useConfirm()
  const toast = useToast()
  // Der Stand, den das Formular zeigt: bei einem neuen Jahr der leere, sonst überschriebe es ein anderswo eingetragenes.
  const seen = useRef<object | null>(null)
  const base = `/api/loans/${loan.id}`
  const withFile = mode.kind === 'year' || mode.kind === 'file'

  useEffect(() => {
    if (!withFile) return
    let alive = true
    api<UploadEntry[]>(withProperty('/api/uploads', propertyId)).then((list) => { if (alive) setReceipts(list.filter((u) => u.kind !== 'meterPhoto')) }, () => { /* dann bleibt das Hochladen */ })
    return () => { alive = false }
  }, [withFile, propertyId])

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
  async function attach(forYear: number | null): Promise<void> {
    const name = file ? await storeReceipt(file, { propertyId, year: forYear ?? Number(today.slice(0, 4)) }) : year.existing
    if (!name) return
    onChanged(await api<Loan>(withProperty(`${base}/files`, propertyId), { method: 'POST', body: JSON.stringify({ file: name, year: forYear }) }))
  }

  async function saveYear(saved: LoanYear | null) {
    const checked = yearBody(year, today, { hasFile: file !== null || year.existing !== '', isNew: saved === null, loan })
    if ('problems' in checked) { errors.report(checked.problems); return }
    errors.clear()
    const { year: y, values } = checked.body
    try {
      if (values) {
        const next = await api<Loan>(withProperty(`${base}/years/${y}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...values, ...ifUnchanged(saved ? seen.current : savedYear({ years: [] }, y)) }) })
        onChanged(next)
        // Scheitert danach das Anhängen, bleibt das Formular offen und kennt den gespeicherten Stand.
        seen.current = savedYear(next, y)
        setMode({ kind: 'year', saved: savedYear(next, y) })
      }
      await attach(y)
      toast(`Jahr ${y} gespeichert.`)
      backToList()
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

  const submit = mode.kind === 'year' ? () => saveYear(mode.saved) : mode.kind === 'repayment' ? () => saveRepayment(mode.saved) : mode.kind === 'file' ? saveFile : null
  const savedYearValue = mode.kind === 'year' ? mode.saved : null
  const savedRepayment = mode.kind === 'repayment' ? mode.saved : null
  const title = mode.kind === 'list' ? `Jahreswerte und Dokumente: ${loan.label}`
    : mode.kind === 'year' ? (mode.saved ? `Jahr ${mode.saved.year} bearbeiten` : 'Jahr anlegen')
      : mode.kind === 'file' ? 'Dokument anlegen'
        : mode.saved ? `${LOAN_REPAYMENT_LABELS[mode.saved.kind]} bearbeiten` : 'Sondertilgung anlegen'
  // Belege des Objekts, die noch nicht an diesem Darlehen liegen
  const choices = receipts.filter((u) => !loan.files.some((f) => f.file === u.file))
  const fileFields = (
    <>
      <Field label={mode.kind === 'year' ? 'Jahresauszug der Bank' : 'Datei'} hint="PDF oder Bild. Die Datei steht danach auch unter „Unterlagen“." {...errors.field('file')}>
        <input type="file" aria-label={mode.kind === 'year' ? 'Jahresauszug der Bank' : 'Datei'} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setYear({ ...year, existing: '' }) }} />
      </Field>
      {choices.length > 0 && file === null && (
        <Field label="Oder ein Beleg, der schon in Mietfuchs liegt" hint="Etwa der Auszug, der schon an der Kostenposition der Zinsen hängt." {...errors.field('existing')}>
          <select value={year.existing} onChange={(e) => setYear({ ...year, existing: e.target.value })}>
            <option value="">Keiner</option>
            {choices.map((u) => <option key={u.file} value={u.file}>{`${u.originalName || u.file}${u.year === null ? '' : ` (${u.year})`}`}</option>)}
          </select>
        </Field>
      )}
    </>
  )

  return (
    <Drawer key={mode.kind} open title={title} width={mode.kind === 'list' ? 920 : 680} cancelLabel={mode.kind === 'list' ? 'Schließen' : 'Abbrechen'} onClose={mode.kind === 'list' ? onClose : backToList}
      value={mode.kind === 'list' ? null : mode.kind === 'repayment' ? repayment : { year, file: file?.name ?? null }} busy={saving.busy} errors={errors}
      onSubmit={submit ? () => void saving.run(submit) : undefined}
      actions={submit ? <button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{savedYearValue || savedRepayment ? 'Speichern' : 'Anlegen'}</button> : undefined}
      remove={savedYearValue && loan.years.some((y) => y.year === savedYearValue.year)
        ? { onRemove: () => void remove(`years/${savedYearValue.year}`, { title: `Jahreswerte ${savedYearValue.year} löschen?`, message: 'Ein Jahresauszug zu diesem Jahr bleibt. Der Verlauf holt die Werte zurück.' }, `Jahreswerte ${savedYearValue.year} gelöscht.`) }
        : savedRepayment ? { onRemove: () => void remove(`repayments/${savedRepayment.id}`, { title: `${LOAN_REPAYMENT_LABELS[savedRepayment.kind]} vom ${fmtDate(savedRepayment.date)} löschen?`, message: `${fmtEuro(savedRepayment.amountCents)}. Der Verlauf holt sie zurück.` }, 'Zahlung gelöscht.') } : undefined}>
      <div className="stack">
        {mode.kind === 'list' && (
          <LoanYearsList loan={loan} propertyId={propertyId} propertyName={propertyName} onYear={openYear} onRepayment={openRepayment} onFile={() => { setYear({ ...year, existing: '' }); show({ kind: 'file' }) }} onRemoveFile={(f) => void removeFile(f)} />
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
        {mode.kind === 'repayment' && (
          <>
            <Field label="Art" required {...errors.field('kind')}>
              <select value={repayment.kind} onChange={(e) => setRepayment({ ...repayment, kind: e.target.value as LoanRepaymentKind })}>
                {(['extra', 'grant'] as const).map((k) => <option key={k} value={k}>{LOAN_REPAYMENT_LABELS[k]}</option>)}
              </select>
            </Field>
            <p className="muted m-0">Eine Sondertilgung zahlen Sie zusätzlich zur Rate. Ein Tilgungszuschuss mindert die Schuld, ohne dass Sie zahlen, etwa bei einem Förderdarlehen.</p>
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

// Exportiert für die Musterseite (pages/Muster.tsx).
export function LoanYearsList({ loan, propertyId, propertyName, onYear, onRepayment, onFile, onRemoveFile }: {
  loan: Loan; propertyId: string; propertyName: string
  onYear: (saved: LoanYear | null) => void
  onRepayment: (saved: LoanRepayment | null) => void
  onFile: () => void
  onRemoveFile: (f: LoanFile) => void
}) {
  const rows = yearRows(loan, propertyId)
  const shared = isShared(loan, propertyId)
  // Bei einem geteilten Darlehen steht unter dem Wert der Bank der Anteil des gewählten Objekts.
  const cell = (total: number | null, own: number | null | undefined) => <>{centsText(total)}{own !== null && own !== undefined && <span className="muted block">{`davon hier ${fmtEuro(own)}`}</span>}</>
  const fileLine = (f: LoanFile) => (
    <span className="flex flex-wrap items-baseline gap-2">
      <a href={`/uploads/${encodeURIComponent(f.file)}`} target="_blank" rel="noopener">{f.originalName}</a>
      {f.year !== null && <span className="muted">{`Jahresauszug ${f.year}`}</span>}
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
                {rows.map((r) => (
                  <tr key={r.year}>
                    <td data-label="Jahr">{r.year}{r.approximate && <span className="block"><span className="badge gray">Näherung</span></span>}</td>
                    <td className="num" data-label="Zinsen">{cell(r.values?.interestCents ?? null, r.own?.interestCents)}</td>
                    <td className="num" data-label="Tilgung">{cell(r.values?.principalCents ?? null, r.own?.principalCents)}</td>
                    <td className="num" data-label="Restschuld">{cell(r.values?.balanceCents ?? null, r.own?.balanceCents)}</td>
                    <td data-label="Auszug">{r.files.length === 0 ? 'fehlt' : r.files.map((f) => <a key={f.file} className="block" href={`/uploads/${encodeURIComponent(f.file)}`} target="_blank" rel="noopener">Öffnen<span className="sr-only">{`: ${f.originalName}`}</span></a>)}</td>
                    <td className="actions"><button type="button" className="btn small secondary" onClick={() => onYear(savedYear(loan, r.year))}>✎ Bearbeiten<span className="sr-only">{`: ${r.year}`}</span></button></td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {rows.some((r) => r.approximate) && <p className="muted m-0">{APPROXIMATE_TEXT}</p>}
          </>
        )}
      </section>
      <section className="field-group" aria-label="Sondertilgungen und Tilgungszuschüsse">
        <CardHeader level={3} title="Sondertilgungen und Tilgungszuschüsse" aside={<button type="button" className="btn small secondary" onClick={() => onRepayment(null)}>+ Sondertilgung anlegen</button>} />
        {loan.repayments.length === 0 ? <p className="muted m-0">Keine eingetragen.</p> : (
          <Table className="stacked" aria-label="Sondertilgungen und Tilgungszuschüsse">
            <thead><tr><th>Datum</th><th>Art</th><th className="num">Betrag</th><th><span className="sr-only">Aktionen</span></th></tr></thead>
            <tbody>
              {loan.repayments.map((r) => (
                <tr key={r.id}>
                  <td data-label="Datum">{fmtDate(r.date)}</td>
                  <td data-label="Art">{LOAN_REPAYMENT_LABELS[r.kind]}</td>
                  <td className="num" data-label="Betrag">{cell(r.amountCents, shared ? propertyCents(sharesOnDay(loan, r.date, r.amountCents), propertyId) : null)}</td>
                  <td className="actions"><button type="button" className="btn small secondary" onClick={() => onRepayment(r)}>✎ Bearbeiten<span className="sr-only">{`: ${LOAN_REPAYMENT_LABELS[r.kind]} vom ${fmtDate(r.date)}`}</span></button></td>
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
