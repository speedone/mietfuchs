// Die Ausstattung der Wohnung im Fenster „Mieterhöhung“ (#801, Entwurf 10.6; #1052): eingeklappt, was am Tag des
// Wirksamwerdens in der Wohnung und am Haus vorhanden ist (Seite „Ausstattung & Wartung“), getrennt nach Ausstattung
// (Wohnwert) und Geräten und Anlagen, zum Anhaken für das Schreiben. Ein angehakter Punkt der Ausstattung bietet
// „Zu- oder Abschlag“ (ein Merkmal mit seiner Bezeichnung); vom Mieter Eingebautes nie, dafür der Knopf, der es als
// Merkmal „vom Mieter geschaffen“ einträgt (`tenantFixtureFeatures`). Gerechnet wird nur über die Merkmale; die Auswahl
// steht im Schreiben als Aufzählung (shared/rentEquipment.ts, rentEquipmentForm.ts). Lädt die Ausstattung selbst;
// scheitert das, fehlt der Abschnitt (die Merkmale lassen sich weiter von Hand eintragen).
import { useEffect, useState } from 'react'
import { api } from '../api'
import { TENANT_FIXTURES_NOTE, tenantFixtureFeatures } from '../equipmentForm'
import { withProperty } from '../property'
import type { RentFeatureValue } from '../rentIncreaseForm'
import { choiceFeatureProblem, choiceNote, EQUIPMENT_CHOICE_HINT, featureFor, hasFeatureFor, selectedIn, staleChoices, toggleChoice } from '../rentEquipmentForm'
import { RENT_EQUIPMENT_GROUP_LABELS, rentEquipmentChoices } from '../../../shared/rentEquipment.ts'
import type { Equipment, RentEquipmentGroup } from '../../../shared/types.ts'
import { NoticeBox } from './Notice'

export default function RentEquipmentSection({ propertyId, unitId, parentUnitId, tenancyId, features, day, chosen, onChoose, onAdd }: {
  propertyId: string | null | undefined
  unitId: string
  // bei einem Zimmer seine Wohnung (#1074, Energieausweis)
  parentUnitId?: string | null
  tenancyId: string
  features: readonly RentFeatureValue[]
  // Tag, an dem die Ausstattung bestehen muss (erster Tag des Wirksamwerdens, sonst heute)
  day: string
  // die angehakten Punkte (Kennungen), Voreinstellung keine
  chosen: readonly string[]
  onChoose: (ids: string[]) => void
  onAdd: (added: RentFeatureValue[]) => void
}) {
  const [all, setAll] = useState<Equipment[] | null>(null)
  useEffect(() => {
    let alive = true
    api<Equipment[]>(withProperty('/api/equipment', propertyId ?? null))
      .then((list) => { if (alive) setAll(Array.isArray(list) ? list : null) })
      .catch(() => { if (alive) setAll(null) })
    return () => { alive = false }
  }, [propertyId])
  const at = { propertyId: propertyId ?? '', unitId, parentUnitId, tenancyId, day }
  const choices = all === null ? [] : rentEquipmentChoices(all, at)
  // Was am Tag nicht zur Wahl steht (anderes Wirksamwerden, ausgebaut), nennt der Abschnitt; es bleibt gewählt, bis der
  // Vermieter es herausnimmt (Durchsicht S6), und der Server lehnt das Anlegen sonst mit Satz ab.
  const kept = selectedIn(chosen, choices)
  const stale = all === null ? [] : staleChoices(chosen, choices, all)
  const problem = all === null ? null : choiceFeatureProblem(features, all, at, kept)
  // Durchsicht S5: einmal aufgeklappt (Auswahl, Meldung oder von Hand) bleibt der Abschnitt offen, bis der Vermieter ihn
  // zuklappt; er klappt nicht unter der Hand zu, wenn der letzte Haken oder die Meldung verschwindet.
  const [open, setOpen] = useState(false)
  const wantsOpen = chosen.length > 0 || problem !== null
  useEffect(() => { if (wantsOpen) setOpen(true) }, [wantsOpen])
  if (all === null || (choices.length === 0 && chosen.length === 0)) return null
  const existing = features.map((f) => ({ label: f.label, kind: f.kind, amount: 0, byTenant: f.byTenant }))
  const offered = tenantFixtureFeatures(all, unitId, tenancyId, existing, day)
  const tenantBuilt = choices.some((c) => c.byTenant)
  const group = (g: RentEquipmentGroup) => {
    const list = choices.filter((c) => c.group === g)
    if (list.length === 0) return null
    return (
      <fieldset className="grid gap-1">
        <legend className="field-legend">{RENT_EQUIPMENT_GROUP_LABELS[g]}</legend>
        {list.map((c) => {
          const on = kept.includes(c.id)
          const note = choiceNote(c)
          return (
            <div key={c.id} className="flex flex-wrap items-center gap-2">
              <label className="checkline">
                <input type="checkbox" checked={on} onChange={(e) => onChoose(toggleChoice(chosen, c.id, e.target.checked))} />
                <span>{c.text}{note ? <span className="muted">{` (${note})`}</span> : null}</span>
              </label>
              {on && g === 'fittings' && !c.byTenant && (
                <button type="button" className="btn small secondary" disabled={hasFeatureFor(features, c)} aria-label={`Zu- oder Abschlag für „${c.label}“`}
                  onClick={() => onAdd([featureFor(c)])}>
                  {hasFeatureFor(features, c) ? 'Merkmal eingetragen' : 'Zu- oder Abschlag'}
                </button>
              )}
            </div>
          )
        })}
      </fieldset>
    )
  }
  return (
    <details data-rent-equipment="" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{`Ausstattung der Wohnung (${choices.length})`}</summary>
      <div className="grid gap-2">
        <p className="m-0">{EQUIPMENT_CHOICE_HINT}</p>
        {group('fittings')}
        {group('devices')}
        {tenantBuilt && <p className="m-0">{TENANT_FIXTURES_NOTE}</p>}
        {offered.length > 0 && (
          <div>
            <button type="button" className="btn secondary" onClick={() => onAdd(offered.map((f) => ({ label: f.label, direction: 'surcharge', kind: 'percent', amount: '', byTenant: true })))}>
              {`Vom Mieter Eingebautes als Merkmal eintragen (${offered.length})`}
            </button>
          </div>
        )}
        {stale.length > 0 && (
          <NoticeBox level="warning" fix={{ label: 'Aus der Auswahl nehmen', onClick: () => onChoose(kept) }}>
            {`Gewählt, aber am ${day.split('-').reverse().join('.')} nicht vorhanden: ${stale.join(', ')}. Das Schreiben lässt sich so nicht anlegen.`}
          </NoticeBox>
        )}
        {problem && <NoticeBox level="warning">{problem}</NoticeBox>}
      </div>
    </details>
  )
}
