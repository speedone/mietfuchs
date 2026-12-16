// Reiter ohne React (#991, Konzept 2026-12-16 Abschnitt 2): welche Taste welchen Reiter wählt und welche gemerkte
// Kennung gilt. Der Baustein steht in components/Tabs.tsx.

// Pfeil links und rechts laufen um, Pos1 und Ende springen an die Enden (WAI-ARIA Tabs); jede andere Taste gehört nicht
// dem Reiter (`null`), auch Tab und Enter.
export function nextTab<T extends string>(ids: readonly T[], current: T, key: string): T | null {
  if (ids.length === 0) return null
  const at = Math.max(0, ids.indexOf(current))
  if (key === 'Home') return ids[0] ?? null
  if (key === 'End') return ids[ids.length - 1] ?? null
  if (key === 'ArrowRight') return ids[(at + 1) % ids.length] ?? null
  if (key === 'ArrowLeft') return ids[(at + ids.length - 1) % ids.length] ?? null
  return null
}

// Die gemerkte Kennung, wenn es den Reiter gibt; eine frühere über `migrate`, wenn die Weiterleitung einen gültigen
// ergibt; sonst der erste.
export function readStoredTab<T extends string>(raw: string | null, ids: readonly T[], fallback: T, migrate?: (raw: string) => T | null): T {
  if (raw === null) return fallback
  if ((ids as readonly string[]).includes(raw)) return raw as T
  const moved = migrate?.(raw) ?? null
  return moved !== null && ids.includes(moved) ? moved : fallback
}
