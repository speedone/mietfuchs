// Prüfungen der Schnittstelle, Thema Kosten und Heizkostenabrechnung (#1244); benutzt von `crawl` und der Namenssuche
import type { ThemeCheck } from './theme.ts'

export const costsCheck: ThemeCheck = {
  crawl: async () => [],
}
