// Die Zeilen der Anlage V je Jahr (#96 PR 1, Entwurf 2026-10-30-steuer-objekt-ruecklage-design.md, A5; Durchsicht X5):
// **die eine Tabelle** der Zeilennummern für das ganze Release, gelesen von der Steuerseite (#96), den Einnahmen (#312)
// und dem verteilten Erhaltungsaufwand (#262). Eingetragen ist nur, was im Vordruck oder in der Anleitung des Jahres
// selbst nachgesehen ist; ein Jahr ohne gelesenen Vordruck ergibt `null`, ein nicht nachgesehener Block fehlt. Eine
// erfundene Zeile wäre schlimmer als keine. Die jährliche Durchsicht (#110) trägt ein neues Jahr erst nach dem Lesen ein.
//
// Fundstellen:
// - 2023: Formular-Management-System der Bundesfinanzverwaltung, „080 – Anlage V (2023)“, Vordruck „2023AnlV101NET –
//   September 2023 –“, https://www.formulare-bfinv.de/ffw/action/invoke.do?id=034032_23, Seite 1 (Zeilen 15 bis 23).
// - 2024: ebenda, „080 – Anlage V (2024)“, Vordruck „2024AnlV101NET – September 2024 –“,
//   https://www.formulare-bfinv.de/ffw/action/invoke.do?id=034032_24, Seite 1 (Zeilen 15 bis 23); Seiten 1 und 2 (Zeilen 13
//   bis 32) gelesen in der Kopie desselben Vordrucks (Kennung „2024AnlV101NET – September 2024 –“) bei steuern.de,
//   https://www.steuern.de/fileadmin/user_upload/Steuerformulare_2024/Anlage_V_steuern.de_01.pdf, am 31.10.2026 (#312
//   PR 3: Zeile 24 Kennzahl 13, Zeile 25 Kennzahl 06, Zeile 26 Kennzahl 07, Zeile 32 wie 2025); Seiten 4 und 5 derselben
//   Kopie am 31.10.2026 für #262 PR 3 (Durchsicht K7): Kennzahlen 36/37 bei 55/56, 38 bis 42 bei 60, 63, 66, 69, 72, die
//   Ursprungsjahre „aus 2020“ bis „aus 2023“; Anleitung zur Anlage V
//   2024 (September 2024), Kopie http://www.steuerhexe.de/wp-content/uploads/2025/05/Anlage-V-2024-Anleitung.pdf
//   (Zeile 6, Zeilen 55 bis 72, 76 bis 78).
// - 2025: Vordruck „2025AnlV101 – September 2025 –“, Finanzverwaltung NRW,
//   https://www.finanzamt.nrw.de/dokumente/anlage-v-einkuenfte-aus-vermietungverpachtung-bebauter-grundstuecke-2025, und
//   Kopie https://www.steuern.de/fileadmin/user_upload/Steuerformulare_2025/Anlage_V_2025_steuern-de.pdf (Seite 1:
//   Zeilen 4 bis 24; Seite 2: 25 bis 32; Seiten 3 und 4: 55 bis 83), gelesen am 30.10.2026. Für #884 am 13.12.2026 in
//   derselben Kopie (Kennung „2025AnlV101NET – September 2025 –“) nachgelesen: Seite 2 Zeile 27 „Vereinnahmte
//   Umsatzsteuer“ (Kennzahl 09), Zeile 28 „Vom Finanzamt erstattete und ggf. verrechnete Umsatzsteuer“ (Kennzahl 10),
//   Zeile 32 „Summe der Einnahmen aus den Zeilen 15, 18 bis 28 und 31“; Seite 4 Zeile 79 „Nur bei umsatzsteuerpflichtiger
//   Vermietung: an das Finanzamt gezahlte und ggf. verrechnete Umsatzsteuer“ (Kennzahl 58), Zeilen 80 bis 82 „Sonstige
//   Kosten“ (direkt, verhältnismäßig, Kennzahl 49 abzugsfähig), Zeile 84 „Nur bei
//   umsatzsteuerpflichtiger Vermietung: in den Werbungskosten laut Zeile 83 enthaltene abziehbare Vorsteuerbeträge“
//   (Kennzahl 59). Dazu die Anleitung zur Anlage V 2025 bei ELSTER
//   (https://www.elster.de/eportal/helpGlobal?themaGlobal=help_est_ufa_12_2025): „Vermieten Sie ein Objekt
//   umsatzsteuerpflichtig, so tragen Sie bitte in die Zeile 27 die vereinnahmte Umsatzsteuer ein.“
//
// In allen drei Jahren Seite 1 gleich (bis #96 als `SETTLEMENT_LINES` in taxView.ts, #280): Zeile 21, Kennzahl 11 „auf
// die Zeilen 15 und 18 entfallende und im Jahr … erhaltene Nachzahlungen / geleistete Erstattungen (negativen Betrag mit
// vorangestelltem Minuszeichen eintragen)“, eine saldierte Zeile; Zeile 23 (Kennzahl 12) dasselbe für Zeile 19, die an
// Angehörige vermieteten Wohnungen. Die laufenden Mieten in den Summenzeilen 15 (Kennzahl 01) und 18 (Kennzahl 02), an
// Angehörige Zeile 19 (Kennzahl 03), die laufenden Umlagen in Zeile 20 (Kennzahl 04), an Angehörige Zeile 22 (Kennzahl 05).
//
// **Bewusst leer**, weil nicht selbst nachgesehen: für 2023 die Zeilen 13/14, 24, 25, 26 und 32 (Seite 2 des Vordrucks 2023
// war für #312 PR 3 nicht zu bekommen; die Seite nennt dort keine Nummer), für 2024 die Kennzahlen der übrigen Werbungskosten und die Kopfzeilen 7 und 10 bis 12
// (der Kopf 2024 zählt anders, die Anleitung nennt „Zeile 10 bis 12“ nur zusammen), für 2023 Kopf und Werbungskosten.

// Eine Zeile, mit Kennzahl, wo der Vordruck eine nennt.
export type Line = { line: number; code?: number }

export type AnlageVLines = {
  // Vordruck und Anleitung, aus denen die Zeilen stammen.
  source: string
  // Kopf: Z. 6 Aktenzeichen, Z. 7 Kauf und Bau, Z. 10 Nutzung, Z. 11 Gesamtwohnfläche, Z. 12 eigengenutzt (#96 PR 2).
  header?: { groundTaxFile: 6; acquisition?: 7; use?: 10; totalArea?: 11; selfUsedArea?: 12 }
  // Einnahmen, Zeilen 13 bis 32 (#312).
  income: {
    perUnit?: readonly [13, 14]
    homes?: Line
    otherRooms?: Line
    relatives?: Line
    allocations?: Line
    settlement?: Line
    relativesAllocations?: Line
    relativesSettlement?: Line
    notAgreed?: Line
    formerYears?: Line
    // Zeile 26: Garagen, Werbeflächen, Grund und Boden; Mietfuchs unterscheidet sie nicht von Wohnungen (#312, E4).
    garages?: Line
    // Zeilen 27 und 28 (#884): vereinnahmte und vom Finanzamt erstattete Umsatzsteuer.
    vat?: Line
    vatRefund?: Line
    total?: number
  }
  // Nur bei umsatzsteuerpflichtiger Vermietung (#884): Zeile 79 an das Finanzamt gezahlte Umsatzsteuer, Zeile 84 die in den
  // Werbungskosten enthaltene abziehbare Vorsteuer.
  // Dazu die sonstigen Kosten 80 bis 82, in die die Vorsteuer aus Anschaffungs- und Herstellungskosten und aus verteiltem
  // Erhaltungsaufwand gehört (Anleitung 2025 zu den Zeilen 80 bis 82, Durchsicht K1).
  vatExpenses?: { paid: Line; inputVat: Line; otherCosts?: readonly [80, 82] }
  // Erhaltungsaufwand „einschließlich Entnahmen aus der Erhaltungsrücklage“: 55 direkt, 56 verhältnismäßig; verteilt
  // nach § 82b EStDV 57 bis 60 im ersten Jahr, 61 bis 72 die Anteile aus den Vorjahren (#262).
  maintenance?: {
    direct: Line
    proportional: Line
    spread?: { total: number; direct: number; proportional: number; sum: Line }
    spreadFromPriorYears?: readonly { fromYear: number; direct: number; proportional: number; sum: Line }[]
  }
  // „Nicht umgelegte Kosten … – ohne Erhaltungsrücklage –“.
  notAllocated?: readonly [76, 78]
}

const ANLAGE_V: Readonly<Record<number, AnlageVLines>> = {
  2023: {
    source: 'Vordruck 2023AnlV101NET (September 2023), Seite 1',
    income: {
      homes: { line: 15, code: 1 }, otherRooms: { line: 18, code: 2 }, relatives: { line: 19, code: 3 }, allocations: { line: 20, code: 4 },
      settlement: { line: 21, code: 11 }, relativesAllocations: { line: 22, code: 5 }, relativesSettlement: { line: 23, code: 12 },
    },
  },
  2024: {
    source: 'Vordruck 2024AnlV101NET (September 2024), Seiten 1 und 2 (Einnahmen), Seiten 4 und 5 (Zeilen 55 bis 72 mit Kennzahlen); Anleitung zur Anlage V 2024 (September 2024), Zeile 6 und Zeilen 55 bis 78',
    header: { groundTaxFile: 6 },
    income: {
      perUnit: [13, 14],
      homes: { line: 15, code: 1 }, otherRooms: { line: 18, code: 2 }, relatives: { line: 19, code: 3 }, allocations: { line: 20, code: 4 },
      settlement: { line: 21, code: 11 }, relativesAllocations: { line: 22, code: 5 }, relativesSettlement: { line: 23, code: 12 },
      notAgreed: { line: 24, code: 13 }, formerYears: { line: 25, code: 6 }, garages: { line: 26, code: 7 }, total: 32,
    },
    maintenance: {
      direct: { line: 55, code: 36 }, proportional: { line: 56, code: 37 },
      spread: { total: 57, direct: 58, proportional: 59, sum: { line: 60, code: 38 } },
      spreadFromPriorYears: [
        { fromYear: 2020, direct: 61, proportional: 62, sum: { line: 63, code: 39 } },
        { fromYear: 2021, direct: 64, proportional: 65, sum: { line: 66, code: 40 } },
        { fromYear: 2022, direct: 67, proportional: 68, sum: { line: 69, code: 41 } },
        { fromYear: 2023, direct: 70, proportional: 71, sum: { line: 72, code: 42 } },
      ],
    },
    notAllocated: [76, 78],
  },
  2025: {
    source: 'Vordruck 2025AnlV101 (September 2025), Seiten 1 bis 4',
    header: { groundTaxFile: 6, acquisition: 7, use: 10, totalArea: 11, selfUsedArea: 12 },
    income: {
      perUnit: [13, 14],
      homes: { line: 15, code: 1 }, otherRooms: { line: 18, code: 2 }, relatives: { line: 19, code: 3 }, allocations: { line: 20, code: 4 },
      settlement: { line: 21, code: 11 }, relativesAllocations: { line: 22, code: 5 }, relativesSettlement: { line: 23, code: 12 },
      notAgreed: { line: 24, code: 13 }, formerYears: { line: 25, code: 6 }, garages: { line: 26, code: 7 },
      vat: { line: 27, code: 9 }, vatRefund: { line: 28, code: 10 }, total: 32,
    },
    vatExpenses: { paid: { line: 79, code: 58 }, inputVat: { line: 84, code: 59 }, otherCosts: [80, 82] },
    maintenance: {
      direct: { line: 55, code: 36 }, proportional: { line: 56, code: 37 },
      spread: { total: 57, direct: 58, proportional: 59, sum: { line: 60, code: 38 } },
      spreadFromPriorYears: [
        { fromYear: 2021, direct: 61, proportional: 62, sum: { line: 63, code: 39 } },
        { fromYear: 2022, direct: 64, proportional: 65, sum: { line: 66, code: 40 } },
        { fromYear: 2023, direct: 67, proportional: 68, sum: { line: 69, code: 41 } },
        { fromYear: 2024, direct: 70, proportional: 71, sum: { line: 72, code: 42 } },
      ],
    },
    notAllocated: [76, 78],
  },
}

// Die Jahre mit nachgesehenem Vordruck, aufsteigend.
export const ANLAGE_V_YEARS: readonly number[] = Object.keys(ANLAGE_V).map(Number).sort((a, b) => a - b)

export function anlageVLines(year: number): AnlageVLines | null {
  return ANLAGE_V[year] ?? null
}
