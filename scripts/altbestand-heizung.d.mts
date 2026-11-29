// Typen für den Import aus server/test/frozen-pfade.test.ts (#759); der Server übersetzt ohne allowJs. Die Datei selbst
// prüft `npm run typecheck` mit checkJs (scripts/tsconfig.json).
export type SeedApi = {
  base: string
  get: (p: string) => Promise<any>
  post: (p: string, b?: unknown) => Promise<any>
  put: (p: string, b?: unknown) => Promise<any>
}
export function seedHeating(api: SeedApi, years: { YEAR: number, PREV: number }): Promise<{ year: number, extra: string[], notes: string[] }>
