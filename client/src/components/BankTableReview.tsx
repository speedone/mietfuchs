// Der Teil des Einlesefensters für die CSV-Datei der Bank (#1018): Spalten, die ersten Umsätze zur Kontrolle, Rückfragen zur Datei.
import { useState } from 'react'
import { checkIban } from '../../../shared/iban.ts'
import { BANK_TABLE_COLUMNS, type BankTableDecisions, type BankTablePreview, type BankTableQuestion } from '../../../shared/bankTable.ts'
import { fmtDate, fmtEuro } from '../api'
import { sumsText, withBankColumn, withBankValue } from '../bankTableView'
import Field from './Field'
import ImportColumns from './ImportColumns'
import { NoticeBox } from './Notice'
import Table from './Table'

// Gelesen wird die Datei erst mit der ganzen IBAN neu, nicht je Taste
function IbanQuestion({ q, onAnswer }: { q: BankTableQuestion; onAnswer: (value: string) => void }) {
  const [text, setText] = useState(q.answer)
  const commit = (value: string) => { if (value.trim() !== q.answer) onAnswer(value.trim()) }
  return (
    <Field label={q.label} hint={q.hint ?? undefined} error={text.trim() === q.answer ? q.problem ?? undefined : undefined} required>
      <input value={text} autoComplete="off" onBlur={() => commit(text)} onChange={(e) => {
        setText(e.target.value)
        if (checkIban(e.target.value).ok) commit(e.target.value)
      }} />
    </Field>
  )
}

export default function BankTableReview({ preview, choices, remembered, onChange }: {
  preview: BankTablePreview
  choices: BankTableDecisions
  // Die Spalten stammen vom letzten Einlesen
  remembered: boolean
  onChange: (next: BankTableDecisions) => void
}) {
  return (
    <>
      <p className="m-0">Jede Bank baut ihre CSV-Datei anders. Laden Sie immer ganze Tage und alle Umsätze herunter, ohne Suche und ohne Filter: Fehlt ein Umsatz in der Datei, kann Mietfuchs das nicht erkennen.</p>
      <ImportColumns id="bank-import-columns" preview={preview} targets={BANK_TABLE_COLUMNS}
        onHeader={(header) => onChange({ header, values: choices.values })} onColumn={(index, target) => onChange(withBankColumn(choices, preview, index, target))} />
      {remembered && <p className="muted m-0" role="status">Die Spalten sind zugeordnet wie beim letzten Einlesen einer solchen Datei.</p>}
      {preview.problem && <NoticeBox level="warning" action={preview.problem} />}
      {preview.sums && (
        <section aria-labelledby="bank-import-sample" className="stack">
          <h3 id="bank-import-sample" className="m-0">So liest Mietfuchs die Datei</h3>
          <p className="m-0">{sumsText(preview.sums)}</p>
          <Table className="stacked" aria-label="Die ersten Umsätze der Datei">
            <thead><tr><th>Buchungstag</th><th>Name</th><th>Zweck</th><th className="num">Betrag</th></tr></thead>
            <tbody>
              {preview.sample.map((r) => (
                <tr key={r.line}>
                  <td data-label="Buchungstag">{fmtDate(r.bookingDate)}</td>
                  <td data-label="Name">{r.party ?? '-'}</td>
                  <td data-label="Zweck">{r.purpose || '-'}</td>
                  <td data-label="Betrag" className="num">{fmtEuro(r.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          {preview.sums.count > preview.sample.length && <p className="muted m-0">{`Gezeigt sind die ersten ${preview.sample.length.toLocaleString('de-DE')}.`}</p>}
        </section>
      )}
      {preview.questions.length > 0 && (
        <section aria-labelledby="bank-import-table-questions" className="stack">
          <h3 id="bank-import-table-questions" className="m-0">Rückfragen zur Datei</h3>
          {preview.questions.map((q) => (q.iban ? <IbanQuestion key={q.id} q={q} onAnswer={(v) => onChange(withBankValue(choices, q.id, v))} /> : (
            <Field key={q.id} label={q.label} hint={q.hint ?? undefined} required>
              <select value={q.answer} onChange={(e) => onChange(withBankValue(choices, q.id, e.target.value))}>
                <option value="">Bitte wählen</option>
                {q.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
          )))}
        </section>
      )}
    </>
  )
}
