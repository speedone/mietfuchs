// Was eine Route von ihrer Anfrage braucht, ohne den Server zu kennen: den Rumpf als Objekt, die Ablehnung mit einem Satz
// für den Nutzer und die laufende Anfrage für den Verlauf. Eigenes Modul (#1243), damit eine zweite Tür (API) dieselben
// Helfer nutzt; der Import startet nichts und öffnet nichts.
import type { NextFunction, Request, Response } from 'express'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { JournalActor } from '../../shared/journal.ts'
import type { JournalMeta } from './db/journal.ts'
import { newId } from './ids.ts'
import { DRY_RUN_ROUTES, routeSentence } from './journalRoutes.ts'

export const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

// Der Rumpf einer Anfrage als Objekt. express.json() lässt auch eine Liste durch, und deren
// Indizes landeten über Spread bzw. Object.assign als Schlüssel „0“, „1“ … in den Einstellungen
// und in den Datensätzen; von dort trug die db.json sie mit. Ein Rumpf, der kein Objekt ist,
// zählt deshalb als leer, und die Route antwortet wie bei einem leeren Rumpf.
export const bodyObject = (req: Request): Record<string, unknown> => (isObject(req.body) ? req.body : {})

// Eine Ablehnung, deren Meldung für den Nutzer geschrieben ist; die Fehlerbehandlung in index.ts gibt
// sie unverändert weiter.
export class RouteProblem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// Die laufende Anfrage, für das Änderungsjournal (#318): `writeData` nimmt daraus Route und Satz
// der Gruppe. Gesetzt nach `express.json()`. Nach multer noch einmal, als **Sicherung**: Unter Node
// behält multer den Kontext nachgemessen (Durchsicht von PR #430, K2, der Test mit einem Beleg bleibt
// ohne die zweite Stelle grün), aber es ruft `next` aus dem Strom der Anfrage, und ob das in jeder
// Fassung und unter Bun so bleibt, sagt niemand zu.
export const requestScope = new AsyncLocalStorage<Request>()
export const inRequest = (req: Request, _res: Response, next: NextFunction): void => requestScope.run(req, next)
// Die Kennung je Anfrage an ihren Gruppen (#318, Schritt 4): Schreibt eine Anfrage mehrmals (Beleg hochladen, KI
// auswerten, Auswertung speichern) und eine andere dazwischen, zeigt der Verlauf trotzdem einen Eintrag.
const requestIds = new WeakMap<Request, string>()
export const requestIdOf = (req: Request): string => {
  let id = requestIds.get(req)
  if (!id) {
    id = newId()
    requestIds.set(req, id)
  }
  return id
}

// Wer die Anfrage ausgelöst hat (#1243): ohne Angabe der Mensch in Mietfuchs. **Setzt nur der Server**, nachdem er
// geprüft hat, wer fragt (Schlüssel, eigene KI); deshalb steht er neben der Anfrage und nicht an ihr, und keine Kopfzeile
// und kein Feld im Rumpf wird dafür gelesen. Wer setzt, tut es vor dem ersten `writeData` der Anfrage.
const actors = new WeakMap<Request, JournalActor>()
export const setRequestActor = (req: Request, actor: JournalActor): void => void actors.set(req, actor)
export const currentActor = (): JournalActor | undefined => {
  const req = requestScope.getStore()
  return req && actors.get(req)
}

// Ein Schreibvorgang aus einer Anfrage bildet eine Gruppe im Änderungsjournal, mit dem Satz ihrer
// Route (journalRoutes.ts); Schreibvorgänge ohne Anfrage (Systemarbeit) werden nicht erfasst.
// **Erfasst wird nur, was eine Route mit Satz schreibt** (Durchsicht von PR #430, S1). Eine Lese-Route,
// die im Hintergrund etwas nachträgt (GET /api/uploads startet `backfillUploads`), erbt den Kontext
// ihrer Anfrage; ohne diese Regel entstünde dort eine Gruppe „Änderung (GET …)“. Fehlt einer
// schreibenden Route der Satz, steht das auf der Konsole, und api-journal.test.ts liest die Ausgabe.
export const journalMeta = (): JournalMeta | undefined => {
  const req = requestScope.getStore()
  if (!req || req.method === 'GET') return undefined
  const routePath: unknown = req.route?.path
  const route = typeof routePath === 'string' ? routePath : req.path
  if (DRY_RUN_ROUTES.has(`${req.method} ${route}`)) return undefined
  const sentence = routeSentence(req.method, route, req.body)
  if (!sentence) {
    console.error(`Änderungsjournal: Die Route ${req.method} ${route} hat keinen Satz und wird nicht erfasst (journalRoutes.ts).`)
    return undefined
  }
  return { method: req.method, route, description: sentence.text, subjectTable: sentence.table, scope: req, requestId: requestIdOf(req), actor: currentActor() }
}
