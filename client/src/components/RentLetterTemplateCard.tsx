// Die Vorlage der freien Texte im Schreiben zur Mieterhöhung für alle Objekte (#793), je Art eine Zeile (Durchsicht S1):
// Verlangen bis zur Vergleichsmiete und Erklärung bei Indexmiete. Zeile und Fenster in LetterTextTemplateCard.tsx.
import type { RentIncreaseKind } from '../types'
import { RENT_LETTER_SET, SAMPLE_RENT_LETTER_VALUES } from '../../../shared/rentLetterTexts.ts'
import { fixedPartsNote, freeTextHint, rentTextWarnings } from '../rentLetterTextsForm'
import LetterTextTemplateCard from './LetterTextTemplateCard'

export const RENT_TEMPLATE_TITLES: Record<RentIncreaseKind, string> = {
  comparison: 'Schreiben zur Mieterhöhung bis zur Vergleichsmiete',
  index: 'Schreiben zur Mieterhöhung bei Indexmiete',
}

export default function RentLetterTemplateCard({ kind }: { kind: RentIncreaseKind }) {
  return (
    <LetterTextTemplateCard title={RENT_TEMPLATE_TITLES[kind]} set={RENT_LETTER_SET} url={`/api/rent-letter-texts/${kind}`} values={SAMPLE_RENT_LETTER_VALUES}
      savedText="Vorlage des Schreibens zur Mieterhöhung gespeichert." warningsOf={(_, text) => rentTextWarnings(text)}>
      {/* Früher der Absatz der Karte, jetzt hier (#991) */}
      <p className="muted">
        Betreff, Anrede, ein Absatz am Anfang, einer am Ende und der Gruß lassen sich frei formulieren.
        {kind === 'comparison' ? ' Was das Verlangen trägt' : ' Was die Erklärung trägt'}, schreibt Mietfuchs immer selbst.
        Die Vorlage gilt für alle Objekte, solange ein Objekt oder ein Schreiben nichts anderes festlegt (Fenster
        „Mieterhöhung“). Die Vorschau setzt Beispielwerte ein.
      </p>
      <p className="muted">{fixedPartsNote(kind)}</p>
      <p className="muted">{freeTextHint(kind)}</p>
    </LetterTextTemplateCard>
  )
}
