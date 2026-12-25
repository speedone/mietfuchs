// Mieterhöhung für mehrere Wohnungen (#1044, Entwurf docs/superpowers/specs/2026-12-21-mieterhoehung-gruppe-design.md): die
// drei Vergleichswohnungen einmal für eine Gruppe, je Mietverhältnis ein eigenes Schreiben. Zustand und Rümpfe in
// rentIncreaseGroupForm.ts; gerechnet wird auf dem Server (je Mitglied die Rechnung des Fensters „Mieterhöhung“), angelegt
// in einem Schritt (alle oder keiner, ein Eintrag im Verlauf). Einstieg: „Gruppe bilden“ in der Übersicht der
// Mieterhöhungen; „Öffnen“ nach dem Anlegen führt in das Fenster des Mietverhältnisses (Drucken, Versand). #1075: je
// Zeile eine verlangte Miete unter dem Höchstbetrag, nach dem Anlegen alle Schreiben in einem Druck.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, errorText, fmtDate, fmtEuro } from '../api'
import { localToday } from '../periodForm'
import { useProperty, withProperty } from '../property'
import type { RentIncreaseRound } from '../../../shared/types.ts'
import type { RentComparableOffer, RentIncreaseGroupPlan, RentIncreaseOverviewRow, RentIncreaseView } from '../types'
import { monthLabel } from '../monthText'
import { sameDraft } from '../draft'
import { emptyFeature, featureDirectionOptions, featureKindOptions, FEATURES_HINT, rentCapOptions, RENT_CAP_HINT, type RentFeatureValue } from '../rentIncreaseForm'
import {
  BREAKDOWN_HINT, breakdownLabel, extraParagraphHint, COMPARABLES_EQUIPMENT_HINT, COMPARABLES_STOCK_HINT, comparableUnitOptions, comparablesSourceLine, editComparable, PARTIES_HINT,
  qualifiedSurveyOptions, SEVERAL_LANDLORDS_LABEL, takeComparable, type RentLetterValue,
} from '../rentIncreaseLetterForm'
import {
  followGroupComparables, groupBodies, groupComparablesNote, groupDesignProblems, groupMemberWarnings, groupPlanBody, groupPrintable, groupPrintDesigns, groupPrintQuestion, groupPrintTitle, groupResults, groupStart, includedCount, includesOf, MIXED_PAPER_NOTE, MIXED_PAPER_PDF_NOTE, requestedProblems,
  type GroupMemberValue, type GroupPropertyValue, type GroupValue,
} from '../rentIncreaseGroupForm'
import Drawer from './Drawer'
import RentEquipmentSection from './RentEquipmentSection'
import { equipmentDay } from '../rentEquipmentForm'
import DisclosureButton from './DisclosureButton'
import Field from './Field'
import Table from './Table'
import Term from './Term'
import { NoticeBox } from './Notice'
import { useFormError } from './ErrorSummary'
import { useSettled } from '../useSettled'
import { useConfirm, useToast } from './feedback'
import { LetterDesignLoader, RentIncreaseGroupPrint, type LetterDesignState } from './RentIncreaseLetter'
import PrintButtons, { PdfProgress } from './PrintButtons'
import { logoPrintNote } from '../letterDesignView'
import { LETTER_PDF, letterPdfName, pdfBridge, type PdfProgressState } from '../pdfExport'
import type { PrintOutput } from '../printJob'
import { PAPER_BROWSER_NOTE } from '../rentIncreaseLetterForm'

export default function RentIncreaseGroupDrawer({ rows, minimum, created: createdBefore = null, roundName: roundBefore = null, onCreated, onOpen, onClose }: {
  // Die gewählten Zeilen der Übersicht (wählbar nach `groupSelectable`)
  rows: readonly RentIncreaseOverviewRow[]
  // Der Mindestbetrag der Übersicht in Cent, `null` ohne
  minimum: number | null
  // Die schon angelegten Schreiben (Durchsicht S10): Nach „Öffnen“ und Schließen des Fensters „Mieterhöhung“ steht die
  // Liste wieder da; die Seite hält sie, denn dieses Fenster ist inzwischen zu.
  created?: RentIncreaseView[] | null
  onCreated?: (created: RentIncreaseView[], roundName: string) => void
  // Der Name der Runde (#1154), die mit den Schreiben entstanden ist
  roundName?: string | null
  // „Öffnen“ nach dem Anlegen: das Fenster „Mieterhöhung“ des Mietverhältnisses, dort dieses Schreiben
  onOpen: (row: RentIncreaseOverviewRow, increaseId: string) => void
  onClose: () => void
}) {
  const { properties } = useProperty()
  const toast = useToast()
  const errors = useFormError<string>()
  // Die beiden bleiben über die Darstellungen gleich (`errors` selbst nicht): Die Rechnung hängt nicht am Stand der Meldungen
  const { set: setError, clear: clearErrors } = errors
  const [start] = useState(() => groupStart(rows, properties))
  const [value, setValue] = useState<GroupValue>(start)
  const [created, setCreated] = useState<RentIncreaseView[] | null>(createdBefore)
  const [roundName, setRoundName] = useState<string | null>(roundBefore)
  const [busy, setBusy] = useState(false)
  // Solange die Schreiben als PDF gespeichert werden (#1017), bleibt das Fenster offen (Durchsicht M1)
  const [savingPdf, setSavingPdf] = useState(false)
  const reasonId = useId()
  const [open, setOpen] = useState<string | null>(null) // die Zeile mit aufgeklappten Merkmalen

  const update = (next: (old: GroupValue) => GroupValue) => setValue((old) => followGroupComparables(next(old), old))
  const setMember = (tenancyId: string, patch: Partial<GroupMemberValue>) => update((old) => ({ ...old, members: old.members.map((m) => (m.tenancyId === tenancyId ? { ...m, ...patch } : m)) }))
  const setProperty = (id: string, patch: Partial<GroupPropertyValue>) => update((old) => {
    const p = old.properties[id]
    return p ? { ...old, properties: { ...old.properties, [id]: { ...p, ...patch } } } : old
  })

  // Rechnen: nach einer Pause, je Mitglied der Plan mit Marke. Eine spätere Antwort gilt nur für die letzte Anfrage.
  const [plan, setPlan] = useState<RentIncreaseGroupPlan | null>(null)
  const results = useMemo(() => groupResults(value, plan, minimum), [value, plan, minimum])
  const includes = useMemo(() => includesOf(results), [results])
  const settled = useSettled(value)
  const settledIncludes = useSettled(includes)
  const asked = useRef(0)
  // Nach einer Ablehnung beim Anlegen (etwa geänderter Stand) neu rechnen
  const [round, setRound] = useState(0)
  const planBody = useMemo(() => groupPlanBody(settled, plan ? settledIncludes : undefined), [settled, settledIncludes, plan])
  const planKey = 'body' in planBody ? JSON.stringify(planBody.body) : null
  // Die Eingaben, zu denen `plan` gehört (Durchsicht S2): Bis die Antwort zu den jetzigen da ist, ist nichts anzulegen.
  const [answered, setAnswered] = useState<string | null>(null)
  // Ob die Meldung über dem Formular von einer fehlgeschlagenen Rechnung stammt (Durchsicht S6): Die nächste gelungene
  // nimmt sie weg, eine Ablehnung beim Anlegen bleibt stehen.
  const planFailed = useRef(false)
  useEffect(() => {
    if (planKey === null || created) return
    const ticket = ++asked.current
    const sent = planKey
    api<RentIncreaseGroupPlan>('/api/rent-increase-group/plan', { method: 'POST', body: sent })
      .then((p) => {
        if (ticket !== asked.current) return
        setPlan(p)
        setAnswered(sent)
        if (planFailed.current) { planFailed.current = false; clearErrors() }
      })
      // Wie im Fenster „Mieterhöhung“: die Meldung über dem Formular, ohne den Fokus zu nehmen
      .catch((e: unknown) => {
        if (ticket !== asked.current) return
        planFailed.current = true
        setError(errorText(e), { focus: false })
      })
  }, [planKey, created, round, setError, clearErrors])
  const pending = settled !== value || planKey === null || answered !== planKey

  // Die Auswahl „Aus Ihrem Bestand“ mit allen Mitgliedern: Ihre Wohnungen sind angeboten und gekennzeichnet (Abschnitt 3)
  const chosenIds = value.members.map((m) => m.tenancyId).join(',')
  const [offer, setOffer] = useState<RentComparableOffer | null>(null)
  const [offerError, setOfferError] = useState<string | null>(null)
  useEffect(() => {
    if (chosenIds === '') return
    let alive = true
    api<RentComparableOffer>(`/api/rent-increase-group/comparables?tenancies=${encodeURIComponent(chosenIds)}`)
      .then((o) => { if (alive) { setOffer(o); setOfferError(null) } })
      .catch((e: unknown) => { if (alive) setOfferError(errorText(e)) })
    return () => { alive = false }
  }, [chosenIds])

  const senders = plan?.senders ?? {}
  const count = includedCount(results)
  const letterForOptions: Pick<RentLetterValue, 'justification' | 'comparables'> = { justification: 'comparables', comparables: value.comparables }
  const groupNote = groupComparablesNote(offer?.candidates ?? null, value.comparables)
  const sourceLine = comparablesSourceLine(value, { ...groupStartLetter, ...letterForOptions })

  async function create() {
    const checked = groupBodies(value, (id) => senders[id] != null, includes)
    const refused = requestedProblems(value, plan)
    if ('problems' in checked || refused.length > 0) {
      errors.report([...('problems' in checked ? checked.problems : []), ...refused])
      return
    }
    if (!plan) return
    const tokens = new Map(plan.members.map((m) => [m.tenancyId, m.plan.token]))
    setBusy(true)
    try {
      const out = await api<{ created: RentIncreaseView[]; round: RentIncreaseRound }>('/api/rent-increase-group', {
        method: 'POST',
        body: JSON.stringify({ ...checked.body, members: checked.body.members.map((m) => ({ ...m, token: tokens.get(m.tenancyId) ?? null })) }),
      })
      setCreated(out.created)
      setRoundName(out.round.name)
      onCreated?.(out.created, out.round.name)
      toast(out.created.length === 1 ? 'Ein Schreiben als Entwurf angelegt.' : `${out.created.length} Schreiben als Entwurf angelegt.`)
    } catch (e) {
      planFailed.current = false
      errors.set(errorText(e))
      setAnswered(null)
      // Eine 409 heißt: Der Stand hat sich geändert; neu rechnen
      setRound((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  const shown = created !== null || sameDraft(value, start) ? start : value

  if (created !== null) {
    // Derselbe Drawer wie vor dem Anlegen (nicht neu eingehängt): Fokus und Lage bleiben
    return (
      <Drawer open title="Mieterhöhung für mehrere Wohnungen" subtitle={`${created.length} Schreiben als Entwurf angelegt`} width={1040} cancelLabel="Schließen" onClose={onClose} value={shown} changedFrom={{ value: start }} busy={savingPdf}>
        <CreatedList created={created} roundName={roundName} rows={rows} onOpen={onOpen} onSaving={setSavingPdf} />
      </Drawer>
    )
  }

  // Warum nichts anzulegen ist (Durchsicht S4, wie im Fenster „Mieterhöhung“: der Grund am gesperrten Knopf)
  const firstPlanProblem = 'problems' in planBody ? planBody.problems[0]?.text ?? null : null
  const firstRefused = requestedProblems(value, plan)[0]?.text ?? null
  const unavailable = busy ? null
    : settled === value && firstPlanProblem !== null ? `Die Rechnung wartet auf Ihre Eingaben: ${firstPlanProblem}`
    : pending ? (plan === null ? 'Wird gerechnet …' : 'Wird neu gerechnet …')
    : firstRefused !== null ? firstRefused
    : count === 0 ? 'Keine Zeile ist zum Anlegen angehakt. Ergänzen Sie fehlende Angaben oder haken Sie eine Zeile an.'
    : null
  const today = localToday()
  return (
    <Drawer open title="Mieterhöhung für mehrere Wohnungen" subtitle={`${rows.length} Mietverhältnisse, Erhöhung auf die Vergleichsmiete`} width={1040}
      onClose={onClose} value={shown} changedFrom={{ value: start }} errors={errors} busy={busy}>
      <p>
        Die drei Vergleichswohnungen gelten für alle Schreiben; zur Begründung genügt ihre Benennung (§ 558a Abs. 2 Nr. 4 BGB). Jedes
        Schreiben wird ein eigenes Verlangen mit eigener Rechnung, wie im Fenster „Mieterhöhung“. Je Wohnung tragen Sie nur ihre
        Merkmale mit Zu- oder Abschlag ein. Verlangt wird je Wohnung der Höchstbetrag; weniger tragen Sie in ihrer Zeile unter
        „Verlangte Miete“ ein.
      </p>

      <section aria-label="Für alle Schreiben" className="grid gap-2">
        <h3>Für alle Schreiben</h3>
        <div className="field-grid">
          <Field label="Zugang beim Mieter" hint="Leer heißt: je Mietverhältnis der früheste Zugang." {...errors.field('receivedOn')}>
            <input type="date" value={value.receivedOn} onChange={(e) => update((old) => ({ ...old, receivedOn: e.target.value }))} />
          </Field>
        </div>
        <label className="checkline">
          <input type="checkbox" checked={value.allStepsEntered} onChange={(e) => update((old) => ({ ...old, allStepsEntered: e.target.checked }))} />
          <span>Für alle ausgewählten Mietverhältnisse sind alle Änderungen der Kaltmiete in der Staffel eingetragen.</span>
        </label>
        <label className="checkline">
          <input type="checkbox" checked={value.residential} onChange={(e) => update((old) => ({ ...old, residential: e.target.checked }))} />
          <span>Alle sind Wohnraum, nicht preisgebunden und nicht nach § 549 Abs. 2 oder 3 BGB ausgenommen.</span>
        </label>
        <label className="checkline">
          <input type="checkbox" checked={value.noThirdPartyFunds} onChange={(e) => update((old) => ({ ...old, noThirdPartyFunds: e.target.checked }))} />
          <span>Für keine der Wohnungen gab es Fördermittel, die anzurechnen sind (§ 558 Abs. 5 BGB).</span>
        </label>

        {offerError && <p className="muted m-0">{`Ihre Wohnungen ließen sich nicht laden. Tragen Sie die Vergleichswohnungen von Hand ein. (${offerError})`}</p>}
        {offer && offer.candidates.length > 0 && <p className="muted m-0">{COMPARABLES_STOCK_HINT}</p>}
        {offer && offer.skipped.length > 0 && (
          <div className="muted">
            <p className="m-0">Nicht zur Auswahl:</p>
            <ul className="m-0">{offer.skipped.map((s) => <li key={s.unitId}>{s.label}: {s.reason}</li>)}</ul>
          </div>
        )}
        {value.comparables.map((c, i) => {
          const setC = (k: Exclude<keyof typeof c, 'unitId'>, v: string) => update((old) => ({ ...old, comparables: old.comparables.map((x, j) => (j === i ? editComparable(x, k, v) : x)) }))
          const options = comparableUnitOptions(offer?.candidates ?? null, value.comparables, i)
          const choose = (unitId: string) => {
            const found = offer?.candidates.find((x) => x.unitId === unitId)
            update((old) => ({ ...old, comparables: old.comparables.map((x, j) => (j !== i ? x : found ? takeComparable(found) : { ...x, unitId: '' })) }))
          }
          return (
            <fieldset key={i} className="grid gap-2">
              <legend className="field-legend">Vergleichswohnung {i + 1}</legend>
              {options.length > 1 && (
                <div className="field-grid">
                  <Field label="Aus Ihrem Bestand" width="l">
                    <select value={c.unitId} onChange={(e) => {
                      const picked = options.find((o) => o.value === e.target.value)
                      if (picked) choose(picked.value)
                    }}>
                      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                </div>
              )}
              <div className="field-grid">
                <Field label="Anschrift" width="l" required {...errors.field(`comparables.${i}.address`)}><input value={c.address} onChange={(e) => setC('address', e.target.value)} /></Field>
                <Field label="Geschoss, Lage" width="m" required {...errors.field(`comparables.${i}.location`)}><input value={c.location} placeholder="2. OG links" onChange={(e) => setC('location', e.target.value)} /></Field>
                <Field label="Fläche m²" required {...errors.field(`comparables.${i}.areaM2`)}><input value={c.area} inputMode="decimal" onChange={(e) => setC('area', e.target.value)} /></Field>
                <Field label="Miete je m² €" required {...errors.field(`comparables.${i}.centsPerM2`)}><input value={c.perM2} inputMode="decimal" onChange={(e) => setC('perM2', e.target.value)} /></Field>
              </div>
              <Field label="Ausstattung (freiwillig)" hint={i === 0 ? COMPARABLES_EQUIPMENT_HINT : undefined} {...errors.field(`comparables.${i}.equipment`)}>
                <textarea rows={2} value={c.equipment} placeholder="Einbauküche, Balkon" onChange={(e) => setC('equipment', e.target.value)} />
              </Field>
            </fieldset>
          )
        })}
        {groupNote && <p className="muted m-0">{groupNote}</p>}
        <div className="field-grid">
          <Field label={<><Term id="comparisonRent">Vergleichsmiete</Term> je m² €</>} hint="Gilt für alle Wohnungen der Gruppe; ihre Merkmale schlagen je Wohnung zu oder ab." {...errors.field('comparison')}>
            <input value={value.comparison} inputMode="decimal" onChange={(e) => update((old) => ({ ...old, comparison: e.target.value }))} />
          </Field>
        </div>
        {sourceLine && <p className="muted m-0">{sourceLine}</p>}
        <Field label="Zusatzabsatz" hint={`${extraParagraphHint('comparison')} Er steht in jedem Schreiben der Gruppe.`} {...errors.field('extraParagraph')}>
          <textarea rows={2} value={value.extraParagraph} onChange={(e) => update((old) => ({ ...old, extraParagraph: e.target.value }))} />
        </Field>
        <label className="checkline">
          <input type="checkbox" checked={value.breakdown} onChange={(e) => update((old) => ({ ...old, breakdown: e.target.checked }))} />
          <span>{breakdownLabel('comparison')}</span>
        </label>
        <p className="muted m-0">{BREAKDOWN_HINT}</p>
      </section>

      <section aria-label="Je Objekt" className="grid gap-2">
        <h3>Je Objekt</h3>
        <p className="muted m-0">Was an der Gemeinde oder am Absender hängt, gilt für die Schreiben eines Objekts. {PARTIES_HINT}</p>
        {Object.entries(value.properties).map(([id, p]) => {
          const noSender = senders[id] ?? null
          return (
            <fieldset key={id} className="grid gap-2">
              <legend className="field-legend">{p.name}</legend>
              <div className="field-grid">
                <Field label={<>Verordnung zur <Term id="rentCap">Kappungsgrenze</Term></>} hint={RENT_CAP_HINT}>
                  <select value={p.rentCap} onChange={(e) => {
                    const found = rentCapOptions().find((o) => o.value === e.target.value)
                    if (found) setProperty(id, { rentCap: found.value })
                  }}>
                    {rentCapOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                <Field label={<>Gibt es für die Gemeinde einen <Term id="qualifiedRentSurvey">qualifizierten Mietspiegel</Term>?</>} required {...errors.field(`properties.${id}.qualifiedSurvey`)}>
                  <select value={p.qualifiedSurvey} onChange={(e) => {
                    const found = qualifiedSurveyOptions().find((o) => o.value === e.target.value)
                    if (found) setProperty(id, { qualifiedSurvey: found.value })
                  }}>
                    {qualifiedSurveyOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
              </div>
              <label className="checkline">
                <input type="checkbox" checked={p.severalLandlords} onChange={(e) => setProperty(id, { severalLandlords: e.target.checked })} />
                <span>{SEVERAL_LANDLORDS_LABEL}</span>
              </label>
              {noSender && <NoticeBox level="warning" title="Name des Vermieters fehlt">{noSender}</NoticeBox>}
              <label className="checkline" {...errors.field(`properties.${id}.allLandlordsNamed`)}>
                <input type="checkbox" checked={p.allLandlordsNamed && !noSender} disabled={noSender !== null} onChange={(e) => setProperty(id, { allLandlordsNamed: e.target.checked })} />
                <span>Im Briefkopf sind alle Vermieter laut Mietvertrag genannt.</span>
              </label>
            </fieldset>
          )
        })}
      </section>

      <section aria-label="Ergebnis je Wohnung" className="grid gap-2">
        <h3>Ergebnis je Wohnung</h3>
        <Table className="stacked" aria-label="Ergebnis je Wohnung">
          <thead>
            <tr>
              <th className="no-print"><span className="sr-only">Schreiben anlegen</span></th>
              <th>Wohnung</th>
              <th>An</th>
              <th className="num">Mehrbetrag</th>
              <th>Zugang</th>
              <th>Stand</th>
              <th className="no-print"><span className="sr-only">Merkmale</span></th>
            </tr>
          </thead>
          <tbody>
            {value.members.map((m, i) => {
              const r = results[i]
              if (!r) return null
              const featuresShown = open === m.tenancyId
              const filled = m.features.filter((f) => f.label.trim() !== '').length
              const needsCap = r.needs.includes('rentAtCapDate') || m.rentAtCapDate !== ''
              const needsCosts = r.needs.includes('operatingCosts') || m.operatingCosts !== ''
              // #1075: weniger als den Höchstbetrag verlangen, sobald die Rechnung ihn kennt (eine Eingabe bleibt sichtbar)
              const requestShown = m.requested !== '' || (r.maxCents !== null && (r.status === 'possible' || r.status === 'below' || r.status === 'notYet'))
              return (
                <tr key={m.tenancyId}>
                  <td className="no-print">
                    <label className="row-select">
                      <input type="checkbox" checked={r.include} disabled={r.locked || busy}
                        aria-label={`Schreiben für ${m.tenantName}, ${m.unitName} anlegen`}
                        onChange={(e) => setMember(m.tenancyId, { include: e.target.checked })} />
                    </label>
                  </td>
                  <td data-label="Wohnung">{`${m.propertyName}, ${m.unitName}`}</td>
                  <td data-label="An">
                    <input aria-label={`Empfänger für ${m.unitName}`} value={m.recipientName} onChange={(e) => setMember(m.tenancyId, { recipientName: e.target.value })} {...errors.field(`members.${i}.recipientName`)} />
                  </td>
                  <td className="num" data-label="Mehrbetrag">{r.amount}</td>
                  <td data-label="Zugang">
                    {r.receivedOn ? fmtDate(r.receivedOn) : ''}
                    {r.effectiveFrom && <div className="muted cell-sub">{`wirksam ab ${monthLabel(r.effectiveFrom)}`}</div>}
                  </td>
                  <td data-label="Stand" className="whitespace-normal">
                    {r.label}
                    {r.note && <div className="muted cell-sub">{r.note}</div>}
                    {groupMemberWarnings(value, m.tenancyId, plan?.members.find((x) => x.tenancyId === m.tenancyId)?.plan ?? null, today).map((w) => <NoticeBox key={w} level="warning">{w}</NoticeBox>)}
                    {needsCap && (
                      <Field label={r.capBaseDay ? `Miete am ${fmtDate(r.capBaseDay)} €` : 'Miete am Stichtag €'} {...errors.field(`members.${i}.rentAtCapDate`)}>
                        <input value={m.rentAtCapDate} inputMode="decimal" onChange={(e) => setMember(m.tenancyId, { rentAtCapDate: e.target.value, rentAtCapDateOn: r.capBaseDay ?? '' })} />
                      </Field>
                    )}
                    {requestShown && (
                      <Field label="Verlangte Miete €" hint={r.maxCents !== null ? `Leer heißt der Höchstbetrag von ${fmtEuro(r.maxCents)}.` : 'Leer heißt der Höchstbetrag.'} {...errors.field(`members.${i}.requested`)}>
                        <input value={m.requested} inputMode="decimal" onChange={(e) => setMember(m.tenancyId, { requested: e.target.value })} />
                      </Field>
                    )}
                    {needsCosts && (
                      <Field label="Enthaltene Betriebskosten € je Monat" {...errors.field(`members.${i}.operatingCosts`)}>
                        <input value={m.operatingCosts} inputMode="decimal" onChange={(e) => setMember(m.tenancyId, { operatingCosts: e.target.value })} />
                      </Field>
                    )}
                    {featuresShown && (
                      <FeaturesEditor index={i} features={m.features} errors={errors} onChange={(features) => setMember(m.tenancyId, { features })}>
                        {/* #1052: die Ausstattung dieser Wohnung, dieselbe Auswahl wie im Fenster „Mieterhöhung“ */}
                        <RentEquipmentSection propertyId={m.propertyId} unitId={m.unitId} parentUnitId={m.parentUnitId} tenancyId={m.tenancyId} features={m.features}
                          day={equipmentDay('', r.effectiveFrom, today)} chosen={m.equipmentIds} onChoose={(ids) => setMember(m.tenancyId, { equipmentIds: ids })}
                          onAdd={(added) => setMember(m.tenancyId, { features: [...m.features.filter((f) => f.label.trim() !== '' || f.amount.trim() !== ''), ...added] })} />
                      </FeaturesEditor>
                    )}
                  </td>
                  <td className="actions no-print">
                    <DisclosureButton className="btn small secondary" open={featuresShown} onToggle={() => setOpen(featuresShown ? null : m.tenancyId)}
                      closedLabel={filled > 0 ? `Merkmale (${filled})` : 'Merkmale'} openLabel="Merkmale schließen" />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </Table>
        <label className="checkline" {...errors.field('allTenantsNamed')}>
          <input type="checkbox" checked={value.allTenantsNamed} onChange={(e) => update((old) => ({ ...old, allTenantsNamed: e.target.checked }))} />
          <span>In der Spalte „An“ stehen je Schreiben alle Mieter laut Mietvertrag.</span>
        </label>
        <p className="muted m-0">Jedes Schreiben ist mit seinem Zugang gerechnet. Als versendet vermerken Sie es im Fenster „Mieterhöhung“ des Mietverhältnisses; kommt es später an, rechnen Sie es dort neu.</p>
        {/* Ein gesperrter Knopf nennt seinen Grund (#346, Schritt 10, M14), wie im Fenster „Mieterhöhung“ */}
        <div className="flex gap-2 flex-wrap items-center">
          <button type="button" className="btn" disabled={busy || unavailable !== null} aria-describedby={unavailable !== null ? reasonId : undefined} onClick={() => void create()}>
            {count === 1 ? 'Ein Schreiben als Entwurf anlegen' : `${count} Schreiben als Entwurf anlegen`}
          </button>
          {unavailable !== null && <span id={reasonId} className="muted">{unavailable}</span>}
        </div>
      </section>
    </Drawer>
  )
}

// Für die Zeile unter den Vergleichswohnungen: das Schreiben in der Form des Fensters (nur Begründung und Wohnungen zählen)
const groupStartLetter: RentLetterValue = {
  justification: 'comparables', survey: { name: '', asOf: '', field: '', low: '', high: '', availableAt: '' }, qualifiedSurvey: '',
  qualified: { name: '', asOf: '', field: '', low: '', high: '', availableAt: '' }, expertName: '', expertDate: '', databaseName: '', databaseDate: '',
  comparables: [], recipientName: '', severalLandlords: false, allLandlordsNamed: false, allTenantsNamed: false, extraParagraph: '', breakdown: false, equipmentIds: [],
  texts: { subject: null, salutation: null, intro: null, closing: null, greeting: null },
}

// Die Merkmale einer Wohnung (#831), dieselben Felder wie im Fenster „Mieterhöhung“
function FeaturesEditor({ index, features, errors, onChange, children }: {
  index: number
  children?: ReactNode
  features: RentFeatureValue[]
  errors: ReturnType<typeof useFormError<string>>
  onChange: (features: RentFeatureValue[]) => void
}) {
  const at = (field: string) => errors.field(`members.${index}.${field}`)
  return (
    <fieldset className="grid gap-2">
      <legend className="field-legend"><Term id="rentFeatures">Merkmale der Wohnung</Term></legend>
      <p className="m-0 muted">{FEATURES_HINT}</p>
      {features.map((f, i) => {
        const setF = (patch: Partial<RentFeatureValue>) => onChange(features.map((x, k) => (k === i ? { ...x, ...patch } : x)))
        return (
          <div key={i} className="field-grid" data-feature={i}>
            <Field label={`Merkmal ${i + 1}`} {...at(`features.${i}.label`)}>
              <input value={f.label} required placeholder="z. B. Balkon" onChange={(e) => setF({ label: e.target.value })} />
            </Field>
            <Field label="Zu- oder Abschlag">
              <select value={f.direction} onChange={(e) => {
                const found = featureDirectionOptions().find((o) => o.value === e.target.value)
                if (found) setF({ direction: found.value })
              }}>
                {featureDirectionOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <Field label="Wert" {...at(`features.${i}.amount`)}>
              <input value={f.amount} required={!f.byTenant} inputMode="decimal" placeholder={f.kind === 'percent' ? 'z. B. 5' : 'z. B. 0,30'} onChange={(e) => setF({ amount: e.target.value })} />
            </Field>
            <Field label="Einheit">
              <select value={f.kind} onChange={(e) => {
                const found = featureKindOptions().find((o) => o.value === e.target.value)
                if (found) setF({ kind: found.value })
              }}>
                {featureKindOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <label className="checkline">
              <input type="checkbox" checked={f.byTenant} onChange={(e) => setF({ byTenant: e.target.checked })} />
              <span>Vom Mieter auf eigene Kosten geschaffen (bleibt außer Betracht)</span>
            </label>
            <button type="button" className="icon-btn danger" aria-label={`Merkmal ${i + 1} entfernen`} onClick={() => onChange(features.filter((_, k) => k !== i))}>🗑</button>
          </div>
        )
      })}
      <div>
        <button type="button" className="btn small secondary field-add" onClick={() => onChange([...features, emptyFeature()])}>+ weiteres Merkmal</button>
      </div>
      {children}
    </fieldset>
  )
}

// Nach dem Anlegen (#1044): die angelegten Schreiben mit „Öffnen“; #1075: alle in einem Druck. Logo und Briefpapier je
// Objekt lädt die Liste gleich (`LetterDesignLoader`), damit sie vor dem Druck sagt, was gedruckt wird (verschiedenes
// Briefpapier, Briefpapier, das dieser Browser nicht druckt, wenig Platz für das Logo).
function CreatedList({ created, roundName, rows, onOpen, onSaving }: {
  created: RentIncreaseView[]
  roundName: string | null
  rows: readonly RentIncreaseOverviewRow[]
  onOpen: (row: RentIncreaseOverviewRow, increaseId: string) => void
  onSaving: (saving: boolean) => void
}) {
  const toast = useToast()
  const confirm = useConfirm()
  const tenancyRow = (id: string) => rows.find((r) => r.tenancyId === id)
  const propertyOf = (x: { tenancyId: string }) => tenancyRow(x.tenancyId)?.propertyId ?? null
  const propertyIds = [...new Set(created.map(propertyOf).filter((id): id is string => id !== null))]
  const [loaded, setLoaded] = useState<Record<string, LetterDesignState>>({})
  // „Erneut laden“ (Durchsicht C4): neue Loader, die Liste bleibt
  const [designRound, setDesignRound] = useState(0)
  const reloadDesigns = () => { setLoaded({}); setDesignRound((n) => n + 1) }
  const onLoaded = useCallback((id: string, d: LetterDesignState) => setLoaded((old) => ({ ...old, [id]: d })), [])
  // Durchsicht S1: erst, wenn jedes Objekt seine Gestaltung geladen hat (der Loader meldet jeden Stand)
  const ready = propertyIds.every((id) => loaded[id]?.ready === true)
  const plan = groupPrintDesigns(loaded)
  const skipped = Object.values(loaded).some((d) => d.paperSkipped)
  const logoNote = logoPrintNote(Object.values(loaded).find((d) => d.logoSpace !== null)?.logoSpace ?? null)
  // Durchsicht C4: Was sich nicht laden ließ, steht vor dem Druck da, statt still ohne zu drucken
  const designProblems = groupDesignProblems(loaded, (id) => rows.find((r) => r.propertyId === id)?.propertyName ?? '')
  const [printing, setPrinting] = useState<{ round: number; increases: RentIncreaseView[]; output: PrintOutput } | null>(null)
  // #1017: im Programmfenster je Schreiben eine Datei
  const pdf = pdfBridge()
  const saving = printing?.output === 'pdf'
  useEffect(() => { onSaving(saving) }, [saving, onSaving])
  const [progress, setProgress] = useState<PdfProgressState | null>(null)
  const pdfCancel = useRef(false)
  const [busy, setBusy] = useState(false)
  const reasonId = useId()

  async function printAll(output: PrintOutput) {
    setBusy(true)
    try {
      // Der Stand von jetzt: Nach „Öffnen“ kann ein Schreiben inzwischen gelöscht oder versandt sein
      const ids = [...new Set(created.map((x) => x.tenancyId))]
      const now = new Map(await Promise.all(ids.map(async (id) => [id, await api<RentIncreaseView[]>(withProperty(`/api/tenancies/${id}/rent-increases`, propertyOf({ tenancyId: id })))] as const)))
      const { increases, missing } = groupPrintable(created, now)
      if (missing.length > 0) {
        const rest = `${output === 'pdf' ? 'gespeichert' : 'gedruckt'} werden die übrigen`
        toast(missing.length === 1
          ? `Das Schreiben an ${missing[0] ?? ''} gibt es nicht mehr; ${rest}.`
          : `Die Schreiben an ${missing.join(', ')} gibt es nicht mehr; ${rest}.`, 'info')
      }
      if (increases.length === 0) return
      const question = groupPrintQuestion(increases, output)
      if (question && !(await confirm(question))) return
      pdfCancel.current = false
      setPrinting((old) => ({ round: (old?.round ?? 0) + 1, increases, output }))
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const unavailable = busy ? null : !ready ? 'Logo und Briefpapier werden geladen …' : null
  return (
    <>
      {propertyIds.map((id) => <LetterDesignLoader key={`${id}:${designRound}`} propertyId={id} onLoaded={onLoaded} />)}
      <p>Jedes Schreiben ist ein eigenes Verlangen mit eigener Grundlage. Drucken Sie alle auf einmal oder jedes einzeln im Fenster „Mieterhöhung“ des Mietverhältnisses; dort vermerken Sie es als versendet. Versandt werden kann es nur zum Zugang, mit dem es gerechnet ist.</p>
      {roundName !== null && <p className="muted m-0">Zusammen sind sie die Runde „{roundName}“. Wer zugestimmt hat, sehen Sie später unter „Mieterhöhungen im Überblick“ mit „Runden ansehen …“; dort ändern Sie auch den Namen.</p>}
      <div className="flex gap-2 flex-wrap items-center">
        <PrintButtons className="btn" label={created.length === 1 ? 'Schreiben drucken' : `Alle ${created.length} Schreiben drucken`}
          pdfLabel={created.length === 1 ? undefined : `Alle ${created.length} als PDF speichern …`}
          disabled={busy || saving || unavailable !== null} describedBy={unavailable !== null ? reasonId : undefined} onPrint={(output) => void printAll(output)} />
        {pdf && <PdfProgress progress={progress} onCancel={() => { pdfCancel.current = true }} />}
        {unavailable !== null && <span id={reasonId} className="muted">{unavailable}</span>}
      </div>
      <p className="muted m-0">{pdf
        ? 'Gedruckt wird ein Dokument, jedes Schreiben ab einer neuen Seite. Als PDF bekommt jeder Mieter eine eigene Datei.'
        : 'Ein Dokument, jedes Schreiben ab einer neuen Seite; im Druckdialog speichern Sie es auch als PDF.'}</p>
      {plan.mixedPaper && <NoticeBox level="info" title="Ohne Briefpapier gedruckt">{MIXED_PAPER_NOTE}{pdf && ` ${MIXED_PAPER_PDF_NOTE}`}</NoticeBox>}
      {skipped && !plan.mixedPaper && <NoticeBox level="info" title="Briefpapier druckt dieser Browser nicht">{PAPER_BROWSER_NOTE}</NoticeBox>}
      {logoNote && plan.paper && <NoticeBox level="info" title={logoNote.title} action={logoNote.text} />}
      {/* Mit verschiedenem Briefpapier druckt das Logo, nur die PDF trägt das Papier ohne Platz dafür */}
      {logoNote && pdf && plan.mixedPaper && <NoticeBox level="info" title={`Als PDF: ${logoNote.title}`} action={logoNote.text} />}
      {designProblems.length > 0 && (
        <NoticeBox level="warning" title="Logo oder Briefpapier fehlt" fix={{ label: 'Erneut laden', onClick: reloadDesigns, disabled: saving }}
          action={`${designProblems.join('; ')}. Gedruckt wird ohne. Fehlt eine Datei im Datenordner (etwa nach der Rückkehr zu einer früheren Sicherung), wählen Sie sie im Fenster „Logo und Briefpapier“ neu: in den Einstellungen, für ein einzelnes Objekt auf der Seite Abrechnung unter „Mehr“. Danach laden Sie hier erneut.`} />
      )}
      <Table className="stacked" aria-label="Angelegte Schreiben">
        <thead><tr><th>Wohnung</th><th>Mieter</th><th>Zugang</th><th>Wirksam ab</th><th className="no-print"><span className="sr-only">Aktion</span></th></tr></thead>
        <tbody>
          {created.map((d) => {
            const r = tenancyRow(d.tenancyId)
            return (
              <tr key={d.id}>
                <td data-label="Wohnung">{r ? `${r.propertyName}, ${r.unitName}` : ''}</td>
                <td data-label="Mieter">{d.basis.letter.recipientName}</td>
                <td data-label="Zugang">{fmtDate(d.basis.plan.receivedOn)}</td>
                <td data-label="Wirksam ab">{d.basis.plan.effectiveFrom ? monthLabel(d.basis.plan.effectiveFrom) : ''}</td>
                <td className="actions no-print">
                  {r && <button type="button" className="btn small secondary" aria-label={`Schreiben für ${r.tenantName} öffnen`} disabled={saving} onClick={() => onOpen(r, d.id)}>Öffnen</button>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </Table>
      {printing && (
        <RentIncreaseGroupPrint key={printing.round} increases={printing.increases} designs={saving ? loaded : plan.designs} propertyOf={propertyOf} paper={plan.paper}
          title={groupPrintTitle(printing.increases.map((x) => tenancyRow(x.tenancyId)?.propertyName ?? ''))}
          pdf={saving && pdf ? {
            bridge: pdf, noun: LETTER_PDF, mode: printing.increases.length === 1 ? 'file' : 'folder',
            items: printing.increases.map((x) => {
              const r = tenancyRow(x.tenancyId)
              return { id: x.id, name: letterPdfName({ when: x.effectiveFrom, what: 'Mieterhöhung', unit: r?.unitName, tenant: r?.tenantName ?? x.basis.letter.recipientName }) }
            }),
            onProgress: (done, total) => setProgress({ done, total }),
            cancelled: () => pdfCancel.current,
            onEnd: (text, ok) => toast(text, ok ? 'ok' : 'error'),
          } : null}
          onDone={() => { setPrinting(null); setProgress(null) }} />
      )}
    </>
  )
}
