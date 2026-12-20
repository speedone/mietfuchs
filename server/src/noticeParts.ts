// Hinweise in Teilen (#1014): Zerlegen und Prüfen stehen in shared/noticeParts.ts (auch die Seite Abrechnung gliedert
// ihre Hinweise so). Hier nur, was der Server dazu tut: Unter `node --test` (`NODE_TEST_CONTEXT`) wirft ein Hinweis,
// dessen Gliederung nicht stimmt, damit jeder Test des Servers jeden seiner Hinweise prüft; im Betrieb nie.
import { markedParts, noticePartsProblems, type NoticeParts } from '../../shared/noticeParts.ts'

export * from '../../shared/noticeParts.ts'

export const NOTICE_PARTS_STRICT = process.env.NODE_TEST_CONTEXT !== undefined

// Die Teile eines Hinweises aus seinem Text mit Marken; unter Test vorher geprüft. `code` nennt die Meldung.
export function checkedParts(code: string, marked: string): NoticeParts {
  if (NOTICE_PARTS_STRICT) {
    const problems = noticePartsProblems(marked)
    if (problems.length > 0) {
      const message = `Hinweis ${code} ist nicht richtig gegliedert (#1014): ${problems.join('; ')}`
      console.error(message)
      throw new Error(message)
    }
  }
  return markedParts(marked)
}
