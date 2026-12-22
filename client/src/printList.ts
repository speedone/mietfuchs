// Eine Liste als Blatt zum Drucken (components/ListPrint.tsx): Titel, Angaben im Kopf, Spalten und Zeilen als Text. Was
// darin steht, entscheidet die Seite (etwa maintenanceList.ts, #1125) oder die Beschreibung der Liste (`listPlan` in
// listExport.ts, #1140). Ein Zeilenumbruch in einer Zelle beginnt eine neue Zeile.
export type PrintColumn = { label: string; num?: true }
export type PrintRows = readonly (readonly string[])[]
// Ein Teil mit eigener Überschrift, darin Gruppen mit Kopfzeile (`head`, null: ohne)
export type PrintSection = { title: string | null; groups: readonly { head: string | null; rows: PrintRows }[]; notes?: readonly string[] }
export type PrintList = {
  title: string
  facts: readonly { label: string; value: string }[]
  columns: readonly PrintColumn[]
  // Entweder alle Zeilen in einer Tabelle oder `sections`
  rows: PrintRows
  sections?: readonly PrintSection[]
  // Unter der Tabelle: „Gesamt: …“
  total?: string | null
  // Erläuterungen unter der letzten Tabelle; an einem Teil (`PrintSection.notes`) unter diesem
  notes?: readonly string[]
}

export const printSections = (list: PrintList): readonly PrintSection[] => list.sections ?? [{ title: null, groups: [{ head: null, rows: list.rows }] }]
export const isPrintListEmpty = (list: PrintList): boolean => printSections(list).every((s) => s.groups.every((g) => g.rows.length === 0))
// Ab so vielen Spalten die kleinere Schrift, sonst schiebt sich A4 quer zu
const DENSE_FROM = 9
export const isDense = (list: PrintList): boolean => list.columns.length >= DENSE_FROM
