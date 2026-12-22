// Eine Liste als Blatt zum Drucken (components/ListPrint.tsx): Titel, Angaben im Kopf, Spalten und Zeilen als Text. Was
// darin steht, entscheidet die Seite (etwa maintenanceList.ts, #1125) oder die Beschreibung der Liste (`listPlan` in
// listExport.ts, #1140). Ein Zeilenumbruch in einer Zelle beginnt eine neue Zeile.
// `wraps`: eine Zahlenspalte, deren Zelle auch Worte trägt (Müllmeldung: „0 selbst, nicht gezählt“) und deshalb umbricht
export type PrintColumn = { label: string; num?: true; wraps?: true }
export type PrintRows = readonly (readonly string[])[]
// Ein Teil mit eigener Überschrift, darin Gruppen mit Kopfzeile (`head`, null: ohne). Berichte (#1144): `columns` eigene
// Spalten dieses Teils statt der des Blatts, `foot` eine Summenzeile unter der Gruppe, je Spalte eine Zelle; `notes` Sätze
// unter der Tabelle; `ownPage`: beginnt auf einer neuen Seite und nennt seinen Titel im Tabellenkopf, der sich je Seite wiederholt.
export type PrintSection = { title: string | null; ownPage?: true; notes?: readonly string[]; columns?: readonly PrintColumn[]; groups: readonly { head: string | null; rows: PrintRows; foot?: readonly string[] }[] }
export type PrintList = {
  title: string
  facts: readonly { label: string; value: string }[]
  columns: readonly PrintColumn[]
  // Entweder alle Zeilen in einer Tabelle oder `sections`
  rows: PrintRows
  sections?: readonly PrintSection[]
  // Unter der Tabelle: „Gesamt: …“
  total?: string | null
  // Sätze unter allem: was gezählt ist und was fehlt; an einem Teil (`PrintSection.notes`) unter diesem
  notes?: readonly string[]
}

export const printSections = (list: PrintList): readonly PrintSection[] => list.sections ?? [{ title: null, groups: [{ head: null, rows: list.rows }] }]
export const isPrintListEmpty = (list: PrintList): boolean => printSections(list).every((s) => s.groups.every((g) => g.rows.length === 0))
// Ab so vielen Spalten die kleinere Schrift, sonst schiebt sich A4 quer zu
const DENSE_FROM = 9
export const isDense = (list: PrintList): boolean => Math.max(list.columns.length, ...(list.sections ?? []).map((s) => s.columns?.length ?? 0)) >= DENSE_FROM
