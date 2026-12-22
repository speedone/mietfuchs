// Gleiche Sätze mehrerer Zeiträume einmal, davor die Zeiträume: „2019, 2020: Fläche im Abschluss nicht gespeichert …“ (Blätter der
// Berichte über mehrere Jahre, #1144; am Bildschirm steht der Satz an seiner Zeile)
export function groupedNotes(list: readonly { label: string; notes: readonly string[] }[]): string[] {
  const byText = new Map<string, string[]>()
  for (const l of list) for (const n of l.notes) byText.set(n, [...(byText.get(n) ?? []), l.label])
  return [...byText].map(([text, labels]) => `${labels.join(', ')}: ${text}`)
}
