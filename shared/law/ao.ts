// Abgabenordnung (#802, Sicht „Kann weg“, Rechtsgrundlagen 2026-12-05 Abschnitte 5 und 6, Wortlaut am 05.12.2026
// gelesen). Festsetzungsfrist vier Jahre (§ 169 Abs. 2 Satz 1 Nr. 2 AO); sie beginnt mit Ablauf des Jahres der Abgabe der
// Erklärung, spätestens mit Ablauf des dritten Kalenderjahres nach dem Jahr der Entstehung (§ 170 Abs. 2 Satz 1 Nr. 1 AO).
// Mietfuchs kennt den Tag der Abgabe nicht und nimmt den späteren Beginn: länger, nie kürzer. Ablaufhemmungen (§ 171 AO)
// kennt es nicht; die Rückfrage vor dem Löschen sagt das.
import type { LawParam } from './register.ts'

export const aoAssessmentYears: LawParam<number, 'periodStart'> = {
  id: 'ao.assessment-years',
  title: 'Festsetzungsfrist',
  norm: '§ 169 Abs. 2 Satz 1 Nr. 2 AO',
  timing: 'periodStart',
  versions: [{
    value: 4,
    source: { rank: 'law', cite: '§ 169 Abs. 2 Satz 1 Nr. 2 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__169.html', retrieved: '2026-12-05', checked: 'checked' },
    enacted: '§ 169 AO',
  }],
  describe: (v) => `${v} Jahre`,
}

export const aoAssessmentStartLatestYears: LawParam<number, 'periodStart'> = {
  id: 'ao.assessment-start-latest-years',
  title: 'Beginn der Festsetzungsfrist spätestens',
  norm: '§ 170 Abs. 2 Satz 1 Nr. 1 AO',
  timing: 'periodStart',
  versions: [{
    value: 3,
    source: { rank: 'law', cite: '§ 170 Abs. 2 Satz 1 Nr. 1 AO', url: 'https://www.gesetze-im-internet.de/ao_1977/__170.html', retrieved: '2026-12-05', checked: 'checked' },
    enacted: '§ 170 AO',
  }],
  describe: (v) => `Beginn spätestens mit Ablauf des ${v}. Kalenderjahres nach dem Jahr der Entstehung`,
}
