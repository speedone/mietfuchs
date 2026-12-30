// Wie viele Migrationsschritte jede veröffentlichte Nebenversion mitbrachte (#318, Sicherungspunkte im Verlauf).
//
// Daraus liest der Verlauf, auf welche Version ein Update ging, vor dem eine Sicherung `mietfuchs.sqlite.vor-<Schritt>`
// entstand: Ihr Name nennt den ersten Schritt, den dieses Update nachholte, und mit ihm kam die erste Version, die ihn
// enthält. **Grenze**: Ging ein Update über mehrere Versionen (0.10 auf 0.12), nennt das die erste davon; genau ist nur
// die Angabe der Merkdatei (`sicherung-vor-update.json`, `version`), die der Server beim Update selbst schreibt.
//
// **Beim Release einer neuen Nebenversion hier eintragen**, mit der Zahl der Dateien in server/drizzle/*.sql. Ein
// Wächter in snapshots.test.ts verlangt nur, dass die Nebenversion aus server/package.json eingetragen ist; die Zahl der
// Schritte prüft erst beim Tag law-release.test.ts (`MIETFUCHS_RELEASE=1`, Schritt „Rechtsregister geprüft?“ in
// release.yml). Patchversionen ohne neuen Schritt brauchen keinen; eine Patchversion mit neuen Schritten (kleine Releases
// erscheinen als Patch) bekommt einen eigenen Eintrag mit ihrer Fassung. Gezählt aus den Tags (git ls-tree v0.x.0 -- server/drizzle).
export const RELEASE_STEPS: readonly { version: string, steps: number }[] = [
  { version: '0.8.0', steps: 1 },
  { version: '0.9.0', steps: 12 },
  { version: '0.10.0', steps: 14 },
  { version: '0.11.0', steps: 56 },
  { version: '0.12.0', steps: 63 },
  { version: '0.13.0', steps: 77 },
  { version: '0.14.0', steps: 84 },
  { version: '0.15.0', steps: 85 },
  { version: '0.16.0', steps: 92 },
  { version: '0.17.0', steps: 94 },
  { version: '0.18.0', steps: 103 },
  { version: '0.19.0', steps: 110 },
  { version: '0.20.0', steps: 113 },
  { version: '0.21.0', steps: 115 },
  { version: '0.22.0', steps: 137 },
  { version: '0.23.0', steps: 143 },
  { version: '0.24.0', steps: 144 },
  { version: '0.24.1', steps: 145 },
  { version: '0.25.0', steps: 145 },
  { version: '0.26.0', steps: 150 },
  { version: '0.27.0', steps: 160 },
  { version: '0.28.0', steps: 166 },
  { version: '0.29.0', steps: 183 },
  { version: '0.30.0', steps: 194 },
]

const parts = (version: string): number[] => version.split(/[.-]/).slice(0, 3).map((p) => Number.parseInt(p, 10) || 0)
const compare = (a: string, b: string): number => {
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

// Die Version, die den Schritt an Stelle `index` (ab 0) als erste enthielt; null, wenn ihn noch keine veröffentlichte
// Version enthält (ein Stand von main zwischen zwei Releases).
export function versionBringing(index: number): string | null {
  return RELEASE_STEPS.find((r) => r.steps > index)?.version ?? null
}

// Wie viele Schritte eine Version enthält (die jüngste Nebenversion bis zu ihr).
export function releaseStepsOf(version: string): number {
  let steps = 0
  for (const r of RELEASE_STEPS) if (compare(r.version, version) <= 0) steps = r.steps
  return steps
}
