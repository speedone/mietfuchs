// Die einzige Verbindung nach außen: GET an genau das eingetragene Mietfuchs. Weiterleitungen werden nie verfolgt, und der
// Schlüssel geht erst hinaus, wenn sich dort ein Mietfuchs gemeldet hat. Meldungen nennen nie den Schlüssel oder eine Antwort.
import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'
import { parseAddress, Problem } from './address.ts'

const MAX_BYTES = 4 * 1024 * 1024
const TIMEOUT_MS = 60_000
// Begrüßung und Beschreibung kosten Mietfuchs nichts; darauf wartet das KI-Programm beim Start
const QUICK_MS = 10_000
const NEW_KEY = 'Legen Sie in Mietfuchs unter „Einstellungen → Zugang & Geräte“ einen neuen Zugang an und tragen Sie den neuen Schlüssel in Ihrem KI-Programm ein.'
const TOO_OLD = 'Dieses Mietfuchs hat die Schnittstelle für andere Programme noch nicht. Bitte aktualisieren Sie Mietfuchs.'
const CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_(?:GET|VERIFY)/

type Reply = { status: number, body: Record<string, unknown> | null }

// Dazu die Zertifikate, denen dieser Rechner vertraut, etwa das Stammzertifikat von Caddy aus docs/docker.md. Node nimmt sie
// nicht von selbst; ältere Fassungen können sie nicht lesen und bleiben bei den mitgelieferten.
function trusted(): string[] | undefined {
  try {
    return [...tls.getCACertificates('default'), ...tls.getCACertificates('system')]
  } catch {
    return undefined
  }
}

const record = (value: unknown): Record<string, unknown> | null => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null)

function read(url: URL, headers: Record<string, string>, ca: string[] | undefined, timeout: number): Promise<Reply> {
  return new Promise((resolve, reject) => {
    // Ein eigener Agent je Anfrage: keiner, dem eine Umgebungsvariable einen Proxy unterschieben könnte
    const options = { headers: { accept: 'application/json', ...headers }, agent: false, signal: AbortSignal.timeout(timeout) }
    const onResponse = (res: http.IncomingMessage) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('error', reject)
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_BYTES) return void res.destroy(new Problem('Die Antwort von Mietfuchs ist zu groß. Fragen Sie nach einem einzelnen Objekt, Zeitraum oder Mieter.'))
        chunks.push(chunk)
      })
      res.on('end', () => {
        let body: unknown = null
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch { /* keine Antwort der Schnittstelle, der Aufrufer sieht `null` */ }
        resolve({ status: res.statusCode ?? 0, body: record(body) })
      })
    }
    const req = url.protocol === 'https:' ? https.get(url, { ...options, ...(ca ? { ca } : {}) }, onResponse) : http.get(url, options, onResponse)
    req.on('error', reject)
  })
}

export type Mietfuchs = { get: (path: string, query?: URLSearchParams) => Promise<Record<string, unknown>> }

export function connect({ address, key: givenKey }: { address: string, key: string }): Mietfuchs {
  const key = givenKey.trim()
  let greeted = false
  let ca: string[] | undefined

  async function ask(url: URL, headers: Record<string, string>, timeout: number): Promise<Reply> {
    try {
      const reply = await read(url, headers, ca, timeout)
      if (reply.status >= 300 && reply.status < 400) {
        throw new Problem(`Unter ${url.origin} wird auf eine andere Adresse weitergeleitet. Dorthin geht der Schlüssel nicht. Tragen Sie die Adresse ein, die im Browser steht, wenn Mietfuchs offen ist.`)
      }
      return reply
    } catch (err) {
      greeted = false
      if (err instanceof Problem) throw err
      const code = err instanceof Error && 'code' in err ? String(err.code) : ''
      if (CERTIFICATE.test(code)) {
        throw new Problem(`Dem Zertifikat unter ${url.origin} vertraut dieser Rechner nicht, deshalb wurde der Schlüssel nicht gesendet. Läuft Mietfuchs auf diesem Rechner, tragen Sie http://localhost:3001 ein.`)
      }
      if (err instanceof Error && err.name === 'TimeoutError') throw new Problem('Mietfuchs hat nicht rechtzeitig geantwortet. Bitte versuchen Sie es noch einmal.')
      throw new Problem(`Unter ${url.origin} antwortet kein Mietfuchs. Starten Sie Mietfuchs und prüfen Sie die Adresse in den Einstellungen Ihres KI-Programms.`)
    }
  }

  return {
    async get(path, query) {
      const base = parseAddress(address)
      if (!key) throw new Problem(`Es ist kein Schlüssel eingetragen. ${NEW_KEY}`)
      if (!/^[\x21-\x7e]+$/.test(key)) throw new Problem(`Der eingetragene Schlüssel ist unvollständig oder enthält fremde Zeichen. ${NEW_KEY}`)
      const url = new URL(`/api/v1${path}`, base)
      // Ein `..` darf aus der Schnittstelle nicht hinausführen
      if (url.origin !== base.origin || url.pathname !== `/api/v1${path}`) throw new Problem('Diese Angabe ist ungültig.')
      if (query) url.search = query.toString()
      if (base.protocol === 'https:') ca ??= trusted()
      if (!greeted) {
        const hello = await ask(new URL('/healthz', base), {}, QUICK_MS)
        if (hello.body?.app !== 'mietfuchs') throw new Problem(`Unter ${base.origin} antwortet ein anderes Programm, nicht Mietfuchs. Der Schlüssel wurde nicht gesendet. Prüfen Sie die Adresse in den Einstellungen Ihres KI-Programms.`)
        greeted = true
      }
      const { status, body } = await ask(url, { authorization: `Bearer ${key}` }, path === '/openapi.json' ? QUICK_MS : TIMEOUT_MS)
      if (status === 200 && body) return body
      // Vor der Schnittstelle: ohne Passwort ein 404 als HTML-Seite, mit Passwort die Aufforderung zur Anmeldung
      if ((status === 404 && !body) || (status === 401 && body?.login === true)) throw new Problem(TOO_OLD)
      const reason = typeof body?.error === 'string' ? body.error.slice(0, 500) : `Mietfuchs meldet einen Fehler (${status}).`
      throw new Problem(status === 401 && body?.setup !== true ? `${reason} ${NEW_KEY}` : reason, `Mietfuchs hat die Abfrage abgelehnt (${status}).`)
    },
  }
}
