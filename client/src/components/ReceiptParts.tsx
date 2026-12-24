// Bausteine der Seite „Belege“ (#490), die Eingang und Ordner teilen: das Vorschaubild, die Karte eines Belegs, die
// Auswahl „Zuordnen“ mit Entwurf, Objekt und Jahr eines Belegs ohne Position, „Betrag prüfen“ nach dem Zuordnen und
// das Hervorheben nach einem Sprung. Die Entscheidungslogik steht in receipts.ts und belegeView.ts.
import { dayOfStamp } from '../../../shared/today.ts'
import { propertyGroups } from '../archiveForm'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { CostItem, PeriodKey, PeriodRules, Property, Settlement, UploadInfo } from '../types'
import { api, errorText, fmtDate, fmtEuro } from '../api'
import { withProperty, useOpenForm } from '../property'
import { closedPeriodNotice } from '../../../shared/costItem.ts'
import { closedCheckPath } from '../costPeriods'
import { labelOfKey } from '../periodForm'
import { CALENDAR_RULES, isCalendarRules, parsePeriodKey, rulesOf, startYearOf } from '../../../shared/period.ts'
import { periodAfterPlacing } from '../../../shared/assessment.ts'
import { inboxPeriodKey, inboxPeriodOptions, placementValueFor } from '../inboxPeriod'
import { renderThumbnail } from '../pdfPreview'
import { previewWhenVisible } from '../previewQueue'
import { amountCheckBody, amountCheckFormReason, amountCheckIsPart, amountCheckMode, receiptName, type ReceiptCard, type ReceiptUpload } from '../receipts'
import type { ReceiptStock } from '../receiptStock'
import { useDraft } from '../useDraft'
import DraftActions from './DraftActions'
import { NoticeBox } from './Notice'
import { useConfirm, useToast } from './feedback'
import { receiptHref } from '../eInvoiceView'

export const fmtSize = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} kB`

export const fmtDay = (iso: string) => fmtDate(dayOfStamp(iso))

// Wie weit vor dem sichtbaren Bereich ein Vorschaubild schon angefragt wird: etwa eine halbe Bildschirmhöhe,
// damit beim Scrollen kein leerer Kasten aufblitzt.
export const THUMB_LOOKAHEAD = '400px 0px'

// Vorschaubild eines Belegs. PDFs rendert pdf.js klein, Bilder zeigt der Browser selbst. Scheitert
// das Rendern (passwortgeschützt, beschädigt), bleibt ein Platzhalter: Der Beleg ist trotzdem da.
// Gerendert wird erst, wenn das Bild in die Nähe des sichtbaren Bereichs kommt, und über die gemeinsame
// Warteschlange (höchstens zwei zugleich, previewQueue.ts); wer vorbeiscrollt, bevor es dran ist, zieht
// die Anfrage zurück. Ohne IntersectionObserver (alter Browser) wird gleich angefragt, ebenfalls über die
// Warteschlange.
// Das Bild zu einem Beleg, sobald es in die Nähe des sichtbaren Bereichs kommt (siehe oben); `failed`, wenn es sich
// nicht rendern ließ.
function useThumbSrc(upload: Pick<UploadInfo, 'file' | 'mimeType'>, render: typeof renderThumbnail, ref: RefObject<HTMLElement | null>) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const preview = previewWhenVisible(
      (signal) => render(upload.file, upload.mimeType, signal),
      (result) => { if (result.ok) setSrc(result.value); else setFailed(true) },
    )
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      preview.visible(true)
      return () => preview.dispose()
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) preview.visible(entry.isIntersecting)
    }, { rootMargin: THUMB_LOOKAHEAD })
    observer.observe(el)
    return () => { observer.disconnect(); preview.dispose() }
  }, [upload.file, upload.mimeType, render, ref])
  return { src, failed }
}

export function Thumb({ upload, render }: { upload: UploadInfo; render: typeof renderThumbnail }) {
  const ref = useRef<HTMLAnchorElement>(null)
  const { src, failed } = useThumbSrc(upload, render, ref)
  return (
    <a ref={ref} className="receipt-thumb" href={receiptHref(upload.file)} target="_blank" rel="noreferrer" aria-label={`${receiptName(upload)} öffnen`}>
      {src ? <img src={src} alt="" loading="lazy" /> : <span aria-hidden="true">{failed ? '📄' : '…'}</span>}
    </a>
  )
}

// Der Beleg oben im Kostenformular (#490 PR 3): Vorschaubild und Name, ein Link „Beleg in neuem Tab öffnen“. Bild und
// Text sind ein Link, damit es keinen zweiten mit demselben Ziel gibt.
export function ReceiptPreview({ upload, render }: { upload: Pick<UploadInfo, 'file' | 'mimeType' | 'originalName'>; render: typeof renderThumbnail }) {
  const ref = useRef<HTMLAnchorElement>(null)
  const { src, failed } = useThumbSrc(upload, render, ref)
  return (
    <a ref={ref} className="flex items-center gap-3 min-w-0" href={receiptHref(upload.file)} target="_blank" rel="noreferrer" data-receipt-preview>
      <span className="receipt-thumb">{src ? <img src={src} alt="" /> : <span aria-hidden="true">{failed ? '📄' : '…'}</span>}</span>
      <span className="min-w-0 break-words">
        <span className="block font-strong">{receiptName(upload)}</span>
        <span className="block">Beleg in neuem Tab öffnen</span>
      </span>
    </a>
  )
}

// Ein Beleg als Karte: Vorschaubild, Name mit Link, Betrag, Hochladezeit und Größe, die Positionen oder die Bedienung
// eines Belegs ohne Position (`children`), Rechnungsdatum, Doppel-Hinweis und Löschen.
export function ReceiptItem({ card, renderThumb, jumped, place, hint, onDelete, entryId, selection, children }: {
  card: ReceiptCard
  // Auswahl für Aktionen auf mehrere Belege (#974, Eingang „Ohne Position“): ein Kontrollkästchen vor dem Beleg
  selection?: { checked: boolean; onToggle: () => void }
  // Der Eintrag der Warteschlange, der an dieser Karte steht (gespeichert, nicht ausgewertet): Nach „Erneut versuchen“
  // findet der Fokus die Karte wieder (retryFocus.ts).
  entryId?: number
  renderThumb: typeof renderThumbnail
  // Nach einem Sprung ein paar Sekunden hervorgehoben
  jumped: boolean
  // Objekte und Jahr, wo die Karte sie nennt (alle Objekte, Treffer der Suche)
  place?: ReactNode
  hint?: string
  onDelete?: () => void
  children?: ReactNode
}) {
  const { upload } = card
  return (
    <li className={`receipt-card${jumped ? ' bg-accent-soft border-accent' : ''}`}
      data-file={upload.file} data-jumped={jumped ? 'true' : undefined} data-queue-entry={entryId} tabIndex={entryId === undefined ? undefined : -1}>
      {selection && (
        // Das Label ist die Tippfläche (`--target`, am Handy 44 px); das Kästchen selbst bleibt so groß wie jedes andere.
        <label className="receipt-select">
          <input type="checkbox" checked={selection.checked} onChange={selection.onToggle} aria-label={`${receiptName(upload)} auswählen`} />
        </label>
      )}
      <Thumb upload={upload} render={renderThumb} />
      <div className="receipt-body">
        <div className="receipt-title">
          <a href={receiptHref(upload.file)} target="_blank" rel="noreferrer">{card.vendor || receiptName(upload)}</a>
          {card.items.length > 0 && <strong className="num">{fmtEuro(card.amountCents)}</strong>}
        </div>
        <div className="muted">
          {card.vendor && <>{receiptName(upload)} · </>}hochgeladen {fmtDay(upload.uploadedAt)} · {fmtSize(upload.size)}
          {place && <> · <span className="badge gray">{place}</span></>}
        </div>
        {/* Die Herkunft (#1246); der Link führt zum Dokument in Paperless-ngx. Ein geholter Beleg heißt schon wie das
            Dokument, ein von Hand hochgeladener nicht: Nur dort steht der Titel dabei. */}
        {upload.archive && (upload.archive.matched
          ? <div className="muted">Auch in Paperless-ngx: {upload.archive.url ? <a href={upload.archive.url} target="_blank" rel="noreferrer">{upload.archive.title}</a> : upload.archive.title}</div>
          : <div className="muted">{upload.archive.url ? <a href={upload.archive.url} target="_blank" rel="noreferrer" aria-label={`Aus Paperless-ngx: ${upload.archive.title}`}>Aus Paperless-ngx</a> : 'Aus Paperless-ngx'}</div>
        )}
        {children}
        {upload.invoiceDate && <div className="muted">Rechnungsdatum {fmtDate(upload.invoiceDate)}</div>}
        {hint && <div className="receipt-hint">⚠ {hint}</div>}
      </div>
      {onDelete && (
        <button className="btn small ghost danger-ghost receipt-delete" aria-label={`Beleg ${receiptName(upload)} löschen`} onClick={onDelete}>Löschen …</button>
      )}
    </li>
  )
}

// Eine Auswahl, die erst mit „Speichern“ wirkt (#309): Beleg und Position einander zuordnen. Die leere
// Wahl ist der gespeicherte Wert; wer etwas wählt, hat einen Entwurf, und erst „Speichern“ hängt den Beleg an.
// Steht die gewählte Position oder der gewählte Beleg nicht mehr unter `values` (die Liste folgt Objekt und
// Jahr, ein Beleg wurde anderswo zugeordnet), ist die Wahl verworfen (Durchsicht zu #309, MUSS 2).
export function AttachPicker({ label, what, placeholder, scope, values, onSave, children }: {
  label: string
  what: string
  placeholder: string
  scope: string
  values: readonly string[]
  onSave: (value: string) => Promise<unknown>
  children: ReactNode
}) {
  const draft = useDraft('', { scope, isValid: (v) => v === '' || values.includes(v) })
  return (
    <>
      <select aria-label={label} value={draft.value} disabled={draft.saving} onChange={(e) => draft.set(e.target.value)}>
        <option value="">{placeholder}</option>
        {children}
      </select>
      <DraftActions draft={draft} onSave={onSave} what={what} />
    </>
  )
}

export const PLACEMENT_FIRST = 'Erst Objekt und Jahr speichern oder verwerfen.'
export const PERIOD_FOLLOWS_ASSESSMENT = 'Der Zeitraum folgt der Auswertung dieses Belegs; gesperrt sind Zeiträume, in die sie nicht wechseln kann.'

// Objekt und Jahr eines Belegs ohne Position (#309): ein Entwurf für beide Felder mit einem „Speichern“.
// Gesendet wird nur, was sich geändert hat; der Server zieht die Auswertung desselben Belegs nach, solange
// aus ihr nichts gebucht ist (Belegbuchung). Bei abweichendem Rhythmus des Objekts (`rulesFor`) ist das zweite Feld der
// Zeitraum (#1029): Sein Wert ist der Schlüssel, gesendet werden Jahr (`startYearOf`) und Zeitraum, denn zwei Zeiträume
// können im selben Jahr beginnen. Beim Kalenderobjekt bleibt es beim Jahr.
type Placement = { propertyId: string; year: string }
export type PlacementChanges = { propertyId?: string | null; year?: number | null; period?: PeriodKey | null }
export function InboxPlacement({ upload, properties, yearOptions, rulesFor, hideYear = false, onSave, onDirty, children }: {
  upload: ReceiptUpload
  properties: readonly Property[]
  yearOptions: readonly number[]
  // Die Regeln eines Objekts; ohne Angabe und für einen Beleg ohne Objekt gilt das Kalenderjahr (Durchsicht S2: ohne
  // Objekt gibt es keine Regeln, das Feld heißt „Jahr“ und sendet nur das Jahr)
  rulesFor?: (propertyId: string | null) => PeriodRules
  // An der Karte einer Auswertung: Das Jahr bestimmt dort „Jahr der Buchung“, ein zweites Jahresfeld verwirrte
  // (Nachdurchsicht K2); gesendet wird dann nur das Objekt.
  hideYear?: boolean
  onSave: (changes: PlacementChanges) => Promise<unknown>
  // Meldet, ob Objekt oder Jahr ungespeichert sind (#974: die Auswahl übergeht solche Belege beim Auswerten)
  onDirty?: (dirty: boolean) => void
  // `dirty`: Objekt oder Jahr sind geändert und nicht gespeichert. `period`: der Zeitraum im Feld, nur bei abweichendem
  // Rhythmus.
  children: (placement: { propertyId: string | null; year: number | null; period: PeriodKey | null; dirty: boolean }) => ReactNode
}) {
  const rules = (pid: string): PeriodRules => (pid ? rulesFor?.(pid) ?? CALENDAR_RULES : CALENDAR_RULES)
  const savedPid = upload.propertyId && properties.some((p) => p.id === upload.propertyId) ? upload.propertyId : ''
  // Was das zweite Feld für ein Objekt zeigt, ohne dass jemand es ändert: beim gespeicherten der Zeitraum des Belegs
  // (`inboxPeriodKey`), bei einem anderen der aus Jahr und Rechnungsdatum (ein gewählter Zeitraum und das Ziel der
  // Auswertung gelten dort nicht, der Server leert beides beim Wechsel).
  const naturalValue = (pid: string): string => {
    if (upload.year === null) return ''
    const r = rules(pid)
    if (isCalendarRules(r)) return String(upload.year)
    return inboxPeriodKey(r, pid === savedPid ? upload : { ...upload, period: null, assessment: null }) ?? String(upload.year)
  }
  const saved: Placement = { propertyId: savedPid, year: naturalValue(savedPid) }
  const draft = useDraft(saved, { scope: upload.file })
  const dirty = draft.dirty || draft.saving
  useEffect(() => {
    if (!onDirty) return undefined
    onDirty(dirty)
    return dirty ? () => onDirty(false) : undefined
  }, [dirty])
  const name = receiptName(upload)
  const keyOf = (v: string): PeriodKey | null => (v.length > 4 ? parsePeriodKey(v) : null)
  const save = (v: Placement) => {
    const changes: PlacementChanges = {}
    if (v.propertyId !== saved.propertyId) changes.propertyId = v.propertyId || null
    if (v.year !== naturalValue(v.propertyId)) {
      changes.year = v.year ? Number(v.year.slice(0, 4)) : null
      const key = keyOf(v.year)
      if (key !== null) changes.period = key
    }
    return onSave(changes)
  }
  const draftRules = rules(draft.value.propertyId)
  const periodOptions = inboxPeriodOptions(draftRules, yearOptions, keyOf(draft.value.year))
  const yearField = periodOptions === null ? 'Jahr' : 'Zeitraum'
  // Hängt eine nicht gebuchte Auswertung am Beleg, folgt der Zeitraum ihr (Durchsicht S1 mit Nachprüfung): Das Feld zeigt
  // ihren Zeitraum, und gesperrt ist ein Zeitraum, in den sie mit Jahr und Zeitraum (und dem Objekt im Entwurf) nicht
  // wechselte, weil etwa das Rechnungsdatum sie bindet. Dieselbe Voraussage wie der Server (`periodAfterPlacing`), der sonst
  // 409 antwortete. Der Wert, den das Feld von selbst zeigt, bleibt immer wählbar.
  const placement = upload.assessment?.placement ?? null
  const draftPid = draft.value.propertyId
  const lockedOption = (key: PeriodKey): boolean => {
    if (placement === null || !draftPid || key === naturalValue(draftPid)) return false
    if (draftPid === savedPid && placement.propertyId !== savedPid) return false
    const propertyChange = draftPid !== savedPid ? { propertyId: draftPid } : {}
    const landing = periodAfterPlacing(rules, placement, { year: startYearOf(key), period: key, ...propertyChange })
    return landing !== null && landing !== key
  }
  const hasLocked = periodOptions !== null && periodOptions.some((o) => lockedOption(o.value))
  return (
    <>
      {properties.length > 1 && (
        <select aria-label={`Objekt für ${name}`} value={draft.value.propertyId} disabled={draft.saving}
          onChange={(e) => draft.set({
            propertyId: e.target.value,
            year: draft.value.year === naturalValue(draft.value.propertyId) ? naturalValue(e.target.value) : placementValueFor(rules(e.target.value), draft.value.year),
          })}>
          <option value="">ohne Objekt</option>
          {/* Archivierte Objekte (#802, Entwurf 15) unter „Archiviert“: Ein Beleg kann noch nach dem Verkauf kommen. */}
          {propertyGroups(properties, draft.value.propertyId, true).map((g) => (g.label === null
            ? g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)
            : <optgroup key="archiviert" label={g.label}>{g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>))}
        </select>
      )}
      {!hideYear && (
        <select aria-label={`${yearField} für ${name}`} value={draft.value.year} disabled={draft.saving}
          aria-describedby={hasLocked ? `${upload.file}-follows` : undefined}
          onChange={(e) => draft.set({ ...draft.value, year: e.target.value })}>
          <option value="">{periodOptions === null ? 'ohne Jahr' : 'ohne Zeitraum'}</option>
          {periodOptions === null
            ? [...new Set([...yearOptions, ...(upload.year === null ? [] : [upload.year]), ...(draft.value.year ? [Number(draft.value.year.slice(0, 4))] : [])])]
              .sort((a, b) => b - a).map((y) => <option key={y} value={String(y)}>{y}</option>)
            : periodOptions.map((o) => <option key={o.value} value={o.value} disabled={lockedOption(o.value)}>{o.label}</option>)}
        </select>
      )}
      {!hideYear && hasLocked && <span id={`${upload.file}-follows`} className="muted">{PERIOD_FOLLOWS_ASSESSMENT}</span>}
      <DraftActions draft={draft} onSave={save} what={hideYear ? `Objekt für ${name}` : properties.length > 1 ? `Objekt und ${yearField} für ${name}` : `${yearField} für ${name}`} />
      {children({
        propertyId: draft.value.propertyId || null,
        year: draft.value.year ? Number(draft.value.year.slice(0, 4)) : null,
        period: keyOf(draft.value.year),
        dirty,
      })}
    </>
  )
}

// ---------- Nach einem Sprung hervorheben ----------

export const JUMP_HIGHLIGHT_MS = 4000

// Was nach einem Sprung kurz hervorgehoben steht (ein Beleg, eine Auswertung), damit man sieht, wohin er ging.
export function useHighlight(): [string | null, (key: string | null) => void] {
  const [jumped, setJumped] = useState<string | null>(null)
  useEffect(() => {
    if (!jumped) return
    const t = setTimeout(() => setJumped(null), JUMP_HIGHLIGHT_MS)
    return () => clearTimeout(t)
  }, [jumped])
  return [jumped, setJumped]
}

// ---------- Zuordnen und „Betrag prüfen“ (Befund C) ----------

type AmountCheckState = { item: CostItem; file: string; amount: string; problem: string; form?: boolean; closed?: boolean }

// Einen Beleg an eine Position hängen, neu hochgeladen oder einen vorhandenen ohne Position, und danach „Betrag
// prüfen“: Eine aus dem Vorjahr übernommene Position trägt einen geschätzten Betrag, der sonst still stehen bliebe.
// `closed`: Die Abrechnung des Jahres der Position ist abgeschlossen; eine Änderung erscheint dort als Abweichung
// (Integrationsdurchsicht vor 0.10). Eingang und Ordner haben je einen eigenen Kasten.
// `onAttached`: Der Beleg hängt jetzt an einer Position; ein gespeicherter, nicht ausgewerteter Eintrag der Warteschlange
// dazu ist erledigt (Durchsicht S3).
export function useAttach(stock: ReceiptStock, properties: readonly Property[], onError: (text: string) => void, onAttached?: (file: string) => void) {
  const toast = useToast()
  const [check, setCheck] = useState<AmountCheckState | null>(null)
  // „Betrag prüfen“ zählt als offenes Formular (#346, 7a): Die Frage zum Schätzbetrag kommt nach einem
  // Seitenwechsel nie wieder, und die Schätzung bliebe still stehen.
  useOpenForm(check !== null)

  async function attach(c: CostItem, invoiceFile: string) {
    await api(`/api/costItems/${encodeURIComponent(c.id)}`, { method: 'PUT', body: JSON.stringify({ invoiceFile }) })
    onAttached?.(invoiceFile)
    setCheck({ item: c, file: invoiceFile, amount: '', problem: '' })
    // Ist die Abrechnung des Jahres abgeschlossen, sagt der Kasten es. Scheitert die Frage, fehlt
    // nur der Satz; das Zuordnen ist schon gespeichert. Abgewartet wird sie nicht: Das „Speichern“
    // der Zuordnung (#309) ist mit dem PUT erledigt und soll nicht an dieser Auskunft hängen.
    void (async () => {
      try {
        // Die Abrechnung, zu der die Position gehört; nach Weg d ihre Heizkostenabrechnung (Durchsicht N2).
        const raw = stock.loadedItems.find((x) => x.id === c.id) ?? c
        const path = closedCheckPath(raw, rulesOf(properties.find((p) => p.id === c.propertyId)), stock.plantsBy.get(c.propertyId) ?? [])
        const s = await api<Pick<Settlement, 'closed'>>(withProperty(path, c.propertyId))
        if (s.closed) setCheck((cur) => (cur && cur.item.id === c.id && cur.file === invoiceFile ? { ...cur, closed: true } : cur))
      } catch { /* ohne Auskunft kein Satz */ }
    })()
  }
  // Ein Fehler geht an den Aufrufer: Die Auswahl zeigt ihn am Knopf, und ihr Entwurf bleibt (#309).
  async function attachExisting(c: CostItem, file: string) {
    await attach(c, file)
    await stock.reload()
    toast(`Beleg der Position „${c.description}“ zugeordnet.`)
  }
  async function attachById(itemId: string, file: string) {
    const c = stock.costItems.find((x) => x.id === itemId)
    if (!c) throw new Error('Diese Position gibt es nicht mehr. Bitte laden Sie die Seite neu.')
    await attachExisting(c, file)
  }
  // „Beleg nachreichen“: hochgeladen mit Objekt und Jahr der Position, damit der Beleg dort im Eingang steht, falls das
  // Verknüpfen danach scheitert.
  async function uploadFor(c: CostItem, f: File) {
    const fd = new FormData()
    fd.append('file', f)
    fd.append('propertyId', c.propertyId)
    fd.append('year', String(startYearOf(c.period)))
    try {
      const res = await api<{ file: string }>('/api/upload', { method: 'POST', body: fd })
      await attach(c, res.file)
      await stock.reload()
      toast(`Beleg der Position „${c.description}“ zugeordnet.`)
    } catch (e) {
      onError(`Der Beleg wurde nicht angehängt: ${errorText(e)}`)
    }
  }
  async function saveAmount() {
    if (!check) return
    const built = amountCheckBody(check.amount, check.item)
    if ('error' in built) { setCheck({ ...check, problem: built.error, form: built.form }); return }
    try {
      await api(`/api/costItems/${encodeURIComponent(check.item.id)}`, { method: 'PUT', body: JSON.stringify(built.body) })
      setCheck(null)
      await stock.reload()
      toast(`Betrag von „${check.item.description}“ auf ${fmtEuro(built.body.amountCents)} gesetzt.`)
    } catch (e) {
      setCheck({ ...check, problem: errorText(e) })
    }
  }
  return { check, setCheck, attachExisting, attachById, uploadFor, saveAmount }
}

// „Betrag prüfen“ in den Blick holen und den Fokus darauf setzen (jsdom kennt scrollIntoView nicht).
export function showAmountCheck(box: HTMLElement | null | undefined): void {
  if (!box) return
  box.scrollIntoView?.({ block: 'center' })
  box.focus({ preventScroll: true })
}

// Der Kasten „Betrag prüfen“ nach dem Zuordnen.
export function AmountCheckBox({ attach, properties, onOpenItem }: {
  attach: ReturnType<typeof useAttach>
  properties: readonly Property[]
  onOpenItem?: (item: CostItem) => void
}) {
  const { check, setCheck, saveAmount } = attach
  // Der Kasten steht oben in der Ansicht, zugeordnet wird oft weit darunter (Register, „Ohne Position“): Sobald er
  // erscheint, kommt er in den Blick und bekommt den Fokus, sonst bliebe er ungesehen offen und jeder Seitenwechsel
  // fragte nach ungespeicherten Änderungen. In der ausgeblendeten Ansicht nennt ihn die Seite (Belege.tsx).
  const box = useRef<HTMLDivElement>(null)
  const shownFor = check ? `${check.item.id}|${check.file}` : null
  useEffect(() => {
    if (shownFor === null) return
    showAmountCheck(box.current)
  }, [shownFor])
  if (!check) return null
  // Die Regeln des Objekts der Position, damit auch ein alter Teil ohne Quelle als Teil zählt (#455).
  const rules = rulesOf(properties.find((p) => p.id === check.item.propertyId))
  const isPart = amountCheckIsPart(check.item, rules)
  // Wer aus dem Kasten weiterspringt, schließt ihn vorher wirklich: Sonst fände der Sprung die Marke noch
  // gesetzt und fragte nach dem Kasten, den er gerade schließt.
  const leave = () => { const it = check.item; flushSync(() => setCheck(null)); onOpenItem?.(it) }
  return (
    <div ref={box} role="status" aria-label="Betrag prüfen" data-amount-check tabIndex={-1}><NoticeBox level="warning" className="stack no-print">
      Beleg an „{check.item.description}“ angehängt. Betrag der Position: <strong>{fmtEuro(check.item.amountCents)}</strong>.
      {check.closed && <div>{closedPeriodNotice(labelOfKey(rules, check.item.period))}</div>}
      {/* Ein Teil trägt nur den Anteil seines Zeitraums; mit dem Beleg verglichen, lüde der Satz zum Fehler ein (#455). */}
      {!isPart && <>{' '}Stimmt er mit dem Beleg überein? Eine aus dem Vorjahr übernommene Position trägt oft noch einen geschätzten Betrag.</>}{' '}
      <a href={receiptHref(check.file)} target="_blank" rel="noreferrer">Beleg ansehen</a>
      {/* Ein geschätzter Lohnanteil gelangte sonst still in die Anlage V (dritte Durchsicht). */}
      {(check.item.labor35aCents ?? 0) > 0 && (
        <div>
          Lohnanteil der Position: <strong>{fmtEuro(check.item.labor35aCents ?? 0)}</strong> – stimmt er mit dem Beleg?{' '}
          {onOpenItem && <button className="btn small ghost" onClick={leave}>Lohnanteil im Formular prüfen</button>}
        </div>
      )}
      {amountCheckMode(check.item, rules) === 'form' ? (
        <div className="row center">
          <span>{amountCheckFormReason(check.item, rules)}</span>
          {onOpenItem && <button className="btn small secondary" onClick={leave}>Position öffnen</button>}
          <button className="btn small ghost" onClick={() => setCheck(null)}>Schließen</button>
        </div>
      ) : (
        <div className="row">
          <label className="field">
            Betrag laut Beleg
            <input inputMode="decimal" value={check.amount} placeholder={fmtEuro(check.item.amountCents)} className="input-num"
              onChange={(e) => setCheck({ ...check, amount: e.target.value, problem: '' })} />
          </label>
          <button className="btn small" onClick={() => void saveAmount()} disabled={!check.amount.trim()}>Betrag speichern</button>
          <button className="btn small ghost" onClick={() => setCheck(null)}>Stimmt so</button>
        </div>
      )}
      {check.problem && (
        <NoticeBox level="error">
          {check.problem}
          {check.form && onOpenItem && <> <button className="btn small secondary" onClick={leave}>Position öffnen</button></>}
        </NoticeBox>
      )}
    </NoticeBox></div>
  )
}

// Einen Beleg ohne Position löschen (auch ein Zählerfoto): Der Server legt ihn in den Papierkorb, und der Verlauf holt ihn
// zurück (#490: vorher hieß es hier „unwiderruflich“). `after` lädt neu und räumt auf.
export function useDeleteReceipt(after: (file: string) => Promise<unknown>, onError: (text: string) => void) {
  const confirm = useConfirm()
  const toast = useToast()
  return async (f: UploadInfo) => {
    const ok = await confirm({
      title: 'Beleg löschen?',
      message: `„${receiptName(f)}“ wird aus den Belegen entfernt und in den Papierkorb gelegt. Zurückholen können Sie ihn im Verlauf.`,
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    try {
      await api(`/api/uploads/${encodeURIComponent(f.file)}`, { method: 'DELETE' })
      await after(f.file)
      toast('Beleg gelöscht. Der Verlauf holt ihn aus dem Papierkorb zurück.')
    } catch (e) {
      onError(errorText(e))
    }
  }
}
