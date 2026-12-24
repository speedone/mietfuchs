// Drucken mit eigenem Dateinamen („Als PDF speichern“ nimmt den Seitentitel) und Aufräumen danach.
//
// **Aufgeräumt wird erst bei der nächsten Bedienung, nicht bei `afterprint`.** Chrome meldet
// `afterprint`, wenn der Druckdialog geschlossen ist. Safari meldet es schon, während der Dialog
// noch offen ist; wer dann Titel und Druckauswahl zurücksetzt, ändert die Seite, aus der Safari das
// PDF gerade erzeugt, und „Als PDF sichern“ endet mit der Meldung, die Datei existiere nicht. Was
// hier zurückgesetzt wird, wirkt nur im Druck (Titel, eine Klasse für @media print); es bis zum
// nächsten Klick oder Tastendruck stehen zu lassen, sieht man auf dem Bildschirm nicht. Ein
// späterer Druck über das Browsermenü erreicht die Seite ohne Klick; deshalb räumt nach `afterprint`
// auch das nächste `beforeprint` auf, synchron vor dem neuen Druck.
import { pdfDoneText, pdfFailedText, runPdfExport, waitForPrintRender, type PdfBridge, type PdfMode, type PdfNoun } from './pdfExport'
import { fitForPrint } from './printFit'

export type PrintJob = { cancel: () => void }

// Schreibt gerade ein Blatt eine Datei? Solange druckt jeder andere Auftrag das falsche Blatt (die Schutzregel in pdfExport.ts
// zeigt nur das eine) und merkt sich dessen Titel als den der Seite. Listen stehen zu mehreren auf einer Seite, ohne ein
// Fenster, das sie sperrt; deshalb gilt die Sperre für alle Druckknöpfe (`PrintButtons`; Durchsicht #1150, S1).
let writing = 0
const listeners = new Set<() => void>()
const setWriting = (step: 1 | -1) => { writing += step; for (const l of [...listeners]) l() }
export const pdfWriting = {
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } },
  now: () => writing > 0,
}

// Steht das Blatt in der Seite selbst (#1195), sperrt es kein Fenster: Wer beim Speichern das Jahr wechselt, hätte ein anderes
// Blatt unter dem gewählten Namen. Bis die Datei geschrieben ist, nimmt die Seite deshalb keine Bedienung an. Nicht `inert`:
// Das nähme den Inhalt auch aus den Lesemarken der PDF. Gibt die Freigabe zurück.
const LOCKED_EVENTS = ['pointerdown', 'mousedown', 'click', 'keydown', 'beforeinput', 'submit'] as const
function lockPage(win: Window): () => void {
  const block = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation() }
  for (const type of LOCKED_EVENTS) win.addEventListener(type, block, true)
  return () => { for (const type of LOCKED_EVENTS) win.removeEventListener(type, block, true) }
}

// Wohin ein Blatt geht: in den Druckdialog oder, nur im Programmfenster, in eine Datei (#1017)
export type PrintOutput = 'print' | 'pdf'

// Statt des Druckdialogs je Eintrag eine Datei (#1017), mit denselben Regeln wie der Druck. Mehrere Dateien in einem Lauf:
// `show` zeigt das Blatt der Datei (muss beim Zurückkehren gesetzt sein, `flushSync`), `null` räumt es weg.
export type PdfJob = {
  bridge: PdfBridge
  mode: PdfMode
  items: { id: string; name: string }[]
  noun: PdfNoun
  // Das Blatt: Auf seine Bilder wird gewartet, und nur mit ihm wird geschrieben (Schutz in pdfExport.ts)
  sheet: () => Element | null
  show?: (id: string | null) => void
  onProgress?: (done: number, total: number) => void
  cancelled?: () => boolean
  // Die Meldung nach dem Lauf; nach dem Abbrechen im Dialog bleibt sie aus
  onEnd: (text: string, ok: boolean) => void
}

// „Seite x von y“ unten rechts im Seitenrand (#415, Teil 2). Nur beim Druck einer einzelnen Abrechnung: Beim Druck
// aller zählte der Zähler über alle Mieter hinweg, und ein Zurücksetzen je Mieter kann Chromium nicht (nachgemessen).
//
// Robust zuerst, Verfeinerung, wo der Browser sie kann: Die Randfelder von `@page` kennt nur Chromium (ab 131); Safari und
// Firefox drucken sie nicht (WebKit standards-positions #275, Bug 85062; nachgemessen mit dem Workflow „Druck in Safari“).
// Deshalb steht hier nur die Seitenzahl, die ohne Randfeld eben fehlt. Der Fußvermerk steht nie allein im Randfeld,
// sondern im Fluss, im Fuß der Hülle `PrintPages` (Letter.tsx); Chromium und Firefox wiederholen ihn je Seite, Safari
// druckt ihn einmal am Ende der Aufstellung. Randfelder erben die Schrift der Seite nicht (gedruckt kam eine
// Serifenschrift heraus), deshalb steht sie hier. 12 mm Seitenrand (letter.css) plus 8 mm ergibt den rechten Rand des
// Texts (20 mm nach DIN 5008); oben im Randfeld, damit die Zahl nah unter dem Fußvermerk steht.
const FOOTER_FONT = "font-family: 'Inter', 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; font-size: 7.5pt; vertical-align: top; padding-top: 2mm"
export const PAGE_NUMBER_CSS = `@page { @bottom-right { content: "Seite " counter(page) " von " counter(pages); ${FOOTER_FONT}; padding-right: 8mm; } }`

export function startPrint(options: {
  title: string
  // Wird einmal aufgerufen, wenn der Druck vorbei ist und der Nutzer wieder bedient
  onDone?: () => void
  delayMs?: number
  win?: Window
  // „Seite x von y“ im Rand (`PAGE_NUMBER_CSS`)
  pageNumbers?: boolean
  // Weitere Regeln nur für diesen Druck, etwa `@page { size: A4 landscape }` für den Jahresplan (#801); entfernt wie die
  // Seitenzahl bei der nächsten Bedienung.
  pageCss?: string
  // Als Datei speichern statt drucken; `null` oder ohne Angabe druckt
  pdf?: PdfJob | null
}): PrintJob {
  const win = options.win ?? window
  const doc = win.document
  const previousTitle = doc.title
  doc.title = options.title.replace(/[\\/:*?"<>|]/g, '-')
  const pdf = options.pdf ?? null
  // Wie der Titel erst bei der nächsten Bedienung entfernt (siehe oben).
  const css = [options.pageNumbers ? PAGE_NUMBER_CSS : null, options.pageCss ?? null].filter((c): c is string => c !== null)
  const numbers = css.length > 0 ? doc.createElement('style') : null
  if (numbers) {
    if (options.pageNumbers) numbers.dataset.pageNumbers = ''
    numbers.textContent = css.join('\n')
    doc.head.append(numbers)
  }
  let finished = false
  const interactions = ['pointerdown', 'keydown', 'beforeprint'] as const

  const finish = () => {
    if (finished) return
    finished = true
    win.removeEventListener('afterprint', afterPrint)
    for (const type of interactions) win.removeEventListener(type, finish, true)
    doc.title = previousTitle
    numbers?.remove()
    options.onDone?.()
  }
  const afterPrint = () => {
    // Erst die nächste Bedienung räumt auf (siehe oben)
    for (const type of interactions) win.addEventListener(type, finish, true)
  }
  // Der Lauf als PDF endet von selbst und räumt sofort auf. Auf `afterprint` hört er nicht: `printToPDF` meldet es je Datei,
  // und das `beforeprint` der nächsten beendete den Auftrag mitten im Lauf.
  const savePdf = async (job: PdfJob) => {
    try {
      const result = await runPdfExport({
        bridge: job.bridge, mode: job.mode, items: job.items,
        sheet: job.sheet,
        cancelled: () => finished || job.cancelled?.() === true,
        onProgress: (done, total) => job.onProgress?.(done, total),
        show: async (id) => {
          job.show?.(id)
          if (id === null || finished) return
          // Der Titel steht in den Angaben der PDF; je Datei ihr Name
          const name = job.items.find((i) => i.id === id)?.name
          if (name) doc.title = name.replace(/\.pdf$/i, '')
          await waitForPrintRender(job.sheet() ?? doc, win)
          // Die Notbremse (#647) wie bei `beforeprint`; sie darf das Speichern nie verhindern
          try {
            fitForPrint(win)
          } catch (e) {
            console.error('Druck: Notbremse gegen Verkleinern gescheitert (#647)', e)
          }
        },
      })
      if (result) job.onEnd(pdfDoneText(result, job.noun), true)
    } catch (e) {
      job.onEnd(pdfFailedText(e, job.noun), false)
    }
    finish()
  }
  if (!pdf) win.addEventListener('afterprint', afterPrint)
  const inPage = pdf?.sheet() ?? null
  const unlock = inPage !== null && inPage.parentElement !== doc.body ? lockPage(win) : () => {}
  const release = () => { unlock(); setWriting(-1) }
  if (pdf) setWriting(1)
  let started = false
  // Erst mit dem letzten Byte wieder frei, auch wenn das Blatt inzwischen abgebaut ist
  const timer = win.setTimeout(() => { started = true; if (pdf) void savePdf(pdf).finally(release); else win.print() }, options.delayMs ?? 80)

  return {
    // Beim Verlassen der Seite oder einem neuen Druck: sofort aufräumen, ohne onDone
    cancel: () => {
      win.clearTimeout(timer)
      if (pdf && !started) { started = true; release() }
      if (finished) return
      finished = true
      win.removeEventListener('afterprint', afterPrint)
      for (const type of interactions) win.removeEventListener(type, finish, true)
      doc.title = previousTitle
      numbers?.remove()
    },
  }
}
