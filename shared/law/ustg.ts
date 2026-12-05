// Regelsatz der Umsatzsteuer (Heizung PR 1, Entwurf 4.3, G-C8). Zuerst gebraucht für die Plausibilität einer
// KI-Auswertung (`vatExplainsGap` in server/src/invoiceAmounts.ts): Lässt sich der Abstand zwischen Positionen und
// Rechnungsbetrag durch Umsatzsteuer erklären? Seit #316 (Plan S1-3.1) rechnet Mietfuchs damit auch die Steuer eines
// Monats (`vatTreatmentAt` in shared/vat.ts); der Satz ist deshalb kein `checkOnly` mehr und nie vom Vermieter
// überschreibbar (`NEVER_OVERRIDABLE` in server/src/db/lawOverrides.ts).
//
// Geprüft am 05.10.2026 an der Quelle:
// - § 12 Abs. 1 UStG, heute: „Die Steuer beträgt für jeden steuerpflichtigen Umsatz 19 Prozent der
//   Bemessungsgrundlage“ (gesetze-im-internet.de). 19 statt vorher 16 Prozent seit dem 01.01.2007,
//   Art. 4 Haushaltsbegleitgesetz 2006 v. 29.06.2006 (BGBl. I S. 1402), Fassungsvergleich auf
//   buzer.de.
// - § 28 Abs. 1 UStG in der Fassung von Art. 3 Zweites Corona-Steuerhilfegesetz v. 29.06.2020
//   (BGBl. I S. 1512): „§ 12 Absatz 1 ist vom 1. Juli 2020 bis 31. Dezember 2020 mit der Maßgabe
//   anzuwenden, dass die Steuer für jeden steuerpflichtigen Umsatz 16 Prozent der
//   Bemessungsgrundlage beträgt.“ (Wortlaut auf buzer.de). Den ermäßigten Satz führt `ustgReducedRate`.
//
// Welcher Satz gilt, hängt nach § 27 Abs. 1 Satz 1 UStG am Tag, an dem die Leistung ausgeführt
// wird, nicht am Rechnungsdatum. Die Steuer eines Monats fragt deshalb mit dem Monatsersten (Teilleistung je Monat).
// Die Plausibilität der KI-Auswertung fragt mit dem Rechnungsdatum, weil es auf dem Beleg steht
// und der Tag der Leistung oft nicht; dort ist das eine Näherung, an der keine Abrechnungszahl hängt. Eine Rechnung
// über eine Leistung vom Juni 2020, gestellt im Juli, wird so mit 16 statt 19 % geprüft und im Zweifel nicht
// hochgerechnet.
//
// Die erste Fassung beginnt am 01.01.2007. Für die Zeit davor führt das Register keinen Wert (bis
// 2006 galten 16 Prozent, davor andere Sätze); wer einen Tag davor abfragt, bekommt den Fehler des
// Registers. invoiceAmounts.ts nimmt dann den Satz von heute, wie ohne lesbares Rechnungsdatum.
import { germanDate, type LawParam, type Source } from './register.ts'

const checked = (cite: string, url: string): Source => ({ rank: 'law', cite, url, retrieved: '2026-10-05', checked: 'checked' })
const RATE = checked('§ 12 Abs. 1 UStG', 'https://www.gesetze-im-internet.de/ustg_1980/__12.html')
const ENACTED = '§ 12 Abs. 1 UStG, Fassung Art. 4 HBeglG 2006 v. 29.06.2006 (BGBl. I S. 1402)'

export const ustgStandardRate: LawParam<number, 'eventDate'> = {
  id: 'ustg.standard-rate',
  title: 'Regelsatz der Umsatzsteuer',
  norm: '§ 12 Abs. 1 UStG',
  timing: 'eventDate',
  versions: [
    { validFrom: '2007-01-01', validTo: '2020-06-30', value: 19, source: RATE, enacted: ENACTED },
    {
      validFrom: '2020-07-01',
      validTo: '2020-12-31',
      value: 16,
      source: checked('§ 28 Abs. 1 UStG', 'https://www.gesetze-im-internet.de/ustg_1980/__28.html'),
      enacted: '§ 28 Abs. 1 UStG, Fassung Art. 3 Zweites Corona-Steuerhilfegesetz v. 29.06.2020 (BGBl. I S. 1512)',
    },
    { validFrom: '2021-01-01', value: 19, source: RATE, enacted: ENACTED },
  ],
  describe: (v) => `${v} %`,
}

// Ermäßigter Satz (#316, Plan S1-3.1, E25): gebraucht für den Knopf „7 % herausrechnen“ an einer Position (Wasser,
// § 12 Abs. 2 Nr. 1 mit Anlage 2 lfd. Nr. 34 UStG) und für die Steuer darin. Am 05.12.2026 an der Quelle gelesen:
// - § 12 Abs. 2 UStG, heute: „Die Steuer ermäßigt sich auf sieben Prozent für die folgenden Umsätze:“
//   (gesetze-im-internet.de).
// - § 28 Abs. 2 UStG in der Fassung von Art. 3 Zweites Corona-Steuerhilfegesetz v. 29.06.2020 (BGBl. I S. 1512): „§ 12
//   Absatz 2 ist vom 1. Juli 2020 bis 31. Dezember 2020 mit der Maßgabe anzuwenden, dass sich die Steuer für die in den
//   Nummern 1 bis 15 genannten Umsätze auf 5 Prozent ermäßigt.“ (Umsatzsteuer-Handbuch 2021 des BMF).
// Die erste Fassung beginnt wie beim Regelsatz am 01.01.2007; davor führt das Register keinen Wert.
const REDUCED = { rank: 'law', cite: '§ 12 Abs. 2 UStG', url: 'https://www.gesetze-im-internet.de/ustg_1980/__12.html', retrieved: '2026-12-05', checked: 'checked' } as const
const REDUCED_ENACTED = '§ 12 Abs. 2 UStG in der am 05.12.2026 auf gesetze-im-internet.de veröffentlichten Fassung'
export const ustgReducedRate: LawParam<number, 'eventDate'> = {
  id: 'ustg.reduced-rate',
  title: 'Ermäßigter Satz der Umsatzsteuer',
  norm: '§ 12 Abs. 2 UStG',
  timing: 'eventDate',
  versions: [
    { validFrom: '2007-01-01', validTo: '2020-06-30', value: 7, source: REDUCED, enacted: REDUCED_ENACTED },
    {
      validFrom: '2020-07-01',
      validTo: '2020-12-31',
      value: 5,
      source: { rank: 'law', cite: '§ 28 Abs. 2 UStG a. F.', url: 'https://usth.bundesfinanzministerium.de/usth/2021/A-Umsatzsteuergesetz/VII-Durchfuehrung-Bussgeld-Straf-Verfahrens-Uebergangs-und-Schlussvorschriften/Paragraf-28/inhalt.html', retrieved: '2026-12-05', checked: 'checked' },
      enacted: '§ 28 Abs. 2 UStG, Fassung Art. 3 Zweites Corona-Steuerhilfegesetz v. 29.06.2020 (BGBl. I S. 1512)',
    },
    { validFrom: '2021-01-01', value: 7, source: REDUCED, enacted: REDUCED_ENACTED },
  ],
  describe: (v) => `${v} %`,
}

// Kleinbetragsrechnung (#316, Plan E7): Bis zu diesem Gesamtbetrag (brutto) genügt eine sonstige Rechnung, eine E-Rechnung
// ist nie Pflicht (§ 33 Satz 4 UStDV). § 33 Satz 1 UStDV, am 05.12.2026 gelesen: „Eine Rechnung, deren Gesamtbetrag 250
// Euro nicht übersteigt“. 250 statt 150 Euro durch Art. 5 Zweites Bürokratieentlastungsgesetz v. 30.06.2017 (BGBl. I
// S. 2143), anzuwenden auf Umsätze ab dem 01.01.2017; die Fassung davor führt das Register nicht. Maßgeblich ist der
// Gesamtbetrag der Rechnung, nicht der Saldo nach Abzug der Vorauszahlungen (Spezifikation 2.4).
export const ustgSmallInvoiceLimit: LawParam<number, 'eventDate'> = {
  id: 'ustdv.small-invoice-limit',
  title: 'Grenze der Kleinbetragsrechnung',
  norm: '§ 33 Satz 1 UStDV',
  timing: 'eventDate',
  versions: [{
    validFrom: '2017-01-01',
    value: 250,
    source: { rank: 'law', cite: '§ 33 Satz 1 UStDV', url: 'https://www.gesetze-im-internet.de/ustdv_1980/__33.html', retrieved: '2026-12-05', checked: 'checked' },
    enacted: '§ 33 UStDV, Fassung Art. 5 Zweites Bürokratieentlastungsgesetz v. 30.06.2017 (BGBl. I S. 2143)',
  }],
  describe: (v) => `Gesamtbetrag bis ${v} € brutto`,
}

// Ermäßigter Satz für Gas über das Erdgasnetz und Wärme über ein Wärmenetz (Heizung PR 17, Abweichung 5
// des Plans): § 28 Abs. 5 und 6 UStG wenden § 12 Abs. 2 („sieben Prozent“) vom 01.10.2022 bis 31.03.2024
// auch auf diese Lieferungen an (beide am 05.10.2026 auf gesetze-im-internet.de gelesen). Maßgeblich ist
// der Tag, an dem die Lieferung ausgeführt ist, bei Gas und Wärme grundsätzlich das Ende des
// Ablesezeitraums (BMF-Schreiben vom 25.10.2022, Rz. 4); Rz. 12 erlaubt die Aufteilung eines
// Ablesezeitraums über die Stichtage (Mischsatz). Gebraucht nur für die Plausibilität der CO₂-Kosten
// (server/src/co2Plausibility.ts). Außerhalb des Zeitraums gibt es keine Fassung; dann gilt
// `ustg.standard-rate`.
export const ustgGasHeatNetworkRate: LawParam<number, 'eventDate'> = {
  id: 'ustg.gas-heat-network-rate',
  checkOnly: true,
  title: 'Umsatzsteuer auf Gas und Wärme aus Netzen (Plausibilität)',
  norm: '§ 28 Abs. 5 und 6, § 12 Abs. 2 UStG',
  timing: 'eventDate',
  versions: [{
    validFrom: '2022-10-01',
    validTo: '2024-03-31',
    value: 7,
    source: checked('§ 28 Abs. 5 und 6 UStG', 'https://www.gesetze-im-internet.de/ustg_1980/__28.html'),
    enacted: '§ 28 Abs. 5 und 6 UStG in der am 05.10.2026 auf gesetze-im-internet.de veröffentlichten Fassung',
  }],
  describe: (v) => `${v} %`,
}

// Kleinunternehmerregelung (#323). Gebraucht nur für Texte (Lexikon, Anleitung Garage), nie für eine
// Abrechnungs- oder Steuerzahl: Mietfuchs rechnet keine Umsatzsteuer. Am 24.10.2026 auf
// gesetze-im-internet.de gelesen, § 19 Abs. 1 Satz 1 UStG heute: „Ein von einem im Inland … ansässigen
// Unternehmer bewirkter Umsatz im Sinne des § 1 Absatz 1 Nummer 1 ist steuerfrei, wenn der Gesamtumsatz
// nach Absatz 2 im vorangegangenen Kalenderjahr 25 000 Euro nicht überschritten hat und im laufenden
// Kalenderjahr 100 000 Euro nicht überschreitet.“ § 19 Abs. 2 Satz 1 Nr. 1 nimmt die nach § 4 Nr. 11 bis
// 29 steuerfreien Umsätze aus dem Gesamtumsatz heraus, also die Wohnungsmiete (§ 4 Nr. 12 Satz 1), nicht
// aber die Miete eines Stellplatzes (§ 4 Nr. 12 Satz 2). Fassung: Art. 25 Jahressteuergesetz 2024 vom
// 02.12.2024 (BGBl. 2024 I Nr. 387), mit Wirkung vom 01.01.2025 (Fassungsverlauf auf buzer.de). Die
// Fassungen davor (bis 2024 mit anderen Grenzen) führt das Register nicht; das Lexikon erklärt das
// geltende Recht.
//
// Zeitregel `periodStart`: Die Grenzen beziehen sich auf Kalenderjahre; gefragt wird mit dem 1. Januar.
export type SmallBusinessLimits = {
  // Gesamtumsatz im Vorjahr höchstens (Euro).
  readonly previousYearEuro: number
  // Gesamtumsatz im laufenden Jahr höchstens (Euro).
  readonly currentYearEuro: number
}

export const ustgSmallBusiness: LawParam<SmallBusinessLimits, 'periodStart'> = {
  id: 'ustg.small-business',
  title: 'Kleinunternehmerregelung',
  norm: '§ 19 Abs. 1 Satz 1 UStG',
  timing: 'periodStart',
  versions: [{
    validFrom: '2025-01-01',
    value: { previousYearEuro: 25000, currentYearEuro: 100000 },
    source: { rank: 'law', cite: '§ 19 Abs. 1 Satz 1 und Abs. 2 UStG', url: 'https://www.gesetze-im-internet.de/ustg_1980/__19.html', retrieved: '2026-10-24', checked: 'checked' },
    enacted: '§ 19 UStG, Fassung Art. 25 Jahressteuergesetz 2024 vom 02.12.2024 (BGBl. 2024 I Nr. 387)',
  }],
  describe: (v) => `Gesamtumsatz im Vorjahr höchstens ${v.previousYearEuro.toLocaleString('de-DE')} €, im laufenden Jahr höchstens ${v.currentYearEuro.toLocaleString('de-DE')} €`,
}

// Aufbewahrung einer Rechnung (#802, Entwurf 11.3; gebraucht für die Löschsperre, `retentionLock` in
// server/src/retention.ts). § 14b Abs. 1 Satz 1 UStG, am 05.12.2026 gelesen: „Der Unternehmer hat ein Doppel der
// Rechnung … acht Jahre aufzubewahren“; Satz 3: Die Frist beginnt „mit dem Schluss des Kalenderjahres, in dem die
// Rechnung ausgestellt worden ist“. Vorher zehn Jahre; „acht“ statt „zehn“ seit dem 01.01.2025 durch Art. 5 Viertes
// Bürokratieentlastungsgesetz v. 23.10.2024 (BGBl. 2024 I Nr. 323), Änderungsbefehl auf buzer.de gelesen.
// § 27 Abs. 40 UStG (am 05.12.2026 gelesen): Die neue Fassung „ist auf alle Rechnungen anzuwenden, deren
// Aufbewahrungsfrist am 31. Dezember 2024 noch nicht abgelaufen ist“ (für Banken, Versicherungen und
// Wertpapierinstitute ein Jahr später; Mietfuchs betrifft das nicht). `eventDate` ist deshalb der Tag der
// Ausstellung: Ab 2014 ausgestellt lief die alte Frist am 31.12.2024 noch (2014 endete sie mit Ablauf dieses Tages, war
// an ihm also noch nicht abgelaufen), es gelten acht Jahre. Bis 2013 ausgestellt war sie am 31.12.2024 abgelaufen; die
// alte Fassung steht nur für die Vollständigkeit.
const RETENTION = { rank: 'law', cite: '§ 14b Abs. 1 Satz 1 und 3 UStG; § 27 Abs. 40 UStG', url: 'https://www.gesetze-im-internet.de/ustg_1980/__14b.html', retrieved: '2026-12-05', checked: 'checked' } as const
export const ustgInvoiceRetentionYears: LawParam<number, 'eventDate'> = {
  id: 'ustg.invoice-retention-years',
  title: 'Aufbewahrungsfrist für Rechnungen',
  norm: '§ 14b Abs. 1 UStG',
  timing: 'eventDate',
  versions: [
    { validTo: '2013-12-31', value: 10, source: RETENTION, enacted: '§ 14b Abs. 1 UStG in der Fassung bis 31.12.2024' },
    { validFrom: '2014-01-01', value: 8, source: RETENTION, enacted: '§ 14b Abs. 1 UStG, Fassung Art. 5 Viertes Bürokratieentlastungsgesetz v. 23.10.2024 (BGBl. 2024 I Nr. 323), mit § 27 Abs. 40 UStG' },
  ],
  describe: (v) => `${v} Jahre ab dem Schluss des Kalenderjahres der Ausstellung`,
}

// E-Rechnung für die Abrechnung 2026 (#316, Stufe 0; Spezifikation „Gewerbe und Umsatzsteuer“, sechste Fassung, 0.1, 2.4).
// Gebraucht nur für Texte (Lexikon „E-Rechnung für die Abrechnung 2026 an Mieter mit Option“), nie für eine Zahl:
// Mietfuchs stellt keine Rechnung mit Umsatzsteuer aus. Übernommen aus der Spezifikation, die § 14, § 18, § 26a und
// § 27 Abs. 38 UStG wörtlich auf gesetze-im-internet.de gelesen hat (17.3: am 05.12.2026 im Original; § 18 am 29.11.2026).
// Die früheren Fassungen führt das Register nicht; die Texte erklären das geltende Recht in der Fassung von `LAW_AS_OF`.
const adopted = (cite: string, url: string, retrieved = '2026-12-05'): Source => ({ rank: 'law', cite, url, retrieved, checked: 'adopted' })

// § 27 Abs. 38 UStG: Statt einer E-Rechnung darf eine sonstige Rechnung ausgestellt werden, Nr. 1 „bis zum 31. Dezember
// 2026 für einen nach dem 31. Dezember 2024 und vor dem 1. Januar 2027 ausgeführten Umsatz“, Nr. 2 „bis zum 31. Dezember
// 2027 für einen nach dem 31. Dezember 2026 und vor dem 1. Januar 2028 ausgeführten Umsatz“, wenn der Gesamtumsatz des
// Vorjahres höchstens 800.000 € betrug. In beiden Nummern endet das Jahr der Umsätze mit dem Tag, bis zu dem ausgestellt
// werden darf; `otherInvoiceUntil` und `smallFirmUntil` stehen deshalb für beides.
export type EInvoiceTransition = {
  // Nr. 1: Umsätze bis zu diesem Tag, ausgestellt bis zu diesem Tag
  readonly otherInvoiceUntil: string
  // Nr. 2: Umsätze des Folgejahres, ausgestellt bis zu diesem Tag
  readonly smallFirmUntil: string
  // Nr. 2: Gesamtumsatz im Vorjahr höchstens (Euro)
  readonly smallFirmTurnoverEuro: number
}
export const ustgEInvoiceTransition: LawParam<EInvoiceTransition, 'eventDate'> = {
  id: 'ustg.e-invoice-transition',
  title: 'Übergang zur E-Rechnung',
  norm: '§ 27 Abs. 38 Nr. 1 und 2 UStG',
  timing: 'eventDate',
  versions: [{
    value: { otherInvoiceUntil: '2026-12-31', smallFirmUntil: '2027-12-31', smallFirmTurnoverEuro: 800000 },
    source: adopted('§ 27 Abs. 38 Nr. 1 und 2 UStG', 'https://www.gesetze-im-internet.de/ustg_1980/__27.html'),
    enacted: '§ 27 Abs. 38 UStG in der am 05.12.2026 auf gesetze-im-internet.de veröffentlichten Fassung',
  }],
  describe: (v) => `sonstige Rechnung bis ${germanDate(v.otherInvoiceUntil)}; bis ${germanDate(v.smallFirmUntil)} nur bei Vorjahresumsatz bis ${v.smallFirmTurnoverEuro.toLocaleString('de-DE')} €`,
}

// Die Duldung der Finanzverwaltung: „kann eine bis zum 30. Juni 2027 ausgestellte und übermittelte Rechnung“ „über einen
// vor dem 1. Januar 2027 ausgeführten Umsatz auch als sonstige Rechnung erteilt werden“ (BMF, Fragen und Antworten zur
// E-Rechnung, Frage 11, Stand 30.11.2026; Spezifikation 0.1, 2.9). Nicht im Gesetz und nicht im Bundessteuerblatt, gegen den
// Wortlaut von § 27 Abs. 38 Nr. 1; das Lexikon sagt das. Das Register kennt keinen Rang für die Verwaltung; `practice`
// steht hier für „keine Rechtsnorm“.
export const ustgEInvoiceTolerance: LawParam<string, 'eventDate'> = {
  id: 'ustg.e-invoice-tolerance',
  title: 'Sonstige Rechnung über Umsätze vor 2027 (Duldung der Verwaltung)',
  norm: 'BMF, Fragen und Antworten zur E-Rechnung, Frage 11',
  timing: 'eventDate',
  versions: [{
    value: '2027-06-30',
    source: { rank: 'practice', cite: 'BMF, Fragen und Antworten zur E-Rechnung, Frage 11 (Stand 30.11.2026)', url: 'https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html', retrieved: '2026-12-05', checked: 'adopted' },
    enacted: 'BMF, Fragen und Antworten zur E-Rechnung, Stand 30.11.2026, Frage 11',
  }],
  describe: (v) => `ausgestellt und übermittelt bis ${germanDate(v)}`,
}

// § 14 Abs. 2 Satz 2 UStG: Die Rechnung ist „innerhalb von sechs Monaten nach Ausführung der Leistung“ auszustellen, wenn
// der Umsatz nicht nach § 4 Nr. 8 bis 29 steuerfrei ist. Wer das vorsätzlich oder leichtfertig versäumt, handelt
// ordnungswidrig (§ 26a Abs. 2 Nr. 1 UStG).
export const ustgInvoiceDueMonths: LawParam<number, 'eventDate'> = {
  id: 'ustg.invoice-due-months',
  title: 'Frist für die Rechnung',
  norm: '§ 14 Abs. 2 Satz 2 UStG',
  timing: 'eventDate',
  versions: [{
    value: 6,
    source: adopted('§ 14 Abs. 2 Satz 2 UStG', 'https://www.gesetze-im-internet.de/ustg_1980/__14.html'),
    enacted: '§ 14 Abs. 2 UStG in der am 05.12.2026 auf gesetze-im-internet.de veröffentlichten Fassung',
  }],
  describe: (v) => `${v} Monate nach Ausführung der Leistung`,
}

// § 18 Abs. 1 Satz 1 UStG: Voranmeldung „bis zum zehnten Tag nach Ablauf jedes Voranmeldungszeitraums“.
export const ustgAdvanceReturnDay: LawParam<number, 'eventDate'> = {
  id: 'ustg.advance-return-day',
  title: 'Frist der Umsatzsteuer-Voranmeldung',
  norm: '§ 18 Abs. 1 Satz 1 UStG',
  timing: 'eventDate',
  versions: [{
    value: 10,
    source: adopted('§ 18 Abs. 1 Satz 1 UStG', 'https://www.gesetze-im-internet.de/ustg_1980/__18.html', '2026-11-29'),
    enacted: '§ 18 Abs. 1 UStG in der am 29.11.2026 auf gesetze-im-internet.de veröffentlichten Fassung',
  }],
  describe: (v) => `${v}. Tag nach Ablauf des Voranmeldungszeitraums`,
}
