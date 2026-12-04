// Eine Zahl, wie sie Menschen in Deutschland eintippen (#105). Der Leser selbst und die Frage nach dem mehrdeutigen
// Tausenderpunkt stehen in shared/numbers.ts, weil der Server beim Einlesen aus einer Tabelle (#695) dieselbe
// Schreibweise liest; hier bleibt, was nur die Formulare brauchen.
export { ambiguousThousands, parseNumberDe } from '../../shared/numbers.ts'

export const ambiguousText = (raw: string): string => {
  const t = raw.trim()
  return `Meinen Sie ${t.replace('.', ',')} oder ${t.replace('.', '')}? Bitte schreiben Sie Nachkommastellen mit Komma (${t.replace('.', ',')}) und Tausender ohne Punkt (${t.replace('.', '')}).`
}
