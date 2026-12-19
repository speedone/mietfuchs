import { useEffect, useState, type ComponentProps } from 'react'
import PageHeader from '../components/PageHeader'
import Tabs, { TabPanel, useStoredTab, type TabDef } from '../components/Tabs'
import { TabActionsSlot } from '../components/TabActions'
import type { NavTarget } from '../nav'
import type { JumpTarget } from '../focus'
import { KOSTEN_TABS, kostenTabContext, kostenTabOf, type KostenTab } from '../mietkontoTabs'
import Kosten, { COSTS_SUBTITLE } from './Kosten'
import Uebersicht, { COMPARISON_SUBTITLE } from './Uebersicht'
import KostenJeWohnung, { COSTS_BY_UNIT_SUBTITLE } from './KostenJeWohnung'

// Seite Kosten in Reitern (#991, Schritt 4): Positionen (die bisherige Seite Kosten), Überblick & Vorjahr (vorher die
// Seite „Kostenvergleich“: Stand der Abrechnung, Ergebnis je Mieter, Vergleich zum Vorjahr) und seit #1010 Kosten je
// Wohnung (vorher eine Karte im Überblick). Die ersten beiden stehen im gewählten Zeitraum, „Kosten je Wohnung“ im
// Kalenderjahr (`kostenTabContext`). Ein Sprung auf „Kosten je Wohnung“ öffnet deren Reiter, jeder andere die Positionen
// (`kostenTabOf`).
const TAB_DEFS: readonly TabDef<KostenTab>[] = [
  { id: 'positionen', label: 'Positionen' },
  { id: 'vergleich', label: 'Überblick & Vorjahr' },
  { id: 'wohnungen', label: 'Kosten je Wohnung' },
]
const SUBTITLES: Record<KostenTab, string> = { positionen: COSTS_SUBTITLE, vergleich: COMPARISON_SUBTITLE, wohnungen: COSTS_BY_UNIT_SUBTITLE }

type Props = ComponentProps<typeof Kosten> & { onNavigate: (tab: NavTarget) => void }

export default function KostenReiter({ onNavigate, ...costs }: Props) {
  const [tab, setTab] = useStoredTab<KostenTab>('mietfuchs.kosten.reiter', KOSTEN_TABS, 'positionen', { page: 'kosten' })
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  // „Aus {Vorjahr} übernehmen …“ im Vergleich (#1004): ein Sprung innerhalb der Seite, wie ein Ziel von außen
  const [carryJump, setCarryJump] = useState<JumpTarget | null>(null)
  const focus = costs.focus ?? carryJump
  const onFocusDone = () => { setCarryJump(null); costs.onFocusDone?.() }
  // Ein Beleg oder eine Arbeit, die das Formular öffnen sollen, gehören in die Positionen
  const wanted = kostenTabOf(focus) ?? (costs.receiptStart || costs.workStart ? 'positionen' : null)
  useEffect(() => {
    if (wanted) setTab(wanted)
  }, [wanted, focus, costs.receiptStart, costs.workStart, setTab])
  // Jeder Teil bekommt nur das Ziel, das in ihm liegt; das andere könnte er sonst als erledigt melden. Und erst, wenn sein
  // Reiter offen ist (Durchsicht Schritt 4, S2): Vorher steht der Knopf zum Anlegen nicht im Kopf, und das Formular merkte
  // sich keinen Platz für den Fokus danach. Ebenso Beleg und Arbeit, die das Formular öffnen.
  const focusFor = (id: KostenTab) => (wanted === id && tab === id ? focus : null)
  const open = tab === 'positionen'
  return (
    <>
      <PageHeader context={kostenTabContext(tab)} title="Kosten" subtitle={SUBTITLES[tab]} actions={<div ref={setSlot} className="contents" />} />
      <Tabs label="Bereich der Kosten" idPrefix="kosten" tabs={TAB_DEFS} value={tab} onChange={setTab} />
      <TabPanel idPrefix="kosten" id="positionen" value={tab}>
        <TabActionsSlot element={slot} active={tab === 'positionen'}>
          <Kosten {...costs} focus={focusFor('positionen')} onFocusDone={onFocusDone} receiptStart={open ? costs.receiptStart : null} workStart={open ? costs.workStart : null} />
        </TabActionsSlot>
      </TabPanel>
      <TabPanel idPrefix="kosten" id="vergleich" value={tab}>
        <Uebersicht embedded onNavigate={onNavigate}
          onCarryOver={(category) => setCarryJump({ kind: 'carryOver', category })} />
      </TabPanel>
      <TabPanel idPrefix="kosten" id="wohnungen" value={tab}>
        <KostenJeWohnung focus={focusFor('wohnungen')} onFocusDone={onFocusDone} />
      </TabPanel>
    </>
  )
}
