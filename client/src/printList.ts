// Eine Liste als Blatt zum Drucken (components/ListPrint.tsx): Titel, Angaben im Kopf, Spalten und Zeilen als Text. Was
// darin steht, entscheidet die Seite (etwa maintenanceList.ts, #1125). Ein Zeilenumbruch in einer Zelle beginnt eine neue Zeile.
export type PrintColumn = { label: string; num?: true }
export type PrintList = { title: string; facts: readonly { label: string; value: string }[]; columns: readonly PrintColumn[]; rows: readonly (readonly string[])[] }
