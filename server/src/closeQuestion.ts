// Die Rückfrage beim Abschließen einer Abrechnung (Heizung PR 7, #319): Lücken in der Brennstoffrechnung
// und Hinweise der Stufe `error` in einer Antwort, damit die Oberfläche einen Dialog zeigt und nicht zwei.
//
// Alles läuft in **einer** Transaktion (Entwurf 8.2, N1): rechnen, auf Wunsch Schätzungen anlegen und
// neu rechnen, prüfen, abschließen. Geprüft wird der Stand, der eingefroren würde, also nach der
// Schätzung; bringt erst sie einen Fehler hervor, wird er vorgelegt und die Schätzung fällt zurück.
// Jede Rückfrage wird geworfen, damit nie etwas ohne Abschluss stehen bleibt.
//
// Die Bestätigung ist an den Stand gebunden: Die Rückfrage trägt eine Prüfmarke über die Fehler (Code
// und Eintrag, sortiert, SHA-256, wie `token` bei der Belegbuchung), und nur dieselbe Marke schließt ab.
// Kommt zwischen Rückfrage und „Trotzdem abschließen“ ein Fehler dazu (zweites Fenster), fragt der
// Server mit der neuen Liste erneut, statt einen Stand einzufrieren, den niemand gesehen hat.
//
// #790: Dazu kommt die Wahl bei den Vorauszahlungen. Ist ein Mieter mit Vorauszahlungen des Zeitraums im Rückstand
// (ohne Jahreskorrektur), verlangt der Abschluss je Mieter `paid` oder `agreed`, gebunden an eine Marke über
// Mietverhältnis und beide Beträge. `paid` setzt in derselben Transaktion die Jahreskorrektur auf das Gezahlte
// (`setPaid`), danach wird neu gerechnet und erst dann auf Fehler geprüft.
import { createHash } from 'node:crypto'
import { blockingErrors, closeBlocks } from '../../shared/notices.ts'
import type { FuelGapQuestion, Notice, PrepaymentArrear, PrepaymentChoice } from '../../shared/types.ts'

export type FuelAnswer = 'estimate' | 'none'
// #790: die Wahl je Mieter mit Rückstand bei den Vorauszahlungen, gebunden an die Marke der Rückfrage.
export type PrepaymentAnswer = { token: string; choices: Record<string, PrepaymentChoice> }
export type CloseQuestion = {
  fuelGaps?: FuelGapQuestion[]
  errorNotices?: Notice[]
  errorToken?: string
  prepaymentArrears?: PrepaymentArrear[]
  prepaymentToken?: string
  // #316 (S1-6a.3): Sperre ohne „trotzdem“ (`CLOSE_BLOCKS`); steht sie da, fragt der Abschluss nichts anderes.
  vatBlocked?: Notice[]
}

export type CloseSteps<Tx, S> = {
  compute: (tx: Tx) => Promise<S>
  gapsOf: (s: S) => FuelGapQuestion[]
  noticesOf: (s: S) => Notice[]
  estimate: (tx: Tx, s: S) => Promise<void>
  close: (tx: Tx, s: S) => Promise<void>
  // #790: Mieter mit Rückstand bei den Vorauszahlungen und das Setzen der Jahreskorrektur auf das Gezahlte. Fehlt beides
  // (Heizkostenabrechnung, Tests), fragt der Abschluss danach nicht.
  arrearsOf?: (s: S) => PrepaymentArrear[]
  setPaid?: (tx: Tx, paid: PrepaymentArrear[]) => Promise<void>
  // Integrationsdurchsicht Geld S1-10, M2: Mieter mit Rechnung (`vatInvoice`), für die „agreed“ gewählt ist. Der Fehler,
  // den die Funktion liefert, bricht den Abschluss ab (die Route antwortet mit 400 und Satz).
  refuseAgreed?: (refused: PrepaymentArrear[]) => Error
}

// Die Prüfmarke über eine Liste von Fehlern: Code und Eintrag, nicht der Text, denn der nennt Beträge,
// die sich mit jeder Kostenposition ändern, ohne dass ein anderer Widerspruch dasteht.
export function errorToken(errors: readonly Notice[]): string {
  const keys = errors.map((n) => [n.code, n.subject?.kind ?? '', n.subject?.id ?? ''].join('|'))
  keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return createHash('sha256').update(JSON.stringify(keys)).digest('hex')
}

// #790: die Prüfmarke über die Mieter und beide Beträge. Ändert sich ein Betrag (eine Zahlung nachgetragen), gilt die
// Wahl nicht mehr, denn gewählt wurde zwischen anderen Zahlen.
export function prepaymentToken(list: readonly PrepaymentArrear[]): string {
  const keys = list.map((a) => [a.tenancyId, a.agreedCents, a.paidCents].join('|'))
  keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return createHash('sha256').update(JSON.stringify(keys)).digest('hex')
}

// Trägt die Antwort zu jedem Mieter der Liste eine Wahl und die Marke genau dieser Liste?
function answered(list: readonly PrepaymentArrear[], answer: PrepaymentAnswer | null): boolean {
  if (list.length === 0) return true
  if (answer === null || answer.token !== prepaymentToken(list)) return false
  return list.every((a) => Object.hasOwn(answer.choices, a.tenancyId))
}

class Question extends Error {
  readonly question: CloseQuestion
  constructor(question: CloseQuestion) {
    super('Rückfrage beim Abschließen')
    this.question = question
  }
}

// `confirmed`: die Marke aus „Trotzdem abschließen“, `null` ohne Bestätigung. Ergibt die Rückfrage oder
// `null`, wenn abgeschlossen ist.
export async function closeWithQuestions<Tx, S>(
  transaction: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>,
  answer: FuelAnswer | null,
  confirmed: string | null,
  steps: CloseSteps<Tx, S>,
  prepayment: PrepaymentAnswer | null = null,
): Promise<CloseQuestion | null> {
  try {
    return await transaction(async (tx) => {
      let settlement = await steps.compute(tx)
      const gaps = steps.gapsOf(settlement)
      const askGaps = gaps.length > 0 && answer === null
      if (gaps.length > 0 && answer === 'estimate') {
        await steps.estimate(tx, settlement)
        settlement = await steps.compute(tx)
      }
      // #790: Erst die Wahl bei den Vorauszahlungen anwenden, dann prüfen: Geprüft und eingefroren wird der Stand danach.
      const arrears = steps.arrearsOf?.(settlement) ?? []
      const askArrears = !answered(arrears, prepayment)
      if (!askArrears && prepayment !== null && steps.refuseAgreed) {
        const refused = arrears.filter((a) => a.vatInvoice === true && prepayment.choices[a.tenancyId] === 'agreed')
        if (refused.length > 0) throw steps.refuseAgreed(refused)
      }
      if (!askArrears && prepayment !== null && steps.setPaid) {
        const paid = arrears.filter((a) => prepayment.choices[a.tenancyId] === 'paid')
        if (paid.length > 0) {
          await steps.setPaid(tx, paid)
          settlement = await steps.compute(tx)
        }
      }
      // #316 (S1-6a.3): Eine Sperre der Umsatzsteuer kennt keine Bestätigung. Geprüft am Stand, der eingefroren würde;
      // eine Schätzung oder die Wahl bei den Vorauszahlungen fällt mit der Rückfrage zurück.
      const blocked = closeBlocks(steps.noticesOf(settlement))
      if (blocked.length > 0) throw new Question({ vatBlocked: blocked })
      const errors = blockingErrors(steps.noticesOf(settlement))
      const token = errors.length > 0 ? errorToken(errors) : null
      const askErrors = token !== null && token !== confirmed
      if (askGaps || askErrors || askArrears) {
        throw new Question({
          ...(askGaps ? { fuelGaps: gaps } : {}),
          ...(askErrors ? { errorNotices: errors, errorToken: token } : {}),
          ...(askArrears ? { prepaymentArrears: arrears, prepaymentToken: prepaymentToken(arrears) } : {}),
        })
      }
      await steps.close(tx, settlement)
      return null
    })
  } catch (e) {
    if (e instanceof Question) return e.question
    throw e
  }
}
