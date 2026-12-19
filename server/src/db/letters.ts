// Die Texte des Anschreibens je Ebene und die Anpassung der Vorauszahlung je Mieter (#415). Mechanisch:
// Was ein Text darf, prüft shared/letter.ts (`parseLetterTexts`), bevor hier geschrieben wird.
//
// Geschrieben wird wie überall nach Anwesenheit eines Schlüssels: Ein Baustein mit Text setzt ihn, mit
// `null` entfällt die eigene Zeile (die Ebene darüber gilt), ein fehlender Baustein bleibt, wie er war.
import { and, eq, inArray, like } from 'drizzle-orm'
import type { AdjustRulesLayer, LetterAdjustment, LetterDatesLayer, LetterBlock, LetterTexts, TakenStep, TenancyLetter } from '../../../shared/types.ts'
import type { Executor } from './client.ts'
import { closedHeatingSettlements, closedSettlements, letterAdjustRules, letterDates, letterTexts, properties, propertyLetterAdjustRules, propertyLetterDates, propertyLetterTexts, tenancyLetterAdjustments, tenancyLetterOffsets, tenancyLetterTakenSteps, tenancyLetterTexts } from './schema.ts'
import { andList } from '../../../shared/wording.ts'

export type TextChanges = Partial<Record<LetterBlock, string | null>>

const asTexts = (rows: { block: LetterBlock, text: string }[]): LetterTexts => Object.fromEntries(rows.map((r) => [r.block, r.text]))

export async function readInstallationLetterTexts(db: Executor): Promise<LetterTexts> {
  return asTexts(await db.select().from(letterTexts))
}

export async function readPropertyLetterTexts(db: Executor, propertyId: string): Promise<LetterTexts> {
  return asTexts(await db.select({ block: propertyLetterTexts.block, text: propertyLetterTexts.text }).from(propertyLetterTexts).where(eq(propertyLetterTexts.propertyId, propertyId)))
}

export async function saveInstallationLetterTexts(db: Executor, changes: TextChanges): Promise<void> {
  for (const [block, text] of Object.entries(changes) as [LetterBlock, string | null][]) {
    if (text === null) await db.delete(letterTexts).where(eq(letterTexts.block, block))
    else await db.insert(letterTexts).values({ block, text }).onConflictDoUpdate({ target: letterTexts.block, set: { text } })
  }
}

export async function savePropertyLetterTexts(db: Executor, propertyId: string, changes: TextChanges): Promise<void> {
  for (const [block, text] of Object.entries(changes) as [LetterBlock, string | null][]) {
    if (text === null) await db.delete(propertyLetterTexts).where(and(eq(propertyLetterTexts.propertyId, propertyId), eq(propertyLetterTexts.block, block)))
    else await db.insert(propertyLetterTexts).values({ propertyId, block, text }).onConflictDoUpdate({ target: [propertyLetterTexts.propertyId, propertyLetterTexts.block], set: { text } })
  }
}

// „Anschreiben mitdrucken“ am Objekt (Teil 2); `null` heißt „wie in den Einstellungen“.
export async function savePropertyPrintLetter(db: Executor, propertyId: string, printLetter: boolean | null): Promise<void> {
  await db.update(properties).set({ printLetter }).where(eq(properties.id, propertyId))
}

// #947: Vorgaben der Anpassung je Ebene (shared/adjustRules.ts). Gelesen werden nur gesetzte Angaben, `null` fehlt.
type AdjustRuleRow = { raise: boolean | null, lower: boolean | null, raiseMinCents: number | null, lowerMinCents: number | null, stepCents: number | null }
const ADJUST_RULE_KEYS = ['raise', 'lower', 'raiseMinCents', 'lowerMinCents', 'stepCents'] as const
const asRules = (row: AdjustRuleRow | undefined): AdjustRulesLayer =>
  Object.fromEntries(ADJUST_RULE_KEYS.flatMap((k) => (row?.[k] == null ? [] : [[k, row[k]]])))
// Was nach den Änderungen gilt: ein Schlüssel mit Wert setzt, `null` nimmt weg, ein fehlender bleibt.
const mergedRules = (row: AdjustRuleRow | undefined, changes: AdjustRulesLayer): AdjustRuleRow =>
  Object.fromEntries(ADJUST_RULE_KEYS.map((k) => [k, Object.hasOwn(changes, k) ? changes[k] ?? null : row?.[k] ?? null])) as AdjustRuleRow
const emptyRules = (r: AdjustRuleRow): boolean => ADJUST_RULE_KEYS.every((k) => r[k] === null)

export async function readInstallationAdjustRules(db: Executor): Promise<AdjustRulesLayer> {
  const [row] = await db.select().from(letterAdjustRules)
  return asRules(row)
}

export async function readPropertyAdjustRules(db: Executor, propertyId: string): Promise<AdjustRulesLayer> {
  const [row] = await db.select().from(propertyLetterAdjustRules).where(eq(propertyLetterAdjustRules.propertyId, propertyId))
  return asRules(row)
}

// Ohne jede Angabe fällt die Zeile weg: dann gilt die Ebene darüber, wie ohne Zeile.
export async function saveInstallationAdjustRules(db: Executor, changes: AdjustRulesLayer): Promise<void> {
  const [row] = await db.select().from(letterAdjustRules)
  const next = mergedRules(row, changes)
  if (emptyRules(next)) await db.delete(letterAdjustRules)
  else await db.insert(letterAdjustRules).values({ id: 1, ...next }).onConflictDoUpdate({ target: letterAdjustRules.id, set: next })
}

export async function savePropertyAdjustRules(db: Executor, propertyId: string, changes: AdjustRulesLayer): Promise<void> {
  const [row] = await db.select().from(propertyLetterAdjustRules).where(eq(propertyLetterAdjustRules.propertyId, propertyId))
  const next = mergedRules(row, changes)
  if (emptyRules(next)) await db.delete(propertyLetterAdjustRules).where(eq(propertyLetterAdjustRules.propertyId, propertyId))
  else await db.insert(propertyLetterAdjustRules).values({ propertyId, ...next }).onConflictDoUpdate({ target: propertyLetterAdjustRules.propertyId, set: next })
}

// #1038: Termine der Vorlage je Ebene (shared/letterDates.ts), nach denselben Regeln wie die Vorgaben der Anpassung.
type LetterDateRow = { creditDays: number | null, debitDays: number | null, adjustFromMonths: number | null }
const LETTER_DATE_KEYS = ['creditDays', 'debitDays', 'adjustFromMonths'] as const
const asDates = (row: LetterDateRow | undefined): LetterDatesLayer =>
  Object.fromEntries(LETTER_DATE_KEYS.flatMap((k) => (row?.[k] == null ? [] : [[k, row[k]]])))
const mergedDates = (row: LetterDateRow | undefined, changes: LetterDatesLayer): LetterDateRow =>
  Object.fromEntries(LETTER_DATE_KEYS.map((k) => [k, Object.hasOwn(changes, k) ? changes[k] ?? null : row?.[k] ?? null])) as LetterDateRow
const emptyDates = (r: LetterDateRow): boolean => LETTER_DATE_KEYS.every((k) => r[k] === null)

export async function readInstallationLetterDates(db: Executor): Promise<LetterDatesLayer> {
  const [row] = await db.select().from(letterDates)
  return asDates(row)
}

export async function readPropertyLetterDates(db: Executor, propertyId: string): Promise<LetterDatesLayer> {
  const [row] = await db.select().from(propertyLetterDates).where(eq(propertyLetterDates.propertyId, propertyId))
  return asDates(row)
}

export async function saveInstallationLetterDates(db: Executor, changes: LetterDatesLayer): Promise<void> {
  const [row] = await db.select().from(letterDates)
  const next = mergedDates(row, changes)
  if (emptyDates(next)) await db.delete(letterDates)
  else await db.insert(letterDates).values({ id: 1, ...next }).onConflictDoUpdate({ target: letterDates.id, set: next })
}

export async function savePropertyLetterDates(db: Executor, propertyId: string, changes: LetterDatesLayer): Promise<void> {
  const [row] = await db.select().from(propertyLetterDates).where(eq(propertyLetterDates.propertyId, propertyId))
  const next = mergedDates(row, changes)
  if (emptyDates(next)) await db.delete(propertyLetterDates).where(eq(propertyLetterDates.propertyId, propertyId))
  else await db.insert(propertyLetterDates).values({ propertyId, ...next }).onConflictDoUpdate({ target: propertyLetterDates.propertyId, set: next })
}

// Je Mietverhältnis, was es für diese Abrechnung (`doc`) abweichend festgelegt hat; wer nichts hat, fehlt.
export async function readTenancyLetters(db: Executor, doc: string, tenancyIds: readonly string[]): Promise<Record<string, TenancyLetter>> {
  if (tenancyIds.length === 0) return {}
  const texts = await db.select().from(tenancyLetterTexts).where(and(eq(tenancyLetterTexts.doc, doc), inArray(tenancyLetterTexts.tenancyId, [...tenancyIds])))
  const adjustments = await db.select().from(tenancyLetterAdjustments).where(and(eq(tenancyLetterAdjustments.doc, doc), inArray(tenancyLetterAdjustments.tenancyId, [...tenancyIds])))
  const out: Record<string, TenancyLetter> = {}
  const entry = (id: string): TenancyLetter => (out[id] ??= { texts: {}, adjustment: null })
  for (const r of texts) entry(r.tenancyId).texts[r.block] = r.text
  for (const r of adjustments) entry(r.tenancyId).adjustment = { mode: r.mode, cents: r.mode === 'custom' ? r.cents : null, from: r.fromMonth ?? null, ...(r.mode === 'custom' && r.heatingCents !== null ? { heatingCents: r.heatingCents } : {}) }
  // #1013: die gewählte Aufrechnung
  const offsets = await db.select().from(tenancyLetterOffsets).where(and(eq(tenancyLetterOffsets.doc, doc), inArray(tenancyLetterOffsets.tenancyId, [...tenancyIds])))
  for (const r of offsets) entry(r.tenancyId).offset = true
  return out
}

// `adjustment`: `undefined` lässt sie, `null` nimmt die eigene Wahl weg (die Vorgabe gilt).
// `offset` (#1013): `undefined` lässt die Wahl der Aufrechnung, `true` setzt sie, `false` nimmt sie weg.
// `day`: der Tag der Bestätigung zu Bürgergeld und Sozialhilfe, der mit der Wahl gespeichert wird (Durchsicht S4a).
export async function saveTenancyLetter(db: Executor, tenancyId: string, doc: string, changes: TextChanges, adjustment: LetterAdjustment | null | undefined, offset?: boolean, day?: string): Promise<void> {
  if (offset === true) {
    if (day === undefined) throw new Error('Die Aufrechnung braucht den Tag der Bestätigung.')
    await db.insert(tenancyLetterOffsets).values({ tenancyId, doc, benefitsConfirmedOn: day }).onConflictDoNothing()
  }
  if (offset === false) await db.delete(tenancyLetterOffsets).where(and(eq(tenancyLetterOffsets.tenancyId, tenancyId), eq(tenancyLetterOffsets.doc, doc)))
  for (const [block, text] of Object.entries(changes) as [LetterBlock, string | null][]) {
    const where = and(eq(tenancyLetterTexts.tenancyId, tenancyId), eq(tenancyLetterTexts.doc, doc), eq(tenancyLetterTexts.block, block))
    if (text === null) await db.delete(tenancyLetterTexts).where(where)
    else await db.insert(tenancyLetterTexts).values({ tenancyId, doc, block, text }).onConflictDoUpdate({ target: [tenancyLetterTexts.tenancyId, tenancyLetterTexts.doc, tenancyLetterTexts.block], set: { text } })
  }
  if (adjustment === undefined) return
  const where = and(eq(tenancyLetterAdjustments.tenancyId, tenancyId), eq(tenancyLetterAdjustments.doc, doc))
  if (adjustment === null) {
    await db.delete(tenancyLetterAdjustments).where(where)
    return
  }
  const row = { mode: adjustment.mode, cents: adjustment.mode === 'custom' ? adjustment.cents : null, fromMonth: adjustment.from ?? null, heatingCents: adjustment.mode === 'custom' ? adjustment.heatingCents ?? null : null }
  await db.insert(tenancyLetterAdjustments).values({ tenancyId, doc, ...row }).onConflictDoUpdate({ target: [tenancyLetterAdjustments.tenancyId, tenancyLetterAdjustments.doc], set: row })
}

// #762: Was „In die Staffel übernehmen“ übernommen hat, je Mietverhältnis und Abrechnung (`doc`): Monat, Betrag, bei zwei
// Staffeln der Teil für Heizung. Getrennt von der Wahl des Nutzers (`tenancy_letter_adjustments`, Durchsicht M1): Das
// Festhalten ändert weder Art noch Betrag der Anpassung, und eine spätere Vorgabe „keine Anpassung“ gilt weiter.
export async function saveTakenStep(db: Executor, tenancyId: string, doc: string, step: TakenStep): Promise<void> {
  const row = { fromMonth: step.from, cents: step.cents, heatingCents: step.heatingCents }
  await db.insert(tenancyLetterTakenSteps).values({ tenancyId, doc, ...row }).onConflictDoUpdate({ target: [tenancyLetterTakenSteps.tenancyId, tenancyLetterTakenSteps.doc], set: row })
}

export async function readTakenSteps(db: Executor, doc: string, tenancyIds: readonly string[]): Promise<Record<string, TakenStep>> {
  if (tenancyIds.length === 0) return {}
  const rows = await db.select().from(tenancyLetterTakenSteps).where(and(eq(tenancyLetterTakenSteps.doc, doc), inArray(tenancyLetterTakenSteps.tenancyId, [...tenancyIds])))
  return Object.fromEntries(rows.map((r) => [r.tenancyId, { from: r.fromMonth, cents: r.cents, heatingCents: r.heatingCents ?? null }]))
}

// ---------- Schlüssel, die nicht mehr passen (Integrationsdurchsicht zu #415) ----------
//
// Der Schlüssel `doc` nennt das Objekt und den Zeitraum (`<Objekt>:<Zeitraum>`) bzw. Anlage und Heizperiode
// (`heating:<Anlage>:<Heizperiode>`, die Anlage gehört zu einem Objekt; `letterDoc` in letter.ts). Ändert sich ein
// Zeitraum, gehörten die Texte zu einem anderen Brief; wechselt ein Mietverhältnis das Objekt, zu einem fremden Haus.
// Dann entfallen die offenen; abgeschlossene sind im Stand eingefroren und bleiben.

// Der Schlüssel `doc` entsteht nur hier (Durchsicht zu #317: der Export baute ihn einmal selbst und las die Anpassungen
// je Mieter nicht). Objekt und Zeitraum der Betriebskostenabrechnung oder Anlage und Heizperiode einer getrennten
// Heizkostenabrechnung; `letterDocPrefix` ist der Anfang aller Schlüssel eines Eigentümers.
export type LetterOwner = { propertyId: string } | { plantId: string }
export const letterDocPrefix = (owner: LetterOwner): string => ('plantId' in owner ? `heating:${owner.plantId}:` : `${owner.propertyId}:`)
export const letterDoc = (period: string, owner: LetterOwner): string => `${letterDocPrefix(owner)}${period}`

export type LetterDocRows = { doc: string, period: string, tenancyIds: string[] }
const periodOfDoc = (doc: string): string => doc.slice(doc.lastIndexOf(':') + 1)

// Je Schlüssel mit diesem Anfang die Mietverhältnisse, die dort eigene Texte, eine eigene Anpassung oder eine übernommene
// Stufe haben.
export async function letterDocsWithPrefix(db: Executor, prefix: string): Promise<LetterDocRows[]> {
  const rows = [
    ...await db.select({ doc: tenancyLetterTexts.doc, tenancyId: tenancyLetterTexts.tenancyId }).from(tenancyLetterTexts).where(like(tenancyLetterTexts.doc, `${prefix}%`)),
    ...await db.select({ doc: tenancyLetterAdjustments.doc, tenancyId: tenancyLetterAdjustments.tenancyId }).from(tenancyLetterAdjustments).where(like(tenancyLetterAdjustments.doc, `${prefix}%`)),
    // #762, Nachprüfung: auch die übernommene Stufe; sonst erbte ein neuer Zeitraum mit demselben Schlüssel die Zeile
    ...await db.select({ doc: tenancyLetterTakenSteps.doc, tenancyId: tenancyLetterTakenSteps.tenancyId }).from(tenancyLetterTakenSteps).where(like(tenancyLetterTakenSteps.doc, `${prefix}%`)),
    // #1013: auch die gewählte Aufrechnung
    ...await db.select({ doc: tenancyLetterOffsets.doc, tenancyId: tenancyLetterOffsets.tenancyId }).from(tenancyLetterOffsets).where(like(tenancyLetterOffsets.doc, `${prefix}%`)),
  ].filter((r) => r.doc.startsWith(prefix))
  const out = new Map<string, LetterDocRows>()
  for (const r of rows) {
    const entry = out.get(r.doc) ?? { doc: r.doc, period: periodOfDoc(r.doc), tenancyIds: [] }
    if (!entry.tenancyIds.includes(r.tenancyId)) entry.tenancyIds.push(r.tenancyId)
    out.set(r.doc, entry)
  }
  return [...out.values()]
}

export async function dropLetterDocs(db: Executor, docs: readonly string[]): Promise<void> {
  if (docs.length === 0) return
  await db.delete(tenancyLetterTexts).where(inArray(tenancyLetterTexts.doc, [...docs]))
  await db.delete(tenancyLetterAdjustments).where(inArray(tenancyLetterAdjustments.doc, [...docs]))
  await db.delete(tenancyLetterTakenSteps).where(inArray(tenancyLetterTakenSteps.doc, [...docs]))
  await db.delete(tenancyLetterOffsets).where(inArray(tenancyLetterOffsets.doc, [...docs]))
}

// Der Satz der Vorschau je entfallendem Schlüssel.
export function droppedLettersText(names: readonly string[], label: string): string {
  return names.length === 1
    ? `Das eigene Anschreiben von ${names[0]} für ${label} entfällt, weil sich der Zeitraum ändert; danach gilt die Vorlage.`
    : `Die eigenen Anschreiben von ${andList([...names])} für ${label} entfallen, weil sich der Zeitraum ändert; danach gilt die Vorlage.`
}

// Die offenen Anschreiben einer getrennten Heizkostenabrechnung ab einer Heizperiode (Durchsicht zu PR #427, K4): beim
// Ausschalten von Weg d und beim Entfernen der Anlage. Abgeschlossene bleiben eingefroren.
export async function dropOpenHeatingLetters(db: Executor, plantId: string, from: string | null): Promise<void> {
  const closed = new Set((await db.select({ period: closedHeatingSettlements.period }).from(closedHeatingSettlements).where(eq(closedHeatingSettlements.plantId, plantId))).map((c) => c.period as string))
  const docs = (await letterDocsWithPrefix(db, letterDocPrefix({ plantId }))).filter((d) => (from === null || d.period >= from) && !closed.has(d.period))
  await dropLetterDocs(db, docs.map((d) => d.doc))
}

// Ein Mietverhältnis wechselt das Objekt: seine offenen Anschreiben entfallen, die abgeschlossener Abrechnungen bleiben.
export async function dropOpenTenancyLetters(db: Executor, tenancyId: string): Promise<void> {
  const docs = new Set([
    ...(await db.select({ doc: tenancyLetterTexts.doc }).from(tenancyLetterTexts).where(eq(tenancyLetterTexts.tenancyId, tenancyId))).map((r) => r.doc),
    ...(await db.select({ doc: tenancyLetterAdjustments.doc }).from(tenancyLetterAdjustments).where(eq(tenancyLetterAdjustments.tenancyId, tenancyId))).map((r) => r.doc),
    ...(await db.select({ doc: tenancyLetterTakenSteps.doc }).from(tenancyLetterTakenSteps).where(eq(tenancyLetterTakenSteps.tenancyId, tenancyId))).map((r) => r.doc),
    ...(await db.select({ doc: tenancyLetterOffsets.doc }).from(tenancyLetterOffsets).where(eq(tenancyLetterOffsets.tenancyId, tenancyId))).map((r) => r.doc),
  ])
  if (docs.size === 0) return
  const closed = new Set([
    ...(await db.select({ owner: closedSettlements.propertyId, period: closedSettlements.period }).from(closedSettlements)).map((c) => letterDoc(c.period, { propertyId: c.owner })),
    ...(await db.select({ owner: closedHeatingSettlements.plantId, period: closedHeatingSettlements.period }).from(closedHeatingSettlements)).map((c) => letterDoc(c.period, { plantId: c.owner })),
  ])
  const open = [...docs].filter((d) => !closed.has(d))
  if (open.length === 0) return
  await db.delete(tenancyLetterTexts).where(and(eq(tenancyLetterTexts.tenancyId, tenancyId), inArray(tenancyLetterTexts.doc, open)))
  await db.delete(tenancyLetterAdjustments).where(and(eq(tenancyLetterAdjustments.tenancyId, tenancyId), inArray(tenancyLetterAdjustments.doc, open)))
  await db.delete(tenancyLetterTakenSteps).where(and(eq(tenancyLetterTakenSteps.tenancyId, tenancyId), inArray(tenancyLetterTakenSteps.doc, open)))
  await db.delete(tenancyLetterOffsets).where(and(eq(tenancyLetterOffsets.tenancyId, tenancyId), inArray(tenancyLetterOffsets.doc, open)))
}
