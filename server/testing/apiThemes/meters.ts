// Prüfungen der Schnittstelle, Thema Zähler und Ablesungen (#1244); benutzt von `crawl` und der Namenssuche
import type { ThemeCheck } from './theme.ts'

export const metersCheck: ThemeCheck = {
  crawl: async () => [],
}
