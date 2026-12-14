// Texte und Regeln des Wegs „Aus PDF oder Bild lesen (KI)“ im Fenster „Zählerstände einlesen“ (#896). Die KI liest nur
// Zeilen; der Server macht daraus eine CSV-Datei im Format der Vorlage, und das Fenster plant und liest sie über
// dieselben Routen ein wie eine eigene Tabelle. Hier steht nur, was die Oberfläche dazu sagt.
import type { ReadingImportChoice, ReadingListDropped, ReadingListResult } from './types'
import { SKIP_METER } from './readingImportView'

const count = (n: number, one: string, many: string): string => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`

// Seiten, deren Text gekürzt gelesen wurde (über 20000 Zeichen): Zeilen am Ende können fehlen.
function shortenedText(shortened: readonly number[], pages: number): string {
  if (shortened.length === 0) return ''
  const which = pages === 1 ? 'Der Text der Liste'
    : `Der Text der ${shortened.length === 1 ? 'Seite' : 'Seiten'} ${shortened.length === 1 ? shortened[0] : `${shortened.slice(0, -1).join(', ')} und ${shortened[shortened.length - 1]}`}`
  const end = pages === 1 ? 'am Ende' : `am Ende ${shortened.length === 1 ? 'dieser Seite' : 'dieser Seiten'}`
  return ` ${which} war zu lang und wurde gekürzt gelesen; Zeilen ${end} können fehlen. Bitte prüfen Sie, ob jeder Zähler dabei ist, oder teilen Sie die Datei auf.`
}

// Der Satz nach dem Lesen: wie viele Stände, auf wie vielen Seiten, was Mietfuchs weggelassen hat und welche Seiten
// nur gekürzt gelesen wurden.
export function listResultText({ rows, pages, dropped, shortened = [] }: Pick<ReadingListResult, 'rows' | 'pages' | 'dropped'> & Partial<Pick<ReadingListResult, 'shortened'>>): string {
  const where = pages > 1 ? ` auf ${count(pages, 'Seite', 'Seiten')}` : ''
  const read = rows === 0
    ? `Die KI hat${where} keine Zählerstände gefunden.`
    : `Die KI hat${where} ${count(rows, 'Zählerstand', 'Zählerstände')} gelesen. Darunter sehen Sie, was mit jedem geschieht; gespeichert ist noch nichts.`
  const left = dropped.length === 0 ? ''
    : ` ${count(dropped.length, 'gelesene Zeile hat', 'gelesene Zeilen hat')} Mietfuchs weggelassen, weil sie nicht zum Text der Datei ${dropped.length === 1 ? 'passt' : 'passen'}; tragen Sie den Stand bei Bedarf von Hand ein.`
  return read + left + shortenedText(shortened, pages)
}

// Eine weggelassene Zeile mit Ort und Grund.
export const droppedText = (d: ReadingListDropped, pages: number): string =>
  `${pages > 1 ? `Seite ${d.page}: ` : ''}${d.text ? `„${d.text}“: ` : ''}${d.reason}`

// Die gelesene Liste als Datei: Sie geht wie eine eigene Tabelle an die Vorschau und lässt sich herunterladen.
export function listCsvName(source: string): string {
  const base = source.replace(/\.[^.]*$/, '').trim() || 'ableseliste'
  return `${base}-gelesen.csv`
}
export const listCsvFile = (result: Pick<ReadingListResult, 'csv'>, source: string): File =>
  new File([result.csv], listCsvName(source), { type: 'text/csv' })

// „Alle übrigen Zähler nicht einlesen“: Eine Ableseliste des Messdienstes nennt oft auch Zähler anderer Häuser oder
// solche, die in Mietfuchs nicht angelegt sind. Jede noch offene Wahl wird „Nicht einlesen“; eine getroffene bleibt.
export function skipOpenChoices(choices: readonly Pick<ReadingImportChoice, 'key'>[], answers: Readonly<Record<string, string>>): Record<string, string> {
  const next = { ...answers }
  for (const c of choices) if (!next[c.key]) next[c.key] = SKIP_METER
  return next
}
export const openChoiceCount = (choices: readonly Pick<ReadingImportChoice, 'key'>[], answers: Readonly<Record<string, string>>): number =>
  choices.filter((c) => !answers[c.key]).length

// Wohin die Datei geht, in einem Satz: dieselbe Regel wie bei den Belegen (server/src/ai/CLAUDE.md).
export const LIST_PRIVACY = 'Die Datei geht an die KI, die Sie in den Einstellungen gewählt haben, mit denselben Regeln wie Belege: Ein Dienst im Internet bekommt sie erst, wenn Sie die Übermittlung dort bestätigt haben. Mietfuchs speichert die Liste nicht.'
// Ohne erreichbare KI (`aiMode` 'ohne' aus belegeView.ts): Der Weg bleibt sichtbar und nennt die Einrichtung.
export const LIST_WITHOUT_AI = 'Eine KI ist nicht eingerichtet oder antwortet gerade nicht. Richten Sie sie in den Einstellungen unter „KI-Belegauswertung“ ein, oder tippen Sie die Stände in die Vorlage und lesen Sie diese oben ein.'
