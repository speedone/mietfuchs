// Prüfungen der Schnittstelle, Thema Mietkonto und Kautionen (#1244); benutzt von `crawl` und der Namenssuche
import type { ThemeCheck } from './theme.ts'

export const ledgerCheck: ThemeCheck = {
  crawl: async () => [],
}
