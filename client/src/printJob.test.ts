// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LETTER_PDF, type PdfBridge } from './pdfExport'
import { PAGE_NUMBER_CSS, startPrint, type PrintJob } from './printJob'

describe('startPrint', () => {
  const jobs: PrintJob[] = []
  const start = (options: Parameters<typeof startPrint>[0]) => {
    const job = startPrint(options)
    jobs.push(job)
    return job
  }
  beforeEach(() => {
    vi.useFakeTimers()
    document.title = 'Mietfuchs'
    vi.spyOn(window, 'print').mockImplementation(() => {})
  })
  afterEach(() => {
    // Offene Aufträge abbrechen, sonst räumt ein Auftrag dieses Tests im nächsten mit auf
    for (const job of jobs.splice(0)) job.cancel()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('Seitenzahlen (#415, Teil 2): nur auf Wunsch, bis zum Aufräumen, beim Abbrechen wieder weg', () => {
    const numbers = () => document.head.querySelectorAll('style[data-page-numbers]')
    start({ title: 'Ohne' })
    expect(numbers()).toHaveLength(0)
    start({ title: 'Abrechnung', pageNumbers: true })
    expect(numbers()).toHaveLength(1)
    expect(numbers()[0]?.textContent).toContain('counter(page)')
    expect(numbers()[0]?.textContent).toContain('counter(pages)')
    vi.advanceTimersByTime(100)
    window.dispatchEvent(new Event('afterprint'))
    expect(numbers()).toHaveLength(1)
    window.dispatchEvent(new Event('pointerdown'))
    expect(numbers()).toHaveLength(0)
    start({ title: 'Noch einmal', pageNumbers: true }).cancel()
    expect(numbers()).toHaveLength(0)
  })

  // Druck in Safari (#286): WebKit und Firefox kennen die Randfelder von `@page` nicht. Der Rand trägt deshalb nur, was
  // fehlen darf (die Seitenzahl); der Fußvermerk steht im Fluss (Letter.tsx, `PrintPages`) und wird nie ausgeblendet.
  it('Seitenzahl im Randfeld, in der Schrift der Seite und am rechten Rand des Texts; der Fußvermerk bleibt im Fluss', () => {
    expect(PAGE_NUMBER_CSS).toContain('@bottom-right { content: "Seite " counter(page) " von " counter(pages)')
    expect(PAGE_NUMBER_CSS).toMatch(/font-family: [^;]*sans-serif/)
    // 12 mm Seitenrand plus 8 mm ergibt den rechten Rand des Texts (20 mm).
    expect(PAGE_NUMBER_CSS).toMatch(/@bottom-right \{[^}]*padding-right: 8mm/)
    // Wächter: nichts, was Safari nicht druckt, ersetzt etwas im Fluss.
    expect(PAGE_NUMBER_CSS).not.toContain('@bottom-left')
    expect(PAGE_NUMBER_CSS).not.toContain('statement-footnote')
    expect(PAGE_NUMBER_CSS).not.toContain('display: none')
  })

  it('setzt den Titel als Dateinamen und druckt nach der Verzögerung', () => {
    start({ title: 'Abrechnung 2025 EG/links', delayMs: 50 })
    expect(document.title).toBe('Abrechnung 2025 EG-links')
    expect(window.print).not.toHaveBeenCalled()
    vi.advanceTimersByTime(50)
    expect(window.print).toHaveBeenCalledOnce()
  })

  it('räumt bei afterprint noch nicht auf, sondern erst bei der nächsten Bedienung (Safari)', () => {
    document.title = 'Vorher'
    const onDone = vi.fn()
    start({ title: 'Steuer', onDone })
    vi.advanceTimersByTime(100)
    window.dispatchEvent(new Event('afterprint'))
    expect(document.title).toBe('Steuer')
    expect(onDone).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('pointerdown'))
    expect(document.title).toBe('Vorher')
    expect(onDone).toHaveBeenCalledOnce()
    window.dispatchEvent(new Event('keydown'))
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('ein Druck über das Browsermenü räumt vorher auf, auch ohne Klick in die Seite', () => {
    document.title = 'Vorher'
    const onDone = vi.fn()
    start({ title: 'Steuer', onDone })
    vi.advanceTimersByTime(100)
    window.dispatchEvent(new Event('afterprint'))
    window.dispatchEvent(new Event('beforeprint'))
    expect(document.title).toBe('Vorher')
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('eine Bedienung oder ein beforeprint vor afterprint räumt nicht auf', () => {
    const onDone = vi.fn()
    start({ title: 'Steuer', onDone })
    vi.advanceTimersByTime(100)
    window.dispatchEvent(new Event('beforeprint'))
    window.dispatchEvent(new Event('pointerdown'))
    expect(onDone).not.toHaveBeenCalled()
    expect(document.title).toBe('Steuer')
  })

  it('cancel stellt den Titel sofort her, druckt nicht und ruft onDone nicht', () => {
    document.title = 'Vorher'
    const onDone = vi.fn()
    const job = start({ title: 'Steuer', onDone })
    job.cancel()
    vi.advanceTimersByTime(100)
    expect(window.print).not.toHaveBeenCalled()
    expect(document.title).toBe('Vorher')
    window.dispatchEvent(new Event('afterprint'))
    window.dispatchEvent(new Event('pointerdown'))
    expect(onDone).not.toHaveBeenCalled()
  })

  it('cancel nach afterprint entfernt auch die Horcher auf die nächste Bedienung', () => {
    document.title = 'Vorher'
    const onDone = vi.fn()
    const job = start({ title: 'Steuer', onDone })
    vi.advanceTimersByTime(100)
    window.dispatchEvent(new Event('afterprint'))
    job.cancel()
    expect(document.title).toBe('Vorher')
    document.title = 'Später'
    window.dispatchEvent(new Event('pointerdown'))
    expect(document.title).toBe('Später')
    expect(onDone).not.toHaveBeenCalled()
  })

  it('zwei Drucke hintereinander stellen jeweils den Titel von davor her', () => {
    document.title = 'Vorher'
    start({ title: 'A' })
    vi.advanceTimersByTime(100)
    window.dispatchEvent(new Event('afterprint'))
    window.dispatchEvent(new Event('pointerdown'))
    expect(document.title).toBe('Vorher')
    start({ title: 'B' })
    vi.advanceTimersByTime(100)
    expect(document.title).toBe('B')
    window.dispatchEvent(new Event('afterprint'))
    window.dispatchEvent(new Event('keydown'))
    expect(document.title).toBe('Vorher')
  })
})

// #1017: derselbe Auftrag schreibt im Programmfenster eine Datei, statt den Druckdialog zu öffnen.
describe('startPrint als PDF (#1017)', () => {
  function setup(options: { dialog?: Promise<void>; hold?: Promise<void>; cancelDialog?: boolean; fail?: boolean; items?: { id: string; name: string }[] } = {}) {
    document.title = 'Vorher'
    document.body.innerHTML = '<div class="blatt"></div>'
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const written: string[] = []
    const shown: (string | null)[] = []
    const bridge: PdfBridge = {
      begin: vi.fn(async ({ names }: { names: string[] }) => { await options.dialog; return (options.cancelDialog ? { cancelled: true as const } : { run: 'r', files: names.map((name) => ({ name, skip: false })) }) }),
      write: vi.fn(async (_run: string, index: number) => {
        if (options.fail) throw new Error('Kaputt.')
        written.push(`${index} ${document.title} ${document.head.querySelector('style[data-page-numbers]') ? 'mit' : 'ohne'} Seitenzahl`)
        await options.hold
        // printToPDF meldet beides wie der Druckdialog; der Auftrag darf davon nicht enden
        window.dispatchEvent(new Event('beforeprint'))
        window.dispatchEvent(new Event('afterprint'))
      }),
      end: vi.fn(async () => {}),
    }
    const onEnd = vi.fn()
    const onDone = vi.fn()
    const items = options.items ?? [{ id: 'a', name: 'Kaution_Anna.pdf' }]
    const job = startPrint({
      title: 'Kaution', onDone, delayMs: 0, pageNumbers: true,
      pdf: { bridge, mode: items.length > 1 ? 'folder' : 'file', items, noun: LETTER_PDF, sheet: () => document.body.querySelector('.blatt'), show: (id) => { shown.push(id) }, onEnd },
    })
    return { print, written, shown, bridge, onEnd, onDone, job }
  }
  afterEach(() => { vi.restoreAllMocks() })

  it('schreibt ohne Druckdialog, mit Seitenzahl und Dateinamen als Titel, und räumt gleich auf', async () => {
    const s = setup()
    await vi.waitFor(() => expect(s.onDone).toHaveBeenCalledOnce())
    expect(s.print).not.toHaveBeenCalled()
    expect(s.written).toEqual(['0 Kaution_Anna mit Seitenzahl'])
    expect(s.onEnd).toHaveBeenCalledWith('Schreiben als PDF gespeichert.', true)
    expect(document.title).toBe('Vorher')
    expect(document.head.querySelector('style[data-page-numbers]')).toBeNull()
  })

  it('mehrere Dateien: `afterprint` und `beforeprint` dazwischen beenden den Auftrag nicht', async () => {
    const s = setup({ items: [{ id: 'a', name: 'A.pdf' }, { id: 'b', name: 'B.pdf' }] })
    await vi.waitFor(() => expect(s.onDone).toHaveBeenCalledOnce())
    expect(s.written).toEqual(['0 A mit Seitenzahl', '1 B mit Seitenzahl'])
    expect(s.shown).toEqual(['a', 'b', null])
    expect(s.onEnd).toHaveBeenCalledWith('2 Schreiben als PDF gespeichert.', true)
  })

  it('Dialog abgebrochen: aufgeräumt, ohne Meldung', async () => {
    const s = setup({ cancelDialog: true })
    await vi.waitFor(() => expect(s.onDone).toHaveBeenCalledOnce())
    expect(s.onEnd).not.toHaveBeenCalled()
    expect(document.title).toBe('Vorher')
  })

  it('ein Fehler wird gemeldet und räumt auf', async () => {
    const s = setup({ fail: true })
    await vi.waitFor(() => expect(s.onDone).toHaveBeenCalledOnce())
    expect(s.onEnd).toHaveBeenCalledWith('Kaputt. Bis dahin kein Schreiben gespeichert.', false)
  })

  // Durchsicht M1
  it('abgebaut, während geschrieben wird: die Schutzregel bleibt bis zum Ende, dann ein Fehler statt „gespeichert“', async () => {
    let release = () => {}
    const s = setup({ hold: new Promise<void>((resolve) => { release = resolve }) })
    const guard = () => document.head.querySelector('style[data-pdf-guard]')
    await vi.waitFor(() => expect(s.bridge.write).toHaveBeenCalled())
    expect(document.querySelector('.blatt')?.hasAttribute('data-pdf-sheet')).toBe(true)
    s.job.cancel()
    document.querySelector('.blatt')?.remove()
    expect(guard()?.textContent).toContain('html:not(:has([data-pdf-sheet])) body > *')
    release()
    await vi.waitFor(() => expect(s.onEnd).toHaveBeenCalledWith(expect.stringMatching(/^Die Datei „Kaution_Anna\.pdf“ ist unvollständig: .* Bis dahin kein Schreiben gespeichert\.$/), false))
    expect(guard()).toBeNull()
    expect(document.title).toBe('Vorher')
  })

  it('abgebaut, während der Dialog offen ist: nichts wird geschrieben, onDone bleibt aus', async () => {
    let choose = () => {}
    const s = setup({ dialog: new Promise<void>((resolve) => { choose = resolve }) })
    await vi.waitFor(() => expect(s.bridge.begin).toHaveBeenCalled())
    s.job.cancel()
    choose()
    await vi.waitFor(() => expect(s.bridge.end).toHaveBeenCalled())
    expect(s.bridge.write).not.toHaveBeenCalled()
    expect(s.onDone).not.toHaveBeenCalled()
    expect(document.title).toBe('Vorher')
  })
})
