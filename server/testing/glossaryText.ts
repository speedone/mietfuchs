// Was „steht im Lexikoneintrag“ heißt (#765): Das Popover zeigt nur `short`, `points` und `example`, die Seite „Hilfe & Begriffe“
// dazu `more`. Ein Wächter, der einen Satz oder Knopf im Eintrag verlangt, liest deshalb alles zusammen und nicht nur `short`.
import { explainedText, type Term } from '../../shared/glossary.ts'

// `short`, `points` und `more`: die ganze Erklärung
export const explained = (t: Pick<Term, 'short' | 'points' | 'more'>): string => explainedText(t).join(' ')

// `example` und `more`: das Beispiel samt den Absätzen, die als zweites Beispiel oder Anmerkung dazu ins `more` gewandert sind
export const exampled = (t: Pick<Term, 'example' | 'more'>): string => [t.example, ...explainedText({ short: '', more: t.more }).slice(1)].join(' ')
