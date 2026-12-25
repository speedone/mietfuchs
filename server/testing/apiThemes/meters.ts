// Prüfungen der Schnittstelle, Thema Zähler und Ablesungen (#1244); benutzt von `crawl` und der Textprüfung
import type { ThemeCheck } from './theme.ts'

const TEXTS = ['meters.name', 'meters.meter_number', 'meters.unit']

export const metersCheck: ThemeCheck = {
  crawl: async (get, propertyId, years) => {
    const at = `/properties/${propertyId}`
    const out = [
      await get(`${at}/meters`, '/properties/{propertyId}/meters'),
      await get(`${at}/readings?from=2000-01-01`, '/properties/{propertyId}/readings'),
    ]
    for (const year of years) out.push(await get(`${at}/consumption/${year}-01`, '/properties/{propertyId}/consumption/{period}'))
    return out
  },
  marked: [...TEXTS, 'meters.market_location', 'readings.note'],
  texts: [...TEXTS, 'readings.estimate_reason'],
}
