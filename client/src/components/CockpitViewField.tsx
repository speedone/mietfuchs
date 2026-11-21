// Der Umschalter des Cockpits ab dem zweiten Objekt (#700), wie der Filter „Objekt“ im Verlauf: Das Objekt selbst wählt
// weiter nur die Seitenleiste, hier steht nur, ob die Seite dieses eine oder alle zeigt. Kein Speichern von Daten, die
// Wahl ist eine Ansicht (cockpitView.ts).
import type { CockpitView } from '../cockpitView'
import Field from './Field'

export default function CockpitViewField({ view, onChange }: { view: CockpitView; onChange: (view: CockpitView) => void }) {
  return (
    <div className="field-grid no-print mb-4">
      <Field label="Objekt">
        <select value={view} onChange={(e) => onChange(e.target.value === 'all' ? 'all' : 'own')}>
          <option value="own">Nur gewähltes Objekt</option>
          <option value="all">Alle Objekte</option>
        </select>
      </Field>
    </div>
  )
}
