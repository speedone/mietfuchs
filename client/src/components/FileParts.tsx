// Bausteine der Akten von Wohnung und Objekt (#1168): Abschnitt, Liste mit „Öffnen“ je Zeile und die Dokumente. Lange Listen
// zeigen zuerst einige Zeilen, wie der Verlauf in der Akte des Mieters.
import { useCallback, useId, useState, type ReactNode } from 'react'
import { api, fmtDate } from '../api'
import type { SubjectOption } from '../documentForm'
import { withProperty } from '../property'
import { FILE_ELSEWHERE, type FileJump, type FileOpenItem } from '../tenancyFile'
import { TenantName } from '../tenancyFileContext'
import type { PlaceEvent, PlaceLine, TenancyOpen } from '../placeFile'
import type { StoredDocument } from '../../../shared/types.ts'
import { isFresh, useLoad } from '../useLoad'
import { CardHeader } from './Card'
import DisclosureButton from './DisclosureButton'
import DocumentDrawer from './DocumentDrawer'
import DocumentList from './DocumentList'
import LoadGate from './LoadGate'

export const FILE_ROWS_SHOWN = 8

export function FileSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="field-group">
      <CardHeader level={3} title={title} aside={aside} />
      {children}
    </section>
  )
}

export function FileFacts({ facts }: { facts: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {facts.map((f) => (
        <div key={f.label}>
          <dt className="text-xs text-muted">{f.label}</dt>
          <dd className="m-0 wrap-anywhere">{f.value}</dd>
        </div>
      ))}
    </dl>
  )
}

// `spoken`: was „Öffnen“ öffnet, für den Vorleser
export type FileRow = { key: string; date?: string; content: ReactNode; spoken: string; jump: FileJump | null }
export function FileRows({ rows, onJump, many }: { rows: readonly FileRow[]; onJump: (jump: FileJump) => void; many: string }) {
  const [whole, setWhole] = useState(false)
  const id = useId()
  return (
    <>
      <ul id={id} className="flex list-none flex-col gap-2 p-0">
        {(whole ? rows : rows.slice(0, FILE_ROWS_SHOWN)).map((r) => (
          <li key={r.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {r.date !== undefined && <span className="muted nowrap w-24">{r.date}</span>}
            <span className="min-w-0 flex-1 basis-48 wrap-anywhere">{r.content}</span>
            {r.jump && <button type="button" className="btn small ghost" onClick={() => { if (r.jump) onJump(r.jump) }}>Öffnen<span className="sr-only">{`: ${r.spoken}`}</span></button>}
          </li>
        ))}
      </ul>
      {rows.length > FILE_ROWS_SHOWN && (
        <div><DisclosureButton open={whole} controls={id} className="btn small ghost" closedLabel={`Alle ${rows.length} ${many} zeigen`} openLabel="Weniger zeigen" onToggle={() => setWhole(!whole)} /></div>
      )}
    </>
  )
}

const Tone = ({ item }: { item: Pick<FileOpenItem, 'tone' | 'text'> }) => <span className={item.tone === 'red' ? 'text-red' : undefined}>{item.text}</span>
// Je Eintrag eine Zeile mit dem Mieter davor, dazu die Einheit, wo sie nicht die der Akte ist
export const tenancyOpenRows = (list: readonly TenancyOpen[], propertyId: string, unitName?: (unitId: string) => string): FileRow[] => list.flatMap((t) => t.items.map((o) => ({
  key: `${t.tenancyId}:${o.key}`, spoken: `${t.name}, ${o.title}`, jump: o.jump,
  content: <><TenantName tenancyId={t.tenancyId} name={t.name} propertyId={propertyId} />{unitName && unitName(t.unitId) !== '' ? ` (${unitName(t.unitId)})` : ''}, {o.title}: <Tone item={o} /></>,
})))
export const lineRow = (l: PlaceLine): FileRow => ({ key: l.key, spoken: l.text, jump: l.jump, content: <>{l.text}{l.note !== null && <span className="muted">{` · ${l.note}`}</span>}</> })
export const eventRow = (e: PlaceEvent, propertyId: string): FileRow => ({
  key: e.key, date: fmtDate(e.date), jump: e.jump, spoken: `${e.text} vom ${fmtDate(e.date)}`,
  content: <>{e.text}{e.person && <>: <TenantName tenancyId={e.person.tenancyId} name={e.person.name} propertyId={propertyId} /></>}</>,
})
export const openRow = (o: FileOpenItem): FileRow => ({ key: o.key, spoken: o.title, jump: o.jump, content: <><strong>{o.title}</strong>: <Tone item={o} /></> })

// „Was ist offen?“ von Wohnung und Objekt: zuerst die Vorbehalte, dann die Zeilen; `money` lädt und scheitert für sich
export function FileOpenSection({ today, money, notes, rows, empty, onJump }: {
  today: string
  money: Pick<ReturnType<typeof useLoad>, 'state' | 'retry'>
  notes: readonly string[]
  rows: readonly FileRow[]
  empty: string
  onJump: (jump: FileJump) => void
}) {
  return (
    <FileSection title="Was ist offen?" aside={<span className="muted">{`Stand heute, ${fmtDate(today)}`}</span>}>
      <LoadGate state={money.state} retry={money.retry} what="die offenen Posten">
        <div className="stack">
          {notes.map((n) => <p key={n} className="muted">{n}</p>)}
          {rows.length === 0 ? <p>{empty} <span className="muted">{FILE_ELSEWHERE}</span></p> : <FileRows rows={rows} onJump={onJump} many="Einträge" />}
        </div>
      </LoadGate>
    </FileSection>
  )
}

// Die Dokumente eines Orts. `path`: die Abfrage, `keep`: welche davon hierher gehören
export function FileDocuments({ propertyId, path, keep, subjects, subject, today, label, empty, note, adding, onAdding }: {
  propertyId: string
  path: string
  keep?: (doc: StoredDocument) => boolean
  subjects: readonly SubjectOption[]
  subject: string
  today: string
  label: string
  empty: string
  note?: string
  // Das Fenster hält, ob ein Dokument angelegt wird: Es ist sein einziger Stand (`value`)
  adding: boolean
  onAdding: (adding: boolean) => void
}) {
  const [all, setAll] = useState<StoredDocument[]>([])
  const load = useCallback(async (signal: AbortSignal) => {
    const list = await api<StoredDocument[]>(withProperty(path, propertyId), { signal })
    if (!signal.aborted) setAll(list)
  }, [path, propertyId])
  const { state, retry, reload } = useLoad(load)
  const docs = keep ? all.filter(keep) : all
  return (
    <section aria-label="Dokumente" className="field-group">
      <CardHeader level={3} title={isFresh(state) ? `Dokumente (${docs.length})` : 'Dokumente'} aside={<button type="button" className="btn small secondary" onClick={() => onAdding(true)}>+ Dokument anlegen</button>} />
      {note !== undefined && <p className="muted">{note}</p>}
      <LoadGate state={state} retry={retry} what="die Dokumente">
        {docs.length === 0 ? <p className="muted">{empty}</p>
          : <DocumentList docs={docs} today={today} propertyId={propertyId} subjects={subjects} onChanged={() => void reload()} label={label} />}
      </LoadGate>
      {adding && <DocumentDrawer propertyId={propertyId} subjects={subjects} subject={subject} onClose={() => onAdding(false)} onSaved={() => { onAdding(false); void reload() }} />}
    </section>
  )
}
