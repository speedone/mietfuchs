// #790: Gezahlte statt vereinbarte Vorauszahlungen. Ist ein Mietkonto geführt und ein Mieter mit Vorauszahlungen dieses
// Zeitraums im Rückstand (ohne Jahreskorrektur), schließt der Server erst ab, wenn die Anfrage je Mieter eine Wahl trägt
// (server/src/closeQuestion.ts). Die Seite fragt je Mieter in einer Rückfrage mit beiden Beträgen; Vorgabe ist, nicht
// abzuschließen, denn die Wahl soll ausdrücklich sein.
//
// Rechtslage (#790, gelesen im Volltext): In der Abrechnung sind die tatsächlich geleisteten Vorauszahlungen anzusetzen
// (BGH, 18.05.2011, VIII ZR 240/10, Rn. 16). Nach Abrechnungsreife kann der Vermieter rückständige Vorauszahlungen nicht
// mehr verlangen, nur noch den Saldo der Abrechnung (BGH, 16.06.2010, VIII ZR 258/09, Rn. 22). Bleibt die Abrechnung bei
// den vereinbarten, fehlt die Differenz also in der Abrechnung; das Mietkonto führt sie nach dem Versand als „nicht mehr
// einzeln zu fordern“ (`creditedAsPaid`). Die enge Ausnahme für die Abrechnung nach Soll (BGH, 27.11.2002, VIII ZR 108/02:
// nichts gezahlt, eingeklagt, keine Abrechnungsreife) entscheidet Mietfuchs nicht; deshalb bleibt die Wahl beim Vermieter.
import { fmtEuro } from './api'
import type { PrepaymentArrear, PrepaymentChoice } from './types'

export type PrepaymentChoiceQuestion = { title: string; message: string; confirmLabel: string; alternativeLabel: string; cancelLabel: string }

export function prepaymentChoiceQuestion(a: PrepaymentArrear, label: string): PrepaymentChoiceQuestion {
  return {
    title: `Vorauszahlungen von ${a.tenantName} nicht ganz gezahlt`,
    message:
      `Laut Mietkonto sind die Vorauszahlungen von ${a.tenantName} (${a.unitName}) für ${label} nicht ganz gezahlt: ` +
      `vereinbart ${fmtEuro(a.agreedCents)}, gezahlt ${fmtEuro(a.paidCents)}, offen ${fmtEuro(a.openCents)}. ` +
      'In der Abrechnung sind die tatsächlich geleisteten Vorauszahlungen anzusetzen (BGH, 18.05.2011, VIII ZR 240/10, Rn. 16). ' +
      `Mit den gezahlten ${fmtEuro(a.paidCents)} steckt der offene Betrag im Ergebnis der Abrechnung und wird mit ihm gefordert; ` +
      'Mietfuchs trägt dazu die gezahlte Summe als angepasste Vorauszahlung ein. ' +
      `Bleiben Sie bei den vereinbarten ${fmtEuro(a.agreedCents)}, fehlen die ${fmtEuro(a.openCents)} in der Abrechnung: ` +
      'Nach Abrechnungsreife können rückständige Vorauszahlungen nicht mehr einzeln verlangt werden, nur noch der Saldo der Abrechnung ' +
      '(BGH, 16.06.2010, VIII ZR 258/09, Rn. 22); das Mietkonto führt sie nach dem Versand als nicht mehr einzeln zu fordern. ' +
      'Fehlt im Mietkonto nur eine Buchung, schließen Sie nicht ab und tragen Sie die Zahlung nach.',
    confirmLabel: `Gezahlte ansetzen (${fmtEuro(a.paidCents)})`,
    alternativeLabel: `Bei vereinbarten bleiben (${fmtEuro(a.agreedCents)})`,
    cancelLabel: 'Nicht abschließen',
  }
}

// Je Mieter eine Rückfrage; `null`, sobald eine mit „Nicht abschließen“ endet.
export async function choosePrepayments(
  list: readonly PrepaymentArrear[],
  label: string,
  ask: (q: PrepaymentChoiceQuestion) => Promise<PrepaymentChoice | null>,
): Promise<Record<string, PrepaymentChoice> | null> {
  const choices: Record<string, PrepaymentChoice> = {}
  for (const a of list) {
    const choice = await ask(prepaymentChoiceQuestion(a, label))
    if (choice === null) return null
    choices[a.tenancyId] = choice
  }
  return choices
}
