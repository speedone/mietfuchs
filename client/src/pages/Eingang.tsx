// Die Seite „Eingang“ (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitte 4, 8
// und 12; vorher Seite „Belege“): eine Ablage für jede Datei und die Arbeitsliste. Was dort steht, zeigt BelegeEingang.tsx;
// Sprünge zu einem Beleg, der in den Ordner der Unterlagen gehört, leitet Belege.tsx weiter.
import { useState, type ComponentProps } from 'react'
import PageHeader from '../components/PageHeader'
import { TabActionsSlot } from '../components/TabActions'
import Belege from './Belege'

type Props = Omit<ComponentProps<typeof Belege>, 'view' | 'makeTenantFolder' | 'openPack' | 'onPackOpened'>

// „Dateien ablegen …“ steht oben rechts wie die Aktion jeder Seite (#991, ein Ort je Aktion); die Ablage stellt ihn über
// TabActions in den Kopf, denn sie hält die Dateiauswahl.
export default function Eingang(props: Props) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <>
      <PageHeader
        actions={<div ref={setSlot} className="contents" />}
        title="Eingang"
        subtitle="Legen Sie hier jede Datei ab: Rechnungen und Zählerfotos werden ausgewertet, Verträge, Protokolle und Schreiben bestätigen Sie mit „Passt“ für die Unterlagen. Erfasste Rechnungen stehen dort in der Ansicht „Nach Kostenart“."
      />
      <TabActionsSlot element={slot} active>
        <Belege {...props} view="eingang" />
      </TabActionsSlot>
    </>
  )
}
