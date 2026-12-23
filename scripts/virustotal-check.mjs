// Prüft Release-Dateien bei VirusTotal, bevor das Release erscheint (release.yml, Job „Ans Release anhängen“).
//
// Anlass v0.15.1: Bitdefender und sieben Scanner mit dessen Engine meldeten server.mjs und den Installer als
// GT:JS.PolinRider, HP Wolf Security legte server.mjs aus der app.asar in Quarantäne. Gefunden hat das ein Nutzer, nicht
// die CI. Seither lädt dieser Schritt die Dateien hoch (oder liest das Ergebnis, wenn VirusTotal sie schon kennt) und
// bricht ab, sobald ein Scanner „malicious“ meldet; das Release bleibt dann ein Entwurf. „suspicious“ ergibt nur eine
// Warnung.
//
//   VT_API_KEY=… node scripts/virustotal-check.mjs <Datei> [<Datei> …]
//   VT_API_KEY=… node scripts/virustotal-check.mjs --hash <sha256>:<Name> [… ]    (Nachscan ohne Download, virustotal.yml)
//
// VT_PRUEFUNG=warnen (Repo-Variable): Ein Treffer ergibt nur eine Warnung statt eines Abbruchs, für einen Fehlalarm,
// den man gemeldet und geprüft hat; danach „Re-run failed jobs“. Hinterher die Variable wieder entfernen.
//
// Ohne VT_API_KEY oder wenn VirusTotal nicht antwortet: Warnung, Exit 0. Ein Ausfall des Dienstes soll kein Release
// aufhalten, ein Treffer schon. Nur der Nachscan wird rot, wenn er gar kein Ergebnis bekommt (#1190). Das kostenlose Konto erlaubt vier Anfragen je Minute; das Skript wartet entsprechend.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const API = 'https://www.virustotal.com/api/v3'
// Bis hierhin nimmt /files direkt an, größere Dateien gehen über eine eigene Upload-Adresse (bis 650 MB)
const DIRECT_LIMIT = 32 * 1024 * 1024
const PAUSE_MS = 16_000
// Gemeinsame Frist für alle Neuanalysen eines Laufs: Je Datei eine halbe Stunde sprengte die Stunde des wöchentlichen Laufs
// (#1190). Rest der Stunde für Anfordern, letzten bekannten Stand und Wartezeiten bei zu vielen Anfragen.
const ANALYSIS_TIMEOUT_MS = 30 * 60_000
// Älter ist der letzte bekannte Stand kein Ersatz mehr für den wöchentlichen Nachscan
const STALE_MS = 14 * 24 * 60 * 60_000

/**
 * Die Befunde einer Analyse: je Scanner mit „malicious“ oder „suspicious“ ein Eintrag.
 * @param {Record<string, { category?: string, result?: string | null }>} results
 * @returns {{ engine: string, category: 'malicious' | 'suspicious', result: string }[]}
 */
export function findings(results) {
  return Object.entries(results ?? {})
    .filter(([, r]) => r?.category === 'malicious' || r?.category === 'suspicious')
    .map(([engine, r]) => ({ engine, category: /** @type {'malicious' | 'suspicious'} */ (r.category), result: r.result ?? '' }))
    .sort((a, b) => a.engine.localeCompare(b.engine, 'en'))
}

/**
 * Bericht als Markdown für die Zusammenfassung des Jobs.
 * @param {{ file: string, sha256: string, stats: Record<string, number> | null, found: ReturnType<typeof findings>, error?: string, analysedOn?: string }[]} checked
 */
export function report(checked) {
  const lines = ['## VirusTotal', '', '| Datei | Ergebnis | Link |', '| --- | --- | --- |']
  for (const c of checked) {
    const result = (c.error ? `nicht geprüft: ${c.error}` : c.found.length ? c.found.map((f) => `${f.engine}: ${f.category} ${f.result}`).join('<br>') : `sauber (${c.stats?.undetected ?? 0} ohne Befund)`) + (c.analysedOn ? ` (Stand ${c.analysedOn})` : '')
    lines.push(`| ${path.basename(c.file)} | ${result} | [Analyse](https://www.virustotal.com/gui/file/${c.sha256}) |`)
  }
  return `${lines.join('\n')}\n`
}

const sleep = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Ein falscher oder abgelaufener Schlüssel ist ein Einrichtungsfehler, kein Ausfall des Dienstes: der Lauf wird rot
class KeyError extends Error {}

/** @param {unknown} err */
const errorText = (err) => err instanceof Error ? err.message : String(err)

/**
 * Netz und Uhr, im Test ersetzt.
 * @typedef {{ fetch: (url: string, init?: RequestInit) => Promise<Response>, sleep: (ms: number) => Promise<unknown>, now: () => number }} Io
 */
/** @type {Io} */
const REAL = { fetch: (url, init) => fetch(url, init), sleep, now: Date.now }

/** @param {string} key @param {string} url @param {RequestInit} [init] @param {Io} [io] */
async function vt(key, url, init = {}, io = REAL) {
  for (let attempt = 1; ; attempt++) {
    const res = await io.fetch(url, { ...init, headers: { 'x-apikey': key, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15 * 60_000) })
    // Zu viele Anfragen: kurz warten und erneut
    if (res.status === 429 && attempt < 5) {
      await io.sleep(60_000)
      continue
    }
    if (res.status === 401) throw new KeyError('VirusTotal lehnt den Schlüssel ab (HTTP 401)')
    return res
  }
}

/** @param {string} key @param {string} file */
async function check(key, file) {
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  const known = await vt(key, `${API}/files/${sha256}`)
  await sleep(PAUSE_MS)
  if (known.ok) {
    const attrs = /** @type {any} */ (await known.json()).data?.attributes ?? {}
    if (attrs.last_analysis_date) {
      const found = findings(attrs.last_analysis_results)
      // Ein alter Treffer kann inzwischen behoben sein (gemeldeter Fehlalarm): dann neu analysieren statt das alte Ergebnis
      // zu übernehmen, sonst hülfe „Re-run failed jobs“ nie
      if (found.some((f) => f.category === 'malicious')) return (await recheckAll(key, [{ sha256, name: file }]))[0]
      return { file, sha256, stats: attrs.last_analysis_stats ?? null, found }
    }
  } else if (known.status === 403) throw new KeyError('VirusTotal lehnt den Schlüssel ab (HTTP 403)')
  else if (known.status !== 404) throw new Error(`Abfrage HTTP ${known.status}`)

  const size = fs.statSync(file).size
  let target = `${API}/files`
  if (size > DIRECT_LIMIT) {
    const res = await vt(key, `${API}/files/upload_url`)
    if (!res.ok) throw new Error(`Upload-Adresse HTTP ${res.status}`)
    target = /** @type {any} */ (await res.json()).data
    await sleep(PAUSE_MS)
  }
  const form = new FormData()
  form.append('file', new Blob([fs.readFileSync(file)]), path.basename(file))
  const up = await vt(key, target, { method: 'POST', body: form })
  if (!up.ok) throw new Error(`Hochladen HTTP ${up.status}`)
  const id = /** @type {any} */ (await up.json()).data?.id
  if (!id) throw new Error('keine Analyse-ID')
  const until = Date.now() + ANALYSIS_TIMEOUT_MS
  for (;;) {
    await sleep(PAUSE_MS)
    const res = await vt(key, `${API}/analyses/${id}`)
    // Direkt nach dem Hochladen kennt VirusTotal die Analyse manchmal noch nicht (v0.15.2: server.mjs, HTTP 404)
    if (res.status === 404 && Date.now() < until) continue
    if (!res.ok) throw new Error(`Analyse HTTP ${res.status}`)
    const attrs = /** @type {any} */ (await res.json()).data?.attributes ?? {}
    if (attrs.status === 'completed') return { file, sha256, stats: attrs.stats ?? null, found: findings(attrs.results) }
    if (Date.now() > until) throw new Error('Analyse nicht rechtzeitig fertig')
  }
}

/**
 * Nachscan bekannter Dateien über ihre Prüfsumme: VirusTotal analysiert sie mit dem heutigen Stand der Scanner neu,
 * ohne dass jemand sie herunterlädt (ein Download zählte auf der Website mit). Erst alle anfordern, dann gemeinsam
 * abwarten (#1190). Wird eine Analyse nicht fertig, zählt der letzte bekannte Stand, mit seinem Datum.
 * @param {string} key @param {{ sha256: string, name: string }[]} targets @param {Io} [io]
 * @returns {Promise<Parameters<typeof report>[0]>} in der Reihenfolge der Dateien
 */
export async function recheckAll(key, targets, io = REAL) {
  const analyses = `${API}/analyses`
  /** @type {Parameters<typeof report>[0]} */
  const done = []
  /** @type {Map<number, string>} */
  const waiting = new Map()
  /** @type {Map<number, string>} */
  const why = new Map()
  for (const [i, { sha256 }] of targets.entries()) {
    try {
      const res = await vt(key, `${API}/files/${sha256}/analyse`, { method: 'POST' }, io)
      if (res.ok) {
        const id = /** @type {any} */ (await res.json()).data?.id
        if (id) waiting.set(i, id)
        else why.set(i, 'keine Analyse-ID')
      } else why.set(i, res.status === 404 ? 'VirusTotal kennt die Datei nicht' : `Neuanalyse HTTP ${res.status}`)
    } catch (err) {
      if (err instanceof KeyError) throw err
      why.set(i, errorText(err))
    }
    await io.sleep(PAUSE_MS)
  }
  const until = io.now() + ANALYSIS_TIMEOUT_MS
  while (waiting.size > 0 && io.now() < until) {
    for (const [i, id] of [...waiting]) {
      if (io.now() >= until) break
      await io.sleep(PAUSE_MS)
      try {
        const a = await vt(key, `${analyses}/${id}`, {}, io)
        // Direkt nach dem Anfordern kennt VirusTotal die Analyse manchmal noch nicht; ein Aussetzer heilt in der nächsten Runde
        if (!a.ok) continue
        const attrs = /** @type {any} */ (await a.json()).data?.attributes ?? {}
        if (attrs.status !== 'completed') continue
        done[i] = { file: targets[i].name, sha256: targets[i].sha256, stats: attrs.stats ?? null, found: findings(attrs.results) }
        waiting.delete(i)
      } catch (err) {
        if (err instanceof KeyError) throw err
      }
    }
  }
  for (const i of waiting.keys()) why.set(i, 'Analyse nicht rechtzeitig fertig')
  for (const [i, error] of why) {
    const { sha256, name } = targets[i]
    await io.sleep(PAUSE_MS)
    done[i] = await lastKnown(key, sha256, name, io) ?? { file: name, sha256, stats: null, found: [], error }
  }
  return done
}

/**
 * Der letzte bekannte Stand einer Datei, wenn er noch etwas aussagt.
 * @param {string} key @param {string} sha256 @param {string} name @param {Io} io
 * @returns {Promise<Parameters<typeof report>[0][number] | null>}
 */
async function lastKnown(key, sha256, name, io) {
  try {
    const res = await vt(key, `${API}/files/${sha256}`, {}, io)
    if (!res.ok) return null
    const attrs = /** @type {any} */ (await res.json()).data?.attributes ?? {}
    const at = Number(attrs.last_analysis_date) * 1000
    if (!(at > 0)) return null
    const found = findings(attrs.last_analysis_results)
    // Ein alter Treffer zählt trotzdem: „Nicht geprüft“ ließe eine gemeldete Datei durch
    if (io.now() - at > STALE_MS && !found.some((f) => f.category === 'malicious')) return null
    return { file: name, sha256, stats: attrs.last_analysis_stats ?? null, found, analysedOn: new Date(at).toISOString().slice(0, 10) }
  } catch (err) {
    if (err instanceof KeyError) throw err
    return null
  }
}

/** @param {Parameters<typeof report>[0][number]} c */
function print(c) {
  const name = path.basename(c.file)
  if (c.error) { console.log(`::warning::${name} nicht bei VirusTotal geprüft: ${c.error}`); return }
  const result = c.found.length ? c.found.map((f) => `${f.engine} ${f.category} ${f.result}`).join('; ') : 'sauber'
  console.log(`${name}: ${result}${c.analysedOn ? ` (neue Analyse nicht fertig, Stand ${c.analysedOn})` : ''}`)
}

async function main() {
  const args = process.argv.slice(2)
  const hashes = args[0] === '--hash' ? args.slice(1).map((a) => { const i = a.indexOf(':'); return { sha256: a.slice(0, i), name: a.slice(i + 1) } }) : null
  const files = hashes ? hashes.map((h) => h.name) : args
  if (!files.length) {
    console.error('Aufruf: node scripts/virustotal-check.mjs <Datei> [<Datei> …]')
    process.exit(2)
  }
  const key = process.env.VT_API_KEY
  if (!key) {
    console.log('::warning::VT_API_KEY fehlt; die Dateien wurden nicht bei VirusTotal geprüft.')
    return
  }
  /** @type {Parameters<typeof report>[0]} */
  const checked = []
  if (hashes?.some((h) => !/^[0-9a-f]{64}$/.test(h.sha256) || !h.name)) {
    console.error('Aufruf: --hash <sha256>:<Name> …')
    process.exit(2)
  }
  const missing = hashes ? [] : files.filter((f) => !fs.existsSync(f))
  if (missing.length) {
    console.log(`::error::Für die Prüfung bei VirusTotal fehlt ${missing.join(', ')}`)
    process.exit(1)
  }
  try {
    if (hashes) checked.push(...await recheckAll(key, hashes))
    else for (const file of files) {
      try {
        checked.push(await check(key, file))
      } catch (err) {
        if (err instanceof KeyError) throw err
        const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
        checked.push({ file, sha256, stats: null, found: [], error: errorText(err) })
      }
      print(checked[checked.length - 1])
    }
  } catch (err) {
    if (!(err instanceof KeyError)) throw err
    console.log(`::error::${err.message}; Secret VT_API_KEY prüfen`)
    process.exit(1)
  }
  if (hashes) checked.forEach(print)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report(checked))
  const malicious = checked.flatMap((c) => c.found.filter((f) => f.category === 'malicious').map((f) => `${path.basename(c.file)}: ${f.engine} ${f.result}`))
  for (const c of checked) for (const f of c.found.filter((x) => x.category === 'suspicious')) console.log(`::warning::${path.basename(c.file)}: ${f.engine} hält die Datei für verdächtig (${f.result})`)
  if (malicious.length && process.env.VT_PRUEFUNG === 'warnen') {
    console.log(`::warning::VirusTotal meldet Schadsoftware; VT_PRUEFUNG=warnen, deshalb nur eine Warnung:\n${malicious.join('\n')}`)
  } else if (malicious.length) {
    console.log(`::error::VirusTotal meldet Schadsoftware${hashes ? '' : ', das Release bleibt ein Entwurf'}:\n${malicious.join('\n')}`)
    process.exit(1)
  }
  // Der Nachscan hat nur den Zweck, etwas zu melden: Ohne ein einziges Ergebnis bliebe sein Ausfall sonst unbemerkt (#1190)
  if (hashes && checked.every((c) => c.error)) {
    console.log('::error::Keine Datei wurde bei VirusTotal geprüft')
    process.exit(1)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
