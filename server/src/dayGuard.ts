// Kein Datum, das es nicht gibt, durch eine Eingabe (#1363): **eine Prüfung vor allen Routen**, auch vor denen, die ihr Datum
// nicht selbst prüfen. Angesehen wird im Rumpf jedes Feld, das nach seinem Namen einen Tag trägt, in der Form JJJJ-MM-TT,
// und ein Monat in der Form JJJJ-MM (#1374).
// Ein Tag, der **in demselben Feld desselben Eintrags** schon so gespeichert ist, darf wieder mitkommen (#1374): Wer nur die
// Telefonnummer ändert, scheitert nicht an einem alten Datum (wie `requireDay` in db/repository.ts). Rümpfe mit Dateien (Tabelle, Kontoauszug, Ableseliste) lesen ihre
// Daten selbst, mit derselben Funktion `isCalendarDay`.
import type { NextFunction, Request, Response } from 'express'
import { dayFieldName, isDayTable, type StoredDay } from './db/calendarDays.ts'
import { impossibleDayProblem, isCalendarDay, isCalendarMonth, isDayForm, isMonthForm } from '../../shared/calendarDay.ts'

const DAY_FIELD = /^(date|on|from|to|until|since|start|end|day|today|month)$|[a-z0-9](Date|On|From|To|Until|Since|Start|End|At|Day|Month|Override|Use|For)$/
export const isDayField = (key: string): boolean => DAY_FIELD.test(key)

// Diese Staffeln lehnen einen falschen Monat selbst ab, mit einem Satz, der die Angabe beim Namen nennt
const NAMED_MONTHS: ReadonlySet<string> = new Set(['caretakerFees', 'caretakerTasks', 'directCharges', 'localRents', 'parkingRents', 'vacancyRents'])

// `list`: die Angabe, in der das Feld steht (`personHistory`), leer auf der obersten Ebene; `ids`: die Kennungen der Einträge darum
const impossible = (v: string, list: string): boolean =>
  (isDayForm(v) && !isCalendarDay(v)) || (isMonthForm(v) && !isCalendarMonth(v) && !NAMED_MONTHS.has(list))
export type FoundDay = { day: string; field: string; list: string; ids: string[] }
export function impossibleDaysIn(value: unknown, key = '', list = '', ids: string[] = []): FoundDay[] {
  if (typeof value === 'string') return isDayField(key) && impossible(value, list) ? [{ day: value, field: key, list, ids }] : []
  if (Array.isArray(value)) return value.flatMap((v) => impossibleDaysIn(v, key, list, ids))
  if (value === null || typeof value !== 'object') return []
  // Die eigene Kennung geht vor: Ein Eintrag mit `id` ist nicht der Eintrag darum
  const own: unknown = Reflect.get(value, 'id')
  const inner = typeof own === 'string' && own !== '' ? [own] : ids
  return Object.entries(value).flatMap(([k, v]) => impossibleDaysIn(v, k, key || list, inner))
}

const snake = (name: string): string => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`).replace(/-/g, '_')
// Ist es das Feld desselben Eintrags? `path`: die Teile des Pfads, darin die Kennung bei PUT /tenancies/:id.
export function sameEntry(found: FoundDay, path: readonly string[], stored: StoredDay): boolean {
  if (found.day !== stored.day || found.field !== stored.field) return false
  const place = snake(found.list || path[0] || '')
  if (isDayTable(place) && !stored.table.endsWith(place)) return false
  // Eine Zeile einer Liste ohne eigene Kennung im Rumpf gehört dem Eintrag darum
  const ids = found.ids.length > 0 ? found.ids : path
  return stored.ids.length === 0 || ids.some((id) => stored.ids.includes(id))
}

export const refuseImpossibleDays = (stored: (days: readonly string[]) => Promise<readonly StoredDay[]>) => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  // /api/v1 prüft ihre Angaben selbst und antwortet in eigener Form
  const found = req.method === 'GET' || /^\/v1\//i.test(req.path) ? [] : impossibleDaysIn(req.body)
  if (found.length === 0) return next()
  // Ohne lesbaren Bestand sagt die Route selbst, was los ist
  const known = await stored([...new Set(found.map((d) => d.day))]).catch(() => [])
  const path = req.path.split('/').filter((p) => p !== '')
  const bad = found.find((d) => !known.some((k) => sameEntry(d, path, k)))
  if (bad === undefined) return next()
  res.status(400).json({ error: impossibleDayProblem(bad.day, dayFieldName(bad.field)) })
}
