// Belege aus Paperless-ngx in den Eingang holen (#1246). Mietfuchs fragt ab, nichts kommt von selbst herein; jeder Beleg
// ist danach eine Kopie wie nach dem Hochladen, mit denselben Prüfungen, und wird nie von selbst ausgewertet.
//
// Ein Lauf auf einmal, im Hintergrund. **Wirft nie nach außen**: Fällt Paperless-ngx aus, steht der Grund in `last` und
// in der Karte der Einstellungen, alles andere läuft weiter. Ob ein Dokument schon bekannt ist, sagt die Liste
// `fetched_documents` (db/fetchedDocuments.ts), nie ein Datum.
import fs from 'node:fs'
import path from 'node:path'
import { isExternalUrl } from './ai/settings.ts'
import { looksLikeBankFile } from './bank/read.ts'
import type { Database } from './db/client.ts'
import { archiveSource, fetchedFrom, fetchedKey, noteTagged, rememberFetched, removedFetched, takeFetched } from './db/fetchedDocuments.ts'
import type { JournalMeta } from './db/journal.ts'
import { isEInvoiceDocument } from './eInvoice/index.ts'
import { newId } from './ids.ts'
import { ArchiveProblem, normalizeAddress, paperlessClient, type ArchiveDocument, type ArchiveTag, type PaperlessClient } from './paperless.ts'
import { RouteProblem } from './requestContext.ts'
import { acceptArchiveToken, archiveConnection, archiveKeyHint, removeArchiveConnection, setArchiveConnection, type ArchiveConnection } from './secrets.ts'
import { BANK_FILE_TEXT, SCRIPT_REFUSAL, UPLOAD_MAX_BYTES, carriesScript, sha256Of, storedNameOf, storedTypeOf } from './uploads.ts'
import { andList } from '../../shared/wording.ts'
import type { DocumentArchiveResult, DocumentArchiveView } from '../../shared/types.ts'

export const FETCH_ROUTE = '/api/document-archive/fetch'
const TITLE_MAX = 100
const TAG_BATCH = 100

export type ArchiveDeps = {
  uploadDir: string
  read: <T>(work: (db: Database) => Promise<T>) => Promise<T>
  // Ein Schreibvorgang mit eigener Angabe für den Verlauf: Der Lauf überlebt die Anfrage, die ihn angestoßen hat.
  write: <T>(work: (db: Database) => Promise<T>, meta: JournalMeta) => Promise<T>
  // Prüfsummen älterer Belege nachtragen, sonst erkennte der Vergleich sie nicht
  completeHashes: () => Promise<void>
  // Warum gerade nichts geschrieben werden darf (Wiederherstellen, Beenden, Umzug), sonst `null`
  blocked: () => string | null
}

// So viele Dokumente hintereinander dürfen scheitern, dann liegt es nicht mehr am einzelnen.
const FAILURES_MAX = 3
const NAMED_FAILURES = 5

const EXTENSIONS: Readonly<Record<string, string>> = {
  'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/tiff': '.tif',
  'image/heic': '.heic', 'image/heif': '.heif', 'image/svg+xml': '.svg', 'application/xml': '.xml', 'text/xml': '.xml', 'text/html': '.html',
}

// Der Name des Belegs: der Titel aus Paperless-ngx (danach sucht der Nutzer) mit der Endung der Datei.
export function receiptNameOf(title: string, mimeType: string, originalName: string): string {
  const own = path.extname(originalName).toLowerCase()
  // Eine beliebig lange Endung ergäbe einen Dateinamen, den der Datenträger ablehnt
  const extension = EXTENSIONS[mimeType] ?? (/^\.[a-z0-9]{1,10}$/.test(own) ? own : '')
  const clean = title.normalize('NFC').replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim()
  const stem = extension && clean.toLowerCase().endsWith(extension) ? clean.slice(0, -extension.length) : clean
  return `${[...stem].slice(0, TITLE_MAX).join('').trim() || 'Dokument'}${extension}`
}

// Dieselben Prüfungen wie beim Hochladen (index.ts: `fileFilter`, `refuseBankFile`, `checkXmlReceipt`)
export function receiptRefusal(name: string, mimeType: string, content: Buffer): string | null {
  if (content.length === 0) return 'Die Datei ist leer.'
  if (looksLikeBankFile(content, name)) return BANK_FILE_TEXT
  if (carriesScript(name, mimeType, { eInvoiceXml: true })) return SCRIPT_REFUSAL
  return path.extname(name).toLowerCase() === '.xml' && !isEInvoiceDocument(content) ? SCRIPT_REFUSAL : null
}

const idOf = (value: unknown): number | null => (Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : null)
const NOT_CONNECTED = 'Mietfuchs ist nicht mit Paperless-ngx verbunden. Das richten Sie in den Einstellungen im Reiter „Daten & Sicherung“ ein.'
const NO_TAG = 'Wählen Sie zuerst das Schlagwort, dessen Dokumente Mietfuchs holen soll.'
const tagGone = (name: string): string => `Das Schlagwort „${name}“ gibt es in Paperless-ngx nicht mehr, oder der Benutzer, zu dem der Schlüssel gehört, darf es nicht sehen. Geben Sie es dort für ihn frei, oder wählen Sie ein anderes.`

type Run = { auto: boolean, done: number, total: number | null, abort: AbortController, result: DocumentArchiveResult }

const RUN_CANCELLED = 'Das Abholen wurde abgebrochen. Schon geholte Belege liegen im Eingang.'
const stopped = (message: string): ArchiveProblem => new ArchiveProblem(message, 'stopped')
// Fehler des Datenträgers, die jedes weitere Dokument genauso träfen
const DISK_CODES = new Set(['ENOSPC', 'EDQUOT', 'EROFS', 'EACCES', 'EPERM', 'ENOENT'])

export function documentArchive(deps: ArchiveDeps) {
  let run: Run | null = null
  let last: DocumentArchiveResult | null = null
  let logged = ''

  const connected = (): ArchiveConnection => {
    const connection = archiveConnection()
    if (!connection) throw new RouteProblem(409, NOT_CONNECTED)
    return connection
  }
  // Zuletzt gescheiterte Dokumente kommen beim nächsten Mal zuletzt dran, sonst sperrten drei kaputte alle folgenden.
  const failedBefore = new Set<string>()
  // Löst einen laufenden Lauf ab; warum, steht danach als sein Ergebnis in der Karte.
  const stop = (reason: string): void => {
    if (!run) return
    run.abort.abort(stopped(reason))
    last = Object.assign(run.result, { at: new Date().toISOString(), error: reason })
    run = null
  }

  async function view(): Promise<DocumentArchiveView> {
    const c = archiveConnection()
    if (!c) return { connected: false }
    const source = archiveSource(c.url)
    const removed = await deps.read((db) => removedFetched(db, source)).then((rows) => rows.length, () => 0)
    const refused = await deps.read((db) => fetchedFrom(db, source)).then((rows) => rows.filter((r) => r.outcome === 'refused' && r.tagged).map((r) => ({ title: r.title, reason: r.note ?? '' })), () => [])
    return {
      connected: true, url: c.url, keyHint: archiveKeyHint(c), unencrypted: c.url.startsWith('http:') && isExternalUrl(c.url),
      tagId: c.tagId, tagName: c.tagName, doneTagId: c.doneTagId, doneTagName: c.doneTagName, autoFetch: c.autoFetch,
      running: run ? { auto: run.auto, done: run.done, total: run.total } : null, last, removed, refused,
    }
  }

  // Erst prüfen, dann speichern: Was in den Einstellungen steht, hat einmal funktioniert.
  async function connect(url: unknown, token: unknown): Promise<void> {
    const address = normalizeAddress(url)
    const before = archiveConnection()
    // Ohne neuen Schlüssel gilt der gespeicherte, aber nie für eine andere Adresse.
    const keep = before !== null && before.url === address && (token === undefined || token === '')
    if (before && !keep && before.url !== address && (token === undefined || token === '')) throw new RouteProblem(400, 'Zu einer anderen Adresse gehört ein eigener Schlüssel. Bitte tragen Sie ihn ein.')
    const key = keep ? before.token : acceptArchiveToken(token)
    await paperlessClient(address, key).check()
    if (before?.url !== address) last = null
    if (before?.url !== address || before.token !== key) stop('Das Abholen wurde abgebrochen, weil sich die Verbindung geändert hat. Schon geholte Belege liegen im Eingang.')
    setArchiveConnection(before && before.url === address
      ? { ...before, token: key }
      : { url: address, token: key, tagId: null, tagName: '', doneTagId: null, doneTagName: '', autoFetch: false })
  }

  function disconnect(): void {
    stop(RUN_CANCELLED)
    last = null
    removeArchiveConnection()
  }

  const tags = async (): Promise<ArchiveTag[]> => {
    const c = connected()
    return paperlessClient(c.url, c.token).tags()
  }

  // Die Namen kommen von dort, nicht aus der Anfrage: So steht fest, dass es die Schlagworte gibt.
  async function choose(body: { tagId?: unknown, doneTagId?: unknown, autoFetch?: unknown }): Promise<void> {
    const c = connected()
    const tagId = idOf(body.tagId)
    if (tagId === null) throw new RouteProblem(400, NO_TAG)
    const doneTagId = body.doneTagId === undefined || body.doneTagId === null ? null : idOf(body.doneTagId)
    if (doneTagId === null && body.doneTagId !== undefined && body.doneTagId !== null) throw new RouteProblem(400, 'Dieses Schlagwort gibt es nicht.')
    if (doneTagId === tagId) throw new RouteProblem(400, 'Zum Holen und zum Markieren braucht es zwei verschiedene Schlagworte.')
    const client = paperlessClient(c.url, c.token)
    const nameOf = async (id: number): Promise<string> => {
      // Schon gewählt: So lässt sich das regelmäßige Holen auch abschalten, wenn dort gerade niemand antwortet.
      if (id === c.tagId) return c.tagName
      if (id === c.doneTagId) return c.doneTagName
      const name = await client.tagName(id)
      if (name === null) throw new RouteProblem(400, 'Dieses Schlagwort gibt es in Paperless-ngx nicht mehr. Bitte laden Sie die Seite neu.')
      return name
    }
    const tagName = await nameOf(tagId)
    const doneTagName = doneTagId === null ? '' : await nameOf(doneTagId)
    // Inzwischen getrennt oder neu verbunden: nicht darüberschreiben
    const now = connected()
    if (now.url !== c.url || now.token !== c.token) throw new RouteProblem(409, 'Die Verbindung wurde inzwischen geändert. Bitte laden Sie die Seite neu.')
    if (now.tagId !== tagId) stop('Das Abholen wurde abgebrochen, weil Sie ein anderes Schlagwort gewählt haben. Schon geholte Belege liegen im Eingang.')
    setArchiveConnection({ ...now, tagId, tagName, doneTagId, doneTagName, autoFetch: body.autoFetch === true })
  }

  async function listed(client: PaperlessClient, c: ArchiveConnection): Promise<ArchiveDocument[]> {
    if (c.tagId === null) throw new RouteProblem(409, NO_TAG)
    const name = await client.tagName(c.tagId)
    if (name === null) throw new ArchiveProblem(tagGone(c.tagName))
    rename(c, { tagName: name })
    return client.documents(c.tagId)
  }
  // Dort umbenannt: Die Karte und jede Meldung nennen den Namen von heute.
  function rename(c: ArchiveConnection, names: { tagName?: string, doneTagName?: string }): void {
    const now = archiveConnection()
    if (!now || now.url !== c.url || now.token !== c.token) return
    const next = { ...now }
    if (names.tagName !== undefined && now.tagId === c.tagId) next.tagName = names.tagName
    if (names.doneTagName !== undefined && now.doneTagId === c.doneTagId) next.doneTagName = names.doneTagName
    if (next.tagName !== now.tagName || next.doneTagName !== now.doneTagName) setArchiveConnection(next)
  }
  const keyOf = (d: ArchiveDocument): string => fetchedKey({ documentId: d.id, added: d.added })

  // Was der nächste Lauf holte: Unbekanntes und auf Wunsch hier Gelöschtes
  async function freshOf(docs: readonly ArchiveDocument[], source: string, again: boolean): Promise<{ fresh: ArchiveDocument[], removed: Set<string> }> {
    const known = new Set((await deps.read((db) => fetchedFrom(db, source))).map(fetchedKey))
    const removed = again ? new Set((await deps.read((db) => removedFetched(db, source))).map(fetchedKey)) : new Set<string>()
    return { fresh: docs.filter((d) => !known.has(keyOf(d)) || removed.has(keyOf(d))), removed }
  }

  // Wie viele Dokumente der nächste Lauf holte, für die Rückfrage vor einem großen Stapel
  async function waiting(again: boolean): Promise<number> {
    const c = connected()
    const docs = await listed(paperlessClient(c.url, c.token), c)
    return (await freshOf(docs, archiveSource(c.url), again)).fresh.length
  }

  // `true`: gestartet. Läuft schon einer, bleibt es bei dem.
  function start({ auto = false, again = false } = {}): boolean {
    const c = connected()
    if (c.tagId === null) throw new RouteProblem(409, NO_TAG)
    const reason = deps.blocked()
    if (reason) throw new RouteProblem(503, reason)
    if (run) return false
    const own: Run = { auto, done: 0, total: null, abort: new AbortController(), result: { at: '', auto, taken: 0, matched: 0, deleted: 0, refused: [], notes: [], error: null } }
    run = own
    void fetchAll(c, own, again).then((result) => {
      // Abgelöst (Verbindung geändert oder getrennt): Das Ergebnis gehört zu nichts mehr, was in der Karte steht.
      if (run !== own) return
      run = null
      last = result
      const error = result.error ?? ''
      if (error && error !== logged) console.warn(`Paperless-ngx: ${error}`)
      logged = error
    })
    return true
  }

  function cancel(): void {
    run?.abort.abort(stopped(RUN_CANCELLED))
  }

  async function fetchAll(c: ArchiveConnection, own: Run, again: boolean): Promise<DocumentArchiveResult> {
    const { result } = own
    const source = archiveSource(c.url)
    const { signal } = own.abort
    const meta: JournalMeta = {
      method: 'POST', route: FETCH_ROUTE, description: `Belege aus Paperless-ngx geholt${own.auto ? ' (automatisch)' : ''}`,
      subjectTable: null, scope: own, requestId: newId(),
    }
    const mayGoOn = (): void => {
      if (signal.aborted) throw signal.reason
      const reason = deps.blocked()
      if (reason) throw stopped(reason)
    }
    const failed: string[] = []
    try {
      const client = paperlessClient(c.url, c.token, signal)
      const docs = await listed(client, c)
      await deps.completeHashes()
      mayGoOn()
      await deps.write((db) => noteTagged(db, source, new Set(docs.map(keyOf))), meta)
      const { fresh, removed } = await freshOf(docs, source, again)
      const order = [...fresh.filter((d) => !failedBefore.has(keyOf(d))), ...fresh.filter((d) => failedBefore.has(keyOf(d)))]
      own.total = fresh.length
      let forbidden = 0
      let inARow = 0
      for (const doc of order) {
        mayGoOn()
        let outcome: Outcome
        try {
          outcome = await take(client, source, doc, meta, removed.has(keyOf(doc)), mayGoOn)
          failedBefore.delete(keyOf(doc))
          inARow = 0
        } catch (err) {
          if (!await onlyThisOne(client, err)) throw err
          failed.push(doc.title)
          failedBefore.add(keyOf(doc))
          if (++inARow === FAILURES_MAX) throw new ArchiveProblem(`Drei Dokumente hintereinander ließen sich nicht laden, deshalb hat Mietfuchs aufgehört. ${failureText(err)}`)
          own.done++
          continue
        }
        if (outcome === 'taken' || outcome === 'matched' || outcome === 'deleted') result[outcome]++
        else if (outcome === 'forbidden') forbidden++
        else if (outcome !== 'gone') result.refused.push({ title: doc.title, reason: outcome.refused })
        own.done++
      }
      if (forbidden > 0) result.notes.push(`${forbidden === 1 ? 'Ein Dokument ließ' : `${forbidden} Dokumente ließen`} sich nicht laden, weil der Benutzer, zu dem der Schlüssel gehört, sie dort nicht ansehen darf.`)
      mayGoOn()
      // Die Auswahl von jetzt: Sie kann sich während des Laufs geändert haben, die Verbindung nicht (`stop`)
      const note = await markDone(client, archiveConnection() ?? c, docs)
      if (note) result.notes.push(note)
    } catch (err) {
      // Ein eigener Abbruch nennt seinen Grund, gleich an welcher Stelle er ankam
      result.error = failureText(signal.aborted ? signal.reason : err)
    }
    if (failed.length > 0) {
      const named = andList(failed.slice(0, NAMED_FAILURES).map((t) => `„${t}“`).concat(failed.length > NAMED_FAILURES ? [`${failed.length - NAMED_FAILURES} weitere`] : []))
      result.notes.push(`${named} ${failed.length === 1 ? 'ließ' : 'ließen'} sich nicht laden. Mietfuchs versucht es beim nächsten Holen noch einmal.`)
    }
    result.at = new Date().toISOString()
    return result
  }

  // Fehler der Datenbank tragen Werte aus der Abfrage; nach außen geht nur, was für den Nutzer geschrieben ist.
  function failureText(err: unknown): string {
    if (err instanceof RouteProblem) return err.message
    const code = (err as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOSPC') return 'Auf dem Datenträger ist kein Platz mehr. Schaffen Sie Platz und holen Sie die Belege dann noch einmal.'
    console.error('Paperless-ngx: Der Lauf ist abgebrochen.', err)
    return 'Das Abholen ist an einem Fehler in Mietfuchs abgebrochen. Schon geholte Belege liegen im Eingang; die übrigen kommen beim nächsten Mal.'
  }

  // Liegt es an diesem einen Dokument? Dann geht es mit dem nächsten weiter. Bricht die Verbindung dabei ab, entscheidet
  // eine kurze Nachfrage, ob Paperless-ngx überhaupt noch antwortet.
  async function onlyThisOne(client: PaperlessClient, err: unknown): Promise<boolean> {
    if (!(err instanceof ArchiveProblem)) {
      if (DISK_CODES.has((err as NodeJS.ErrnoException | null)?.code ?? '')) return false
      console.error('Paperless-ngx: Ein Dokument ließ sich nicht übernehmen.', err)
      return true
    }
    if (err.kind === 'stopped' || err.kind === 'unauthorized') return false
    return err.kind !== 'unreachable' || client.check().then(() => true, () => false)
  }

  type Outcome = 'taken' | 'matched' | 'deleted' | 'gone' | 'forbidden' | { refused: string }

  async function take(client: PaperlessClient, source: string, doc: ArchiveDocument, meta: JournalMeta, again: boolean, mayGoOn: () => void): Promise<Outcome> {
    const key = { source, documentId: doc.id, added: doc.added, title: doc.title }
    // Abgelehntes steht in der Liste, sonst käme es bei jedem Lauf wieder
    const refuse = async (reason: string, sha256 = ''): Promise<Outcome> => {
      await deps.write((db) => rememberFetched(db, { ...key, upload: null, sha256, fetchedAt: new Date().toISOString(), outcome: 'refused', note: reason, tagged: true }), meta)
      return { refused: reason }
    }
    let file: { content: Buffer, mimeType: string }
    try {
      file = await client.download(doc, UPLOAD_MAX_BYTES)
    } catch (err) {
      if (!(err instanceof ArchiveProblem)) throw err
      if (err.kind === 'tooLarge') return refuse('Die Datei ist größer als 25 MB.')
      if (err.kind === 'missing') return 'gone'
      if (err.kind === 'forbidden') return 'forbidden'
      throw err
    }
    mayGoOn()
    const name = receiptNameOf(doc.title, file.mimeType, doc.originalName)
    const sha256 = sha256Of(file.content)
    const refusal = receiptRefusal(name, file.mimeType, file.content)
    if (refusal) return refuse(refusal, sha256)

    const stored = writeNew(deps.uploadDir, name, file.content)
    let outcome: 'taken' | 'matched' | 'deleted' | null = null
    try {
      outcome = await deps.write((db) => takeFetched(db, key, {
        file: stored.name, originalName: name, mimeType: storedTypeOf(stored.name, file.mimeType), size: file.content.length, sha256, uploadedAt: new Date(stored.stamp).toISOString(),
      }, again), meta)
      return outcome
    } finally {
      // Schon vorhanden oder nicht gespeichert: keine Datei ohne Zeile zurücklassen
      if (outcome !== 'taken') fs.rmSync(path.join(deps.uploadDir, stored.name), { force: true })
    }
  }

  // Auf Wunsch „übernommen“ setzen: an allem, was hier bekannt ist und es noch nicht trägt, auch aus früheren Läufen.
  // Scheitert es, ist das nur ein Hinweis, die Belege sind da.
  async function markDone(client: PaperlessClient, c: ArchiveConnection, docs: readonly ArchiveDocument[]): Promise<string | null> {
    const doneTag = c.doneTagId
    if (doneTag === null) return null
    const here = new Set((await deps.read((db) => fetchedFrom(db, archiveSource(c.url)))).filter((r) => r.outcome !== 'refused').map(fetchedKey))
    const open = docs.filter((d) => here.has(keyOf(d)) && !d.tags.includes(doneTag))
    const ids = open.filter((d) => d.mayChange).map((d) => d.id)
    try {
      if (ids.length > 0) {
        const name = await client.tagName(doneTag)
        if (name === null) return tagGone(c.doneTagName)
        rename(c, { doneTagName: name })
      }
      for (let i = 0; i < ids.length; i += TAG_BATCH) await client.addTag(doneTag, ids.slice(i, i + TAG_BATCH))
    } catch (err) {
      if (err instanceof ArchiveProblem) return `Das Schlagwort „${c.doneTagName}“ ließ sich nicht setzen. ${err.message}`
      throw err
    }
    const locked = open.length - ids.length
    return locked > 0 ? `An ${locked === 1 ? 'einem Dokument' : `${locked} Dokumenten`} fehlt dem Benutzer des Schlüssels das Recht, „${c.doneTagName}“ zu setzen.` : null
  }

  // Der regelmäßige Lauf; nur, wenn eingeschaltet
  function tick(): void {
    const c = archiveConnection()
    if (c?.autoFetch && c.tagId !== null && !run && deps.blocked() === null) start({ auto: true })
  }

  return { view, connect, disconnect, tags, choose, waiting, start, cancel, tick }
}

// Schreibt nie über eine vorhandene Datei: Bei gleichem Namen in derselben Millisekunde rückt der Zeitstempel weiter.
function writeNew(dir: string, originalName: string, content: Buffer): { name: string, stamp: number } {
  for (let stamp = Date.now(); ; stamp++) {
    const name = storedNameOf(originalName, stamp)
    try {
      fs.writeFileSync(path.join(dir, name), content, { flag: 'wx' })
      return { name, stamp }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
}
