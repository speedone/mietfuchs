// Die Vorlage eigener Texte einer Zahlungserinnerung oder des Schreibens zur Forderung für alle Objekte (#1225), je Art eine
// Zeile in den Einstellungen. Ein Objekt weicht im Druckfenster des Schreibens ab.
import { DEMAND_LETTER_SETS, demandLetterLabel, demandSampleValues } from '../../../shared/demandLetterTexts.ts'
import type { DemandLetterKind } from '../types'
import { DEMAND_FIXED_NOTE, DEMAND_LEGAL_NOTE, demandTextWarnings } from '../demandLetter'
import LetterTextTemplateCard from './LetterTextTemplateCard'

export default function DemandLetterTemplateCard({ kind }: { kind: DemandLetterKind }) {
  return (
    <LetterTextTemplateCard title={demandLetterLabel(kind)} set={DEMAND_LETTER_SETS[kind]} url={`/api/demand-letter-texts/${kind}`} values={demandSampleValues(kind)}
      savedText={`Vorlage „${demandLetterLabel(kind)}“ gespeichert.`} warningsOf={(_, text) => demandTextWarnings(text)}>
      <p className="muted">
        {`${DEMAND_FIXED_NOTE} Die Vorlage gilt für alle Objekte, solange ein Objekt oder ein Schreiben nichts anderes festlegt (im Druckfenster des Schreibens unter „Texte des Schreibens ändern“). Die Vorschau setzt Beispielwerte ein.`}
      </p>
      <p className="muted">{DEMAND_LEGAL_NOTE}</p>
    </LetterTextTemplateCard>
  )
}
