import { useCallback, useMemo, useState } from 'react'
import { useTabRevisit } from '../components/Tabs'
import type { NavTarget } from '../nav'
import { ClosedStandNote } from '../components/ClosedStandNote'
import type { CostItem, HeatingPlant, Settlement } from '../types'
import { api, fmtEuro } from '../api'
import { isFresh, useLoad } from '../useLoad'
import LoadGate from '../components/LoadGate'
import { usePeriod } from '../period'
import { periodCosts } from '../costPeriods'
import { settlementTotals } from '../../../shared/settlementTotals.ts'
import CarryNote, { NoteText } from '../components/CarryNote'
import { carryParts, tenantResult } from '../settlementOverview'
import { undistributedOf } from '../undistributed'
import { isStockEnergy } from '../../../shared/fuelStock.ts'
import { billingEnergy } from '../../../shared/heatDelivery.ts'
import { useProperty, withProperty } from '../property'
import EmptyState from '../components/EmptyState'
import PageHeader from '../components/PageHeader'
import Table from '../components/Table'
import { NoticeBox } from '../components/Notice'
import Card from '../components/Card'
import CostsByUnitCard from '../components/CostsByUnitCard'
import { useSectionJump, type JumpTarget } from '../focus'

// Ab dieser Abweichung zum Vorjahr gilt eine Kostenart als auffällig.
// Mieter dürfen Belege einsehen - größere Sprünge sollte man erklären können.
const NOTABLE_CHANGE_PCT = 25

// `embedded`: als Reiter „Vergleich zum Vorjahr“ der Seite Kosten (#991, Schritt 4), ohne eigenen Seitenkopf; der Stand
// der Abrechnung steht dann als Zeile über dem Inhalt (mitgedruckt wie vorher im Untertitel).
// `onCarryOver`: „Aus {Vorjahr} übernehmen …“ einer Kostenart, die nur im Vorjahr steht (#1004); KostenReiter.tsx öffnet
// damit die Positionen
type Props = { onNavigate: (tab: NavTarget) => void; focus?: JumpTarget | null; onFocusDone?: () => void; embedded?: boolean; onCarryOver?: (category: string) => void }
export const COMPARISON_SUBTITLE = 'Kosten im Blick: Jahresvergleich, Auffälligkeiten und der Stand der Abrechnung.'

export default function Uebersicht({ onNavigate, focus, onFocusDone, embedded = false, onCarryOver }: Props) {
  const { key, label, param, at, rules } = usePeriod()
  const { property } = useProperty()
  const propertyId = property?.id
  const [costItems, setCostItems] = useState<CostItem[]>([])
  const [settlement, setSettlement] = useState<Settlement | null>(null)
  const [plants, setPlants] = useState<HeatingPlant[]>([])

  const load = useCallback((signal: AbortSignal) => {
    return Promise.all([
      api<CostItem[]>(withProperty('/api/costItems', propertyId), { signal }),
      api<Settlement>(withProperty(`/api/settlement/${param}`, propertyId), { signal }),
      // Die Anlagen sagen, in welchem Zeitraum eine Heizposition abgerechnet wird (E48). Fehlen sie
      // (älterer Server), bleibt jede Position bei ihrem Schlüssel.
      api<HeatingPlant[]>(withProperty('/api/heating-plants', propertyId), { signal }).catch((e: unknown) => { if (signal.aborted) throw e; return [] }),
    ])
      .then(([c, s, h]) => { if (signal.aborted) return; setCostItems(c); setSettlement(s); setPlants(h) })
  }, [param, propertyId])
  const { state: loadState, retry, reload } = useLoad(load)
  // Als Reiter der Kosten: zurück aus den Positionen mit deren neuem Stand (Durchsicht Schritt 4, M1); ein Fehler steht
  // dann wie beim Auffrischen über dem alten Inhalt (LoadGate)
  useTabRevisit(() => reload().catch(() => {}))
  // Sprung aus „Ausstattung & Wartung“ (Reiter „Erledigt & Schäden“) zu „Kosten je Wohnung“; die Karte lädt selbst.
  const jumpProps = useSectionJump(focus, ['costsByUnit'], loadState.phase === 'ready', onFocusDone)

  // Die Kosten je Abrechnungszeitraum (#208), Heizpositionen im Zeitraum, in dem ihre Heizperiode
  // endet (E48), wie auf der Seite Kosten und in der Abrechnung.
  const periods = useMemo(() => periodCosts(costItems, rules, plants), [costItems, rules, plants])
  const cur = useMemo(() => periods.find((p) => p.key === key)?.byCategory ?? new Map<string, number>(), [periods, key])
  const prev = useMemo(() => periods.find((p) => p.key === at.previous)?.byCategory ?? new Map<string, number>(), [periods, at.previous])
  // Nach Weg d stehen die Heizkosten in einer eigenen Heizkostenabrechnung; die Kennzahl zählt sie
  // mit, sonst wiche sie von der Summe der Kostenarten ab.
  const separateCents = periods.find((p) => p.key === key)?.separateCents ?? 0
  // Die Salden gehören zur Betriebskostenabrechnung; ohne deren Kosten sind sie kein Ergebnis (#142).
  const settledCosts = (periods.find((p) => p.key === key)?.totalCents ?? 0) - separateCents !== 0
  // Ohne Kosten im Jahr gibt es nichts zu vergleichen (#142): Jede Kostenart des Vorjahres stünde
  // sonst mit „−100 %“ da, und das hieße nur, dass noch nichts erfasst ist.
  const hasCosts = cur.size > 0
  const categories = useMemo(
    () => (hasCosts ? [...new Set([...cur.keys(), ...prev.keys()])].sort((a, b) => (cur.get(b) ?? 0) - (cur.get(a) ?? 0)) : []),
    [cur, prev, hasCosts],
  )
  const maxCents = Math.max(1, ...categories.map((c) => Math.max(cur.get(c) ?? 0, prev.get(c) ?? 0)))
  const hasPrev = prev.size > 0

  // Auffällige Abweichungen zum Vorjahr (nur wenn es Vorjahresdaten gibt)
  const notable = categories.filter((c) => {
    const p = prev.get(c) ?? 0
    const k = cur.get(c) ?? 0
    if (p === 0 || k === 0) return false
    return Math.abs(k - p) / p * 100 >= NOTABLE_CHANGE_PCT
  })

  const maxYearCents = Math.max(1, ...periods.map((p) => p.totalCents))

  // #760: Kosten des Zeitraums wie im Brief, Mieter und Vermieter ohne die Gegenbuchungen der Überträge.
  const kpi = settlement ? settlementTotals(settlement) : null
  // Die Kostenarten und der Verlauf zählen die Rechnungen (Positionen); mit Vorratsbrennstoff heißt der Verlauf so.
  const stockFuel = plants.some((p) => isStockEnergy(billingEnergy(p)))

  const pctText = (catKey: string) => {
    const p = prev.get(catKey) ?? 0
    const k = cur.get(catKey) ?? 0
    if (p === 0) return k > 0 ? 'neu' : ''
    const pct = ((k - p) / p) * 100
    const s = `${pct > 0 ? '+' : ''}${pct.toLocaleString('de-DE', { maximumFractionDigits: 0 })} %`
    return s
  }

  const stand = isFresh(loadState) ? (settlement?.closed
    ? <span className="badge green">Abrechnung abgeschlossen</span>
    : <span className="badge gray">Abrechnung im Entwurf</span>) : null
  return (
    <>
      {/* Der Zeitraum steht in der Kontextzeile und wird in der Seitenleiste gewählt (#346 Schritt 8); der Stand der
          Abrechnung steht im Untertitel, damit er mitgedruckt wird. */}
      {embedded
        ? stand && <p>{stand}</p>
        : <PageHeader title="Kostenvergleich" subtitle={<>{COMPARISON_SUBTITLE}{' '}{stand}</>} />}
      <LoadGate state={loadState} retry={retry} what="Kosten und Abrechnungsstand">
      {/* #762: Kacheln und Ergebnis je Mieter aus dem abgeschlossenen Stand, die Tabellen aus der Erfassung von heute */}
      <ClosedStandNote page="vergleich" settlement={settlement} onNavigate={() => onNavigate('abrechnung')} />

      {notable.length > 0 && (
        <NoticeBox level="warning" title="Auffällige Abweichung zum Vorjahr"
          action={`${notable.map((c) => `${c} (${pctText(c)})`).join(', ')} - Belege prüfen, Mieter fragen bei großen Sprüngen erfahrungsgemäß nach.`} />
      )}

      {settlement && (
        <div className="kpis">
          <div className="kpi">
            <div className="v">{fmtEuro((kpi?.totalCents ?? 0) + separateCents)}</div>
            <div className="l">Gesamtkosten {label}</div>
            <CarryNote totals={kpi} />
          </div>
          <div className="kpi">
            <div className="v">{fmtEuro(kpi?.tenantsCents ?? 0)}</div>
            <div className="l">auf Mieter umgelegt</div>
          </div>
          <div className="kpi">
            <div className="v">{fmtEuro(kpi?.landlordCents ?? 0)}</div>
            <div className="l">Vermieteranteil</div>
          </div>
          {/* Ohne Kosten erstattete die Berechnung die volle Vorauszahlung (#142); das ist kein Ergebnis. */}
          {settledCosts && settlement.statements.map((st) => {
            // #760 (Durchsicht B): mit nicht verteilten Kosten „unvollständig“ wie die Seite Abrechnung (`tenantResult`)
            const open = tenantResult(st.balanceCents, undistributedOf(settlement, st.tenancyId))
            return open.note ? (
              <div className="kpi" key={st.tenancyId}>
                <div className="v">{open.main}</div>
                <div className="l">{st.tenantName}: {open.note}</div>
              </div>
            ) : (
              <div className="kpi" key={st.tenancyId}>
                <div className="v" style={{ color: st.balanceCents >= 0 ? 'var(--green)' : 'var(--red)' }}>
                  {fmtEuro(Math.abs(st.balanceCents))}
                </div>
                <div className="l">{st.tenantName}: {st.balanceCents >= 0 ? 'Guthaben' : 'Nachzahlung'}</div>
              </div>
            )
          })}
        </div>
      )}
      {kpi && kpi.carryCents !== 0 && (
        <p className="muted">
          Die Kostenarten zählen die Rechnungen ({fmtEuro(kpi.invoicesCents)}); die Gesamtkosten {label} rechnen wie die
          Abrechnung: <NoteText parts={carryParts(kpi)} />.
        </p>
      )}
      {settlement && separateCents > 0 && (
        <p className="muted">
          Darin {fmtEuro(separateCents)} Heizkosten, die eine eigene Heizkostenabrechnung abrechnet. „Auf Mieter umgelegt“,
          „Vermieteranteil“ und die Salden gelten für die Betriebskostenabrechnung {label} ohne diese Heizkosten.
        </p>
      )}

      <Card title={<>Kostenarten {label}{hasCosts && hasPrev ? ` im Vergleich zu ${at.previousLabel}` : ''}</>}>
        {/* Sichtprüfung E49: was grau und was farbig ist */}
        {hasCosts && hasPrev && (
          <p className="muted chart-legend" aria-hidden="true">
            <span className="bar-key prev" /> {at.previousLabel} <span className="bar-key" /> {label}
          </p>
        )}
        {categories.length === 0 ? (
          // Leerzustand mit Knopf statt Textlink (#991, zweite Durchsicht der Einheitlichkeit)
          <EmptyState action={{ label: 'Zum Eingang', onClick: () => onNavigate('eingang') }}>
            Für {label} sind noch keine Kosten erfasst. Legen Sie Kostenpositionen im Reiter „Positionen“ an oder Belege im Eingang ab.
          </EmptyState>
        ) : (
          <Table className="chart-table sticky-first">
            <thead>
              <tr>
                <th>Kostenart</th>
                <th style={{ width: '40%' }}>Verlauf</th>
                <th className="num">{at.previousLabel}</th>
                <th className="num">{label}</th>
                <th className="num">Δ</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((c) => {
                const p = prev.get(c) ?? 0
                const k = cur.get(c) ?? 0
                const warn = notable.includes(c)
                return (
                  <tr key={c}>
                    <td>
                      {c}
                      {onCarryOver && p > 0 && k === 0 && !settlement?.closed && (
                        <div>
                          <button type="button" className="btn small ghost" onClick={() => onCarryOver(c)}>
                            Aus {at.previousLabel} übernehmen …<span className="sr-only">: {c}</span>
                          </button>
                        </div>
                      )}
                    </td>
                    <td>
                      {hasPrev && <div className="bar prev" style={{ width: `${(p / maxCents) * 100}%` }} title={`${at.previousLabel}: ${fmtEuro(p)}`} />}
                      <div className="bar" style={{ width: `${(k / maxCents) * 100}%` }} title={`${label}: ${fmtEuro(k)}`} />
                    </td>
                    <td className="num muted">{hasPrev ? (p ? fmtEuro(p) : '-') : '-'}</td>
                    <td className="num">{k ? fmtEuro(k) : '-'}</td>
                    <td className="num">
                      {warn ? <span className="badge red">{pctText(c)}</span> : <span className="muted">{hasPrev ? pctText(c) : ''}</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>Summe</td>
                <td />
                <td className="num">{hasPrev ? fmtEuro([...prev.values()].reduce((a, b) => a + b, 0)) : '-'}</td>
                <td className="num">{fmtEuro([...cur.values()].reduce((a, b) => a + b, 0))}</td>
                <td />
              </tr>
            </tfoot>
          </Table>
        )}
      </Card>

      {periods.length > 1 && (
        <Card title={stockFuel ? 'Rechnungen im Verlauf' : 'Gesamtkosten im Verlauf'}>
          <Table className="chart-table sticky-first">
            <tbody>
              {periods.map((p) => (
                <tr key={p.key}>
                  <td style={{ width: 140 }}>{p.label}</td>
                  <td>
                    <div className={`bar${p.key === key ? '' : ' prev'}`} style={{ width: `${(p.totalCents / maxYearCents) * 100}%` }} />
                  </td>
                  <td className="num" style={{ width: 120 }}>{fmtEuro(p.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {/* #801 (Entwurf 2026-12-05 9.1): vorher ein Reiter der Seite „Ausstattung & Wartung“; Jahr der Zahlung wie die
          Steuer. Erst nach dem Laden der Seite, damit ein Ladefehler einmal dasteht. */}
      <CostsByUnitCard propertyId={propertyId ?? null} jump={jumpProps('costsByUnit')} />
      </LoadGate>
    </>
  )
}
