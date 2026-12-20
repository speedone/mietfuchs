// Übersicht der Mieterhöhungen (#1067, Entwurf docs/superpowers/specs/2026-12-20-mieterhoehung-uebersicht-design.md):
// je laufendem Mietverhältnis Kaltmiete und je m², frühester Termin, Kappungsgrenze und möglicher Mehrbetrag, als Tabelle
// mit Sortierung, Suche und Filter (#1051). Rechnet nichts: Die Zeilen kommen von `GET /api/rent-increase-overview`
// (dieselbe Rechnung wie das Fenster „Mieterhöhung“), Texte und Filter aus rentIncreaseOverview.ts. Einstieg: Seitenkopf
// des Reiters „Mietverhältnisse“ der Stammdaten; „Mieterhöhung“ je Zeile führt in das Fenster des Mietverhältnisses.
//
// #1044 (Gruppen mit gemeinsamen Vergleichswohnungen) setzt hier an: Die Zeilen tragen einen festen Schlüssel
// (`tenancyId`), eine Auswahlspalte wie in Kosten (#1012) kommt vor „Wohnung“, „Gruppe bilden“ über die Tabelle.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, fmtArea, fmtDate, fmtEuro } from '../api'
import { useProperty, withProperty } from '../property'
import { isArchived } from '../../../shared/archive.ts'
import type { RentIncreaseOverview, RentIncreaseOverviewRow } from '../types'
import { monthLabel } from '../monthText'
import { perM2Text, INCLUSIVE_NOTE } from '../unitTable'
import {
  capNote, comparisonCents, increaseText, MINIMUM_STORAGE_KEY, minimumCents, minimumProblem, overviewSpec, overviewViewRows, readMinimum, type OverviewViewRow,
} from '../rentIncreaseOverview'
import { useTableView } from '../useTableView'
import { useLoad } from '../useLoad'
import Drawer from './Drawer'
import Field from './Field'
import LoadGate from './LoadGate'
import Table from './Table'
import TableTools, { SortHeader } from './TableTools'
import Term from './Term'

const SCOPES = ['property', 'all'] as const

function storedMinimum(): string {
  try { return readMinimum(localStorage.getItem(MINIMUM_STORAGE_KEY)) } catch { return '' }
}

// Die Eingabe erst nach einer Pause, damit nicht jeder Tastendruck neu rechnet
function useSettled<T>(value: T, ms = 400): T {
  const [shown, setShown] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setShown(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return shown
}

// Nur Ansicht: nichts zu verwerfen, der Stand des Fensters ändert sich nicht (wie `initialScope` der Belegung)
const VIEW_ONLY = 'mieterhoehungen'

export default function RentIncreaseOverviewDrawer({ comparisonText, onComparisonText, onOpen, onClose }: {
  // Die Vergleichsmiete der Übersicht hält die Seite, damit sie nach dem Fenster „Mieterhöhung“ wieder dasteht; gemerkt
  // wird sie nicht (ein alter Wert führte in die Irre).
  comparisonText: string
  onComparisonText: (text: string) => void
  // „Mieterhöhung“ einer Zeile: die Seite schließt die Übersicht und öffnet das Fenster (ein anderes Objekt: wechselt es)
  onOpen: (row: RentIncreaseOverviewRow) => void
  onClose: () => void
}) {
  const { properties, property } = useProperty()
  const several = properties.filter((p) => !isArchived(p)).length >= 2
  const [minimumText, setMinimumText] = useState(storedMinimum)
  useEffect(() => {
    try { localStorage.setItem(MINIMUM_STORAGE_KEY, minimumCents(minimumText) !== null ? minimumText : '') } catch { /* ohne Speicher gilt die Wahl bis zum Schließen */ }
  }, [minimumText])
  const minimum = minimumCents(minimumText)
  const settledComparison = useSettled(comparisonText)
  const comparison = comparisonCents(settledComparison)
  const comparisonError = comparisonCents(comparisonText) === undefined ? 'Bitte einen Betrag je m² über 0 eingeben, etwa „9,80“.' : null

  const [data, setData] = useState<RentIncreaseOverview | null>(null)
  const [scope, setScopeState] = useState<string>('property')
  const all = several && scope === 'all'
  const load = useCallback(async (signal: AbortSignal) => {
    if (comparison === undefined) return
    const q = `/api/rent-increase-overview?scope=${all ? 'all' : 'property'}${comparison !== null ? `&comparison=${comparison}` : ''}`
    const next = await api<RentIncreaseOverview>(all ? q : withProperty(q, property?.id), { signal })
    if (!signal.aborted) setData(next)
  }, [all, comparison, property?.id])
  const { state, retry } = useLoad(load)

  const withComparison = data?.comparisonCentsPerM2 != null
  const rows = useMemo(() => overviewViewRows(data?.rows ?? [], minimum, withComparison), [data, minimum, withComparison])
  const spec = useMemo(() => overviewSpec({ all }), [all])
  const view = useTableView({ id: 'mieterhoehungen', rows, spec, scopes: several ? SCOPES : [], defaultScope: 'property' })
  useEffect(() => { setScopeState(view.state.scope ?? 'property') }, [view.state.scope])

  const scopeField = several ? (
    <Field label="Objekte">
      <select value={view.state.scope ?? 'property'} onChange={(e) => view.setScope(e.target.value === 'all' ? 'all' : 'property')}>
        <option value="property">{property?.name ?? 'Dieses Objekt'}</option>
        <option value="all">Alle Objekte</option>
      </select>
    </Field>
  ) : undefined

  const row = (r: OverviewViewRow) => {
    const amount = increaseText(r, withComparison)
    const elsewhere = r.propertyId !== property?.id
    return (
      <tr key={r.key} {...view.rowProps(r.key)}>
        {all && <td data-label="Objekt">{r.propertyName}</td>}
        <td data-label="Wohnung">{r.unitName}</td>
        <td className="num" data-label="Fläche">{r.areaM2 > 0 ? fmtArea(r.areaM2) : ''}</td>
        <td data-label="Mieter">{r.tenantName}</td>
        <td className="num" data-label="Kaltmiete">
          {r.rentTodayCents !== null ? fmtEuro(r.rentTodayCents) : <span className="muted">nicht erfasst</span>}
          {r.inclusive && <div className="muted cell-sub">{INCLUSIVE_NOTE}</div>}
        </td>
        <td className="num" data-label="Kaltmiete je m²">{perM2Text(r.perM2Cents)}</td>
        <td data-label="Unverändert seit">{r.currentSince ? fmtDate(r.currentSince) : ''}</td>
        <td data-label="Frühester Zugang">
          {(r.status === 'now' || r.status === 'later') && (
            <>
              {r.status === 'now' ? 'heute' : fmtDate(r.receivedOn)}
              {r.effectiveFrom && <div className="muted cell-sub">{`wirksam ab ${monthLabel(r.effectiveFrom)}`}</div>}
            </>
          )}
        </td>
        <td className="num" data-label="Kappungsgrenze">
          {r.cap ? fmtEuro(r.cap.limitCents) : ''}
          {r.cap && <div className="muted cell-sub">{capNote(r)}</div>}
          {/* Ohne Vergleichsmiete ist der Spielraum der Mehrbetrag selbst (Durchsicht): nur mit ihr eigens genannt */}
          {withComparison && r.cap && r.headroomCents !== null && r.headroomCents > 0 && <div className="muted cell-sub">{`Spielraum ${fmtEuro(r.headroomCents)}`}</div>}
          {r.cap && r.cap.modernizationCents > 0 && <div className="muted cell-sub">{`mit Modernisierung ${fmtEuro(r.cap.modernizationCents)}`}</div>}
        </td>
        <td className="num" data-label="Mehrbetrag">
          {amount.main}
          {amount.sub && <div className="muted cell-sub">{amount.sub}</div>}
        </td>
        <td data-label="Stand" className="whitespace-normal">
          {r.statusLabel}
          {r.statusNotes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
        </td>
        <td className="actions no-print">
          <button type="button" className="btn small secondary" onClick={() => onOpen(r)}
            aria-label={`Mieterhöhung für ${r.tenantName}, ${r.unitName}${elsewhere ? `, wechselt zu „${r.propertyName}“` : ''}`}>
            Mieterhöhung
          </button>
          {elsewhere && <div className="muted cell-sub whitespace-normal">wechselt das Objekt</div>}
        </td>
      </tr>
    )
  }

  const empty = data !== null && data.rows.length === 0
  return (
    <Drawer open title="Mieterhöhungen im Überblick" subtitle={all ? 'Alle Objekte, Stand heute.' : 'Dieses Objekt, Stand heute.'}
      hint="Esc schließt" cancelLabel="Schließen" width={1040} onClose={onClose} value={VIEW_ONLY}>
      <p className="muted fine">
        Je laufendem Mietverhältnis: ab wann eine Erhöhung bis zur Vergleichsmiete frühestens geht, die{' '}
        <Term id="rentCap">Kappungsgrenze</Term> und was darüber noch möglich ist. Die Übersicht nimmt an, dass alle Änderungen der Kaltmiete mit ihrer Art
        eingetragen sind, die Wohnung nicht preisgebunden ist und keine Fördermittel geflossen sind; das bestätigen Sie im Fenster „Mieterhöhung“.
        „Unverändert seit“ nennt die letzte Änderung, die für die Wartefrist zählt: Erhöhungen wegen Modernisierung zählen
        dafür nicht und kommen innerhalb von drei Jahren zur Kappungsgrenze hinzu. Ob eine Verordnung die Kappungsgrenze auf
        15 % senkt, steht am Objekt; ohne Angabe rechnet Mietfuchs sicher mit 15 %.
      </p>
      {/* Umfang und Eingaben über dem Ladezustand (Durchsicht S5, wie die Belegung): Sie bleiben bedienbar, während neu
          geladen wird, und „Alle Objekte“ bleibt wählbar, wenn im Objekt nichts läuft. */}
      <div className="field-grid">
        {scopeField}
        <Field label="Vergleichsmiete je m² für die Übersicht" width="m" error={comparisonError ?? undefined}
          hint="Freiwillig, etwa der Wert Ihres Mietspiegels. Ohne sie zeigt die Übersicht den Spielraum bis zur Kappungsgrenze.">
          <input inputMode="decimal" value={comparisonText} onChange={(e) => onComparisonText(e.target.value)} />
        </Field>
        <Field label="Nur ab … € Mehrbetrag im Monat" width="m" error={minimumProblem(minimumText) ?? undefined}
          hint="Wird gemerkt. Kleinere Erhöhungen zählen nicht als „Jetzt möglich“.">
          <input inputMode="decimal" value={minimumText} onChange={(e) => setMinimumText(e.target.value)} />
        </Field>
      </div>
      <LoadGate state={state} retry={retry} what="die Übersicht der Mieterhöhungen">
        <div className="stack">
        {empty && <div className="empty">{all ? 'In keinem Objekt läuft ein Mietverhältnis über Wohnraum.' : 'In diesem Objekt läuft kein Mietverhältnis über Wohnraum.'}</div>}
        {!empty && (
          <>
            <TableTools view={view} noun={{ one: 'Mietverhältnis', many: 'Mietverhältnisse', none: 'Kein Mietverhältnis' }} searchIn="Mieter, Wohnung, Objekt" />
            <div hidden={view.noMatch}>
              <Table className="stacked" aria-label="Mieterhöhungen je Mietverhältnis">
                <thead>
                  <tr>
                    {all && <SortHeader view={view} column="property">Objekt</SortHeader>}
                    <SortHeader view={view} column="unit">Wohnung</SortHeader>
                    <SortHeader view={view} column="area" className="num">Fläche</SortHeader>
                    <SortHeader view={view} column="tenant">Mieter</SortHeader>
                    <SortHeader view={view} column="rent" className="num">Kaltmiete</SortHeader>
                    <SortHeader view={view} column="perM2" className="num"><span className="sr-only">Kaltmiete</span>{' '}je m²</SortHeader>
                    <SortHeader view={view} column="since">Unverändert seit</SortHeader>
                    <SortHeader view={view} column="earliest">Frühester Zugang</SortHeader>
                    <SortHeader view={view} column="cap" className="num">Kappungs{'\u00ad'}grenze</SortHeader>
                    <SortHeader view={view} column="increase" className="num">Mehrbetrag</SortHeader>
                    <SortHeader view={view} column="status">Stand</SortHeader>
                    <th className="no-print"><span className="sr-only">Aktion</span></th>
                  </tr>
                </thead>
                <tbody>{view.rows.map(row)}</tbody>
              </Table>
            </div>
          </>
        )}
        {data !== null && data.notResidential > 0 && (
          <p className="muted fine">{data.notResidential === 1
            ? 'Ein Mietverhältnis über Gewerbe, Stellplatz oder Lager steht nicht in der Übersicht; für sie gilt das Mietrecht für Wohnraum nicht (§ 578 BGB).'
            : `${data.notResidential} Mietverhältnisse über Gewerbe, Stellplatz oder Lager stehen nicht in der Übersicht; für sie gilt das Mietrecht für Wohnraum nicht (§ 578 BGB).`}</p>
        )}
        </div>
      </LoadGate>
    </Drawer>
  )
}
