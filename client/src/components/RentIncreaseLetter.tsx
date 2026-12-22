// Das Schreiben einer Mieterhöhung (#191, PR 3) mit den Bausteinen des Anschreibens: Briefkopf nach DIN 5008 (`LetterHead`,
// letter.css), Logo und Briefpapier des Objekts wie im Druck der Abrechnung (letterDesignView.ts). Der Text kommt aus
// rentIncreaseLetter.ts und nur aus der eingefrorenen Grundlage; Logo und Briefpapier lädt jeder Druck aktuell (nicht
// eingefroren, Entwurf „Umsetzung PR 3“). Eine Grundlage aus einer anderen Fassung zeigt nur ihren Satz (Durchsicht K1). Am Bildschirm eine Vorschau im Kasten; gedruckt wird ein
// Blatt am Ende von body (`print-rent-increase`, letter.css), die Zustimmungserklärung auf eigener Seite.
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import type { LetterDesigns, RentIncrease } from '../types'
import type { PrintDesign } from '../letterDesignView'
import { api } from '../api'
import { withProperty } from '../property'
import { rentIncreaseLetterView } from '../rentIncreaseLetter'
import { rentIncreaseBasisProblem } from '../../../shared/rentIncreaseLetter.ts'
import { PAPER_PAGE_CSS, asLetterDesigns, canPagePaper, designKey, paperVars, printDesign, printedDesign, type LoadedDesign, type PrintedDesign } from '../letterDesignView'
import { designImage } from '../letterPaper'
import { softBreak } from '../softBreak'
import { PAGE_NUMBER_CSS, startPrint, type PdfJob, type PrintOutput } from '../printJob'
import { monthLabel } from '../monthText'
import type { GroupDesign } from '../rentIncreaseGroupForm'
import { LetterHead, PrintPages } from './Letter'
import { useSheetPdf } from './PrintButtons'
import Table from './Table'

export function RentIncreaseLetterSheet({ increase, design = null }: { increase: Pick<RentIncrease, 'basis'>; design?: PrintedDesign | null }) {
  const foreign = rentIncreaseBasisProblem(increase.basis)
  if (foreign) return <p>{foreign}</p>
  const v = rentIncreaseLetterView(increase.basis)
  // Mit Briefpapier druckt die Seite ohne Seitenrand. Das Schreiben läuft über mehr als eine Seite; die Ränder der
  // Gestaltung hält deshalb auf jeder Druckseite der Rahmen der Hülle `PrintPages` (wie bei der Aufstellung der
  // Abrechnung, letter.css), und in ihrem Kopf liegt das Briefpapier der Folgeseiten. Die Zustimmungserklärung bekommt
  // eine eigene Hülle auf neuer Seite. `letter-paged` stellt den Brief im Rahmen an die Blattkante (letter.css).
  const paged = !!design?.paper
  const pages = (content: ReactNode, newPage = false) =>
    (paged ? <PrintPages footnote={null} paper follow={design?.follow ?? null} newPage={newPage}>{content}</PrintPages> : content)
  return (
    <>
      {pages(
      <section className={paged ? 'letter letter-paged' : 'letter'} aria-label={`Schreiben an ${v.head.recipient[0] ?? ''}`}>
        <LetterHead {...v.head} foldMarks={false} logo={design?.logo ?? null} paper={design?.paper ?? null} />
        <div className="letter-body">
          <p className="letter-subject">{v.subject}</p>
          <p>{v.salutation}</p>
          {v.paragraphs.map((p, i) => (
            <div key={i}>
              <p>{p}</p>
              {v.comparables && v.comparables.after === i && (
                <Table aria-label="Vergleichswohnungen" className="rent-increase-comparables">
                  <thead><tr><th>Anschrift</th><th>Geschoss, Lage</th><th className="num">Fläche</th><th className="num">Miete je m²</th></tr></thead>
                  <tbody>
                    {v.comparables.rows.map((c, j) => <tr key={j}><td>{softBreak(c.address)}</td><td>{softBreak(c.location)}</td><td className="num">{c.area}</td><td className="num">{c.perM2}</td></tr>)}
                  </tbody>
                </Table>
              )}
              {/* #1041: die Aufschlüsselung des Monatsbetrags, nur eingeschaltet */}
              {v.breakdown && v.breakdown.after === i && (
                <Table aria-label="Aufschlüsselung im Monat" className="rent-increase-comparables">
                  <thead><tr>{v.breakdown.head.map((h, j) => <th key={j} className={j > 0 ? 'num' : undefined}>{h}</th>)}</tr></thead>
                  <tbody>
                    {v.breakdown.rows.map((r, j) => (
                      <tr key={j} className={r.total ? 'subtotal' : undefined}><td>{r.label}</td><td className="num">{r.before}</td><td className="num">{r.after}</td></tr>
                    ))}
                  </tbody>
                </Table>
              )}
              {v.breakdown && v.breakdown.after === i && v.breakdown.note && <p>{v.breakdown.note}</p>}
            </div>
          ))}
          <p className="letter-greeting">{v.greeting}</p>
          <p className="letter-signature">{v.signature}</p>
        </div>
      </section>,
      )}
      {v.consentForm && pages(
        <section className={paged ? 'letter rent-increase-consent letter-paged' : 'letter rent-increase-consent'} aria-label={v.consentForm.title}>
          <div className="letter-body">
            <p className="letter-subject">{v.consentForm.title}</p>
            {v.consentForm.lines.map((l, i) => <p key={i}>{l}</p>)}
          </div>
        </section>,
        true,
      )}
    </>
  )
}

// Logo und Briefpapier des Objekts, geladen wie auf der Seite Abrechnung (Briefpapier nur, wo der Browser es kann).
// Auch für den Brief zur Kaution (DepositLetter.tsx).
// Dazu, was das Fenster vor dem Druck sagt (#1075, für die Gruppe): Briefpapier, das dieser Browser nicht druckt
// (`paperSkipped`), wenig Platz für das Logo (`logoSpace`), und das Logo, wie es ohne Briefpapier druckt
// (`logoWithoutPaper`, Durchsicht C1). `failed` nennt auch, was der Server als fehlend meldet, und eine Einstellung, die
// sich nicht laden ließ (Durchsicht C4).
export type LetterDesignState = GroupDesign & Pick<PrintDesign, 'paperSkipped' | 'logoSpace'>
export function useLetterDesign(propertyId: string | null | undefined): LetterDesignState {
  const [designs, setDesigns] = useState<LetterDesigns | null>(null)
  const [loaded, setLoaded] = useState<LoadedDesign | null>(null)
  // Durchsicht S1 zu #1075: Vor der Antwort ist nichts geplant und galt deshalb als geladen; gedruckt wurde dann ohne
  // Logo und Briefpapier. Bereit ist erst der Stand nach der Antwort (oder ihrem Fehler) für dieses Objekt.
  const [fetchedFor, setFetchedFor] = useState<{ id: string | null | undefined; failed: boolean } | null>(null)
  useEffect(() => {
    let alive = true
    api<unknown>(withProperty('/api/letter-design', propertyId))
      .then((d) => { if (alive) { setDesigns(asLetterDesigns(d)); setFetchedFor({ id: propertyId, failed: false }) } })
      .catch(() => { if (alive) { setDesigns(null); setFetchedFor({ id: propertyId, failed: true }) } })
    return () => { alive = false }
  }, [propertyId])
  const planned = printDesign(designs, { legacy: false, pagedPaper: canPagePaper() })
  const key = designKey(planned)
  useEffect(() => {
    let alive = true
    const failed: string[] = []
    const load = (f: typeof planned.logo, label: string) => (f ? designImage(f).catch(() => { failed.push(label); return null }) : Promise.resolve(null))
    // Auch das Briefpapier der Folgeseiten, wie auf der Seite Abrechnung: Das Schreiben hat mit der Zustimmungserklärung
    // immer mehr als eine Seite.
    void Promise.all([load(planned.logo, 'Logo'), load(planned.paper, 'Briefpapier'), load(planned.follow, planned.follow?.file === planned.paper?.file ? 'Briefpapier' : 'Briefpapier der Folgeseiten')]).then(([logo, paper, follow]) => {
      if (alive) setLoaded({ key, logo, paper, follow, failed })
    })
    return () => { alive = false }
    // `planned` folgt `key`; neu geladen wird nur bei anderen Dateien.
  }, [key])
  const printed = printedDesign(planned, loaded)
  const fetched = fetchedFor !== null && fetchedFor.id === propertyId
  const current = loaded !== null && loaded.key === key
  const failed = [...new Set([...(fetched && fetchedFor.failed ? ['Logo und Briefpapier'] : []), ...(designs?.missing ?? []), ...printed.failed])]
  return {
    ...printed, ready: printed.ready && fetched, failed,
    logoWithoutPaper: current && planned.logo ? loaded.logo : null,
    paperSkipped: planned.paperSkipped, logoSpace: planned.logoSpace,
  }
}

// #1075: Logo und Briefpapier eines Objekts für den Druck aller Schreiben einer Gruppe, gemeldet bei jedem neuen Stand
// (auch nicht bereit, Durchsicht S1). Ein Baustein je Objekt, weil `useLetterDesign` ein Hook ist; er zeigt nichts.
export function LetterDesignLoader({ propertyId, onLoaded }: { propertyId: string; onLoaded: (propertyId: string, design: LetterDesignState) => void }) {
  const design = useLetterDesign(propertyId)
  const key = JSON.stringify(design)
  useEffect(() => {
    onLoaded(propertyId, design)
    // `design` folgt `key`; gemeldet wird nur ein neuer Stand.
  }, [key, propertyId])
  return null
}

// #1075: alle Schreiben einer Gruppe in einem Druck (ein Dokument, als PDF eine Datei), je Schreiben ab einer neuen Seite
// (`rent-increase-print-item`, letter.css), jedes mit Logo und Briefpapier seines Objekts. Die Gestaltung lädt das
// Fenster vorher (`LetterDesignLoader`, `groupPrintDesigns`): Ein Briefpapier gilt im Druck nur, wenn alle dasselbe haben.
// Ohne Seitenzahl wie der Druck aller Abrechnungen: Der Zähler liefe über alle Schreiben (printJob.ts).
//
// #1017, `pdf`: im Programmfenster je Schreiben eine Datei. Dann steht immer nur das Schreiben der Datei auf dem Blatt, wie
// beim Druck eines einzelnen: mit Seitenzahl und mit dem Briefpapier seines Objekts, auch wenn die Objekte verschiedenes
// haben (`designs` sind dann die geladenen, nicht die gemeinsamen, und `paper` gilt nicht).
const pageNumbered = (x: RentIncrease, paper: boolean) => !paper && x.kind === 'comparison'
export function RentIncreaseGroupPrint({ increases, designs, propertyOf, paper: sharedPaper, title, pdf = null, onDone }: {
  increases: readonly RentIncrease[]
  designs: Readonly<Record<string, PrintedDesign>>
  propertyOf: (x: RentIncrease) => string | null
  paper: boolean
  title: string
  // Die Einträge tragen die Kennung ihres Schreibens
  pdf?: Omit<PdfJob, 'root' | 'show'> | null
  onDone: () => void
}) {
  const [current, setCurrent] = useState<string | null>(null)
  const designOf = (x: RentIncrease) => {
    const id = propertyOf(x)
    return (id !== null ? designs[id] : undefined) ?? null
  }
  const shown = pdf ? increases.filter((x) => x.id === current) : increases
  const single = pdf ? shown[0] : undefined
  const paper = pdf ? !!single && !!designOf(single)?.paper : sharedPaper
  const first = single ? designOf(single) : Object.values(designs).find((d) => d.margins !== null)
  useEffect(() => {
    document.body.classList.add('print-rent-increase')
    const job = startPrint({
      title,
      pdf: pdf && { ...pdf, root: () => document.querySelector('body > .rent-increase-print') ?? document, show: (id) => flushSync(() => setCurrent(id)) },
      onDone: () => {
        document.body.classList.remove('print-rent-increase')
        onDone()
      },
    })
    return () => {
      job.cancel()
      document.body.classList.remove('print-rent-increase')
    }
  }, [])
  return createPortal(
    <div className={paper ? 'rent-increase-print paper-print' : 'rent-increase-print'} style={paper && first?.margins ? paperVars(first.margins) : undefined}>
      {paper && <style>{PAPER_PAGE_CSS}</style>}
      {single && pageNumbered(single, paper) && <style data-page-numbers="">{PAGE_NUMBER_CSS}</style>}
      {shown.map((x) => (
        <div key={x.id} className="rent-increase-print-item">
          <RentIncreaseLetterSheet increase={x} design={designOf(x)} />
        </div>
      ))}
    </div>,
    document.body,
  )
}

// Druckt das Schreiben, sobald Logo und Briefpapier geladen sind; danach `onDone`. Mit `output` „pdf“ die Datei `pdfName` (#1017).
export function RentIncreasePrint({ increase, propertyId, output = 'print', pdfName = '', onDone }: { increase: RentIncrease; propertyId: string | null | undefined; output?: PrintOutput; pdfName?: string; onDone: () => void }) {
  const design = useLetterDesign(propertyId)
  const pdf = useSheetPdf(output, pdfName, 'body > .rent-increase-print')
  useEffect(() => {
    if (!design.ready) return
    document.body.classList.add('print-rent-increase')
    const job = startPrint({
      title: `Mieterhöhung ${increase.basis.letter.recipientName} ab ${monthLabel(increase.effectiveFrom)}`,
      // Schreiben und Zustimmungserklärung sind mindestens zwei Seiten: „Seite x von y“ im Seitenrand wie bei der
      // Abrechnung, mit Briefpapier nicht (dessen Ränder gehören dem Papier). Die Erklärung zur Indexmiete hat keine
      // Zustimmungserklärung und in aller Regel eine Seite; ein Randfeld kann sich nicht nach der Seitenzahl richten,
      // deshalb dort keine Seitenzahl statt „Seite 1 von 1“. Der Seitenrand zählt nicht zur Druckbreite.
      pageNumbers: pageNumbered(increase, !!design.paper),
      pdf,
      onDone: () => {
        document.body.classList.remove('print-rent-increase')
        onDone()
      },
    })
    return () => {
      job.cancel()
      document.body.classList.remove('print-rent-increase')
    }
  }, [design.ready, output])
  return createPortal(
    <div className={design.paper ? 'rent-increase-print paper-print' : 'rent-increase-print'} style={design.margins ? paperVars(design.margins) : undefined}>
      {design.paper && <style>{PAPER_PAGE_CSS}</style>}
      <RentIncreaseLetterSheet increase={increase} design={design} />
    </div>,
    document.body,
  )
}
