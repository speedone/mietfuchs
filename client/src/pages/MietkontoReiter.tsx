import { useEffect, useState } from 'react'
import PageHeader from '../components/PageHeader'
import Tabs, { TabPanel, useStoredTab, type TabDef } from '../components/Tabs'
import { TabActionsSlot } from '../components/TabActions'
import DepositOverview, { type DepositOverviewScope } from '../components/DepositOverview'
import { depositScopeShown } from '../depositOverview'
import { useProperty } from '../property'
import type { FocusProps, JumpTarget } from '../focus'
import type { NoticeTab } from '../notices'
import type { Settings } from '../types'
import { MIETKONTO_TABS, type MietkontoTab } from '../mietkontoTabs'
import Mietkonto, { PAYMENTS_SUBTITLE } from './Mietkonto'
import Kontoauszug, { BankSubtitle } from './Kontoauszug'

// Seite Mietkonto in Reitern (#991, Schritt 4): Zahlungen (das bisherige Mietkonto), Kontoauszug einlesen (vorher eine
// eigene Seite) und Kautionen (vorher ein Fenster der Stammdaten). Titel, Untertitel und Kontextzeile gehören dem
// Reiter, der offen ist (Konzept Regel 6): Zahlungen rechnen im Kalenderjahr, ein Konto empfängt Mieten mehrerer
// Häuser, die Kautionen gelten dem Objekt oder allen. Die Knöpfe stellt der Reiter über `TabActions` in den Kopf.
const TAB_DEFS: readonly TabDef<MietkontoTab>[] = [
  { id: 'zahlungen', label: 'Zahlungen' },
  { id: 'kontoauszug', label: 'Kontoauszug' },
  { id: 'kautionen', label: 'Kautionen' },
]
const DEPOSIT_SUBTITLE = 'Alle Kautionen mit Ein- und Auszahlungen und dem Stand heute.'

export default function MietkontoReiter({ focus, onFocusDone, onNavigate, settings = null, onStockChanged }: FocusProps & {
  onNavigate?: (tab: NoticeTab, focus?: JumpTarget) => void
  // Für das Fenster „Kaution“ im Reiter Kautionen: Absender und Neuladen des Bestands wie in den Stammdaten
  settings?: Settings | null
  onStockChanged?: () => void
}) {
  const [tab, setTab] = useStoredTab<MietkontoTab>('mietfuchs.mietkonto.reiter', MIETKONTO_TABS, 'zahlungen', { page: 'mietkonto' })
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const { properties } = useProperty()
  const [depositScope, setDepositScope] = useState<DepositOverviewScope>('property')
  // Jedes Sprungziel des Mietkontos gehört zu den Zahlungen (ein Mietverhältnis, ein Monat)
  useEffect(() => {
    if (focus) setTab('zahlungen')
  }, [focus, setTab])
  const context = tab === 'zahlungen' ? 'calendar' : tab === 'kautionen' && depositScopeShown(depositScope, properties) === 'property' ? 'property' : 'none'
  const subtitle = tab === 'zahlungen' ? PAYMENTS_SUBTITLE : tab === 'kontoauszug' ? <BankSubtitle /> : DEPOSIT_SUBTITLE
  return (
    <>
      <PageHeader context={context} title="Mietkonto" subtitle={subtitle} actions={<div ref={setSlot} className="contents" />} />
      <Tabs label="Bereich des Mietkontos" idPrefix="mietkonto" tabs={TAB_DEFS} value={tab} onChange={setTab} />
      <TabPanel idPrefix="mietkonto" id="zahlungen" value={tab}>
        <TabActionsSlot element={slot} active={tab === 'zahlungen'}>
          <Mietkonto focus={focus} onFocusDone={onFocusDone} onNavigate={onNavigate} />
        </TabActionsSlot>
      </TabPanel>
      <TabPanel idPrefix="mietkonto" id="kontoauszug" value={tab}>
        <TabActionsSlot element={slot} active={tab === 'kontoauszug'}>
          <Kontoauszug />
        </TabActionsSlot>
      </TabPanel>
      <TabPanel idPrefix="mietkonto" id="kautionen" value={tab}>
        <DepositOverview scope={depositScope} onScopeChange={setDepositScope} onNavigate={onNavigate} settings={settings} onStockChanged={onStockChanged} />
      </TabPanel>
    </>
  )
}
