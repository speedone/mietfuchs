// Der Zugang zu Paperless-ngx (#1246): verbinden, Schlagworte und Dokumente lesen, eine Datei holen, ein Schlagwort
// setzen. Nur Anfragen nach draußen; was Mietfuchs damit tut, steht in documentArchive.ts. Grundlage sind docs/api.md und
// der Quelltext von Paperless-ngx (Stand v3.6.3), nachgebaut in scripts/fake-paperless.mjs.
//
// - **Weiterleitungen folgt Mietfuchs nie**, auch keinem `next` der Liste: Beides nennt Adressen, die der andere Server
//   bestimmt, und der Schlüssel ginge mit. Seiten zählt `pages` selbst.
// - Jede Antwort hat eine Zeitgrenze und eine Größengrenze.
// - Kein Satz enthält den Schlüssel (`maskSecret`), auch wenn die Gegenstelle ihn wiederholt.
import { maskSecret, openRequest, type HttpResponse } from './ai/http.ts'
import { isObject, RouteProblem } from './requestContext.ts'

export type ArchiveTag = { id: number, name: string }
export type ArchiveDocument = {
  id: number
  title: string
  tags: number[]
  // Der Zeitpunkt der Aufnahme dort, als ISO-Zeit in UTC
  added: string
  mimeType: string
  originalName: string
  hasArchiveFile: boolean
  mayChange: boolean
}

export type ArchiveProblemKind = 'unreachable' | 'unauthorized' | 'forbidden' | 'missing' | 'tooLarge' | 'stopped' | 'other'
// Für den Nutzer geschrieben; 502, nicht 401: Ein 401 hielte die Oberfläche für ihre eigene Abmeldung.
export class ArchiveProblem extends RouteProblem {
  kind: ArchiveProblemKind
  constructor(message: string, kind: ArchiveProblemKind = 'other') {
    super(502, message)
    this.kind = kind
  }
}

const API_VERSIONS = [10, 9] as const
const CALL_TIMEOUT_MS = 30_000
const DOWNLOAD_TIMEOUT_MS = 120_000
const JSON_MAX_BYTES = 32 * 1024 * 1024
const PAGE_SIZE = 100
// Schutz vor einer Gegenstelle, die nie aufhört zu blättern oder alles auf einmal schickt
const MAX_ENTRIES = 50_000
const LIST_MAX_BYTES = 128 * 1024 * 1024

// ---------- Die Adresse ----------

const ADDRESS_INVALID = 'Diese Adresse lässt sich nicht lesen. Tragen Sie sie so ein, wie sie im Browser steht, etwa http://192.168.1.20:8000.'
// Seiten der Oberfläche, die beim Kopieren aus dem Browser mitkommen (src-ui/src/app/app-routing.module.ts)
const UI_PATH = /\/(?:api|accounts|admin|dashboard|documents|view|asn|attributes|documentproperties|tags|correspondents|documenttypes|storagepaths|customfields|workflows|ocr-templates|mail|usersgroups|settings|config|savedviews|share-links|tasks|logs|trash|404)(?:\/.*)?$/

export function normalizeAddress(input: unknown): string {
  const text = typeof input === 'string' ? input.trim() : ''
  if (!text) throw new RouteProblem(400, 'Bitte tragen Sie die Adresse von Paperless-ngx ein.')
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`)
  } catch {
    throw new RouteProblem(400, ADDRESS_INVALID)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new RouteProblem(400, 'Die Adresse muss mit http:// oder https:// beginnen.')
  if (url.username || url.password) throw new RouteProblem(400, 'Bitte tragen Sie die Adresse ohne Benutzername und Passwort ein. Mietfuchs meldet sich mit dem Schlüssel an.')
  return `${url.origin}${url.pathname.replace(UI_PATH, '')}`.replace(/\/+$/, '')
}

// ---------- Anfragen ----------

const CERTIFICATE = /SELF_SIGNED|UNABLE_TO_(?:VERIFY|GET_ISSUER)|CERT_|ERR_TLS_CERT|certificate/i

function connectionProblem(err: unknown, base: string): ArchiveProblem {
  const code = isObject(err) && typeof err.code === 'string' ? err.code : ''
  const text = `${code} ${err instanceof Error ? `${err.name} ${err.message}` : ''}`
  if (/TimeoutError/.test(text)) return new ArchiveProblem(`Paperless-ngx unter ${base} hat nicht rechtzeitig geantwortet. Läuft es, und ist der Rechner erreichbar?`, 'unreachable')
  if (/CERT_HAS_EXPIRED/i.test(text)) return new ArchiveProblem(`Das Zertifikat von ${base} ist abgelaufen. Mietfuchs verbindet sich erst wieder, wenn es erneuert ist.`, 'unreachable')
  if (/ALTNAME/i.test(text)) return new ArchiveProblem(`Das Zertifikat von ${base} gilt für einen anderen Namen. Tragen Sie die Adresse mit dem Namen ein, auf den es ausgestellt ist.`, 'unreachable')
  if (CERTIFICATE.test(text)) {
    return new ArchiveProblem(`Mietfuchs vertraut dem Zertifikat von ${base} nicht; vermutlich ist es selbst ausgestellt. Im eigenen Heimnetz geht meist auch die Adresse mit http:// statt https://, sonst braucht Paperless-ngx ein anerkanntes Zertifikat.`, 'unreachable')
  }
  if (/EPROTO|WRONG_VERSION|SSL/i.test(text)) return new ArchiveProblem(`Unter ${base} antwortet kein https. Versuchen Sie die Adresse mit http://.`, 'unreachable')
  if (/ENOTFOUND|EAI_AGAIN/.test(text)) return new ArchiveProblem(`Den Rechner aus der Adresse ${base} gibt es im Netz nicht. Ist der Name richtig geschrieben? Oft hilft die IP-Adresse, etwa http://192.168.1.20:8000.`, 'unreachable')
  return new ArchiveProblem(`Paperless-ngx ist unter ${base} nicht erreichbar. Läuft es, und stimmt die Adresse samt Port?`, 'unreachable')
}

async function readLimited(res: HttpResponse, limit: number, tooLarge: () => Error): Promise<Buffer> {
  if (Number(res.headers['content-length']) > limit) throw tooLarge()
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.length
    if (size > limit) throw tooLarge()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0

function documentOf(value: unknown): ArchiveDocument | null {
  if (!isObject(value) || !isId(value.id)) return null
  const at = new Date(text(value.added))
  return {
    id: value.id,
    title: text(value.title).trim() || text(value.original_file_name) || `Dokument ${value.id}`,
    tags: Array.isArray(value.tags) ? value.tags.filter(isId) : [],
    // **Auf die Millisekunde**, nicht genauer: Der Export von Paperless-ngx kürzt darauf (gemessen an 3.6.3). Mit den
    // Mikrosekunden der Schnittstelle passte nach Export und Import kein Dokument mehr zu seinem Beleg.
    added: Number.isNaN(at.getTime()) ? '' : at.toISOString(),
    mimeType: text(value.mime_type),
    originalName: text(value.original_file_name),
    hasArchiveFile: text(value.archived_file_name) !== '',
    mayChange: value.user_can_change !== false,
  }
}

export type PaperlessClient = {
  check: () => Promise<void>
  tags: () => Promise<ArchiveTag[]>
  // Der Name eines Schlagworts, `null`, wenn es dort keines (mehr) mit dieser Kennung gibt
  tagName: (id: number) => Promise<string | null>
  documents: (tagId: number) => Promise<ArchiveDocument[]>
  // Gibt es das Dokument dort noch? Fehlt nur seine Datei, antwortet das Laden mit demselben 404 wie bei einem gelöschten.
  exists: (id: number) => Promise<boolean>
  download: (doc: ArchiveDocument, maxBytes: number) => Promise<{ content: Buffer, mimeType: string }>
  addTag: (tagId: number, documentIds: readonly number[]) => Promise<void>
}

// `signal` bricht jede laufende Anfrage ab (abgebrochen, Verbindung getrennt, Mietfuchs endet).
export function paperlessClient(base: string, token: string, signal?: AbortSignal): PaperlessClient {
  let version: (typeof API_VERSIONS)[number] = API_VERSIONS[0]
  const problem = (message: string, kind?: ArchiveProblemKind) => new ArchiveProblem(maskSecret(token, message), kind)

  // Eine Anfrage samt Rumpf: Auch das Lesen des Rumpfs steht unter der Zeitgrenze.
  async function call(path: string, { method = 'GET', body, timeoutMs = CALL_TIMEOUT_MS, limit = JSON_MAX_BYTES }: { method?: string, body?: unknown, timeoutMs?: number, limit?: number } = {}): Promise<{ status: number, mimeType: string, content: Buffer }> {
    const timeout = AbortSignal.timeout(timeoutMs)
    try {
      const res = await openRequest(`${base}${path}`, {
        method,
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { Authorization: `Token ${token}`, Accept: `application/json; version=${version}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      if (res.status >= 300 && res.status < 400) throw problem(redirectText(res.headers.location))
      const content = await readLimited(res, limit, () => problem('Die Antwort von Paperless-ngx ist zu groß.', 'tooLarge'))
      return { status: res.status, mimeType: String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase(), content }
    } catch (err) {
      if (err instanceof ArchiveProblem) throw err
      if (signal?.aborted) throw problem('Das Abholen wurde abgebrochen.', 'stopped')
      throw timeout.aborted ? connectionProblem(Object.assign(new Error(), { name: 'TimeoutError' }), base) : connectionProblem(err, base)
    }
  }

  function redirectText(location: unknown): string {
    let target = ''
    try {
      target = normalizeAddress(new URL(String(location), `${base}/`).href)
    } catch {
      // ohne lesbares Ziel nur der Befund
    }
    const where = target && target !== base ? ` auf ${target}` : ''
    return `Die Adresse ${base} leitet${where} weiter. Mietfuchs folgt dem nicht, damit Ihr Schlüssel nicht bei einem anderen Rechner landet.${where ? ' Ist das Ihr Paperless-ngx, tragen Sie diese Adresse ein.' : ''}`
  }

  // `right`: was die Anfrage dort braucht, für den Satz bei 403
  function refusal(status: number, right = 'dafür'): ArchiveProblem {
    if (status === 401) return problem('Paperless-ngx nimmt den Schlüssel nicht an. Kopieren Sie ihn dort noch einmal aus „Mein Profil“ und tragen Sie ihn neu ein.', 'unauthorized')
    if (status === 403) return problem(`Dem Benutzer, zu dem der Schlüssel gehört, fehlt in Paperless-ngx das Recht${right === 'dafür' ? ' dafür' : `, ${right}`}. Vergeben Sie es dort unter „Benutzer & Gruppen“.`, 'forbidden')
    if (status === 406) return problem('Mietfuchs und diese Fassung von Paperless-ngx passen nicht zusammen. Bitte bringen Sie beide auf den neuesten Stand.')
    if (status === 404) return problem(`Unter ${base} antwortet kein Paperless-ngx. Tragen Sie die Adresse so ein, wie sie im Browser auf der Startseite von Paperless-ngx steht.`, 'missing')
    if (status >= 500) return problem(`Paperless-ngx meldet einen eigenen Fehler (${status}). Bitte versuchen Sie es später noch einmal.`)
    return problem(`Paperless-ngx hat die Anfrage abgelehnt (${status}).`)
  }

  const json = async (path: string, options?: { method?: string, body?: unknown }): Promise<Record<string, unknown>> => (await sized(path, options)).value

  async function sized(path: string, options: { method?: string, body?: unknown } = {}): Promise<{ value: Record<string, unknown>, size: number }> {
    let res = await call(path, options)
    for (const older of API_VERSIONS) {
      if (res.status !== 406 || older >= version) continue
      version = older
      res = await call(path, options)
    }
    if (res.status < 200 || res.status >= 300) throw refusal(res.status, options.method === 'POST' ? 'Dokumente zu bearbeiten' : path.startsWith('/api/tags/') ? 'Tags anzusehen' : 'Dokumente anzusehen')
    try {
      const value: unknown = JSON.parse(res.content.toString('utf8'))
      if (isObject(value)) return { value, size: res.content.length }
    } catch {
      // Eine Webseite statt der Schnittstelle: unten
    }
    throw refusal(404)
  }

  async function pages(path: string): Promise<unknown[]> {
    const out: unknown[] = []
    let bytes = 0
    for (let page = 1; ; page++) {
      let list: Record<string, unknown>
      try {
        const answer = await sized(`${path}${path.includes('?') ? '&' : '?'}page=${page}&page_size=${PAGE_SIZE}`)
        list = answer.value
        bytes += answer.size
      } catch (err) {
        // Während des Blätterns sind Dokumente verschwunden: Die Liste ist zu Ende.
        if (page > 1 && err instanceof ArchiveProblem && err.kind === 'missing') return out
        throw err
      }
      if (!Array.isArray(list.results)) throw refusal(404)
      if (out.length + list.results.length > MAX_ENTRIES || bytes > LIST_MAX_BYTES) throw problem('Paperless-ngx nennt mehr als 50.000 Einträge oder eine zu große Liste. Geben Sie das Schlagwort dort weniger Dokumenten.', 'tooLarge')
      for (const entry of list.results) out.push(entry)
      if (!list.next || list.results.length === 0) return out
    }
  }

  return {
    check: async () => {
      if (!Array.isArray((await json('/api/tags/?page=1&page_size=1')).results)) throw refusal(404)
    },
    tags: async () => (await pages('/api/tags/')).flatMap((t) => (isObject(t) && isId(t.id) ? [{ id: t.id, name: text(t.name) || `Schlagwort ${t.id}` }] : [])),
    tagName: async (id) => {
      try {
        return text((await json(`/api/tags/${id}/`)).name) || `Schlagwort ${id}`
      } catch (err) {
        if (err instanceof ArchiveProblem && err.kind === 'missing') return null
        throw err
      }
    },
    // Paperless-ngx übergeht einen unlesbaren Filter still und lieferte dann alles: Deshalb muss jedes Dokument das
    // Schlagwort wirklich tragen.
    documents: async (tagId) => {
      const fields = 'id,title,tags,added,mime_type,original_file_name,archived_file_name,user_can_change'
      const byId = new Map<number, ArchiveDocument>()
      for (const value of await pages(`/api/documents/?tags__id__all=${tagId}&ordering=id&fields=${fields}`)) {
        const doc = documentOf(value)
        if (doc?.tags.includes(tagId)) byId.set(doc.id, doc)
      }
      return [...byId.values()]
    },
    exists: async (id) => {
      try {
        await json(`/api/documents/${id}/?fields=id`)
        return true
      } catch (err) {
        if (err instanceof ArchiveProblem && err.kind === 'missing') return false
        throw err
      }
    },
    // Das Original, wie es auch jemand von Hand hochgeladen hätte (gleiche Prüfsumme, und eine E-Rechnung behält ihr
    // XML). Nur bei anderen Arten (Word, E-Mail) die PDF-Fassung, die Paperless-ngx davon hat.
    download: async (doc, maxBytes) => {
      const readable = /^(?:application\/pdf|image\/(?!svg).+|(?:text|application)\/xml)$/.test(doc.mimeType)
      const res = await call(`/api/documents/${doc.id}/download/${readable || !doc.hasArchiveFile ? '?original=true' : ''}`, { timeoutMs: DOWNLOAD_TIMEOUT_MS, limit: maxBytes })
      if (res.status < 200 || res.status >= 300) throw refusal(res.status)
      return { content: res.content, mimeType: res.mimeType }
    },
    // `add_tag` fügt dort nur diese eine Zuordnung hinzu. Die Schlagworte zu lesen und geändert zurückzuschreiben nähme
    // eines wieder weg, das jemand dazwischen gesetzt hat.
    addTag: async (tagId, documentIds) => {
      await json('/api/documents/bulk_edit/', { method: 'POST', body: { documents: documentIds, method: 'add_tag', parameters: { tag: tagId } } })
    },
  }
}
