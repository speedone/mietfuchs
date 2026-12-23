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
// aufhalten, ein Treffer schon, auch ein älterer. Der Nachscan wird dagegen rot, wenn er gar kein Ergebnis bekommt
// (#1190). Das kostenlose Konto erlaubt vier Anfragen je Minute; das Skript wartet entsprechend.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const API = 'https://www.virustotal.com/api/v3'
// Bis hierhin nimmt /files direkt an, größere Dateien gehen über eine eigene Upload-Adresse (bis 650 MB)
const DIRECT_LIMIT = 32 * 1024 * 1024
const PAUSE_MS = 16_000
// Fristen des Nachscans ab Beginn, für alle Dateien zusammen (#1190): Je Datei eine halbe Stunde sprengte die Stunde des
// wöchentlichen Laufs. Bis zur ersten wird angefordert und abgefragt, bis zur zweiten der letzte bekannte Stand geholt.
const ANALYSIS_TIMEOUT_MS = 35 * 60_000
const TOTAL_TIMEOUT_MS = 45 * 60_000
// Beim Release je hochgeladener Datei
const UPLOADED_TIMEOUT_MS = 30 * 60_000
const REQUEST_TIMEOUT_MS = 60_000
const UPLOAD_TIMEOUT_MS = 15 * 60_000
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

/** @typedef {{ file: string, sha256: string, stats: Record<string, number> | null, found: { engine: string, category: 'malicious' | 'suspicious', result: string }[], error?: string, analysedOn?: string, reason?: string }} Checked */

/**
 * Bericht als Markdown für die Zusammenfassung des Jobs.
 * @param {Checked[]} checked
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
 * `until`: ab dann keine Anfrage und kein Warten auf eine freie mehr.
 * @typedef {{ until?: number, fetch: (url: string, init?: RequestInit) => Promise<Response>, sleep: (ms: number) => Promise<unknown>, now: () => number }} Io
 */
/** @type {Io} */
const REAL = { fetch: (url, init) => fetch(url, init), sleep, now: Date.now }

/** @param {string} key @param {string} url @param {RequestInit} [init] @param {Io} [io] */
async function vt(key, url, init = {}, io = REAL) {
  const until = io.until ?? Infinity
  for (let attempt = 1; ; attempt++) {
    if (io.now() >= until) throw new Error('Zeitgrenze erreicht')
    const res = await io.fetch(url, { ...init, headers: { 'x-apikey': key, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(init.body ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS) })
    // Zu viele Anfragen: kurz warten und erneut
    if (res.status === 429 && attempt < 5 && io.now() + 60_000 < until) {
      await io.sleep(60_000)
      continue
    }
    if (res.status === 401) throw new KeyError('VirusTotal lehnt den Schlüssel ab (HTTP 401)')
    return res
  }
}

/**
 * Der gespeicherte Stand einer Datei; `null` ohne abgeschlossene Analyse.
 * @param {any} body @param {string} file @param {string} sha256
 * @returns {Checked | null}
 */
function stored(body, file, sha256) {
  const attrs = body?.data?.attributes ?? {}
  const at = Number(attrs.last_analysis_date) * 1000
  if (!(at > 0) || !attrs.last_analysis_results) return null
  return { file, sha256, stats: attrs.last_analysis_stats ?? null, found: findings(attrs.last_analysis_results), analysedOn: new Date(at).toISOString().slice(0, 10) }
}

/**
 * Eine abgeschlossene Analyse; ohne Ergebnisse je Scanner sagt sie nichts und gilt nicht als sauber.
 * @param {any} attrs @param {string} file @param {string} sha256
 * @returns {Checked}
 */
function completed(attrs, file, sha256) {
  if (!attrs.results) throw new Error('Analyse ohne Ergebnis')
  return { file, sha256, stats: attrs.stats ?? null, found: findings(attrs.results) }
}

const isHit = (/** @type {Checked} */ c) => c.found.some((f) => f.category === 'malicious')

/** @param {string} key @param {string} file @param {Io} io @returns {Promise<Checked>} */
async function check(key, file, io) {
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  const known = await vt(key, `${API}/files/${sha256}`, {}, io)
  await io.sleep(PAUSE_MS)
  if (known.ok) {
    const before = stored(await known.json(), file, sha256)
    if (before) {
      // Ein alter Treffer kann inzwischen behoben sein (gemeldeter Fehlalarm): dann neu analysieren statt das alte Ergebnis
      // zu übernehmen, sonst hülfe „Re-run failed jobs“ nie. Kommt dabei nichts heraus, bleibt der Treffer bestehen: Ein
      // Ausfall des Dienstes darf keine gemeldete Datei durchlassen (#1190).
      if (isHit(before)) {
        const [again] = await recheckAll(key, [{ sha256, name: file }], io)
        return again.error ? { ...before, reason: again.error } : again
      }
      return { file, sha256, stats: before.stats, found: before.found }
    }
  } else if (known.status === 403) throw new KeyError('VirusTotal lehnt den Schlüssel ab (HTTP 403)')
  else if (known.status !== 404) throw new Error(`Abfrage HTTP ${known.status}`)

  const size = fs.statSync(file).size
  let target = `${API}/files`
  if (size > DIRECT_LIMIT) {
    const res = await vt(key, `${API}/files/upload_url`, {}, io)
    if (!res.ok) throw new Error(`Upload-Adresse HTTP ${res.status}`)
    target = /** @type {any} */ (await res.json()).data
    await io.sleep(PAUSE_MS)
  }
  const form = new FormData()
  form.append('file', new Blob([fs.readFileSync(file)]), path.basename(file))
  const up = await vt(key, target, { method: 'POST', body: form }, io)
  if (!up.ok) throw new Error(`Hochladen HTTP ${up.status}`)
  const id = /** @type {any} */ (await up.json()).data?.id
  if (!id) throw new Error('keine Analyse-ID')
  const until = io.now() + UPLOADED_TIMEOUT_MS
  for (;;) {
    await io.sleep(PAUSE_MS)
    const res = await vt(key, `${API}/analyses/${id}`, {}, io)
    // Direkt nach dem Hochladen kennt VirusTotal die Analyse manchmal noch nicht (v0.15.2: server.mjs, HTTP 404)
    if (res.status === 404 && io.now() < until) continue
    if (!res.ok) throw new Error(`Analyse HTTP ${res.status}`)
    const attrs = /** @type {any} */ (await res.json()).data?.attributes ?? {}
    if (attrs.status === 'completed') return completed(attrs, file, sha256)
    if (io.now() > until) throw new Error('Analyse nicht rechtzeitig fertig')
  }
}

/**
 * Nachscan bekannter Dateien über ihre Prüfsumme: VirusTotal analysiert sie mit dem heutigen Stand der Scanner neu,
 * ohne dass jemand sie herunterlädt (ein Download zählte auf der Website mit). Erst alle anfordern, dann gemeinsam
 * abwarten (#1190). Wird eine Analyse nicht fertig, zählt der letzte bekannte Stand, mit seinem Datum. `onResult` bekommt
 * jedes Ergebnis sofort, damit ein Treffer auch nach einem Abbruch im Protokoll steht.
 * @param {string} key @param {{ sha256: string, name: string }[]} targets @param {Io} [io] @param {(c: Checked) => void} [onResult]
 * @returns {Promise<Checked[]>} in der Reihenfolge der Dateien
 */
export async function recheckAll(key, targets, io = REAL, onResult = () => {}) {
  const start = io.now()
  const ask = { ...io, until: start + ANALYSIS_TIMEOUT_MS }
  /** @type {Checked[]} */
  const done = []
  /** @type {Map<number, string>} */
  const waiting = new Map()
  /** @type {Map<number, string>} */
  const why = new Map()
  const settle = (/** @type {number} */ i, /** @type {Checked} */ c) => { done[i] = c; onResult(c) }
  for (const [i, { sha256 }] of targets.entries()) {
    try {
      const res = await vt(key, `${API}/files/${sha256}/analyse`, { method: 'POST' }, ask)
      if (!res.ok) throw new Error(res.status === 404 ? 'VirusTotal kennt die Datei nicht' : `Neuanalyse HTTP ${res.status}`)
      const id = /** @type {any} */ (await res.json())?.data?.id
      if (!id) throw new Error('keine Analyse-ID')
      waiting.set(i, id)
    } catch (err) {
      if (err instanceof KeyError) throw err
      why.set(i, errorText(err))
    }
    await io.sleep(PAUSE_MS)
  }
  while (waiting.size > 0 && io.now() < ask.until) {
    for (const [i, id] of [...waiting]) {
      const { name, sha256 } = targets[i]
      await io.sleep(PAUSE_MS)
      try {
        const res = await vt(key, `${API}/analyses/${id}`, {}, ask)
        // Direkt nach dem Anfordern kennt VirusTotal die Analyse manchmal noch nicht; ein Aussetzer heilt in der nächsten Runde
        if (!res.ok) continue
        const attrs = /** @type {any} */ (await res.json())?.data?.attributes ?? {}
        if (attrs.status !== 'completed') continue
        settle(i, completed(attrs, name, sha256))
        waiting.delete(i)
      } catch (err) {
        if (err instanceof KeyError) throw err
      }
    }
  }
  for (const i of waiting.keys()) why.set(i, 'neue Analyse nicht rechtzeitig fertig')
  for (const [i, reason] of why) {
    const { sha256, name } = targets[i]
    await io.sleep(PAUSE_MS)
    const last = await lastKnown(key, sha256, name, { ...io, until: start + TOTAL_TIMEOUT_MS })
    settle(i, last ? { ...last, reason } : { file: name, sha256, stats: null, found: [], error: reason })
  }
  return done
}

/**
 * Der letzte bekannte Stand einer Datei, wenn er noch etwas aussagt.
 * @param {string} key @param {string} sha256 @param {string} name @param {Io} io
 * @returns {Promise<Checked | null>}
 */
async function lastKnown(key, sha256, name, io) {
  try {
    const res = await vt(key, `${API}/files/${sha256}`, {}, io)
    const c = res.ok ? stored(await res.json(), name, sha256) : null
    // Ein alter Treffer zählt immer: „Nicht geprüft“ ließe eine gemeldete Datei durch
    return c?.analysedOn && (isHit(c) || io.now() - Date.parse(c.analysedOn) <= STALE_MS) ? c : null
  } catch (err) {
    if (err instanceof KeyError) throw err
    return null
  }
}

/** @param {Checked} c */
function print(c) {
  const name = path.basename(c.file)
  if (c.error) { console.log(`::warning::${name} nicht bei VirusTotal geprüft: ${c.error}`); return }
  const result = c.found.length ? c.found.map((f) => `${f.engine} ${f.category} ${f.result}`).join('; ') : 'sauber'
  console.log(`${name}: ${result}${c.analysedOn ? ` (Stand ${c.analysedOn}; ${c.reason})` : ''}`)
}

/**
 * Der ganze Lauf; Rückgabe ist der Exit-Code.
 * @param {string[]} args @param {Record<string, string | undefined>} env @param {Io} [io]
 * @returns {Promise<number>}
 */
export async function run(args, env, io = REAL) {
  const hashes = args[0] === '--hash' ? args.slice(1).map((a) => { const i = a.indexOf(':'); return { sha256: a.slice(0, i), name: a.slice(i + 1) } }) : null
  const files = hashes ? hashes.map((h) => h.name) : args
  if (!files.length) {
    console.error('Aufruf: node scripts/virustotal-check.mjs <Datei> [<Datei> …]')
    return 2
  }
  const key = env.VT_API_KEY
  if (!key) {
    console.log(`::${hashes ? 'error' : 'warning'}::VT_API_KEY fehlt; die Dateien wurden nicht bei VirusTotal geprüft.`)
    return hashes ? 1 : 0
  }
  if (hashes?.some((h) => !/^[0-9a-f]{64}$/.test(h.sha256) || !h.name)) {
    console.error('Aufruf: --hash <sha256>:<Name> …')
    return 2
  }
  const missing = hashes ? [] : files.filter((f) => !fs.existsSync(f))
  if (missing.length) {
    console.log(`::error::Für die Prüfung bei VirusTotal fehlt ${missing.join(', ')}`)
    return 1
  }
  /** @type {Checked[]} */
  const checked = []
  const add = (/** @type {Checked} */ c) => { checked.push(c); print(c) }
  let keyError = ''
  try {
    if (hashes) await recheckAll(key, hashes, io, add)
    else for (const file of files) {
      try {
        add(await check(key, file, io))
      } catch (err) {
        if (err instanceof KeyError) throw err
        const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
        add({ file, sha256, stats: null, found: [], error: errorText(err) })
      }
    }
  } catch (err) {
    if (!(err instanceof KeyError)) throw err
    keyError = `${err.message}; Secret VT_API_KEY prüfen`
  }
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, report(checked))
  for (const c of checked) for (const f of c.found.filter((x) => x.category === 'suspicious')) console.log(`::warning::${path.basename(c.file)}: ${f.engine} hält die Datei für verdächtig (${f.result})`)
  const malicious = checked.flatMap((c) => c.found.filter((f) => f.category === 'malicious').map((f) => `${path.basename(c.file)}: ${f.engine} ${f.result}`))
  const tolerated = env.VT_PRUEFUNG === 'warnen'
  if (malicious.length && tolerated) console.log(`::warning::VirusTotal meldet Schadsoftware; VT_PRUEFUNG=warnen, deshalb nur eine Warnung:\n${malicious.join('\n')}`)
  else if (malicious.length) console.log(`::error::VirusTotal meldet Schadsoftware${hashes ? '' : ', das Release bleibt ein Entwurf'}:\n${malicious.join('\n')}`)
  if (keyError) console.log(`::error::${keyError}`)
  // Der Nachscan hat nur den Zweck, etwas zu melden: Ohne ein einziges Ergebnis bliebe sein Ausfall sonst unbemerkt (#1190)
  const nothing = !!hashes && !keyError && checked.every((c) => c.error)
  if (nothing) console.log('::error::Keine Datei wurde bei VirusTotal geprüft')
  return keyError || nothing || (malicious.length && !tolerated) ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await run(process.argv.slice(2), process.env)
