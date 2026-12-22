// „Drucken“ und, im Programmfenster, „Als PDF speichern …“ für jedes Schreiben (#1017). Beide gehen denselben Weg: Das
// Fenster merkt sich, was gewählt wurde (`PrintOutput`), das Blatt übergibt es an `startPrint` (printJob.ts), das druckt oder
// eine Datei schreibt. Im Browser fehlt die Brücke, dort bleibt es bei „Drucken“.
//
// Ein weiteres Schreiben braucht drei Dinge: `PrintButtons` statt des Druckknopfs, `useSheetPdf` im Blatt und den
// Dateinamen aus `letterPdfName`. Sperre und Rückfrage vor dem Druck stehen beim Aufrufer und gelten für beide Knöpfe.
import { LETTER_PDF, pdfBridge, pdfProgressText, type PdfProgressState } from '../pdfExport'
import type { PdfJob, PrintOutput } from '../printJob'
import { useToast } from './feedback'

export default function PrintButtons({ label = 'Drucken', pdfLabel = 'Als PDF speichern …', about, className = 'btn secondary', disabled = false, describedBy, onPrint }: {
  label?: string
  pdfLabel?: string
  // Welches Schreiben, wenn ein Fenster mehrere zum Speichern hat (nur für Vorleseprogramme)
  about?: string
  className?: string
  disabled?: boolean
  describedBy?: string
  onPrint: (output: PrintOutput) => void
}) {
  return (
    <>
      <button type="button" className={className} disabled={disabled} aria-describedby={describedBy} onClick={() => onPrint('print')}>{label}</button>
      {pdfBridge() && (
        <button type="button" className="btn secondary" disabled={disabled} aria-describedby={describedBy} onClick={() => onPrint('pdf')}>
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

// Der Auftrag für ein Blatt, das eine Datei ergibt; `null` heißt drucken. `sheet`: das Blatt, auf dessen Bilder gewartet wird.
export function useSheetPdf(output: PrintOutput, name: string, sheet: string): PdfJob | null {
  const toast = useToast()
  const bridge = pdfBridge()
  if (output !== 'pdf' || !bridge) return null
  return {
    bridge, mode: 'file', items: [{ id: name, name }], noun: LETTER_PDF,
    root: () => document.querySelector(sheet) ?? document,
    onEnd: (text, ok) => toast(text, ok ? 'ok' : 'error'),
  }
}
