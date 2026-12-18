// Karte „Betriebsstrom“ auf der Seite Heizkosten (Heizung PR 15, #212): Schätzung nach Leistung und
// Heiztagen, gemessen oder selbst geschätzt, Vorschau, und Betriebsstrom samt Abzug mit einem Klick.
// #891: Die Schätzung bleibt an der Anlage gespeichert (`view.operatingPower`): Eine gebuchte Heizperiode öffnet mit
// ihren Angaben, und erneut gebucht ändert sie Betriebsstrom und Abzug (`replace`); eine neue Heizperiode übernimmt die
// Geräte der letzten Schätzung. Nach dem Buchen lädt die Seite neu und hängt die Karte mit neuem Schlüssel ein.
import Card from '../components/Card'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, errorText, fmtEuro } from '../api'
import { bookedOperatingPower, generalItemOptions, operatingPowerFormOf, operatingPowerPreview, operatingPowerRequest } from '../operatingPowerForm'
import { operatingPowerRefusal } from '../../../shared/operatingPower.ts'
import { useToast } from './feedback'
import Term from './Term'
import { useOpenWhenDiffers } from '../useDraft'
import type { CostItem, HeatingPeriodView, HeatingPlant, PeriodRules } from '../types'
import { billingEnergy } from '../../../shared/heatDelivery.ts'
import { NoticeBox } from './Notice'
import { useOptionalProperty, withProperty } from '../property'

// `rules`: der Rhythmus des Objekts, nach dem die Stromrechnungen ihren Zeitraum haben (G-K1).
export default function OperatingPowerCard({ plant, view, rules, items, onBooked }: {
  plant: Pick<HeatingPlant, 'id' | 'method' | 'energy'> & Partial<Pick<HeatingPlant, 'contracting'>>; view: Pick<HeatingPeriodView, 'period' | 'label' | 'from' | 'to' | 'closed' | 'operatingPower'>; rules: PeriodRules; items: readonly CostItem[]; onBooked: () => void
}) {
  const propertyId = useOptionalProperty()?.property?.id
  const options = useMemo(() => generalItemOptions(items, view, rules), [items, view, rules])
  // #891: vorbelegt mit der gespeicherten Schätzung bzw. den Geräten der letzten.
  const initial = useMemo(() => operatingPowerFormOf(view.operatingPower, options.map((o) => o.value).filter((v) => v !== '')), [view.operatingPower, options])
  const [form, setForm] = useState(initial)
  const addDevice = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  // Eine angefangene oder geänderte Schätzung zählt als offenes Formular (#346, 7a); das Vorbelegte nicht.
  useOpenWhenDiffers(form, initial)
  // #891: der Abzug der gebuchten Schätzung dieser Heizperiode; erneut gebucht wird er mit dem Betriebsstrom geändert.
  const bookedId = view.operatingPower?.estimate?.deductionId ?? null
  // Durchsicht von #252, G-W1: die Rückfrage des Servers bei einer zweiten Buchung; #891 mit dem Abzug einer
  // eindeutigen Buchung, die sich stattdessen ändern ließe.
  const [question, setQuestion] = useState<{ text: string; replaceable: string | null } | null>(null)
  // G2-H1: Ändert sich das Formular (etwa die Stromrechnung), gilt die Rückfrage nicht mehr.
  useEffect(() => setQuestion(null), [form])
  const toast = useToast()
  // P-W5, R2-W1, R-W2: Bei Wärmepumpe und Stromheizung gehört der Strom zur Wärmeerzeugung zu den Heizkosten,
  // aber nicht als Betriebsstrom; die Karte sagt das, nennt den Weg über das Kostenformular und rechnet nichts.
  // Heizung PR 16 (Prüfung C-M3): bei Contracting wie bei Fernwärme; den Strom des Kessels bezahlt in der Regel der Lieferant.
  const energy = billingEnergy(plant)
  const refusal = operatingPowerRefusal(energy)
  if (refusal) {
    return (
      <Card title={<Term id="operatingPower">Betriebsstrom</Term>} level={3}>
        <p>{refusal}</p>
      </Card>
    )
  }
  const preview = operatingPowerPreview(form, items)
  const service = plant.method === 'service'
  const setDevice = (i: number, key: 'label' | 'watts' | 'hours' | 'days', value: string) =>
    setForm({ ...form, devices: form.devices.map((d, k) => (k === i ? { ...d, [key]: value } : d)) })

  // `how`: neu anlegen (mit Rückfrage bei vorhandener Buchung), trotz vorhandener anlegen, oder die Buchung des
  // genannten Abzugs ändern (#891).
  async function book(how: { despiteExisting: true } | { replace: string } | null = null) {
    setBusy(true)
    try {
      const body = { ...operatingPowerRequest(form, String(view.period)), ...(how ?? {}) }
      await api(withProperty(`/api/heating-plants/${plant.id}/operating-power`, propertyId), { method: 'POST', body: JSON.stringify(body) })
      setQuestion(null)
      const changed = how !== null && 'replace' in how
      toast(service
        ? `Der Abzug beim Allgemeinstrom ist ${changed ? 'geändert' : 'angelegt'}. Melden Sie denselben Betrag Ihrem Messdienst als Betriebsstrom.`
        : changed ? 'Betriebsstrom und Abzug beim Allgemeinstrom sind geändert.' : 'Betriebsstrom und Abzug beim Allgemeinstrom sind angelegt.')
      onBooked()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.data.question === 'despiteExisting' && how === null) {
        setQuestion({ text: e.message, replaceable: typeof e.data.replaceable === 'string' ? e.data.replaceable : null })
      } else toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const what = service ? 'Abzug' : 'Betriebsstrom und Abzug'
  // Durchsicht S3: Die gebuchte Schätzung selbst (Abzug und sein Betriebsstrom) ist keine Warnung wert; gewarnt wird nur
  // vor dem, was darüber hinaus gebucht ist.
  const ownBooking = new Set(bookedId === null ? [] : [bookedId, ...items.filter((c) => c.id === bookedId).flatMap((c) => (c.operatingPowerItemId ? [c.operatingPowerItemId] : []))])
  const booked = bookedOperatingPower(items, plant.id, { period: String(view.period), from: view.from, to: view.to }, rules).filter((c) => !ownBooking.has(c.id))
  // Der Knopf zum Ändern; der Hinweis nennt ihn wörtlich. Durchsicht S2: gesperrt mit Grund, wenn eine Position der
  // Buchung in einer abgeschlossenen Abrechnung steht.
  const changeLabel = preview.ok ? `${what} auf ${fmtEuro(preview.cents)} ändern` : `${what} ändern`
  const locked = view.operatingPower?.locked ?? null
  return (
    <Card title={<Term id="operatingPower">Betriebsstrom</Term>} level={3}>
      {/* P-K1: Rechtsaussage mit Norm; P-K5: selbst tragen ist zulässig. */}
      {/* R-K5 (Durchsicht von #252): Fernwärme hat keinen Brenner; die Hausanlage steht in § 7 Abs. 4, § 8 Abs. 4. */}
      <p>
        {plant.contracting === true
          ? 'Den Strom für Brenner und Kessel bezahlt bei Contracting in der Regel der Lieferant; er steckt dann im Wärmepreis. Läuft der Strom für Umwälzpumpen und Regelung der Hausanlage über den Stromzähler des Hauses, gehört er zu den Heiz- und Warmwasserkosten oder Sie tragen ihn selbst; im Allgemeinstrom darf er nicht stehen und ist dort abzuziehen (§ 7 Abs. 4, § 8 Abs. 4 HeizkostenV; vgl. BGH, Urteil vom 03.06.2016, V ZR 166/15).'
          : energy === 'districtHeating'
          ? 'Läuft der Strom für Umwälzpumpen und Regelung der Hausanlage, also der Heizung hinter dem Fernwärmeanschluss, über den Stromzähler des Hauses, gehört er zu den Heiz- und Warmwasserkosten oder Sie tragen ihn selbst; im Allgemeinstrom darf er nicht stehen und ist dort abzuziehen (§ 7 Abs. 2 und 4, § 8 Abs. 2 und 4 HeizkostenV; vgl. BGH, Urteil vom 03.06.2016, V ZR 166/15).'
          : 'Läuft der Strom für Brenner, Umwälzpumpe und Regelung über den Stromzähler des Hauses, gehört er zu den Heiz- und Warmwasserkosten oder Sie tragen ihn selbst; im Allgemeinstrom darf er nicht stehen und ist dort abzuziehen (§ 7 Abs. 2, § 8 Abs. 2 HeizkostenV; BGH, Urteil vom 03.06.2016, V ZR 166/15).'}
        {service
          ? ' Mietfuchs rechnet den Anteil an der Stromrechnung und legt den Abzug an; denselben Betrag melden Sie Ihrem Messdienst als Betriebsstrom.'
          : ' Mietfuchs rechnet den Anteil an der Stromrechnung und legt beide Positionen an.'}
      </p>
      {/* P-W1 */}
      <NoticeBox level="hint" action={<>
        Mietfuchs speichert Ihre Angaben als Grundlage der Schätzung an {service ? 'der Position' : 'beiden Positionen'}. Bewahren Sie Typenschilder und Rechnungen auf: Bestreitet ein Mieter
        den Betrag, müssen Sie die Grundlagen Ihrer Schätzung darlegen (BGH, Versäumnisurteil vom 20.02.2008, VIII ZR 27/07, Leitsatz c).
      </>} />
      {booked.length > 0 && (
        <NoticeBox level="warning" title="Schon gebucht in dieser Heizperiode">
          <ul>{booked.map((c) => <li key={c.id}>{c.description} · {fmtEuro(c.amountCents)}</li>)}</ul>
        </NoticeBox>
      )}
      {/* #891: Woher die Angaben kommen; geändert wird die vorhandene Buchung, nicht eine zweite angelegt. */}
      {bookedId !== null ? (
        locked !== null ? (
          <NoticeBox level="warning" action={locked} />
        ) : (
          <NoticeBox level="hint" action={`Diese Heizperiode ist mit dieser Schätzung gebucht. Ändern Sie die Angaben und klicken Sie auf „${changeLabel}“; Mietfuchs ändert dann ${service ? 'den Abzug' : 'Betriebsstrom und Abzug'}, statt ${service ? 'ihn' : 'sie'} ein zweites Mal anzulegen.`} />
        )
      ) : !view.operatingPower?.estimate && (view.operatingPower?.devices.length ?? 0) > 0 && (
        <NoticeBox level="hint" action="Die Geräte aus Ihrer letzten Schätzung sind eingetragen. Prüfen Sie sie und tragen Sie die Heiztage dieser Heizperiode ein." />
      )}
      <label className="field">
        <span>Stromrechnung des Hauses</span>
        <select value={form.generalItemId} disabled={view.closed} onChange={(e) => setForm({ ...form, generalItemId: e.target.value })}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {form.mode !== 'own' && (
        <label className="field"><span>kWh laut Stromrechnung</span><input inputMode="decimal" value={form.billKwh} disabled={view.closed} onChange={(e) => setForm({ ...form, billKwh: e.target.value })} /></label>
      )}
      {/* UI-Durchsicht N8: je Möglichkeit eine Zeile statt dreier Optionsfelder in einer gedrängten Zeile (#346 Schritt 7). */}
      <fieldset className="grid gap-2">
        <legend className="field-legend">Wie bestimmen Sie den Betriebsstrom?</legend>
        <label className="checkline"><input type="radio" name={`op-mode-${plant.id}-${view.period}`} checked={form.mode === 'estimate'} disabled={view.closed} onChange={() => setForm({ ...form, mode: 'estimate' })} /> geschätzt nach Leistung und Heiztagen</label>
        <label className="checkline"><input type="radio" name={`op-mode-${plant.id}-${view.period}`} checked={form.mode === 'measured'} disabled={view.closed} onChange={() => setForm({ ...form, mode: 'measured' })} /> gemessen mit Zwischenzähler</label>
        {/* P-W2: dritter Weg, ohne vorgegebenen Prozentsatz. */}
        <label className="checkline"><input type="radio" name={`op-mode-${plant.id}-${view.period}`} checked={form.mode === 'own'} disabled={view.closed} onChange={() => setForm({ ...form, mode: 'own' })} /> Betrag selbst geschätzt</label>
      </fieldset>
      {form.mode === 'estimate' && (
        <>
          {form.devices.map((d, i) => (
            <div key={i} className="row">
              <label className="field"><span>Gerät</span><input value={d.label} disabled={view.closed} onChange={(e) => setDevice(i, 'label', e.target.value)} /></label>
              <label className="field"><span>Leistung (W)</span><input inputMode="decimal" value={d.watts} disabled={view.closed} onChange={(e) => setDevice(i, 'watts', e.target.value)} /></label>
              <label className="field"><span>Stunden je Tag</span><input inputMode="decimal" value={d.hours} disabled={view.closed} onChange={(e) => setDevice(i, 'hours', e.target.value)} /></label>
              {/* P-K8: eigene Tage je Gerät, leer heißt die Heiztage. */}
              <label className="field"><span>Tage (leer: Heiztage)</span><input inputMode="numeric" value={d.days} disabled={view.closed} onChange={(e) => setDevice(i, 'days', e.target.value)} /></label>
              {/* #891: Eine Zeile ohne Rückfrage entfernen (nichts gespeichert); die einzige bleibt, die Karte braucht ein Gerät. */}
              {form.devices.length > 1 && (
                <button type="button" className="icon-btn danger" disabled={view.closed} aria-label={`Gerät ${d.label.trim() || i + 1} entfernen`}
                  onClick={() => { setForm({ ...form, devices: form.devices.filter((_, k) => k !== i) }); addDevice.current?.focus() }}>🗑</button>
              )}
            </div>
          ))}
          {/* Durchsicht #891: Nach dem Entfernen verschwindet der Knopf; der Fokus geht hierher statt auf die Seite. */}
          <button ref={addDevice} type="button" className="btn small secondary field-add" disabled={view.closed} onClick={() => setForm({ ...form, devices: [...form.devices, { label: '', watts: '', hours: '', days: '' }] })}>+ weiteres Gerät</button>
          <label className="field"><span>Heiztage</span><input inputMode="numeric" value={form.heatingDays} disabled={view.closed} onChange={(e) => setForm({ ...form, heatingDays: e.target.value })} /></label>
          <NoticeBox level="hint" action={<>
            Die Leistung steht auf dem Typenschild. Die Umwälzpumpe der Heizung läuft nur in der Heizzeit; eine Pumpe für das Warmwasser läuft auch im Sommer.
            Tragen Sie dann bei diesem Gerät eigene Tage ein. Wurde der Kessel im Jahr getauscht, legen Sie den Betriebsstrom zweimal an, je mit den Tagen des
            alten und des neuen Kessels, oder nehmen Sie den Zwischenzähler.
          </>} />
        </>
      )}
      {form.mode === 'measured' && (
        <label className="field"><span>gemessene kWh</span><input inputMode="decimal" value={form.measuredKwh} disabled={view.closed} onChange={(e) => setForm({ ...form, measuredKwh: e.target.value })} /></label>
      )}
      {form.mode === 'own' && (
        <>
          <label className="field"><span>geschätzter Betrag (€)</span><input inputMode="decimal" value={form.ownAmount} disabled={view.closed} onChange={(e) => setForm({ ...form, ownAmount: e.target.value })} /></label>
          <label className="field"><span>Grundlage der Schätzung</span><textarea rows={3} value={form.basis} disabled={view.closed} onChange={(e) => setForm({ ...form, basis: e.target.value })} /></label>
          <NoticeBox level="hint" action={<>
            Für Wohnungseigentümer lässt der Bundesgerichtshof als Schätzgrundlage auch einen Bruchteil der Brennstoffkosten zu (BGH, Urteil vom 03.06.2016, V ZR 166/15, Rn. 14);
            dass das auch für Sie als Vermieter gilt, ist eine Auslegung von Mietfuchs. Gemeint sind die Brennstoffkosten, nicht der Allgemeinstrom. Mietfuchs gibt keinen
            Prozentsatz vor; nennen Sie, wie Sie geschätzt haben.
          </>} />
        </>
      )}
      {preview.ok ? (
        <ul className="calc-steps">{preview.lines.map((l) => <li key={l}>{l}</li>)}</ul>
      ) : (
        <NoticeBox level="hint" action={preview.text} />
      )}
      {question && (
        <NoticeBox level="warning">
          <p>{question.text}</p>
          <div className="row">
            {/* #891: eine eindeutige vorhandene Buchung ändern statt eine zweite anzulegen. */}
            {question.replaceable !== null && (
              <button type="button" className="btn" disabled={busy} onClick={() => { const replace = question.replaceable; if (replace !== null) void book({ replace }) }}>Vorhandene Buchung ändern</button>
            )}
            <button type="button" className={question.replaceable !== null ? 'btn secondary' : 'btn'} disabled={busy} onClick={() => void book({ despiteExisting: true })}>Trotzdem anlegen</button>
          </div>
        </NoticeBox>
      )}
      {bookedId !== null ? (
        <div className="row">
          <button type="button" className="btn" disabled={view.closed || locked !== null || busy || !preview.ok} onClick={() => void book({ replace: bookedId })}>
            {changeLabel}
          </button>
          {/* Ein weiterer Betriebsstrom derselben Heizperiode, etwa nach einem Kesseltausch: wie bisher mit Rückfrage. */}
          {!view.closed && (
            <button type="button" className="btn secondary" disabled={busy || !preview.ok} onClick={() => void book()}>Als weitere Buchung anlegen (etwa nach einem Kesseltausch)</button>
          )}
        </div>
      ) : (
        <button type="button" className="btn" disabled={view.closed || busy || !preview.ok} onClick={() => void book()}>
          {preview.ok ? `${fmtEuro(preview.cents)} als ${what} anlegen` : `${what} anlegen`}
        </button>
      )}
    </Card>
  )
}
