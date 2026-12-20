// Das Anschreiben bearbeiten (#415): ein Feld je Baustein, die Platzhalter als anklickbare Chips, eine
// Vorschau mit den Werten des Mieters (bei der Vorlage mit Beispielwerten) und „Auf Vorgabe zurücksetzen“
// je Baustein. Dieselbe Oberfläche für die drei Ebenen: Vorlage der Installation (Einstellungen),
// abweichend je Objekt und einmalig je Mieter (Abrechnung).
import { useEffect, useRef, useState } from 'react'
import type { LetterAdjustmentMode, LetterBlock, LetterField, LetterTexts } from '../types'
import { ADJUSTMENT_MODES, adjustmentHint, afterNextPeriodHint, endsBeforeHint, exceedsOnePage, fieldsFor, LETTER_BLOCKS, movedOutTexts, OFFSET_BENEFITS_CONFIRMATION, OFFSET_BENEFITS_EXCLUDED, printFieldValues, sameAmountHint, splitSentence, withLaterFields } from '../../../shared/letter.ts'
import { EPC_PURPOSE_MAX, epcText } from '../../../shared/epcQr.ts'
import { secondPrepaymentLabel } from '../../../shared/heatingModel.ts'
import MonthField from './MonthField'
import { monthLabel } from '../monthText'
import { localToday } from '../periodForm'
import { errorText, fmtEuro } from '../api'
import Drawer from './Drawer'
import Field from './Field'
import { useFormError } from './ErrorSummary'
import { NoticeBox } from './Notice'
import { useSaving } from '../useSaving'
import {
  adjustFromHint, CREDIT_MOVED_OUT_HINT, OFFSET_HINT, OFFSET_NOTHING_OPEN, OFFSET_PREVIEW, offsetPreviewValues, offsetShown, creditMovedOutHint, customCentsOf, customHeatingCentsOf, monthlessAdjustTexts, splitlessAdjustTexts, draftNewCents, insertField, letterProblems, ownOf, previewOf, salutationHint, setText, shownText, textChanges,
  type LetterDraft, type LetterFieldKey, type LetterLevel,
} from '../letterForm'
import { adjustRulesBody, adjustRulesDraftOf, adjustRulesProblems, directionOptions, stepOptions, type DirectionChoice } from '../adjustRulesForm'
import type { AdjustRules, AdjustRulesLayer, LetterDates, LetterDatesLayer } from '../../../shared/types.ts'
import { adjustFromHintText, DATES_WITHOUT_PLACEHOLDER, datesWithoutPlaceholder, draftDays, letterDatesBody, letterDatesDraftOf, letterDatesProblems, monthOptions, NEXT_MONTH_HINT, nextMonthChosen, shortPayDayHint, type AdjustFromRule } from '../letterDatesForm'

export type LetterSave = {
  texts: Partial<Record<LetterBlock, string | null>>
  // nur, wenn sie sich geändert hat; `null` nimmt die eigene Wahl des Mieters weg (Durchsicht K6)
  adjust?: { mode: LetterAdjustmentMode, cents: number | null, from?: string | null, heatingCents?: number } | null
  // Teil 2: „Anschreiben mitdrucken“, nur wenn es sich geändert hat; am Objekt heißt `null` „wie die Vorgabe“.
  printLetter?: boolean | null
  // #947: die Vorgaben der Anpassung dieser Ebene, nur wenn sie sich geändert haben; `null` je Angabe heißt „Ebene darüber“.
  rules?: AdjustRulesLayer
  // #1038: die Termine dieser Ebene, nur wenn sie sich geändert haben; `null` je Angabe heißt „Ebene darüber“.
  dates?: LetterDatesLayer
  // #1013: die Aufrechnung mit offener Grundmiete, nur wenn sie sich geändert hat
  offset?: boolean
}

type Props = {
  open: boolean
  level: LetterLevel
  title: string
  intro: string
  base: Record<LetterBlock, string> // was ohne eigenen Text dieser Ebene gilt
  own: LetterTexts
  values: Partial<Record<LetterField, string>>
  // Installation: die Vorgabe der Anpassung; Mieter: seine Wahl und der Vorschlag von Mietfuchs
  // `own`: Der Mieter hat eine eigene Wahl gespeichert; `defaultMode`: die Vorgabe, die sonst gilt.
  // `from`: der eigene Monat des Mieters (#317, `null` = Vorgabe), `defaultFrom`: der Monat der Vorgabe.
  // `currentAt`: die Vorauszahlung, die in einem Monat laut Staffel ohnehin gilt; bei gleichem Betrag kündigt der Brief nichts an.
  // `beforeAt` (#762): das „bisher“ des Briefs zu einem Monat der Anpassung und dem neuen Betrag samt Teil
  // (`prepaymentBeforeAt`), für Vorschau und Satz zu den Teilen; `differs: false` heißt, der Brief kündigt nichts an.
  // `end` (#762): das Ende des Mietverhältnisses; endet es vor dem Monat, kündigt der Brief nichts an (`endsBeforeHint`).
  // `nextPeriodTo` (#1050): das Ende des folgenden Abrechnungszeitraums; ein Monat dahinter bekommt einen Hinweis.
  adjust?: { mode: LetterAdjustmentMode, cents: number | null, suggestedCents?: number, own?: boolean, defaultMode?: LetterAdjustmentMode, from?: string | null, defaultFrom?: string, currentAt?: (month: string) => number | null, periodTo?: string, beforeAt?: (month: string, target: { cents: number, heatingCents: number | null } | null) => { cents: number, heatingCents: number, differs: boolean } | null, end?: string | null, split?: SplitInfo, withheld?: string | null, fromRule?: AdjustFromRule, nextPeriodTo?: string }
  // Mieter: welche Bausteine sein Anschreiben zeigt; die übrigen tragen „erscheint hier nicht“
  shown?: readonly LetterBlock[]
  // Teil 2: „Anschreiben mitdrucken“. Installation: ja oder nein (`base` fehlt); Objekt: wie die Vorgabe (`null`,
  // `base` ist die Vorgabe der Einstellungen), ja oder nein. Fehlt es, fragt das Fenster nicht (Mieter).
  printLetter?: { value: boolean | null, base?: boolean }
  // #947: Vorgaben der Anpassung (alle Objekte, Objekt): was diese Ebene festlegt (`own`) und was ohne sie gilt (`inherited`:
  // bei allen Objekten die Vorgaben von Mietfuchs, am Objekt die Vorlage aller Objekte). Fehlt es, fragt das Fenster nicht.
  rules?: { own: AdjustRulesLayer, inherited: AdjustRules }
  // #1038: Termine der Vorlage (alle Objekte, Objekt): was diese Ebene festlegt und was ohne sie gilt. Fehlt es, fragt
  // das Fenster nicht.
  dates?: { own: LetterDatesLayer, inherited: LetterDates }
  // #691: Das Mietverhältnis ist beendet; ein eigener Text des Mieters zum Guthaben druckt dann als „Guthaben nach dem
  // Auszug“ (`movedOutTexts`, dieselbe Regel wie der Brief)
  ended?: boolean
  // #316 (Durchsicht von S1-6b, K4): die Platzhalter der Umsatzsteuer nur, wo es Umsatzsteuer gibt (`letterVatFieldsFor`,
  // `installationVatFields` in shared/letter.ts); ohne Angabe nicht.
  vatFields?: boolean
  // #1013: Mieter mit Guthaben im Anschreiben des Objekts: die gespeicherte Wahl der Aufrechnung (`chosen`) und ob der Brief
  // heute aufrechnet (`active`, Grundmiete offen). Fehlt es, fragt das Fenster nicht.
  offset?: { chosen: boolean, active: boolean, stale?: string }
  // Druck (#415): die Mieter ohne eingetragene Anrede (`names`) von allen, für die das Fenster gilt (`total`); dazu, wo man sie
  // einträgt (`fix`, beim Mieter)
  salutations?: { names: string[], total: number, fix?: { label: string, onClick: () => void } | null }
  onClose: () => void
  onSave: (save: LetterSave) => Promise<void>
}

// #704: Führt das Mietverhältnis zwei Staffeln (Heizung und übrige Nebenkosten) und gilt der neue Betrag beiden? `at` sagt es
// je Monat der Anpassung, mit den bisherigen Beträgen für den Satz; `suggestedHeatingCents` ist der Teil des Vorschlags,
// `heatingCents` der gespeicherte eigene Teil.
export type SplitInfo = {
  suggestedHeatingCents: number | null
  heatingCents: number | null
  // #712: Die zweite Vorauszahlung deckt laut Aufstellung auch Wasser/Abwasser; Feld, Satz und Meldungen nennen sie dann so.
  coversWater?: boolean
  at: (month: string) => { beforeCents: number; unchangedCents: number | null; totalBeforeCents: number | null } | null
}

const centsText = (cents: number | null): string => (cents === null ? '' : (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }))

const PRINT_CHOICES = [{ id: 'inherit', value: null }, { id: 'yes', value: true }, { id: 'no', value: false }] as const

export default function LetterDrawer({ open, level, title, intro, base, own, values, adjust, shown, printLetter, rules, dates, salutations, ended = false, vatFields = false, offset, onClose, onSave }: Props) {
  const rulesLevel = level === 'property' ? 'property' : 'installation'
  const initial = (): LetterDraft => ({ own: ownOf(own), adjust: adjust?.mode ?? 'none', adjustOwn: adjust?.own ?? true, customCents: centsText(adjust?.cents ?? null), customHeatingCents: centsText(adjust?.split?.heatingCents ?? null), adjustFrom: adjust?.from ?? null, printLetter: printLetter?.value ?? null, ...(offset ? { offset: offset.chosen, offsetConfirmed: offset.chosen } : {}), ...(rules ? { rules: adjustRulesDraftOf(rules.own, rulesLevel) } : {}), ...(dates ? { dates: letterDatesDraftOf(dates.own, rulesLevel) } : {}) })
  const [draft, setDraft] = useState<LetterDraft>(initial)
  // Beim Öffnen der gespeicherte Stand; ein offenes Fenster behält seine Eingaben.
  useEffect(() => { if (open) setDraft(initial()) }, [open])
  const errors = useFormError<LetterFieldKey>()
  const { busy, run } = useSaving()
  const refs = useRef<Partial<Record<LetterBlock, HTMLTextAreaElement | null>>>({})
  const modes = level === 'installation' ? ADJUSTMENT_MODES.filter((m) => m.id !== 'custom') : ADJUSTMENT_MODES
  const suggested = adjust?.suggestedCents ?? 0
  const customCents = customCentsOf(draft)
  const hint = level === 'tenancy' && draft.adjust === 'custom' ? adjustmentHint('custom', customCents, suggested) : null
  // Die Vorschau nimmt den neuen Betrag aus dem Entwurf (Durchsicht S4); die Vorlagen zeigen Beispielwerte.
  // #317: der Monat der Anpassung, wie der Entwurf ihn nennt
  const shownFrom = draft.adjustFrom ?? adjust?.defaultFrom ?? ''
  const fromHint = level === 'tenancy' && draft.adjust !== 'none' ? adjustFromHint(shownFrom, localToday()) : null
  const draftCents = draft.adjust === 'custom' ? customCents : draft.adjust === 'suggestion' && suggested > 0 ? suggested : null
  const lacksMonth = monthlessAdjustTexts(draft, base, level).length > 0
  // #704: zwei Staffeln im Monat der Anpassung; dann gehört zum eigenen Betrag sein Teil für Heizung und Warmwasser.
  const splitNow = level === 'tenancy' && adjust?.split && draft.adjust !== 'none' ? adjust.split.at(/^\d{4}-\d{2}$/.test(shownFrom) ? shownFrom : adjust.defaultFrom ?? '') : null
  const heatingPart = !splitNow ? null : draft.adjust === 'custom' ? customHeatingCentsOf(draft) : adjust?.split?.suggestedHeatingCents ?? null
  const secondPart = secondPrepaymentLabel(adjust?.split?.coversWater)
  const lacksSplit = !!splitNow && splitlessAdjustTexts(draft, base, level).length > 0
  // #762: das „bisher“ zum Betrag des Entwurfs, wie der Brief es nennt (`prepaymentBeforeAt`)
  const namesParts = !!splitNow && !lacksSplit && heatingPart !== null && draftCents !== null && heatingPart <= draftCents
  const beforeNow = level === 'tenancy' && adjust?.beforeAt && /^\d{4}-\d{2}$/.test(shownFrom)
    ? adjust.beforeAt(shownFrom, draftCents === null ? null : { cents: draftCents, heatingCents: namesParts ? heatingPart : null }) : null
  const splitText = splitNow && draftCents !== null && heatingPart !== null && heatingPart <= draftCents
    ? splitSentence(draftCents, heatingPart, beforeNow?.cents ?? splitNow.totalBeforeCents, beforeNow?.heatingCents ?? splitNow.beforeCents, adjust?.split?.coversWater === true) : ''
  // Gleiche Summe mit anderen Teilen ist eine Anpassung (wie `buildLetter`); nennt der Text die Teile nicht, zählt nur die Summe.
  const partsDiffer = !!splitNow && !lacksSplit && heatingPart !== null && heatingPart !== splitNow.unchangedCents
  // #762: Endet das Mietverhältnis vor dem Monat, kündigt der Brief nichts an; dann gilt auch „ohnehin“ nicht.
  // Nur mit gewähltem Betrag: Ohne Vorschlag (nach einem Auszug im Zeitraum) gibt es nichts, was übergangen würde (K1).
  const endsHint = level === 'tenancy' && draft.adjust !== 'none' && draftCents !== null ? endsBeforeHint(adjust?.end, /^\d{4}-\d{2}$/.test(shownFrom) ? shownFrom : null, adjust?.periodTo ?? '') : null
  // #762, Durchsicht M1: Gilt der Betrag bis zum Ende des Zeitraums durchgehend (`differs: false`), kündigt der Brief ebenso nichts an.
  const steady = beforeNow?.differs === false
  const sameHint = level === 'tenancy' && !endsHint && adjust?.currentAt && /^\d{4}-\d{2}$/.test(shownFrom) && (steady || !partsDiffer) ? sameAmountHint(draftCents, steady ? draftCents : adjust.currentAt(shownFrom), shownFrom) : null
  // #1050: „Ab Monat“ hinter dem Ende des folgenden Abrechnungszeitraums; nur, wenn der Brief etwas ankündigt (Durchsicht,
  // Befund 4: nicht neben „endet vorher“, „ohnehin“ oder ohne Betrag), wie der Plan nur offene Zeilen nennt.
  const afterNextHint = level === 'tenancy' && draft.adjust !== 'none' && draftCents !== null && !endsHint && !sameHint
    ? afterNextPeriodHint(/^\d{4}-\d{2}$/.test(shownFrom) ? shownFrom : null, adjust?.nextPeriodTo) : null
  // #1038, Durchsicht: die Tage, die erst der Druck kennt, als Beispiel ab heute mit den Tagen des Entwurfs (Vorlage, Objekt)
  // (beim Mieter setzt die Seite sie schon in `values`); sonst stünden {Zahlungstag}, {Erstattungstag} und {Einzugstag} nackt in der Vorschau.
  const deadlineDays = Number(values.Zahlungsfrist) || null
  const daysNow = dates && draft.dates ? draftDays(draft.dates, dates.inherited) : { creditDays: null, debitDays: null }
  const printValues = printFieldValues(localToday(), { deadlineDays, ...(daysNow.creditDays !== null ? { creditDays: daysNow.creditDays } : {}), ...(daysNow.debitDays !== null ? { debitDays: daysNow.debitDays } : {}) })
  const datesUnused = dates && draft.dates ? datesWithoutPlaceholder(daysNow, { credit: shownText(draft, base, 'credit'), creditMovedOut: shownText(draft, base, 'creditMovedOut'), backPaymentDebit: shownText(draft, base, 'backPaymentDebit') }) : []
  const shortPay = shortPayDayHint(deadlineDays, shownText(draft, base, 'backPayment'))
  // #903, #897: `{BankverbindungMieter}` und `{Kaution}` stehen in den Werten nur, wo sie vom Druck ohne Angabe abweichen
  // (`withLaterFields`); sonst stünde der Platzhalter nackt in der Vorschau.
  const previewValues = level === 'tenancy' ? { ...printValues, ...withLaterFields(values), ...(beforeNow === null ? {} : { VorauszahlungBisher: fmtEuro(beforeNow.cents) }), VorauszahlungNeu: draftNewCents(draft, suggested), AnpassungAb: /^\d{4}-\d{2}$/.test(shownFrom) ? monthLabel(shownFrom) : '', Aufteilung: endsHint ? '' : splitText, ...offsetPreviewValues(draft.offset === true, offset?.active === true && offset.chosen) }
    // Werte einer vor #704 abgeschlossenen Abrechnung kennen „Aufteilung“ nicht; der Platzhalter stünde sonst nackt in der Vorschau.
    : { ...withLaterFields(values), ...printValues }
  // #624: Der Verwendungszweck ist kein Absatz des Briefs, er steht nur im QR-Code.
  // #1013: die Bausteine mit der Wahl der Aufrechnung im Entwurf
  const shownNow = shown && offset ? offsetShown(shown, offset, draft.offset === true, ended) : shown
  const longLetter = exceedsOnePage(LETTER_BLOCKS
    .filter((b) => b.id !== 'paymentPurpose')
    // Ohne Mieter je Ergebnis ein Satz: das Guthaben, ohne die Fassung nach dem Auszug (#691), die nie daneben steht
    .filter((b) => (shownNow ? shownNow.includes(b.id) : !['creditMovedOut', 'creditOffset', 'backPayment', 'backPaymentDebit', 'balanced', 'adjustSuggestion', 'adjustCustom', 'attachments'].includes(b.id)))
    .map((b) => previewOf(shownText(draft, base, b.id), previewValues)))

  function save() {
    void run(async () => {
      const problems = [...letterProblems(draft, base, level, { split: !!splitNow, coversWater: adjust?.split?.coversWater === true }), ...(draft.rules ? adjustRulesProblems(draft.rules) : []), ...(draft.dates ? letterDatesProblems(draft.dates, rulesLevel) : [])]
      if (problems.length > 0) {
        errors.report(problems)
        return
      }
      const cents = draft.adjust === 'custom' ? customCents : null
      const heatingCents = draft.adjust === 'custom' && splitNow ? customHeatingCentsOf(draft) : null
      const savedOwn = adjust?.own ?? true
      const from = draft.adjust === 'none' ? null : draft.adjustFrom ?? null
      const adjustChanged = adjust !== undefined && (draft.adjustOwn
        ? !savedOwn || draft.adjust !== adjust.mode || (draft.adjust === 'custom' && (cents !== adjust.cents || heatingCents !== (adjust.split?.heatingCents ?? null))) || from !== (adjust.from ?? null)
        : savedOwn)
      const adjustSave = draft.adjustOwn ? { mode: draft.adjust, cents, from, ...(heatingCents === null ? {} : { heatingCents }) } : null
      const printChanged = printLetter !== undefined && (draft.printLetter ?? null) !== printLetter.value
      // #947: verglichen wird der Rumpf, also was gespeichert würde, mit dem des gespeicherten Stands
      const rulesSave = rules && draft.rules ? adjustRulesBody(draft.rules) : null
      const offsetChanged = offset !== undefined && (draft.offset === true) !== offset.chosen
      const rulesChanged = rules !== undefined && rulesSave !== null && JSON.stringify(rulesSave) !== JSON.stringify(adjustRulesBody(adjustRulesDraftOf(rules.own, rulesLevel)))
      const datesSave = dates && draft.dates ? letterDatesBody(draft.dates, rulesLevel) : null
      const datesChanged = dates !== undefined && datesSave !== null && JSON.stringify(datesSave) !== JSON.stringify(letterDatesBody(letterDatesDraftOf(dates.own, rulesLevel), rulesLevel))
      try {
        await onSave({ texts: textChanges(ownOf(own), draft.own), ...(adjustChanged ? { adjust: adjustSave } : {}), ...(printChanged ? { printLetter: draft.printLetter ?? null } : {}), ...(offsetChanged ? { offset: draft.offset === true } : {}), ...(rulesChanged && rulesSave ? { rules: rulesSave } : {}), ...(datesChanged && datesSave ? { dates: datesSave } : {}) })
      } catch (e) {
        errors.set(`Nicht gespeichert: ${errorText(e)}`)
      }
    })
  }

  function insert(block: LetterBlock, field: LetterField) {
    const el = refs.current[block]
    const text = shownText(draft, base, block)
    const at = el ? { start: el.selectionStart, end: el.selectionEnd } : { start: text.length, end: text.length }
    const next = insertField(text, at.start, at.end, field)
    setDraft((d) => setText(d, base, block, next.text))
    errors.clearField(block)
    requestAnimationFrame(() => {
      const node = refs.current[block]
      if (!node) return
      node.focus()
      node.setSelectionRange(next.caret, next.caret)
    })
  }

  return (
    <Drawer
      open={open}
      title={title}
      width={720}
      onClose={onClose}
      onSubmit={save}
      value={draft}
      busy={busy}
      errors={errors}
      hint="Strg+S speichert · Esc schließt"
      actions={<button className="btn" onClick={save} disabled={busy}>Speichern</button>}
    >
      <p className="muted">{intro}</p>
      {longLetter && <NoticeBox level="warning" title="Anschreiben länger als eine Seite" action="Mit diesen Texten wird das Anschreiben voraussichtlich länger als eine Seite und druckt auf der nächsten weiter. Soll es auf eine Seite passen, kürzen Sie die Texte." />}
      {printLetter && printLetter.base === undefined && (
        <div className="letter-edit">
          <label className="checkline">
            <input type="checkbox" checked={draft.printLetter !== false} onChange={(e) => setDraft((d) => ({ ...d, printLetter: e.target.checked }))} />{' '}
            Anschreiben mitdrucken
          </label>
          <p className="muted text-s m-0">Ohne Anschreiben beginnt die Aufstellung mit Anschrift, Datum und Betreff; Ergebnis, Anpassung und Belegeinsicht stehen dann unter der Tabelle. Ein Objekt kann abweichen, beim Drucken lässt es sich umschalten.</p>
        </div>
      )}
      {printLetter && printLetter.base !== undefined && (
        <Field label="Anschreiben mitdrucken" width="m" hint="Beim Drucken lässt es sich für den einen Druck umschalten.">
          <select
            value={PRINT_CHOICES.find((c) => c.value === (draft.printLetter ?? null))?.id ?? 'inherit'}
            onChange={(e) => setDraft((d) => ({ ...d, printLetter: PRINT_CHOICES.find((c) => c.id === e.target.value)?.value ?? null }))}
          >
            <option value="inherit">{`Wie in den Einstellungen (${printLetter.base ? 'ja' : 'nein'})`}</option>
            <option value="yes">Ja</option>
            <option value="no">Nein</option>
          </select>
        </Field>
      )}
      {adjust && <fieldset className="no-connection">
        <legend className="field-legend">Anpassung der Vorauszahlung (§ 560 Abs. 4 BGB)</legend>
        {modes.map((m) => (
          <label key={m.id} className="checkline">
            <input type="radio" name="letter-adjust" checked={draft.adjust === m.id} onChange={() => setDraft((d) => ({ ...d, adjust: m.id, adjustOwn: true }))} />{' '}
            {m.label}{m.id === 'suggestion' && level === 'tenancy' ? ` (${suggested > 0 ? fmtEuro(suggested) : 'kein Vorschlag'})` : ''}
          </label>
        ))}
        {level === 'tenancy' && draft.adjust === 'custom' && (
          <Field label="Neue monatliche Vorauszahlung (€)" width="s" required {...errors.field('customCents')}>
            <input inputMode="decimal" value={draft.customCents} onChange={(e) => setDraft((d) => ({ ...d, customCents: e.target.value }))} />
          </Field>
        )}
        {level === 'tenancy' && draft.adjust === 'custom' && splitNow && (
          <Field label={`Davon für ${secondPart} (€)`} width="s" required hint={`Der Rest gilt den übrigen Betriebskosten. Bisher ${fmtEuro(beforeNow?.heatingCents ?? splitNow.beforeCents)} für ${secondPart}.`} {...errors.field('customHeatingCents')}>
            <input inputMode="decimal" value={draft.customHeatingCents ?? ''} onChange={(e) => setDraft((d) => ({ ...d, customHeatingCents: e.target.value }))} />
          </Field>
        )}
        {level === 'tenancy' && draft.adjust === 'suggestion' && splitNow && heatingPart !== null && draftCents !== null && (
          <p className="muted">{`Vom Vorschlag entfallen ${fmtEuro(heatingPart)} auf ${secondPart} und ${fmtEuro(draftCents - heatingPart)} auf die übrigen Betriebskosten, nach den Kosten dieser Abrechnung.`}</p>
        )}
        {hint && <NoticeBox level="hint" action={hint} />}
        {level === 'tenancy' && draft.adjust !== 'none' && (
          <MonthField
            label="Ab Monat"
            width="s"
            value={shownFrom}
            today={localToday()}
            hint={adjustFromHintText(adjust?.fromRule ?? { months: 2, source: 'default' })}
            {...errors.field('adjustFrom')}
            onChange={(v) => setDraft((d) => ({ ...d, adjustFrom: v === adjust?.defaultFrom ? null : v, adjustOwn: true }))}
          />
        )}
        {level === 'tenancy' && !draft.adjustOwn && adjust?.withheld && <NoticeBox level="hint" action={adjust.withheld} />}
        {level === 'tenancy' && draft.adjust !== 'none' && adjust?.fromRule?.months === 1 && draft.adjustFrom === null && <NoticeBox level="hint" action={NEXT_MONTH_HINT} />}
        {fromHint && <NoticeBox level="hint" action={fromHint} />}
        {afterNextHint && <NoticeBox level="hint" action={afterNextHint} />}
        {sameHint && <NoticeBox level="hint" action={sameHint} />}
        {endsHint && <NoticeBox level="warning" action={endsHint} />}
        {level === 'tenancy' && draft.adjustOwn && adjust?.defaultMode && (
          <button type="button" className="btn small ghost" onClick={() => setDraft((d) => ({ ...d, adjust: adjust.defaultMode ?? d.adjust, adjustOwn: false, customCents: '', adjustFrom: null }))}>
            Anpassung auf Vorgabe zurücksetzen
          </button>
        )}
      </fieldset>}
      {offset && (
        <div className="letter-edit">
          {/* Durchsicht S4a: erst bestätigen, dann wählen (§ 394 BGB, BGH IX ZR 310/12); die Bestätigung geht mit der Wahl an den Server */}
          <label className="checkline">
            <input type="checkbox" checked={draft.offsetConfirmed === true} onChange={(e) => { const on = e.target.checked; setDraft((d) => ({ ...d, offsetConfirmed: on, ...(on ? {} : { offset: false }) })) }} />{' '}
            {OFFSET_BENEFITS_CONFIRMATION}
          </label>
          {draft.offsetConfirmed !== true && <p className="muted text-s m-0">{OFFSET_BENEFITS_EXCLUDED}</p>}
          <label className="checkline">
            <input type="checkbox" disabled={draft.offsetConfirmed !== true} checked={draft.offset === true} onChange={(e) => setDraft((d) => ({ ...d, offset: e.target.checked }))} />{' '}
            Guthaben mit offener Grundmiete aufrechnen
          </label>
          <p className="muted text-s m-0">{OFFSET_HINT}</p>
          {offset.stale && <NoticeBox level="hint" action={offset.stale} />}
          {draft.offset === true && offset.chosen && !offset.active && <NoticeBox level="hint" action={OFFSET_NOTHING_OPEN} />}
          {draft.offset === true && !offset.chosen && <p className="muted text-s m-0">{OFFSET_PREVIEW}</p>}
        </div>
      )}
      {rules && draft.rules && <AdjustRulesFields level={rulesLevel} draft={draft.rules} inherited={rules.inherited} errors={errors} onChange={(next) => setDraft((d) => (d.rules ? { ...d, rules: { ...d.rules, ...next } } : d))} />}
      {dates && draft.dates && <LetterDatesFields level={rulesLevel} draft={draft.dates} inherited={dates.inherited} errors={errors} onChange={(next) => setDraft((d) => (d.dates ? { ...d, dates: { ...d.dates, ...next } } : d))} />}
      {/* K3 der Durchsicht zu PR #435: auf jeder Ebene, auch ohne Auswahl der Anpassung (Objekt) */}
      {lacksSplit && <NoticeBox level="hint" action={`Ihr Text zur Anpassung nennt die Teile für ${secondPrepaymentLabel(adjust?.split?.coversWater, 'short')} und übrige Betriebskosten nicht. Mit dem Platzhalter {Aufteilung} steht im Brief, um wie viel sich jede der beiden Vorauszahlungen ändert.`} />}
      {datesUnused.map((k) => <NoticeBox key={k} level="hint" action={DATES_WITHOUT_PLACEHOLDER[k]} />)}
      {shortPay && <NoticeBox level="hint" action={shortPay} />}
      {lacksMonth && <NoticeBox level="hint" action={`Ihr Text zur Anpassung nennt den Monat nicht. Mit dem Platzhalter {AnpassungAb} steht ${level === 'tenancy' && /^\d{4}-\d{2}$/.test(shownFrom) ? monthLabel(shownFrom) : 'der Monat'} im Brief, und „In die Staffel übernehmen“ nimmt nach dem Abschluss denselben Monat.`} />}
      {LETTER_BLOCKS.map((b) => {
        // #691, Nachprüfung: beim Mieter nach dem Auszug, was der Brief druckt (`movedOutTexts`)
        const effective = level === 'tenancy' ? movedOutTexts(draft.own, ended) : draft.own
        const fromCredit = b.id === 'creditMovedOut' && draft.own.creditMovedOut === null && effective.creditMovedOut !== null
        const asMovedOut = b.id === 'credit' && level === 'tenancy' && ended && effective.creditMovedOut === draft.own.credit && draft.own.creditMovedOut === null && draft.own.credit !== null
        const text = effective[b.id] ?? base[b.id]
        // #624: Der Verwendungszweck erscheint, wo die Nachzahlung erscheint (im Code neben ihrem Satz).
        const appears = asMovedOut || (shownNow ? shownNow.includes(b.id === 'paymentPurpose' ? 'backPayment' : b.id) : true)
        // #691, Durchsicht: ein eigener Text zum Guthaben, der nach dem Auszug nicht gilt
        const movedOutHint = b.id === 'creditMovedOut' && creditMovedOutHint(draft, base, level)
        const cut = b.id === 'paymentPurpose' && [...epcText(previewOf(text, previewValues))].length > EPC_PURPOSE_MAX
        const inherited = draft.own[b.id] === null && !fromCredit
        return (
          <div key={b.id} className="letter-edit">
            <Field
              label={b.label}
              width="full"
              hint={`Erscheint ${b.when}${appears ? '' : ' (in diesem Anschreiben nicht)'}.${asMovedOut ? ' Das Mietverhältnis ist beendet: Dieser Text steht im Brief an der Stelle „Guthaben nach dem Auszug“.' : ''}${fromCredit ? ' Es gilt Ihr Text zu „Guthaben“.' : inherited ? (level === 'installation' ? ' Vorgabe von Mietfuchs.' : ' Es gilt die Vorlage.') : ' Eigener Text.'} Leer heißt: weglassen.`}
              {...errors.field(b.id)}
            >
              <textarea
                ref={(el) => { refs.current[b.id] = el }}
                rows={b.multiline ? 3 : 1}
                value={text}
                onChange={(e) => setDraft((d) => setText(d, base, b.id, e.target.value))}
              />
            </Field>
            <div className="letter-chips" role="group" aria-label={`Platzhalter für ${b.label}`}>
              {fieldsFor(b.id, vatFields).map((f) => (
                <button key={f.id} type="button" className="chip-button" title={f.label} onClick={() => insert(b.id, f.id)}>{`{${f.id}}`}</button>
              ))}
              {draft.own[b.id] !== null && (
                <button type="button" className="btn small ghost" onClick={() => setDraft((d) => ({ ...d, own: { ...d.own, [b.id]: null } }))}>
                  Auf Vorgabe zurücksetzen<span className="sr-only">{` (${b.label})`}</span>
                </button>
              )}
            </div>
            {text.trim() !== '' && <p className="letter-preview"><span className="muted">Vorschau: </span>{previewOf(text, previewValues)}</p>}
            {cut && <p className="muted m-0">{`Wird im QR-Code auf ${EPC_PURPOSE_MAX} Zeichen gekürzt.`}</p>}
            {movedOutHint && <NoticeBox level="hint" action={CREDIT_MOVED_OUT_HINT} />}
            {b.id === 'salutation' && salutations && salutationHint(salutations.names, salutations.total, text) && (
              <NoticeBox level="hint" action={salutationHint(salutations.names, salutations.total, text)} fix={salutations.fix ?? null} />
            )}
          </div>
        )
      })}
    </Drawer>
  )
}

// #1038: Termine im Anschreiben; leer gilt die Ebene darüber, zuletzt die Zahlungsfrist bzw. der übernächste Monat.
function LetterDatesFields({ level, draft, inherited, errors, onChange }: {
  level: 'installation' | 'property'
  draft: NonNullable<LetterDraft['dates']>
  inherited: LetterDates
  errors: ReturnType<typeof useFormError<LetterFieldKey>>
  onChange: (next: Partial<NonNullable<LetterDraft['dates']>>) => void
}) {
  const daysHint = (days: number | null) => (level === 'property' && days !== null ? `Leer: wie in der Vorlage, ${days} Tage nach dem Brief.` : 'Leer: nach der Zahlungsfrist.')
  // Durchsicht: der geerbte Wert als Platzhalter, wie in den Vorgaben der Anpassung
  const daysPlaceholder = (days: number | null) => (level === 'property' && days !== null ? `wie in der Vorlage: ${days}` : 'nach der Zahlungsfrist')
  return (
    <fieldset className="no-connection">
      <legend className="field-legend">Termine im Anschreiben</legend>
      <p className="muted text-s m-0">
        Gerechnet wird ab dem Datum des Briefs. Die Platzhalter {'{Zahlungstag}'} und {'{Erstattungstag}'} setzen den Tag ein.
        Eine Wahl am einzelnen Mieter geht beim Monat der neuen Vorauszahlung vor.
      </p>
      <div className="field-grid">
        <Field label="Erstattung nach Tagen" width="s" hint={daysHint(inherited.creditDays)} {...errors.field('creditDays')}>
          <input inputMode="numeric" value={draft.creditDays} placeholder={daysPlaceholder(inherited.creditDays)} onChange={(e) => onChange({ creditDays: e.target.value })} />
        </Field>
        <Field label="Einzug per Lastschrift nach Tagen" width="s" hint={`${daysHint(inherited.debitDays)} Mindestens 14 Tage.`} {...errors.field('debitDays')}>
          <input inputMode="numeric" value={draft.debitDays} placeholder={daysPlaceholder(inherited.debitDays)} onChange={(e) => onChange({ debitDays: e.target.value })} />
        </Field>
      </div>
      <Field label="Neue Vorauszahlung ab" width="l" hint="Nie ein Monat im abgerechneten Zeitraum.">
        <select value={draft.adjustFromMonths} onChange={(e) => onChange({ adjustFromMonths: e.target.value })}>
          {monthOptions(level, inherited.adjustFromMonths).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      {nextMonthChosen(draft, inherited.adjustFromMonths) && <NoticeBox level="hint" action={NEXT_MONTH_HINT} />}
    </fieldset>
  )
}

// #947: Schwellen, Richtung und Rundung des Vorschlags; gelten, solange am Mieter nichts gewählt ist.
function AdjustRulesFields({ level, draft, inherited, errors, onChange }: {
  level: 'installation' | 'property'
  draft: NonNullable<LetterDraft['rules']>
  inherited: AdjustRules
  errors: ReturnType<typeof useFormError<LetterFieldKey>>
  onChange: (next: Partial<NonNullable<LetterDraft['rules']>>) => void
}) {
  const above = level === 'property' ? 'wie in der Vorlage' : 'Vorgabe von Mietfuchs'
  const minPlaceholder = (cents: number) => (level === 'property' ? `wie in der Vorlage: ${fmtEuro(cents)}` : 'jede')
  return (
    <fieldset className="no-connection">
      <legend className="field-legend">Wann der Vorschlag angekündigt wird</legend>
      <p className="muted text-s m-0">
        Nach § 560 Abs. 4 BGB „kann“ jede Vertragspartei nach einer Abrechnung die Vorauszahlung anpassen; eine Pflicht dazu
        gibt es nicht. Deshalb dürfen Sie Erhöhungen oder Senkungen ganz auslassen oder erst ab einem Betrag vorschlagen.
        Darunter kündigt das Anschreiben keine Anpassung an. Eine Wahl am einzelnen Mieter geht vor.
      </p>
      <div className="field-grid">
        <Field label="Erhöhungen vorschlagen" width="m">
          <select value={draft.raise} onChange={(e) => onChange({ raise: e.target.value as DirectionChoice })}>
            {directionOptions(level, inherited.raise).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Erhöhung erst ab (€ im Monat)" width="s" hint={`Leer: ${level === 'property' ? above : 'jede Erhöhung'}.`} {...errors.field('raiseMin')}>
          <input inputMode="decimal" value={draft.raiseMin} placeholder={minPlaceholder(inherited.raiseMinCents)} onChange={(e) => onChange({ raiseMin: e.target.value })} />
        </Field>
      </div>
      <div className="field-grid">
        <Field label="Senkungen vorschlagen" width="m">
          <select value={draft.lower} onChange={(e) => onChange({ lower: e.target.value as DirectionChoice })}>
            {directionOptions(level, inherited.lower).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Senkung erst ab (€ im Monat)" width="s" hint={`Leer: ${level === 'property' ? above : 'jede Senkung'}.`} {...errors.field('lowerMin')}>
          <input inputMode="decimal" value={draft.lowerMin} placeholder={minPlaceholder(inherited.lowerMinCents)} onChange={(e) => onChange({ lowerMin: e.target.value })} />
        </Field>
      </div>
      <Field label="Vorschlag runden auf" width="m" hint="Kaufmännisch gerundet. Maßgeblich für die Schwelle ist der gerundete Vorschlag. Brächte das Runden ihn auf 0 € oder über die bisherige Vorauszahlung hinweg, bleibt er auf volle Euro gerundet; landet er genau auf ihr, kündigt der Brief keine Anpassung an.">
        <select value={draft.step} onChange={(e) => onChange({ step: e.target.value })}>
          {stepOptions(level, inherited.stepCents, draft.step).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
    </fieldset>
  )
}
