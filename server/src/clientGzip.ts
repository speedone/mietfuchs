// Die Programmteile unter /assets/ vorkomprimiert ausliefern (#1163): Über eine langsame Verbindung dauert der erste Start
// sonst rund dreimal so lang. `npm run build` legt neben jede Datei eine `.gz` (scripts/compress-client.mjs); sie kommt
// damit ohne weiteres Zutun ins Docker-Image, in die Programmdatei und in client/dist.pack des Programmfensters.
//
// Nur gzip, kein Brotli: Browser bieten Brotli allein über HTTPS an, und es brächte gemessen noch einmal gut ein Fünftel
// gegen eine zweite Fassung jeder Datei. Nur /assets/: Dort ändert sich mit dem Inhalt auch der Name.
// Antworten unter /api bleiben unkomprimiert (Gründe in docs/entwicklung/betrieb-release.md).
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import type { RequestHandler, Response } from 'express'

const ENDING = '.gz'
// Eine Datei unmittelbar in assets/, so wie Vite sie nennt. Alles andere (Unterordner, `..`, kodierte Zeichen) geht den
// gewöhnlichen Weg.
const ASSET = /^\/assets\/[\w-][\w.-]*$/

// Beim Bauen: jede Datei in <dist>/assets, die dadurch spürbar kleiner wird
export function compressAssets(dist: string): { files: number, before: number, after: number } {
  const dir = path.join(dist, 'assets')
  const sum = { files: 0, before: 0, after: 0 }
  // Ohne Unterordner: Ausgeliefert wird nur, was unmittelbar in assets/ liegt (ASSET)
  const files = () => fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name).sort()
  for (const name of files()) if (name.endsWith(ENDING)) fs.rmSync(path.join(dir, name))
  for (const name of files()) {
    const data = fs.readFileSync(path.join(dir, name))
    const packed = gzipSync(data, { level: 9 })
    if (packed.length > data.length * 0.9) continue
    fs.writeFileSync(path.join(dir, name + ENDING), packed)
    sum.files++
    sum.before += data.length
    sum.after += packed.length
  }
  return sum
}

export type AssetSource = {
  // Woran sich eine Änderung der Datei zeigt; null, wenn es sie nicht gibt (ein Paket sagt das erst beim Lesen)
  stamp(urlPath: string): string | null
  read(urlPath: string): Buffer | null
  // Die Antwort mit dem Inhalt unter dieser Adresse; Typ und Content-Encoding stehen schon
  send(res: Response, urlPath: string, next: (err?: unknown) => void): void
}

// Von der Platte (npm, Docker): `sendFile` setzt ETag, Last-Modified, Cache-Control und Teilabrufe wie express.static
export function diskAssets(dist: string): AssetSource {
  const fileOf = (urlPath: string) => path.join(dist, ...urlPath.split('/'))
  return {
    stamp(urlPath) {
      const stat = fs.statSync(fileOf(urlPath), { throwIfNoEntry: false })
      return stat?.isFile() ? `${stat.size}-${stat.mtimeMs}` : null
    },
    read: (urlPath) => fs.readFileSync(fileOf(urlPath)),
    send(res, urlPath, next) {
      // Mit `root`, siehe index.ts: Express lehnt sonst Pfade mit einem Punkt-Ordner ab
      res.sendFile(urlPath.slice(1), { root: dist }, (err) => {
        // Vom Browser abgebrochen: nichts mehr zu tun
        if (!err || res.headersSent) return
        res.removeHeader('Content-Encoding')
        next(err)
      })
    },
  }
}

// Aus der Programmdatei oder dem Paket des Programmfensters, beide ändern sich im Betrieb nicht
export function packedAssets(read: (urlPath: string) => Buffer | null): AssetSource {
  return {
    stamp: () => '',
    read,
    send(res, urlPath) {
      const body = read(urlPath)
      const etag = res.app.get('etag fn') as ((body: Buffer) => string) | false
      if (body && etag) res.set('ETag', etag(body))
      // Selbst geprüft statt in `send`, das bei 304 Content-Encoding stehen ließe
      if (res.req.fresh) {
        res.removeHeader('Content-Encoding')
        res.removeHeader('Content-Type')
        return void res.status(304).end()
      }
      res.send(body)
    },
  }
}

export function gzipAssets(source: AssetSource): RequestHandler {
  // Einmal je Datei verglichen und bis zu ihrer nächsten Änderung gemerkt
  const checked = new Map<string, { stamps: string, matches: boolean }>()
  // Entpackt sich die .gz genau zur Datei daneben? Eine alte oder angefangene darf nie herausgehen: Der Browser bekäme
  // sonst ein anderes Programm, als der Server hat.
  const hasGzip = (urlPath: string): boolean => {
    const own = source.stamp(urlPath)
    const packed = own === null ? null : source.stamp(urlPath + ENDING)
    if (own === null || packed === null) return false
    const stamps = `${own} ${packed}`
    const known = checked.get(urlPath)
    if (known?.stamps === stamps) return known.matches
    let data: Buffer | null
    let gz: Buffer | null
    try {
      data = source.read(urlPath)
      gz = source.read(urlPath + ENDING)
    } catch {
      // Gerade ersetzt oder zu viele offene Dateien: diesmal unkomprimiert, die nächste Anfrage versucht es wieder
      return false
    }
    // Nicht gemerkt, sonst wüchse die Liste mit jeder erfundenen Adresse
    if (!data || !gz) return false
    let matches = false
    try {
      matches = gunzipSync(gz, { maxOutputLength: data.length + 1 }).equals(data)
    } catch { /* kaputt: unkomprimiert, bis sich die Datei ändert */ }
    checked.set(urlPath, { stamps, matches })
    return matches
  }
  return (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !ASSET.test(req.path) || !hasGzip(req.path)) return next()
    // Auch an der unkomprimierten Antwort, sonst gäbe ein Zwischenspeicher sie an alle weiter
    res.vary('Accept-Encoding')
    if (req.acceptsEncodings('gzip', 'identity') !== 'gzip') return next()
    res.set('Content-Encoding', 'gzip').type(path.extname(req.path))
    source.send(res, req.path + ENDING, next)
  }
}
