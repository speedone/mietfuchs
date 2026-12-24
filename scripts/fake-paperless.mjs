// Ein nachgebautes Paperless-ngx für die Tests und die Probe im Browser (#1246). Es antwortet nur auf die Wege, die
// Mietfuchs benutzt, und so, wie docs/api.md und der Quelltext von Paperless-ngx es beschreiben (Stand v3.6.3):
// Anmeldung `Authorization: Token …` (sonst 401), Fassung über `Accept: application/json; version=N` (unbekannt: 406),
// Listen mit `count/next/previous/results`, eine Seite hinter dem Ende ist 404, `tags__id__all` mit einem Wert, der keine
// Zahl ist, wird still übergangen, `bulk_edit` mit `add_tag` fügt nur hinzu. Nur erfundene Dokumente.
// Rechte wie an einer echten Instanz gemessen (3.6.3): `missing` nennt allgemeine Rechte, die dem Benutzer des Schlüssels
// fehlen (403), `hidden` ein Tag oder Dokument, das jemand anderem gehört (fehlt in Listen, einzeln 404).
// `user_can_change` bleibt `true`, auch wenn `change_document` fehlt. XML nimmt 3.6.3 beim Hochladen nicht an; XML-Dokumente
// der Tests stehen für andere Fassungen.
//
//   node scripts/fake-paperless.mjs --port 8010 --documents 12
import http from 'node:http'
import { fileURLToPath } from 'node:url'

export const FAKE_TOKEN = '0123456789abcdef0123456789abcdef01234567'

// Ein kleines, gültiges PDF mit einer Zeile Text; der Text macht jede Datei verschieden.
export function fakePdf(text) {
  const stream = `BT /F1 18 Tf 60 760 Td (${text.replace(/[^\x20-\x7e]|[()\\]/g, ' ')}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  return Buffer.from(`${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
}

/**
 * @typedef {{ id: number, title: string, tags: number[], added: string, mime_type: string, original_file_name: string | null, archived_file_name: string | null, user_can_change: boolean, hidden?: boolean, content: Buffer, archive?: Buffer }} FakeDocument
 * @typedef {{ method: string, url: string, headers: http.IncomingHttpHeaders, body: string }} FakeRequest
 */

/** @returns {FakeDocument} */
export function fakeDocument(id, title, extra = {}) {
  return {
    id, title, tags: [1], added: `2026-01-02T03:04:${String(id % 60).padStart(2, '0')}.123456+01:00`, mime_type: 'application/pdf',
    original_file_name: `scan_${id}.pdf`, archived_file_name: null, user_can_change: true, content: fakePdf(`${title} ${id}`), ...extra,
  }
}

/**
 * `answer`: vor allem anderen gefragt; gibt es `true` zurück, hat es selbst geantwortet (Fehler, Umleitung, Warten).
 * @param {{ port?: number, host?: string, versions?: number[], documents?: FakeDocument[], answer?: ((req: http.IncomingMessage, res: http.ServerResponse) => boolean) | null, server?: (handler: http.RequestListener) => http.Server }} [options]
 */
export async function startFakePaperless({ port = 0, host = '127.0.0.1', versions = [9, 10], documents = [], answer = null, server: make = http.createServer } = {}) {
  const state = {
    token: FAKE_TOKEN,
    versions,
    documents,
    /** @type {string[]} */
    missing: [],
    /** @type {{ id: number, name: string, hidden?: boolean }[]} */
    tags: [{ id: 1, name: 'Mietfuchs' }, { id: 2, name: 'übernommen' }, { id: 3, name: 'Steuer' }],
    answer,
    /** @type {FakeRequest[]} */
    requests: [],
  }
  const server = make((req, res) => {
    /** @type {Buffer[]} */
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => handle(req, res, Buffer.concat(chunks).toString('utf8')))
  })
  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'X-Api-Version': String(Math.max(...state.versions)), 'X-Version': '3.6.3' })
    res.end(JSON.stringify(body))
  }
  const page = (res, url, list) => {
    const size = Number(url.searchParams.get('page_size')) || 25
    const n = Number(url.searchParams.get('page')) || 1
    if (n > 1 && (n - 1) * size >= list.length) return json(res, 404, { detail: 'Invalid page.' })
    // `next` nennt hier absichtlich einen fremden Rechner, wie hinter einem falsch eingestellten Proxy: Niemand soll ihm folgen.
    json(res, 200, { count: list.length, next: n * size < list.length ? `http://192.0.2.7/api/?page=${n + 1}` : null, previous: null, results: list.slice((n - 1) * size, n * size) })
  }
  function handle(req, res, body) {
    state.requests.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body })
    if (state.answer?.(req, res)) return
    const url = new URL(req.url ?? '/', 'http://fake')
    if (!url.pathname.startsWith('/api/')) return void res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Paperless-ngx</title>')
    const version = /version=(\d+)/.exec(req.headers.accept ?? '')
    if (version && !state.versions.includes(Number(version[1]))) return json(res, 406, { detail: 'Invalid version in "Accept" header.' })
    if (req.headers.authorization !== `Token ${state.token}`) return json(res, 401, { detail: 'Invalid token.' })
    const lacks = (right) => state.missing.includes(right) && (json(res, 403, { detail: 'You do not have permission to perform this action.' }), true)
    if (url.pathname.startsWith('/api/tags/') && lacks('view_tag')) return
    if (url.pathname.startsWith('/api/documents/') && lacks('view_document')) return
    if (url.pathname === '/api/tags/') return page(res, url, state.tags.filter((t) => !t.hidden).sort((a, b) => a.name.localeCompare(b.name, 'de')).map((t) => ({ ...t, children: [], document_count: state.documents.filter((d) => d.tags.includes(t.id)).length })))
    const tag = /^\/api\/tags\/(\d+)\/$/.exec(url.pathname)
    if (tag) {
      const found = state.tags.find((t) => t.id === Number(tag[1]) && !t.hidden)
      return found ? json(res, 200, found) : json(res, 404, { detail: 'Not found.' })
    }
    if (url.pathname === '/api/documents/') {
      const wanted = url.searchParams.get('tags__id__all')
      const only = wanted !== null && /^\d+$/.test(wanted) ? Number(wanted) : null
      return page(res, url, state.documents.filter((d) => !d.hidden && (only === null || d.tags.includes(only))).sort((a, b) => a.id - b.id).map(({ content: _c, archive: _a, hidden: _h, ...d }) => d))
    }
    const download = /^\/api\/documents\/(\d+)\/download\/$/.exec(url.pathname)
    if (download) {
      const doc = state.documents.find((d) => d.id === Number(download[1]))
      if (!doc) return json(res, 404, { detail: 'Not found.' })
      if (doc.hidden) return void res.writeHead(403, { 'Content-Type': 'text/html' }).end('Insufficient permissions')
      const archived = doc.archive && url.searchParams.get('original') !== 'true'
      res.writeHead(200, { 'Content-Type': archived ? 'application/pdf' : doc.mime_type, 'Content-Disposition': `attachment; filename*=utf-8''${encodeURIComponent(doc.original_file_name ?? 'x')}` })
      return void res.end(archived ? doc.archive : doc.content)
    }
    // Gibt es das Dokument noch? Fehlt nur seine Datei, antwortet hier 200 und `download` 404 (gemessen an 3.6.3).
    const single = /^\/api\/documents\/(\d+)\/$/.exec(url.pathname)
    if (single) {
      const doc = state.documents.find((d) => d.id === Number(single[1]))
      return !doc ? json(res, 404, { detail: 'Not found.' }) : doc.hidden ? json(res, 403, { detail: 'You do not have permission to perform this action.' }) : json(res, 200, { id: doc.id, title: doc.title, tags: doc.tags })
    }
    if (url.pathname === '/api/documents/bulk_edit/' && req.method === 'POST') {
      const edit = JSON.parse(body)
      const docs = edit.documents.map((id) => state.documents.find((d) => d.id === id))
      if (edit.method !== 'add_tag' || docs.some((d) => !d)) return json(res, 400, { documents: ['Some documents in the request do not exist.'] })
      if (!state.tags.some((t) => t.id === edit.parameters.tag)) return json(res, 400, { non_field_errors: ['Tag does not exist'] })
      if (state.missing.includes('change_document') || docs.some((d) => !d.user_can_change)) return void res.writeHead(403, { 'Content-Type': 'text/html' }).end('Insufficient permissions')
      for (const d of docs) if (!d.tags.includes(edit.parameters.tag)) d.tags.push(edit.parameters.tag)
      return json(res, 200, { result: 'OK' })
    }
    json(res, 404, { detail: 'Not found.' })
  }
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve(undefined))
  })
  const address = server.address()
  const actual = typeof address === 'object' && address ? address.port : port
  return {
    state, url: `http://${host}:${actual}`, port: actual,
    stop: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

const TITLES = ['Stadtwerke Wasser und Abwasser', 'Müllabfuhr Jahresbescheid', 'Gebäudeversicherung', 'Schornsteinfeger', 'Gartenpflege Frühjahr', 'Grundsteuerbescheid', 'Hausmeister März', 'Allgemeinstrom']

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`)
    return at > 0 ? process.argv[at + 1] : fallback
  }
  const n = Number(arg('documents', '8'))
  const documents = Array.from({ length: n }, (_, i) => fakeDocument(i + 1, `${TITLES[i % TITLES.length]}${i >= TITLES.length ? ` ${i + 1}` : ''}`))
  const fake = await startFakePaperless({ port: Number(arg('port', '8010')), documents })
  console.log(`Nachgebautes Paperless-ngx läuft auf ${fake.url}, Schlüssel ${FAKE_TOKEN}. Beenden mit Strg+C.`)
}
