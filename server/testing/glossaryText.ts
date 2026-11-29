// Was „steht im Lexikoneintrag“ heißt (#765): Das Popover zeigt nur `short`, `points` und `example`, die Seite „Hilfe & Begriffe“
// dazu `more` und `exampleMore`. Ein Wächter, der nur Vollständigkeit verlangt, liest alles (`explained`, `exampled`); verlangt er
// etwas, das der Nutzer am Feld sehen muss (Kürzungsrecht mit Zahl, Ausschlüsse), liest er `visible`.
import { explainedText, type Term } from '../../shared/glossary.ts'

// `short`, `points`, `more` und `exampleMore`: die ganze Erklärung
export const explained = (t: Pick<Term, 'short' | 'points' | 'more' | 'exampleMore'>): string => explainedText(t).join(' ')

// `example`, `exampleMore` und `more`: das Beispiel samt allem, was als Fortsetzung oder Anmerkung dazu in der Hilfe steht
export const exampled = (t: Pick<Term, 'example' | 'exampleMore' | 'more'>): string => [t.example, ...(t.exampleMore ?? []), ...explainedText({ short: '', more: t.more }).slice(1)].join(' ')

// Nur das Sichtbare am Feld, das Popover: `short`, `points` und `example`
export const visible = (t: Pick<Term, 'short' | 'points' | 'example'>): string => [t.short, ...(t.points ?? []), t.example].join(' ')
