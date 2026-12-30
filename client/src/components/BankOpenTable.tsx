// Offene Umsätze der Seite „Kontoauszug“ (#188, Teil 3): je Zeile Ampel mit Grund als Text, Datum, Betrag, Gegenseite,
// Zweck, Mietverhältnis und Art (vorbelegt aus dem Vorschlag), Aufteilen, Beiseitelegen und „Buchen“. Die Zeilen hält die
// Seite (Auswahl bleibt nach einer 409). Geld rechnet nur der Server; hier steht nur der Rest der Teile zur Anzeige.
import { Fragment } from 'react'
import { fmtDate, fmtEuro, parseEuro } from '../api'
import { formatIban } from '../../../shared/iban.ts'
import { addPart, ambiguousTenancies, BANK_MONTH_HINT, changePart, isUntouched, showsAmounts, noSuggestionText, removePart, rowProblem, SET_ASIDE_OPTIONS, suggestedMonth, suggestionText, targetOptionsFor, type BankRow, type RowPart, type RowTarget } from '../bankView'
import type { BankSetAside } from '../types'
import type { TenancyOption } from './BankImportDrawer'
import { FieldMessage } from './Field'
import MonthField from './MonthField'
import Table from './Table'
import Term from './Term'
import { claimDesignationOptions } from '../paymentForm'

// Eine sonstige Forderung für die Auswahl im Kontoauszug (GET /api/bank/tenant-claims).
export type BankClaimOption = { tenancyId: string; designation: string; label: string; openCents: number; arrears?: true }

// Die Ampel als farbiges Kennzeichen mit Wort (Klicktest 13.11.: ein schwarzer Punkt mit „grün“ las sich wie ein Versehen).
const LIGHT_BADGE = { green: { className: 'badge green', text: 'grün' }, yellow: { className: 'badge amber', text: 'gelb' } } as const
// Die IBAN in Vierergruppen; umbrochen wird nur zwischen den Gruppen, nie mitten in einer (Durchsicht #769).
const IbanText = ({ iban }: { iban: string }) => {
  const groups = formatIban(iban).split(' ')
  return <span data-iban>{groups.map((g, i) => <span key={i} className="whitespace-nowrap">{g}{i < groups.length - 1 ? ' ' : ''}</span>)}</span>
}
// Kennung neuer Teile, fest je Teil (W2).
let partSeq = 0

function PartFields({ row, part, index, tenancies, claims, preferred, onChange, onRemove }: {
  row: BankRow
  part: RowPart
  index: number
  tenancies: readonly TenancyOption[]
  // #1035, #900: die sonstigen Forderungen für „Für Forderung“.
  claims: readonly BankClaimOption[]
  // Die Mietverhältnisse, bei denen die IBAN des Umsatzes steht und der Betrag nicht entschied (#769): oben in der Auswahl.
  preferred: readonly TenancyOption[]
  onChange: (patch: Partial<RowPart>) => void
  onRemove: (() => void) | null
}) {
  const known = part.tenancyId === null || tenancies.some((t) => t.id === part.tenancyId)
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="field">
        <span>Mietverhältnis</span>
        <select aria-label="Mietverhältnis" value={part.tenancyId ?? ''} onChange={(e) => onChange({ tenancyId: e.target.value || null })}>
          <option value="">Bitte wählen</option>
          {!known && part.tenancyId && <option value={part.tenancyId}>unbekanntes Mietverhältnis</option>}
          {preferred.length > 0 && <optgroup label="Mit dieser IBAN">{preferred.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</optgroup>}
          {preferred.length > 0 ? <optgroup label="Alle">{tenancies.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</optgroup>
            : tenancies.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <label className="field">
        <span>Art</span>
        <select aria-label="Art" value={part.target ?? ''} onChange={(e) => onChange({ target: (e.target.value || null) as RowTarget | null })}>
          <option value="">Bitte wählen</option>
          {/* Verknüpfen gibt es nur am Teil, der die erfasste Buchung trägt (Durchsicht Teil 3, M5). */}
          {targetOptionsFor(row.tx, part.target, claims.some((c) => c.tenancyId === part.tenancyId && c.openCents < 0), claims.some((c) => c.arrears && (part.tenancyId === null || c.tenancyId === part.tenancyId)), tenancies.some((t) => t.mayHandOver && (part.tenancyId === null || t.id === part.tenancyId))).filter((o) => part.refId !== undefined || (o.value !== 'existingPayment' && o.value !== 'existingDeposit')).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {/* #1035, #900: Für welche sonstige Forderung; Pflicht bei dieser Art. Beim Ausgang die zu viel gezahlte, die er erstattet. */}
      {part.target === 'claim' && (
        <label className="field">
          <span>Für Forderung</span>
          <select aria-label="Für Forderung" value={part.claim ?? ''} onChange={(e) => onChange({ claim: e.target.value || undefined })}>
            {claimDesignationOptions(claims, part.tenancyId ?? '', part.claim ?? '', row.tx.openCents > 0 ? 'in' : 'out').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
      {/* #693: Nennt der Mieter in der Überweisung einen Monat, tilgt die Zahlung diesen (§ 366 Abs. 1 BGB). Aus dem Zweck
          erkannt steht er als Vorschlag da (gelbe Zeile), sonst bleibt das Feld leer und lässt sich von Hand füllen. */}
      {part.target === 'rent' && (
        <MonthField
          label={<>Für Monat (laut Verwendungszweck){part.month !== undefined && part.month === suggestedMonth(row.tx, part) && <> <span className="badge amber">Vorschlag aus dem Zweck</span></>}</>}
          value={part.month ?? ''} placeholder="kein Monat" start={row.tx.bookingDate} hint={part.month !== undefined ? BANK_MONTH_HINT : undefined}
          onChange={(month) => onChange({ month: month === '' ? undefined : month })} />
      )}
      {showsAmounts(row) && (
        <label className="field">
          <span>Betrag</span>
          <input inputMode="decimal" aria-label={`Betrag Teil ${index + 1}`} aria-invalid={part.amountText !== undefined || undefined}
            value={part.amountText ?? fmtEuro(Math.abs(part.amountCents)).replace(/\s?€$/, '')}
            onChange={(e) => {
              // Gesteuert (Durchsicht Teil 3, W2): Lesbar wird der Betrag sofort übernommen, sonst bleibt der Text stehen,
              // die Zeile ist nicht buchbar, und eine Meldung sagt es.
              const cents = parseEuro(e.target.value)
              const { amountText: _old, ...rest } = part
              onChange(cents !== null && cents !== 0 ? { ...rest, amountCents: Math.sign(row.tx.openCents) * Math.abs(cents), amountText: undefined } : { amountText: e.target.value })
            }} />
          {part.amountText !== undefined && <FieldMessage error="Bitte geben Sie einen Betrag ein, etwa 250,00." />}
        </label>
      )}
      {onRemove && <button type="button" className="icon-btn danger" aria-label="Teil entfernen" onClick={onRemove}>🗑</button>}
    </div>
  )
}

export default function BankOpenTable({ rows, tenancies, claims = [], problems, busy, onChange, onBook, onUnlink }: {
  rows: readonly BankRow[]
  tenancies: readonly TenancyOption[]
  claims?: readonly BankClaimOption[]
  problems: Readonly<Record<string, string>>
  busy: boolean
  onChange: (id: string, row: BankRow) => void
  onBook: (rows: BankRow[]) => void
  onUnlink: (link: BankRow['tx']['links'][number]) => void
}) {
  const tenancyLabel = (id: string | null): string => tenancies.find((t) => t.id === id)?.label ?? 'unbekanntes Mietverhältnis'
  return (
    <Table className="stacked" aria-label="Offene Umsätze">
      <thead>
        {/* #791: Mindestbreite, sonst nahm „Zuordnung“ mit ihren Feldern den Platz und der Grund lief über viele Zeilen. */}
        <tr><th className="min-w-48"><Term id="bankSuggestion">Ampel</Term></th><th>Datum</th><th className="num">Betrag</th><th>Gegenseite und Zweck</th></tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const { tx } = row
          const s = tx.suggestion
          const setPart = (i: number, patch: Partial<RowPart>) => onChange(tx.id, changePart(row, i, patch))
          const rest = tx.openCents - row.parts.reduce((a, p) => a + p.amountCents, 0)
          const reason = rowProblem(row)
          const problem = problems[tx.id]
          return (
            <Fragment key={tx.id}>
              <tr data-transaction={tx.id}>
                <td data-label="Ampel">
                  {/* Durchsicht #769, K2: Hat der Vermieter Mietverhältnis, Art, Betrag oder Teile geändert, gilt Farbe und Grund des
                      Vorschlags nicht mehr für das, was er bucht; der Grund steht dann nur noch als früherer Vorschlag da. */}
                  {s && !isUntouched(row) ? <><span className="badge gray">geändert</span>
                    <br /><span className="muted">{`Der Vorschlag war: ${suggestionText(tx, tenancies)}`}</span></>
                    : <>{s ? <span className={LIGHT_BADGE[s.light].className}>{LIGHT_BADGE[s.light].text}</span> : <span className="badge gray">ohne Vorschlag</span>}
                    <br /><span className="muted">{s ? suggestionText(tx, tenancies) : noSuggestionText(tx, tenancies)}</span></>}
                </td>
                <td data-label="Datum">{fmtDate(tx.bookingDate)}</td>
                <td data-label="Betrag" className="num">
                  {fmtEuro(tx.openCents)}
                  {tx.openCents !== tx.amountCents && <><br /><span className="muted">{`von ${fmtEuro(tx.amountCents)}`}</span></>}
                </td>
                {/* Zweck unter der Gegenseite (#644): Mit eigener Spalte war die Tabelle bei 1280 px breiter als die Karte. */}
                <td data-label="Gegenseite und Zweck">
                  {tx.counterpartyName ?? (tx.counterpartyIban ? <IbanText iban={tx.counterpartyIban} /> : '')}
                  {/* #769: Auch mit Namen steht die IBAN da, damit sie sich mit der am Mietverhältnis vergleichen lässt. */}
                  {tx.counterpartyName && tx.counterpartyIban && <><br /><span className="muted"><IbanText iban={tx.counterpartyIban} /></span></>}
                  {tx.ultimatePartyName && <><br /><span className="muted">{`für ${tx.ultimatePartyName}`}</span></>}
                  {tx.purpose && <><br /><span className="muted">{tx.purpose}</span></>}
                </td>
              </tr>
              {/* Die Zuordnung in eigener Zeile über die ganze Breite (`row-notices` hält sie optisch und am Handy in der Karte
                  beim Umsatz): Als fünfte Spalte war das Auswahlfeld so breit wie das längste Mietverhältnis („Name, Wohnung
                  (Objekt), bis …“), und die Tabelle lief schon bei 1280 px über die Karte hinaus. `contain-inline-size`: Die
                  Felder bestimmen die Breite der Tabelle nicht mehr, ein überlanges Mietverhältnis endet am Rand der Karte. */}
              <tr className="row-notices">
                <td colSpan={4}>
                  <div className="mt-2 contain-inline-size">
                    {/* Teilweise zugeordnet (Klicktest B3): Der gebuchte Teil steht hier und lässt sich lösen. */}
                    {tx.links.map((l) => (
                      <p key={l.id} className="flex flex-wrap items-baseline gap-2">
                        <span>{`Schon zugeordnet: ${l.depositEntryId ? 'Kautionsbuchung' : 'Zahlung'} über ${fmtEuro(Math.abs(l.cents))} (${tenancyLabel(l.tenancyId)})`}</span>
                        <button type="button" className="btn small ghost danger-ghost ml-auto" onClick={() => onUnlink(l)}>Lösen …<span className="sr-only">{` ${fmtDate(tx.bookingDate)}`}</span></button>
                      </p>
                    ))}
                    {row.setAside === null && row.parts.map((part, i) => {
                      const fields = <PartFields key={part.key} row={row} part={part} index={i} tenancies={tenancies} claims={claims} preferred={ambiguousTenancies(tx, tenancies)} onChange={(patch) => setPart(i, patch)}
                        onRemove={row.parts.length > 1 ? () => onChange(tx.id, removePart(row, i)) : null} />
                      // Durchsicht #769, K1: Bei mehreren Teilen steht jeder in einem eigenen Rahmen, damit „Teil entfernen“ sichtbar
                      // zu seinem Teil gehört.
                      return row.parts.length > 1
                        ? <div key={part.key} role="group" aria-label={`Teil ${i + 1}`} className="mb-2 rounded-m border border-line p-2"><p className="m-0 text-s text-muted">{`Teil ${i + 1}`}</p>{fields}</div>
                        : fields
                    })}
                    {row.setAside === null && (
                      <button type="button" className="btn small secondary mt-2" onClick={() => onChange(tx.id, addPart(row, `${tx.id}:${++partSeq}`))}>+ weiterer Teil</button>
                    )}
                    {showsAmounts(row) && rest !== 0 && <p className="muted">{`Rest ${fmtEuro(rest)} bleibt offen.`}</p>}
                    <label className="field my-3">
                      <span><Term id="bankSetAside">Beiseitelegen</Term></span>
                      <select aria-label="Beiseitelegen" value={row.setAside ?? ''} onChange={(e) => onChange(tx.id, { ...row, setAside: (e.target.value || null) as BankSetAside | null })}>
                        <option value="">nein, zuordnen</option>
                        {SET_ASIDE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </label>
                    {problem && <FieldMessage error={problem} announce />}
                    <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="btn secondary" disabled={busy || reason !== null} aria-describedby={reason ? `why-${tx.id}` : undefined}
                      onClick={() => onBook([{ ...row, selected: true }])}>
                      Buchen<span className="sr-only">{` ${fmtDate(tx.bookingDate)} ${fmtEuro(tx.openCents)}`}</span>
                    </button>
                    {reason && <p id={`why-${tx.id}`} className="muted">{reason}</p>}
                    </div>
                  </div>
                </td>
              </tr>
            </Fragment>
          )
        })}
      </tbody>
    </Table>
  )
}
