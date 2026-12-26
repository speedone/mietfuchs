// Seite „Unterlagen“ (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 4, 5, 10): links der
// Baum aus Stammdaten und eigenen Ordnern (shared/archiveTree.ts, components/ArchiveTree.tsx), rechts der Inhalt des
// gewählten Ordners mit Pfadzeile, Ablage, Liste, „Als ZIP“, „+ Unterordner“, „+ Notiz“, „+ Dokument anlegen“. Darüber Suche
// und Sichten (nach Jahr, nach Art), jede mit „Als ZIP“. Die Seite lädt `GET /api/archive` über alle Objekte; das gewählte
// Objekt klappt nur seinen Zweig auf. Zustand je Sitzung (unterlagenView.ts). Am Handy (unter `md`) stehen Baum und
// Inhalt untereinander, die Liste als Karten (`stacked`). Die Listen (Ordner, Sichten, Treffer) sortieren und filtern über
// den Baustein der Tabellen (#1051 Schritt 3), gemerkt je Liste; gesucht wird nur oben links, über alle Ordner.
// Ersetzt die Seite „Dokumente“; ein Dokument ist weiter nie ein Beleg, Belege erscheinen hier nur an ihrem Platz.
import { ClaimLimitationNote } from '../components/ClaimLimitationNote'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, errorText, fmtDate, fmtEuro } from '../api'
import { buildArchiveTree, entriesBelow, type ArchiveEntry, type ArchiveInput, type ArchiveNode } from '../../../shared/archiveTree.ts'
import { formatSerial, isRetained } from '../../../shared/documents.ts'
import { DISCARD_CAVEAT, DISCARD_INTRO } from '../../../shared/discard.ts'
import type { CostItem, StoredDocument } from '../../../shared/types.ts'
import { ActionMenu } from '../components/ActionMenu'
import ArchiveTree from '../components/ArchiveTree'
import Card from '../components/Card'
import DocumentDrawer from '../components/DocumentDrawer'
import NoteReader from '../components/NoteReader'
import Drawer from '../components/Drawer'
import EmptyState from '../components/EmptyState'
import Field from '../components/Field'
import { useFormError } from '../components/ErrorSummary'
import LoadGate from '../components/LoadGate'
import PageHeader from '../components/PageHeader'
import Table from '../components/Table'
import TableTools, { groupedRows, type ListInfo, SortHeader } from '../components/TableTools'
import { useTableView, type TableView } from '../useTableView'
import { useConfirm, useToast } from '../components/feedback'
import { NoticeBox } from '../components/Notice'
import { isFiledLetter } from '../../../shared/freeLetter.ts'
import FiledLetterDrawer from '../components/FiledLetterDrawer'
import { documentDeleteQuestion, documentFileUrl, generatedTarget, lockText, type GeneratedTarget } from '../documentForm'
import { claimsFolderIntro, claimRowView, claimsFolderText, claimsLedgerYear, claimsTotalText, unreadableClaimText } from '../tenantClaimsView'
import { SUPERSEDED_TEXT } from '../tenantClaimForm'
import { localToday } from '../periodForm'
import { JUMP_HIGHLIGHT_MS } from '../components/ReceiptParts'
import { useOptionalProperty, withProperty } from '../property'
import { isFresh, useLoad } from '../useLoad'
import { OpenFileButton, TenantName } from '../tenancyFileContext'
import { useSaving } from '../useSaving'
import {
  nodeFile,
  archiveRowKey, archiveTableSpec, canHoldFolders, createdFolderId, documentNodeOf, refOrigin, inboxWaiting, inboxWaitingText, documentPlaceBody, documentPlaces, entryKindLabel, folderContentCount, folderCreateBody, folderIdOf, folderListSpec, folderRows, folderSheet, kindsOf, moveTargets, nodePath, placeBody,
  readUnterlagenState, searchArchive, searchTenancies, VIEW_OPTIONS, viewEntries, writeUnterlagenState, yearsOf, zipHref,
  type Hit, type MoveTarget, type TenancyHit, type UnterlagenState,
} from '../unterlagenView'

type Props = {
  // Sprung in den Eingang (Satz zur Rechnung im Ablagefenster)
  onOpenInbox?: () => void
  // Eine Kostenposition öffnen (Beleg „Position öffnen“, Entwurf 5.2); App.tsx wechselt Objekt und Zeitraum
  onOpenItem?: (item: CostItem) => void
  today?: string
  // Die Ansicht „Nach Kostenart“: der Ordner der Belege (#802, früher Ansicht der Seite Belege), von App.tsx eingesetzt
  categoryView?: ReactNode
  // Ein Sprung dorthin (`unterlagen:ordner`) steht an, bis die Seite ihn mit `onCategoryJumpDone` verbraucht hat; danach öffnet
  // ein neues Einhängen die zuletzt gewählte Ansicht (wie `focus`/`onFocusDone` der anderen Seiten).
  categoryJump?: boolean
  onCategoryJumpDone?: () => void
  // „Mappe für die Abrechnung“ im Ordner eines Mietverhältnisses (Entwurf 5.5): App.tsx wechselt bei Bedarf das Objekt und
  // klappt in der Ansicht „Nach Kostenart“ die Belegmappe für Mieter auf.
  onOpenPack?: (propertyId: string) => void
  // „Druckansicht“ eines Eintrags „von Mietfuchs“ ohne PDF (#802, Entwurf 14.2), von App.tsx ausgeführt
  onOpenGenerated?: (target: GeneratedTarget) => void
  // „Schaden öffnen“/„Arbeit öffnen“ am Ordner eines Schadens oder einer Arbeit (#892): App.tsx wechselt bei Bedarf das
  // Objekt und öffnet ihn auf „Ausstattung & Wartung“.
  onOpenRecord?: (propertyId: string, target: { kind: 'damage' | 'work'; id: string }) => void
  // „Im Mietkonto öffnen“ an der Gruppe „Forderungen“ im Ordner des Mieters (#1083): App.tsx wechselt bei Bedarf das Objekt
  // und öffnet das Mietkonto, wo Forderungen angelegt, bezahlt und verrechnet werden.
  onOpenLedger?: (propertyId: string, year: number) => void
  // Ein Dokument aus der globalen Suche (#1060): sein Ordner wird gewählt und die Zeile hervorgehoben; steht an, bis die
  // Seite es mit `onDocumentJumpDone` verbraucht hat. Auch bei offener Seite (sie liest den Zustand nur beim Einhängen).
  documentJump?: string | null
  onDocumentJumpDone?: () => void
}

// Unterhalb von `md` steht der Inhalt unter dem Baum (Durchsicht S4).
const narrow = (): boolean => typeof window.matchMedia === 'function' && !window.matchMedia('(min-width: 48rem)').matches

const fileHref = (e: ArchiveEntry): string | null =>
  e.source === 'upload' ? `/uploads/${encodeURIComponent(e.id)}` : e.file !== null ? documentFileUrl(e.id) : null

export default function Unterlagen({ onOpenInbox, onOpenItem, today = localToday(), categoryView, categoryJump = false, onCategoryJumpDone, onOpenPack, onOpenGenerated, onOpenRecord, onOpenLedger, documentJump = null, onDocumentJumpDone }: Props) {
  const property = useOptionalProperty()?.property ?? null
  const [input, setInput] = useState<ArchiveInput | null>(null)
  const fetchAll = useCallback(async (signal: AbortSignal) => {
    const data = await api<ArchiveInput>('/api/archive', { signal })
    if (signal.aborted) return
    setInput(data)
  }, [])
  const { state: load, retry, reload } = useLoad(fetchAll)
  const tree = useMemo(() => (input ? buildArchiveTree(input, { today }) : []), [input, today])
  const waiting = useMemo(() => (input ? inboxWaiting(input) : 0), [input])

  const [state, setState] = useState<UnterlagenState>(() => {
    const saved = readUnterlagenState()
    // Das gewählte Objekt klappt seinen Zweig auf (5.1), beim ersten Öffnen auch gewählt.
    if (saved.expanded.length > 0 || !property) return saved
    return { ...saved, expanded: [`property:${property.id}`], selected: saved.selected ?? `property:${property.id}` }
  })
  useEffect(() => writeUnterlagenState(state), [state])
  useEffect(() => {
    if (!categoryJump) return
    setState((s) => ({ ...s, view: 'category', query: '' }))
    onCategoryJumpDone?.()
  }, [categoryJump, onCategoryJumpDone])
  const set = (patch: Partial<UnterlagenState>) => setState((s) => ({ ...s, ...patch }))
  const expanded = useMemo(() => new Set(state.expanded), [state.expanded])
  const toggle = (id: string, open: boolean) => setState((s) => ({ ...s, expanded: open ? [...new Set([...s.expanded, id])] : s.expanded.filter((x) => x !== id) }))
  // Ein Ordner wird gezeigt: aufklappen bis dorthin, Suche und Sicht verlassen.
  const show = (id: string) => setState((s) => ({
    ...s, selected: id, query: '', view: 'tree',
    expanded: [...new Set([...s.expanded, ...nodePath(tree, id).slice(0, -1).map((n) => n.id)])],
  }))

  // Sprung zu einem Dokument (#1060): erst wenn der Baum da ist; Verweise (Schaden im Ordner des Mieters) zählen nicht.
  const [letter, setLetter] = useState<StoredDocument | null>(null)
  const [jumpedEntry, setJumpedEntry] = useState<{ id: string; seq: number } | null>(null)
  useEffect(() => {
    if (documentJump === null || input === null) return
    const nodeId = documentNodeOf(tree, documentJump)
    if (nodeId !== null) {
      show(nodeId)
      setJumpedEntry((j) => ({ id: documentJump, seq: (j?.seq ?? 0) + 1 }))
    }
    onDocumentJumpDone?.()
    // `show` hängt nur am Baum, der in der Liste steht
  }, [documentJump, input, tree, onDocumentJumpDone])
  // Den Fokus setzt die Liste des Ordners, sobald die Zeile zu sehen ist (ein Chip kann sie ausblenden, #1051); hier nur die
  // Dauer der Hervorhebung.
  useEffect(() => {
    if (!jumpedEntry) return
    const t = setTimeout(() => setJumpedEntry((j) => (j?.seq === jumpedEntry.seq ? null : j)), JUMP_HIGHLIGHT_MS)
    return () => clearTimeout(t)
  }, [jumpedEntry])

  // Gemerkt, damit die Tabelle des Ordners nicht bei jedem Zeichnen neu rechnet (Durchsicht Schritt 3, K7)
  const path = useMemo(() => (state.selected ? nodePath(tree, state.selected) : []), [tree, state.selected])
  const node = path.at(-1) ?? null
  const hits = useMemo(() => (state.query.trim() !== '' ? searchArchive(tree, state.query) : null), [tree, state.query])
  // Der Ordner, dessen Inhalt rechts steht und der Ablage annimmt (für die Knöpfe oben rechts)
  // Die Gruppe „Forderungen“ (#1083) nimmt selbst nichts auf; ein Schreiben oder Foto zur Forderung kommt in den Ordner des
  // Mieters darüber.
  const holder = node?.kind === 'claims' ? path.at(-2) ?? null : node
  const folderShown = hits === null && !['category', 'discard', 'year', 'kind'].includes(state.view) && holder && canHoldFolders(holder) ? holder : null
  const damageTitle = useMemo(() => new Map((input?.damages ?? []).map((d) => [d.id, d.title])), [input])
  // Mietverhältnisse, deren Name oder Mieternummer passt (#902), auch ohne Unterlagen im Ordner.
  const tenancyHits = hits !== null ? searchTenancies(tree, state.query) : []
  // Der Ordner der Belege bleibt nach dem ersten Öffnen eingehängt und wird nur verborgen (Durchsicht S2): Seine Entwürfe
  // (Zuordnen, Betrag prüfen) überleben so den Wechsel der Ansicht, wie früher den Wechsel des Reiters.
  const showCategory = hits === null && state.view === 'category'
  const [categoryMounted, setCategoryMounted] = useState(showCategory)
  useEffect(() => { if (showCategory) setCategoryMounted(true) }, [showCategory])

  // Am Handy springt die Seite nach der Wahl im Baum zum Inhalt, der Titel der Karte bekommt den Fokus (Durchsicht S4).
  const content = useRef<HTMLDivElement>(null)
  const [reveal, setReveal] = useState(0)
  useEffect(() => {
    if (reveal === 0 || !narrow()) return
    const box = content.current
    const title = box?.querySelector<HTMLElement>('h3')
    if (!box || !title) return
    box.scrollIntoView?.({ block: 'start' })
    title.tabIndex = -1
    title.focus({ preventScroll: true })
  }, [reveal])

  // Fenster: Ablegen (mit Platz und gegebenenfalls gezogenen Dateien), Notiz, Bearbeiten, Ordner, Verschieben
  const [adding, setAdding] = useState<{ node: ArchiveNode | null; note: boolean; files?: File[] } | null>(null)
  const [editing, setEditing] = useState<StoredDocument | null>(null)
  // Eine Notiz zum Lesen (#886), „Bearbeiten“ darin führt nach `editing`
  const [reading, setReading] = useState<StoredDocument | null>(null)
  const [naming, setNaming] = useState<{ mode: 'create' | 'edit'; node: ArchiveNode | null } | null>(null)
  const [moving, setMoving] = useState<ArchiveEntry | null>(null)
  const confirm = useConfirm()
  const toast = useToast()
  const saving = useSaving()
  const docById = useMemo(() => new Map((input?.documents ?? []).map((d) => [d.id, d])), [input])
  const lockOf = useCallback((e: ArchiveEntry): string | null => { const d = e.source === 'document' ? docById.get(e.id) : undefined; return d ? lockText(d, today) : null }, [docById, today])
  const listWait = isFresh(load) ? null : 'Drucken und CSV gibt es, sobald die Unterlagen geladen sind.'
  const itemById = useMemo(() => new Map((input?.costItems ?? []).map((c) => [c.id, c as CostItem])), [input])

  // Gelöscht wird im Fenster „Dokument bearbeiten“ (#991); eine Ablehnung zeigt das Fenster
  async function removeDocument(doc: StoredDocument): Promise<boolean> {
    const ok = await confirm({ title: 'Dokument löschen?', message: documentDeleteQuestion(doc, today), confirmLabel: 'Löschen', danger: true })
    if (!ok) return false
    await api(withProperty(`/api/documents/${encodeURIComponent(doc.id)}?confirm=1`, doc.propertyId), { method: 'DELETE' })
    setEditing(null)
    toast('Dokument gelöscht.')
    await reload()
    return true
  }

  // Sicht „Kann weg“ (#802, 5.1a): löscht nach Rückfrage die Dokumente des Ordners eines früheren Mieters, nie eines mit
  // Sperre (der Server lehnt es ohnehin ab) und nie eines mit laufendem „Aufbewahren bis“: Dafür geht nie `confirm=1`
  // hinaus, der Server lehnt es dann ab (Durchsicht). Die Fristen dahinter rechnet der Server (shared/discard.ts).
  async function discardFolder(d: Discardable) {
    const docs = (input?.documents ?? []).filter((x) => x.tenancyId === d.tenancyId && !(x.lockedUntil && x.lockedUntil >= today) && !isRetained(x, today))
    // Schäden im Ordner des Mieters sind Verweise (#892): Ihre Unterlagen gehören zum Schaden und bleiben.
    const damages = (input?.damages ?? []).some((x) => x.tenancyId === d.tenancyId)
      ? ' Unterlagen zu Schäden und Meldungen dieses Mietverhältnisses bleiben dort und werden nicht gelöscht.' : ''
    const ok = await confirm({
      title: `Unterlagen von ${d.tenantName} löschen?`,
      message: `${docs.length === 1 ? '1 Dokument' : `${docs.length} Dokumente`} im Ordner „${d.tenantName}“ (${d.unitName}, ${d.propertyName}) werden gelöscht und liegen danach zwölf Monate im Papierkorb.${damages} ${DISCARD_CAVEAT}`,
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    try {
      for (const doc of docs) await api(withProperty(`/api/documents/${encodeURIComponent(doc.id)}`, doc.propertyId), { method: 'DELETE' })
      toast('Unterlagen gelöscht.')
    } catch (err) {
      toast(errorText(err), 'error')
    }
    await reload()
  }

  // „PDF dazulegen“ an einen Eintrag „von Mietfuchs“: Die gedruckte Fassung als Datei, Nummer und Platz bleiben.
  async function attachPdf(e: ArchiveEntry, file: File) {
    const form = new FormData()
    form.append('file', file)
    try {
      // Mit dem Objekt des Eintrags, damit der Server es prüft wie beim Ändern (requireInProperty)
      await api(withProperty(`/api/documents/${encodeURIComponent(e.id)}/attach-pdf`, docById.get(e.id)?.propertyId), { method: 'POST', body: form })
      toast(`Die PDF liegt jetzt bei „${e.title}“.`)
      await reload()
    } catch (err) {
      toast(errorText(err), 'error')
    }
  }

  // Gelöscht wird im Fenster „Ordner bearbeiten“ (#991). Ergibt false bei „Abbrechen“, wirft bei einer Ablehnung (die
  // steht dann im Fenster).
  async function removeFolder(n: ArchiveNode): Promise<boolean> {
    const { entries, folders } = folderContentCount(n)
    const parent = nodePath(tree, n.id).at(-2)?.label ?? 'oberste Ebene'
    const content = entries + folders === 0 ? 'Er ist leer.'
      : `Sein Inhalt (${entries === 1 ? '1 Eintrag' : `${entries} Einträge`}${folders > 0 ? `, ${folders === 1 ? '1 Unterordner' : `${folders} Unterordner`}` : ''}) wandert eine Ebene hoch nach „${parent}“; gelöscht wird nichts davon.`
    const ok = await confirm({ title: 'Ordner löschen?', message: `Der Ordner „${n.label}“ wird gelöscht. ${content}`, confirmLabel: 'Löschen', danger: true })
    if (!ok) return false
    await api(`/api/document-folders/${encodeURIComponent(folderIdOf(n))}`, { method: 'DELETE' })
    setNaming(null)
    toast('Ordner gelöscht.')
    const up = nodePath(tree, n.id).at(-2)
    set({ selected: up?.id ?? null })
    await reload()
    return true
  }

  const header = (
    <PageHeader title="Unterlagen" context="none"
      subtitle="Verträge, Protokolle, Schreiben, Nachweise, Notizen und die Belege Ihrer Kosten, geordnet nach Objekt, Wohnung und Mietverhältnis. Neue Rechnungen zu Kosten legen Sie im Eingang ab."
      // Ein Ort je Aktion (#991): ein Ordner auf oberster Ebene gilt der ganzen Seite; „+ Unterordner anlegen“ bleibt an der Karte
      // Im gewählten Ordner: anlegen, was hineingehört; die Karte des Ordners trägt nur „+ Unterordner anlegen“ (#991, S27)
      actions={input && input.properties.length > 0
        ? (
          <>
            {/* Auch ohne gewählten Ordner (#1004): Das Fenster fragt dann nach dem Platz */}
            <button type="button" className="btn" onClick={() => setAdding({ node: folderShown, note: false })}>+ Dokument anlegen</button>
            {folderShown && <button type="button" className="btn secondary" onClick={() => setAdding({ node: folderShown, note: true })}>+ Notiz anlegen</button>}
            <button type="button" className="btn secondary" onClick={() => setNaming({ mode: 'create', node: null })}>+ Ordner anlegen</button>
          </>
        )
        : undefined} />
  )

  return (
    <>
      {header}
      {waiting > 0 && onOpenInbox && (
        <NoticeBox level="hint" className="mb-3" action={inboxWaitingText(waiting)} fix={{ label: 'Zum Eingang', onClick: onOpenInbox }} />
      )}
      <LoadGate state={load} retry={retry} what="die Unterlagen">
        {input && input.properties.length === 0
          ? <EmptyState>Noch kein Objekt angelegt. Die Ordner entstehen aus den Stammdaten.</EmptyState>
          : (
            <div className="flex flex-col md:flex-row gap-4 items-start">
              <Card className="w-full md:w-80 shrink-0" title="Ordner" level={3}>
                <div className="field-group">
                  {/* Die eine Suche der Seite, über alle Ordner; die Listen rechts haben keine zweite (#1051) */}
                  <Field label="Suchen" hint="Sucht in: Titel, Art, Mieter, Mieternummer, Wohnung, Dateiname, Belegnummer, Betrag">
                    <input type="search" value={state.query} onChange={(e) => set({ query: e.target.value })} />
                  </Field>
                  <Field label="Ansicht">
                    <select value={state.view} onChange={(e) => {
                      const v = VIEW_OPTIONS.find((o) => o.value === e.target.value)?.value
                      if (v) set({ view: v, query: '' })
                    }}>
                      {VIEW_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                </div>
                <ArchiveTree tree={tree} expanded={expanded} selected={state.view === 'tree' ? state.selected : null} onToggle={toggle}
                  onSelect={(id) => { setState((s) => ({ ...s, selected: id, view: 'tree', query: '' })); setReveal((n) => n + 1) }}
                  onDropFiles={(id, files) => { const n = nodePath(tree, id).at(-1); if (n) setAdding({ node: n, note: false, files }) }} />
              </Card>
              <div className="min-w-0 flex-1 w-full" ref={content}>
                {categoryMounted && (
                  <div aria-label="Belege nach Kostenart" role="region" hidden={!showCategory}>
                    {categoryView ?? <EmptyState>Die Belege nach Kostenart zeigt die App.</EmptyState>}
                  </div>
                )}
                {hits !== null
                  ? <HitList hits={hits} query={state.query} wait={listWait} tenancies={tenancyHits} onShow={show} />
                  : state.view === 'category'
                    ? null
                  : state.view === 'discard'
                    ? <DiscardPanel documents={input?.documents ?? []} busy={saving.busy} onDelete={(d) => void saving.run(() => discardFolder(d))} />
                  : state.view === 'year' || state.view === 'kind'
                    ? <ViewPanel key={state.view} wait={listWait} tree={tree} input={input} state={state} set={set} onShow={show} />
                    : node?.kind === 'claims'
                      ? <ClaimsPanel node={node} path={path} damageTitle={damageTitle} onSelect={(id) => set({ selected: id })} onOpenRecord={onOpenRecord} onOpenLedger={onOpenLedger} today={today} />
                    : node
                      ? (
                        <FolderPanel node={node} path={path} jump={jumpedEntry} lockOf={lockOf} wait={listWait} onSelect={(id) => set({ selected: id })}
                          onAdd={(note, files) => setAdding({ node, note, files })}
                          onPacks={() => {
                            set({ view: 'category', query: '' })
                            if (node.anchor.propertyId) onOpenPack?.(node.anchor.propertyId)
                          }}
                          onSubfolder={() => setNaming({ mode: 'create', node })}
                          onOpenRecord={onOpenRecord} origin={refOrigin(tree, node)}
                          onEdit={() => setNaming({ mode: 'edit', node })}
                          renderRows={(view) => (
                            <EntryRows view={view} today={today} busy={saving.busy} docs={docById} highlighted={jumpedEntry?.id ?? null}
                              onEdit={(e) => { const d = docById.get(e.id); if (d) setEditing(d) }}
                              onRead={(e) => { const d = docById.get(e.id); if (d) setReading(d) }}
                              onMove={setMoving}
                              onOpenGenerated={onOpenGenerated} onOpenLetter={setLetter}
                              onAttach={(e, f) => void saving.run(() => attachPdf(e, f))}
                              onOpenItem={onOpenItem ? (e) => { const c = e.costItemId ? itemById.get(e.costItemId) : undefined; if (c) onOpenItem(c) } : undefined} />
                          )} />
                      )
                      : <EmptyState>Wählen Sie links einen Ordner.</EmptyState>}
              </div>
            </div>
          )}
      </LoadGate>
      {adding && (
        <DocumentDrawer propertyId={adding.node?.anchor.propertyId ?? null} subjects={[]} subject="p" kind={adding.note ? 'notiz' : ''} files={adding.files}
          {...(adding.node
            ? { place: { label: nodePath(tree, adding.node.id).map((n) => n.label).join(' › '), fields: documentPlaceBody(adding.node).fields } }
            : { places: documentPlaces(tree) })}
          onClose={() => setAdding(null)} onSaved={() => { setAdding(null); void reload() }} onPartlySaved={() => void reload()} onToInbox={onOpenInbox} />
      )}
      {reading && (
        <NoteReader key={reading.id} title={reading.title} subtitle={`Notiz vom ${fmtDate(reading.date)} · ${reading.subjectLabel}`} text={reading.text ?? ''}
          onEdit={() => { setEditing(reading); setReading(null) }} onClose={() => setReading(null)} />
      )}
      {letter && <FiledLetterDrawer key={letter.id} doc={letter} onClose={() => setLetter(null)} />}
      {editing && (
        <DocumentDrawer key={editing.id} propertyId={editing.propertyId} subjects={[]} subject="p" doc={editing} today={today}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload() }} onStale={() => void reload()}
          onDelete={() => removeDocument(editing)} deleteReason={lockText(editing, today)} />
      )}
      {naming && (
        <FolderNameDrawer mode={naming.mode} node={naming.node} where={naming.node ? nodePath(tree, naming.node.id).map((n) => n.label).join(' › ') : 'oberste Ebene, für alle Objekte'}
          onClose={() => setNaming(null)}
          {...(naming.mode === 'edit' && naming.node ? { onDelete: () => removeFolder(naming.node as ArchiveNode) } : {})}
          onSaved={(id) => { setNaming(null); if (id) setState((s) => ({ ...s, selected: id, expanded: [...new Set([...s.expanded, ...(naming.node ? [naming.node.id] : [])])] })); void reload() }} />
      )}
      {moving && (
        <MoveDrawer entry={moving} targets={moveTargets(tree, moving, moving.source === 'upload'
          // Das Objekt eines Belegs ist das seiner Kostenposition, auch unter „Archivierte Objekte“ (Durchsicht S5)
          ? (moving.costItemId ? itemById.get(moving.costItemId)?.propertyId ?? null : node?.anchor.propertyId ?? null)
          : (docById.get(moving.id)?.propertyId ?? null))}
          onClose={() => setMoving(null)} onMoved={() => { setMoving(null); void reload() }} />
      )}
    </>
  )
}

// Die Pfadzeile (5.3): jeder Teil springt in seinen Ordner.
function PathLine({ path, onSelect }: { path: ArchiveNode[]; onSelect: (id: string) => void }) {
  return (
    <nav aria-label="Pfad" className="text-s muted mb-2">
      {path.map((n, i) => (
        <span key={n.id}>
          {i > 0 && <span aria-hidden="true"> › </span>}
          {i === path.length - 1
            ? <span aria-current="location" className="text-text font-strong">{n.label}</span>
            : <button type="button" className="btn small ghost" onClick={() => onSelect(n.id)}>{n.label}</button>}
        </span>
      ))}
    </nav>
  )
}

// Die Gruppe „Forderungen“ im Ordner des Mieters (#1083): jede Forderung mit Betrag, Grund, Stand und dem verknüpften
// Schaden, gerechnet vom Server (tenantClaims.ts, wie im Mietkonto). Nur zum Ansehen; angelegt, bezahlt und verrechnet wird
// im Mietkonto, ein Schreiben dazu liegt im Ordner des Mieters.
function ClaimsPanel({ node, path, damageTitle, onSelect, onOpenRecord, onOpenLedger, today }: {
  today: string
  node: ArchiveNode
  path: ArchiveNode[]
  damageTitle: ReadonlyMap<string, string>
  onSelect: (id: string) => void
  onOpenRecord?: Props['onOpenRecord']
  onOpenLedger?: Props['onOpenLedger']
}) {
  const propertyId = node.anchor.propertyId
  const tenancy = path.at(-2)?.label ?? 'des Mieters'
  const total = claimsTotalText(node.claims ?? [])
  const year = claimsLedgerYear(node.claims ?? [])
  return (
    <Card title={node.label} level={3}>
      <PathLine path={path} onSelect={onSelect} />
      <p className="muted mt-0">{claimsFolderIntro(node.claims ?? [])}</p>
      {propertyId && onOpenLedger && year !== null && (
        <div className="row flex-wrap gap-2 mb-2">
          <button type="button" className="btn small secondary" onClick={() => onOpenLedger(propertyId, year)}>Im Mietkonto öffnen</button>
        </div>
      )}
      <Table className="stacked" aria-label="Forderungen">
        <thead>
          <tr><th>Forderung</th><th className="num">Betrag</th><th>Stand</th></tr>
        </thead>
        <tbody>
          {(node.claims ?? []).map((c) => {
            const v = claimRowView(c)
            const damage = c.damageId !== undefined ? c.damageId : null
            return (
              <tr key={c.designation}>
                <td data-label="Forderung">
                  {c.label}
                  {c.number !== undefined && <><br /><span className="muted">Nummer {c.number}</span></>}
                  {v.paid && <><br /><span className="muted">{v.paid}</span></>}
                  {c.superseded && <><br /><span className="muted">{SUPERSEDED_TEXT}</span></>}
                  {c.dateUnreadable && <><br /><span>{unreadableClaimText(c)}</span></>}
                  <ClaimLimitationNote limitation={c.limitation} inRates={c.installmentPlanId !== undefined} today={today} />
                  {c.note && <><br /><span className="muted">Notiz: {c.note}</span></>}
                  {damage !== null && (
                    <>
                      <br />
                      <span className="muted">Schaden: {damageTitle.get(damage) ?? 'gelöscht'}</span>
                      {propertyId && onOpenRecord && damageTitle.has(damage) && (
                        <>{' '}<button type="button" className="btn small secondary" onClick={() => onOpenRecord(propertyId, { kind: 'damage', id: damage })}>Schaden öffnen<span className="sr-only">{`: ${damageTitle.get(damage) ?? ''}`}</span></button></>
                      )}
                    </>
                  )}
                </td>
                <td className="num" data-label="Betrag">{v.amount}</td>
                <td data-label="Stand"><span className={`badge${v.badge.tone === 'red' ? ' red' : v.badge.tone === 'green' ? ' green' : ''}`}>{v.badge.text}</span></td>
              </tr>
            )
          })}
        </tbody>
      </Table>
      {total !== null && <p className="font-strong">{total}</p>}
      <p className="muted mb-0">{claimsFolderText(tenancy)}</p>
    </Card>
  )
}

function FolderPanel({ node, path, jump, lockOf, wait, onSelect, onAdd, onPacks, onSubfolder, onEdit, onOpenRecord, origin = null, renderRows }: {
  node: ArchiveNode
  path: ArchiveNode[]
  // Ein Sprung auf ein Dokument dieses Ordners (#1060): Blendet ein Chip die Zeile aus, nimmt die Liste den Filter zurück
  // und hält sie fest; dann bekommt die Zeile den Fokus.
  jump: { id: string; seq: number } | null
  // Die Aufbewahrungspflicht eines Eintrags als Satz, für Blatt und CSV
  lockOf: (e: ArchiveEntry) => string | null
  wait: string | null
  onSelect: (id: string) => void
  onAdd: (note: boolean, files?: File[]) => void
  onPacks: () => void
  onSubfolder: () => void
  onEdit: () => void
  onOpenRecord?: Props['onOpenRecord']
  // Ort des Originals, wenn der Knoten ein Verweis ist (#892)
  origin?: string | null
  renderRows: (view: TableView<Hit>) => ReactNode
}) {
  const [dragOver, setDragOver] = useState(false)
  const file = nodeFile(node, path.find((n) => n.kind === 'property')?.label ?? node.label)
  // Schaden oder Arbeit (#892): Der Ordner steht auch ohne Datei; Beschreibung und Stand stehen auf „Ausstattung & Wartung“.
  const record = node.kind === 'damage' && node.anchor.damageId !== null ? { kind: 'damage' as const, id: node.anchor.damageId }
    : node.kind === 'work' && node.anchor.workId !== null ? { kind: 'work' as const, id: node.anchor.workId } : null
  const recordProperty = node.anchor.propertyId
  const holds = canHoldFolders(node)
  const rows = useMemo(() => folderRows(node, path), [node, path])
  const spec = useMemo(() => folderListSpec(lockOf), [lockOf])
  const view = useTableView({ id: 'unterlagen.ordner', rows, spec })
  const entries = node.entries
  const focused = useRef<number | null>(null)
  const { reveal, pin, isShown } = view
  useEffect(() => {
    if (!jump || focused.current === jump.seq) return
    // Ein Dokument oder ein Beleg am Darlehen (#1148)
    const jumped = rows.find((r) => r.entry.id === jump.id)
    if (!jumped) return
    const key = archiveRowKey(jumped.entry)
    if (!isShown(key)) { reveal(); pin(key); return }
    const row = document.querySelector<HTMLElement>(`tr[data-entry="${CSS.escape(jump.id)}"]`)
    if (!row || row.hidden) return
    focused.current = jump.seq
    row.tabIndex = -1
    row.scrollIntoView?.({ block: 'center' })
    row.focus({ preventScroll: true })
  }, [jump, rows, reveal, pin, isShown])
  return (
    <Card title={node.label} level={3} aside={holds ? <button type="button" className="btn small secondary" onClick={onSubfolder}>+ Unterordner anlegen</button> : undefined}>
      <PathLine path={path} onSelect={onSelect} />
      <div className="row flex-wrap gap-2 mb-2">
        <a className="btn small secondary" href={zipHref({ node: node.id })} download>Als ZIP</a>
        {file && <OpenFileButton target={file} />}
        {node.kind === 'tenancy' && <button type="button" className="btn small secondary" onClick={onPacks}>Mappe für die Abrechnung</button>}
        {record && recordProperty && onOpenRecord && (
          <button type="button" className="btn small secondary" onClick={() => onOpenRecord(recordProperty, record)}>{record.kind === 'damage' ? (node.request ? 'Meldung öffnen' : 'Schaden öffnen') : 'Arbeit öffnen'}</button>
        )}
        {/* Ein eigener Ordner wird bearbeitet wie jeder Eintrag: Name und „Löschen …“ im Fenster (#991) */}
        {node.custom && (
          <button type="button" className="btn small secondary" onClick={onEdit}>✎ Bearbeiten<span className="sr-only">: {node.label}</span></button>
        )}
      </div>
      {origin !== null && record?.kind === 'damage' && (
        <p className="muted text-s mt-0">{node.request
          ? `Diese Meldung betrifft das Mietverhältnis und steht auch unter „${origin}“. Was Sie hier ablegen, liegt bei der Meldung.`
          : `Dieser Schaden betrifft das Mietverhältnis und steht auch unter „${origin}“. Was Sie hier ablegen, liegt beim Schaden.`}</p>
      )}
      {holds && (
        <div data-drop-zone="" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true) } }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); const files = [...e.dataTransfer.files]; if (files.length > 0) onAdd(false, files) }}
          className={`muted text-s p-3 mb-2 rounded-m border border-dashed border-line text-center ${dragOver ? 'outline-2 outline-dashed outline-accent' : ''}`}>
          Dateien hierher ziehen: Sie werden in „{node.label}“ abgelegt.
        </div>
      )}
      {/* Darlehen (#1148): Der Ordner zeigt nur, abgelegt wird am Darlehen */}
      {(node.kind === 'loan' || node.kind === 'loans') && (
        <p className="muted text-s mt-0">{node.refOf !== null ? 'Dieses Darlehen betrifft mehrere Objekte. ' : ''}Jahresauszüge und Verträge legen Sie unter „Stammdaten“, Reiter „Objekt“, beim Darlehen ab.</p>
      )}
      {!holds && node.kind !== 'archivedProperties' && node.kind !== 'loans' && node.entries.length === 0 && (
        <p className="muted m-0">Hier liegt nichts unmittelbar. Wählen Sie einen Ordner darunter, etwa „Haus allgemein“ oder eine Wohnung.</p>
      )}
      {node.kind === 'archivedProperties' && <p className="muted m-0">Hier stehen archivierte Objekte. Ihre Unterlagen bleiben vollständig erhalten.</p>}
      {entries.length > 0 && (
        <>
          {/* #1051: ab zehn Einträgen Chips nach Art; die Köpfe sortieren immer. Gesucht wird oben links über alle Ordner. */}
          <TableTools view={view} noun={ENTRY_NOUN} search={false} sortFew list={{ wait, ...folderSheet(path) }} />
          <div hidden={view.noMatch}>{renderRows(view)}</div>
        </>
      )}
      {entries.length === 0 && holds && (record === null || entriesBelow(node).length === 0) && (
        <p className="muted m-0">
          {record?.kind === 'damage' ? `${node.request ? 'Zu dieser Meldung' : 'Zu diesem Schaden'} liegt noch kein Dokument. Beschreibung, Stand und Arbeiten finden Sie unter „Ausstattung & Wartung“.`
            : record?.kind === 'work' ? 'Zu dieser Arbeit liegt noch kein Dokument. Tag, Handwerker und Rechnung finden Sie unter „Ausstattung & Wartung“.'
              : 'In diesem Ordner liegt noch nichts.'}
        </p>
      )}
    </Card>
  )
}

const ENTRY_NOUN = { one: 'Unterlage', many: 'Unterlagen', none: 'Keine Unterlage' }

function EntryRows({ view, today, busy, docs, highlighted = null, onEdit, onRead, onMove, onOpenItem, onOpenGenerated, onOpenLetter, onAttach }: {
  view: TableView<Hit>
  // Die Zeile eines Sprungs aus der Suche, kurz hervorgehoben (#1060)
  highlighted?: string | null
  today: string
  busy: boolean
  onEdit: (e: ArchiveEntry) => void
  onRead: (e: ArchiveEntry) => void
  onMove: (e: ArchiveEntry) => void
  onOpenItem?: (e: ArchiveEntry) => void
  onOpenLetter: (doc: StoredDocument) => void
  onOpenGenerated?: (target: GeneratedTarget) => void
  onAttach: (e: ArchiveEntry, file: File) => void
  docs: ReadonlyMap<string, StoredDocument>
}) {
  return (
    <Table aria-label="Unterlagen in diesem Ordner" className="stacked">
      <thead>
        <tr>
          <SortHeader view={view} column="serial">Nr.</SortHeader>
          <SortHeader view={view} column="date">Datum</SortHeader>
          <SortHeader view={view} column="kind">Art</SortHeader>
          <SortHeader view={view} column="title">Titel</SortHeader>
          <SortHeader view={view} column="amount" className="num">Betrag</SortHeader>
          <th><span className="sr-only">Aktionen</span></th>
        </tr>
      </thead>
      <tbody>
        {groupedRows(view, 6, ({ entry: e }) => {
          const href = fileHref(e)
          const doc = e.source === 'document' ? docs.get(e.id) : undefined
          const lock = doc ? lockText(doc, today) : null
          const generated = doc ? generatedTarget(doc) : null
          return (
            <tr key={archiveRowKey(e)} data-entry={e.id} {...view.rowProps(archiveRowKey(e), highlighted === e.id ? 'focus-target' : undefined)}>
              <td data-label="Nr.">{e.serial !== null ? formatSerial(e.serial) : '-'}</td>
              <td data-label="Datum">{fmtDate(e.date)}</td>
              <td data-label="Art">{entryKindLabel(e.kind)}{e.permanent && <span className="badge gray ml-1">dauerhaft</span>}</td>
              <td data-label="Titel">
                {href ? <a href={href} target="_blank" rel="noopener">{e.title}</a> : e.title}
                {e.generated && <span className="muted">{' · von Mietfuchs'}</span>}
                {e.retainUntil && !e.locked && <p className="muted m-0 text-s">{`Aufbewahren bis ${fmtDate(e.retainUntil)}`}</p>}
              </td>
              <td data-label="Betrag" className="num">{e.amountCents !== null ? fmtEuro(e.amountCents) : ''}</td>
              <td>
                <span className="row flex-wrap gap-1">
                  {doc && isFiledLetter(doc) && <button type="button" className="btn small secondary" onClick={() => onOpenLetter(doc)}>Brief öffnen<span className="sr-only">{`: ${e.title}`}</span></button>}
                  {generated && onOpenGenerated && <button type="button" className="btn small secondary" onClick={() => onOpenGenerated(generated)}>Druckansicht<span className="sr-only">{`: ${e.title}`}</span></button>}
                  {(generated || (doc && isFiledLetter(doc) && doc.file === null)) && (
                    <label className="btn small ghost">
                      PDF dazulegen …<span className="sr-only">{` an ${e.title}`}</span>
                      <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={busy}
                        onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) onAttach(e, f) }} />
                    </label>
                  )}
                  {doc?.kind === 'notiz' && <button type="button" className="btn small secondary" onClick={() => onRead(e)}>Notiz lesen<span className="sr-only">{`: ${e.title}`}</span></button>}
                  {e.source === 'document' && <button type="button" className="btn small secondary" onClick={() => onEdit(e)}>✎ Bearbeiten<span className="sr-only">{`: ${e.title}`}</span></button>}
                  {e.source === 'upload' && onOpenItem && e.costItemId && <button type="button" className="btn small secondary" onClick={() => onOpenItem(e)}>Position öffnen<span className="sr-only">{`: ${e.title}`}</span></button>}
                  <button type="button" className="btn small ghost" onClick={() => onMove(e)}>Verschieben nach …<span className="sr-only">{` ${e.title}`}</span></button>
                  {/* Gelöscht wird im Fenster „Bearbeiten“ (#991); die Aufbewahrungsfrist bleibt als Auskunft in der Zeile */}
                  {e.source === 'document' && lock && <span><span aria-hidden="true">🔒 </span>{lock}</span>}
                </span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </Table>
  )
}

// Treffer der Suche (5.4): ersetzen die rechte Seite; jede Zeile nennt ihren Platz und springt dorthin.
function HitList({ hits, query, wait, tenancies, onShow }: { hits: Hit[]; query: string; wait: string | null; tenancies: TenancyHit[]; onShow: (nodeId: string) => void }) {
  const groups = useMemo(() => [{ hits, label: 'Treffer' }], [hits])
  return (
    <>
    {tenancies.length > 0 && (
      <Card title={`Mietverhältnisse (${tenancies.length})`}>
        <ul className="list-none m-0 p-0" aria-label="Mietverhältnisse">
          {tenancies.map((t) => (
            <li key={t.nodeId} className="row flex-wrap gap-2 py-2 border-0 border-b border-solid border-line">
              <span className="min-w-0 flex-1">
                <span className="font-strong">{t.label}</span>
                {t.tenantNumber !== null && <span className="muted">{` · Mieternummer ${t.tenantNumber}`}</span>}
                <span className="block muted text-s">{t.path.join(' › ')}</span>
              </span>
              <button type="button" className="btn small secondary" onClick={() => onShow(t.nodeId)}>Ordner zeigen<span className="sr-only">{`: ${t.label}`}</span></button>
            </li>
          ))}
        </ul>
      </Card>
    )}
    <Card title={`Treffer (${hits.length})`}>
      {hits.length === 0
        ? <p className="muted m-0">{tenancies.length > 0 ? 'Keine Unterlagen gefunden.' : 'Nichts gefunden.'} Gesucht wird in Titel, Art, Mieter, Mieternummer, Wohnung, Dateiname, Belegnummer und Betrag.</p>
        : <HitTable id="unterlagen.treffer" groups={groups} onShow={onShow} list={{ title: 'Unterlagen: Treffer der Suche', wait, context: [{ label: 'Gesucht', value: query.trim() }] }} />}
    </Card>
    </>
  )
}

// Sichten nach Jahr und nach Art (5.4, 6): Filter quer über alle Objekte, je mit „Als ZIP“.
function ViewPanel({ wait, tree, input, state, set, onShow }: {
  wait: string | null
  tree: ArchiveNode[]
  input: ArchiveInput | null
  state: UnterlagenState
  set: (p: Partial<UnterlagenState>) => void
  onShow: (nodeId: string) => void
}) {
  const years = yearsOf(tree)
  const kinds = kindsOf(tree)
  const year = years.includes(state.year) ? state.year : years[0] ?? ''
  const kind = state.kind !== '' && kinds.includes(state.kind) ? state.kind : kinds[0] ?? ''
  const view = state.view
  const groups = useMemo((): HitGroup[] => {
    const result = input ? viewEntries(tree, input, { view, year, kind }) : { permanent: [], entries: [] }
    return view === 'year'
      ? [
        ...(result.permanent.length > 0 ? [{ hits: result.permanent, label: `Dauerunterlagen ${year}`, title: `Dauerunterlagen, die ${year} gelten` }] : []),
        { hits: result.entries, label: `Unterlagen ${year}`, title: `Unterlagen aus ${year}` },
      ]
      : [{ hits: result.entries, label: entryKindLabel(kind || 'sonstiges') }]
  }, [tree, input, view, year, kind])
  const zip = state.view === 'year' ? `year:${year}` : `kind:${kind}`
  const empty = state.view === 'year' ? years.length === 0 : kinds.length === 0
  return (
    <Card aria-label="Sicht">
      {empty
        ? <p className="muted m-0">Noch keine Unterlagen. Legen Sie sie in der Ansicht „Ordner“ oben rechts mit „+ Dokument anlegen“ an.</p>
        : (
          <>
            <div className="row flex-wrap gap-2 items-end mb-2">
              {state.view === 'year'
                ? (
                  <Field label="Jahr" width="s">
                    <select value={year} onChange={(e) => set({ year: e.target.value })}>
                      {years.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </Field>
                )
                : (
                  <Field label="Art" width="m">
                    <select value={kind} onChange={(e) => { const k = kinds.find((x) => x === e.target.value); if (k) set({ kind: k }) }}>
                      {kinds.map((k) => <option key={k} value={k}>{entryKindLabel(k)}</option>)}
                    </select>
                  </Field>
                )}
              <a className="btn small secondary" href={zipHref({ view: zip })} download>Als ZIP</a>
            </div>
            <HitTable id={state.view === 'year' ? 'unterlagen.jahr' : 'unterlagen.art'} onShow={onShow} groups={groups}
              list={state.view === 'year' ? { title: 'Unterlagen nach Jahr', wait, context: [{ label: 'Jahr', value: year }], tag: year } : { title: `Unterlagen: ${entryKindLabel(kind || 'sonstiges')}`, wait }} />
          </>
        )}
    </Card>
  )
}

// Einträge quer über die Ordner (Sichten, Treffer der Suche) mit ihrem Platz, der in den Ordner springt. Eine Werkzeugzeile
// für alle Tabellen der Liste (die Sicht „Nach Jahr“ hat zwei: Dauerunterlagen und Unterlagen des Jahres), gemerkt unter
// `id` (#1051 Schritt 3).
type HitGroup = { hits: Hit[]; label: string; title?: string }
function HitTable({ id, groups, list, onShow }: { id: string; groups: HitGroup[]; list: Pick<ListInfo<Hit>, 'title' | 'context' | 'tag' | 'wait'>; onShow: (nodeId: string) => void }) {
  const rows = useMemo(() => groups.flatMap((g) => g.hits), [groups])
  const view = useTableView({ id, rows, spec: archiveTableSpec })
  const ownOf = (g: HitGroup): Hit[] => {
    const members = new Set(g.hits.map((h) => archiveRowKey(h.entry)))
    return view.rows.filter((h) => members.has(archiveRowKey(h.entry)))
  }
  return (
    <>
      {/* Die Suche und die Sichten gehen über alle Objekte; das Blatt heißt auch so. */}
      <TableTools view={view} noun={ENTRY_NOUN} search={false} sortFew list={{ ...list, place: 'Alle Objekte', propertyOf: (h) => h.propertyId, sections: groups.map((g) => ({ title: g.title ?? null, rows: ownOf(g) })) }} />
      {groups.map((g) => {
        const own = ownOf(g)
        const anyShown = own.some((h) => view.isShown(archiveRowKey(h.entry)))
        return (
          <div key={g.label}>
            {g.title && <h3 className="m-0 mt-2">{g.title}</h3>}
            {own.length === 0 && <p className="muted m-0">Keine.</p>}
            {/* Blendet ein Chip die ganze Gruppe aus, steht der Satz unter ihrer Überschrift (Durchsicht Schritt 3, S3);
                passt gar nichts, sagt es die Werkzeugzeile. */}
            {own.length > 0 && !anyShown && !view.noMatch && g.title && <p className="muted m-0">Keine Unterlage passt zum Filter.</p>}
            {own.length > 0 && (
                <div hidden={view.noMatch || !anyShown}>
                  <Table aria-label={g.label} className="stacked">
                    <thead>
                      <tr>
                        <SortHeader view={view} column="serial">Nr.</SortHeader>
                        <SortHeader view={view} column="date">Datum</SortHeader>
                        <SortHeader view={view} column="kind">Art</SortHeader>
                        <SortHeader view={view} column="title">Titel</SortHeader>
                        <SortHeader view={view} column="place">Platz</SortHeader>
                        <SortHeader view={view} column="amount" className="num">Betrag</SortHeader>
                      </tr>
                    </thead>
                    <tbody>
                      {groupedRows(view, 6, (h) => {
                        const href = fileHref(h.entry)
                        const key = archiveRowKey(h.entry)
                        return (
                          <tr key={key} {...view.rowProps(key)}>
                            <td data-label="Nr.">{h.entry.serial !== null ? formatSerial(h.entry.serial) : '-'}</td>
                            <td data-label="Datum">{fmtDate(h.entry.date)}</td>
                            <td data-label="Art">{entryKindLabel(h.entry.kind)}</td>
                            <td data-label="Titel">{href ? <a href={href} target="_blank" rel="noopener">{h.entry.title}</a> : h.entry.title}</td>
                            <td data-label="Platz">
                              <button type="button" className="btn small ghost" onClick={() => onShow(h.nodeId)}>
                                {h.path.join(' › ')}<span className="sr-only">{`, Ordner zeigen: ${h.entry.title}`}</span>
                              </button>
                            </td>
                            <td data-label="Betrag" className="num">{h.entry.amountCents !== null ? fmtEuro(h.entry.amountCents) : ''}</td>
                          </tr>
                        )
                      }, own)}
                    </tbody>
                  </Table>
                </div>
            )}
          </div>
        )
      })}
    </>
  )
}

function FolderNameDrawer({ mode, node, where, onClose, onSaved, onDelete }: {
  mode: 'create' | 'edit'
  node: ArchiveNode | null
  where: string
  onClose: () => void
  onSaved: (selectId: string | null) => void
  // „Löschen …“ im Fuß beim Bearbeiten; wirft bei einer Ablehnung, die dann in der Sammelmeldung steht
  onDelete?: () => Promise<boolean>
}) {
  const [name, setName] = useState(mode === 'edit' ? node?.label ?? '' : '')
  const [error, setError] = useState('')
  const saving = useSaving()
  const errors = useFormError()
  async function submit() {
    const trimmed = name.trim()
    if (trimmed === '') { setError('Bitte geben Sie dem Ordner einen Namen.'); return }
    try {
      if (mode === 'edit' && node) {
        await api(`/api/document-folders/${encodeURIComponent(folderIdOf(node))}`, { method: 'PUT', body: JSON.stringify({ name: trimmed }) })
        onSaved(null)
      } else {
        const created = await api<{ id: string }>('/api/document-folders', { method: 'POST', body: JSON.stringify(folderCreateBody(node, trimmed)) })
        onSaved(createdFolderId(node, created.id))
      }
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <Drawer open title={mode === 'edit' ? 'Ordner bearbeiten' : node ? 'Unterordner anlegen' : 'Ordner anlegen'} onClose={onClose} value={{ name }} busy={saving.busy}
      onSubmit={() => void saving.run(submit)} errors={errors}
      remove={onDelete ? { onRemove: () => void onDelete().catch((e: unknown) => errors.show(errorText(e))) } : undefined}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{mode === 'edit' ? 'Speichern' : 'Anlegen'}</button>}>
      <div className="field-group">
        {mode === 'create' && <p className="m-0"><span className="muted">Neuer Ordner in: </span>{where}</p>}
        <Field label="Name" required error={error || undefined}>
          <input value={name} maxLength={120} onChange={(e) => { setName(e.target.value); setError('') }} />
        </Field>
      </div>
    </Drawer>
  )
}

// „Verschieben nach …“ (5.1): Ändert sich dabei, wozu das Dokument gehört, fragt Mietfuchs nach (409 `subjectChange`).
function MoveDrawer({ entry, targets, onClose, onMoved }: {
  entry: ArchiveEntry
  targets: MoveTarget[]
  onClose: () => void
  onMoved: () => void
}) {
  const [chosen, setChosen] = useState(targets[0]?.id ?? '')
  const [error, setError] = useState('')
  const saving = useSaving()
  const confirm = useConfirm()
  const toast = useToast()
  const url = (confirmed: boolean) => `/api/${entry.source === 'upload' ? 'uploads' : 'documents'}/${encodeURIComponent(entry.id)}/place${confirmed ? '?confirm=1' : ''}`
  async function submit() {
    const target = targets.find((t) => t.id === chosen)
    if (!target) { setError('Bitte wählen Sie das Ziel.'); return }
    const body = JSON.stringify(placeBody(entry, target))
    try {
      await api(url(false), { method: 'PUT', body })
    } catch (e) {
      const change = e instanceof ApiError && e.status === 409 ? (e.data.subjectChange as { from: string; to: string } | undefined) : undefined
      if (!change) { setError(errorText(e)); return }
      const ok = await confirm({
        title: `Nach „${change.to}“ verschieben?`,
        message: `„${entry.title}“ gehört dann zu „${change.to}“ statt zu „${change.from}“. Das gilt auch für die Akte und „Belege für die Steuer“.`,
        confirmLabel: 'Verschieben',
      })
      if (!ok) return
      try {
        await api(url(true), { method: 'PUT', body })
      } catch (again) {
        setError(errorText(again))
        return
      }
    }
    toast('Verschoben.')
    onMoved()
  }
  return (
    <Drawer open title="Verschieben nach …" subtitle={entry.title} onClose={onClose} value={{ chosen }} busy={saving.busy}
      onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy || targets.length === 0} onClick={() => void saving.run(submit)}>Verschieben</button>}>
      <div className="field-group">
        {targets.length === 0
          ? <p className="m-0">{entry.source === 'upload' ? 'Ein Beleg liegt beim Platz seiner Kostenposition oder seines Darlehens. Verschieben lässt er sich nur in einen eigenen Ordner desselben Objekts; legen Sie dort zuerst einen an.' : 'Es gibt keinen anderen Ordner, in den dieses Dokument passt.'}</p>
          : (
            <Field label="Ziel" required error={error || undefined}
              hint={entry.source === 'upload' ? entry.costItemId ? 'Die Kostenposition ändert sich dadurch nicht.' : 'Am Darlehen ändert sich dadurch nichts.' : 'Ein Dokument an einem Gerät, einer Arbeit oder einem Schaden bleibt dort und lässt sich nur in dessen eigene Ordner schieben.'}>
              <select value={chosen} onChange={(e) => { const t = targets.find((x) => x.id === e.target.value); if (t) setChosen(t.id) }}>
                {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </Field>
          )}
      </div>
    </Drawer>
  )
}

// Sicht „Kann weg“ (#802, Entwurf 5.1a): Ordner früherer Mieter, deren Fristen abgelaufen sind (`GET /api/archive/discardable`).
// Listet nur; „Ordner als ZIP herunterladen“ und „Löschen …“ je Ordner. Mietfuchs löscht nichts von selbst.
type Discardable = { tenancyId: string; propertyId: string; propertyName: string; unitName: string; tenantName: string; end: string; from: string; documents: number }
function DiscardPanel({ documents, busy, onDelete }: { documents: readonly StoredDocument[]; busy: boolean; onDelete: (d: Discardable) => void }) {
  const [list, setList] = useState<Discardable[] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const count = documents.length
  useEffect(() => {
    let alive = true
    api<Discardable[]>('/api/archive/discardable').then((l) => { if (alive) setList(Array.isArray(l) ? l : []) }, (e) => { if (alive) setFailed(errorText(e)) })
    return () => { alive = false }
  }, [count])
  return (
    <Card title="Kann weg" level={3}>
      <p className="m-0">{DISCARD_INTRO}</p>
      {failed && <p className="m-0 text-red">{failed}</p>}
      {!failed && list === null && <p className="muted m-0">Wird geprüft …</p>}
      {list !== null && list.length === 0 && <p className="muted m-0">Kein Ordner eines früheren Mieters, dessen Fristen abgelaufen sind. Ordner mit offenem Posten, Sperre, offener Kaution oder einer Abrechnung ohne Versanddatum erscheinen hier nie.</p>}
      {list !== null && list.length > 0 && (
        <Table className="stacked" aria-label="Kann weg">
          <thead>
            <tr><th>Mietverhältnis</th><th>Ausgezogen</th><th>Fristen abgelaufen seit</th><th className="num">Dokumente</th><th><span className="sr-only">Aktion</span></th></tr>
          </thead>
          <tbody>
            {list.map((d) => (
              <tr key={d.tenancyId}>
                <td data-label="Mietverhältnis"><TenantName tenancyId={d.tenancyId} name={d.tenantName} propertyId={d.propertyId} /><div className="muted cell-sub">{d.unitName} · {d.propertyName}</div></td>
                <td data-label="Ausgezogen">{fmtDate(d.end)}</td>
                <td data-label="Fristen abgelaufen seit">{fmtDate(d.from)}</td>
                <td data-label="Dokumente" className="num">{d.documents}</td>
                <td className="actions no-print">
                  <a className="btn small secondary" href={zipHref({ node: `tenancy:${d.tenancyId}` })} download>Ordner als ZIP herunterladen{' '}<span className="sr-only">{d.tenantName}</span></a>{' '}
                  {d.documents > 0 && <button type="button" className="btn small ghost danger-ghost" disabled={busy} onClick={() => onDelete(d)}>Löschen …{' '}<span className="sr-only">{d.tenantName}</span></button>}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  )
}
