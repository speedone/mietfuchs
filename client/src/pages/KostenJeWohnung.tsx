import CostsByUnitCard from '../components/CostsByUnitCard'
import { useSectionJump, type FocusProps } from '../focus'
import { useProperty } from '../property'

// Reiter „Kosten je Wohnung“ der Seite Kosten (#1010; vorher eine Karte im Vergleich zum Vorjahr, davor ein Reiter der
// Wartung, #801). Die Karte lädt selbst und wählt das Kalenderjahr; ein Sprung aus „Erledigt & Schäden“ hebt sie hervor.
export const COSTS_BY_UNIT_SUBTITLE = 'Was je Wohnung im Kalenderjahr bezahlt wurde, mit den Kosten aus eingetragenen Arbeiten.'

export default function KostenJeWohnung({ focus, onFocusDone }: FocusProps) {
  const { property } = useProperty()
  const jumpProps = useSectionJump(focus, ['costsByUnit'], true, onFocusDone)
  return <CostsByUnitCard propertyId={property?.id ?? null} jump={jumpProps('costsByUnit')} />
}
