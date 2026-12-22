import type { ReactNode } from 'react'
import { useOptionalProperty } from '../property'
import { useOptionalPeriod } from '../period'
import { pageContextLine, type PageContextKind } from '../propertyView'
import { TabActions, useTabSlot } from './TabActions'

const ALL_PROPERTIES = { name: 'Alle Objekte' }

// Einheitlicher Seitenkopf: Kontextzeile, Titel + Untertitel links, Primäraktion(en) rechts. Ersetzt das
// bisherige Muster (h1 + p.sub einzeln, Aktion irgendwo in der Seite) auf allen Seiten.
//
// Die Kontextzeile (#346 Schritt 8, M13) nennt Objekt und Abrechnungszeitraum, in denen die Seite steht,
// „Lindenweg 12 · Abrechnungsjahr 2025“. Sie ist nur Anzeige: Gewählt wird beides in der Seitenleiste bzw. im
// Menüblatt (Wächter S18). Am Handy nennt der angeheftete Kopf Objekt und Zeitraum, dort entfällt sie auf dem
// Bildschirm (index.css). Gedruckt wird sie, damit das Papier sagt, für welches Objekt und Jahr es gilt.
// Seit #157 nennt der Seitenkopf das Objekt; vorher sah ein leeres neues Objekt aus wie ein verlorener Bestand.
export default function PageHeader({
  title,
  subtitle,
  actions,
  context = 'period',
  allProperties = false,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  context?: PageContextKind
  // Die Ansicht gilt für alle Objekte (Bericht „Ergebnis aller Objekte“): „Alle Objekte“ statt des gewählten
  allProperties?: boolean
}) {
  // Als Reiter einer anderen Seite (#991, Schritt 4) nur die Knöpfe, im Kopf der Gastseite (TabActions.tsx)
  const slot = useTabSlot()
  // Ohne Provider (Tests einzelner Seiten) ohne Objekt bzw. ohne Zeitraum, statt zu werfen.
  const property = useOptionalProperty()?.property ?? null
  const period = useOptionalPeriod()
  const line = pageContextLine(context, allProperties ? ALL_PROPERTIES : property, period)
  if (slot) return <TabActions slot={slot}>{actions}</TabActions>
  return (
    <div className="page-head">
      <div className="page-head-text">
        {line && <p className="page-context" data-testid="page-context">{line}</p>}
        <h1>{title}</h1>
        {subtitle && <p className="sub">{subtitle}</p>}
      </div>
      {actions && <div className="page-head-actions no-print">{actions}</div>}
    </div>
  )
}
