// Gespeicherte Ansichten der Seite „Berichte“ (#1147, Tabelle `report_views`): installationsweit, ohne Objekt. Geprüft wird die
// Gestalt, nicht die Bedeutung (shared/types.ts, `ReportViewSettings`). Dass ein gewähltes Objekt existiert, zählt nur beim
// Speichern einer Einstellung: Danach darf es gelöscht werden, und die Ansicht lässt sich weiter umbenennen und wiederherstellen.
import { eq, inArray } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { properties, reportViews } from './schema.ts'
import { compareViewName, hasInvisible, REPORT_VIEW_NAME_INVISIBLE, REPORT_VIEW_NAME_LONG, REPORT_VIEW_NAME_MAX, REPORT_VIEW_NAME_MISSING, reportViewName, reportViewNameTaken, viewWithName } from '../../../shared/reportViews.ts'
import type { ReportTime, ReportViewSettings, SavedReportView } from '../../../shared/types.ts'
import { requireUnchanged } from './repository.ts'

export class ReportViewError extends Error {
  status: 400 | 409
  constructor(status: 400 | 409, message: string) {
    super(message)
    this.status = status
  }
}
export const NO_REPORT_VIEW = 'Diese Ansicht gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
const BAD_SETTINGS = 'Die Einstellung der Ansicht ist unvollständig oder unlesbar. Bitte laden Sie die Seite neu und speichern Sie sie noch einmal.'
const MAX_ITEMS = 500
const MAX_TEXT = 300

type Body = Record<string, unknown>
const isRecord = (x: unknown): x is Body => typeof x === 'object' && x !== null && !Array.isArray(x)
const isText = (x: unknown): x is string => typeof x === 'string' && x.length <= MAX_TEXT
const isChoice = (x: unknown): x is boolean | number => typeof x === 'boolean' || (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 9999)
const isYear = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1900 && x <= 2999

export async function listReportViews(db: Executor): Promise<SavedReportView[]> {
  return (await db.select().from(reportViews)).sort((a, b) => compareViewName(a.name, b.name))
}
async function readReportView(db: Executor, id: string): Promise<SavedReportView | null> {
  const [row] = await db.select().from(reportViews).where(eq(reportViews.id, id))
  return row ?? null
}

async function nameOf(db: Executor, value: unknown, ownId: string | null): Promise<string> {
  const name = typeof value === 'string' ? reportViewName(value) : ''
  if (name === '') throw new ReportViewError(400, REPORT_VIEW_NAME_MISSING)
  if (hasInvisible(name)) throw new ReportViewError(400, REPORT_VIEW_NAME_INVISIBLE)
  if (name.length > REPORT_VIEW_NAME_MAX) throw new ReportViewError(400, REPORT_VIEW_NAME_LONG)
  const taken = viewWithName(await db.select({ id: reportViews.id, name: reportViews.name }).from(reportViews), name, ownId)
  if (taken) throw new ReportViewError(409, reportViewNameTaken(taken.name))
  return name
}
function timeOf(t: unknown): ReportTime | null {
  if (!isRecord(t)) return null
  if (t.kind === 'default') return { kind: 'default' }
  if (t.kind === 'year' && isYear(t.year)) return { kind: 'year', year: t.year }
  if (t.kind === 'years' && isYear(t.from) && isYear(t.to) && t.from <= t.to) return { kind: 'years', from: t.from, to: t.to }
  return t.kind === 'last' && t.years === 5 ? { kind: 'last', years: 5 } : null
}
function placesOf(p: unknown): ReportViewSettings['properties'] | null {
  if (!isRecord(p)) return null
  if (p.kind === 'current') return { kind: 'current' }
  if (p.kind === 'all') {
    if (p.known === undefined) return { kind: 'all' }
    return Array.isArray(p.known) && p.known.length <= MAX_ITEMS && p.known.every(isText) ? { kind: 'all', known: [...p.known] } : null
  }
  if (p.kind !== 'some' || !Array.isArray(p.items) || p.items.length === 0 || p.items.length > MAX_ITEMS) return null
  const items = p.items.flatMap((i: unknown) => (isRecord(i) && isText(i.id) && i.id !== '' && isText(i.name) ? [{ id: i.id, name: i.name }] : []))
  return items.length === p.items.length ? { kind: 'some', items } : null
}
// Nur bekannte Schlüssel kommen in die Datenbank
async function settingsOf(db: Executor, value: unknown): Promise<ReportViewSettings> {
  const bad = () => new ReportViewError(400, BAD_SETTINGS)
  if (!isRecord(value) || value.v !== 1) throw bad()
  const { filters, area, group, choices } = value
  const time = timeOf(value.time)
  const places = placesOf(value.properties)
  if (!time || !places || !Array.isArray(filters) || filters.length > MAX_ITEMS || !filters.every(isText)) throw bad()
  if (area !== undefined && !(isRecord(area) && isText(area.from) && isText(area.to))) throw bad()
  if (group !== undefined && !isText(group)) throw bad()
  if (choices !== undefined && !(isRecord(choices) && Object.keys(choices).length <= 20 && Object.entries(choices).every(([k, on]) => isText(k) && isChoice(on)))) throw bad()
  if (places.kind === 'some') {
    const known = new Set((await db.select({ id: properties.id }).from(properties).where(inArray(properties.id, places.items.map((i) => i.id)))).map((p) => p.id))
    const gone = places.items.find((i) => !known.has(i.id))
    if (gone) throw new ReportViewError(400, `Das Objekt „${gone.name}“ gibt es nicht (mehr). Bitte laden Sie die Seite neu und wählen Sie die Objekte noch einmal.`)
  }
  return {
    v: 1, properties: places, time, filters: [...filters],
    ...(area !== undefined ? { area: { from: String(area.from), to: String(area.to) } } : {}),
    ...(group !== undefined ? { group } : {}),
    ...(choices !== undefined ? { choices: Object.fromEntries(Object.entries(choices).flatMap(([k, on]) => (isChoice(on) ? [[k, on]] : []))) } : {}),
  }
}

export async function insertReportView(db: Executor, id: string, body: Body): Promise<SavedReportView> {
  const name = await nameOf(db, body.name, null)
  if (typeof body.report !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,59}$/.test(body.report)) throw new ReportViewError(400, 'Zu welchem Bericht gehört die Ansicht? Bitte laden Sie die Seite neu.')
  const row: SavedReportView = { id, name, report: body.report, settings: await settingsOf(db, body.settings) }
  await db.insert(reportViews).values(row)
  return row
}

// Umbenennen schickt nur den Namen, „Änderungen speichern“ nur die Einstellung; der Bericht einer Ansicht bleibt.
export async function updateReportView(db: Executor, id: string, body: Body): Promise<SavedReportView | null> {
  const current = await readReportView(db, id)
  if (!current) return null
  // Zuerst der gesehene Stand: Sonst nennte die Prüfung einen Fehler an etwas, das schon anders dasteht
  const stale = { ...current, ...(typeof body.name === 'string' ? { name: reportViewName(body.name) } : {}), ...(isRecord(body.settings) ? { settings: body.settings } : {}) }
  requireUnchanged('Die Ansicht', current, stale, body)
  const next: SavedReportView = {
    ...current,
    ...(Object.hasOwn(body, 'name') ? { name: await nameOf(db, body.name, id) } : {}),
    ...(Object.hasOwn(body, 'settings') ? { settings: await settingsOf(db, body.settings) } : {}),
  }
  await db.update(reportViews).set({ name: next.name, settings: next.settings }).where(eq(reportViews.id, id))
  return next
}

export async function removeReportView(db: Executor, id: string): Promise<boolean> {
  if (!(await readReportView(db, id))) return false
  await db.delete(reportViews).where(eq(reportViews.id, id))
  return true
}
