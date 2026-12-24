// Prüfungen der Schnittstelle, Thema Zähler und Ablesungen (#1244); benutzt von `crawl` und der Namenssuche
import type { ThemeCheck } from './theme.ts'

const TEXTS = ['meters.name', 'meters.meter_number', 'meters.market_location', 'meters.unit']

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
  // Die Namenssuche hält jede Spalte `…reason` für einen Auswahlwert; diese ist Freitext und bekommt ihr Merkwort deshalb hier.
  // Eine Begründung gibt es nur an einer Schätzung.
  seed: (c) => c.exec("UPDATE readings SET estimated = 1, estimate_reason = 'Merkwort-readings-estimate_reason-' || rowid"),
  marked: [...TEXTS, 'readings.note'],
  names: [...TEXTS, 'readings.estimate_reason'],
}
