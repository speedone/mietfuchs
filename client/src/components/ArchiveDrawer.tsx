// Objekt archivieren (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitt 15). Ein
// Seitenfenster aus der Karte „Objekt“: Übergang von Nutzen und Lasten, Grund, beim Verkauf freiwillig der Kaufvertrag;
// darunter, was endet, was offen bleibt (aus `GET /api/properties/:id/archive-check`) und was für Steuer und Abrechnung
// gilt. Archivieren verhindert nichts; bei „verkauft“ und „übertragen“ endet das Mietkonto mit dem Übergang (#1161), und das
// Fenster sagt, ab welchem Monat. Die Sätze mit Rechtsbezug stehen in shared/archive.ts.
import { readableOr } from '../../../shared/time/day.ts'
import { useEffect, useState } from 'react'
import type { CostItem, Property } from '../types'
import { api, errorText, loadErrorText } from '../api'
import { withProperty } from '../property'
import { archiveQuestion, privateSaleHint, type ArchiveOpenItem } from '../../../shared/archive.ts'
import { ARCHIVE_REASON_OPTIONS, archiveBody, archiveCheckUrl, archiveFormProblems, emptyArchiveForm, spreadOpenAfter, spreadPaidAfter, type ArchiveField, type ArchiveForm } from '../archiveForm'
import Drawer from './Drawer'
import Field from './Field'
import { NoticeBox } from './Notice'
import { useFormError } from './ErrorSummary'
import { useSaving } from '../useSaving'

// `onOpenTenancy` (Integrationsdurchsicht 0.22): Ein Mietverhältnis, das erst nach dem Übergang beginnt, öffnet sich zum
// Prüfen oder Löschen; das Fenster schließt dabei, archiviert wird danach. Die Eingaben gehen dabei mit (Durchsicht #802, Befund 9):
// PropertyCard hebt sie auf und reicht sie beim erneuten Öffnen als `initial` herein.
export default function ArchiveDrawer({ property, initial, onClose, onArchived, onOpenTenancy }: {
  property: Property
  initial?: ArchiveForm
  onClose: () => void
  onArchived: () => void | Promise<void>
  onOpenTenancy?: (tenancyId: string, form: ArchiveForm) => void
}) {
  const [form, setForm] = useState<ArchiveForm>(() => initial ?? emptyArchiveForm())
  const [open, setOpen] = useState<ArchiveOpenItem[] | null>(null)
  // Der Abruf ist gescheitert: Eine leere Liste hieße „Nichts Offenes gefunden.“
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [items, setItems] = useState<CostItem[]>([])
  // Ohne die Kosten bliebe der Satz zum verteilten Erhaltungsaufwand still weg.
  const [costsFailed, setCostsFailed] = useState(false)
  const errors = useFormError<ArchiveField>()
  const saving = useSaving()

  useEffect(() => {
    let alive = true
    api<CostItem[]>(withProperty('/api/costItems', property.id)).then((r) => { if (alive) { setItems(r); setCostsFailed(false) } }, () => { if (alive) setCostsFailed(true) })
    return () => { alive = false }
  }, [property.id, attempt])
  // Was offen bleibt, gemessen am eingegebenen Übergang (Durchsicht: nicht an heute)
  const checkUrl = archiveCheckUrl(property.id, form.archivedOn, form.reason)
  useEffect(() => {
    let alive = true
    api<{ items: ArchiveOpenItem[] }>(checkUrl).then(
      (r) => { if (alive) { setOpen(r.items); setFailed(null) } },
      (e: unknown) => { if (alive) { setOpen(null); setFailed(loadErrorText(e)) } },
    )
    return () => { alive = false }
  }, [checkUrl, attempt])

  const { archivedOn: day, reason } = form
  // Der Tag kommt aus dem Feld: Solange er keiner ist, gibt es keine Rückfrage (`readableOr`).
  const question = day && reason
    ? readableOr(() => archiveQuestion({ archivedOn: day, archiveReason: reason, spreadOpen: spreadOpenAfter(items, day, property.spreadRestYear ?? null), spreadPaidAfter: spreadPaidAfter(items, day, property.spreadRestYear ?? null), spreadRestYear: property.spreadRestYear ?? null, saleContractOn: reason === 'verkauft' ? form.saleContractOn || null : null, state: property.state ?? null }), null)
    : null
  const saleHint = reason
    ? readableOr(() => privateSaleHint({ purchaseContractOn: property.purchaseContractOn ?? null, ownershipTransferOn: property.ownershipTransferOn ?? null, archiveReason: reason, archivedOn: form.archivedOn || null, saleContractOn: form.saleContractOn || null }), null)
    : null

  async function save() {
    const problems = archiveFormProblems(form)
    const list = (Object.entries(problems) as [ArchiveField, string][]).map(([field, text]) => ({ field, text }))
    if (list.length > 0) return errors.report(list)
    await saving.run(async () => {
      try {
        await api(`/api/properties/${property.id}/archive`, { method: 'PUT', body: JSON.stringify(archiveBody(form)) })
      } catch (err) {
        errors.set(errorText(err))
        return
      }
      await onArchived()
    })
  }

  const rent = (open ?? []).filter((i) => i.kind === 'rent')
  return (
    <Drawer
      open
      title={`Objekt „${property.name || 'Ohne Namen'}“ archivieren`}
      width={640}
      onClose={onClose}
      onSubmit={() => void save()}
      value={form}
      busy={saving.busy}
      errors={errors}
      actions={<button className="btn" onClick={() => void save()}>Archivieren</button>}
    >
      <p className="muted m-0">Archivieren nimmt das Objekt aus dem Alltag: aus den Auswahllisten und aus Erinnerungen nach dem Übergang. Zahlungen, Abrechnungen und Belege bleiben, wie sie sind, und Sie können es jederzeit wiederherstellen.</p>
      <Field label="Übergang von Nutzen und Lasten am" required {...errors.field('archivedOn')}>
        <input type="date" value={form.archivedOn} onChange={(e) => setForm({ ...form, archivedOn: e.target.value })} />
      </Field>
      <Field label="Grund" required {...errors.field('reason')}>
        <select value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value as ArchiveForm['reason'] })}>
          <option value="">Bitte wählen</option>
          {ARCHIVE_REASON_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      {form.reason === 'verkauft' && (
        <Field label="Kaufvertrag vom" hint="Freiwillig. Maßgeblich für den Hinweis zu § 23 EStG." {...errors.field('saleContractOn')}>
          <input type="date" value={form.saleContractOn} onChange={(e) => setForm({ ...form, saleContractOn: e.target.value })} />
        </Field>
      )}
      {question && (
        <section aria-label="Was das Archivieren bedeutet" className="grid gap-2">
          <h3 className="m-0">Was endet</h3>
          {question.ends.map((t) => <p key={t} className="m-0">{t}</p>)}
          <h3 className="m-0">Mietkonto</h3>
          {question.ledger.map((t) => <p key={t} className="m-0">{t}</p>)}
          <h3 className="m-0">Steuer</h3>
          {question.tax.map((t) => <p key={t} className="m-0">{t}</p>)}
          {costsFailed && (
            <NoticeBox level="warning" title="Die Kosten konnten nicht geladen werden." action="Ob verteilter Erhaltungsaufwand (§ 82b EStDV) betroffen ist, steht hier deshalb nicht."
              fix={{ label: 'Kosten erneut laden', onClick: () => setAttempt((n) => n + 1) }} />
          )}
          {saleHint && <p className="m-0">{saleHint.text} <small className="muted">({saleHint.norm})</small></p>}
          <h3 className="m-0">Abrechnung</h3>
          {question.settlement.map((t) => <p key={t} className="m-0">{t}</p>)}
        </section>
      )}
      <section aria-label="Was offen bleibt" className="grid gap-2">
        <h3 className="m-0">Was offen bleibt</h3>
        {open === null && failed === null && <p className="m-0 muted">Wird geprüft …</p>}
        {failed !== null && (
          <NoticeBox level="error" title="Was offen bleibt, konnte nicht geprüft werden." action={failed}
            fix={{ label: 'Erneut prüfen', onClick: () => { setFailed(null); setAttempt((n) => n + 1) } }} />
        )}
        {open !== null && open.length === 0 && <p className="m-0 muted">Nichts Offenes gefunden.</p>}
        {open !== null && open.length > 0 && (
          <ul className="m-0 grid gap-1 pl-5">
            {open.filter((i) => i.kind !== 'rent').map((i) => (
              <li key={`${i.kind}:${i.text}`}>
                {i.text}{i.norm && <> <small className="muted">({i.norm})</small></>}
                {i.kind === 'tenancy' && i.tenancyId && onOpenTenancy && (
                  <> <button type="button" className="btn ghost" onClick={() => { if (i.tenancyId) onOpenTenancy(i.tenancyId, form) }}>Mietverhältnis öffnen</button></>
                )}
              </li>
            ))}
            {/* Der Rechtssatz zum Rückstand einmal, darunter je Mieter Betrag und Monate */}
            {rent[0] && (
              <li>
                {rent[0].lead?.text ?? 'Mietrückstände:'}{rent[0].lead?.norm && <> <small className="muted">({rent[0].lead.norm})</small></>}
                <ul className="m-0 pl-5">{rent.map((i) => <li key={`${i.tenancyId}:${i.text}`}>{i.text}</li>)}</ul>
              </li>
            )}
          </ul>
        )}
        {onOpenTenancy && open !== null && open.some((i) => i.kind === 'tenancy' && i.tenancyId) && (
          <p className="m-0 muted">„Mietverhältnis öffnen“ schließt dieses Fenster. Ihre Eingaben bleiben; archivieren Sie danach erneut mit „Archivieren …“.</p>
        )}
      </section>
    </Drawer>
  )
}
