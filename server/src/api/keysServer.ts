// Zugänge im Server (#1244): die Tür vor /api/v1 und die Routen, mit denen die Einstellungen Zugänge verwalten. Der Kern
// steht in keys.ts. Welche Pfade ohne Anmeldung bis zur Tür kommen, entscheidet `gate` (access.ts).
import type { Express, NextFunction, Request, Response } from 'express'
import type { AccessKeyCreated, AccessKeyList } from '../../../shared/accessKeys.ts'
import { addressKey, API_WRITES, createBrake } from '../access.ts'
import { bodyObject, setRequestActor } from '../requestContext.ts'
import { ApiProblem, type Caller } from './action.ts'
import { PERMISSION_LABELS } from './define.ts'
import { bearerOf, createKeyStore, KeyProblem } from './keys.ts'

export type AccessKeyOptions = {
  dataDir: string
  today: () => string
  // Angemeldet, oder am Rechner selbst, wo keine Anmeldung gilt (`mayManageKeys` in accessServer.ts)
  mayManage: (req: Request) => boolean
  // Im Programmfenster legt nur an, wer am Rechner sitzt, wie bei KI-Schlüsseln und Zustimmungen
  atThisComputer: (req: Request) => boolean
  // Nur von der eigenen Seite aus (`ownPageRefusal` in accessServer.ts): null heißt ja, sonst der Satz
  ownPageRefusal: (req: Request) => string | null
  // Verschlüsselt oder vom Rechner selbst (`writeProtected` in accessServer.ts)
  writeProtected: (req: Request) => boolean
  movedAway: () => boolean
  propertyIds: () => Promise<string[]>
  now?: () => number
  logError?: (line: string) => void
}

const WRONG_KEY = 'Dieser Schlüssel gilt nicht. Vielleicht wurde der Zugang widerrufen.'
const NO_KEY = 'Diese Schnittstelle braucht einen Schlüssel: Authorization: Bearer <Schlüssel>. Angelegt wird er in Mietfuchs in den Einstellungen unter „Zugang & Geräte“.'
const NOT_SIGNED_IN = 'Zugänge verwalten Sie am Rechner, auf dem Mietfuchs läuft, oder nachdem Sie ein Passwort festgelegt und sich angemeldet haben.'
const ONLY_HERE = 'Zugänge legen Sie nur am Rechner an, auf dem Mietfuchs läuft. Widerrufen können Sie sie auch hier.'
const PLAIN_WRITE = 'Aus dem Netz nimmt Mietfuchs nur über HTTPS etwas an. Hinter einem Proxy muss Mietfuchs ihm vertrauen (NKA_TRUST_PROXY).'
const LOG_EVERY_MS = 10 * 60_000

export function createAccessKeys({ dataDir, today, mayManage, atThisComputer, ownPageRefusal, writeProtected, movedAway, propertyIds, now = Date.now, logError = console.error }: AccessKeyOptions) {
  const store = createKeyStore({ dataDir, today, now, logError })
  // Eine eigene Bremse: Ein Programm mit altem Schlüssel verlangsamt nie die Anmeldung
  const brake = createBrake({ now })
  const callers = new WeakMap<Request, Caller>()
  const logged = new Map<string, number>()

  function refuse(req: Request, res: Response): void {
    const address = addressKey(req.socket.remoteAddress)
    const ticket = brake.begin(address, 'key')
    if (!ticket.ok) {
      res.setHeader('Retry-After', String(ticket.retryAfter))
      return void res.status(429).json({ error: 'Zu viele Versuche mit ungültigen Schlüsseln. Bitte später erneut versuchen.' })
    }
    brake.finish(ticket, false)
    const at = now()
    if (at - (logged.get(address) ?? -Infinity) >= LOG_EVERY_MS) {
      if (logged.size > 1000) logged.clear()
      logged.set(address, at)
      logError(`Schnittstelle: Ein ungültiger Schlüssel von ${address} wurde abgelehnt.`)
    }
    res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"')
    res.status(401).json({ error: WRONG_KEY })
  }

  // Vor allem anderen unter /api/v1, auch vor dem Lesen eines Rumpfs. **Hier und nur hier** entsteht der Aufrufer: Was er
  // darf, kommt aus dem Schlüssel; Sitzung, Fenster und Adresse zählen nicht.
  function door(req: Request, res: Response, next: NextFunction): void {
    res.setHeader('Cache-Control', 'no-store')
    const reads = req.method === 'GET' || req.method === 'HEAD'
    const writes = req.method === 'POST' ? API_WRITES.get(`${req.baseUrl}${req.path}`) : undefined
    // Was abgelehnt wird, wird nicht gelesen
    if (!reads) res.once('finish', () => void req.resume())
    if (!reads && writes === undefined) {
      res.setHeader('Allow', 'GET, HEAD')
      return void res.status(405).json({ error: 'Unter dieser Adresse lässt sich nur lesen.' })
    }
    const token = bearerOf(req.headers.authorization)
    if (token === null) {
      res.setHeader('WWW-Authenticate', 'Bearer')
      return void res.status(401).json({ error: NO_KEY })
    }
    // Erst prüfen, dann bremsen: Ein gültiger Schlüssel wartet nie wegen der Fehlversuche anderer
    const match = store.match(token)
    if (match.status === 'invalid') return refuse(req, res)
    if (match.status === 'expired') {
      res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"')
      return void res.status(401).json({ error: 'Dieser Zugang ist abgelaufen.' })
    }
    if (movedAway()) return void res.status(423).json({ error: 'Die Daten sind an einen anderen Ort umgezogen; dieses Mietfuchs gibt keine mehr heraus.' })
    const { key } = match
    callers.set(req, { keyId: key.id, granted: new Set(key.permissions), properties: key.properties })
    setRequestActor(req, { kind: key.kind === 'ai' ? 'ai' : 'key', name: key.name })
    store.noteUsed(key.id)
    if (writes !== undefined) {
      if (!key.permissions.includes(writes)) return void res.status(403).json({ error: `Diesem Zugang fehlt das Recht „${PERMISSION_LABELS[writes]}“.` })
      if (!writeProtected(req)) return void res.status(403).json({ error: PLAIN_WRITE, reason: 'httpsRequired' })
    }
    next()
  }

  const createRefusal = (req: Request): string | null => (!mayManage(req) ? NOT_SIGNED_IN : !atThisComputer(req) ? ONLY_HERE : ownPageRefusal(req))
  const answer = (res: Response, run: () => void): void => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      run()
    } catch (err) {
      if (!(err instanceof KeyProblem)) throw err
      res.status(err.status).json({ error: err.message })
    }
  }
  function install(app: Express): void {
    app.get('/api/access-keys', (req, res) => answer(res, () => {
      const refusal = createRefusal(req)
      const list: AccessKeyList = { keys: mayManage(req) ? store.list() : [], problem: store.problem(), createRefusal: refusal }
      res.json(list)
    }))
    app.post('/api/access-keys', async (req, res) => {
      const refusal = createRefusal(req)
      if (refusal !== null) return void res.status(403).json({ error: refusal })
      const ids = await propertyIds()
      // Inzwischen zurückgesetzt oder abgemeldet: kein Zugang, der das überlebt
      const late = createRefusal(req)
      if (late !== null) return void res.status(403).json({ error: late })
      answer(res, () => {
        const created: AccessKeyCreated = store.create(bodyObject(req), ids)
        res.status(201).json(created)
      })
    })
    app.delete('/api/access-keys/:id', (req, res) => {
      if (!mayManage(req)) return void res.status(403).json({ error: NOT_SIGNED_IN })
      answer(res, () => {
        store.remove(req.params.id)
        res.json({ ok: true })
      })
    })
  }

  return {
    door,
    install,
    removeAll: (): boolean => store.clear(),
    callerOf(req: Request): Caller {
      const caller = callers.get(req)
      // Ohne Tür keine Daten, auch wenn jemand die Routen einmal anders einhängt
      if (!caller) throw new Error('Schnittstelle ohne geprüften Schlüssel aufgerufen')
      // Ein Beleg braucht eine Weile durchs Netz, eine Abfrage wartet vielleicht (turns.ts): Was inzwischen widerrufen,
      // zurückgesetzt oder abgelaufen ist, liest und schreibt nichts mehr
      if (store.match(bearerOf(req.headers.authorization) ?? '').status !== 'ok') throw new ApiProblem(401, WRONG_KEY)
      return caller
    },
  }
}
