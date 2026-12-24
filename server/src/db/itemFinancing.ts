// Zuordnung einer Kostenposition zur Finanzierung (#1148, Schritt 4; Tabelle `cost_item_financing`): lesen, setzen, entfernen,
// auf Wunsch zusammen mit dem Beleg. Nur der Bericht „Rendite und Geldfluss“ liest sie; im Bestand (`readStock`) steht sie nicht.
import { eq } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { attachLoanFile, LoanError, readLoan } from './loans.ts'
import { readCostItems } from './read.ts'
import { patchCostItemIn, requireUnchanged } from './repository.ts'
import { costItemFinancing, costItems, FINANCING_DECISIONS } from './schema.ts'
import { isReserveCategory } from '../../../shared/categories.ts'
import { loanPropertiesOfYear } from '../../../shared/loanShares.ts'
import { loanExistedIn } from '../../../shared/loanLife.ts'
import { loanPropertyIds } from '../../../shared/loans.ts'
import { statedOutflowYear } from '../../../shared/paidOn.ts'
import { startYearOf } from '../../../shared/period.ts'
import type { FinancingDecision, ItemFinancing } from '../../../shared/types.ts'

export async function listItemFinancing(db: Executor, propertyId: string): Promise<ItemFinancing[]> {
  return db.select({ costItemId: costItemFinancing.costItemId, decision: costItemFinancing.decision, loanId: costItemFinancing.loanId })
    .from(costItemFinancing).innerJoin(costItems, eq(costItems.id, costItemFinancing.costItemId)).where(eq(costItems.propertyId, propertyId))
}

// `null`: Die Position gibt es nicht. `statementFile`: ein Jahresauszug am Darlehen, der auch an die Position soll, solange dort
// kein Beleg hängt. `receiptYear`: der Beleg der Position soll als Auszug dieses Jahres ans Darlehen.
export async function saveItemFinancing(db: Executor, id: string, body: Record<string, unknown>, today: string): Promise<ItemFinancing | null> {
  const item = (await readCostItems(db)).find((c) => c.id === id)
  if (!item) return null
  if (!(FINANCING_DECISIONS as readonly unknown[]).includes(body.decision)) throw new LoanError(400, 'Bitte wählen Sie, was diese Position mit der Finanzierung zu tun hat.')
  const decision = body.decision as FinancingDecision
  if (isReserveCategory(item.category)) throw new LoanError(400, 'Zuführung und Entnahme der Erhaltungsrücklage gehören nicht zur Finanzierung.')
  const wanted = typeof body.loanId === 'string' && body.loanId !== '' && decision !== 'none' ? body.loanId : null
  if (decision === 'interest' && wanted === null) throw new LoanError(400, 'Zu welchem Darlehen gehören die Zinsen? Bitte wählen Sie es aus.')
  const loan = wanted === null ? null : await readLoan(db, wanted)
  if (wanted !== null && !loan) throw new LoanError(400, 'Dieses Darlehen gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
  if (loan && !loanPropertyIds(loan).includes(item.propertyId)) throw new LoanError(400, `Das Objekt der Position ist am Darlehen „${loan.label}“ nicht beteiligt. Tragen Sie dort zuerst seinen Teil ein oder wählen Sie ein anderes Darlehen.`)
  const next: ItemFinancing = { costItemId: id, decision, loanId: wanted }
  const [current] = await db.select().from(costItemFinancing).where(eq(costItemFinancing.costItemId, id))
  requireUnchanged(`Die Zuordnung von „${item.description || item.category}“`, current ?? {}, next, body)
  const file = typeof body.statementFile === 'string' && body.statementFile !== '' ? body.statementFile : null
  if (file !== null) {
    if (!loan?.files.some((f) => f.file === file)) throw new LoanError(400, 'Dieser Auszug liegt nicht (mehr) beim Darlehen. Bitte laden Sie die Seite neu.')
    if (item.invoiceFile && item.invoiceFile !== file) throw new LoanError(409, 'An der Position hängt schon ein anderer Beleg. Er bleibt, gespeichert wurde nichts.')
  }
  const upwards = body.receiptYear !== undefined && body.receiptYear !== null
  if (upwards && (!loan || !item.invoiceFile)) throw new LoanError(400, 'An der Position hängt kein Beleg, der sich beim Darlehen ablegen lässt.')
  await db.insert(costItemFinancing).values(next).onConflictDoUpdate({ target: costItemFinancing.costItemId, set: { decision, loanId: wanted } })
  if (file !== null && !item.invoiceFile) await patchCostItemIn(db, item, { invoiceFile: file })
  // Liegt der Beleg dort schon mit einem Jahr, bleibt es: Ein Auszug kann zwei Jahre enthalten
  if (upwards && loan && item.invoiceFile && !loan.files.some((f) => f.file === item.invoiceFile && f.year !== null)) await attachLoanFile(db, loan.id, item.invoiceFile, body.receiptYear, today)
  return next
}

// „Aus dem Vorjahr übernehmen“: Die Zuordnung der Vorlage geht auf die neuen Positionen über, solange das Darlehen in deren Jahr
// läuft und das Objekt daran beteiligt ist. Sonst bleiben sie ohne, und das Formular fragt.
export async function carryItemFinancing(db: Executor, fromId: string, ids: readonly string[]): Promise<void> {
  const [from] = await db.select().from(costItemFinancing).where(eq(costItemFinancing.costItemId, fromId))
  if (!from) return
  const items = await readCostItems(db)
  const source = items.find((c) => c.id === fromId)
  const loan = from.loanId === null ? null : await readLoan(db, from.loanId)
  for (const item of items.filter((c) => ids.includes(c.id) && c.propertyId === source?.propertyId && !isReserveCategory(c.category))) {
    const year = statedOutflowYear(item) ?? startYearOf(item.period)
    if (loan && !(loanExistedIn(loan, year) && loanPropertiesOfYear(loan, year).has(item.propertyId))) continue
    await db.insert(costItemFinancing).values({ costItemId: item.id, decision: from.decision, loanId: from.loanId }).onConflictDoNothing()
  }
}

// Entfernt: Die Beschreibung entscheidet wieder. `false`, wenn es keine Zuordnung gab.
export async function removeItemFinancing(db: Executor, id: string): Promise<boolean> {
  const where = eq(costItemFinancing.costItemId, id)
  if ((await db.select({ id: costItemFinancing.costItemId }).from(costItemFinancing).where(where)).length === 0) return false
  await db.delete(costItemFinancing).where(where)
  return true
}
