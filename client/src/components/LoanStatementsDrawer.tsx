// Das Fenster „Jahresauszüge der Bank“ (#1148, Schritt 6): die Werte eines Jahres für alle Darlehen, denen etwas fehlt, je
// Darlehen mit seinem Auszug. Gespeichert wird je Darlehen auf demselben Weg wie im LoanYearsDrawer. Stimmt die Restschuld
// danach nicht mit dem Vorjahr überein, bleibt das Fenster offen und fragt; geändert wird dadurch nichts. Zuletzt fragt der InterestDrawer nach Zinsen, die schon
// als Kostenposition erfasst sind.
import { useRef, useState } from 'react'
import { storeReceipt } from '../aiUpload'
import { api, errorText } from '../api'
import { asksForInterest } from '../financingForm'
import type { LoanYearForm } from '../loanForm'
import { isCleared, savedYear } from '../loanForm'
import { balanceFindings, nothingNew, statementForm, statementsBody, type StatementField } from '../loanStatements'
import { withProperty } from '../property'
import { ifUnchanged, isStale, staleText } from '../staleRecord'
import { loanPropertyIds } from '../../../shared/loans.ts'
import { andList } from '../../../shared/wording.ts'
import type { CostItem, Loan } from '../../../shared/types.ts'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import Field from './Field'
import InterestDrawer, { loadInterestCandidates } from './InterestDrawer'
import LoanYearFields from './LoanYearFields'
import { NoticeBox } from './Notice'

const FIELDS = { interestCents: 'Zinsen', principalCents: 'Tilgung', balanceCents: 'Restschuld' }
type Entry = { form: LoanYearForm; file: File | null }

export default function LoanStatementsDrawer({ year, today, loans, namesOf, onChanged, onStale, onOpenLoan, onClose }: {
  year: number
  today: string
  loans: readonly Loan[]
  // Die Objekte eines Darlehens, `null` bei nur einem Objekt
  namesOf: ((loan: Loan) => string) | null
  onChanged: (loan: Loan) => void
  onStale: () => void
  onOpenLoan: (loan: Loan) => void
  onClose: () => void
}) {
  const [entries, setEntries] = useState<Record<string, Entry>>(() => Object.fromEntries(loans.map((l) => [l.id, { form: statementForm(l, year), file: null }])))
  // Der Stand, den das Formular zeigt; nur er entscheidet, ob ein anderes Fenster dazwischenkam
  const [seen, setSeen] = useState<Record<string, Loan>>(() => Object.fromEntries(loans.map((l) => [l.id, l])))
  // Zählt jedes gelungene Speichern: Das Fenster beginnt danach ohne ungespeicherte Änderungen
  const [round, setRound] = useState(0)
  // Gespeichert, aber noch nicht nachgefragt: Scheitert ein anderes Darlehen, fragt erst das nächste Speichern
  const unasked = useRef(new Map<string, Loan>())
  const errors = useFormError<StatementField>()
  const saving = useSaving()
  const toast = useToast()
  const set = (id: string, patch: Partial<Entry>) => setEntries((all) => ({ ...all, [id]: { ...(all[id] as Entry), ...patch } }))
  const findings = round === 0 ? [] : loans.flatMap((loan) => balanceFindings(loan).filter((f) => f.year === year).map((f) => ({ loan, ...f })))

  const filled = loans.flatMap((l) => { const e = entries[l.id]; return e ? [{ loan: seen[l.id] ?? l, form: e.form, hasFile: e.file !== null }] : [] })
  // Nach der Gegenprobe ist alles gespeichert: Ohne neue Eingabe schließt der Knopf nur noch das Fenster
  const [question, setQuestion] = useState<{ loan: Loan; candidates: CostItem[] } | null>(null)
  // Darlehen, deren Zinsen hier zum ersten Mal eingetragen wurden: Vor dem Schließen fragt das Fenster nach Kostenpositionen dazu
  const interest = useRef(new Map<string, Loan>())
  const settled = round > 0 && nothingNew(filled, year)

  // Wohin es nach den Fragen geht: schließen oder zum Darlehen
  const leave = useRef(onClose)
  async function finish(): Promise<void> {
    setQuestion(null)
    for (const [id, loan] of [...interest.current]) {
      interest.current.delete(id)
      const candidates = await loadInterestCandidates(loan, year, loanPropertyIds(loan))
      if (candidates.length > 0) { setQuestion({ loan, candidates }); return }
    }
    leave.current()
  }
  async function save() {
    if (settled) { await finish(); return }
    const checked = unasked.current.size > 0 && nothingNew(filled, year) ? { body: [] } : statementsBody(filled, year, today)
    if ('problems' in checked) { errors.report(checked.problems); return }
    errors.clear()
    const done: string[] = []
    for (const { loan, values } of checked.body) {
      const propertyId = loanPropertyIds(loan)[0] ?? ''
      const accept = (next: Loan) => { onChanged(next); setSeen((all) => ({ ...all, [next.id]: next })); unasked.current.set(next.id, next) }
      try {
        let current = loan
        if (values) {
          current = await api<Loan>(withProperty(`/api/loans/${loan.id}/years/${year}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...values, ...ifUnchanged(savedYear(loan, year)) }) })
          accept(current)
          if (asksForInterest(savedYear(loan, year), values)) interest.current.set(loan.id, current)
          set(loan.id, { form: statementForm(current, year) })
        }
        const file = entries[loan.id]?.file
        if (file) {
          const name = await storeReceipt(file, { propertyId, year })
          current = await api<Loan>(withProperty(`/api/loans/${loan.id}/files`, propertyId), { method: 'POST', body: JSON.stringify({ file: name, year }) })
          accept(current)
          if (interest.current.has(loan.id)) interest.current.set(loan.id, current)
          set(loan.id, { file: null })
        }
        done.push(loan.label)
      } catch (e) {
        const text = staleText(e, savedYear(loan, year), FIELDS) ?? errorText(e)
        errors.show(`${loan.label}: ${text}${done.length > 0 ? ` Schon gespeichert: ${andList(done)}.` : ''}`)
        if (isStale(e)) onStale()
        return
      }
    }
    const asks = [...unasked.current.values()].some((l) => balanceFindings(l).some((f) => f.year === year))
    unasked.current.clear()
    if (asks) { setRound((n) => n + 1); toast('Gespeichert. Bitte prüfen Sie die Restschuld.', 'info'); return }
    toast(`Jahreswerte ${year} gespeichert.`)
    await finish()
  }

  if (question) return <InterestDrawer key={question.loan.id} loan={question.loan} year={year} candidates={question.candidates} onClose={() => void finish()} onAttached={onStale} />
  return (
    <Drawer key={round} open title={`Jahresauszüge der Bank ${year}`} width={680} cancelLabel={round === 0 ? 'Abbrechen' : 'Schließen'} onClose={() => void finish()} busy={saving.busy} errors={errors}
      value={Object.fromEntries(Object.entries(entries).map(([id, e]) => [id, { form: e.form, file: e.file?.name ?? null }]))}
      onSubmit={() => void saving.run(save)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(save)}>{settled ? 'Stimmt so, schließen' : 'Speichern'}</button>}>
      <div className="stack">
        {findings.map((f) => (
          <NoticeBox key={f.loan.id} level="info" title={`${f.loan.label}: ${f.title}`} action={f.text}>
            <p>{`${f.ask} Ihre Werte sind gespeichert, Mietfuchs ändert daran nichts.`}</p>
            <button type="button" className="btn small secondary" onClick={() => { leave.current = () => onOpenLoan(f.loan); void finish() }}>Jahreswerte und Dokumente öffnen<span className="sr-only">{`: ${f.loan.label}`}</span></button>
          </NoticeBox>
        ))}
        <p className="muted mt-2 mb-0">Die Werte stehen im Jahresauszug der Bank. Was Sie nicht wissen, lassen Sie leer; 0 heißt null Euro, etwa bei der Tilgung, wenn Sie nur Zinsen zahlen.</p>
        {loans.map((l) => {
          const e = entries[l.id]
          if (!e) return null
          const there = (seen[l.id] ?? l).files.filter((f) => f.year === year)
          const fileLabel = there.length > 0 ? 'Weiterer Jahresauszug der Bank' : 'Jahresauszug der Bank'
          return (
            <section key={l.id} className="field-group" aria-label={l.label}>
              <h3 className="m-0">{l.label}</h3>
              {namesOf && <p className="muted m-0">{namesOf(l)}</p>}
              {l.paidOutOn === null && isCleared(savedYear(l, year)) && <p className="muted m-0">{`Gab es dieses Darlehen ${year} noch nicht? Tragen Sie beim Darlehen die Auszahlung ein, dann fragt Mietfuchs erst ab diesem Jahr.`}</p>}
              <LoanYearFields value={e.form} onChange={(patch) => set(l.id, { form: { ...e.form, ...patch } })} field={(name) => errors.field(`${name}:${l.id}`)} />
              {there.map((f) => (
                <p key={f.file} className="m-0">Jahresauszug liegt schon vor: <a href={`/uploads/${encodeURIComponent(f.file)}`} target="_blank" rel="noopener">{f.originalName}</a></p>
              ))}
              <Field label={fileLabel} hint="Freiwillig, PDF oder Bild." {...errors.field(`file:${l.id}`)}>
                <input type="file" aria-label={`${fileLabel}: ${l.label}`} onChange={(ev) => set(l.id, { file: ev.target.files?.[0] ?? null })} />
              </Field>
            </section>
          )
        })}
      </div>
    </Drawer>
  )
}
