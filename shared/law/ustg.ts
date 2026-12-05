// Regelsatz der Umsatzsteuer (Heizung PR 1, Entwurf 4.3, G-C8). Gebraucht wird er nicht für eine
// Abrechnungszahl, sondern für die Plausibilität einer KI-Auswertung (`vatExplainsGap` in
// server/src/invoiceAmounts.ts): Lässt sich der Abstand zwischen Positionen und Rechnungsbetrag
// durch Umsatzsteuer erklären?
//
// Geprüft am 05.10.2026 an der Quelle:
// - § 12 Abs. 1 UStG, heute: „Die Steuer beträgt für jeden steuerpflichtigen Umsatz 19 Prozent der
//   Bemessungsgrundlage“ (gesetze-im-internet.de). 19 statt vorher 16 Prozent seit dem 01.01.2007,
//   Art. 4 Haushaltsbegleitgesetz 2006 v. 29.06.2006 (BGBl. I S. 1402), Fassungsvergleich auf
//   buzer.de.
// - § 28 Abs. 1 UStG in der Fassung von Art. 3 Zweites Corona-Steuerhilfegesetz v. 29.06.2020
//   (BGBl. I S. 1512): „§ 12 Absatz 1 ist vom 1. Juli 2020 bis 31. Dezember 2020 mit der Maßgabe
//   anzuwenden, dass die Steuer für jeden steuerpflichtigen Umsatz 16 Prozent der
//   Bemessungsgrundlage beträgt.“ (Wortlaut auf buzer.de). Den ermäßigten Satz (7, in derselben
//   Zeit 5 Prozent, § 28 Abs. 2 a. F.) braucht Mietfuchs nicht; er steht nicht im Register.
//
// Welcher Satz gilt, hängt nach § 27 Abs. 1 Satz 1 UStG am Tag, an dem die Leistung ausgeführt
// wird, nicht am Rechnungsdatum. Mietfuchs fragt mit dem Rechnungsdatum, weil es auf dem Beleg steht
// und der Tag der Leistung oft nicht; für die Plausibilitätsprüfung der KI-Auswertung ist das eine
// Näherung, an der keine Abrechnungszahl hängt. Eine Rechnung über eine Leistung vom Juni 2020,
// gestellt im Juli, wird so mit 16 statt 19 % geprüft und im Zweifel nicht hochgerechnet.
//
// Die erste Fassung beginnt am 01.01.2007. Für die Zeit davor führt das Register keinen Wert (bis
// 2006 galten 16 Prozent, davor andere Sätze); wer einen Tag davor abfragt, bekommt den Fehler des
// Registers. invoiceAmounts.ts nimmt dann den Satz von heute, wie ohne lesbares Rechnungsdatum.
import type { LawParam, Source } from './register.ts'

const checked = (cite: string, url: string): Source => ({ rank: 'law', cite, url, retrieved: '2026-10-05', checked: 'checked' })
const RATE = checked('§ 12 Abs. 1 UStG', 'https://www.gesetze-im-internet.de/ustg_1980/__12.html')
const ENACTED = '§ 12 Abs. 1 UStG, Fassung Art. 4 HBeglG 2006 v. 29.06.2006 (BGBl. I S. 1402)'

export const ustgStandardRate: LawParam<number, 'eventDate'> = {
  id: 'ustg.standard-rate',
  checkOnly: true,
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
