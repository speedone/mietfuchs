// Kein Datum, das es nicht gibt, durch eine Eingabe (#1363): **eine Prüfung vor allen Routen**, auch vor denen, die ihr Datum
// nicht selbst prüfen. Angesehen wird im Rumpf jedes Feld, das nach seinem Namen einen Tag trägt, in der Form JJJJ-MM-TT.
// Ein Tag, der schon so gespeichert ist, darf wieder mitkommen: Wer nur die Telefonnummer ändert, scheitert nicht an einem
// alten Datum (wie `requireDay` in db/repository.ts). Rümpfe mit Dateien (Tabelle, Kontoauszug, Ableseliste) lesen ihre
// Daten selbst, mit derselben Funktion `isCalendarDay`.
import type { NextFunction, Request, Response } from 'express'
import { dayFieldName } from './db/calendarDays.ts'
import { impossibleDayProblem, isCalendarDay, isDayForm } from '../../shared/calendarDay.ts'

const DAY_FIELD = /^(date|on|from|to|until|since|start|end|day|today)$|[a-z0-9](Date|On|From|To|Until|Since|Start|End|At|Day|Override|Use|For)$/
export const isDayField = (key: string): boolean => DAY_FIELD.test(key)

export function impossibleDaysIn(value: unknown, key = ''): { day: string; field: string }[] {
  if (typeof value === 'string') return isDayField(key) && isDayForm(value) && !isCalendarDay(value) ? [{ day: value, field: key }] : []
  if (Array.isArray(value)) return value.flatMap((v) => impossibleDaysIn(v, key))
  if (value === null || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([k, v]) => impossibleDaysIn(v, k))
}

export const refuseImpossibleDays = (stored: () => Promise<readonly { day: string }[]>) => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  // /api/v1 prüft ihre Angaben selbst und antwortet in eigener Form
  const found = req.method === 'GET' || /^\/v1\//i.test(req.path) ? [] : impossibleDaysIn(req.body)
  if (found.length === 0) return next()
  // Ohne lesbaren Bestand sagt die Route selbst, was los ist
  const known = new Set((await stored().catch(() => [])).map((d) => d.day))
  const bad = found.find((d) => !known.has(d.day))
  if (bad === undefined) return next()
  res.status(400).json({ error: impossibleDayProblem(bad.day, dayFieldName(bad.field)) })
}
