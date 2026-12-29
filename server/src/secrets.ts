// API-Schlüssel externer KI-Dienste (#18). Bewusst getrennt von der db.json: Sie gehen nie an
// den Browser und nicht ins Backup-ZIP, das schnell in einer Cloud oder auf einem USB-Stick
// landet. Nach dem Wiederherstellen auf einem anderen Rechner trägt man den Schlüssel dort neu
// ein. Unter Unix ist die Datei nur für den eigenen Benutzer lesbar (0600).
//
// Je Einstellungs-Platz ein Schlüssel: `text` (Standard) und `images` (eigener Anbieter für
// Fotos und Scans). Für `text` kann der Betreiber den Schlüssel auch über die Umgebung festlegen,
// dann gilt er vor dem gespeicherten und lässt sich in der Oberfläche nicht ändern:
// - NKA_AI_API_KEY enthält den Schlüssel selbst,
// - NKA_AI_API_KEY_FILE den Pfad einer Datei mit dem Schlüssel, etwa eines Docker- oder
//   Compose-Secrets unter /run/secrets/. Die Endung _FILE folgt der Konvention offizieller
//   Docker-Images wie postgres und mysql, ebenso, dass nicht beide zugleich gesetzt sein dürfen.
// Gelesen wird die Umgebung einmal beim Start (`checkKeyEnvironment`).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { addressId } from '../../shared/aiAddress.ts'
import type { AiKeyInfo, AiSlotName } from '../../shared/types.ts'
import { isHttpUrl, SLOTS } from './ai/settings.ts'
import { RouteProblem } from './requestContext.ts'
import { DATA_DIR } from './store.ts'

// Die Rohdaten aus secrets.json: je Platz ein Schlüssel, aber ungeprüft, wie sie auf der
// Platte stehen. Eine von Hand verdorbene Datei (siehe Tests dazu) darf den Start nicht stören.
type StoredSecrets = Record<string, unknown>

const FILE = path.join(DATA_DIR, 'secrets.json')
const MAX_KEY_LENGTH = 4096
const KEY_ENV = 'NKA_AI_API_KEY'
const KEY_FILE_ENV = 'NKA_AI_API_KEY_FILE'

// Nur druckbares ASCII: Ein aus einer Webseite kopierter Schlüssel kann unsichtbare Zeichen
// enthalten, die node:http im Header ablehnt. Die Meldung „nicht erreichbar“ schickte den Nutzer
// dann an die falsche Stelle.
const validFormat = (key: string): boolean => key.length <= MAX_KEY_LENGTH && /^[\x21-\x7e]+$/.test(key)

let cache: StoredSecrets | null = null
let unreadable = false

function read(): StoredSecrets {
  if (cache) return cache
  let parsed: unknown = null
  try {
    parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    unreadable = false
  } catch (err) {
    // Gibt es die Datei nicht, gibt es eben keine Schlüssel. War sie nur vorübergehend nicht
    // lesbar (etwa durch einen Virenscanner), darf ein späteres Speichern den anderen Platz
    // nicht überschreiben: Dann merkt sich `unreadable` das, und `write` verweigert.
    unreadable = (err as NodeJS.ErrnoException).code !== 'ENOENT'
  }
  if (unreadable) return {}
  // Ein geparstes `null` ist gültiges JSON, aber kein Objekt. Es zählt wie eine fehlende Datei:
  // ein leerer Schlüsselspeicher, kein Fehler.
  cache = (parsed as StoredSecrets | null) ?? {}
  return cache
}

// Vergisst den gelesenen Stand: nach einem Kopieren der Datei an allen Wegen vorbei (Umzug, index.ts), sonst gälte bis
// zum Neustart der Stand von vorher (Sicherheitsdurchsicht K1 zu #801, PR 8).
export function forgetSecretsCache(): void {
  cache = null
  unreadable = false
}

function write(data: StoredSecrets): void {
  if (unreadable) {
    throw fail(503, 'Die Datei mit den Schlüsseln lässt sich gerade nicht lesen. Bitte später erneut versuchen.')
  }
  const tmp = `${FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(tmp, FILE)
  try {
    fs.chmodSync(FILE, 0o600)
  } catch {
    // Windows kennt keine Unix-Rechte
  }
  cache = data
}

// Schlüssel aus der Umgebung, wie ihn `envKeyState` zwischenspeichert: der Wert selbst und die
// Variable, die ihn festgelegt hat (für die Meldung, dass ein Platz über die Umgebung fixiert ist).
type EnvKeyState = { key: string, variable: string | null }

// Schlüssel aus der Umgebung als { key, variable }. Wirft mit einer Meldung für das Startprotokoll,
// die den Schlüssel selbst nie enthält.
function loadEnvKey(): EnvKeyState {
  const direct = process.env[KEY_ENV]?.trim()
  const file = process.env[KEY_FILE_ENV]?.trim()
  if (direct && file) throw new Error(`${KEY_ENV} und ${KEY_FILE_ENV} sind beide gesetzt. Bitte nur eine der beiden Variablen verwenden.`)
  if (direct) {
    if (!validFormat(direct)) throw new Error(`${KEY_ENV} hat ein ungültiges Format (Leerzeichen, Zeilenumbruch oder zu lang).`)
    return { key: direct, variable: KEY_ENV }
  }
  if (!file) return { key: '', variable: null }
  let content
  try {
    content = fs.readFileSync(file, 'utf8')
  } catch (err) {
    throw new Error(`${KEY_FILE_ENV} zeigt auf ${file}, die Datei lässt sich aber nicht lesen (${(err as NodeJS.ErrnoException).code ?? (err as NodeJS.ErrnoException).message}).`)
  }
  const key = content.trim() // Zeilenumbruch am Ende, wie ihn `echo … > datei` schreibt
  if (!key) throw new Error(`Die Datei ${file} aus ${KEY_FILE_ENV} ist leer.`)
  if (!validFormat(key)) throw new Error(`Die Datei ${file} aus ${KEY_FILE_ENV} hat ein ungültiges Format. Sie darf nur den Schlüssel enthalten, in einer Zeile.`)
  return { key, variable: KEY_FILE_ENV }
}

let envState: EnvKeyState | null = null
const envKeyState = (): EnvKeyState => (envState ??= loadEnvKey())

// Beim Start aufrufen: liefert eine Fehlermeldung, wenn die Umgebung unbrauchbar ist, sonst null
export function checkKeyEnvironment(): string | null {
  try {
    envKeyState()
    return null
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}

// Name der Umgebungsvariable, die den Schlüssel dieses Platzes festlegt, sonst null
const envVariableFor = (slot: AiSlotName): string | null => (slot === 'text' ? envKeyState().variable : null)

// Zu welcher Adresse der gespeicherte Schlüssel gehört (#1527), neben ihm unter `keyUrls`: So lenkt ihn kein Weg um, der die
// Adresse in der Datenbank ändert (Einstellungen, Backup, Rücksprung, Vorversion). `text` und `images` bleiben der bloße
// Schlüssel, damit eine ältere Version sie nach einem Downgrade weiter liest.
const URLS_KEY = 'keyUrls'
const storedKey = (slot: AiSlotName): string => {
  const stored = read()[slot]
  return typeof stored === 'string' ? stored : ''
}
function keyUrls(): Record<string, unknown> {
  const urls = read()[URLS_KEY]
  return typeof urls === 'object' && urls !== null && !Array.isArray(urls) ? { ...urls } : {}
}
const keyUrl = (slot: AiSlotName): string => {
  const url = keyUrls()[slot]
  return typeof url === 'string' ? url : ''
}

// Der Schlüssel für eine Anfrage an `url`. Gehört der gespeicherte zu einer anderen Adresse, gibt es keinen. Der aus der
// Umgebung gilt für jede: Den Ort dazu legt der Betreiber mit NKA_AI_URL fest.
export function getKey(slot: AiSlotName, url: string): string {
  if (envVariableFor(slot)) return envKeyState().key
  const owner = keyUrl(slot)
  return owner !== '' && owner === addressId(url) ? storedKey(slot) : ''
}

// Schlüssel von vor #1527 stehen ohne Adresse da: Sie gehören zu der, die jetzt eingestellt ist. Nur beim Start und nach dem
// Umzug gerufen, nie nach einem Backup, sonst bände das ihn an eine fremde. Lässt sich die Datei nicht schreiben, gilt es
// bis zum nächsten Start. Ein Schlüssel ohne eingestellten Anbieter gehört zu keiner und ist neu einzugeben.
export function bindOldKeys(urls: Record<AiSlotName, string | null>): void {
  const known = keyUrls()
  const missing = SLOTS.filter((slot) => storedKey(slot) !== '' && !Object.hasOwn(known, slot))
  if (missing.length === 0) return
  const next = { ...read(), [URLS_KEY]: { ...known, ...Object.fromEntries(missing.map((slot) => [slot, addressId(urls[slot] ?? '')])) } }
  try {
    write(next)
  } catch (err) {
    cache = next
    console.error(`Die Adresse zum KI-Schlüssel ließ sich nicht speichern: ${err instanceof Error ? err.message : String(err)}`)
  }
}

// Die letzten vier Zeichen zum Wiedererkennen, bei kurzen Schlüsseln nichts: Dort verrieten sie
// zu viel
const HINT_MIN_LENGTH = 12
const hintFor = (key: string): string => (key.length >= HINT_MIN_LENGTH ? `…${key.slice(-4)}` : '')

// Fehler mit Meldung für die Oberfläche und `status` für die Route
const fail = (status: number, message: string) => new RouteProblem(status, message)

// Der Platz, wie die Route ihn mitbringt: eine Angabe von außen, also `unknown`. Welche es gibt,
// sagt `AiSlotName` in shared/types.ts; die Liste dazu steht einmal im Server (SLOTS in
// ai/settings.ts) und ist danach typisiert. Der gefundene Eintrag stammt aus dieser Liste und
// ist deshalb ein Platzname, und zwar ohne Zusicherung und ohne ein Prädikat, das niemand prüft.
// Ein Platz, den es nicht gibt, bricht hier ab, statt eine Datei mit erfundenen Feldern anzulegen.
function changeableSlot(value: unknown): AiSlotName {
  const slot = SLOTS.find((known) => known === value)
  if (!slot) throw fail(400, 'Unbekannter Platz für den Schlüssel.')
  const variable = envVariableFor(slot)
  if (variable) throw fail(409, `Der Schlüssel ist über die Umgebungsvariable ${variable} festgelegt.`)
  return slot
}

// `url`: die Adresse, für die der Schlüssel eingegeben ist; fehlt sie (älterer Tab, Skript), die eingestellte `current`
export function setKey(requested: unknown, key: unknown, url: unknown, current: Record<AiSlotName, string | null>): void {
  const slot = changeableSlot(requested)
  const value = typeof key === 'string' ? key.trim() : ''
  if (!value) throw fail(400, 'Bitte einen Schlüssel eingeben.')
  if (!validFormat(value)) throw fail(400, 'Der Schlüssel hat ein ungültiges Format.')
  if (url !== undefined && url !== null && !(typeof url === 'string' && isHttpUrl(url))) throw fail(400, 'Die Adresse zum Schlüssel muss mit http:// oder https:// beginnen.')
  const owner = addressId(typeof url === 'string' ? url : current[slot] ?? '')
  write({ ...read(), [slot]: value, [URLS_KEY]: { ...keyUrls(), [slot]: owner } })
}

export function deleteKey(requested: unknown): void {
  const slot = changeableSlot(requested)
  const { [slot]: _removed, ...rest } = read()
  const { [slot]: _url, ...urls } = keyUrls()
  write({ ...rest, [URLS_KEY]: urls })
}

// Was die Oberfläche erfahren darf: ob ein Schlüssel gesetzt ist, ein Hinweis zum
// Wiedererkennen und welche Umgebungsvariable ihn gegebenenfalls festlegt. Die Gestalt dazu
// steht in shared/types.ts, damit Server und Oberfläche dasselbe meinen; die Plätze einzeln
// aufzuzählen ist Absicht, denn so meldet der Übersetzer einen neuen Platz, statt ihn hier
// stillschweigend wegzulassen.
export function keyInfo(): Record<AiSlotName, AiKeyInfo> {
  return { text: infoFor('text'), images: infoFor('images') }
}

function infoFor(slot: AiSlotName): AiKeyInfo {
  const fromEnv = envVariableFor(slot)
  const key = fromEnv ? envKeyState().key : storedKey(slot)
  return { set: Boolean(key), hint: hintFor(key), fromEnv, ...(key && !fromEnv ? { url: keyUrl(slot) } : {}) }
}

// ---------- Abo-Adresse des Kalenders (#801, PR 8, Entwurf 9.4) ----------
//
// Das Geheimnis der Adresse `/api/calendar/<Geheimnis>.ics` steht hier, nicht in der Datenbank: nicht im Backup, nicht im
// Journal, nicht in einer Vorversion. So holt kein Rücksprung, kein Wiederherstellen und keine Vorversion eine ungültig
// gemachte Adresse zurück, und ein weitergegebenes Backup verrät sie nicht. Nicht in zugang.json: Die Datei gehört der
// Anmeldung, ihre unbekannten Felder gehen beim Zurückschreiben verloren, und ein Zurücksetzen des Passworts soll das Abo
// nicht abschalten. Der Umzug ins Programmfenster nimmt secrets.json mit (index.ts), das Abo also auch.
//
// Gespeichert ist nur der SHA-256 (hex) des Geheimnisses; das Geheimnis selbst sieht nur die Antwort auf das Erzeugen.
// 32 Zufallsbytes aus node:crypto (256 Bit) als 64 Zeichen hex, klein: Die Vorschaltung der Anmeldung vergleicht Pfade
// klein geschrieben, und hex bleibt dabei, wie es ist.
const FEED_KEY = 'calendarFeed'
export const CALENDAR_SECRET = /^[0-9a-f]{64}$/

const sha256 = (text: string): Buffer => createHash('sha256').update(text, 'utf8').digest()
function storedFeedHash(): Buffer | null {
  const entry = read()[FEED_KEY]
  const hash = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>).sha256 : null
  return typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash) ? Buffer.from(hash, 'hex') : null
}

export const calendarFeedEnabled = (): boolean => storedFeedHash() !== null

// Legt ein neues Geheimnis an (ein vorhandenes gilt danach nicht mehr) und gibt es einmal zurück.
export function renewCalendarFeed(): string {
  const secret = randomBytes(32).toString('hex')
  write({ ...read(), [FEED_KEY]: { sha256: sha256(secret).toString('hex'), createdAt: new Date().toISOString() } })
  return secret
}

export function removeCalendarFeed(): void {
  const { [FEED_KEY]: _removed, ...rest } = read()
  write(rest)
}

// Zeitkonstant: verglichen werden immer zwei SHA-256 gleicher Länge, auch ohne eingeschaltetes Abo.
export function calendarFeedMatches(secret: string): boolean {
  const stored = storedFeedHash()
  const given = sha256(secret)
  const same = timingSafeEqual(given, stored ?? Buffer.alloc(32))
  return stored !== null && same && CALENDAR_SECRET.test(secret)
}

// ---------- Verbindung zu Paperless-ngx (#1246) ----------
//
// Adresse, Schlüssel und Auswahl stehen zusammen hier, nicht in der Datenbank. So passt der Schlüssel immer zu der
// Adresse, für die er eingegeben wurde: Kein Rücksprung, kein Backup und keine Vorversion kann ihn an eine andere
// schicken oder das regelmäßige Abholen wieder einschalten. An den Browser geht nur, ob es ihn gibt (`archiveKeyHint`).
const ARCHIVE_KEY = 'documentArchive'
export type ArchiveConnection = {
  url: string
  token: string
  tagId: number | null
  tagName: string
  doneTagId: number | null
  doneTagName: string
  autoFetch: boolean
}

export function archiveConnection(): ArchiveConnection | null {
  const entry = read()[ARCHIVE_KEY]
  if (typeof entry !== 'object' || entry === null) return null
  const e = entry as Record<string, unknown>
  const id = (value: unknown): number | null => (Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : null)
  const name = (value: unknown): string => (typeof value === 'string' ? value : '')
  if (typeof e.url !== 'string' || typeof e.token !== 'string' || !/^https?:\/\//.test(e.url) || !validFormat(e.token)) return null
  return { url: e.url, token: e.token, tagId: id(e.tagId), tagName: name(e.tagName), doneTagId: id(e.doneTagId), doneTagName: name(e.doneTagName), autoFetch: e.autoFetch === true }
}

export function setArchiveConnection(connection: ArchiveConnection): void {
  write({ ...read(), [ARCHIVE_KEY]: connection })
}

export function removeArchiveConnection(): void {
  const { [ARCHIVE_KEY]: _removed, ...rest } = read()
  write(rest)
}

export const archiveKeyHint = (connection: ArchiveConnection): string => hintFor(connection.token)

// Ein eingegebener Schlüssel, geprüft; `Token …` davor kommt beim Kopieren aus einer Anleitung mit.
export function acceptArchiveToken(value: unknown): string {
  const token = typeof value === 'string' ? value.trim().replace(/^Token\s+/i, '') : ''
  if (!token) throw fail(400, 'Bitte tragen Sie den Schlüssel aus Paperless-ngx ein.')
  if (!validFormat(token)) throw fail(400, 'Der Schlüssel hat ein ungültiges Format. Kopieren Sie ihn in Paperless-ngx noch einmal.')
  return token
}
