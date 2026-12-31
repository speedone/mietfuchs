import { useCallback, useEffect, useRef, useState } from 'react'
import type { AssignableHeatingItem, DevicesInstalledAfter, DevicesRemote, HeatingEnergy, HeatingPlant, Meter, NewDevicesInstall, Reading, Tenancy, Unit } from '../types'
import { api, errorText, fmtEuro } from '../api'
import { useProperty, withProperty } from '../property'
import { periodContaining, periodLabel, periodOfKey, rulesOf } from '../../../shared/period.ts'
import { useConfirm, useToast } from './feedback'
import Drawer from './Drawer'
import { CardHeader } from './Card'
import { useSaving } from '../useSaving'
import Term from './Term'
import InfoTip from './InfoTip'
import Field from './Field'
import { perUnitContractQuestion } from '../../../shared/heatingUnitWords.ts'
import HeatingPeriodSection from './HeatingPeriodSection'
import { captureChangedText, setupDoneText } from '../hcaForm'
import HeatingSelfSetup from './HeatingSelfSetup'
import HeatingCaptureChange from './HeatingCaptureChange'
import HeatDeliveryFields from './HeatDeliveryFields'
import { useOptionalPeriod } from '../period'
import { localToday } from '../periodForm'
import { plantRules, selfActive, servesUnit } from '../../../shared/heatingPeriod.ts'
import { ApiError } from '../api'
import { revealJump, useFocusTarget, type FocusProps } from '../focus'
import { TabActions, useTabSlot } from './TabActions'
import {
  CAPTURE_OPTIONS, CONTRACT_OPTIONS, ENERGY_OPTIONS, HOW_TO_TELL, asksRemote, INSTALLED_OPTIONS, NEW_DEVICES_AFTER, NEW_INSTALL_OPTIONS, NEW_INSTALL_QUESTION, PER_UNIT_ENERGY_OPTIONS, REMOTE_OPTIONS, TAKES_OVER_BACK, TAKES_OVER_HINT, takesOverBack, TAKES_OVER_OPTIONS, TAKES_OVER_QUESTION, asksNewInstall, asksTakeOver, buildingOptions, canSwap, emptyHeatingForm, emptySwapForm, heatingPlantBody,
  connectionNote, countsForHeating, heatingSummary, heatingToForm, NEWER_THAN, swapBody, swapMetersOf, unitValueFields, whoHint, whoOptions, type CaptureAnswer, type EnergyAnswer, type HeatingForm, type PerUnitContract, type SwapForm, type WhoSettles,
  asksContracting, asksSwitch, CONTRACTING_LABEL, contractingSwap,
  asksFuelContract, editFuelContractNote, FUEL_CONTRACT_OPTIONS, FUEL_CONTRACT_QUESTION, selfSupplyOffer,
  asksGeneration, GENERATION_QUESTION, HEAT_GENERATION_OPTIONS, MAJORITY_EXPLAINED, MAJORITY_OPTIONS, MAJORITY_QUESTION,
  SELF_UNTIL_SWITCH, heatingSetUpMessage,
  ownHeatingState, SELF_SUPPLY_REFUND, SELF_SUPPLY_REFUND_TITLE,
  selfSupplyChange, selfSupplyBlocked, selfSupplyReduceNote, selfSupplyTenanciesNote, SELF_SUPPLY_NO_UNIT, SELF_SUPPLY_REDUCE_ITEMS,
  selfSupplyItemsNote, replacedHeatsAgain, replacedAlsoRemove, selfSupplyPartial, ownHeatingNote, someUnitUnlet, energyOptions, heatingUnitWords, settlementBackOffer, settlementBackNote, SETTLEMENT_BACK_TITLE,
} from '../heatingForm'
import { ErrorSummary, useFormError } from './ErrorSummary'
import { bothTariffsOn, lowKey, singleHintsOn, TARIFF_CODES, TARIFF_PAIR } from '../tariffInput'
import { dayBefore, readableOr } from '../../../shared/time/day.ts'

// Ohne Heizanlage (#991 Schritt 3): eine Zeile vor dem Knopf, der Rest hinter ⓘ.
const HEATING_EMPTY_LINE = 'Noch keine Heizung eingerichtet, oben rechts mit „Heizung einrichten“. Nötig bei Messdienst, eigener Heizkostenabrechnung oder Heizkostenvorauszahlung, sonst freiwillig.'
const HEATING_EMPTY_MORE = 'Bekommen Sie eine Heizkostenabrechnung von einem Messdienst, rechnen Sie die Heizkosten selbst ab oder zahlen Ihre Mieter eine eigene Heizkostenvorauszahlung? Dann richten Sie hier die Heizung ein: Erst damit gibt es die Seite „Heizkosten“ mit der Aufteilung der CO₂-Kosten und die getrennte Vorauszahlung. Sonst sagt die Abrechnung nur, ob Mieter wegen nicht fernablesbarer Geräte kürzen dürfen.'

// Die Karte „Heizung“ in den Stammdaten (Heizung PR 4, Entwurf 11.2). Ohne Anlage ein Satz und der
// Knopf „Heizung einrichten“; nichts davon ist Pflicht, und an keiner Zahl ändert sich etwas (11.1).
// Beim Anlegen zeigt die Einrichtung, welche Heizpositionen zur Anlage kommen (Vorschau, 3.0); der
// Server nimmt genau diese, oder er lehnt ab, wenn sich die Liste inzwischen geändert hat.
// `onChanged` (Laienprobe B1): Die Seite lädt danach Mietverhältnisse und Anlagen neu, denn das
// Aufteilen der Vorauszahlung und das Umschlüsseln ändern Daten außerhalb dieser Karte.
// `tenancies` (#721): die Mietverhältnisse der Seite. Heizen alle laufenden selbst und gibt es keine Anlage, zeigt die
// Karte das dauerhaft statt des Leerzustands; ohne die Angabe bleibt sie beim Leerzustand.
export default function HeatingCard({ units, tenancies, focus, onFocusDone, onChanged }: { units: Unit[]; tenancies?: readonly Tenancy[]; onChanged?: () => Promise<void> } & FocusProps) {
  const { property } = useProperty()
  const propertyId = property?.id
  const toast = useToast()
  // Kein doppeltes Speichern (Durchsicht S1): `busy` an Fenster und Knopf, ein zweiter Aufruf fällt weg.
  const saving = useSaving()
  const confirm = useConfirm()
  const [plants, setPlants] = useState<HeatingPlant[]>([])
  const [form, setForm] = useState<HeatingForm | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [assignable, setAssignable] = useState<AssignableHeatingItem[]>([])
  // Fehler als Sammelmeldung oben in der Karte (#346, Schritt 3)
  const errors = useFormError()
  const setError = errors.set
  // Kessel getauscht (Heizung PR 9): die Anlage, die endet, und die Angaben zur neuen.
  const [swap, setSwap] = useState<{ plant: HeatingPlant; form: SwapForm; meters: Meter[]; readings: Reading[] } | null>(null)
  // Einrichtung Schritt 7 (Heizung PR 10): die Anlage, die selbst abrechnen soll.
  const [selfFor, setSelfFor] = useState<HeatingPlant | null>(null)
  // #690: die Anlage mit eigener Abrechnung, deren Erfassung geändert wird.
  const [captureFor, setCaptureFor] = useState<HeatingPlant | null>(null)
  // Schritt 7 legt den Anteil der Heizperiode fest, an der der Vermieter arbeitet: die, in der der gewählte
  // Zeitraum endet (ohne Zeitraum der Tag heute), nach dem Rhythmus der Anlage.
  const period = useOptionalPeriod()
  const heatingKeyOf = (p: HeatingPlant): string => periodContaining(plantRules(p, rulesOf(property)), period?.period.to ?? localToday()).key
  // „Hier beheben →“ an einem Hinweis zur Heizanlage (Heizung PR 5): die Karte ins Bild holen.
  const cardRef = useRef<HTMLDivElement>(null)
  const headButton = useRef<HTMLButtonElement>(null)
  const slot = useTabSlot()
  useFocusTarget(focus, 'heatingPlant', plants, (p) => p.id, () => cardRef.current?.scrollIntoView?.({ block: 'start' }), onFocusDone)
  // „Heizung einrichten →“ ohne Anlage (leere Kennung, notices.ts) und der Leerzustand der Seite Heizkosten: die Karte
  // hervorheben, ins Bild holen und den Fokus auf „Heizung einrichten“ setzen, sonst auf ihre Überschrift.
  const [setUpJump, setSetUpJump] = useState(0)
  useEffect(() => {
    if (focus?.kind !== 'heatingPlant' || focus.id !== '') return
    setSetUpJump((n) => n + 1)
    onFocusDone?.()
  }, [focus, onFocusDone])
  useEffect(() => {
    if (setUpJump > 0) {
      revealJump(cardRef.current)
      // Der Knopf steht im Seitenkopf; ein Sprung „Heizung einrichten →“ setzt den Fokus dorthin.
      headButton.current?.focus()
    }
  }, [setUpJump])

  const load = useCallback(async () => {
    setPlants(await api<HeatingPlant[]>(withProperty('/api/heating-plants', propertyId)))
  }, [propertyId])
  const loadAll = useCallback(async () => {
    await load()
    await onChanged?.()
  }, [load, onChanged])

  useEffect(() => {
    load().catch((e) => setError(errorText(e), { focus: false }))
  }, [load, setError])

  async function openNew() {
    setError('')
    // Die Vorschau der Zuordnung gilt nur für die erste Anlage: Bei einer weiteren ordnet der Vermieter
    // jede Position selbst zu (Heizung PR 9), denn sonst kämen alle losen Positionen zur neuen.
    if (plants.length === 0) {
      try {
        setAssignable(await api<AssignableHeatingItem[]>(withProperty('/api/heating-plants/assignable', propertyId)))
      } catch (e) {
        setError(errorText(e))
        return
      }
    } else {
      setAssignable([])
    }
    setEditingId(null)
    setForm(emptyHeatingForm(units, plants))
  }

  function openEdit(p: HeatingPlant) {
    setError('')
    setAssignable([])
    setEditingId(p.id)
    setForm(heatingToForm(p, units))
  }

  function close() {
    setError('')
    setForm(null)
  }

  // Heizung PR 19 (Prüfung M1): Heizt der Mieter selbst, stellt die Karte nach Rückfrage die laufenden
  // Mietverhältnisse der angehakten Wohnungen auf „Mieter heizt selbst“. Bei der zentralen Heizung nur, wenn es ein
  // einziger Mieter ist; sonst sagt sie, dass Mietfuchs das nicht abdeckt.
  async function offerSelfSupply(unitIds: string[], central: boolean, singleTenant: boolean = central) {
    if (unitIds.length === 0) return
    try {
      const tenancies = await api<Tenancy[]>(withProperty('/api/tenancies', propertyId))
      const offer = selfSupplyOffer(unitIds, tenancies, localToday(), central, singleTenant)
      if ('error' in offer) {
        setError(offer.error)
        return
      }
      const kind = central ? 'central' : 'perUnit'
      // Nachprüfung N-3: die Art bei denen nachtragen, die schon „Mieter heizt selbst“ sind.
      for (const id of offer.kindTenancyIds) await api(withProperty(`/api/tenancies/${id}`, propertyId), { method: 'PUT', body: JSON.stringify({ selfSupplyKind: kind }) })
      if (offer.tenancyIds.length === 0) {
        if (offer.kindTenancyIds.length > 0) {
          toast('Art der Heizung bei „Mieter heizt selbst“ nachgetragen.')
          await onChanged?.()
        }
        return
      }
      const ok = await confirm({
        title: 'Auf „Mieter heizt selbst“ stellen?',
        message: selfSupplyTenanciesNote(offer.names),
        confirmLabel: 'Umstellen',
      })
      if (!ok) return
      for (const id of offer.tenancyIds) await api(withProperty(`/api/tenancies/${id}`, propertyId), { method: 'PUT', body: JSON.stringify({ heatingModel: 'selfSupply', selfSupplyKind: kind }) })
      toast('Umgestellt.')
      await onChanged?.()
    } catch (e) {
      setError(errorText(e))
    }
  }

  // #720: Eine bestehende Anlage auf „Jede Wohnung hat eine eigene Heizung“ mit Vertrag beim Mieter gestellt. Bisher
  // blieb die Anlage stehen, und nur die Mietverhältnisse wurden umgestellt; die Abrechnung meldete dann je Mieter einen
  // Fehler. Jetzt eine Rückfrage für beides, in der Reihenfolge Anlage, dann Mietverhältnisse: Scheitert die Anlage,
  // ist nichts umgestellt. Ob sie sich entfernen lässt, fragt die Karte vorher (dieselben Sperren wie „Entfernen …“).
  // Gibt `false`, wenn die Anlage nicht betroffen ist und der Weg des Einrichtens gilt.
  async function changeToSelfSupply(plant: HeatingPlant, unitIds: string[]): Promise<boolean> {
    if (unitIds.length === 0) {
      setError(SELF_SUPPLY_NO_UNIT)
      return true
    }
    const change = selfSupplyChange(plant, units, unitIds)
    if (change.kind === 'keep') return false
    let written = false
    let tenancies: Tenancy[] = []
    try {
      tenancies = await api<Tenancy[]>(withProperty('/api/tenancies', propertyId))
      // Durchsicht von #720 (S3): auch die künftigen Mietverhältnisse der Wohnungen.
      const offer = selfSupplyOffer(unitIds, tenancies, localToday(), false, false, true)
      if ('error' in offer) {
        setError(offer.error)
        return true
      }
      let items: AssignableHeatingItem[] = []
      if (change.kind === 'remove') {
        const removal = await api<{ blocked: string | null; items?: AssignableHeatingItem[] }>(withProperty(`/api/heating-plants/${plant.id}/removal`, propertyId))
        if (removal.blocked) {
          setError(selfSupplyBlocked(removal.blocked))
          return true
        }
        items = removal.items ?? []
      }
      const tenancyNote = offer.names.length > 0 ? ` ${selfSupplyTenanciesNote(offer.names, offer.future === true)}` : ''
      const unitNames = change.unitIds.map((id) => units.find((u) => u.id === id)?.name ?? id)
      // Durchsicht von #720 (S1): Die ersetzte Anlage einer Linie heizt danach wieder. Dass sie wieder heizt, sagt schon
      // `removalNote`; die Rückfrage ergänzt den Rat, die Mitteilung danach sagt beides.
      const before = change.kind === 'remove' && !plants.some((x) => x.replacesPlantId === plant.id) ? plants.find((x) => x.id === plant.replacesPlantId) : undefined
      const lineNote = before ? ` ${replacedAlsoRemove(before)}` : ''
      const lineDone = before ? ` ${replacedHeatsAgain(before)} ${replacedAlsoRemove(before)}` : ''
      const itemsNote = selfSupplyItemsNote(items)
      const ok = await confirm(change.kind === 'remove'
        ? {
            title: 'Heizanlage entfernen?',
            message: (
              <>
                <p>{`Hat jeder Mieter einen eigenen Vertrag für seine Heizung, gibt es dafür keine Heizanlage: Mietfuchs entfernt die Heizanlage. ${removalNote(plant)}${lineNote}`}</p>
                {itemsNote && (
                  <>
                    <p>{itemsNote.intro}</p>
                    <ul>{itemsNote.lines.map((l) => <li key={l}>{l}</li>)}</ul>
                    <p>{itemsNote.outro}</p>
                  </>
                )}
                {tenancyNote && <p>{tenancyNote.trim()}</p>}
              </>
            ),
            confirmLabel: 'Entfernen',
            danger: true,
          }
        : {
            title: unitNames.length === 1 ? 'Wohnung aus der Heizanlage nehmen?' : 'Wohnungen aus der Heizanlage nehmen?',
            message: `${selfSupplyReduceNote(unitNames)}${tenancyNote} ${SELF_SUPPLY_REDUCE_ITEMS}`,
            confirmLabel: 'Aus der Heizanlage nehmen',
          })
      if (!ok) return true
      let notice: string | null = null
      if (change.kind === 'remove') notice = (await api<{ notice?: string | null }>(withProperty(`/api/heating-plants/${plant.id}`, propertyId), { method: 'DELETE' }))?.notice ?? null
      else await api(withProperty(`/api/heating-plants/${plant.id}`, propertyId), { method: 'PUT', body: JSON.stringify({ units: change.units }) })
      written = true
      // Durchsicht von #720 (S2): Scheitert danach ein Mietverhältnis, sagt die Karte, was schon geändert ist und was
      // von Hand bleibt.
      const nameOf = (id: string) => tenancies.find((t) => t.id === id)?.tenantName.trim() ?? ''
      const put = async (id: string, body: object) => {
        try {
          await api(withProperty(`/api/tenancies/${id}`, propertyId), { method: 'PUT', body: JSON.stringify(body) })
        } catch (e) {
          throw new Error(selfSupplyPartial(change.kind === 'remove', nameOf(id), errorText(e)))
        }
      }
      for (const id of offer.kindTenancyIds) await put(id, { selfSupplyKind: 'perUnit' })
      for (const id of offer.tenancyIds) await put(id, { heatingModel: 'selfSupply', selfSupplyKind: 'perUnit' })
      close()
      await loadAll()
      const switched = offer.tenancyIds.length > 0 ? ' Die Mietverhältnisse stehen auf „Mieter heizt selbst“.' : ''
      toast(change.kind === 'remove'
        ? `Heizanlage entfernt.${switched}${notice ? ` ${notice}` : ''}${lineDone}`
        : `Gespeichert.${switched} Prüfen Sie auf der Seite Kosten, welche Wohnungen die Heizpositionen der Anlage tragen.`)
    } catch (e) {
      // Nach dem Schreiben an der Anlage zeigt die Karte den neuen Stand, auch wenn ein Mietverhältnis ablehnt.
      if (written) {
        close()
        await loadAll().catch(() => undefined)
      }
      // Das Fenster ist dann zu; die Meldung steht oben in der Karte und bleibt.
      setError(errorText(e))
    }
    return true
  }

  // Durchsicht von #721 (S8): Eine neue Anlage, deren Brennstoff oder Wärme der Vermieter bezieht, an Wohnungen, deren
  // Mietverhältnisse noch auf „Mieter heizt selbst“ stehen (etwa über „Ändern“ aus dem Zustand „Mieter heizen selbst“).
  // Nach Rückfrage wieder auf Abrechnung; das Umgekehrte von `offerSelfSupply`.
  async function offerSettlementBack(plant: HeatingPlant) {
    try {
      const tenancies = await api<Tenancy[]>(withProperty('/api/tenancies', propertyId))
      const offer = settlementBackOffer(plant, units, tenancies, localToday())
      if (offer.tenancyIds.length === 0) return
      const ok = await confirm({ title: SETTLEMENT_BACK_TITLE, message: settlementBackNote(offer.names), confirmLabel: 'Umstellen' })
      if (!ok) return
      for (const id of offer.tenancyIds) await api(withProperty(`/api/tenancies/${id}`, propertyId), { method: 'PUT', body: JSON.stringify({ heatingModel: null, selfSupplyKind: null }) })
      await onChanged?.()
    } catch (e) {
      setError(errorText(e))
    }
  }

  async function save() {
    if (!form) return
    const others = plants.filter((p) => p.id !== editingId)
    const result = heatingPlantBody(form, units, others, editingId, plants.find((p) => p.id === editingId) ?? null, heatingUnitWords(units, localToday()))
    if ('error' in result) {
      setError(result.error)
      return
    }
    if ('none' in result) {
      const edited = plants.find((p) => p.id === editingId)
      if (edited && !result.central && await changeToSelfSupply(edited, result.selfSupplyUnitIds)) return
      close()
      toast(result.none)
      await offerSelfSupply(result.selfSupplyUnitIds, result.central, result.singleTenant ?? result.central)
      return
    }
    const back = editingId !== null && takesOverBack(plants.find((p) => p.id === editingId), form)
    if (back) {
      const ok = await confirm({ title: 'Brennstoff doch weiter verheizen?', message: TAKES_OVER_BACK, confirmLabel: 'Weiter verheizen' })
      if (!ok) return
    }
    // „Ich selbst“ (Heizung PR 10): Die Art stellt nur Schritt 7 um; beim Ändern schickt die Karte sie nicht
    // mit, sonst stellte sie eine Anlage mit eigener Abrechnung auf „Niemand“ zurück (Abweichung 17).
    const { method: _method, ...withoutMethod } = result.body
    const body = editingId && result.setUpSelf ? withoutMethod : result.body
    let saved: HeatingPlant | null = null
    try {
      if (editingId) {
        try {
          saved = await api<HeatingPlant>(withProperty(`/api/heating-plants/${editingId}`, propertyId), { method: 'PUT', body: JSON.stringify(body) })
        } catch (e) {
          // Zurück von der eigenen Abrechnung: Die offenen Positionen gehen nach Wohnfläche, nach Rückfrage.
          if (!(e instanceof ApiError && e.status === 409 && Array.isArray(e.data.items))) throw e
          const ok = await confirm({
            title: 'Positionen nach Wohnfläche verteilen?',
            // Elfte Durchsicht (#991): Die Bestätigung spricht das Verb ihrer Frage
            message: `${errorText(e)} Ohne eigene Heizkostenabrechnung verteilt Mietfuchs diese Positionen nach Wohnfläche; den Schlüssel ändern Sie danach auf der Seite Kosten.`,
            confirmLabel: 'Nach Wohnfläche verteilen',
          })
          if (!ok) return
          saved = await api<HeatingPlant>(withProperty(`/api/heating-plants/${editingId}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...body, convertItems: 'area' }) })
        }
      } else {
        saved = (await api<{ plant: HeatingPlant }>(withProperty('/api/heating-plants', propertyId), {
          method: 'POST',
          body: JSON.stringify({ ...result.body, adjust: result.adjust, assignItemIds: assignable.map((i) => i.id) }),
        })).plant
      }
    } catch (e) {
      setError(errorText(e))
      return
    }
    const created = editingId === null
    const first = plants.length === 0
    close()
    await loadAll()
    if (created && saved) await offerSettlementBack(saved)
    // Schritt 7: Die Anlage steht bei „Niemand“, bis die Fragen zur eigenen Abrechnung beantwortet sind.
    if (result.setUpSelf && saved && saved.method !== 'self') {
      setSelfFor(saved)
      return
    }
    toast(created
      ? (first ? heatingSetUpMessage(saved) : 'Weitere Heizanlage angelegt. Ordnen Sie ihre Heizpositionen auf der Seite Kosten zu.')
      : back ? 'Heizung gespeichert. Der eigene Anfangsbestand ist entfernt; der Restbestand der bisherigen Heizanlage ist jetzt ihr Anfangsbestand.' : 'Heizung gespeichert.')
  }

  function openSwap(p: HeatingPlant) {
    setError('')
    setSwap({ plant: p, form: emptySwapForm(p), meters: [], readings: [] })
    if (p.method === 'self') {
      void api<Meter[]>(withProperty('/api/meters', propertyId)).then(async (all) => {
        const own = swapMetersOf(p, plants, all)
        // Die Stände nur bei zwei Tarifen (#1023): Vor einem Wechsel auf zwei Tarife gibt es nur einen
        const readings = own.some((m) => m.twoTariffs) ? await api<Reading[]>(withProperty('/api/readings', propertyId)) : []
        setSwap((s) => (s && s.plant.id === p.id ? { ...s, meters: own, readings } : s))
      }).catch(() => undefined)
    }
  }

  const swapBoth = swap ? bothTariffsOn(swap.meters, swap.readings, readableOr(() => dayBefore(swap.form.date), '')) : new Set<string>()

  const swapHints = swap ? singleHintsOn(swap.meters, swap.readings, readableOr(() => dayBefore(swap.form.date), '')) : new Map<string, string>()

  async function saveSwap() {
    if (!swap) return
    const result = swapBody(swap.form, swap.plant, swap.meters, swapBoth)
    if ('error' in result) {
      setError(result.error)
      return
    }
    try {
      await api(withProperty(`/api/heating-plants/${swap.plant.id}/replace`, propertyId), { method: 'POST', body: JSON.stringify({ ...result.body, method: swap.plant.method, source: swap.plant.source }) })
    } catch (e) {
      setError(errorText(e))
      return
    }
    setError('')
    const carried = asksTakeOver(swap.form, swap.plant) && swap.form.takesOverStock === 'yes'
    setSwap(null)
    await loadAll()
    toast(carried
      ? 'Heizung erneuert. Tragen Sie bei der bisherigen Heizung den Endbestand zum letzten Betriebstag ein; er ist der Anfangsbestand der neuen.'
      : 'Heizung erneuert. Tragen Sie bei der bisherigen Heizung den Endbestand zum letzten Betriebstag ein, wenn noch Brennstoff im Tank ist.')
  }

  // Was das Entfernen bedeutet; derselbe Satz bei „Entfernen …“ und beim Ändern auf eigene Heizung je Wohnung (#720).
  function removalNote(p: HeatingPlant): string {
    // Mitten aus einer Linie von Täuschen (Nachprüfung von #238): Die nächste Anlage übernimmt den Zeitraum.
    const next = plants.find((x) => x.replacesPlantId === p.id)
    const before = plants.find((x) => x.id === p.replacesPlantId)
    const line = next && before
      ? ` „${next.name}“ übernimmt danach den Zeitraum dieser Anlage und heizt im Anschluss an „${before.name}“.`
      : before ? ` ${replacedHeatsAgain(before)}` : ''
    return `Die Heizpositionen bleiben, wie sie sind, nur ohne Heizanlage.${line}`
  }

  async function remove(p: HeatingPlant) {
    // #757 Punkt 1: erst die Auskunft wie beim Umstellen auf eigene Heizung je Wohnung (#720). Gesperrt (etwa durch
    // Positionen nach der Heizkostenverordnung) steht der Satz des Servers da, statt eine Rückfrage, die das Entfernen
    // verspricht.
    try {
      const removal = await api<{ blocked: string | null }>(withProperty(`/api/heating-plants/${p.id}/removal`, propertyId))
      if (removal.blocked) {
        setError(removal.blocked)
        return
      }
    } catch (e) {
      setError(errorText(e))
      return
    }
    const ok = await confirm({
      title: 'Heizanlage löschen?',
      // Durchsicht von #757 (B4): Hängen noch Zähler an der Anlage, sperrt die Auskunft oben schon vor der Rückfrage.
      message: removalNote(p),
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    let notice: string | null = null
    try {
      const result = await api<{ notice?: string | null }>(withProperty(`/api/heating-plants/${p.id}`, propertyId), { method: 'DELETE' })
      notice = result?.notice ?? null
    } catch (e) {
      setError(errorText(e))
      return
    }
    // Gelöscht wird im Fenster „Heizanlage bearbeiten“ (#991); Sperre und Fehler stehen in dessen Sammelmeldung
    close()
    await loadAll()
    // Durchsicht von #720 (S1): nach einem Kesseltausch auch hier, dass die ersetzte Anlage wieder heizt.
    const before = !plants.some((x) => x.replacesPlantId === p.id) ? plants.find((x) => x.id === p.replacesPlantId) : undefined
    toast(`Heizanlage gelöscht.${notice ? ` ${notice}` : ''}${before ? ` ${replacedHeatsAgain(before)}` : ''}`)
  }

  const kind = property?.kind ?? 'mfh'
  const ownHeating = plants.length === 0 ? ownHeatingState(units, tenancies ?? [], localToday()) : null
  // #881, #882: die Einheiten nach ihrer Art; ohne Art „Wohnung“ wie bisher.
  const unitWords = heatingUnitWords(units, localToday())
  // Welche Wohnungen an der Anlage hängen, bei zentraler Heizung wie bei der Etagenheizung (Heizung PR 9).
  // Heizung PR 19: Der Mieter hat den Vertrag (Etagenheizung oder zentrale Heizung).
  const fuelByTenant = form !== null && asksFuelContract(form, editingId) && form.fuelContract !== 'landlord'
  // Angezeigt = gespeichert: Gibt es die gewählte Antwort nicht mehr (etwa „Lieferant“ nach einem Wechsel der Energie), steht nichts da.
  const shownWho: WhoSettles = form !== null && whoOptions(kind, form, editingId).some((o) => o.value === form.who) ? form.who : ''
  const selfSupplyForm = form !== null && ((form.energy === 'perUnit' && form.contract === 'tenant') || fuelByTenant)
  const unitChoice = form && (
    <fieldset className="field no-connection">
      <legend className="field-legend">Welche Wohnungen hängen an dieser Heizung?</legend>
      <div className="checks">
        {units.map((u) => (
          <label key={u.id} className="checkline">
            <input
              type="checkbox"
              checked={form.unitIds.includes(u.id)}
              onChange={(e) => setForm({ ...form, unitIds: e.target.checked ? [...form.unitIds, u.id] : form.unitIds.filter((id) => id !== u.id) })}
            />
            {u.name}
            {connectionNote(u) && <small className="muted"> ({connectionNote(u)})</small>}
          </label>
        ))}
      </div>
      <small className="muted">{selfSupplyForm ? HOW_TO_TELL.unitsSelfSupply : form.energy === 'perUnit' ? HOW_TO_TELL.unitsPerUnit : HOW_TO_TELL.units}</small>
    </fieldset>
  )
  // #322 (Durchsicht M1): bei eigener Abrechnung nach beheizter Fläche oder umbautem Raum je Wohnung ein Feld zum Eintragen
  // und Berichtigen; eine später angelegte Wohnung bekommt ihren Wert hier.
  const editingPlant = editingId !== null ? plants.find((p) => p.id === editingId) : undefined
  const valueFields = form && unitValueFields(editingPlant, units, form.unitIds)
  const periodText = (key: AssignableHeatingItem['period']): string => {
    const p = periodOfKey(rulesOf(property), key)
    return p ? periodLabel(p) : key
  }

  // Ohne Anlage legt das Fenster eine an, auch wenn die Mieter heute selbst heizen (achte Durchsicht, #991)
  const headLabel = plants.length > 0 ? '+ Heizanlage anlegen' : 'Heizung einrichten'
  const headAction = units.length > 0 || plants.length > 0
    ? <button ref={headButton} className={slot ? 'btn' : 'btn small secondary'} onClick={openNew}>{headLabel}</button>
    : undefined

  const emptyTip = plants.length === 0 && units.length > 0 && !ownHeating
  return (
    <div className={setUpJump > 0 ? 'card focus-target' : 'card'} ref={cardRef}>
      {/* Der Knopf des Reiters steht oben rechts im Seitenkopf der Stammdaten (#991, Regel „ein Ort je Aktion“); ohne
          Reiter (Seitentests) im Kartenkopf. Ohne Wohnung gibt es ihn nicht, der Satz darunter sagt warum. */}
      {/* #999: Ohne Anlage erklärt das ⓘ darunter die Angabe; der Begriff an der Überschrift wäre ein zweites Hilfezeichen. */}
      <CardHeader title={emptyTip ? 'Heizung' : <Term id="heatingSystem">Heizung</Term>} aside={slot ? undefined : headAction} />
      {slot && <TabActions slot={slot}>{headAction}</TabActions>}
      {!form && !swap && <ErrorSummary errors={errors} />}
      {/* Leerer Bestand (#346, Schritt 10, M14): Die Einrichtung fragt nach den versorgten Wohnungen. */}
      {plants.length === 0 && units.length === 0 && (
        <p className="muted">Optional. Die Heizung richten Sie ein, sobald Sie die Wohnungen angelegt haben.</p>
      )}
      {/* #721: Die Mieter heizen selbst (eigener Vertrag), und es gibt keine Anlage: Das steht hier dauerhaft, nicht nur
          in der Mitteilung nach dem Einrichten. */}
      {plants.length === 0 && units.length > 0 && ownHeating && (
        <>
          <p>{ownHeatingNote(ownHeating, someUnitUnlet(units, tenancies ?? [], localToday()), unitWords)} Mehr dazu: <Term id="co2Refund">CO₂-Erstattung</Term>.</p>
          <details className="extra-details">
            <summary>{SELF_SUPPLY_REFUND_TITLE}</summary>
            <p className="muted">{SELF_SUPPLY_REFUND}</p>
          </details>
        </>
      )}
      {emptyTip && (
        <>
          {/* #991 Schritt 3: eine Zeile und der Knopf; was die Angabe bringt, steht hinter ⓘ */}
          <p className="muted flex flex-wrap items-center gap-1">
            {HEATING_EMPTY_LINE}
            <InfoTip label="Was bringt die Angabe zur Heizung?">{HEATING_EMPTY_MORE}</InfoTip>
          </p>
        </>
      )}
      {plants.map((p) => (
        // Sichtprüfung E5: eine Liste mit allen Angaben der Anlage, darunter eine Zeile mit allen Aktionen
        <div key={p.id} className="stack heating-plant">
          <ul className="facts">{heatingSummary(p, units, plants).map((line) => <li key={line}>{line}</li>)}</ul>
          <HeatingPeriodSection
            plant={p}
            objectRules={rulesOf(property)}
            hasCalendarData={assignable.length > 0 || units.length > 0}
            onChanged={loadAll}
            notify={toast}
            actions={<>
              <button className="btn small secondary" onClick={() => openEdit(p)}>✎ Bearbeiten<span className="sr-only">{`: ${p.name}`}</span></button>
              {canSwap(p) && <button className="btn small secondary" onClick={() => openSwap(p)}>Heizung erneuert (Kessel getauscht)<span className="sr-only">{`: ${p.name}`}</span></button>}
              {p.method === 'manual' && p.supply === 'central' && p.endsOn === null && <button className="btn small secondary" onClick={() => { setError(''); setSelfFor(p) }}>Eigene Heizkostenabrechnung einrichten<span className="sr-only">{`: ${p.name}`}</span></button>}
              {/* #690: Die Erfassung der eigenen Abrechnung direkt ändern, ohne den Umweg über „Niemand“. */}
              {/* Durchsicht S3: nur, wo die eigene Abrechnung in der Heizperiode gilt, an der gearbeitet wird. */}
              {p.method === 'self' && p.supply === 'central' && p.endsOn === null && selfActive(p, heatingKeyOf(p)) && <button className="btn small secondary" onClick={() => { setError(''); setCaptureFor(p) }}>Erfassung ändern<span className="sr-only">{`: ${p.name}`}</span></button>}
            </>}
          />
        </div>
      ))}
      {form && (
        <Drawer
          // Ein anderer Datensatz im offenen Fenster ist ein neues Formular (Durchsicht S3)
          key={editingId ?? 'neu'}
          open
          // Das Fenster heißt wie der Knopf, der es öffnet (#991, S46)
          title={editingId ? 'Heizanlage bearbeiten' : headLabel.replace(/^\+ /, '')}
          onClose={close}
          onSubmit={() => void saving.run(save)}
          busy={saving.busy}
          value={form}
          errors={errors}
          remove={(() => { const p = editingId ? plants.find((x) => x.id === editingId) : undefined; return p ? { onRemove: () => void remove(p) } : undefined })()}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(save)}>{editingId ? 'Speichern' : 'Anlegen'}</button>}
        >
          {plants.length > (editingId ? 1 : 0) && (
            <label className="field">
              {editingId ? 'Name der Heizanlage' : 'Name der neuen Heizanlage'}
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="etwa „Haus B“ oder „Gastherme DG“" />
            </label>
          )}
          {!editingId && Object.keys(form.otherNames).length > 0 && (
            <>
              <p className="muted">
                Bei mehreren Heizanlagen braucht jede einen Namen und ihre Wohnungen. Die bisherige Heizanlage behält die Wohnungen, die Sie unten
                nicht für die neue anhaken.
              </p>
              {Object.entries(form.otherNames).map(([id, value]) => (
                <label key={id} className="field">
                  Name der bisherigen Heizanlage
                  <input value={value} onChange={(e) => setForm({ ...form, otherNames: { ...form.otherNames, [id]: e.target.value } })} placeholder="etwa „Zentralheizung“" />
                </label>
              ))}
            </>
          )}
          {(editingId ? plants.find((p) => p.id === editingId)?.buildingWith != null : plants.some((p) => p.endsOn === null)) && (
            <label className="field">
              {editingId ? 'Steht diese Heizanlage im selben Gebäude wie eine andere?' : 'Steht die neue Heizanlage im selben Gebäude wie eine bisherige?'}
              <select value={form.building} onChange={(e) => setForm({ ...form, building: e.target.value })}>
                {!editingId && <option value="">Bitte wählen</option>}
                {buildingOptions(plants.filter((p) => p.id !== editingId), form.otherNames, form.building).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <small className="muted">Im selben Gebäude stuft Mietfuchs die Anlagen für die CO₂-Aufteilung gemeinsam ein, über den Ausstoß aller Anlagen und die Wohnfläche aller versorgten Wohnungen (§ 5 Abs. 1 CO2KostAufG); das ist eine Auslegung.</small>
            </label>
          )}
          {editingId && form.takesOverStock !== '' && (
            <label className="field">
              {TAKES_OVER_QUESTION}
              <select value={form.takesOverStock} onChange={(e) => setForm({ ...form, takesOverStock: e.target.value === 'no' ? 'no' : 'yes' })}>
                {TAKES_OVER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <small className="muted">{TAKES_OVER_HINT}</small>
            </label>
          )}
          <label className="field">
            Womit wird geheizt?
            <select value={form.energy} onChange={(e) => setForm({ ...form, energy: e.target.value as EnergyAnswer | '' })}>
              <option value="">Bitte wählen</option>
              {energyOptions(unitWords).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <small className="muted">{HOW_TO_TELL.energy}</small>
          {/* Heizung PR 16 (#213): Contracting bei einer zentralen Anlage außer Fernwärme, und die Umstellung. */}
          {asksContracting(form.energy) && (
            <label className="field">
              <span>
                <input type="checkbox" checked={form.contracting} onChange={(e) => setForm({ ...form, contracting: e.target.checked })} />
                {' '}{CONTRACTING_LABEL}
              </span>
            </label>
          )}
          {asksSwitch(form) && (
            <HeatDeliveryFields values={form} onChange={(v) => setForm({ ...form, ...v })} />
          )}
          {form.energy === 'perUnit' ? (
            <>
              <label className="field">
                {perUnitContractQuestion(unitWords)}
                <select value={form.contract} onChange={(e) => setForm({ ...form, contract: e.target.value as PerUnitContract })}>
                  <option value="">Bitte wählen</option>
                  {CONTRACT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              {form.contract === 'tenant' && unitChoice}
              {form.contract === 'landlord' && (
                <>
                  <label className="field">
                    Womit heizen die Etagenheizungen?
                    <select value={form.perUnitEnergy} onChange={(e) => setForm({ ...form, perUnitEnergy: e.target.value as HeatingEnergy | '' })}>
                      <option value="">Bitte wählen</option>
                      {PER_UNIT_ENERGY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  <label className="checkline">
                    <input type="checkbox" checked={form.ownMeters} onChange={(e) => setForm({ ...form, ownMeters: e.target.checked })} />
                    Jede dieser Wohnungen hat einen eigenen Gaszähler mit eigener Rechnung
                  </label>
                  <p className="muted">
                    Ordnen Sie die Rechnung jeder Wohnung auf der Seite Kosten direkt dieser Wohnung zu, mit der Kostenart „Heizung und
                    Warmwasser“, und tragen Sie die Rechnung auf der Seite Heizkosten mit ihrer Wohnung ein. Für die CO₂-Aufteilung zählt die
                    Wohnfläche der vermieteten Wohnungen mit eigener Heizung (§ 5 Abs. 1 Satz 2 CO2KostAufG). Für eine{' '}
                    <Term id="perUnitHeating">Etagenheizung</Term> gilt die Heizkostenverordnung nicht; ob Sie die Gaskosten umlegen dürfen, hängt an Ihrem Mietvertrag.
                  </p>
                  {unitChoice}
                </>
              )}
            </>
          ) : fuelByTenant ? (
            <>
              {/* Heizung PR 19: zentrale Heizung, Brennstoffvertrag beim Mieter; keine Anlage. */}
              <label className="field">
                {FUEL_CONTRACT_QUESTION}
                <select value={form.fuelContract} onChange={(e) => setForm({ ...form, fuelContract: FUEL_CONTRACT_OPTIONS.find((o) => o.value === e.target.value)?.value ?? 'landlord' })}>
                  {FUEL_CONTRACT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              {form.fuelContract === 'tenantAll' && unitChoice}
              <small className="muted">Mehr dazu: <Term id="co2Refund">CO₂-Erstattung</Term></small>
            </>
          ) : (
            <>
              {asksFuelContract(form, editingId) && (
                <label className="field">
                  {FUEL_CONTRACT_QUESTION}
                  <select value={form.fuelContract} onChange={(e) => setForm({ ...form, fuelContract: FUEL_CONTRACT_OPTIONS.find((o) => o.value === e.target.value)?.value ?? 'landlord' })}>
                    {FUEL_CONTRACT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
              )}
              {editFuelContractNote(form, editingId) && <small className="muted">{editFuelContractNote(form, editingId)}</small>}
              <label className="field">
                Wer erstellt Ihre Heizkostenabrechnung?
                <select value={shownWho} onChange={(e) => setForm({ ...form, who: e.target.value as WhoSettles })}>
                  <option value="">Bitte wählen</option>
                  {whoOptions(kind, form, editingId).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <small className="muted">{HOW_TO_TELL.who}</small>
              {whoHint(shownWho, kind) && <p className="muted">{whoHint(shownWho, kind)}</p>}
              {unitChoice}
              {valueFields && valueFields.length > 0 && (
    <div className="field-grid">
      {valueFields.map((f) => (
        <Field key={f.id} label={f.label} required={!units.some((u) => u.id === f.id && u.parentUnitId && !(u.areaM2 > 0))} width="s" hint={f.id === valueFields[0]?.id ? (editingPlant?.areaBasisHeat === 'volume' ? 'Den umbauten Raum, wie Sie ihn als Maßstab bestimmt oder vereinbart haben; die Grundkosten des Warmwassers gehen nach der Wohnfläche.' : 'Die beheizte Fläche; die Grundkosten des Warmwassers gehen nach der Wohnfläche.') : undefined}>
          <input inputMode="decimal" value={form.unitValues[f.id] ?? ''} onChange={(e) => setForm({ ...form, unitValues: { ...form.unitValues, [f.id]: e.target.value } })} />
        </Field>
      ))}
    </div>
              )}
              {asksRemote(form.who) && (<>
              <label className="field">
                Sind die Zähler und Heizkostenverteiler aus der Ferne ablesbar?
                <select value={form.remote} onChange={(e) => setForm({ ...form, remote: e.target.value as DevicesRemote })}>
                  {REMOTE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <small className="muted">Woran erkenne ich das? Fernablesbare Geräte liest der Messdienst per Funk ab, ohne die Wohnungen zu betreten. Im Zweifel fragen Sie Ihren Messdienst.</small>
              <label className="field">
                {`Wurden sie nach dem ${NEW_DEVICES_AFTER} eingebaut?`}
                <select value={form.installedAfter} onChange={(e) => setForm({ ...form, installedAfter: e.target.value as DevicesInstalledAfter })}>
                  {INSTALLED_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              {asksNewInstall(form) && (
                <label className="field">
                  {NEW_INSTALL_QUESTION}
                  <select value={form.newInstall} onChange={(e) => setForm({ ...form, newInstall: e.target.value as NewDevicesInstall | '' })}>
                    {NEW_INSTALL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
              )}
              {asksNewInstall(form) && (
                <small className="muted">{`Nach dem ${NEW_DEVICES_AFTER} einzeln als Ersatz oder Ergänzung in ein bestehendes System eingebaut: Die Pflicht zur Fernablesbarkeit gilt dann erst mit der Frist für ältere Geräte. Als Ganzes neu installiert: schon ab dem Einbau. Im Zweifel fragen Sie Ihren Messdienst.`}</small>
              )}
              </>)}
              {form.energy === 'heatPump' && (
                <>
                  <label className="field">
                    {`Wurde der Verbrauch der Wärmepumpe am ${NEWER_THAN} schon erfasst?`}
                    <select value={form.captured} onChange={(e) => setForm({ ...form, captured: e.target.value as CaptureAnswer })}>
                      {CAPTURE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  {form.captured === 'no' && (
                    <label className="field">
                      Seit wann wird er erfasst?
                      <input type="date" value={form.captureInstalledOn} onChange={(e) => setForm({ ...form, captureInstalledOn: e.target.value })} />
                    </label>
                  )}
                  {form.captured === 'newer' && (
                    <label className="field">
                      Einbaudatum der Wärmepumpe
                      <input type="date" value={form.heatPumpInstalledOn} onChange={(e) => setForm({ ...form, heatPumpInstalledOn: e.target.value })} />
                    </label>
                  )}
                  <label className="field">
                    Nur bei Warmmiete ohne Abrechnung: durchschnittliche Heizkosten 2022 bis 2024 (€ im Jahr)
                    <input inputMode="decimal" value={form.warmRentAverage} onChange={(e) => setForm({ ...form, warmRentAverage: e.target.value })} />
                    <small className="muted">Bei einer Bruttowarmmiete bestimmt § 12 Abs. 3 HeizkostenV, wie diese Kosten zu ermitteln sind. Mietfuchs rechnet damit in einer späteren Version; tragen Sie den Betrag ein, sobald Sie ihn kennen.</small>
                  </label>
                </>
              )}
              {/* Heizung PR 11 (Durchsicht von #240, Recht-I1/I2): Fragen an die Anlage, nicht an eine Heizperiode. */}
              {asksGeneration(form) && (
                <label className="field">
                  {GENERATION_QUESTION}
                  <select value={form.generation} onChange={(e) => setForm({ ...form, generation: HEAT_GENERATION_OPTIONS.find((o) => o.value === e.target.value)?.value ?? '' })}>
                    {HEAT_GENERATION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <small className="muted">Allein heißt: ein Kessel, eine Wärmepumpe ohne Heizstab oder Fernwärme. Mit einem weiteren Erzeuger lässt sich der Warmwasseranteil nur mit einem Gesamtwärmezähler bestimmen, nicht nach einer Formel.</small>
                </label>
              )}
              {form.energy === 'heatPump' && (
                <label className="field">
                  {MAJORITY_QUESTION}
                  <select value={form.majority} onChange={(e) => setForm({ ...form, majority: MAJORITY_OPTIONS.find((o) => o.value === e.target.value)?.value ?? '' })}>
                    {MAJORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <small className="muted">{MAJORITY_EXPLAINED}</small>
                </label>
              )}
              {!editingId && <p className="muted">{HOW_TO_TELL.after}</p>}
              {!editingId && assignable.length > 0 && (
                <div className="muted">
                  {assignable.length === 1 ? 'Diese Heizposition kommt zur Anlage' : `Diese ${assignable.length} Heizpositionen kommen zur Anlage`}; an den Beträgen ändert sich nichts:
                  <ul>{assignable.map((i) => <li key={i.id}>{periodText(i.period)}: {i.description} ({fmtEuro(i.amountCents)})</li>)}</ul>
                </div>
              )}
            </>
          )}
        </Drawer>
      )}
      {selfFor && (
        <HeatingSelfSetup
          plant={selfFor}
          units={units.filter((u) => servesUnit({ units: selfFor.units ?? null }, u) && countsForHeating(u))}
          period={heatingKeyOf(selfFor)}
          periodLabel={periodLabel(periodContaining(plantRules(selfFor, rulesOf(property)), period?.period.to ?? localToday()))}
          // Befund M6 aus #341: Nach „Später“ sagt die Mitteilung, dass bis zum Umstellen nach Umlageschlüsseln verteilt wird.
          onCancel={() => { setSelfFor(null); toast(SELF_UNTIL_SWITCH) }}
          onDone={async (p) => {
            setSelfFor(null)
            await loadAll()
            toast(setupDoneText(p.capture))
          }}
        />
      )}
      {captureFor && (
        <HeatingCaptureChange
          key={captureFor.id}
          plant={captureFor}
          period={heatingKeyOf(captureFor)}
          periodLabel={periodLabel(periodContaining(plantRules(captureFor, rulesOf(property)), period?.period.to ?? localToday()))}
          onCancel={() => setCaptureFor(null)}
          onDone={async (p, devicesMissing) => {
            setCaptureFor(null)
            await loadAll()
            toast(captureChangedText(p.capture, devicesMissing))
          }}
        />
      )}
      {swap && (
        <Drawer
          open
          title="Heizung erneuert (Kessel getauscht)"
          onClose={() => { setError(''); setSwap(null) }}
          onSubmit={() => void saving.run(saveSwap)}
          busy={saving.busy}
          // Nur, was der Vermieter eingibt; die Zähler lädt das Fenster nach dem Öffnen nach (Durchsicht S4)
          value={swap.form}
          errors={errors}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(saveSwap)}>Speichern</button>}
        >
          <p className="muted">
            Die bisherige Heizung endet am Tag vor dem Tausch; eine neue Heizanlage beginnt mit denselben Wohnungen. Lieferungen, Positionen und
            Vorrat bleiben bei der bisherigen. Ist noch Brennstoff im Tank, tragen Sie ihn als Endbestand zum letzten Betriebstag ein. Heizt die
            neue Anlage mit demselben Brennstoff aus demselben Tank, wird er ihr Anfangsbestand; sonst tragen die Mieter den{' '}
            <Term id="boilerSwap">Restbestand</Term> nicht, und er steht mit seinem Wert bei Ihnen. Bleibt der Energieträger gleich und läuft
            er über denselben Zähler, etwa Gas, brauchen Sie keinen Tausch. Stellen Sie während eines Abrechnungszeitraums auf
            Wärmelieferung durch einen Dritten (Contracting) um oder zurück, erfassen Sie das ebenfalls hier, auch beim selben Brennstoff.
          </p>
          <label className="field">
            Seit wann heizt die neue Heizung?
            <input type="date" value={swap.form.date} onChange={(e) => setSwap({ ...swap, form: { ...swap.form, date: e.target.value } })} />
          </label>
          <label className="field">
            Womit heizt die neue Heizung?
            <select value={swap.form.energy} onChange={(e) => setSwap({ ...swap, form: { ...swap.form, energy: e.target.value as HeatingEnergy | '' } })}>
              <option value="">Bitte wählen</option>
              {ENERGY_OPTIONS.flatMap((o) => (o.value === 'perUnit' ? [] : [<option key={o.value} value={o.value}>{o.label}</option>]))}
            </select>
          </label>
          {/* Heizung PR 16 (Prüfung C-M1): Die Umstellung auf Wärmelieferung oder zurück in einem offenen Zeitraum. */}
          {asksContracting(swap.form.energy) && (
            <label className="field">
              <span>
                <input type="checkbox" checked={swap.form.contracting ?? swap.plant.contracting} onChange={(e) => setSwap({ ...swap, form: contractingSwap(swap.form, e.target.checked, swap.plant) })} />
                {' '}{CONTRACTING_LABEL}
              </span>
            </label>
          )}
          {swap.form.contracting === true && asksContracting(swap.form.energy) && (
            <HeatDeliveryFields
              values={{ deliverySince: swap.form.deliverySince ?? '', previousSupply: swap.form.previousSupply ?? '', announcedOn: swap.form.announcedOn ?? '' }}
              onChange={(v) => setSwap({ ...swap, form: { ...swap.form, ...v } })}
            />
          )}
          {asksTakeOver(swap.form, swap.plant) && (
            <label className="field">
              {TAKES_OVER_QUESTION}
              <select value={swap.form.takesOverStock} onChange={(e) => setSwap({ ...swap, form: { ...swap.form, takesOverStock: e.target.value === 'no' ? 'no' : 'yes' } })}>
                {TAKES_OVER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <small className="muted">{TAKES_OVER_HINT}</small>
            </label>
          )}
          <label className="field">
            Name der neuen Heizanlage
            <input value={swap.form.name} onChange={(e) => setSwap({ ...swap, form: { ...swap.form, name: e.target.value } })} placeholder="etwa „Gastherme“" />
          </label>
          <label className="field">
            Name der bisherigen Heizanlage
            <input value={swap.form.previousName} onChange={(e) => setSwap({ ...swap, form: { ...swap.form, previousName: e.target.value } })} placeholder="etwa „Ölkessel“" />
          </label>
          {swap.meters.length > 0 && (
            <>
              <p className="muted">
                Mit diesen Ständen am letzten Tag der bisherigen Heizung grenzt Mietfuchs die Wärme beider Anlagen ab; ohne sie verteilt es die
                Heizkosten der Heizperiode nicht. Sie können sie auch später auf der Seite Zähler eintragen.
              </p>
              {swap.meters.map((m) => {
                const field = (key: string, tariff: string) => (
                  <label className="field" key={key}>
                    Stand {tariff}„{m.name}“ am letzten Tag der bisherigen Heizung{m.unit ? ` (${m.unit})` : ''}
                    <input inputMode="decimal" value={swap.form.meterValues?.[key] ?? ''} onChange={(e) => setSwap({ ...swap, form: { ...swap.form, meterValues: { ...swap.form.meterValues, [key]: e.target.value } } })} />
                  </label>
                )
                return swapBoth.has(m.id) ? <div key={m.id} className={TARIFF_PAIR}>{field(m.id, 'HT ')}{field(lowKey(m.id), 'NT ')}</div> : field(m.id, '')
              })}
              {swapBoth.size > 0 && <p className="muted">{TARIFF_CODES}</p>}
              {swap.meters.filter((m) => swapHints.has(m.id)).map((m) => <p key={m.id} className="muted">„{m.name}“: {swapHints.get(m.id)}</p>)}
            </>
          )}
        </Drawer>
      )}
    </div>
  )
}
