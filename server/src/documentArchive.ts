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
import { fetchedKey, fetchedRows, rememberFetched, removedFetched, takeFetched, type FetchedDocument } from './db/fetchedDocuments.ts'
import type { JournalMeta } from './db/journal.ts'
import { isEInvoiceDocument } from './eInvoice/index.ts'
import { newId } from './ids.ts'
import { ArchiveProblem, normalizeAddress, paperlessClient, type ArchiveDocument, type ArchiveTag, type PaperlessClient } from './paperless.ts'
import { RouteProblem } from './requestContext.ts'
import { acceptArchiveToken, archiveConnection, archiveKeyHint, removeArchiveConnection, setArchiveConnection, type ArchiveConnection } from './secrets.ts'
import { BANK_FILE_TEXT, SCRIPT_REFUSAL, UPLOAD_MAX_BYTES, carriesScript, sha256Of, storedNameOf, storedTypeOf } from './uploads.ts'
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

const EXTENSIONS: Readonly<Record<string, string>> = {
  'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/tiff': '.tif',
  'image/heic': '.heic', 'image/heif': '.heif', 'image/svg+xml': '.svg', 'application/xml': '.xml', 'text/xml': '.xml', 'text/html': '.html',
}

// Der Name des Belegs: der Titel aus Paperless-ngx (danach sucht der Nutzer) mit der Endung der Datei.
export function receiptNameOf(title: string, mimeType: string, originalName: string): string {
  const extension = EXTENSIONS[mimeType] ?? path.extname(originalName).toLowerCase()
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
const tagGone = (name: string): string => `Das Schlagwort „${name}“ gibt es in Paperless-ngx nicht mehr. Bitte wählen Sie ein anderes.`

type Run = { auto: boolean, done: number, total: number | null, abort: AbortController }

export function documentArchive(deps: ArchiveDeps) {
  let run: Run | null = null
  let last: DocumentArchiveResult | null = null
  let logged = ''

  const connected = (): ArchiveConnection => {
    const connection = archiveConnection()
    if (!connection) throw new RouteProblem(409, NOT_CONNECTED)
    return connection
  }
  const stop = (): void => {
    run?.abort.abort()
    run = null
  }

  async function view(): Promise<DocumentArchiveView> {
    const c = archiveConnection()
    if (!c) return { connected: false }
    const removed = await deps.read(removedFetched).then((rows) => rows.length, () => 0)
    return {
      connected: true, url: c.url, keyHint: archiveKeyHint(c), unencrypted: c.url.startsWith('http:') && isExternalUrl(c.url),
      tagId: c.tagId, tagName: c.tagName, doneTagId: c.doneTagId, doneTagName: c.doneTagName, autoFetch: c.autoFetch,
      running: run ? { auto: run.auto, done: run.done, total: run.total } : null, last, removed,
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
    stop()
    if (before?.url !== address) last = null
    setArchiveConnection(before && before.url === address
      ? { ...before, token: key }
      : { url: address, token: key, tagId: null, tagName: '', doneTagId: null, doneTagName: '', autoFetch: false })
  }

  function disconnect(): void {
    stop()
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
      const name = await client.tagName(id)
      if (name === null) throw new RouteProblem(400, 'Dieses Schlagwort gibt es in Paperless-ngx nicht mehr. Bitte laden Sie die Seite neu.')
      return name
    }
    const tagName = await nameOf(tagId)
    const doneTagName = doneTagId === null ? '' : await nameOf(doneTagId)
    // Inzwischen getrennt oder neu verbunden: nicht darüberschreiben
    const now = connected()
    if (now.url !== c.url || now.token !== c.token) throw new RouteProblem(409, 'Die Verbindung wurde inzwischen geändert. Bitte laden Sie die Seite neu.')
    stop()
    setArchiveConnection({ ...now, tagId, tagName, doneTagId, doneTagName, autoFetch: body.autoFetch === true })
  }

  async function listed(client: PaperlessClient, c: ArchiveConnection): Promise<ArchiveDocument[]> {
    if (c.tagId === null) throw new RouteProblem(409, NO_TAG)
    if (await client.tagName(c.tagId) === null) throw new ArchiveProblem(tagGone(c.tagName))
    return client.documents(c.tagId)
  }
  const keyOf = (d: ArchiveDocument): string => fetchedKey({ documentId: d.id, added: d.added })

  // Wie viele Dokumente der nächste Lauf holte, für die Rückfrage vor einem großen Stapel
  async function waiting(again: boolean): Promise<number> {
    const c = connected()
    const docs = await listed(paperlessClient(c.url, c.token), c)
    const known = new Set((await deps.read(fetchedRows)).map(fetchedKey))
    const removed = again ? new Set((await deps.read(removedFetched)).map(fetchedKey)) : new Set<string>()
    return docs.filter((d) => !known.has(keyOf(d)) || removed.has(keyOf(d))).length
  }

  // `true`: gestartet. Läuft schon einer, bleibt es bei dem.
  function start({ auto = false, again = false } = {}): boolean {
    const c = connected()
    if (c.tagId === null) throw new RouteProblem(409, NO_TAG)
    const reason = deps.blocked()
    if (reason) throw new RouteProblem(503, reason)
    if (run) return false
    const own: Run = { auto, done: 0, total: null, abort: new AbortController() }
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
    run?.abort.abort()
  }

  async function fetchAll(c: ArchiveConnection, own: Run, again: boolean): Promise<DocumentArchiveResult> {
    const result: DocumentArchiveResult = { at: '', auto: own.auto, taken: 0, matched: 0, refused: [], notes: [], error: null }
    const { signal } = own.abort
    const meta: JournalMeta = {
      method: 'POST', route: FETCH_ROUTE, description: `Belege aus Paperless-ngx geholt${own.auto ? ' (automatisch)' : ''}`,
      subjectTable: null, scope: own, requestId: newId(),
    }
    const mayGoOn = (): void => {
      if (signal.aborted) throw new ArchiveProblem('Das Abholen wurde abgebrochen. Schon geholte Belege liegen im Eingang.')
      const reason = deps.blocked()
      if (reason) throw new ArchiveProblem(reason)
    }
    try {
      const client = paperlessClient(c.url, c.token, signal)
      const docs = await listed(client, c)
      await deps.completeHashes()
      const known = new Set((await deps.read(fetchedRows)).map(fetchedKey))
      const removed = again ? new Set((await deps.read(removedFetched)).map(fetchedKey)) : new Set<string>()
      const fresh = docs.filter((d) => !known.has(keyOf(d)) || removed.has(keyOf(d)))
      own.total = fresh.length
      let forbidden = 0
      for (const doc of fresh) {
        mayGoOn()
        const outcome = await take(client, doc, meta, removed.has(keyOf(doc)), mayGoOn)
        if (outcome === 'taken' || outcome === 'matched') result[outcome]++
        else if (outcome === 'forbidden') forbidden++
        else if (outcome !== 'gone') result.refused.push({ title: doc.title, reason: outcome.refused })
        own.done++
      }
      if (forbidden > 0) result.notes.push(`${forbidden === 1 ? 'Ein Dokument ließ' : `${forbidden} Dokumente ließen`} sich nicht laden, weil dem Benutzer des Schlüssels dort das Recht fehlt.`)
      if (c.doneTagId !== null) {
        mayGoOn()
        const note = await markDone(client, c, docs)
        if (note) result.notes.push(note)
      }
    } catch (err) {
      result.error = failureText(err)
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

  type Outcome = 'taken' | 'matched' | 'gone' | 'forbidden' | { refused: string }

  async function take(client: PaperlessClient, doc: ArchiveDocument, meta: JournalMeta, again: boolean, mayGoOn: () => void): Promise<Outcome> {
    const key = { documentId: doc.id, added: doc.added, title: doc.title }
    // Abgelehntes steht in der Liste, sonst käme es bei jedem Lauf wieder
    const refuse = async (reason: string, sha256 = ''): Promise<Outcome> => {
      await deps.write((db) => rememberFetched(db, { ...key, upload: null, sha256, fetchedAt: new Date().toISOString(), outcome: 'refused', note: reason }), meta)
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
    let outcome: 'taken' | 'matched' | null = null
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
    const here = new Set((await deps.read(fetchedRows)).filter((r: FetchedDocument) => r.outcome !== 'refused').map(fetchedKey))
    const open = docs.filter((d) => here.has(keyOf(d)) && !d.tags.includes(doneTag))
    const ids = open.filter((d) => d.mayChange).map((d) => d.id)
    try {
      if (ids.length > 0 && await client.tagName(doneTag) === null) return tagGone(c.doneTagName)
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
