// Das Seitenfenster „Ratenvereinbarung“ eines Mietverhältnisses (#988): die Vereinbarungen mit dem Stand je Rate, darunter
// „+ Ratenvereinbarung anlegen“. Anlegen und „✎ Bearbeiten“ zeigen im selben Fenster das Formular (Logik in
// installmentForm.ts); gelöscht wird nur dort („Löschen …“ im Fuß). Gedruckt wird der Ausdruck „Ratenzahlungsvereinbarung“
// (InstallmentLetter.tsx). Den Stand je Rate rechnet der Server (GET /api/installment-plans), das Fenster rechnet nichts.
import { ratePaidParts } from '../../../shared/installments.ts'
import { useCallback, useEffect, useState } from 'react'
import { api, dayText, errorText, fmtDate, fmtEuro } from '../api'
import {
  ACCELERATION_HINT, ACCELERATION_LABEL, ARREARS_HINT, CAPPED_TEXT, NOTHING_TO_AGREE, SUBJECT_LABELS, subjectLabel, differenceText, installmentBody,
  installmentFormOf, lapsedText, newInstallmentForm, otherwiseText, outsideText, planSummary, rateStateLabel, rateStateTone, removeQuestion, suggestRates, targetCents, unreadableDaysText, withDesignation, withSubject,
  untrackedText, type InstallmentField, type InstallmentFormState,
} from '../installmentForm'
import { installmentLetterView } from '../installmentLetter'
import { fetchRatePayment, payableRate, type RatePaymentStart } from '../installmentPayment'
import { effectiveLandlord } from '../landlord'
import { asLetterDesigns, browserLinesNote, canPagePaper, logoPrintNote, pageEdges, printDesign, type LogoSpace } from '../letterDesignView'
import { monthLabel } from '../monthText'
import { letterPdfName } from '../pdfExport'
import { localToday } from '../periodForm'
import type { PrintOutput } from '../printJob'
import { withProperty } from '../property'
import { PAPER_BROWSER_NOTE } from '../rentIncreaseLetterForm'
import { DEPOSIT_SENDER_MISSING_TEXT } from '../depositLetter'
import type { InstallmentOptions, InstallmentPlan, InstallmentPlanView, Property, Settings, Tenancy, Unit } from '../types'
import { useLoad } from '../useLoad'
import { useSaving } from '../useSaving'
import { CardHeader } from './Card'
import Drawer from './Drawer'
import { ErrorSummary, useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field, { FieldMessage } from './Field'
import { InstallmentLetterPrint } from './InstallmentLetter'
import LoadGate from './LoadGate'
import { NoticeBox } from './Notice'
import PrintButtons from './PrintButtons'
import Table from './Table'

type LandlordFields = 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact'
const NO_LANDLORD = { landlordName: '', iban: '', paymentDeadlineDays: 30, landlordAddress: '', landlordContact: '' }

type Loaded = { plans: InstallmentPlanView[]; options: InstallmentOptions }
// Was das Fenster gerade zeigt: die Liste, eine neue Vereinbarung oder eine bestehende im Formular.
type Mode = { kind: 'list' } | { kind: 'new' } | { kind: 'edit'; plan: InstallmentPlanView }

export default function InstallmentDrawer({ tenancy, unit, units = [], property = null, settings = null, onChanged, onPayRate, onClose }: {
  tenancy: Pick<Tenancy, 'id' | 'tenantName' | 'correspondenceAddress' | 'letterSalutation'>
  unit?: Pick<Unit, 'name'> & Partial<Pick<Unit, 'id' | 'address' | 'parentUnitId'>>
  units?: readonly Pick<Unit, 'id' | 'address' | 'parentUnitId'>[]
  property?: Pick<Property, 'id' | 'name' | 'address' | LandlordFields> | null
  settings?: Pick<Settings, LandlordFields> | null
  // Nach jeder gespeicherten Änderung: Mietkonto und offene Posten rechnen danach anders.
  onChanged?: () => void
  // #1094: „Zahlung erfassen“ an einer fälligen Rate; der Aufrufer öffnet damit das Formular „Zahlung anlegen“ des Mietkontos.
  onPayRate?: (pay: RatePaymentStart) => void
  onClose: () => void
}) {
  const propertyId = property?.id
  const [data, setData] = useState<Loaded | null>(null)
  const load = useCallback(async (signal: AbortSignal) => {
    const [plans, options] = await Promise.all([
      api<InstallmentPlanView[]>(withProperty('/api/installment-plans', propertyId), { signal }),
      api<InstallmentOptions>(withProperty(`/api/installment-plans/options?tenancyId=${encodeURIComponent(tenancy.id)}`, propertyId), { signal }),
    ])
    if (!signal.aborted) setData({ plans: plans.filter((p) => p.tenancyId === tenancy.id), options })
  }, [propertyId, tenancy.id])
  const loaded = useLoad(load)
  const [mode, setMode] = useState<Mode>({ kind: 'list' })
  const [form, setForm] = useState<InstallmentFormState | null>(null)
  const [printing, setPrinting] = useState<{ plan: InstallmentPlanView; output: PrintOutput } | null>(null)
  const savingPdf = printing?.output === 'pdf'
  const errors = useFormError<InstallmentField>()
  const saving = useSaving()
  const confirm = useConfirm()
  const toast = useToast()
  const today = localToday()

  // Briefpapier und Logo wie im Fenster „Kaution“: ob der Absender auf dem Papier steht und was dieser Browser druckt.
  const [paper, setPaper] = useState<boolean | null>(null)
  const [paperSkipped, setPaperSkipped] = useState(false)
  const [logoSpace, setLogoSpace] = useState<LogoSpace>(null)
  const logoNote = logoPrintNote(logoSpace)
  const linesNote = browserLinesNote(pageEdges())
  useEffect(() => {
    let alive = true
    api<unknown>(withProperty('/api/letter-design', propertyId))
      .then((d) => {
        if (!alive) return
        const planned = printDesign(asLetterDesigns(d), { legacy: false, pagedPaper: canPagePaper() })
        setPaper(planned.paper !== null)
        setPaperSkipped(planned.paperSkipped)
        setLogoSpace(planned.logoSpace)
      })
      .catch(() => { if (alive) setPaper(false) })
    return () => { alive = false }
  }, [propertyId])

  const landlord = effectiveLandlord(property, settings ?? NO_LANDLORD)
  const letterOf = (p: InstallmentPlanView) => installmentLetterView({
    plan: p, label: p.label, tenancy, unitName: unit?.name ?? p.unitName, unit, units, property, landlord, today,
  })

  function openNew() {
    if (!data) return
    errors.clear()
    setForm(newInstallmentForm(data.options, today))
    setMode({ kind: 'new' })
  }
  function openEdit(plan: InstallmentPlanView) {
    errors.clear()
    setForm(installmentFormOf({ ...plan, rates: plan.rates.map((r) => ({ dueOn: r.dueOn, cents: r.cents })) }))
    setMode({ kind: 'edit', plan })
  }
  function backToList() {
    errors.clear()
    setForm(null)
    setMode({ kind: 'list' })
  }

  const editing = mode.kind === 'edit' ? mode.plan : null
  const planOf = (v: InstallmentPlanView): InstallmentPlan => ({ ...v, rates: v.rates.map((r) => ({ dueOn: r.dueOn, cents: r.cents })) })

  async function save() {
    if (!form || !data) return
    const checked = installmentBody(form, { tenancyId: tenancy.id, options: data.options, plan: editing ? planOf(editing) : null })
    if ('problems' in checked) {
      errors.report(checked.problems)
      return
    }
    try {
      if (editing) await api(withProperty(`/api/installment-plans/${editing.id}`, propertyId), { method: 'PUT', body: JSON.stringify(checked.body) })
      else await api(withProperty('/api/installment-plans', propertyId), { method: 'POST', body: JSON.stringify(checked.body) })
      toast(editing ? 'Ratenvereinbarung gespeichert.' : 'Ratenvereinbarung angelegt.')
      backToList()
      await loaded.reload()
      onChanged?.()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  async function remove(plan: InstallmentPlanView) {
    const ok = await confirm({ ...removeQuestion(plan), confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api(withProperty(`/api/installment-plans/${plan.id}`, propertyId), { method: 'DELETE' })
      toast('Ratenvereinbarung gelöscht.')
      backToList()
      await loaded.reload()
      onChanged?.()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  function suggest() {
    if (!form || !data) return
    const r = suggestRates(form, targetCents(form, data.options, editing))
    if ('problems' in r) errors.report(r.problems)
    else {
      errors.clear()
      setForm({ ...form, rates: r.body })
    }
  }

  const title = mode.kind === 'list' ? `Ratenvereinbarung: ${tenancy.tenantName}`
    : mode.kind === 'new' ? `Neue Ratenvereinbarung: ${tenancy.tenantName}` : `Ratenvereinbarung bearbeiten: ${tenancy.tenantName}`

  return (
    <>
      <Drawer key={mode.kind === 'edit' ? `edit-${mode.plan.id}` : mode.kind} open title={title} width={640}
        cancelLabel={mode.kind === 'list' ? 'Schließen' : 'Abbrechen'}
        onClose={mode.kind === 'list' ? onClose : backToList}
        value={form} busy={saving.busy || savingPdf} errors={errors}
        onSubmit={form ? () => void saving.run(save) : undefined}
        actions={form ? <button className="btn" disabled={saving.busy} onClick={() => void saving.run(save)}>{editing ? 'Speichern' : 'Anlegen'}</button> : undefined}
        remove={editing ? { onRemove: () => void remove(editing) } : undefined}>
        {/* LoadGate legt den Inhalt in ein bloßes div; `stack` gibt ihm den Abstand der Blöcke (Sichtprüfung vor 0.26.0) */}
        <LoadGate state={loaded.state} retry={loaded.retry} what="die Ratenvereinbarungen">
          <div className="stack">
            {data && mode.kind === 'list' && (
              <PlanList plans={data.plans} canCreate={data.options.settlements.length > 0 || data.options.months.length > 0 || data.options.claims.length > 0}
                onNew={openNew} onEdit={openEdit} onPrint={(plan, output) => setPrinting({ plan, output })} printBusy={savingPdf} today={today} onPay={onPayRate} propertyId={propertyId} />
            )}
            {data && form && mode.kind !== 'list' && (
              <PlanForm form={form} setForm={setForm} options={data.options} plan={editing} errors={errors} onSuggest={suggest} />
            )}
            {mode.kind === 'list' && data && data.plans.length > 0 && (
              <>
                {linesNote && <p className="muted">{linesNote}</p>}
                {paperSkipped && <NoticeBox level="info" title="Briefpapier druckt dieser Browser nicht">{PAPER_BROWSER_NOTE}</NoticeBox>}
                {logoNote && <NoticeBox level="info" title={logoNote.title} action={logoNote.text} />}
                {paper === false && landlord.landlordName.trim() === '' && <p className="muted">{DEPOSIT_SENDER_MISSING_TEXT}</p>}
              </>
            )}
          </div>
        </LoadGate>
      </Drawer>
      {printing && (
        <InstallmentLetterPrint title={`Ratenzahlungsvereinbarung ${tenancy.tenantName}`} output={printing.output} view={letterOf(printing.plan)}
          pdfName={letterPdfName({ when: today, what: 'Ratenvereinbarung', unit: unit?.name ?? printing.plan.unitName, tenant: tenancy.tenantName })} propertyId={propertyId} onDone={() => setPrinting(null)} />
      )}
    </>
  )
}

// Exportiert für die Musterseite (pages/Muster.tsx), die das Fenster ohne Server zeigt.
export function PlanList({ plans, canCreate, onNew, onEdit, onPrint, printBusy = false, today, onPay, propertyId }: {
  plans: InstallmentPlanView[]
  canCreate: boolean
  onNew: () => void
  onEdit: (p: InstallmentPlanView) => void
  onPrint: (p: InstallmentPlanView, output: PrintOutput) => void
  // Eine Datei wird geschrieben: Nichts darf das Fenster schließen oder das Blatt wegnehmen
  printBusy?: boolean
  // Ohne `onPay` (Musterseite) keine Knöpfe „Zahlung erfassen“
  today?: string
  onPay?: (pay: RatePaymentStart) => void
  propertyId?: string | null
}) {
  // #1094 (Durchsicht Leistung): Der Vorschlag kommt erst auf Klick vom Server; bis dahin ist der Knopf gesperrt
  const [preparing, setPreparing] = useState<string | null>(null)
  // Lehnt der Server ab oder fehlt die Verbindung, steht sein Satz hier; ein Formular öffnet dann nicht (Durchsicht S1)
  const [payError, setPayError] = useState<string | null>(null)
  async function pay(p: InstallmentPlanView, k: number) {
    if (!onPay || !today) return
    setPreparing(`${p.id}:${k}`)
    setPayError(null)
    try {
      const start = await fetchRatePayment(p, k, today, propertyId)
      if (start) onPay(start)
    } catch (e) {
      setPayError(errorText(e))
    } finally {
      setPreparing(null)
    }
  }
  return (
    <>
      <CardHeader level={3} title="Vereinbarungen"
        aside={canCreate ? <button className="btn small secondary" disabled={printBusy} onClick={onNew}>+ Ratenvereinbarung anlegen</button> : undefined} />
      {payError && <NoticeBox level="error" title="Zahlung nicht vorbereitet" action={payError} />}
      {plans.length === 0 && <p>Für dieses Mietverhältnis ist noch keine Ratenvereinbarung angelegt.</p>}
      {plans.map((p) => {
        const lapsed = lapsedText(p)
        const untracked = untrackedText(p)
        const outside = outsideText(p)
        const unreadable = unreadableDaysText(p)
        const parts = ratePaidParts(p)
        return (
          <section key={p.id} className="field-group" aria-label={p.label}>
            <h4 className="m-0">{p.label}</h4>
            <p className="m-0">{planSummary(p)}</p>
            {p.acceleration && <p className="muted m-0">Mit Verfallklausel.</p>}
            {outside && <NoticeBox level="warning" title="Nicht in den Raten enthalten" action={outside} />}
            {p.capped && <NoticeBox level="warning" title="Vereinbarung prüfen" action={[otherwiseText(p), CAPPED_TEXT].filter((t) => t !== null).join(' ')} />}
            {unreadable && <NoticeBox level="warning" title="Datum prüfen" action={unreadable} />}
            {untracked && <NoticeBox level="warning" title="Nicht mehr im Mietkonto geführt" action={untracked} />}
            {lapsed && <NoticeBox level="warning" title="Rate überfällig" action={lapsed} />}
            {/* Durchsicht C3: am Handy (unter 640 px) jede Rate als Karte, sonst rollte das schmale Fenster seitlich */}
            <Table className="stacked" aria-label={`Raten: ${p.label}`}>
              <thead><tr><th>Fällig am</th><th className="num">Betrag</th><th className="num">Gezahlt</th><th>Stand</th>{onPay && <th><span className="sr-only">Aktionen</span></th>}</tr></thead>
              <tbody>
                {p.rates.map((r, k) => {
                  // #1094: nur an einer fälligen, nicht gedeckten Rate; sonst kein Knopf (nichts zu erfassen)
                  const payable = onPay !== undefined && today !== undefined && payableRate(p, k, today)
                  const busy = preparing === `${p.id}:${k}`
                  return (
                    <tr key={k}>
                      <td data-label="Fällig am">{dayText(r.dueOn)}</td>
                      <td className="num" data-label="Betrag">{fmtEuro(r.cents)}</td>
                      <td className="num" data-label="Gezahlt">{p.undetermined || p.superseded ? '-' : fmtEuro(parts[k]?.paid ?? 0)}
                        {/* Unter dem Betrag statt als Spalte: sonst rollte die Tabelle im Fenster seitlich */}
                        {(parts[k]?.otherwise ?? 0) > 0 && <><br /><span className="muted fine">anders erledigt:<br />{fmtEuro(parts[k]?.otherwise ?? 0)}</span></>}</td>
                      <td data-label="Stand"><span className={`badge ${rateStateTone(r.state) === 'neutral' ? 'gray' : rateStateTone(r.state)}`}>{rateStateLabel(r.state, parts[k])}</span></td>
                      {onPay && <td className="actions">{payable && <button type="button" className="btn small secondary" disabled={printBusy || preparing !== null} onClick={() => void pay(p, k)}>{busy ? 'Wird vorbereitet …' : 'Zahlung erfassen'}<span className="sr-only">{`: Rate vom ${fmtDate(r.dueOn)}`}</span></button>}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </Table>
            {p.note && <p className="muted m-0">{p.note}</p>}
            <div className="flex gap-2 flex-wrap">
              <button className="btn small secondary" disabled={printBusy} onClick={() => onEdit(p)}>✎ Bearbeiten<span className="sr-only">{`: ${p.label}`}</span></button>
              <PrintButtons className="btn small secondary" pdfClassName="btn small secondary" label={<>Vereinbarung drucken<span className="sr-only">{`: ${p.label}`}</span></>} about={p.label}
                disabled={printBusy || unreadable !== null} onPrint={(output) => onPrint(p, output)} />
            </div>
          </section>
        )
      })}
      {onPay && today && plans.some((p) => p.rates.some((_, k) => payableRate(p, k, today))) && (
        <p className="muted">„Zahlung erfassen“ öffnet im Mietkonto die Zahlung mit Betrag, Datum und Zuordnung vorbelegt; gebucht wird erst beim Anlegen.</p>
      )}
      {!canCreate && <p className="muted">{NOTHING_TO_AGREE}</p>}
      <p className="muted">Der Ausdruck zeigt die Vereinbarung, wie sie gespeichert ist; beide Seiten unterschreiben ihn.</p>
    </>
  )
}

export function PlanForm({ form, setForm, options, plan, errors, onSuggest }: {
  form: InstallmentFormState
  setForm: (f: InstallmentFormState) => void
  options: InstallmentOptions
  plan: InstallmentPlanView | null
  errors: ReturnType<typeof useFormError<InstallmentField>>
  onSuggest: () => void
}) {
  const target = targetCents(form, options, plan)
  const diff = differenceText(form.rates, target)
  const setRate = (k: number, patch: Partial<InstallmentFormState['rates'][number]>) =>
    setForm({ ...form, rates: form.rates.map((r, i) => (i === k ? { ...r, ...patch } : r)) })
  return (
    <>
      {plan ? (
        <p><strong>{plan.label}</strong>, zusammen {fmtEuro(plan.totalCents)}. Gegenstand und Betrag einer Vereinbarung bleiben; für etwas anderes legen Sie eine neue an.</p>
      ) : (
        <>
          <fieldset className="field-group" id={errors.field('subject').id} tabIndex={-1}>
            <legend className="field-legend">Worüber?</legend>
            {errors.field('subject').error && <FieldMessage error={errors.field('subject').error ?? ''} />}
            {options.settlements.length > 0 && (
              <label className="checkline">
                <input type="radio" name="installment-subject" checked={form.subject === 'settlement'} onChange={() => setForm(withSubject(form, options, 'settlement'))} />{' '}
                {SUBJECT_LABELS.settlement}
              </label>
            )}
            {options.months.length > 0 && (
              <label className="checkline">
                <input type="radio" name="installment-subject" checked={form.subject === 'arrears'} onChange={() => setForm(withSubject(form, options, 'arrears'))} />{' '}
                {subjectLabel('arrears', options)}
              </label>
            )}
            {options.claims.length > 0 && (
              <label className="checkline">
                <input type="radio" name="installment-subject" checked={form.subject === 'claim'} onChange={() => setForm(withSubject(form, options, 'claim'))} />{' '}
                {subjectLabel('claim', options)}
              </label>
            )}
          </fieldset>
          {form.subject === 'settlement' && (
            <div className="field-grid">
              <Field label="Abrechnung" required {...errors.field('designation')}>
                <select value={form.designation} onChange={(e) => setForm(withDesignation(form, options, e.target.value))}>
                  {options.settlements.every((s) => s.designation !== form.designation) && <option value={form.designation}>Bitte wählen</option>}
                  {options.settlements.map((s) => <option key={s.designation} value={s.designation}>{`${s.label} (offen ${fmtEuro(s.openCents)})`}</option>)}
                </select>
              </Field>
              <Field label="Betrag €" width="s" hint="Der ganze offene Rest, nicht änderbar. Zahlt der Mieter einen Teil sofort, ist das die erste Rate." {...errors.field('amount')}>
                <input value={form.amount} readOnly className="muted bg-transparent border-dashed" />
              </Field>
            </div>
          )}
          {form.subject === 'claim' && (
            <div className="field-grid">
              <Field label="Forderung" required {...errors.field('designation')}>
                <select value={form.designation} onChange={(e) => setForm(withDesignation(form, options, e.target.value))}>
                  {options.claims.every((s) => s.designation !== form.designation) && <option value={form.designation}>Bitte wählen</option>}
                  {options.claims.map((s) => <option key={s.designation} value={s.designation}>{`${s.label} (offen ${fmtEuro(s.openCents)})`}</option>)}
                </select>
              </Field>
              <Field label="Betrag €" width="s" hint="Der ganze offene Rest, nicht änderbar. Zahlt der Mieter einen Teil sofort, ist das die erste Rate." {...errors.field('amount')}>
                <input value={form.amount} readOnly className="muted bg-transparent border-dashed" />
              </Field>
            </div>
          )}
          {form.subject === 'arrears' && (
            <fieldset className="field-group" id={errors.field('months').id} tabIndex={-1}>
              <legend className="field-legend">Monate mit offener Miete</legend>
              {errors.field('months').error && <FieldMessage error={errors.field('months').error ?? ''} />}
              {options.months.map((m) => (
                <label key={m.month} className="checkline">
                  <input type="checkbox" checked={form.months.includes(m.month)} onChange={(e) => setForm({
                    ...form, months: e.target.checked ? [...form.months, m.month] : form.months.filter((x) => x !== m.month),
                  })} />{' '}
                  {`${monthLabel(m.month)}: offen ${fmtEuro(m.cents)}`}
                </label>
              ))}
              <p className="muted">{ARREARS_HINT}</p>
            </fieldset>
          )}
        </>
      )}
      <Field label="Vereinbart am" required width="s" {...errors.field('agreedOn')}>
        <input type="date" value={form.agreedOn} onChange={(e) => setForm({ ...form, agreedOn: e.target.value })} />
      </Field>
      <fieldset className="field-group">
        <legend className="field-legend">Gleiche Raten vorschlagen</legend>
        <div className="field-grid">
          <Field label="Anzahl der Raten" width="s" {...errors.field('count')}>
            <input value={form.count} inputMode="numeric" onChange={(e) => setForm({ ...form, count: e.target.value })} />
          </Field>
          <Field label="Erste Rate fällig am" width="s" {...errors.field('firstDue')}>
            <input type="date" value={form.firstDue} onChange={(e) => setForm({ ...form, firstDue: e.target.value })} />
          </Field>
        </div>
        <div><button type="button" className="btn small secondary" onClick={onSuggest}>Raten vorschlagen</button></div>
        <p className="muted">Der Vorschlag ersetzt die Raten unten; danach lassen sich Tage und Beträge einzeln ändern.</p>
      </fieldset>
      <fieldset className="field-group" id={errors.field('rates').id} tabIndex={-1}>
        <legend className="field-legend">Raten</legend>
        {errors.field('rates').error && <FieldMessage error={errors.field('rates').error ?? ''} />}
        {form.rates.length === 0 && <p className="muted">Noch keine Raten. Legen Sie sie mit „Raten vorschlagen“ an.</p>}
        {form.rates.map((r, k) => (
          <div key={k} className="field-grid">
            <Field label={`${k + 1}. Rate fällig am`} required width="s" {...errors.field(`due-${k}`)}>
              <input type="date" value={r.dueOn} onChange={(e) => setRate(k, { dueOn: e.target.value })} />
            </Field>
            <Field label={`${k + 1}. Rate €`} required width="s" {...errors.field(`cents-${k}`)}>
              <input value={r.amount} inputMode="decimal" onChange={(e) => setRate(k, { amount: e.target.value })} />
            </Field>
          </div>
        ))}
        {diff && <p role="status">{diff}</p>}
      </fieldset>
      <label className="checkline">
        <input type="checkbox" checked={form.acceleration} onChange={(e) => setForm({ ...form, acceleration: e.target.checked })} />{' '}
        {ACCELERATION_LABEL}
      </label>
      <p className="muted">{ACCELERATION_HINT}</p>
      <Field label="Notiz" {...errors.field('note')}>
        <textarea value={form.note} rows={2} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </Field>
    </>
  )
}
