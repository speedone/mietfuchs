// „Drucken“ und, im Programmfenster, „Als PDF speichern …“ für jedes Schreiben (#1017). Beide gehen denselben Weg: Das
// Fenster merkt sich, was gewählt wurde (`PrintOutput`), das Blatt übergibt es an `startPrint` (printJob.ts), das druckt oder
// eine Datei schreibt. Im Browser fehlt die Brücke, dort bleibt es bei „Drucken“.
//
// Ein weiteres Schreiben braucht drei Dinge: `PrintButtons` statt des Druckknopfs, `useSheetPdf` im Blatt und den
// Dateinamen aus `letterPdfName`. Sperre und Rückfrage vor dem Druck stehen beim Aufrufer und gelten für beide Knöpfe.
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { LETTER_PDF, pdfBridge, pdfProgressText, type PdfNoun, type PdfProgressState } from '../pdfExport'
import { pdfWriting, type PdfJob, type PrintOutput } from '../printJob'
import { useToast } from './feedback'

export default function PrintButtons({ label = 'Drucken', pdfLabel = 'Als PDF speichern …', about, className = 'btn secondary', pdfClassName = 'btn secondary', name, pdfName, disabled: blocked = false, describedBy, onPrint }: {
  label?: ReactNode
  pdfLabel?: string
  // Welches Schreiben, wenn ein Fenster mehrere zum Speichern hat (nur für Vorleseprogramme)
  about?: string
  className?: string
  pdfClassName?: string
  // Namen für Vorleseprogramme, wo die Knöpfe kürzer beschriftet sind (Werkzeugzeile einer Liste)
  name?: string
  pdfName?: string
  disabled?: boolean
  describedBy?: string
  onPrint: (output: PrintOutput) => void
}) {
  // Auch gesperrt, solange irgendein Blatt der Seite geschrieben wird
  const disabled = useSyncExternalStore(pdfWriting.subscribe, pdfWriting.now) || blocked
  // Gesperrt verliert der Knopf den Fokus an die Seite. Nach dem Speichern bekommt er ihn zurück, außer jemand hat
  // inzwischen etwas anderes gewählt (Durchsicht #1017, K1).
  const pdfButton = useRef<HTMLButtonElement>(null)
  const saving = useRef<'asked' | 'running' | null>(null)
  useEffect(() => {
    if (disabled && saving.current === 'asked') saving.current = 'running'
    if (disabled || saving.current !== 'running') return
    saving.current = null
    if (document.activeElement === null || document.activeElement === document.body || document.activeElement instanceof HTMLDialogElement) pdfButton.current?.focus()
  }, [disabled])
  return (
    <>
      <button type="button" className={className} aria-label={name} disabled={disabled} aria-describedby={describedBy} onClick={() => onPrint('print')}>{label}</button>
      {pdfBridge() && (
        <button type="button" ref={pdfButton} className={pdfClassName} aria-label={pdfName} disabled={disabled} aria-describedby={describedBy} onClick={() => { saving.current = 'asked'; onPrint('pdf') }}>
          {pdfLabel}{about && <span className="sr-only">{`: ${about}`}</span>}
        </button>
      )}
    </>
  )
}

// Stand eines Laufs über mehrere Dateien und „Speichern abbrechen“. Der Bereich `status` steht immer da, sonst liest ein
// Vorleseprogramm seinen ersten Inhalt nicht.
export function PdfProgress({ progress, onCancel }: { progress: PdfProgressState | null; onCancel: () => void }) {
  return (
    <>
      <span role="status" className="muted">{progress ? `Speichert ${pdfProgressText(Math.min(progress.done + 1, progress.total), progress.total)} …` : ''}</span>
      {progress && <button type="button" className="btn secondary" onClick={onCancel}>Speichern abbrechen</button>}
    </>
  )
}

// Der Auftrag für ein Blatt, das eine Datei ergibt; `null` heißt drucken. `sheet`: der Selektor des Blatts.
// Das Fenster dazu bleibt `busy`, solange gespeichert wird, sonst schlösse jemand das Blatt mitten im Schreiben.
export function useSheetPdf(output: PrintOutput, name: string, sheet: string, noun: PdfNoun = LETTER_PDF): PdfJob | null {
  const toast = useToast()
  const bridge = pdfBridge()
  if (output !== 'pdf' || !bridge) return null
  return {
    bridge, mode: 'file', items: [{ id: name, name }], noun,
    sheet: () => document.querySelector(sheet),
    onEnd: (text, ok) => toast(text, ok ? 'ok' : 'error'),
  }
}
