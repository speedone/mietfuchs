// Prüfungen der Schnittstelle, Thema Fristen, Hinweise und Berichte (#1244); benutzt von `crawl` und der Namenssuche
import type { ThemeCheck } from './theme.ts'

export const reportsCheck: ThemeCheck = {
  crawl: async () => [],
}
