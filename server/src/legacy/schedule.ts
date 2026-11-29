// Die Regeln für Staffeln beim Geraderücken einer alten db.json. **Teil des eingefrorenen
// Eingangs**, siehe [README.md](README.md), und unter seiner Prüfsumme (legacy-schema.test.ts).
//
// **Eine Kopie, mit Absicht** (#759). Bis dahin holte sich migrate.ts diese beiden Regeln aus dem
// lebenden server/src/schedule.ts. Dort gelten sie für das Speichern über die Routen und dürfen sich
// mit der Zeit ändern; was aus einer alten db.json wird, darf es nicht. Eine Änderung dort hätte
// still geändert, was der Umstieg oder das Einspielen eines alten Backups aus einem Bestand macht,
// und kein Test des Eingangs wäre rot geworden. Deshalb steht hier der Stand von #759, wortgleich im
// Verhalten (gemessen in legacy-eingang-gleich.test.ts), und schedule.ts lebt für sich weiter.
//
// Die Begründungen der beiden Regeln stehen ausführlich an ihrem Vorbild in server/src/schedule.ts.

// Nur der Zeichenvergleich kommt von außen, und zwar aus dem Modul, in dem er wirklich steht. Er
// trägt keine Fachregel (Zeichen für Zeichen, ohne Locale, #70); die Ausnahme steht im README.
import { compareText } from '../apportion.ts'

// **Es gilt der letzte** von zwei Einträgen zum selben Stichtag, die Reihenfolge der übrigen bleibt.
export function lastPerFrom<T extends { from: string }>(entries: T[]): T[] {
  const lastIndex = new Map<string, number>()
  entries.forEach((entry, index) => lastIndex.set(entry.from, index))
  return entries.filter((entry, index) => lastIndex.get(entry.from) === index)
}

// Die Personen-Staffel: sortiert nach Stichtag, die erste Stufe auf den Einzug vorgezogen (sie gilt
// ohnehin ab Einzug), danach „es gilt der letzte“.
export function straightenPersonHistory<T extends { from: string }>(entries: T[], start: string): T[] {
  const sortiert = entries.slice().sort((a, b) => compareText(a.from, b.from))
  const erster = sortiert[0]
  if (erster === undefined) return []
  const vorgezogen = erster.from > start ? [{ ...erster, from: start }, ...sortiert.slice(1)] : sortiert
  return lastPerFrom(vorgezogen)
}
