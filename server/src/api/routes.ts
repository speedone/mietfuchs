// Die Routen unter /api/v1 aus den Beschreibungen (#1244). Dahinter steht immer die Tür aus keysServer.ts; hier werden Recht,
// Eingabe und Antwort geprüft. **Kein Fehler geht roh hinaus**: Eine Meldung aus dem Inneren kann Namen, Pfade oder Werte
// nennen, deshalb gibt es außer den Sätzen von `ApiProblem` nur allgemeine.
import { Router, type NextFunction, type Request, type Response } from 'express'
import * as z from 'zod'
import { RouteProblem } from '../requestContext.ts'
import { diskFullMessage } from '../restoreFiles.ts'
import { TenancyStartMissing } from '../snapshot.ts'
import { ApiProblem, BAD_READING, NO_START, tenanciesOf, type Action, type Caller, type Source } from './action.ts'
import { ACTIONS } from './actions.ts'
import { PERMISSION_LABELS, restrict, type ActionSpec } from './define.ts'
import { OLD_STAND } from './handlers.ts'
import { isDay } from './keys.ts'
import { openApi } from './openapi.ts'
import { createTurns } from './turns.ts'
import { WRITES } from './writes.ts'

const NOT_FOUND = 'Diese Adresse gibt es in der Schnittstelle nicht. Welche es gibt, steht unter /api/v1/openapi.json.'
const UNAVAILABLE = 'Mietfuchs hat gerade keinen Zugriff auf seine Daten. Der Grund steht in Mietfuchs selbst.'
const NO_JSON = 'Der Rumpf ist kein gültiges JSON. Fehlt dem Stand gerade ein Wert, etwa weil ein Sensor nicht erreichbar ist?'
// So meldet busboy ein Formular, das es nicht lesen kann; einen Status trägt der Fehler nicht
const BROKEN_FORM = /^(?:Malformed|Unexpected end of f|Multipart:|Unsupported content type|Missing Content-Type)/
const TOO_MANY = 'Über diesen Zugang kommen gerade zu viele Abfragen auf einmal. Bitte in ein paar Sekunden erneut versuchen.'
const RETRY_AFTER_S = 2
const FAILED = 'Die Anfrage ist in Mietfuchs fehlgeschlagen.'

// Ob die Stelle in einer abgeschlossenen Abrechnung liegt, gleich ob sie die ganze Antwort ist oder eine von mehreren in einer Liste
function insideClosed(answer: unknown, path: readonly PropertyKey[]): boolean {
  let at = answer
  for (const step of [...path, '']) {
    if (at === null || typeof at !== 'object') return false
    if ('closed' in at && at.closed === true && 'draftReasons' in at) return true
    at = (at as Record<PropertyKey, unknown>)[step]
  }
  return false
}
// Woran eine Anfrage scheitert, wenn der Bestand eine Angabe trägt, die Mietfuchs heute nicht mehr annimmt. Gefragt wird erst
// nach dem Scheitern; `null`: Es liegt nicht am Bestand.
async function problemOfStock(cause: unknown, propertyId: unknown, source: Source): Promise<ApiProblem | null> {
  if (cause instanceof TenancyStartMissing) return new ApiProblem(409, NO_START)
  if (cause instanceof ApiProblem || typeof propertyId !== 'string') return null
  const stock = await source.stock()
  if (tenanciesOf(stock, propertyId).some((t) => !isDay(t.start))) return new ApiProblem(409, NO_START)
  const meters = new Set(stock.meters.filter((m) => m.propertyId === propertyId).map((m) => m.id))
  return stock.readings.some((r) => meters.has(r.meterId) && !(isDay(r.date) && Number.isFinite(r.value))) ? new ApiProblem(409, BAD_READING) : null
}
// Eine Aktion für einen geprüften Aufrufer: Recht, Eingabe, Rumpf, dann nur die erlaubten und beschriebenen Felder
export async function runAction(action: Action, given: unknown, caller: Caller, source: Source): Promise<unknown> {
  try {
    return await answerOf(action, given, caller, source)
  } catch (cause) {
    throw await problemOfStock(cause, (given as { propertyId?: unknown }).propertyId, source).catch(() => null) ?? cause
  }
}
async function answerOf({ spec, run }: Action, given: unknown, caller: Caller, source: Source): Promise<unknown> {
  if (spec.permission !== null && !caller.granted.has(spec.permission)) throw new ApiProblem(403, `Diesem Zugang fehlt das Recht „${PERMISSION_LABELS[spec.permission]}“.`)
  const input = z.safeParse(spec.input, given)
  if (!input.success) throw new ApiProblem(400, [...new Set(input.error.issues.map((i) => i.message))].join(' '))
  const answer = await run(input.data, caller, source)
  const output = z.safeParse(spec.output, restrict(spec.output, answer, caller.granted))
  if (output.success) return output.data
  // Ein festgeschriebener Stand kann Werte tragen, die diese Fassung nicht kennt; bei heutiger Berechnung wäre es ein Fehler
  if (output.error.issues.every((i) => insideClosed(answer, i.path))) throw new ApiProblem(409, OLD_STAND)
  throw output.error
}

// Eine schreibende Aktion (#1247). Die Route selbst steht in index.ts; Recht und Verschlüsselung hat die Tür geprüft, bevor der
// Rumpf gelesen wurde. `discard` räumt eine schon abgelegte Datei weg, wenn die Sendung abgelehnt wird.
export function apiWrite<I extends z.ZodObject, O extends z.ZodObject>(
  spec: ActionSpec<I, O>, callerOf: (req: Request) => Caller, run: (input: z.output<I>, caller: Caller, req: Request) => Promise<unknown>, discard?: (req: Request) => void,
): (req: Request, res: Response) => Promise<void> {
  return async (req, res) => {
    let answer: unknown
    try {
      const caller = callerOf(req)
      if (spec.permission !== null && !caller.granted.has(spec.permission)) throw new ApiProblem(403, `Diesem Zugang fehlt das Recht „${PERMISSION_LABELS[spec.permission]}“.`)
      const input = z.safeParse(spec.input, req.body)
      if (!input.success) throw new ApiProblem(400, [...new Set(input.error.issues.map((i) => i.message))].join(' '))
      answer = await run(input.data, caller, req)
    } catch (err) {
      discard?.(req)
      throw err
    }
    res.status(201).json(z.parse(spec.output, answer))
  }
}

// Fehler unter /api/v1, für den Router und die schreibenden Routen
export function apiErrors(logError: (line: string) => void = console.error) {
  return (err: unknown, req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent) return next(err)
    if (err instanceof ApiProblem) return void res.status(err.status).json({ error: err.message, ...(err.reason ? { reason: err.reason } : {}) })
    // Feste Sätze der Prüfung beim Hochladen. Nur beim Schreiben: Beim Lesen kann ein Satz einer internen Route Namen nennen
    if (err instanceof RouteProblem && req.method === 'POST') return void res.status(err.status).json({ error: err.message })
    const full = diskFullMessage(err)
    if (full !== null) return void res.status(507).json({ error: full, reason: 'storageFull' })
    const code = err !== null && typeof err === 'object' && 'code' in err ? err.code : undefined
    const type = err !== null && typeof err === 'object' && 'type' in err ? err.type : undefined
    if (type === 'entity.parse.failed') return void res.status(400).json({ error: NO_JSON })
    if (type === 'entity.too.large' || code === 'LIMIT_FILE_SIZE') return void res.status(413).json({ error: 'Die Sendung ist zu groß. Ein Beleg darf höchstens 25 MB haben.' })
    if ((typeof code === 'string' && code.startsWith('LIMIT_')) || (err instanceof Error && BROKEN_FORM.test(err.message))) return void res.status(400).json({ error: 'Erwartet wird ein Formular mit genau einer Datei im Feld file.' })
    const status = err !== null && typeof err === 'object' && 'status' in err ? err.status : 500
    if (status === 503) return void res.status(503).json({ error: UNAVAILABLE })
    // Nur Art und Ort: Die Meldung (etwa von zod oder der Datenbank) kann Werte des Bestands nennen
    const where = err instanceof Error ? /\n\s+at .*/.exec(err.stack ?? '')?.[0].trim() ?? '' : ''
    logError(`Schnittstelle: ${req.route?.path ?? 'unbekannte Route'} ist fehlgeschlagen (${err instanceof Error ? err.name : typeof err}${where ? `, ${where}` : ''}).`)
    res.status(500).json({ error: FAILED })
  }
}

export function apiRouter({ source, callerOf, version, logError = console.error }: { source: Source, callerOf: (req: Request) => Caller, version: string, logError?: (line: string) => void }): Router {
  const router = Router()
  const turns = createTurns()
  const document = openApi([...ACTIONS.map((a) => a.spec), ...WRITES], version)
  router.get('/openapi.json', (_req, res) => void res.json(document))
  for (const action of ACTIONS) {
    router.get(action.spec.path.replaceAll(/\{(\w+)\}/g, ':$1'), async (req, res) => {
      const gone = new AbortController()
      res.once('close', () => gone.abort())
      const turn = await turns.take(callerOf(req).keyId, gone.signal)
      if (turn === null) return
      if (turn === 'full') return void res.setHeader('Retry-After', String(RETRY_AFTER_S)).status(429).json({ error: TOO_MANY })
      try {
        // Der Aufrufer erst jetzt: Während des Wartens kann der Zugang widerrufen sein
        res.json(await runAction(action, { ...req.query, ...req.params }, callerOf(req), source))
      } finally {
        turn.release()
      }
    })
  }
  router.use((_req, res) => void res.status(404).json({ error: NOT_FOUND }))
  router.use(apiErrors(logError))
  return router
}
