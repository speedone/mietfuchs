// Das Seitenfenster „Darlehen anlegen/bearbeiten“ (#1148, Schritt 3): die Stammdaten und, erst über „Auf mehrere aufteilen“,
// die Aufteilung auf Objekte und Wohnungen. Prüfung und Rumpf in loanForm.ts. Jahreswerte stehen im LoanYearsDrawer.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, errorText, dayText, fmtEuro } from '../api'
import { candidateText, interestLeftBehind, itemYear } from '../financingForm'
import { addPart, addSplit, amountChangeOf, amountHint, divide, effectiveForm, isTopUp, leftProperties, loanBody, loanToForm, newLoanForm, placeGroups, removeLoanQuestion, removePart, removeSplit, restText, savedText, setPart, setSplitFrom, setWholePlace, topUpForm, undivide, undividedPlace, wholePlace, type LoanField, type LoanForm, type PlaceGroup } from '../loanForm'
import { loanPropertyIds } from '../../../shared/loans.ts'
import { hasTerms } from '../loanTermsForm'
import { withProperty } from '../property'
import { ifUnchanged, isStale, refreshSeen, staleText, type StaleFields } from '../staleRecord'
import type { CostItem, ItemFinancing, Loan, Property, Unit } from '../../../shared/types.ts'
import { andList } from '../../../shared/wording.ts'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError, type FormErrors } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field, { FieldMessage } from './Field'
import IbanInput from './IbanInput'
import LoanTermsFields from './LoanTermsFields'
import { NoticeBox } from './Notice'
import Term from './Term'

const STALE_FIELDS: StaleFields = {
  label: 'Bezeichnung', lender: 'Bank', iban: 'IBAN', amountCents: 'Darlehensbetrag', paidOutOn: 'Auszahlung', firstPaymentOn: 'Erste Rate', endsOn: 'Ende', note: 'Notiz', splits: 'Aufteilung', terms: 'Zinsbindung und Konditionen',
}
type Name = Pick<Property, 'id' | 'name'>

// Zinsen, die bei einem verlassenen Objekt als Kostenposition stehen (#1312); `null`: ließ sich nicht prüfen
type Behind = { propertyId: string; items: CostItem[] | null; assigned: boolean }
// So lange wartet das Speichern höchstens auf diese Prüfung
const CHECK_LIMIT_MS = 4_000
// Lehnt nie ab: Eine gescheiterte Prüfung hält das Speichern nicht auf.
const interestBehind = (left: string, loanId: string): Promise<Behind[]> => Promise.all(left.split(' ').map(async (id) => {
  try {
    const [items, saved] = await Promise.all([api<CostItem[]>(withProperty('/api/costItems', id)), api<ItemFinancing[]>(withProperty('/api/item-financing', id))])
    const found = interestLeftBehind(items, saved, loanId)
    return { propertyId: id, items: found, assigned: found.some((c) => saved.some((s) => s.costItemId === c.id)) }
  } catch {
    return { propertyId: id, items: null, assigned: false }
  }
}))
function inTime(check: Promise<Behind[]>, left: string): Promise<Behind[]> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Behind[]>((resolve) => { timer = setTimeout(() => resolve(left.split(' ').map((propertyId) => ({ propertyId, items: null, assigned: false }))), CHECK_LIMIT_MS) })
  return Promise.race([check, late]).finally(() => clearTimeout(timer))
}
// Doppelt zählt nur eine zugeordnete Position; eine andere nimmt der Bericht als „vermutlich Finanzierung“ heraus.
const behindText = (name: string, assigned: boolean): string =>
  `Dort stehen Kostenpositionen mit Darlehenszinsen. Mietfuchs verschiebt sie nicht, weil sie in die Steuerübersicht eingehen. Gehören sie zu diesem Darlehen, erfassen Sie sie beim neuen Objekt und löschen Sie sie bei „${name}“ unter „Kosten“.${assigned ? ' Die Zinsen zählen im Bericht „Rendite und Geldfluss“ sonst doppelt.' : ''}`
const BehindList = ({ items }: { items: readonly CostItem[] }) => <ul className="m-0">{items.map((c) => <li key={c.id}>{`${itemYear(c)}: ${candidateText(c)}`}</li>)}</ul>

// Verglichen werden nur die Angaben dieses Fensters; der Server nennt bei einem alten Stand auch nur sie.
const staleView = ({ years: _years, repayments: _repayments, files: _files, id: _id, ...core }: Loan) => core

export default function LoanDrawer({ loan, start = null, openTerms = false, propertyId, properties, onClose, onSaved, onCreated, onTopUp, onStale }: {
  loan: Loan | null
  // Vorbelegung eines neuen Darlehens: der Mehrbetrag einer Aufstockung
  start?: LoanForm | null
  // Kommt aus den Jahreswerten: der Abschnitt „Konditionen“ ist gleich offen
  openTerms?: boolean
  propertyId: string
  properties: readonly Name[]
  onClose: () => void
  onSaved: () => void
  // Ein neues Darlehen steht: Weiter geht es bei seinen Jahreswerten und Dokumenten (#1308)
  onCreated: (loan: Loan) => void
  // Das Darlehen wurde aufgestockt: gespeichert ist der Rest, der Mehrbetrag wird ein zweites
  onTopUp: (start: LoanForm) => void
  onStale: () => void
}) {
  const [form, setForm] = useState<LoanForm>(() => (loan ? loanToForm(loan) : start ?? newLoanForm(propertyId)))
  // Der gespeicherte Stand, auf den sich die Frage nach dem geänderten Betrag bezieht; folgt `seen`
  const [stored, setStored] = useState(loan)
  const [units, setUnits] = useState<Unit[]>([])
  const [unitsMissing, setUnitsMissing] = useState(false)
  const errors = useFormError<LoanField>()
  const saving = useSaving()
  const confirm = useConfirm()
  const toast = useToast()
  const seen = useRef<Loan | undefined>(loan ?? undefined)
  useEffect(() => {
    let alive = true
    if (seen.current) refreshSeen(seen, seen.current, { load: () => api<Loan[]>(withProperty('/api/loans', propertyId)), adopt: (now) => { setForm(loanToForm(now)); setStored(now) } }, () => alive)
    return () => { alive = false }
  }, [propertyId])
  // Die Wohnungen aller Objekte: Ein Darlehen reicht über das gewählte Objekt hinaus.
  const ids = properties.map((p) => p.id).join(' ')
  useEffect(() => {
    let alive = true
    Promise.all(ids.split(' ').map((id) => api<Unit[]>(withProperty('/api/units', id)))).then(
      (lists) => { if (alive) { setUnits(lists.flat()); setUnitsMissing(false) } },
      () => { if (alive) setUnitsMissing(true) },
    )
    return () => { alive = false }
  }, [ids])
  const nameOf = (id: string) => properties.find((p) => p.id === id)?.name || 'Ohne Namen'
  // Zinsen beim bisherigen Objekt, sobald es nicht mehr beteiligt wäre (#1312). `behind` gilt nur für sein `left`.
  const left = leftProperties(form, stored).join(' ')
  const loanId = loan?.id
  const [behind, setBehind] = useState<{ left: string; found: Behind[] } | null>(null)
  const check = useRef<Promise<Behind[]> | null>(null)
  useEffect(() => {
    setBehind(null)
    check.current = null
    if (left === '' || loanId === undefined) return
    let alive = true
    check.current = interestBehind(left, loanId)
    check.current.then((found) => { if (alive) setBehind({ left, found }) }, () => { /* lehnt nie ab */ })
    return () => { alive = false }
  }, [left, loanId])
  const shown = behind?.left === left ? behind.found : null
  // Wer schneller speichert, als die Prüfung antwortet, hat den Hinweis nicht gesehen: Dann kommt er als Rückfrage.
  // `null`: nicht speichern; sonst der Zusatz zur Meldung, falls sich etwas nicht prüfen ließ.
  async function askForBehind(): Promise<string | null> {
    if (left === '' || shown !== null || check.current === null) return ''
    const found = await inTime(check.current, left)
    const standing = found.flatMap((b) => (b.items && b.items.length > 0 ? [{ ...b, items: b.items }] : []))
    if (standing.length > 0 && !(await confirm({
      title: `Zinsen bei ${andList(standing.map((b) => `„${nameOf(b.propertyId)}“`))} stehen lassen?`,
      message: <>{standing.map((b) => <div key={b.propertyId}><p>{behindText(nameOf(b.propertyId), b.assigned)}</p><BehindList items={b.items} /></div>)}</>,
      confirmLabel: 'Trotzdem speichern',
    }))) return null
    const unknown = found.filter((b) => b.items === null).map((b) => `„${nameOf(b.propertyId)}“`)
    return unknown.length === 0 ? '' : ` Ob bei ${andList(unknown)} noch Zinsen dieses Darlehens stehen, ließ sich nicht prüfen.`
  }

  async function save() {
    const checked = loanBody(form, seen.current ?? null)
    if ('problems' in checked) {
      errors.report(checked.problems)
      return
    }
    errors.clear()
    const unchecked = await askForBehind()
    if (unchecked === null) return
    try {
      let updated: Loan | null = null
      if (loan) updated = await api<Loan>(withProperty(`/api/loans/${loan.id}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...checked.body, ...ifUnchanged(seen.current) }) })
      else {
        // Angelegt wird bei einem beteiligten Objekt; das gewählte muss es nicht sein (#1312)
        const owners = loanPropertyIds(checked.body)
        const created = await api<Loan>(withProperty('/api/loans', owners.includes(propertyId) ? propertyId : owners[0]), { method: 'POST', body: JSON.stringify(checked.body) })
        toast(savedText('Darlehen angelegt.', created, properties))
        onCreated(created)
        return
      }
      if (loan && seen.current && isTopUp(form, seen.current)) {
        toast('Das Darlehen behält seinen Betrag. Legen Sie jetzt den Mehrbetrag an.' + unchecked)
        onTopUp(topUpForm(form, seen.current, propertyId))
        return
      }
      toast((updated ? savedText('Darlehen gespeichert.', updated, properties) : 'Darlehen gespeichert.') + unchecked)
      onSaved()
    } catch (e) {
      errors.show(staleText(e, seen.current && staleView(seen.current), STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale()
    }
  }
  async function remove(target: Loan) {
    if (!(await confirm({ ...removeLoanQuestion(target), confirmLabel: 'Löschen', danger: true }))) return
    try {
      await api(withProperty(`/api/loans/${target.id}`, propertyId), { method: 'DELETE' })
      toast('Darlehen gelöscht.')
      onSaved()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  return (
    <Drawer open title={loan ? 'Darlehen bearbeiten' : 'Darlehen anlegen'} subtitle={loan?.label} width={640} onClose={onClose} value={form} changedFrom={start ? { value: newLoanForm(propertyId) } : undefined} busy={saving.busy} errors={errors}
      onSubmit={() => void saving.run(save)} remove={loan ? { onRemove: () => void remove(loan) } : undefined}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(save)}>{isTopUp(form, stored) ? 'Speichern und zweites anlegen' : loan ? 'Speichern' : 'Anlegen'}</button>}>
      {/* Vorbelegt geöffnet gilt das Fenster als geändert: Der Mehrbetrag steht bis zum Anlegen nirgends. */}
      {start && <p role="status">Der Mehrbetrag der Aufstockung ist noch nicht gespeichert. Die Aufteilung des ersten Darlehens gilt hier nicht: Hat der Mehrbetrag mehrere Häuser oder Wohnungen bezahlt, teilen Sie ihn unten neu auf.</p>}
      <LoanFields form={form} setForm={setForm} errors={errors} stored={stored} storedIban={loan?.iban ?? null} propertyId={propertyId}
        propertyName={properties.find((p) => p.id === propertyId)?.name || 'dieses Objekt'}
        places={placeGroups(properties, units, [form.wholeBefore, ...form.splits.flatMap((s) => s.parts.map((p) => p.place))])} unitsMissing={unitsMissing} openTerms={openTerms}
        notice={(shown ?? []).filter((b) => b.items === null || b.items.length > 0).map((b) => (
        <NoticeBox key={b.propertyId} level="warning" title={`Zinsen bei „${nameOf(b.propertyId)}“ prüfen`}
          action={b.items === null
            ? 'Die Kosten dort ließen sich nicht laden. Sehen Sie unter „Kosten“ nach, ob dort Zinsen dieses Darlehens stehen: Mietfuchs verschiebt sie nicht.'
            : behindText(nameOf(b.propertyId), b.assigned)}>
          {b.items !== null && <BehindList items={b.items} />}
        </NoticeBox>
      ))} />
      {!loan && <p className="muted">Verträge und Jahresauszüge legen Sie im nächsten Schritt ab: Nach „Anlegen“ öffnet sich „Jahreswerte und Dokumente“.</p>}
    </Drawer>
  )
}

// Exportiert für die Musterseite (pages/Muster.tsx).
export function LoanFields({ form, setForm, errors, stored = null, storedIban, propertyId, propertyName, places, unitsMissing = false, openTerms = false, notice }: {
  form: LoanForm
  setForm: (f: LoanForm) => void
  errors: FormErrors<LoanField>
  stored?: Loan | null
  storedIban: string | null
  propertyId: string
  propertyName: string
  places: readonly PlaceGroup[]
  unitsMissing?: boolean
  openTerms?: boolean
  // Unter der Zuordnung: Zinsen, die beim bisherigen Objekt stehen bleiben
  notice?: ReactNode
}) {
  // Eine Änderung an der Aufteilung kann Zeilen verschieben: Meldungen an ihnen gälten dann der falschen.
  const change = (next: LoanForm) => { errors.clear(); setForm(next) }
  // Die Meldung zur Summe gilt nicht mehr, sobald ein Betrag anders ist; daneben steht schon der neue Rest.
  const edit = (next: LoanForm) => { errors.clearField('splits'); setForm(next) }
  const amountChange = amountChangeOf(form, stored)
  const zeros = amountHint(form)
  // Bei einer Aufstockung rechnet die Aufteilung dieses Darlehens weiter mit seinem bisherigen Betrag
  const counted = effectiveForm(form, stored)
  // Das gewählte Objekt mit seinem Namen; jede andere Wahl heißt wie im Feld „Gehört zu“
  const back = undividedPlace(form, propertyId)
  const wholeName = back === undividedPlace({ ...form, wholeBefore: '' }, propertyId) ? propertyName : places.flatMap((g) => g.options).find((o) => o.value === back)?.label ?? propertyName
  return (
    <div className="stack">
      <Field label="Bezeichnung" required hint="Wie Sie das Darlehen nennen, etwa „Kauf 2019“." {...errors.field('label')}>
        <input value={form.label} maxLength={120} onChange={(e) => setForm({ ...form, label: e.target.value })} />
      </Field>
      <Field label="Darlehensbetrag €" hint="Der ursprüngliche Betrag laut Vertrag, nicht die heutige Restschuld. Eine Aufstockung ist ein eigenes Darlehen." {...errors.field('amount')}>
        <input value={form.amount} inputMode="decimal" onChange={(e) => edit({ ...form, amount: e.target.value })} />
      </Field>
      {zeros && <p role="status">{zeros}</p>}
      {amountChange === 'raised' && (
        <fieldset className="field-group" id={errors.idFor('amountChange')} tabIndex={-1}>
          <legend className="field-legend">Warum ist der Darlehensbetrag höher als bisher?</legend>
          {errors.field('amountChange').error && <FieldMessage error={errors.field('amountChange').error ?? ''} className="inline-message" />}
          <label className="checkline">
            <input type="radio" name="loan-amount-change" checked={form.amountChange === 'wrong'} onChange={() => change({ ...form, amountChange: 'wrong' })} />{' '}
            Der Betrag war falsch eingetragen
          </label>
          <label className="checkline">
            <input type="radio" name="loan-amount-change" checked={form.amountChange === 'raised'} onChange={() => change({ ...form, amountChange: 'raised' })} />{' '}
            Das Darlehen wurde aufgestockt
          </label>
          {form.amountChange === 'wrong' && <p className="muted">Der neue Betrag gilt dann für alle Jahre. Die Anteile schon eingetragener Jahre ändern sich mit, wenn das Darlehen aufgeteilt ist.</p>}
          {form.amountChange === 'raised' && <p className="muted">{`Dieses Darlehen behält seinen Betrag von ${fmtEuro(stored?.amountCents ?? 0)}, damit frühere Jahre gleich bleiben. Danach öffnet sich ein zweites Darlehen, vorbelegt mit dem Mehrbetrag.`}</p>}
        </fieldset>
      )}
      {amountChange === 'lowered' && <p role="status">Der niedrigere Betrag gilt für alle Jahre, auch für schon eingetragene. Haben Sie etwas zurückgezahlt, lassen Sie den Betrag stehen und tragen Sie es unter „Jahreswerte und Dokumente“ als Sondertilgung ein.</p>}
      <div className="field-grid">
        <Field label={<><Term id="fixedInterest">Zinsbindung</Term> bis</>} width="s" hint="Bis dahin ist Ihr Zinssatz fest." {...errors.field('fixedUntil')}>
          <input type="date" value={form.fixedUntil} onChange={(e) => setForm({ ...form, fixedUntil: e.target.value })} />
        </Field>
        <Field label="Ausgezahlt am" {...errors.field('paidOutOn')}>
          <input type="date" value={form.paidOutOn} onChange={(e) => setForm({ ...form, paidOutOn: e.target.value })} />
        </Field>
        <Field label="Erste Rate am, falls bekannt" hint="Der Tag der ersten vollen Rate." {...errors.field('firstPaymentOn')}>
          <input type="date" value={form.firstPaymentOn} onChange={(e) => setForm({ ...form, firstPaymentOn: e.target.value })} />
        </Field>
        <Field label="Ende des Darlehens" hint="Wenn es getilgt oder abgelöst ist, oder das vereinbarte Ende, wenn Sie alles auf einmal zurückzahlen (endfällig)." {...errors.field('endsOn')}>
          <input type="date" value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} />
        </Field>
      </div>
      <LoanTermsFields form={form} amount={counted.amount} setForm={setForm} errors={errors} open={openTerms || hasTerms(stored?.terms ?? [])} jump={openTerms} />
      <fieldset className="field-group" id={errors.idFor('splits')} tabIndex={-1}>
        <legend className="field-legend">Wofür das Geld verwendet wurde</legend>
        {errors.field('splits').error && <FieldMessage error={errors.field('splits').error ?? ''} className="inline-message" />}
        {unitsMissing && <p>Die Wohnungen ließen sich nicht laden. Schließen Sie das Fenster und öffnen Sie es noch einmal, um eine Wohnung zu wählen.</p>}
        {!form.divided ? (
          <>
            <Field label="Gehört zu" hint={stored ? 'Eine Änderung gilt für alle Jahre. Gilt sie erst ab einem Tag, nehmen Sie „+ weitere Aufteilung ab einem Tag“.' : 'Das Haus oder die Wohnung, die Sie damit bezahlt haben.'}>
              <select value={wholePlace(form)} onChange={(e) => change(setWholePlace(form, e.target.value))}>
                {places.map((g) => <optgroup key={g.label} label={g.label}>{g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>)}
              </select>
            </Field>
            <div className="flex gap-2 flex-wrap">
              <button type="button" className="btn small secondary" onClick={() => change(divide(form))}>Auf mehrere aufteilen</button>
              {stored && <button type="button" className="btn small secondary" onClick={() => change(addSplit(form))}>+ weitere Aufteilung ab einem Tag</button>}
            </div>
            <p className="muted">Aufteilen müssen Sie nur, wenn ein Darlehen mehrere Häuser oder Wohnungen bezahlt hat oder ein Teil privat ist.</p>
          </>
        ) : (
          <>
            <p className="muted">Tragen Sie je Haus oder Wohnung ein, wie viel Euro des Darlehens dafür verwendet wurden. Es zählt die Verwendung, nicht, auf welchem Haus die Grundschuld liegt. Was übrig bleibt, gilt als privat oder nicht zugeordnet.</p>
            {form.splits.map((s, i) => <SplitFields key={i} form={form} counted={counted} index={i} change={change} edit={edit} errors={errors} places={places} />)}
            <div className="flex gap-2 flex-wrap">
              <button type="button" className="btn small secondary" onClick={() => change(addSplit(form))}>+ weitere Aufteilung ab einem Tag</button>
              <button type="button" className="btn small ghost" onClick={() => change(undivide(form, propertyId))}>{`Nicht aufteilen, ganz zu „${wholeName}“`}</button>
            </div>
            <p className="muted">Eine neue Aufteilung brauchen Sie nur, wenn sich etwas ändert, etwa beim Verkauf einer Wohnung. Frühere Jahre rechnen weiter mit der bisherigen.</p>
          </>
        )}
        {notice}
      </fieldset>
      <Field label="Bank">
        <input value={form.lender} maxLength={120} onChange={(e) => setForm({ ...form, lender: e.target.value })} />
      </Field>
      <IbanInput label="IBAN des Darlehenskontos" value={form.iban} stored={storedIban} onChange={(iban) => setForm({ ...form, iban })} {...errors.field('iban')} />
      <Field label="Notiz">
        <textarea value={form.note} rows={2} maxLength={2000} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </Field>
    </div>
  )
}

function SplitFields({ form, counted, index: i, change, edit, errors, places }: {
  form: LoanForm; counted: LoanForm; index: number; change: (f: LoanForm) => void; edit: (f: LoanForm) => void; errors: FormErrors<LoanField>; places: readonly PlaceGroup[]
}) {
  const split = form.splits[i]
  if (!split) return null
  const rest = restText(counted, i)
  const several = form.splits.length > 1
  const title = i === 0 ? 'Von Anfang an' : split.validFrom ? `Ab ${dayText(split.validFrom)}` : 'Neue Aufteilung'
  return (
    <section className="field-group" aria-label={several ? `Aufteilung: ${title}` : 'Aufteilung'}>
      {several && <h4>{title}</h4>}
      {i > 0 && (
        <Field label="Gilt ab" required {...errors.field(`from-${i}`)}>
          <input type="date" value={split.validFrom} onChange={(e) => edit(setSplitFrom(form, i, e.target.value))} />
        </Field>
      )}
      {split.parts.map((p, k) => (
        <div key={k} className="field-grid">
          <Field label={`${k + 1}. Teil: Haus oder Wohnung`} required {...errors.field(`place-${i}-${k}`)}>
            <select value={p.place} onChange={(e) => edit(setPart(form, i, k, { place: e.target.value }))}>
              <option value="">Bitte wählen …</option>
              {places.map((g) => <optgroup key={g.label} label={g.label}>{g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>)}
            </select>
          </Field>
          <Field label={`${k + 1}. Teil €`} required={split.parts.length > 1} {...errors.field(`part-${i}-${k}`)}>
            <input value={p.amount} inputMode="decimal" onChange={(e) => edit(setPart(form, i, k, { amount: e.target.value }))} />
          </Field>
          {(i > 0 || split.parts.length > 1) && <div className="self-end"><button type="button" className="btn small ghost" onClick={() => change(removePart(form, i, k))}>Teil entfernen<span className="sr-only">{` (${k + 1}. Teil, ${title})`}</span></button></div>}
        </div>
      ))}
      {rest && <p role="status" className={rest.over ? 'text-red' : undefined}>{rest.text}</p>}
      <div className="flex gap-2 flex-wrap">
        <button type="button" className="btn small secondary" onClick={() => change(addPart(form, i))}>+ weiterer Teil<span className="sr-only">{several ? ` (${title})` : ''}</span></button>
        {i > 0 && <button type="button" className="btn small ghost" onClick={() => change(removeSplit(form, i))}>Diese Aufteilung entfernen<span className="sr-only">{` (${title})`}</span></button>}
      </div>
    </section>
  )
}
