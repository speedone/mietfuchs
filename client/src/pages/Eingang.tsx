// Die Seite „Eingang“ (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitte 4, 8
// und 12; vorher Seite „Belege“): eine Ablage für jede Datei und die Arbeitsliste. Was dort steht, zeigt BelegeEingang.tsx;
// Sprünge zu einem Beleg, der in den Ordner der Unterlagen gehört, leitet Belege.tsx weiter.
import type { ComponentProps } from 'react'
import PageHeader from '../components/PageHeader'
import Belege from './Belege'

type Props = Omit<ComponentProps<typeof Belege>, 'view' | 'makeTenantFolder' | 'openPack' | 'onPackOpened'>

export default function Eingang(props: Props) {
  return (
    <>
      <PageHeader
        title="Eingang"
        subtitle="Legen Sie hier jede Datei ab: Rechnungen und Zählerfotos werden ausgewertet, Verträge, Protokolle und Schreiben bestätigen Sie mit „Passt“ für die Unterlagen. Erfasste Rechnungen stehen dort in der Ansicht „Nach Kostenart“."
      />
      <Belege {...props} view="eingang" />
    </>
  )
}
