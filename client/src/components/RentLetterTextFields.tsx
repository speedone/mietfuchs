// Die freien Texte des Schreibens einer Mieterhöhung (#793), im Fenster der Mieterhöhung und in der Vorlage: die Felder jedes
// Schreibens mit eigenen Texten (LetterTextFields.tsx) samt Warnung bei einem Betrag, Monat oder Jahr ohne Platzhalter.
import { RENT_LETTER_SET, type RentLetterField } from '../../../shared/rentLetterTexts.ts'
import type { RentLetterBlock } from '../types'
import { rentTextWarnings } from '../rentLetterTextsForm'
import LetterTextFields, { type LetterTextFieldsProps } from './LetterTextFields'

export default function RentLetterTextFields(props: Omit<LetterTextFieldsProps<RentLetterBlock, RentLetterField>, 'set' | 'warningsOf'>) {
  return <LetterTextFields set={RENT_LETTER_SET} warningsOf={(_, text) => rentTextWarnings(text)} {...props} />
}
