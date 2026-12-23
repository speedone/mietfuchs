// Werte aus Praxis oder Auslegung (Heizung PR 1, Entwurf 4.3). Sie sind keine Rechtswerte;
// Ausweis und Lexikon nennen ihre Herkunft.
import type { LawParam } from './register.ts'

// **Personen je Leerstandstag beim Personenschlüssel (#177).** Den Anteil einer leerstehenden
// Wohnung trägt der Vermieter (BGH, Urteil vom 31.05.2006, VIII ZR 159/05, entschieden am
// Flächenschlüssel). Wie die leere Wohnung beim Personenschlüssel anzusetzen ist, regelt kein
// Gesetz, und höchstrichterlich ist es nicht abschließend geklärt: Nach BGH, Beschluss vom
// 08.01.2013, VIII ZR 180/12, entscheidet der Tatrichter im Einzelfall nach Billigkeit, und es
// „kann in Betracht kommen“, für den Leerstand eine fiktive Person anzusetzen, vor allem bei
// Kosten, die nicht von der Personenzahl abhängen.
// Auslegung nach BGH VIII ZR 180/12; LG Krefeld, 17.03.2010, 2 S 56/09 (eine Person statt null);
// abweichend AG Köln WuM 2002, 28 (Durchschnittsbelegung). Mietfuchs setzt jeden Tag ohne
// Mietverhältnis mit dieser Zahl an, bei allen Positionen nach Personen (`vacancyPersons` in
// computeSettlement). Bis PR 1 stand der Wert als `VACANCY_PERSONS` in calc.ts.
export const practiceVacancyPersons: LawParam<number, 'periodStart'> = {
  id: 'practice.vacancy-persons',
  title: 'Personen je Leerstandstag beim Personenschlüssel',
  norm: 'Auslegung nach BGH, Beschluss vom 08.01.2013, VIII ZR 180/12',
  timing: 'periodStart',
  versions: [{
    value: 1,
    source: {
      rank: 'interpretation',
      cite: 'BGH, Beschluss vom 08.01.2013, VIII ZR 180/12',
      url: 'https://dejure.org/dienste/vernetzung/rechtsprechung?Gericht=BGH&Datum=08.01.2013&Aktenzeichen=VIII%20ZR%20180/12',
      retrieved: '2026-10-05',
      checked: 'adopted',
    },
    enacted: 'Festlegung von Mietfuchs (#177)',
  }],
  describe: (v) => (v === 1 ? '1 Person je Leerstandstag' : `${v} Personen je Leerstandstag`),
}
// **Ablesung neben dem Stichtag oder dem Wechsel** (Heizung PR 10, Entwurf 3.5, 15.2 F2 und F3).
// Gerechnet wird mit dem abgelesenen Wert, wie er ist (OLG Schleswig, RE vom 04.10.1990, 4 RE-Miet
// 1/88: unschädlich, wenn in der Zwischenzeit wenig verbraucht wird; LG Osnabrück, NZM 2004, 95: keine
// Rückrechnung nach Gradtagen; beide sekundär über Haufe und mietrecht.org). Wie weit daneben noch
// zulässig ist, sagt weder die Verordnung noch die Rechtsprechung; AG Nordhorn, 3 C 15/03, hielt eine
// Ablesung am 20.02. für zu spät. Der Kommentar bei Haufe: „In den Wintermonaten ist eine Abweichung
// von einem Monat grundsätzlich als nicht zulässig anzusehen.“ Daraus die Warngrenze: ab einem Monat
// Abweichung, wenn ein Monat von Oktober bis April dazwischen liegt. Literatur, keine Rechtsquelle;
// ⟨Norm offen: VDI 2077⟩.
export type ReadingOffWarning = { readonly months: number; readonly winterMonths: readonly string[] }
export const practiceReadingOffWarning: LawParam<ReadingOffWarning, 'periodStart'> = {
  id: 'practice.reading-off-warning',
  title: 'Warngrenze für Ablesungen neben dem Stichtag',
  norm: 'Kommentar zum Ablesezeitpunkt (Haufe); OLG Schleswig, RE vom 04.10.1990, 4 RE-Miet 1/88',
  timing: 'periodStart',
  versions: [{
    value: { months: 1, winterMonths: ['10', '11', '12', '01', '02', '03', '04'] },
    source: {
      rank: 'interpretation',
      cite: 'Haufe, HeizKV: Ablesung und Abrechnungs- und Verbrauchsinformation, 3 Ablesezeitpunkt',
      url: 'https://www.haufe.de/id/beitrag/heizkv-ablesung-und-abrechnungs-und-verbrauchsinformat-3-ablesezeitpunkt-HI14901091.html',
      retrieved: '2026-10-05',
      checked: 'checked',
    },
    enacted: 'Festlegung von Mietfuchs (Entwurf 15.2 F2, F3); ⟨Norm offen: VDI 2077⟩',
  }],
  describe: (v) => `Warnung ab ${v.months === 1 ? 'einem Monat' : `${v.months} Monaten`} Abweichung, wenn ein Monat von Oktober bis April dazwischen liegt`,
}

// Verdunster (Heizung PR 12, Entwurf 3.5, 4.3, 8.1): Eine Zwischenablesung empfiehlt die
// Arbeitsgemeinschaft Heiz- und Wasserkostenverteilung nur, wenn seit der Hauptablesung 400 bis 800 ‰
// der Gradtagszahlen vergangen sind; sonst wird nach Gradtagen geteilt. Kein Rechtswert und keine
// Rechnung in Mietfuchs: Verdunster wertet der Ablesedienst aus, und Mietfuchs nennt die Regel nur im
// Lexikon.
export const practiceEvaporatorWindow: LawParam<{ readonly min: number; readonly max: number }, 'periodStart'> = {
  id: 'practice.evaporator-window',
  title: 'Zwischenablesung bei Verdunstern',
  norm: 'Empfehlung der Arbeitsgemeinschaft Heiz- und Wasserkostenverteilung (keine Rechtsnorm)',
  timing: 'periodStart',
  versions: [{
    value: { min: 400, max: 800 },
    source: {
      rank: 'practice',
      cite: 'Berliner Mieterverein, Info 73: Empfehlung der Arbeitsgemeinschaft Wärmemessdienste, eine Zwischenablesung bei Verdunstern sei sinnvoll zwischen 400 und 800 ‰ der Gradtagszahlen',
      url: 'https://www.berliner-mieterverein.de/recht/infoblaetter/info-73-heizkostenabrechnung-worauf-achten-beim-mieterwechsel-zwischenablesung-und-gradtagszahlentabelle.htm',
      retrieved: '2026-10-05',
      checked: 'checked',
    },
    enacted: 'Empfehlung der ARGE Heiz- und Wasserkostenverteilung, wiedergegeben 2026',
  }],
  describe: (v) => `${v.min} bis ${v.max} ‰ der Gradtagszahlen seit der Hauptablesung`,
}

// **Allgemeinverbrauch über dem Bezugszähler (#98, Entwurf 2026-11-04-virtuelle-zaehler-design.md, „Recht und
// Hinweise“).** Messen alle Einheiten der Gruppe, ist der Rest des Bezugszählers eine Messdifferenz. Eine gesetzliche
// Grenze gibt es nicht; nach dem Orientierungssatz von LG Braunschweig, Urteil vom 22.12.1998, 6 S 163/98 (WuM 1999,
// 294), darf der Vermieter eine Differenz bis 20 % umlegen, eine darüber schließt jede Umlage der Unterschiedsmenge aus
// (gelesen bei Haufe am 05.11.2026). Ebenso, nur aus zweiter Hand, AG Mitte, 20 C 394/06. Mietfuchs rechnet mit dem Rest
// trotzdem und warnt darüber (`meter.rest-high`); ein Prüfwert, kein Rechenwert. Bei einer Gruppe ohne Zähler ist der
// Rest kein Messfehler, dort wird nicht gefragt.
export const practiceMeterRestHigh: LawParam<number, 'periodStart'> = {
  id: 'practice.meter-rest-high',
  checkOnly: true,
  title: 'Warngrenze für den Allgemeinverbrauch bei ganz gemessener Gruppe',
  norm: 'Instanzrechtsprechung, LG Braunschweig, Urteil vom 22.12.1998, 6 S 163/98',
  timing: 'periodStart',
  versions: [{
    value: 20,
    source: {
      rank: 'court',
      cite: 'LG Braunschweig, Urteil vom 22.12.1998, 6 S 163/98, Orientierungssatz',
      url: 'https://www.haufe.de/id/entscheidung/lg-braunschweig-urteil-vom-22121998-6-s-16398-HI538299.html',
      retrieved: '2026-11-05',
      checked: 'checked',
    },
    enacted: 'Festlegung von Mietfuchs (#98) nach LG Braunschweig, 6 S 163/98',
  }],
  describe: (v) => `Warnung ab mehr als ${v} % Allgemeinverbrauch`,
}

// **Buchung nach dem Eingang (#334, Entwurf E3).** Der Zahlungsdienstleister des Empfängers hat den Betrag „unverzüglich
// verfügbar zu machen, nachdem“ er eingegangen ist; nur die Wertstellung muss spätestens an dem Geschäftstag liegen, an
// dem er eingegangen ist (§ 675t Abs. 1 Sätze 1 und 2 BGB, gelesen am 07.11.2026). Mietfuchs kennt nur das Buchungsdatum,
// nicht die Wertstellung, und ein Buchungstag nach dem Eingang ist nicht ausgeschlossen. Auslegung von Mietfuchs: ein
// Geschäftstag für die Buchung. `eventDate`: gefragt am Fälligkeitstag.
export const practiceCreditBookingDays: LawParam<number, 'eventDate'> = {
  id: 'practice.credit-booking-days',
  title: 'Buchung einer eingegangenen Überweisung',
  norm: 'Auslegung zu § 675t Abs. 1 BGB',
  timing: 'eventDate',
  versions: [{
    value: 1,
    source: {
      rank: 'interpretation',
      cite: 'Auslegung zu § 675t Abs. 1 Sätze 1 und 2 BGB (unverzüglich verfügbar, Wertstellung spätestens am Geschäftstag des Eingangs)',
      url: 'https://www.gesetze-im-internet.de/bgb/__675t.html',
      retrieved: '2026-11-07',
      checked: 'adopted',
    },
    enacted: 'Festlegung von Mietfuchs (#334, Entwurf E3)',
  }],
  describe: (v) => (v === 1 ? 'ein Geschäftstag für die Buchung nach dem Eingang' : `${v} Geschäftstage für die Buchung nach dem Eingang`),
}

// **Tage ohne Geschäftsbetrieb der Banken (#334, Entwurf E3).** Geschäftstag ist ein Tag, an dem der beteiligte
// Zahlungsdienstleister den Geschäftsbetrieb unterhält (§ 675n Abs. 1 Satz 4 BGB). Der 24. und der 31. Dezember sind keine
// gesetzlichen Feiertage; dass viele Banken dort keinen Geschäftsbetrieb unterhalten, ist eine Annahme aus der Praxis.
// Mietfuchs zählt sie deshalb nicht als Bankgeschäftstag, das verschiebt den erwarteten Eingang nur nach hinten.
// `eventDate`: gefragt an dem Tag, der Bankgeschäftstag sein soll. Tage als 'MM-TT'.
export const practiceBankClosedDays: LawParam<readonly string[], 'eventDate'> = {
  id: 'practice.bank-closed-days',
  title: 'Tage ohne Geschäftsbetrieb der Banken',
  norm: 'Annahme aus der Praxis zu § 675n Abs. 1 Satz 4 BGB',
  timing: 'eventDate',
  versions: [{
    value: ['12-24', '12-31'],
    source: {
      rank: 'practice',
      cite: 'Annahme aus der Praxis: kein Geschäftsbetrieb vieler Banken am 24. und 31. Dezember (keine gesetzlichen Feiertage)',
      url: 'https://www.gesetze-im-internet.de/bgb/__675n.html',
      retrieved: '2026-11-07',
      checked: 'adopted',
    },
    enacted: 'Festlegung von Mietfuchs (#334, Entwurf E3)',
  }],
  describe: (v) => `kein Bankgeschäftstag: ${v.map((d) => `${d.slice(3, 5)}.${d.slice(0, 2)}.`).join(' und ')}`,
}

// **Ende der Einwendungsfrist am Monatsende** (#190, Entwurf docs/superpowers/specs/2026-11-12-fristen-design.md,
// Abschnitt Recht). § 556 Abs. 3 Satz 5 BGB lässt die Frist „bis zum Ablauf des zwölften Monats nach Zugang“ laufen.
// Ob damit der Tag gleicher Zahl (§ 188 Abs. 2 BGB) oder das Ende des zwölften Kalendermonats gemeint ist, ist strittig. Das
// LG Frankfurt (Oder) rechnet bis zum Monatsende (Urteil vom 20.11.2012, 16 S 47/12, gelesen am 23.12.2026: Zugang am
// 08.10.2010, Ende am 31.10.2011) und nennt selbst Gegenstimmen; die Vorinstanz hatte tagegenau gerechnet. Der Vermieter
// verlässt sich auf den Ablauf; Mietfuchs nimmt deshalb das spätere der beiden Enden, den Monatsletzten.
export const practiceObjectionEndOfMonth: LawParam<boolean, 'eventDate'> = {
  id: 'practice.objection-end-of-month',
  title: 'Einwendungsfrist endet am Monatsletzten',
  norm: 'Auslegung von § 556 Abs. 3 Satz 5 BGB',
  timing: 'eventDate',
  versions: [{
    value: true,
    source: {
      rank: 'interpretation',
      cite: '§ 556 Abs. 3 Satz 5 BGB; LG Frankfurt (Oder), Urteil vom 20.11.2012, 16 S 47/12 (Ende des Kalendermonats), strittig; gewählt ist das spätere Ende',
      url: 'https://gerichtsentscheidungen.brandenburg.de/gerichtsentscheidung/7317',
      retrieved: '2026-12-23',
      checked: 'adopted',
    },
    enacted: 'Festlegung von Mietfuchs (#190)',
  }],
  describe: (v) => (v ? 'die Frist endet am letzten Tag des zwölften Monats nach Zugang' : 'die Frist endet am Tag gleicher Zahl'),
}

// **Rundung der neuen Miete** (#191, Entwurf R11, Recherche O1). Gesetz und BGH regeln keine Rundung; gerechnet wird
// exakt im Verhältnis und die neue Miete auf den Cent abgerundet, bei Erhöhung wie bei Senkung. So liegt sie nie über
// dem Zulässigen bzw. Geschuldeten (kein Nachteil des Mieters, § 557b Abs. 5, § 558 Abs. 6 BGB). Eine Auslegung.
// Dieselbe Regel gilt für Zu- und Abschläge in Prozent des Ausgangswerts (#831): je Merkmal auf den Cent abgerundet, ein
// Zuschlag also ab, ein Abschlag auf; § 558 Abs. 2 BGB regelt auch dort keine Rundung, ebenfalls eine Auslegung.
export const practiceRentIncreaseRounding: LawParam<'floor-cent', 'eventDate'> = {
  id: 'practice.rent-increase-rounding',
  title: 'Rundung der neuen Miete',
  norm: 'Auslegung zu §§ 557b, 558 BGB',
  timing: 'eventDate',
  versions: [{
    value: 'floor-cent',
    source: {
      rank: 'interpretation',
      cite: '§§ 557b, 558 BGB regeln keine Rundung; BGH VIII ZR 177/03 und VIII ZR 291/16 rechnen auf den Cent ohne Regel',
      url: 'https://www.gesetze-im-internet.de/bgb/__558.html',
      retrieved: '2026-11-20',
      checked: 'adopted',
    },
    enacted: 'Festlegung von Mietfuchs (#191)',
  }],
  describe: () => 'die neue Miete wird auf den Cent abgerundet',
}

// **Reihe des Verbraucherpreisindex** (#191, Entwurf R9). Die Indexmiete folgt dem Verbraucherpreisindex für Deutschland
// (BGH VIII ZR 291/16 Rn. 12), Monatswerte aus der beim Zugang aktuellen Reihe (VIII ZR 42/20 Rn. 28, 34, 43 bis 45), zurzeit
// GENESIS-Tabelle 61111-0002, Basis 2020 = 100. Wechselt das Statistische Bundesamt die Basis, kommt eine neue Fassung.
export const practiceVpiSeries: LawParam<{ readonly table: string; readonly base: number }, 'eventDate'> = {
  id: 'practice.vpi-series',
  title: 'Reihe des Verbraucherpreisindex',
  norm: '§ 557b Abs. 1 BGB, Statistisches Bundesamt',
  timing: 'eventDate',
  versions: [{
    value: { table: '61111-0002', base: 2020 },
    source: {
      rank: 'practice',
      cite: 'Statistisches Bundesamt, GENESIS-Online, Tabelle 61111-0002, Verbraucherpreisindex nach Monaten, Basis 2020 = 100',
      url: 'https://genesis.destatis.de/datenbank/online/statistic/61111/table/61111-0002',
      retrieved: '2026-11-20',
      checked: 'adopted',
    },
    enacted: 'Basis 2020 seit dem Berichtsmonat Januar 2023',
  }],
  describe: (v) => `Verbraucherpreisindex, Tabelle ${v.table}, Basis ${v.base} = 100`,
}

// **Abstand zwischen Verkaufsvertrag und Übergang** (#802, Archivieren, Rechtsgrundlagen 2026-12-05 Abschnitt 3.3): Kennt
// Mietfuchs den Tag des Verkaufsvertrags nicht, misst es mit dem Übergang von Nutzen und Lasten, der meist danach liegt.
// Damit der Hinweis zu § 23 EStG nicht fehlt, kommt er dann schon bis zu so vielen Monaten nach den zehn Jahren. Eine
// Festlegung von Mietfuchs, kein Recht.
export const practicePrivateSaleMarginMonths: LawParam<number, 'periodStart'> = {
  id: 'practice.private-sale-margin-months',
  title: 'Spielraum ohne Tag des Verkaufsvertrags',
  norm: 'Festlegung zu § 23 Abs. 1 Satz 1 Nr. 1 EStG',
  timing: 'periodStart',
  versions: [{
    value: 12,
    source: {
      rank: 'interpretation',
      cite: 'Festlegung von Mietfuchs: Der Abstand zwischen Verkaufsvertrag und Übergang von Nutzen und Lasten ist unbekannt',
      url: 'https://www.gesetze-im-internet.de/estg/__23.html',
      retrieved: '2026-12-05',
      checked: 'adopted',
    },
    enacted: 'Festlegung von Mietfuchs (#802)',
  }],
  describe: (v) => `Hinweis ohne Tag des Verkaufsvertrags bis ${v} Monate nach den zehn Jahren`,
}

// **Kleinreparaturklausel: Warnschwellen (#982, Entwurf docs/superpowers/specs/2026-12-18-kleinreparatur-design.md).**
// Nur selbst gelesene Fundstellen (Durchsicht M3, gelesen am 18.12.2026):
//   - BGH VIII ZR 91/88 (Haufe, Volltext): 100 DM je Reparatur „unter den gegenwärtigen wirtschaftlichen Verhältnissen“
//     nicht beanstandet; für die Jahresgrenze referiert er aus dem Schrifttum „300 DM bis zu 8 % der Jahresmiete“, ohne zu
//     beanstanden, und lässt die Form der Grenze offen.
//   - AG Neukölln 10 C 332/12 (ra-kotz.de): 120 € je Reparatur und 6 % der Jahresnettomiete wirksam; zitiert AG Würzburg
//     13 C 670/10 (WuM 2010, 561) mit 110 € und 8 % der Jahresgrundmiete als wirksam.
//   - AG Bingen 25 C 19/13 (ra-kotz.de): 120 € je Reparatur unwirksam, zulässig 75 bis 100 €.
// Eine gesicherte Obergrenze gibt es nicht. Mietfuchs rechnet nach dem Vertrag und warnt über 100 € je Reparatur (120 €
// ist strittig) und über 8 % der Jahresmiete (bis 8 % gehalten).
export const practiceSmallRepairPerRepair: LawParam<number, 'eventDate'> = {
  id: 'practice.small-repair-per-repair',
  title: 'Kleinreparatur: Grenze je Reparatur, ab der Mietfuchs warnt',
  norm: 'Auslegung zu § 307 Abs. 1 BGB',
  timing: 'eventDate',
  versions: [{
    value: 10000,
    source: {
      rank: 'interpretation',
      cite: 'AG Bingen, Urteil vom 04.04.2013, 25 C 19/13 (120 € je Reparatur unwirksam, zulässig 75 bis 100 €)',
      url: 'https://www.ra-kotz.de/kleinreparaturklausel-obergrenze-fuer-mieter-tragende-einzelreparaturen.htm',
      retrieved: '2026-12-18',
      checked: 'adopted',
    },
    enacted: 'Festlegung von Mietfuchs (#982)',
  }],
  describe: (v) => `Warnung über ${(v / 100).toLocaleString('de-DE')} € je Reparatur`,
}

export const practiceSmallRepairYearPercent: LawParam<number, 'eventDate'> = {
  id: 'practice.small-repair-year-percent',
  title: 'Kleinreparatur: Jahresgrenze in Prozent der Jahresmiete, ab der Mietfuchs warnt',
  norm: 'Auslegung zu § 307 Abs. 1 BGB',
  timing: 'eventDate',
  versions: [{
    // in Zehntelprozent
    value: 80,
    source: {
      rank: 'interpretation',
      cite: 'AG Neukölln, Urteil vom 05.06.2013, 10 C 332/12 (6 % gehalten), mit AG Würzburg, Urteil vom 17.05.2010, 13 C 670/10 (8 % gehalten)',
      url: 'https://www.ra-kotz.de/kleinreparaturklausel-fuer-erfolglose-wartung-durchlauferhitzers.htm',
      retrieved: '2026-12-18',
      checked: 'adopted',
    },
    enacted: 'Festlegung von Mietfuchs (#982)',
  }],
  describe: (v) => `Warnung über ${(v / 10).toLocaleString('de-DE')} % der Jahresmiete`,
}
