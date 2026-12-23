// Typen für scripts/virustotal-check.mjs, damit server/test/virustotal-check.test.ts sie prüfen kann.
export type Finding = { engine: string, category: 'malicious' | 'suspicious', result: string }
export function findings(results: Record<string, { category?: string, result?: string | null }>): Finding[]
export type Checked = { file: string, sha256: string, stats: Record<string, number> | null, found: Finding[], error?: string, analysedOn?: string, reason?: string }
export type Io = { until?: number, fetch: (url: string, init?: RequestInit) => Promise<Response>, sleep: (ms: number) => Promise<unknown>, now: () => number }
export function report(checked: Checked[]): string
export function recheckAll(key: string, targets: { sha256: string, name: string }[], io?: Io, onResult?: (c: Checked) => void): Promise<Checked[]>
export function run(args: string[], env: Record<string, string | undefined>, io?: Io): Promise<number>
