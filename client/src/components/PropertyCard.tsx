import { useEffect, useRef, useState } from 'react'
import { ActionMenu, type MenuItem } from './ActionMenu'
import type { CostItem, Property } from '../types'
import { inheritQuestion, propertyBody, propertyRentRows, propertySummary, RENT_EXTRA_PURPOSE, RENT_EXTRA_SUMMARY, propertyToForm, spreadRestChange, type PropertyField, type PropertyForm } from '../propertyForm'
import { api, ApiError, errorText } from '../api'
import { useProperty, withProperty } from '../property'
import { useConfirm, useToast } from './feedback'
import { NoticeBox } from './Notice'
import Drawer from './Drawer'
import Card from './Card'
import PropertyFields from './PropertyFields'
import ArchiveDrawer from './ArchiveDrawer'
import { archivedBanner, type ArchiveForm } from '../archiveForm'
import { passesToAcquirer, soldYear, spreadEndYears } from '../../../shared/archive.ts'
import { spreadRestQuestions } from '../../../shared/spread.ts'
import { useFormError } from './ErrorSummary'
import { useSaving } from '../useSaving'
import { useLandlordSettings } from '../useLandlordSettings'
import { useOpenTenancyFile } from '../tenancyFileContext'
import { focusOpener, type FocusProps, type PropertyPart } from '../focus'
import { statusTouchQuestion } from '../vatSettingsForm'
import { ifUnchanged, isStale, refreshSeen, staleText, type StaleFields } from '../staleRecord'

const PROPERTY_STALE_FIELDS: StaleFields = { name: 'Bezeichnung', address: 'Adresse', kind: 'Art', landlordName: 'Vermieter', iban: 'IBAN', paymentDeadlineDays: 'Zahlungsfrist', lockKeys: 'Schlüssel' }

// Die Karte „Objekt“ in den Stammdaten (#92). Sie zeigt die Angaben des gewählten Objekts nur an; „Bearbeiten“
// oben rechts öffnet ein Seitenfenster mit allen Feldern, wie bei Wohnungen und Mietverhältnissen. Vorher stand
// hier als einzige Karte der Seite ein offenes Formular mit eigenem „Speichern“. Ein weiteres Objekt legt die
// Seitenleiste unter dem Umschalter an (NewPropertyDrawer, mit denselben Feldern aus PropertyFields); „Archivieren …“
// steht im Menü „Mehr“, „Löschen …“ im Fenster „Objekt bearbeiten“ (#991).
// `focus` (#554): „Hier eintragen“ der Steuer und „Hier beheben“ an Vermieter oder IBAN des Objekts öffnen das Fenster
// mit dem betroffenen Teil aufgeklappt und dem Fokus in dessen erstem Feld.
// `selfUse` (#1148): Ein Teil des Objekts wird selbst genutzt, dann fragt „Kauf“ nach dem vermieteten Teil.
// `onEditTenancy` (Integrationsdurchsicht 0.22): öffnet ein Mietverhältnis der Stammdaten aus der Rückfrage beim Archivieren.
export default function PropertyCard({ focus, onFocusDone, onEditTenancy, selfUse = false }: FocusProps & { onEditTenancy?: (tenancyId: string) => void; selfUse?: boolean } = {}) {
  const { properties, property, reload } = useProperty()
  const toast = useToast()
  const confirm = useConfirm()
  const openFile = useOpenTenancyFile()
  // Das Seitenfenster „Objekt bearbeiten“: `null` heißt zu.
  const [form, setForm] = useState<PropertyForm | null>(null)
  const errors = useFormError<PropertyField>()
  const saving = useSaving()
  // Die Kosten des Objekts, geladen beim Öffnen: Das Feld zum Ende der Verteilung (§ 82b Abs. 2 EStDV, #262 PR 4) steht nur
  // mit einer verteilten Position da, und die Rückfrage nennt deren Jahre. Ohne geladene Kosten fragt der Server (409).
  const [items, setItems] = useState<CostItem[]>([])
  // Der Teil, den ein Sprung aufgeklappt haben will; `null` beim Öffnen über „Bearbeiten“
  const [part, setPart] = useState<PropertyPart | null>(null)
  // Warum sich das Objekt nicht löschen lässt (#761), bis zum nächsten Versuch oder Wechsel des Objekts
  // Gemerkt mit dem Objekt, für das er gilt: Nach einem Wechsel steht er nicht mehr da, ohne Effekt, der ihn nach einem
  // schnellen Klick wieder löschen könnte.
  // Objekt archivieren (#802, Entwurf 15): das Seitenfenster, gemerkt mit dem Objekt, für das es offen ist
  const [archiveFor, setArchiveFor] = useState<string | null>(null)
  // Eingaben des Fensters „Archivieren“, während „Mietverhältnis öffnen“ es geschlossen hat (Durchsicht #802, Befund 9)
  const [archiveDraft, setArchiveDraft] = useState<{ propertyId: string; form: ArchiveForm } | null>(null)
  // #761: was das Objekt aus den Einstellungen erbt, an den Feldern, in der Karte und in der Rückfrage beim Speichern
  const landlordSettings = useLandlordSettings()
  const jumpRef = useRef({ open, onFocusDone })
  jumpRef.current = { open, onFocusDone }
  // Vorher der Fokus auf „Bearbeiten“, damit er beim Schließen dorthin zurückkehrt (Durchsicht zu #554)
  const editButton = useRef<HTMLButtonElement>(null)
  const seen = useRef<Property | undefined>(undefined)
  const hasProperty = !!property
  useEffect(() => {
    if (!hasProperty || focus?.kind !== 'property') return
    focusOpener(editButton.current)
    jumpRef.current.open(focus.part)
    jumpRef.current.onFocusDone?.()
  }, [focus, hasProperty])

  if (!property) return null

  function open(jumpPart: PropertyPart | null = null) {
    if (!property) return
    errors.clear()
    setPart(jumpPart)
    // Der Stand des Objekts beim Öffnen, als `ifUnchanged` beim Speichern (staleRecord.ts).
    seen.current = property
    setForm(propertyToForm(property))
    // Und gleich gegen den Bestand abgeglichen: Andere Wege schreiben am Objekt (Anschreiben „mitdrucken“, Zeitraum),
    // ohne dass die Liste der Objekte neu lädt.
    refreshSeen(seen, property, {
      load: () => api<Property[]>('/api/properties'),
      adopt: (now) => {
        setForm(propertyToForm(now))
        reload().catch(() => { /* das Formular zeigt den Stand schon */ })
      },
    })
    setItems([])
    // Scheitert das Laden, sagt das Fenster es (K5); der Server fragt beim Speichern trotzdem nach.
    api<CostItem[]>(withProperty('/api/costItems', property.id)).then(setItems, () => {
      setItems([])
      errors.show('Die Kosten des Objekts ließen sich nicht laden. Ob das Jahr des Endes eine verteilte Position betrifft, prüft Mietfuchs beim Speichern.')
    })
  }

  const save = () => saving.run(async () => {
    if (!property || !form) return
    const body = propertyBody(form, property.iban)
    if ('error' in body) {
      errors.report(body.problems)
      return
    }
    errors.clear()
    // #761: Ein anderer Vermieter mit leerer Anschrift, leerem Kontakt oder leerer IBAN erbt sie aus den Einstellungen; die
    // Rückfrage nennt sie. „Übernehmen“ trägt sie am Objekt ein, „Eigene eintragen“ führt zurück zu den Feldern.
    const inherit = inheritQuestion(body, landlordSettings, { landlordName: property.landlordName, iban: property.iban, landlordAddress: property.landlordAddress ?? null, landlordContact: property.landlordContact ?? null })
    if (inherit) {
      if (!(await confirm(inherit))) {
        setPart('landlord')
        return
      }
      Object.assign(body, inherit.fill)
    }
    const title = 'Verteilung für die Steuer ändert sich'
    const questions = spreadRestChange(form.spreadRestSaved, body, items, property)
    if (questions.length > 0 && !(await confirm({ title, message: questions.join(' '), confirmLabel: 'So speichern', cancelLabel: 'Abbrechen' }))) return
    const send = (flags: { spread: boolean; vat: boolean; rentElsewhere: boolean }) => api(`/api/properties/${property.id}`, { method: 'PUT', body: JSON.stringify({ ...body, ...(flags.spread ? { confirmSpread: true } : {}), ...(flags.rentElsewhere ? { confirmRentElsewhere: true } : {}), ...(flags.vat ? { confirmVatStatus: true } : {}), ...ifUnchanged(seen.current) }) })
    try {
      const flags = { spread: questions.length > 0, vat: false, rentElsewhere: false }
      // Höchstens je eine Rückfrage des Servers: zur Verteilung, zum Mieteinzug (#1119) und zum Status der Umsatzsteuer
      // (#316, `vatStatusTouches`).
      for (;;) {
        try {
          await send(flags)
          break
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e
          // Fragt der Server trotzdem (die Kosten haben sich seit dem Öffnen geändert), wird seine Rückfrage zu der der Seite.
          if (e.data.question === 'spread' && !flags.spread) {
            if (!(await confirm({ title, message: e.message, confirmLabel: 'So speichern', cancelLabel: 'Abbrechen' }))) return
            flags.spread = true
            continue
          }
          // #1119: Der Server nennt den Monat, die Zahlung, die ihn bestimmt, und den Rückstand vorher und danach.
          if (e.data.question === 'rentElsewhere' && !flags.rentElsewhere) {
            if (!(await confirm({ title: body.rentElsewhere ? 'Mieten in einem anderen Programm' : 'Mieten wieder in Mietfuchs', message: e.message, confirmLabel: 'So speichern', cancelLabel: 'Abbrechen' }))) return
            flags.rentElsewhere = true
            continue
          }
          const vatQuestion = flags.vat ? null : statusTouchQuestion(e.message, e.data)
          if (vatQuestion === null) throw e
          if (!(await confirm(vatQuestion))) return
          flags.vat = true
        }
      }
      await reload()
      setForm(null)
      toast('Objekt gespeichert.')
    } catch (e) {
      errors.show(staleText(e, seen.current, PROPERTY_STALE_FIELDS) ?? errorText(e))
      // Abgelehnt, weil der Stand älter ist: Die Objekte laden neu, damit das erneut geöffnete Formular den von jetzt zeigt.
      if (isStale(e)) reload().catch(() => { /* die Meldung im Fenster steht schon */ })
    }
  })

  // Gelöscht wird im Fenster „Objekt bearbeiten“ (#991): Sperre und Fehler stehen in dessen Sammelmeldung
  async function remove() {
    if (!property) return
    // #761: erst die Auskunft, was das Löschen sperrt (auch Mietverhältnisse und Zahlungen), statt einer Rückfrage, die das
    // Löschen verspricht und danach abgelehnt wird; ohne Sperre nennt die Rückfrage die Belege, die ohne Objekt bleiben.
    let note = ''
    try {
      const removal = await api<{ blocked: string | null; note: string }>(`/api/properties/${property.id}/removal`)
      if (removal.blocked) {
        errors.show(removal.blocked)
        return
      }
      note = removal.note
    } catch (err) {
      errors.show(errorText(err))
      return
    }
    const ok = await confirm({
      title: `Objekt „${property.name || 'ohne Namen'}“ löschen?`,
      message: `Das Objekt ist leer.${note ? ` ${note}` : ''}`,
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    try {
      await api(`/api/properties/${property.id}`, { method: 'DELETE' })
    } catch (err) {
      errors.show(errorText(err))
      return
    }
    setForm(null)
    await reload()
    toast('Objekt gelöscht.')
  }

  // Wiederherstellen (#802): leert Übergang, Grund und Kaufvertrag. Bei „verkauft“ und „übertragen“ läuft das
  // Mietkonto danach wieder weiter (#1161), und die Rückfrage sagt es.
  async function restore() {
    if (!property) return
    // #1521: Endete die Verteilung mit dem Verkauf, laufen die Raten wieder. Die Kosten werden dafür hier geladen (`items` füllt
    // erst „Bearbeiten“); scheitert es, steht der Satz bedingt da.
    const costs = !passesToAcquirer(property.archiveReason) ? [] : await api<CostItem[]>(withProperty('/api/costItems', property.id)).catch(() => null)
    const resumes = 'Verteilter Erhaltungsaufwand läuft in der Steuer wieder über die gewählten Jahre statt mit dem Übergang zu enden; das ändert auch vergangene Jahre.'
    const spreadText = costs === null ? ` Falls es ihn gibt (die Kosten ließen sich nicht laden): ${resumes}`
      : spreadRestQuestions(spreadEndYears(property), property.spreadRestYear ?? null, costs).length > 0 ? ` ${resumes}` : ''
    const ok = await confirm({
      title: `Objekt „${property.name || 'ohne Namen'}“ wiederherstellen?`,
      message: `Das Objekt steht wieder in den Auswahllisten, und Erinnerungen nach dem Übergang erscheinen wieder. Übergang und Grund werden geleert.${passesToAcquirer(property.archiveReason) ? ' Im Mietkonto stehen auch die Mieten nach dem Übergang wieder offen, soweit keine Zahlung erfasst ist.' : ''}${spreadText}`,
      confirmLabel: 'Wiederherstellen',
    })
    if (!ok) return
    try {
      await api(`/api/properties/${property.id}/archive`, { method: 'PUT', body: JSON.stringify({ archivedOn: null }) })
    } catch (err) {
      toast(errorText(err), 'error')
      return
    }
    await reload()
    toast('Objekt wiederhergestellt.')
  }
  const banner = archivedBanner(property)
  // #991 Schritt 3: „Archivieren …“ steht im Menü „Mehr“ neben „Bearbeiten“, auch beim einzigen Objekt (#802: wer
  // verkauft, behält Steuer und Unterlagen). Gelöscht wird im Fenster „Objekt bearbeiten“, erst ab zwei Objekten.
  const menu: MenuItem<'archive'>[] = [
    ...(banner ? [] : [{ id: 'archive' as const, label: 'Archivieren …', reason: null }]),
  ]

  return (
    <Card title="Objekt" aside={(
      <span className="flex flex-wrap items-center justify-end gap-2">
        {openFile && <button type="button" className="btn small secondary" onClick={() => openFile({ propertyId: property.id, name: property.name })}>Akte öffnen</button>}
        <button ref={editButton} className="btn small secondary" onClick={() => open()}>✎ Bearbeiten{' '}<span className="sr-only">(Objekt)</span></button>
        {menu.length > 0 && <ActionMenu context={property.name} items={menu} onSelect={() => setArchiveFor(property.id)} />}
      </span>
    )}>
      {banner && (
        <NoticeBox level="info" title={banner}
          action="Steuer, Abrechnung und Mietkonto zeigen das Objekt weiter." fix={{ label: 'Wiederherstellen', onClick: () => void restore() }} />
      )}
      <SummaryList rows={propertySummary(property, landlordSettings)} />
      {/* #765: Was nur Mieterhöhung und § 43 GModG brauchen, zugeklappt wie im Formular. */}
      <details className="extra-details">
        <summary>{RENT_EXTRA_SUMMARY}</summary>
        <small className="muted">{RENT_EXTRA_PURPOSE}</small>
        <SummaryList rows={propertyRentRows(property)} />
      </details>
      {archiveFor === property.id && (
        <ArchiveDrawer property={property} onClose={() => { setArchiveFor(null); setArchiveDraft(null) }}
          {...(archiveDraft?.propertyId === property.id ? { initial: archiveDraft.form } : {})}
          {...(onEditTenancy ? { onOpenTenancy: (id: string, draft: ArchiveForm) => { setArchiveDraft({ propertyId: property.id, form: draft }); setArchiveFor(null); onEditTenancy(id) } } : {})}
          onArchived={async () => { setArchiveFor(null); setArchiveDraft(null); await reload(); toast('Objekt archiviert.') }} />
      )}
      {form && (
        <Drawer
          open
          title="Objekt bearbeiten"
          width={640}
          onClose={() => setForm(null)}
          onSubmit={() => void save()}
          value={form}
          busy={saving.busy}
          errors={errors}
          remove={properties.length > 1 ? { onRemove: () => void remove() } : undefined}
          actions={<button className="btn" onClick={() => void save()}>Speichern</button>}
        >
          <PropertyFields rentElsewhereFrom={property.rentElsewhereFrom} form={form} setForm={setForm} errors={errors} storedIban={property.iban} spreadItems={items} sold={soldYear(property)} part={part} settings={landlordSettings} selfUse={selfUse} />
        </Drawer>
      )}
    </Card>
  )
}

function SummaryList({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className="m-0 grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {rows.map((r) => (
        <div key={r.label}>
          <dt className="text-xs text-muted">{r.label}</dt>
          <dd className="m-0">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}
