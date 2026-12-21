// „Drucken“ auf der Seite Abrechnung: ein Seitenfenster vor dem Druck mit der Wahl, was gedruckt wird (alle Mieter oder
// einer), und den Einstellungen zum Druck. Gedruckt wird erst nach dem Schließen des Fensters, wie beim Ableseformular.
//
// Im Programmfenster (#967, `pdf`) dazu „Alle als PDF speichern …“ und, für einen gewählten Mieter, „Als PDF speichern …“:
// ohne Druckdialog, je Mieter eine Datei, mit Fortschritt und „Speichern abbrechen“. Im Browser fehlt beides.
//
// Die Häkchen bleiben, was sie auf der Seite waren: „Anschreiben mitdrucken“ gilt nur für diesen Druck, die drei übrigen
// sind ein Entwurf der Einstellungen mit eigenem „Speichern“ (#309). Das Fenster ändert sie unmittelbar (Vorschau und
// Druck folgen ihnen); „Abbrechen“ stellt den Stand von vorher her (`onClose` der Seite). `value` ist die ganze Auswahl.
import type { ReactNode } from 'react'
import Drawer from './Drawer'
import Field from './Field'
import DraftActions from './DraftActions'
import type { Draft } from '../useDraft'
import { browserLinesNote, pageEdges } from '../letterDesignView'
import { pdfProgressText } from '../pdfExport'

export type PrintSettings = { printFoldMarks: boolean; printAttachments: boolean; printFooter: boolean; printPaymentQr: boolean; printTenantNumber: boolean }
// `all` druckt alle Mieter, sonst die Kennung eines Mietverhältnisses.
export type PrintScope = 'all' | string
// Speichern als PDF im Programmfenster (#967); `progress` während des Laufs
export type PrintPdf = { onAll: () => void; onOne: () => void; progress: { done: number; total: number } | null; onCancel: () => void }

export default function PrintDrawer({ scope, onScope, tenants, withLetter, onLetter, letterNote, draft, onSaveDraft, draftNote, attachmentsLoading, paper, qrBlocked, blocked, warnings, onPrint, onClose, busy, pdf = null }: {
  scope: PrintScope
  onScope: (scope: PrintScope) => void
  tenants: { id: string; label: string }[]
  withLetter: boolean
  onLetter: (on: boolean) => void
  // Der Satz zu „Anschreiben mitdrucken“, wenn es von der Vorgabe abweicht
  letterNote: string | null
  draft: Draft<PrintSettings>
  onSaveDraft: (value: PrintSettings) => Promise<unknown>
  draftNote: string
  attachmentsLoading: boolean
  // Mit Briefpapier entfällt die Fußzeile von Mietfuchs
  paper: boolean
  // #624: warum der QR-Code zum Bezahlen nicht entstehen kann (kein Vermieter, keine IBAN aus dem EWR), sonst null
  qrBlocked: string | null
  // Warum gerade nicht gedruckt werden kann (Belegkopien, Briefpapier werden vorbereitet), sonst null
  blocked: string | null
  // Was vor dem Druck zu prüfen ist (Anschrift, Länge des Anschreibens), für die gewählten Mieter
  warnings: ReactNode
  onPrint: () => void
  onClose: () => void
  busy: boolean
  pdf?: PrintPdf | null
}) {
  const settings = draft.value
  const running = !!pdf?.progress
  const print = () => { if (!blocked && !busy) onPrint() }
  // #735: Wo der Browser seine Kopf- und Fußzeilen trotzdem druckt (Safari), der Weg, sie abzuschalten
  const linesNote = browserLinesNote(pageEdges())
  return (
    <Drawer
      open
      title="Drucken"
      subtitle={pdf ? 'Betriebskostenabrechnung drucken oder als PDF speichern, je Mieter eine Datei.' : 'Betriebskostenabrechnung drucken oder als PDF speichern (im Druckdialog „Als PDF speichern“).'}
      hint="Strg+S druckt · Esc schließt"
      onClose={onClose}
      onSubmit={print}
      busy={busy}
      value={{ scope, withLetter, ...settings }}
      actions={<>
        <button className="btn" disabled={!!blocked || busy} aria-describedby={blocked ? 'print-blocked' : undefined} onClick={print}>Drucken</button>
        {pdf && !pdf.progress && (
          <>
            <button type="button" className="btn secondary" disabled={!!blocked || busy} aria-describedby={blocked ? 'print-blocked' : undefined} onClick={pdf.onAll}>Alle als PDF speichern …</button>
            {scope !== 'all' && <button type="button" className="btn secondary" disabled={!!blocked || busy} aria-describedby={blocked ? 'print-blocked' : undefined} onClick={pdf.onOne}>Als PDF speichern …</button>}
          </>
        )}
        {pdf && <span role="status" className="muted">{pdf.progress ? `Speichert ${pdfProgressText(Math.min(pdf.progress.done + 1, pdf.progress.total), pdf.progress.total)} …` : ''}</span>}
        {pdf?.progress && <button type="button" className="btn secondary" onClick={pdf.onCancel}>Speichern abbrechen</button>}
        {blocked && <span id="print-blocked" className="muted">{blocked}</span>}
      </>}
    >
      {/* Durchsicht #967: Während des Speicherns als PDF gelten Auswahl und Häkchen für alle Dateien des Laufs. */}
      <Field label="Was drucken?">
        <select value={scope} disabled={running} onChange={(e) => onScope(e.target.value)}>
          <option value="all">{`Alle Mieter (${tenants.length})`}</option>
          {tenants.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </Field>
      <div className="grid gap-2">
      {/* Teil 2 von #415: nur für diesen Druck; die Vorgabe steht in der Vorlage des Objekts bzw. in den Einstellungen. */}
      <label className="checkline" title="Ein Brief an den Mieter als erste Seite; ohne ihn beginnt die Aufstellung mit Anschrift, Datum und Betreff">
        <input type="checkbox" disabled={running} checked={withLetter} onChange={(e) => onLetter(e.target.checked)} />
        <span>Anschreiben mitdrucken</span>
      </label>
      {letterNote && <p className="muted m-0">{letterNote}</p>}
      <label className="checkline" title="Marken am linken Rand des Anschreibens zum Falten für einen Fensterumschlag (DIN 5008) und zum Lochen">
        <input type="checkbox" disabled={running} checked={settings.printFoldMarks} onChange={(e) => draft.set({ ...settings, printFoldMarks: e.target.checked })} />
        <span>Falz- und Lochmarken drucken</span>
      </label>
      <label className="checkline" title="Kopien der hochgeladenen Beleg-PDFs als Anlage hinter jeder Abrechnung mit ausdrucken">
        <input type="checkbox" disabled={running} checked={settings.printAttachments} onChange={(e) => draft.set({ ...settings, printAttachments: e.target.checked })} />
        <span>
          Belegkopien als Anlage mitdrucken
          {settings.printAttachments && attachmentsLoading && <span className="muted"> (werden vorbereitet …)</span>}
        </span>
      </label>
      <label className="checkline" title="Vermieter, Anschrift, Kontakt und IBAN unten auf der Seite des Anschreibens (Anschrift und Kontakt unter „Einstellungen“ bzw. beim Objekt)">
        <input type="checkbox" disabled={running} checked={settings.printFooter} onChange={(e) => draft.set({ ...settings, printFooter: e.target.checked })} />
        <span>
          Fußzeile mit Kontakt und Bank
          {settings.printFooter && paper && <span className="muted"> (mit Briefpapier nicht)</span>}
          {/* Druck (#415): Kontakt und Bank stehen im Fuß des Anschreibens, nicht auf jeder Seite der Aufstellung. */}
          {settings.printFooter && !paper && !withLetter && <span className="muted"> (nur mit Anschreiben)</span>}
        </span>
      </label>
      <label className="checkline" title="Bei einer Nachzahlung ein QR-Code, den der Mieter mit seiner Banking-App scannt: Empfänger, IBAN, Betrag und Verwendungszweck sind dann ausgefüllt. Den Verwendungszweck legen Sie in der Vorlage des Anschreibens fest">
        <input type="checkbox" disabled={running} checked={settings.printPaymentQr} onChange={(e) => draft.set({ ...settings, printPaymentQr: e.target.checked })} />
        <span>
          QR-Code zum Bezahlen bei Nachzahlung
          {settings.printPaymentQr && qrBlocked && <span className="muted"> {qrBlocked}</span>}
        </span>
      </label>
      {/* #1011: die Mieternummer beim Mietverhältnis im Informationsblock des Briefs und im Kopf der Aufstellung */}
      <label className="checkline" title="Die Mieternummer beim Mietverhältnis neben Ansprechpartner und Datum des Anschreibens und im Kopf der Aufstellung; ohne Nummer steht nichts">
        <input type="checkbox" disabled={running} checked={settings.printTenantNumber} onChange={(e) => draft.set({ ...settings, printTenantNumber: e.target.checked })} />
        <span>Mieternummer</span>
      </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!running && <DraftActions draft={draft} onSave={onSaveDraft} what="Druckeinstellungen" />}
        {draft.dirty && <span className="muted">{draftNote}</span>}
      </div>
      {linesNote && <p className="muted m-0">{linesNote}</p>}
      {warnings}
    </Drawer>
  )
}
