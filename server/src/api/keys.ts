// Zugänge für andere Programme (#1244): der Kern ohne Express. Datei, Schlüssel, Rechte und neutrale Bezeichnungen;
// Vorschaltung und Routen in keysServer.ts, die Entscheidung über Pfade in access.ts (`gate`).
//
// - **Gespeichert in `schnittstelle.json` im Datenordner**, wie zugang.json nie in Datenbank, Backup, Vorversion oder
//   Umzug: Ein eingespieltes Backup macht einen widerrufenen Schlüssel nicht wieder gültig.
// - **Vom Schlüssel steht dort nur sein SHA-256.** 256 Bit Zufall brauchen kein scrypt (wie die Geräteschlüssel).
// - **Eine beschädigte Datei öffnet nichts**: Ein einziger ungültiger Eintrag, und kein Zugang gilt.
// - Bezeichnungen wie „Mieter A“ stehen je Zugang in der Reihenfolge, in der er die Datensätze zuerst sah. Es kommt nur
//   hinten etwas dazu: Ein gelöschtes Mietverhältnis gibt seinen Buchstaben nie an ein anderes weiter, und Lücken verraten
//   nichts über Objekte, die der Zugang nicht sieht.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { ACCESS_KEY_KINDS, ACCESS_KEY_NAME_MAX, isKeyPermission, KEY_PERMISSIONS, type AccessKeyInfo, type AccessKeyInput, type AccessKeyKind, type KeyPermission } from '../../../shared/accessKeys.ts'

export const KEYS_FILE = 'schnittstelle.json'
export const MAX_KEYS = 50
// Erkennbar, damit ein Schlüssel in einem Skript oder einer Suche nach Geheimnissen auffällt
export const KEY_PREFIX = 'mietfuchs_'
const KEY_SHAPE = /^mietfuchs_[A-Za-z0-9_-]{43}$/
const LAST_USED_EVERY_MS = 60 * 60_000

export type LabelKind = 'property' | 'unit' | 'tenancy'
type Labels = Record<LabelKind, string[]>
export type StoredKey = {
  id: string
  name: string
  kind: AccessKeyKind
  keyHash: string
  permissions: KeyPermission[]
  properties: 'all' | string[]
  expiresOn: string | null
  createdAt: string
  lastUsedAt: string | null
  labels: Labels
}

// Ein Satz für den Nutzer mit dem Status der Antwort
export class KeyProblem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const newKey = (): string => KEY_PREFIX + crypto.randomBytes(32).toString('base64url')
const digest = (value: string): Buffer => crypto.createHash('sha256').update(value).digest()
export const keyHashOf = (key: string): string => digest(key).toString('hex')

// Der Wert hinter `Bearer`; `null` ohne Angabe oder mit einem anderen Verfahren (Basic eines Proxys)
export function bearerOf(authorization: string | undefined): string | null {
  return /^bearer +(\S+) *$/i.exec(authorization ?? '')?.[1] ?? null
}
// Trägt die Anfrage einen Schlüssel von hier, gleich ob er gilt? Dann ist sie von einem Programm (`gate` in access.ts)
export const carriesKey = (authorization: string | undefined): boolean => bearerOf(authorization)?.startsWith(KEY_PREFIX) === true

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')
const isTimestamp = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const at = Date.parse(`${v}T00:00:00Z`)
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === v
}

function storedKeyOf(v: unknown): StoredKey | null {
  if (!isObject(v)) return null
  const { id, name, kind, keyHash, permissions, properties, expiresOn, createdAt, lastUsedAt, labels } = v
  if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) return null
  if (typeof name !== 'string' || name === '' || [...name].length > ACCESS_KEY_NAME_MAX) return null
  const known = ACCESS_KEY_KINDS.find((k) => k === kind)
  if (known === undefined || typeof keyHash !== 'string' || !/^[0-9a-f]{64}$/.test(keyHash)) return null
  if (!isStrings(permissions) || !(properties === 'all' || isStrings(properties))) return null
  if (!(expiresOn === null || isDay(expiresOn)) || !isTimestamp(createdAt) || !(lastUsedAt === null || isTimestamp(lastUsedAt))) return null
  if (!isObject(labels) || !isStrings(labels.property) || !isStrings(labels.unit) || !isStrings(labels.tenancy)) return null
  return {
    id, name, kind: known, keyHash,
    // Ein Recht, das diese Fassung nicht kennt, gilt nicht
    permissions: KEY_PERMISSIONS.filter((p) => permissions.includes(p)),
    properties, expiresOn, createdAt, lastUsedAt,
    labels: { property: labels.property, unit: labels.unit, tenancy: labels.tenancy },
  }
}

type Loaded = { state: 'ok' | 'corrupt' | 'unreadable', keys: StoredKey[] }
export function readKeysFile(dataDir: string): Loaded {
  let text: string
  try {
    text = fs.readFileSync(path.join(dataDir, KEYS_FILE), 'utf8')
  } catch (err) {
    return { state: (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'ok' : 'unreadable', keys: [] }
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (isObject(parsed) && parsed.version === 1 && Array.isArray(parsed.keys)) {
      const keys = parsed.keys.map(storedKeyOf)
      const valid = keys.filter((k) => k !== null)
      if (valid.length === keys.length && new Set(valid.map((k) => k.id)).size === keys.length) return { state: 'ok', keys: valid }
    }
  } catch {
    // unten
  }
  return { state: 'corrupt', keys: [] }
}

function writeKeysFile(dataDir: string, keys: readonly StoredKey[]): void {
  const file = path.join(dataDir, KEYS_FILE)
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, keys }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(tmp, file)
  try {
    fs.chmodSync(file, 0o600)
  } catch {
    // Windows kennt keine Unix-Rechte
  }
}

// Steuer- und Formatzeichen (auch Richtungswechsel) fallen weg: Der Name steht später im Verlauf
const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/ +/g, ' ').trim() : '')

// Die Angaben beim Anlegen, geprüft. `propertyIds`: die Objekte, die es gibt.
export function keyInputOf(body: unknown, { today, propertyIds, takenNames }: { today: string, propertyIds: readonly string[], takenNames: readonly string[] }): AccessKeyInput {
  const b = isObject(body) ? body : {}
  const name = cleanName(b.name)
  if (name === '') throw new KeyProblem(400, 'Bitte geben Sie dem Zugang einen Namen, etwa den des Programms.')
  if ([...name].length > ACCESS_KEY_NAME_MAX) throw new KeyProblem(400, `Der Name darf höchstens ${ACCESS_KEY_NAME_MAX} Zeichen haben.`)
  if (takenNames.some((n) => n.toLowerCase() === name.toLowerCase())) throw new KeyProblem(409, 'Einen Zugang mit diesem Namen gibt es schon. Bitte wählen Sie einen anderen.')
  const kind = ACCESS_KEY_KINDS.find((k) => k === b.kind)
  if (kind === undefined) throw new KeyProblem(400, 'Bitte wählen Sie, wer den Zugang benutzt: ein anderes Programm oder eine KI.')
  if (!Array.isArray(b.permissions) || !b.permissions.every(isKeyPermission)) throw new KeyProblem(400, 'Eines der gewählten Rechte gibt es nicht. Bitte laden Sie die Seite neu.')
  const asked = new Set<KeyPermission>(b.permissions)
  if (asked.size === 0) throw new KeyProblem(400, 'Bitte wählen Sie mindestens ein Recht.')
  if (asked.has('names') || asked.has('bank')) asked.add('read')
  let properties: 'all' | string[]
  if (b.properties === 'all') properties = 'all'
  else if (isStrings(b.properties) && b.properties.length > 0) {
    if (!b.properties.every((id) => propertyIds.includes(id))) throw new KeyProblem(404, 'Eines der gewählten Objekte gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    properties = [...new Set(b.properties)]
  } else throw new KeyProblem(400, 'Bitte wählen Sie mindestens ein Objekt.')
  const expiresOn = b.expiresOn ?? null
  if (expiresOn !== null && !isDay(expiresOn)) throw new KeyProblem(400, 'Das Ablaufdatum ist kein gültiges Datum.')
  if (expiresOn !== null && expiresOn < today) throw new KeyProblem(400, 'Das Ablaufdatum liegt in der Vergangenheit.')
  return { name, kind, permissions: KEY_PERMISSIONS.filter((p) => asked.has(p)), properties, expiresOn }
}

// A bis Z, dann AA, AB … wie die Spalten einer Tabelle
export const letterOf = (i: number): string => (i < 26 ? '' : letterOf(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))
const LABEL_TEXT: Record<LabelKind, (i: number) => string> = {
  property: (i) => `Objekt ${i + 1}`,
  unit: (i) => `Einheit ${i + 1}`,
  tenancy: (i) => `Mieter ${letterOf(i)}`,
}

export type KeyMatch = { status: 'ok' | 'expired', key: StoredKey } | { status: 'invalid' }

export function createKeyStore({ dataDir, today, now = Date.now, logError = console.error }: { dataDir: string, today: () => string, now?: () => number, logError?: (line: string) => void }) {
  let loaded = readKeysFile(dataDir)
  if (loaded.state !== 'ok') logError(`${KEYS_FILE} im Datenordner lässt sich nicht lesen oder ist beschädigt. Bis auf Weiteres gilt kein Zugang für andere Programme.`)
  // Vorübergehend nicht lesbar (Virenscanner): beim nächsten Mal wieder versuchen, nie überschreiben
  const current = (): Loaded => {
    if (loaded.state === 'unreadable') loaded = readKeysFile(dataDir)
    return loaded
  }
  // Erst die Datei, dann der Speicher: Scheitert das Schreiben, bleibt beides, wie es war
  const save = (keys: StoredKey[]): void => {
    if (current().state === 'unreadable') throw new KeyProblem(503, `${KEYS_FILE} im Datenordner lässt sich gerade nicht lesen. Bitte versuchen Sie es später erneut.`)
    try {
      writeKeysFile(dataDir, keys)
    } catch (err) {
      logError(`${KEYS_FILE} ließ sich nicht schreiben: ${(err as Error).message}`)
      throw new KeyProblem(500, `Die Zugänge ließen sich nicht speichern (${KEYS_FILE} im Datenordner).`)
    }
    loaded = { state: 'ok', keys }
  }
  // Eine Angabe am Rand (letzte Nutzung, Bezeichnungen): Sie gilt im Speicher auch dann, wenn das Schreiben scheitert,
  // sonst versuchte es jede Anfrage erneut
  const saveQuietly = (keys: StoredKey[]): void => {
    loaded = { ...loaded, keys }
    try {
      writeKeysFile(dataDir, keys)
    } catch (err) {
      logError(`${KEYS_FILE} ließ sich nicht schreiben: ${(err as Error).message}`)
    }
  }
  const expired = (k: StoredKey): boolean => k.expiresOn !== null && k.expiresOn < today()
  // Zuletzt benutzt, im Speicher genau, in der Datei höchstens einmal je Stunde
  const usedAt = new Map<string, number>()
  const infoOf = (k: StoredKey): AccessKeyInfo => {
    const used = usedAt.get(k.id)
    return {
      id: k.id, name: k.name, kind: k.kind, permissions: k.permissions, properties: k.properties, expiresOn: k.expiresOn, expired: expired(k),
      createdAt: k.createdAt, lastUsedAt: used === undefined ? k.lastUsedAt : new Date(used).toISOString(),
    }
  }

  return {
    list: (): AccessKeyInfo[] => current().keys.map(infoOf),
    problem: (): string | null => {
      const { state } = current()
      if (state === 'corrupt') return `Die gespeicherten Zugänge sind beschädigt (${KEYS_FILE} im Datenordner). Bisherige Schlüssel gelten nicht mehr. Legen Sie die Zugänge neu an.`
      return state === 'unreadable' ? `Die gespeicherten Zugänge lassen sich gerade nicht lesen (${KEYS_FILE} im Datenordner). Solange gilt kein Schlüssel.` : null
    },
    create(body: unknown, propertyIds: readonly string[]): { key: string, entry: AccessKeyInfo } {
      const { keys } = current()
      const input = keyInputOf(body, { today: today(), propertyIds, takenNames: keys.map((k) => k.name) })
      if (keys.length >= MAX_KEYS) throw new KeyProblem(409, `Es gibt schon ${MAX_KEYS} Zugänge. Widerrufen Sie zuerst einen, den Sie nicht mehr brauchen.`)
      const key = newKey()
      const stored: StoredKey = {
        id: crypto.randomBytes(8).toString('hex'), ...input, keyHash: keyHashOf(key), createdAt: new Date(now()).toISOString(), lastUsedAt: null,
        labels: { property: [], unit: [], tenancy: [] },
      }
      save([...keys, stored])
      return { key, entry: infoOf(stored) }
    },
    remove(id: string): void {
      const { keys } = current()
      if (!keys.some((k) => k.id === id)) throw new KeyProblem(404, 'Diesen Zugang gibt es nicht (mehr).')
      save(keys.filter((k) => k.id !== id))
      usedAt.delete(id)
    },
    // Alle Zugänge weg, auch aus einer beschädigten oder unlesbaren Datei (Zurücksetzen des Passworts). `true`: Es gab welche
    clear(): boolean {
      const had = loaded.keys.length > 0 || loaded.state !== 'ok'
      loaded = { state: 'ok', keys: [] }
      usedAt.clear()
      try {
        fs.rmSync(path.join(dataDir, KEYS_FILE), { force: true })
      } catch (err) {
        logError(`${KEYS_FILE} ließ sich nicht löschen: ${(err as Error).message}. Bitte entfernen Sie die Datei, sonst gelten die Zugänge nach dem nächsten Start wieder.`)
      }
      return had
    },
    // Jeder Eintrag wird verglichen, zeitkonstant über die Prüfwerte
    match(token: string): KeyMatch {
      if (!KEY_SHAPE.test(token)) return { status: 'invalid' }
      const given = digest(token)
      let found: StoredKey | null = null
      for (const k of current().keys) if (crypto.timingSafeEqual(given, Buffer.from(k.keyHash, 'hex'))) found = k
      return found === null ? { status: 'invalid' } : { status: expired(found) ? 'expired' : 'ok', key: found }
    },
    noteUsed(id: string): void {
      const at = now()
      usedAt.set(id, at)
      const { keys } = current()
      const key = keys.find((k) => k.id === id)
      const written = key?.lastUsedAt ? Date.parse(key.lastUsedAt) : NaN
      if (!key || at - written < LAST_USED_EVERY_MS) return
      saveQuietly(keys.map((k) => (k.id === id ? { ...k, lastUsedAt: new Date(at).toISOString() } : k)))
    },
    // Die neutrale Bezeichnung je Datensatz; neue bekommen in der Reihenfolge von `ids` die nächste freie
    labels(id: string, kind: LabelKind, ids: readonly string[]): ReadonlyMap<string, string> {
      const { keys } = current()
      const key = keys.find((k) => k.id === id)
      let known = key?.labels[kind] ?? []
      const seen = new Set(known)
      const added = [...new Set(ids)].filter((x) => !seen.has(x))
      if (added.length > 0) {
        known = [...known, ...added]
        const labels = known
        if (key) saveQuietly(keys.map((k) => (k.id === id ? { ...k, labels: { ...k.labels, [kind]: labels } } : k)))
      }
      return new Map(known.map((x, i) => [x, LABEL_TEXT[kind](i)]))
    },
  }
}
export type KeyStore = ReturnType<typeof createKeyStore>
