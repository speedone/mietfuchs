// Das erste Jahr, für das der CO₂-Preis noch nicht veröffentlicht ist, und die Uhr dazu: Der Server nimmt einen Eintrag nur bis
// ins Folgejahr von heute an (db/lawOverrides.ts). Zwischen Veröffentlichung und Jahreswechsel gibt es deshalb kein Jahr zum
// Eintragen, und Tests über die Route stellen seine Uhr vor. Beides folgt dem Register, wenn der nächste Wert dazukommt (#110).
import { co2Price } from '../../shared/law/co2kostaufg.ts'

const open = co2Price.versions.find((v) => v.value === null)?.validFrom
if (!open) throw new Error('Rechtsregister: kein offenes Jahr beim CO₂-Preis')
export const openPriceYear = Number(open.slice(0, 4))

export function openPriceClock(): NodeJS.ProcessEnv {
  if (new Date().getFullYear() >= openPriceYear - 1) return {}
  return { NKA_TEST_CLOCK: `${openPriceYear - 1}-01-15T12:00:00Z`, NODE_OPTIONS: `--import=${new URL('./clock.ts', import.meta.url).href}` }
}
