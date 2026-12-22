// Übersicht der Mieterhöhungen (#1067, Entwurf docs/superpowers/specs/2026-12-20-mieterhoehung-uebersicht-design.md):
// je laufendem Mietverhältnis Kaltmiete und je m², frühester Termin, Kappungsgrenze und möglicher Mehrbetrag, als Tabelle
// mit Sortierung, Suche und Filter (#1051). Rechnet nichts: Die Zeilen kommen von `GET /api/rent-increase-overview`
// (dieselbe Rechnung wie das Fenster „Mieterhöhung“), Texte und Filter aus rentIncreaseOverview.ts. Einstieg: Seitenkopf
// des Reiters „Mietverhältnisse“ der Stammdaten; „Mieterhöhung“ je Zeile führt in das Fenster des Mietverhältnisses.
//
// #1044: Kästchen in der ersten Zelle wie in Kosten (#1012), ab zwei wählbaren Zeilen; „Gruppe bilden“ über der Tabelle
// öffnet das Fenster „Mieterhöhung für mehrere Wohnungen“ (gemeinsame Vergleichswohnungen). Wählbar nach `groupSelectable`,
// sonst steht der Grund am gesperrten Kästchen.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, fmtArea, fmtDate, fmtEuro } from '../api'
import { useProperty, withProperty } from '../property'
import { isArchived } from '../../../shared/archive.ts'
import type { RentIncreaseOverview, RentIncreaseOverviewRow } from '../types'
import { monthLabel } from '../monthText'
import { perM2Text, INCLUSIVE_NOTE } from '../unitTable'
import {
  capNote, comparisonCents, hasResult, repeatsStatus, whyText, groupSelectable, groupSelectionProblem, increaseText, MINIMUM_STORAGE_KEY, minimumCents, minimumProblem, overviewProperties, overviewSpec, overviewViewRows, readMinimum, type OverviewViewRow,
} from '../rentIncreaseOverview'
import { useTableView } from '../useTableView'
import { keepPresent, selectionState, toggleAll, toggleFile } from '../inboxSelection'
import { SelectAllRow } from './InboxBulk'
import { useLoad } from '../useLoad'
import Drawer from './Drawer'
import Field from './Field'
import LoadGate from './LoadGate'
import Table from './Table'
import TableTools, { groupedRows, SortHeader } from './TableTools'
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

export default function RentIncreaseOverviewDrawer({ comparisonText, onComparisonText, onOpen, onGroup, onClose }: {
  // Die Vergleichsmiete der Übersicht hält die Seite, damit sie nach dem Fenster „Mieterhöhung“ wieder dasteht; gemerkt
  // wird sie nicht (ein alter Wert führte in die Irre).
  comparisonText: string
  onComparisonText: (text: string) => void
  // „Mieterhöhung“ einer Zeile: die Seite schließt die Übersicht und öffnet das Fenster (ein anderes Objekt: wechselt es)
  onOpen: (row: RentIncreaseOverviewRow) => void
  // „Gruppe bilden“ (#1044): die gewählten Zeilen und der Mindestbetrag; die Seite schließt die Übersicht
  onGroup: (rows: RentIncreaseOverviewRow[], minimum: number | null) => void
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
  // Der Tag der Rechnung des Servers: Ob die letzte Stufe einer Staffel vorbei ist, misst die Auswahl an ihm (Integrationsdurchsicht S2)
  const today = data?.today ?? ''
  const rows = useMemo(() => overviewViewRows(data?.rows ?? [], minimum, withComparison), [data, minimum, withComparison])
  const spec = useMemo(() => overviewSpec({ all, properties: overviewProperties(data?.rows ?? []) }), [all, data])
  const view = useTableView({ id: 'mieterhoehungen', rows, spec, scopes: several ? SCOPES : [], defaultScope: 'property' })
  useEffect(() => { setScopeState(view.state.scope ?? 'property') }, [view.state.scope])

  // #1044: Auswahl für eine Gruppe, gehalten über den Schlüssel; was aus der Ansicht fällt (Filter, Umfang), ist nicht gewählt
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const selectable = useMemo(() => view.rows.filter((r) => groupSelectable(r, today) === null).map((r) => r.key), [view.rows, today])
  const selecting = selectable.length >= 2
  const chosen = keepPresent(selected, selecting ? selectable : [])
  const chosenRows = view.rows.filter((r) => chosen.has(r.key))
  const groupProblem = chosen.size > 0 ? groupSelectionProblem(chosenRows) : null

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
    const reason = selecting ? groupSelectable(r, today) : null
    // Das Kästchen in der ersten Zelle, damit es am Handy im Titel der Karte steht (wie Kosten)
    const select = selecting && (
      <label className="row-select no-print" title={reason ?? undefined}>
        <input type="checkbox" checked={chosen.has(r.key)} disabled={reason !== null} onChange={() => setSelected(toggleFile(chosen, r.key))}
          aria-label={reason ? `${r.tenantName}, ${r.unitName}: nicht für eine Gruppe. ${reason}` : `${r.tenantName}, ${r.unitName} für eine Gruppe auswählen`} />
      </label>
    )
    // #1098: Ohne Ergebnis (Angaben fehlen, ausgeschlossen, Indexmiete, Verlangen offen) blieben Zugang, Kappungsgrenze und
    // Mehrbetrag leer und der Grund stand als schmale Säule ganz rechts; dann steht er in einer Zelle über diese drei Spalten.
    const result = hasResult(r)
    const why = whyText(r)
    // Der Grund für die Gruppe nur, wenn er nicht dasselbe sagt wie der Stand (vorher stand er doppelt da)
    const groupNote = reason && !repeatsStatus(r, reason) ? `Nicht für eine Gruppe: ${reason}` : null
    return (
      <tr key={r.key} {...view.rowProps(r.key)}>
        {all && <td data-label="Objekt">{select}{r.propertyName}</td>}
        <td data-label="Wohnung">
          {!all && select}{r.unitName}
          {r.areaM2 > 0 && <div className="muted cell-sub">{fmtArea(r.areaM2)}</div>}
        </td>
        <td data-label="Mieter">{r.tenantName}</td>
        <td data-label="Stand" className="whitespace-normal">
          <strong>{r.statusLabel}</strong>
          {result && r.statusNotes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
          {/* #1044 Durchsicht S5: warum die Zeile nicht in eine Gruppe kann, sichtbar und nicht nur am Kästchen */}
          {groupNote && <div className="muted cell-sub no-print">{groupNote}</div>}
        </td>
        <td className="num" data-label="Kaltmiete">
          {r.rentTodayCents !== null ? fmtEuro(r.rentTodayCents) : <span className="muted">nicht erfasst</span>}
          {r.inclusive && <div className="muted cell-sub">{INCLUSIVE_NOTE}</div>}
        </td>
        <td className="num" data-label="Kaltmiete je m²">{perM2Text(r.perM2Cents)}</td>
        <td data-label="Unverändert seit">{r.currentSince ? fmtDate(r.currentSince) : ''}</td>
        {result ? (
          <>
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
          </>
        ) : (
          <td colSpan={3} data-label="Warum kein Betrag" className="whitespace-normal">
            {why.map((n) => <div key={n}>{n}</div>)}
          </td>
        )}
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
      hint="Esc schließt" cancelLabel="Schließen" width={1180} onClose={onClose} value={VIEW_ONLY}>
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
            <TableTools view={view} noun={{ one: 'Mietverhältnis', many: 'Mietverhältnisse', none: 'Kein Mietverhältnis' }} searchIn="Mieter, Wohnung, Objekt"
              list={{
                title: 'Mieterhöhungen im Überblick', ...(all ? { place: 'Alle Objekte' } : {}),
                context: [
                  { label: 'Vergleichsmiete je m²', value: data?.comparisonCentsPerM2 != null ? fmtEuro(data.comparisonCentsPerM2) : 'nicht angegeben' },
                  ...(minimum !== null ? [{ label: 'Mehrbetrag ab', value: fmtEuro(minimum) }] : []),
                ],
              }} />
            {selecting && (
              <div className="row center no-print" data-group-select>
                <SelectAllRow count={selectable.length} state={selectionState(chosen, selectable)} selected={chosen.size} note=""
                  countText={(n) => (n === 1 ? 'Ein Mietverhältnis ausgewählt' : `${n} Mietverhältnisse ausgewählt`)}
                  onToggle={() => setSelected(toggleAll(chosen, selectable))} />
                <button type="button" className="btn secondary" disabled={chosen.size < 2 || groupProblem !== null}
                  onClick={() => onGroup(data?.rows.filter((x) => chosen.has(x.tenancyId)) ?? [], minimum)}>
                  Gruppe bilden
                </button>
                <span className="muted fine whitespace-normal">{groupProblem ?? 'Gemeinsame Vergleichswohnungen für mehrere Wohnungen, je Mietverhältnis ein eigenes Schreiben.'}</span>
              </div>
            )}
            <div hidden={view.noMatch}>
              <Table className="stacked" aria-label="Mieterhöhungen je Mietverhältnis">
                <thead>
                  <tr>
                    {all && <SortHeader view={view} column="property">Objekt</SortHeader>}
                    <SortHeader view={view} column="unit">Wohnung</SortHeader>
                    <SortHeader view={view} column="tenant">Mieter</SortHeader>
                    <SortHeader view={view} column="status">Stand</SortHeader>
                    <SortHeader view={view} column="rent" className="num">Kaltmiete</SortHeader>
                    <SortHeader view={view} column="perM2" className="num"><span className="sr-only">Kaltmiete</span>{' '}je m²</SortHeader>
                    <SortHeader view={view} column="since">Unverändert seit</SortHeader>
                    <SortHeader view={view} column="earliest">Frühester Zugang</SortHeader>
                    <SortHeader view={view} column="cap" className="num">Kappungs{'\u00ad'}grenze</SortHeader>
                    <SortHeader view={view} column="increase" className="num">Mehrbetrag</SortHeader>
                    <th className="no-print"><span className="sr-only">Aktion</span></th>
                  </tr>
                </thead>
                <tbody>{groupedRows(view, all ? 11 : 10, row)}</tbody>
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
