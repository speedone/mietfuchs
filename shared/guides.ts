// Anleitungen je Vermietungsart (#164): Das Lexikon erklärt, was ein Begriff bedeutet; eine
// Anleitung sagt, wie man eine bestimmte Lage in Mietfuchs anlegt und was daraus wird. Jede hat
// dieselbe Gliederung: Trifft das auf Sie zu? · So legen Sie es an · Was Mietfuchs daraus macht ·
// Worauf Sie achten müssen · Was Mietfuchs (noch) nicht kann.
//
// Liegt in shared/ neben dem Lexikon, weil der Server die Beispiele nachrechnet
// (server/test/guides.test.ts) und der Client sie zeigt. Maßstab wie beim Lexikon: nur, was
// Mietfuchs heute kann; eine Rechtsaussage nur mit Norm (`caveats[].norm`), die an der Quelle
// geprüft ist; Zahlenbeispiele so, dass der Test sie mit der Berechnung nachrechnen kann. Text in
// „…“ in den Schritten und unter „Was Mietfuchs daraus macht“ ist eine Beschriftung der
// Oberfläche und muss dort wörtlich so stehen; der Test prüft das.

import type { TermId } from './glossary.ts'
// Rechtszahlen aus dem Rechtsregister (Heizung PR 1), in der Fassung von `LAW_AS_OF` wie im Lexikon.
import { hkvConsumptionShare, hkvConsumptionShareForced, hkvCutInformation, hkvCutNotByConsumption, hkvEstimateThreshold, hkvRenewableExemption } from './law/heizkostenv.ts'
import { germanDate, LAW_AS_OF, valueAt } from './law/register.ts'
import { dayAfter } from './time/day.ts'
import { bgbRentCap, bgbRentIncreaseConsent, bgbRentIncreaseLockMonths, bgbRentIncreaseWaitMonths } from './law/bgb-betrkv.ts'
import { co2CutMissing, co2FirstPeriodStart } from './law/co2kostaufg.ts'
import { ustgEInvoiceTransition, ustgInvoiceDueMonths, ustgSmallInvoiceLimit } from './law/ustg.ts'
import { LOAN_INTEREST_NOTE, LOAN_INTEREST_SPLIT_NOTE } from './surplusYears.ts'
import { LOAN_ESTIMATE_LIMITS } from './loans.ts'
import { ENCLOSED_SELF_USED, enclosedCondition, enclosedWay } from './co2Probe.ts'
import { COMBINED_LINE_NORM, COMBINED_LINE_RISK, INCLUDES_WATER_LABEL, INCLUDES_WATER_SUFFIX } from './includesWater.ts'

const SHARE = valueAt(hkvConsumptionShare, LAW_AS_OF)
const CUT = valueAt(hkvCutNotByConsumption, LAW_AS_OF)
// Heizung PR 10: der Pflichtanteil nach § 7 Abs. 1 Satz 2 HeizkostenV, aus dem Register.
const FORCED = valueAt(hkvConsumptionShareForced, LAW_AS_OF)
const ESTIMATE_THRESHOLD = valueAt(hkvEstimateThreshold, LAW_AS_OF)
const INFO_CUT = valueAt(hkvCutInformation, LAW_AS_OF)
// Heizung PR 6: die Kürzung bei fehlender CO₂-Aufteilung (§ 7 Abs. 4 CO2KostAufG) und der Beginn der
// Aufteilung (§ 11 Abs. 2 Satz 1) aus dem Register.
const CO2_CUT = valueAt(co2CutMissing, LAW_AS_OF)
// Mieterhöhung (#191): Kappungsgrenze, Zustimmungs- und Klagefrist, Warte- und Sperrfrist
const RENT_CAP = valueAt(bgbRentCap, LAW_AS_OF)
const RENT_CONSENT = valueAt(bgbRentIncreaseConsent, LAW_AS_OF)
const RENT_WAIT_MONTHS = valueAt(bgbRentIncreaseWaitMonths, LAW_AS_OF)
const RENT_LOCK_MONTHS = valueAt(bgbRentIncreaseLockMonths, LAW_AS_OF)
const CO2_FROM = germanDate(co2FirstPeriodStart())
// Heizung PR 11: seit wann Wärmepumpen nicht mehr von der Heizkostenverordnung ausgenommen sind.
const HEAT_PUMP_FROM = germanDate(hkvRenewableExemption.versions.find((v) => v.validFrom !== undefined)?.validFrom ?? '')
// Umsatzsteuer, Stufe 0 (#316): ab wann die Abrechnung 2026 an einen Mieter mit Option eine E-Rechnung sein muss (§ 27 Abs. 38 Nr. 1 UStG).
const E_INVOICE_FROM = germanDate(dayAfter(valueAt(ustgEInvoiceTransition, LAW_AS_OF).otherInvoiceUntil))
// #316, Stufe 1 (S1-9): Grenze der Kleinbetragsrechnung und Frist der Rechnung aus dem Register
const SMALL_INVOICE_EURO = valueAt(ustgSmallInvoiceLimit, LAW_AS_OF)
const INVOICE_DUE_MONTHS = valueAt(ustgInvoiceDueMonths, LAW_AS_OF)
const INVOICE_DUE_WORD = ({ 6: 'sechs' } as Readonly<Record<number, string>>)[INVOICE_DUE_MONTHS] ?? String(INVOICE_DUE_MONTHS)

// Die Seiten, auf die eine Anleitung springen kann. Dieselben Kennungen wie die Navigation;
// client/src/nav.ts prüft beim Übersetzen, dass jede davon dort vorkommt.
export const GUIDE_PAGES = ['stammdaten', 'zaehler', 'kosten', 'mietkonto', 'heizkosten', 'abrechnung', 'steuer', 'einstellungen', 'eingang', 'wartung', 'unterlagen', 'berichte'] as const
export type GuidePage = (typeof GUIDE_PAGES)[number]

export type GuideStep = {
  text: string
  // Die Seite, auf der man es tut; ohne Seite, wenn der Schritt in der Seitenleiste liegt.
  page?: GuidePage
  // Reiter der Seite (#991, etwa `geraete` der Seite wartung); geprüft im Client (nav.ts, uiRules S36), denn die Reiter
  // sind Sache des Clients.
  view?: string
}
export type GuideCaveat = {
  text: string
  // Rechtsgrundlage; Pflicht, sobald der Text eine Rechtsregel nennt.
  norm?: string
}
export type GuideGap = {
  text: string
  // Das Issue, in dem es geplant ist, wo es eines gibt.
  issue?: number
}
// Die Gruppen der Anleitungen auf der Startseite der Hilfe: der Einstieg (#447), das Objekt, Ereignisse im Abrechnungsjahr, die Heizung und
// der Betrieb (Zugriff im Netz, #528). Die Beschriftungen stehen im Client (client/src/helpView.ts).
export const GUIDE_GROUPS = ['start', 'property', 'year', 'heating', 'operation'] as const
export type GuideGroup = (typeof GUIDE_GROUPS)[number]

export type Guide = {
  // die Gruppe, unter der die Anleitung in der Hilfe steht
  group: GuideGroup
  title: string
  // „Trifft das auf Sie zu?“
  applies: string
  // „So legen Sie es an“
  steps: readonly GuideStep[]
  // „Was Mietfuchs daraus macht“
  result: readonly string[]
  // Beispiel mit Zahlen, nachgerechnet in server/test/guides.test.ts
  example: string
  // „Worauf Sie achten müssen“
  caveats: readonly GuideCaveat[]
  // „Was Mietfuchs (noch) nicht kann“
  gaps: readonly GuideGap[]
  // Begriffe zum Nachschlagen
  terms: readonly [TermId, ...TermId[]]
}

const GUIDE_DATA = {
  // #447: der Einstieg. Von der leeren Installation bis zur versendeten Abrechnung, in der Reihenfolge der Arbeit.
  firstSettlement: {
    group: 'start',
    title: 'Die erste Abrechnung von Anfang bis Ende',
    applies: 'Sie haben Mietfuchs gerade eingerichtet und möchten zum ersten Mal eine Betriebskostenabrechnung erstellen, im Alltag oft Nebenkostenabrechnung genannt. Diese Anleitung führt in der Reihenfolge der Arbeit durch alle Seiten, am Beispiel eines Hauses mit Mietwohnungen; Besonderheiten wie eine Eigentumswohnung oder die Heizung haben eigene Anleitungen.',
    steps: [
      { page: 'einstellungen', view: 'briefe', text: 'Beginnen Sie mit sich selbst: Tragen Sie in der Karte „Vermieter & Zahlung“ unter „Name des Vermieters“ Ihren Namen ein, dazu die „IBAN für Nachzahlungen“ und die „Anschrift des Vermieters“, und klicken Sie auf „Speichern“. Der Name steht als Absender und Unterschrift im Anschreiben, das Konto nennt es bei einer Nachzahlung.' },
      { page: 'stammdaten', view: 'objekt', text: 'Klicken Sie in der Karte „Objekt“ auf „✎ Bearbeiten“, tragen Sie Bezeichnung, Adresse und Bundesland des Hauses ein und klicken Sie auf „Speichern“.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Legen Sie mit „+ Wohnung anlegen“ jede Wohnung des Hauses mit ihrer Wohnfläche an, auch eine, in der Sie selbst wohnen („Eigennutzung - Anteil trägt der Vermieter“). Tragen Sie bei dieser Wohnung auch „Personen im eigenen Haushalt“ ein, sonst tragen die Mieter bei Kosten nach Personenzahl Ihren Anteil mit, und neben einer leeren Wohnung setzt die Anlage V zu viel als privat an.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Legen Sie je Mieter mit „+ Mietverhältnis anlegen“ ein Mietverhältnis an: Wohnung, Name, „Einzug“, Personenzahl, die monatliche Vorauszahlung auf die Betriebskosten, wie sie im Mietvertrag steht, und unter „Kaltmiete je Monat“ die Kaltmiete. Die Abrechnung rechnet die Vorauszahlung laut Vertrag an; die Kaltmiete braucht sie nicht, wohl aber das Mietkonto für das Soll jedes Monats und die Steuerübersicht, die damit die Mieteinnahmen auf Miete und Umlagen aufteilt. Führen Sie Ihre Mieter bisher in einer Tabelle, liest „Mietverhältnisse einlesen“ sie aus einer CSV-Datei ein.' },
      { page: 'zaehler', text: 'Haben die Wohnungen Wasserzähler, legen Sie sie jetzt an, noch vor den Kosten: mit „+ Zähler anlegen“ je Wohnung einen Zähler, dann mit „+ Ablesung anlegen“ den Stand zu Jahresbeginn (31.12. des Vorjahres) und zum Jahresende (31.12.). Erst mit Wohnungszählern steht bei den Kosten der Schlüssel „nach Verbrauch (Zähler)“ zur Wahl. Führen Sie die Stände bisher in einer Tabelle, liest „Zählerstände einlesen“ sie aus einer CSV-Datei ein. Die Stände aller Zähler zu einem Tag tragen Sie mit „Stände zu einem Stichtag erfassen“ in einem Fenster ein. Ohne Zähler überspringen Sie diesen Schritt.' },
      { page: 'kosten', view: 'positionen', text: 'Erfassen Sie jede Rechnung des Jahres mit „+ Kostenposition anlegen“: Kostenart, Betrag und Umlageschlüssel. Das geht von Hand und ohne Datei; den Schlüssel schlägt Mietfuchs je Kostenart vor. Haben Sie Rechnungen als PDF oder Foto, können Sie sie stattdessen auf der Seite „Eingang“ ablegen.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Tragen Sie im Mietkonto ein, was jeder Mieter gezahlt hat: einzeln mit „+ Zahlung anlegen“ oder, wenn pünktlich gezahlt wurde, mit „Monate als bezahlt erfassen …“; danach nimmt „Rückgängig …“ genau diesen Lauf zurück. Ziehen Sie die Mieten in einem anderen Programm ein, haken Sie stattdessen am Objekt unter „Mieteinzug“ „Die Mieten ziehe ich in einem anderen Programm ein“ an. Die Steuerübersicht zählt als Einnahmen nur, was im Mietkonto als gezahlt steht. Die Abrechnung bleibt bei der Vorauszahlung laut Vertrag und meldet unter „Zu prüfen“ einen Rückstand, sobald Sie Zahlungen erfassen; beim Abschließen fragt sie dann je Mieter, ob die gezahlten oder die vereinbarten Vorauszahlungen angesetzt werden. Brauchen Sie nur die Abrechnung, überspringen Sie diesen Schritt; nötig ist er für die Steuerübersicht und um zu sehen, wer im Rückstand ist.' },
      { page: 'abrechnung', text: 'Auf der Seite Abrechnung stehen unter „Zu prüfen“ Fehler und Warnungen, die übrigen Hinweise unter der Übersicht in der Karte „Hinweise“; „Hier beheben →“ führt zum betroffenen Eintrag. Mit „Ansehen“ öffnen Sie die Abrechnung eines Mieters, „Rechenweg zeigen“ erklärt jede Zeile.' },
      { page: 'abrechnung', text: 'Stimmt alles und liegen alle Rechnungen des Jahres vor, schließen Sie die Abrechnung mit dem Knopf mit dem Schloss ab; die Rückfrage nennt dabei die Warnungen, die noch unter „Zu prüfen“ stehen. Danach ändert sich der Stand nicht mehr.' },
      { page: 'abrechnung', text: 'Drucken Sie mit „🖨 Drucken / PDF“ alle Abrechnungen oder die eines Mieters, auf Wunsch mit Anschreiben. Im Druckdialog lässt sich statt eines Druckers ein PDF wählen. Im Programmfenster speichert „Alle als PDF speichern …“ im Fenster „Drucken“ je Mieter eine Datei in einen Ordner, den Sie wählen.' },
      { page: 'abrechnung', text: 'Ist die Abrechnung an die Mieter gegangen, klicken Sie „Als versendet markieren“ und speichern das Datum des Versands; nach ihm richtet sich die Frist. Bekommt ein Mieter sie an einem anderen Tag oder noch nicht, tragen Sie das mit „Versand …“ in seiner Zeile ein. Widerspricht später ein Mieter, halten Sie das unter „Mehr“ mit „Einwendung eintragen“ fest.' },
      { page: 'einstellungen', view: 'daten', text: 'Sichern Sie zum Schluss Ihre Daten: In der Karte „Daten & Sicherung“ lädt „Backup herunterladen (ZIP)“ die Datenbank samt Belegen als eine Datei herunter. Legen Sie sie auf einen anderen Datenträger.' },
    ],
    result: [
      'Das Cockpit zeigt unter „Fertigstellung“, was noch fehlt, nach dem Abschluss unter „Nach dem Abschluss“, was noch zu tun ist (Versand, Übernahme der Vorauszahlung); der Knopf darunter führt zum nächsten Schritt.',
      'Jede Rechnung wird centgenau auf die Wohnungen verteilt. Was auf eine selbstgenutzte oder leerstehende Wohnung entfällt, bleibt bei Ihnen und steht auf der Seite Abrechnung in der Karte „Kontrolle“ unter „Vermieteranteil (nicht umgelegt)“.',
      'Je Mieter stellt die Abrechnung den Kosten die Vorauszahlungen gegenüber und nennt Guthaben oder Nachzahlung.',
      'Eine abgeschlossene Abrechnung bleibt, wie sie ist, auch wenn Sie später Stammdaten oder Kosten ändern. Jede Seite mit Zahlen dieses Zeitraums sagt dann, welchen Stand sie zeigt und um wie viel die heutige Rechnung je Mieter abweicht, mit einem Knopf zur Seite Abrechnung.',
    ],
    example: 'Drei Wohnungen mit 60, 80 und 100 m², zusammen 240 m². Grundsteuer 1.200 € nach Wohnfläche: 300 €, 400 € und 500 €. Sach- und Haftpflichtversicherung 960 € nach Wohnfläche: 240 €, 320 € und 400 €. Jeder Mieter zahlt 60 € Vorauszahlung im Monat, im Jahr 720 €. Die erste Wohnung trägt 540 € und bekommt 180 € zurück, die zweite trägt 720 € und ist ausgeglichen, die dritte trägt 900 € und zahlt 180 € nach.',
    caveats: [
      { text: 'Die Abrechnung muss dem Mieter spätestens bis zum Ablauf des zwölften Monats nach Ende des Abrechnungszeitraums zugehen; danach können Sie eine Nachzahlung in der Regel nicht mehr verlangen.', norm: '§ 556 Abs. 3 Satz 2 und 3 BGB' },
      { text: 'Ist im Mietvertrag nichts anderes vereinbart, werden die Betriebskosten vorbehaltlich anderweitiger Vorschriften nach dem Anteil der Wohnfläche umgelegt. Betriebskosten, die von einem erfassten Verbrauch oder einer erfassten Verursachung durch die Mieter abhängen, etwa Wasser mit Wohnungszählern, sind nach einem Maßstab umzulegen, der dem unterschiedlichen Verbrauch oder der unterschiedlichen Verursachung Rechnung trägt. Für die Kosten einer zentralen Heizung und zentralen Warmwasserversorgung gilt die Heizkostenverordnung.', norm: '§ 556a Abs. 1 Satz 1 und 2 BGB; § 1 Abs. 1 HeizkostenV' },
      { text: 'Verwaltungskosten, Reparaturen und Instandhaltung sind keine Betriebskosten. Erfassen Sie solche Rechnungen, wenn überhaupt, mit der Kostenart „Nicht umlagefähig“.', norm: '§ 1 Abs. 2 BetrKV' },
      { text: 'Mietfuchs sieht nicht, ob alle Rechnungen des Jahres erfasst sind; das wissen nur Sie. Vergleichen Sie vor dem Abschließen mit Ihrem Ordner oder dem Kontoauszug.' },
      // #945
      { text: 'Zahlt ein Mieter per Lastschrift, wählen Sie bei seinem Mietverhältnis als „Zahlungsweg“ „Lastschrift (SEPA-Mandat)“. Dann kündigt das Anschreiben eine Nachzahlung als Einzug mit Betrag und Tag an, statt um Überweisung zu bitten. Der Tag des Einzugs rechnet ab dem Datum des Briefs. Verschicken Sie den Brief an diesem Tag, oder tragen Sie das Versanddatum ein. Fällig wird die Nachzahlung mit Zugang der Abrechnung; als Vorabankündigung muss sie spätestens 14 Kalendertage vor dem Einzug hinausgehen, wenn Sie mit dem Mieter nichts anderes vereinbart haben. Einziehen dürfen Sie nur, wenn sein Mandat die Nachzahlung umfasst.', norm: 'BGH, Urteil vom 28.05.2008, VIII ZR 261/07 (Fälligkeit); SEPA Core Direct Debit Scheme Rulebook (EPC016-06), PT-04.02 (Vorabankündigung)' },
      // #1038
      { text: 'Nennt Ihr Anschreiben statt der Frist in Tagen ein Datum ({Zahlungstag}), rechnet Mietfuchs es ab dem Datum des Briefs. Bemessen Sie die Zahlungsfrist dann großzügig, etwa 30 Tage, und verschicken Sie den Brief an seinem Datum; die Erstattung eines Guthabens dürfen Sie kurz bemessen. Ein Datum im Brief setzt einen Wohnungsmieter nicht ohne Mahnung in Verzug; ein gewerblicher Mieter kommt spätestens 30 Tage nach Fälligkeit und Zugang der Abrechnung in Verzug, auch ohne Mahnung.', norm: 'BGH, Urteil vom 28.05.2008, VIII ZR 261/07 (Fälligkeit mit Zugang); BGH, Urteil vom 25.10.2007, III ZR 91/07 (kein Verzug ohne Mahnung bei einseitig bestimmtem Tag); § 286 Abs. 3 BGB (Entgeltforderung, 30 Tage nach Fälligkeit und Zugang)' },
      // #1050
      { text: 'Wählen Sie den Monat der neuen Vorauszahlung so, dass er im folgenden Abrechnungszeitraum liegt. Ein späterer Monat ist zulässig, aber die nächste Abrechnung kann dann schon eine eigene Anpassung ab einem früheren Monat ankündigen, und ab dem späteren Monat stünde wieder der ältere Betrag in der Staffel; Mietfuchs weist im Fenster „Anschreiben bearbeiten“ und beim Übernehmen in die Staffel darauf hin.', norm: '§ 560 Abs. 4 BGB; BGH, Urteil vom 28.09.2011, VIII ZR 294/10, Rn. 12 und 15' },
      { text: 'Ein Backup liegt nur dort, wo Sie es ablegen. Sichern Sie nach jeder Abrechnung, und nicht nur auf demselben Rechner.' },
    ],
    gaps: [
      { text: 'Mietfuchs verschickt nichts: Sie drucken die Abrechnung oder speichern sie als PDF und senden sie selbst.' },
      { text: 'Diese Anleitung lässt die Heizkosten aus. Bei einer Zentralheizung kommen die Abrechnung eines Messdienstes oder die eigene Heizkostenabrechnung dazu; beides beschreiben die Anleitungen zur Heizung.' },
    ],
    terms: ['allocationKey', 'prepayment', 'distributionBasis', 'notAllocable', 'ownShare', 'directDebit'],
  },
  granny: {
    group: 'property',
    title: 'Haus mit Einliegerwohnung oder Zweifamilienhaus mit Eigennutzung',
    applies: 'Sie wohnen selbst im Haus und vermieten eine zweite Wohnung darin, etwa eine Einliegerwohnung. Mietfuchs rechnet dann nur mit Ihrer Mietpartei ab, Ihren eigenen Anteil tragen Sie selbst.',
    steps: [
      { page: 'stammdaten', view: 'objekt', text: 'Klicken Sie in der Karte „Objekt“ auf „✎ Bearbeiten“, tragen Sie Bezeichnung und Adresse ein und klicken Sie auf „Speichern“.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Legen Sie mit „+ Wohnung anlegen“ Ihre eigene Wohnung an: Wohnfläche eintragen, bei „Nutzung“ die Auswahl „Eigennutzung - Anteil trägt der Vermieter“ wählen und unter „Personen im eigenen Haushalt“ die Zahl der Bewohner eintragen.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Legen Sie die Einliegerwohnung ebenso an, mit der Nutzung „vermietet - Anteil trägt der Mieter“, und danach im Reiter „Mietverhältnisse“ mit „+ Mietverhältnis anlegen“ die Mieterin mit Einzug, Personenzahl, Kaltmiete und Vorauszahlung.' },
      { page: 'zaehler', text: 'Hat nur die Einliegerwohnung einen eigenen Wasserzähler, legen Sie mit „+ Zähler anlegen“ zwei Zähler an: den Zähler des Hauses mit der Zuordnung „Haus (Hauptzähler)“ und den Zwischenzähler mit der Zuordnung zur Einliegerwohnung. Für jedes Jahr braucht jeder Zähler zwei Stände: zu Jahresbeginn (31.12. des Vorjahres) und zum Jahresende (31.12.); tragen Sie sie mit „+ Ablesung anlegen“ ein.' },
      { page: 'kosten', view: 'positionen', text: 'Erfassen Sie die Rechnungen mit „+ Kostenposition anlegen“. Das Wasser verteilen Sie mit dem Umlageschlüssel „nach Verbrauch (Zähler)“ und dem Zählertyp „Kaltwasser“.' },
      { page: 'kosten', view: 'positionen', text: 'Reparaturen erfassen Sie als „Nicht umlagefähig“. Unter „Betrifft (für die Steuer)“ ordnen Sie eine Reparatur, die nur eine Wohnung betrifft, dieser Wohnung zu; für Dach, Fassade oder Heizung bleibt „das ganze Gebäude (nach Fläche)“ stehen. Buchen Sie die Rechnung aus dem Eingang, wählen Sie die Wohnung dort schon in der Zeile oder im Fenster „Alle Zeilen als eine Position anlegen“.' },
      { page: 'steuer', text: 'Für die Anlage V drucken Sie die Steuerübersicht: im Browser mit „🖨 Drucken / PDF“, wo sich im Druckdialog auch ein PDF wählen lässt, im Programmfenster mit „🖨 Drucken“ oder als Datei mit „Als PDF speichern …“.' },
      { page: 'unterlagen', text: 'Die Belege dazu lädt die Seite „Unterlagen“ in der Ansicht „Nach Kostenart“ mit „🧾 Belege für die Steuer (ZIP)“, geordnet nach den Gruppen der Anlage V; die Übersicht darin nennt je Position den privaten und den abziehbaren Teil wie die Steuerübersicht, eine zweite Tabelle die Einnahmen je Mietverhältnis nach den Zeilen der Anlage V.' },
    ],
    result: [
      'Ihre Wohnung zählt in die Verteilbasis. Nach Fläche, Wohneinheiten und Personen trägt die Mieterin nur ihren Teil, der Rest ist Ihr Eigenanteil. Er steht auf der Seite Abrechnung in der Karte „Kontrolle“ unter „Vermieteranteil (nicht umgelegt)“ mit dem Grund „Eigennutzung“.',
      'Beim Wasser gilt der Hauptzähler als Grundlage: Die Mieterin zahlt ihren gemessenen Verbrauch, der Rest des Hauptzählers ist Ihr Eigenanteil.',
      'Die Steuerübersicht teilt jede Position in privat und abziehbar: umlagefähige Kosten mit dem Eigenanteil der Abrechnung, nicht umlagefähige nach ihrer Zuordnung oder nach der Fläche. Überschuss und Hauptzahl rechnen mit dem abziehbaren Teil, der Rechenweg steht je Position zum Aufklappen.',
      'Bei der Heizung kennt Mietfuchs die Ausnahme für das Haus mit höchstens zwei Wohnungen, von denen Sie eine selbst bewohnen: Eine Warmmiete oder Pauschale ergibt dort keine Warnung.',
    ],
    example: 'Ihre Wohnung hat 120 m², die Einliegerwohnung 60 m², zusammen 180 m². Grundsteuer 900 € nach Wohnfläche: Die Mieterin trägt 300 €, 600 € sind Ihr Eigenanteil. Wasser 600 €, der Hauptzähler zeigt im Jahr 150 m³, der Zwischenzähler der Einliegerwohnung 50 m³: Die Mieterin trägt 200 €, 400 € sind Ihr Eigenanteil. Eine Dachreparatur über 1.800 € ist in der Steuerübersicht zu 60/180 abziehbar, also 600 €; 1.200 € sind privat.',
    caveats: [
      { text: 'In einem Gebäude mit nicht mehr als zwei Wohnungen, von denen Sie eine selbst bewohnen, geht eine Vereinbarung im Mietvertrag der Heizkostenverordnung vor; eine Warmmiete ist hier also möglich. Ohne solche Vereinbarung gilt die Verordnung auch hier.', norm: '§ 2 HeizkostenV' },
      { text: 'Ist im Mietvertrag nichts anderes vereinbart, werden die Betriebskosten vorbehaltlich anderweitiger Vorschriften nach dem Anteil der Wohnfläche umgelegt. Betriebskosten, die von einem erfassten Verbrauch oder einer erfassten Verursachung durch die Mieter abhängen, etwa Wasser, das über Zähler erfasst ist, sind nach einem Maßstab umzulegen, der dem unterschiedlichen Verbrauch oder der unterschiedlichen Verursachung Rechnung trägt.', norm: '§ 556a Abs. 1 Satz 1 und 2 BGB' },
      { text: 'Ihr Eigenanteil ist privat und keine Werbungskosten; Kosten des ganzen Gebäudes sind nur zu dem Teil abziehbar, der auf die vermietete Fläche entfällt.', norm: '§ 9 Abs. 1, § 12 Nr. 1 EStG; BFH, Urteil vom 24.06.2008, IX R 26/06' },
      { text: 'Die Anleitung zur Anlage V bittet darum, bei der ersten verhältnismäßigen Aufteilung den Aufteilungsmaßstab und die Zuordnung in einer gesonderten Aufstellung zu erläutern; dafür taugt der Ausdruck der Steuerübersicht.' },
      { text: 'Lesen Sie Haupt- und Zwischenzähler am selben Tag ab, am besten zum 31.12. Deckt der Hauptzähler nicht das ganze Jahr ab, nimmt Mietfuchs ihn nicht als Grundlage und warnt.' },
    ],
    gaps: [
      { text: 'Haben Wohnungen verschiedene Geräte (Wärmezähler in der einen, Heizkostenverteiler in der anderen), verlangt die Heizkostenverordnung eine Vorerfassung nach Gruppen; die rechnet Mietfuchs noch nicht. Übernehmen Sie dann die Abrechnung eines Messdienstes als Einzelbeträge (siehe die Anleitung zum Messdienst).' },
      { text: `Die Abschreibung (AfA) rechnet Mietfuchs nicht. ${LOAN_INTEREST_NOTE} ${LOAN_INTEREST_SPLIT_NOTE}` },
    ],
    terms: ['granny', 'ownShare', 'mixedUse', 'mainMeter', 'heatingCostOrdinance'],
  },
  multiFamily: {
    group: 'property',
    title: 'Mehrfamilienhaus, ganz vermietet oder mit eigener Wohnung',
    applies: 'Ihr Haus hat drei oder mehr Wohnungen, die Sie vermieten; vielleicht wohnen Sie selbst in einer davon.',
    steps: [
      { page: 'stammdaten', view: 'objekt', text: 'Klicken Sie in der Karte „Objekt“ auf „✎ Bearbeiten“ und tragen Sie Bezeichnung, Adresse und die Art „Mehrfamilienhaus“ ein.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Legen Sie mit „+ Wohnung anlegen“ alle Wohnungen des Hauses an, auch eine selbstgenutzte („Eigennutzung - Anteil trägt der Vermieter“, mit „Personen im eigenen Haushalt“). Eine Einheit, die gesondert abgerechnet wird, etwa ein Laden, stellen Sie auf „nicht beteiligt - bleibt außen vor“.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Legen Sie je Mieter mit „+ Mietverhältnis anlegen“ ein Mietverhältnis an. Ändert sich später die Personenzahl oder die Vorauszahlung, ergänzen Sie die Staffel mit „+ Änderung ab Datum …“ oder „+ Erhöhung ab Monat …“, statt ein neues Mietverhältnis anzulegen.' },
      { page: 'zaehler', text: 'Legen Sie die Wohnungszähler mit ihrer Wohnung an und, wenn vorhanden, den Hauszähler als „Haus (Hauptzähler)“. Erfassen Sie für jeden Zähler den Stand zu Jahresbeginn (31.12. des Vorjahres) und zum Jahresende (31.12.) mit „+ Ablesung anlegen“. Mit Wohnungszählern steht bei den Kosten der Schlüssel „nach Verbrauch (Zähler)“ zur Wahl. Misst ein Zähler ohne Wohnung nur einen Teil des Hauses, etwa den Allgemeinstrom oder den Garten, wählen Sie bei „Misst dieser Zähler das ganze Haus oder einen Teil?“ den Eintrag „einen Teil des Hauses“. Die Stände aller Zähler zu einem Tag tragen Sie mit „Stände zu einem Stichtag erfassen“ in einem Fenster ein.' },
      { page: 'kosten', view: 'positionen', text: 'Was der Hauptzähler mehr misst als die Wohnungszähler (Treppenhaus, Außenhahn, Messdifferenz), verteilen Sie bei einer Position nach Verbrauch unter „Verbrauch ohne eigenen Zähler“ „im Verhältnis der Zähler“, „nach Fläche“, „nach Personen“ oder „nach Einheiten“. Mit „wie bisher: nach den Wohnungszählern“ geht die Differenz im Verhältnis der Wohnungszähler an die Wohnungen, haben alle bewohnten Wohnungen einen Zähler; fehlt einer der Zähler, tragen Sie den Rest. Die Abrechnung nennt die Differenz dann in einem Hinweis.' },
      { page: 'eingang', text: 'Legen Sie Rechnungen auf der Seite „Eingang“ ab, auch mehrere auf einmal. Ist eine KI eingerichtet, zerlegt Mietfuchs jede in Positionen; eine E-Rechnung (XRechnung als XML-Datei, ZUGFeRD oder Factur-X im PDF) liest er auch ohne KI. Mit „Nur ablegen, ohne Auswertung“ werden sie nur gespeichert. Gespeicherte Belege stehen unter „Ohne Position“; von dort erfassen Sie jeden mit „Von Hand erfassen“ im Kostenformular, ordnen ihn einer Position zu oder lassen ihn mit „Per KI auswerten“ in Positionen zerlegen. Viele auf einmal bearbeiten Sie über die Kästchen vor den Belegen oder „Alle auswählen“: Die Leiste darüber wertet die Auswahl nacheinander aus („Per KI auswerten“, mit „Auswertung abbrechen“), stellt sie mit „Ist keine Rechnung“ zur Bestätigung als Dokument oder löscht sie mit „Löschen …“ nach einer Rückfrage; der Verlauf holt gelöschte Belege mit einem Schritt zurück.' },
      { page: 'kosten', view: 'positionen', text: 'Erfassen Sie jede Rechnung mit Kostenart und Umlageschlüssel. Betrifft eine Rechnung nur einen Teil der Wohnungen, etwa den Aufzug im Hinterhaus, wählen Sie bei der Position „Weitere Optionen: nur bestimmte Wohnungen beteiligen“. Mehrere Positionen ändern Sie gemeinsam über die Kästchen vor den Zeilen: Die Leiste darunter setzt mit „Umlageschlüssel ändern …“ für alle einen Schlüssel ohne weitere Angaben oder löscht sie mit „Löschen …“ nach einer Rückfrage; Positionen einer abgeschlossenen Abrechnung ändern Sie einzeln.' },
      { page: 'kosten', view: 'positionen', text: 'Ab dem zweiten Jahr übernehmen Sie die Positionen des Vorjahres oben rechts (für 2026 heißt der Knopf Aus 2025 übernehmen …). Kostenart, Beschreibung und Umlageschlüssel kommen mit, Sie tragen je Zeile nur den neuen Betrag ein.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Hat das Haus mehrere Hausnummern, tragen Sie an jeder Wohnung die „Anschrift des Eingangs“ ein, etwa „Lindenweg 12a“; Briefe an den Mieter gehen dann dorthin. Verlangt Ihre Gemeinde für die Abfallgebühr die Zahl der Bewohner, zeigt der Bericht „Müllmeldung“ (Seite „Berichte“, oder „Müllmeldung ansehen“ oben rechts im Reiter „Wohnungen“) die Personen je Wohnung und Monat mit Summe je Eingang, zum Drucken und als CSV-Datei; den Tag, an dem gezählt wird, wählen Sie unter „Gezählt am“.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Weicht die Fälligkeit der Miete in Ihren Mietverträgen vom Gesetz ab, etwa ein fester Tag im Monat, wählen Sie sie am Mietverhältnis unter „Fälligkeit der Miete“; das Mietkonto zählt einen Rückstand danach.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Erfassen Sie im Mietkonto die eingegangenen Mieten. Zahlen die Mieter pünktlich und in voller Höhe, erfassen Sie mit „Monate als bezahlt erfassen …“ alle offenen Monate bis zu einem Monat in einem Schritt, auch rückwirkend; danach nimmt „Rückgängig …“ genau diesen Lauf zurück, und ein Klick auf einen bezahlten Monat hebt seine Zahlungen unter „Zahlungseingänge“ hervor. Eine Teilzahlung erfassen Sie mit „+ Zahlung anlegen“. „Auszug, Stand oder Erinnerung drucken …“ an der Karte eines Mieters druckt sein Mietkonto des Jahres als Brief nur an ihn oder, wenn aus fälligen Monaten etwas offen ist, eine Zahlungserinnerung mit den offenen Monaten und Ihrer Bankverbindung.' },
      { page: 'einstellungen', view: 'briefe', text: 'Vor der ersten Abrechnung tragen Sie in den Einstellungen in der Karte „Vermieter & Zahlung“ unter „Name des Vermieters“ Ihren Namen ein, dazu IBAN und Anschrift: Der Name steht als Absender und Unterschrift im Anschreiben, das Konto nennt es bei einer Nachzahlung.' },
      { page: 'abrechnung', text: 'Prüfen Sie die Hinweise der Abrechnung; „Hier beheben →“ führt zum betroffenen Eintrag. Vor dem Versand schließen Sie die Abrechnung mit dem Knopf mit dem Schloss ab; dann ändert sich der Stand nicht mehr. Ist sie an die Mieter gegangen, klicken Sie „Als versendet markieren“ und speichern das Datum des Versands; nach ihm richtet sich die Frist. Eine Liste aller Mieter mit Guthaben, Nachzahlung und neuer Vorauszahlung zum Ansehen, Drucken und als Datei finden Sie an der Karte „Abrechnungen je Mieter“ mit „Ergebnis je Mieter ansehen“; ab zwei Objekten wählen Sie oben, für welche, und mit „Filter“ beschränken Sie sie etwa auf Nachzahlungen.' },
      { page: 'abrechnung', text: 'Fehlt noch eine Rechnung, etwa der Grundsteuerbescheid, wählen Sie beim Abschließen unter „Eine Rechnung steht noch aus?“ die Kostenart; das Anschreiben behält sie dann vor. Kommt die Rechnung, erfassen Sie sie bei den Kosten dieses Zeitraums und legen auf der Seite Abrechnung mit „Nachberechnung anlegen …“ eine Nachberechnung über den Unterschied an. Der Vorbehalt verlängert die Abrechnungsfrist nicht: Nach ihrem Ablauf fordern Sie eine Nachzahlung nur, wenn Sie die Verspätung nicht zu vertreten haben, im Regelfall innerhalb von drei Monaten nach Eingang der Rechnung.' },
      { page: 'abrechnung', text: 'Schuldet ein Mieter mit Guthaben noch Grundmiete, können Sie das Guthaben im Anschreiben dagegen aufrechnen, statt es auszuzahlen: Öffnen Sie vor dem Abschluss seine Vorschau mit „Ansehen“, dann „Anschreiben bearbeiten“, und haken Sie „Guthaben mit offener Grundmiete aufrechnen“ an. Der Brief nennt Monate und Beträge; mit dem Versanddatum bucht Mietfuchs die Aufrechnung im Mietkonto.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Schuldet der Mieter etwas außer Miete und Abrechnung, etwa für einen Schaden oder einen verlorenen Schlüssel, legen Sie es mit „+ Forderung anlegen“ an. Es steht dann unter „Sonstige Forderungen“, mit „Zahlung anlegen“ für den Eingang und „Schreiben drucken …“ für ein Schreiben oder eine Zahlungserinnerung an den Mieter. Forderungen wegen Schäden an der Wohnung verjähren sechs Monate nach der Rückgabe (§ 548 BGB); das Ende steht an der Forderung und in „Demnächst fällig“.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Brauchen Sie alles zu einem Mieter auf einem Blatt, wählen Sie bei ihm „Auszug, Stand oder Erinnerung drucken …“ und dann „Stand heute“: Mietkonto, Abrechnungen, offene Forderungen und Kaution, ohne Daten anderer Mieter. Für einen früher ausgezogenen Mieter steht „Stand drucken …“ unter „Mehr“ an seinem Eintrag in „Nachzahlungen und Guthaben aus Abrechnungen“ und an „Offene Salden früherer Mietverhältnisse“.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Nach dem Abschluss steht das Ergebnis je Mieter im Mietkonto unter „Nachzahlungen und Guthaben aus Abrechnungen“, auch bei einem ausgezogenen Mieter, mit dem Stand offen oder beglichen. Geht eine Nachzahlung ein, klicken Sie dort auf „Zahlung anlegen“; Betrag, Art „Abrechnung“ und „Für Abrechnung“ sind vorbelegt. Ist nach einiger Zeit noch etwas offen, druckt „Zahlungserinnerung drucken …“ eine sachliche Erinnerung mit dem offenen Rest.' },
    ],
    result: [
      'Jede Rechnung wird centgenau verteilt; den Rechenweg jeder Zeile zeigt auf der Seite Abrechnung die Vorschau eines Mieters („Ansehen“) mit „Rechenweg zeigen“.',
      'Eine neue Position bekommt den Umlageschlüssel, den dieselbe Kostenart im Vorjahr hatte. Weicht sie davon ab, weisen Formular und Abrechnung darauf hin. Eine Rechnung, die schon als Position erfasst ist, legt die KI-Auswertung nicht still ein zweites Mal an, sondern bietet an, den Beleg mit der Position zu verknüpfen.',
      'Für die Belegeinsicht Ihrer Mieter erstellt die Seite „Unterlagen“ in der Ansicht „Nach Kostenart“ die „Belegmappe für Mieter“ als PDF.',
      'Was nicht auf Mieter entfällt, steht in der Karte „Kontrolle“ unter „Vermieteranteil (nicht umgelegt)“ mit seinem Grund, etwa Eigennutzung, Leerstand oder nicht umlagefähig.',
      'Werden Heizkosten nur nach Fläche verteilt, nennt die Abrechnung je Mieter den Betrag, um den er nach der Heizkostenverordnung kürzen darf.',
      'Wohnen Sie selbst im Haus, teilt die Steuerübersicht die Werbungskosten in privat und abziehbar, wie bei der Einliegerwohnung.',
    ],
    example: 'Drei Wohnungen mit 50, 70 und 80 m², Grundsteuer 2.000 € nach Wohnfläche: Die Mieter tragen 500 € und 700 €. Bewohnen Sie die Wohnung mit 80 m² selbst, sind 800 € Ihr Eigenanteil; ist sie vermietet, trägt ihr Mieter diese 800 €.',
    caveats: [
      { text: 'Ist im Mietvertrag kein Umlageschlüssel vereinbart, wird nach Wohnfläche umgelegt. Kosten, die von einem erfassten Verbrauch der Mieter abhängen, sind nach einem Maßstab umzulegen, der dem unterschiedlichen Verbrauch Rechnung trägt, also nach den Zählern.', norm: '§ 556a Abs. 1 Satz 1 und 2 BGB' },
      { text: 'Die Abrechnung muss dem Mieter spätestens bis zum Ablauf des zwölften Monats nach Ende des Abrechnungszeitraums zugehen; danach können Sie eine Nachzahlung in der Regel nicht mehr verlangen.', norm: '§ 556 Abs. 3 Satz 2 und 3 BGB' },
      { text: `Bei einer Zentralheizung sind mindestens ${SHARE.min} und höchstens ${SHARE.max} Prozent der Heiz- und Warmwasserkosten nach Verbrauch zu verteilen. Wird nicht nach Verbrauch abgerechnet, darf der Mieter seinen Anteil um ${CUT} Prozent kürzen.`, norm: '§ 7 Abs. 1, § 8 Abs. 1, § 12 Abs. 1 HeizkostenV' },
      { text: 'Verwaltungskosten sowie Instandhaltung und Instandsetzung sind keine Betriebskosten; erfassen Sie sie als „Nicht umlagefähig“.', norm: '§ 1 Abs. 2 BetrKV' },
      { text: `Fallen für die Heizung CO₂-Kosten an, sind sie zwischen Ihnen und dem Mieter nach dem CO₂-Ausstoß des Gebäudes aufzuteilen. Die Heizkostenabrechnung muss den Anteil des Mieters, die Einstufung des Gebäudes und die Berechnungsgrundlagen ausweisen; fehlt das, darf der Mieter seinen Anteil an den Heizkosten um ${CO2_CUT} Prozent kürzen. Verteilen Sie die Heizkosten selbst nach einem Schlüssel, teilt Mietfuchs die CO₂-Kosten auf, wenn Sie die Rechnungen Ihres Versorgers auf der Seite Heizkosten als Lieferungen eintragen, bei Heizöl, Flüssiggas und Kohle dazu Anfangs- und Endbestand des Vorrats; rechnet ein Messdienst ab, übernehmen Sie seine Angaben dort.`, norm: '§ 5 Abs. 2, § 7 Abs. 3 und 4 CO2KostAufG' },
      { text: 'Den Strom für Brenner, Umwälzpumpe und Regelung der Zentralheizung (Betriebsstrom) verteilen Sie mit den Heiz- und Warmwasserkosten oder tragen ihn selbst; als Allgemeinstrom dürfen Sie ihn nicht verteilen. Läuft er über den Stromzähler des Hauses, schätzen Sie ihn oder lesen Sie den Zwischenzähler ab und ziehen ihn beim Allgemeinstrom ab; die Karte „Betriebsstrom“ auf der Seite Heizkosten rechnet das nach Leistung und Heiztagen vor oder nimmt Ihren selbst geschätzten Betrag und legt beide Positionen an. Die Geräte merkt sie sich an der Heizanlage; im nächsten Jahr tragen Sie nur die Heiztage ein, und eine gebuchte Schätzung ändern Sie in derselben Karte. Geben Sie auf der Seite Heizkosten an, wie der Betriebsstrom erfasst ist; dann weist Mietfuchs gezielt darauf hin, wenn der Abzug fehlt.', norm: '§ 7 Abs. 2, § 8 Abs. 2 HeizkostenV; BGH, Urteil vom 03.06.2016, V ZR 166/15' },
    ],
    gaps: [
      { text: 'Verschiedene Geräte in einer Heizanlage (Wärmezähler neben Heizkostenverteilern) brauchen eine Vorerfassung nach Gruppen; die rechnet Mietfuchs noch nicht.' },
    ],
    terms: ['allocationKey', 'distributionBasis', 'billingUnit', 'participants', 'ownShare', 'heatingCostOrdinance', 'operatingPower', 'meterRest', 'referenceMeter', 'unitAddress', 'wasteReport', 'settlementSupplement'],
  },
  condo: {
    group: 'property',
    title: 'Vermietete Eigentumswohnung mit Hausgeldabrechnung',
    applies: 'Sie vermieten eine Eigentumswohnung. Die Kosten des Hauses rechnet die Eigentümergemeinschaft ab, Sie bekommen jedes Jahr die Hausgeldabrechnung und geben die umlagefähigen Kosten an Ihre Mieter weiter.',
    steps: [
      { page: 'stammdaten', view: 'objekt', text: 'Klicken Sie in der Karte „Objekt“ auf „✎ Bearbeiten“, wählen Sie die Art „Eigentumswohnung“ und klicken Sie auf „Speichern“; für eine weitere Wohnung neben einem Haus legen Sie in der Karte „Weitere Objekte“ mit „+ Objekt anlegen“ ein eigenes Objekt an.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Legen Sie nur Ihre eigene Wohnung an, nicht die übrigen Wohnungen der Anlage, und tragen Sie bei „Miteigentumsanteile“ den Wert aus der Teilungserklärung oder der Hausgeldabrechnung ein. Danach im Reiter „Mietverhältnisse“ das Mietverhältnis mit „+ Mietverhältnis anlegen“.' },
      { page: 'kosten', view: 'positionen', text: 'Übernehmen Sie aus der Hausgeldabrechnung jede umlagefähige Kostenart als eigene Position mit dem Umlageschlüssel „laut Gemeinschaftsabrechnung“. Unter „Betrag €“ steht Ihr Anteil laut Hausgeldabrechnung, darunter „Maßstab“, die Summe der Anteile in der Anlage und „Kosten der Gemeinschaft (ganze Anlage) €“.' },
      { page: 'kosten', view: 'positionen', text: 'Verwaltervergütung, Kontoführung und Reparaturen erfassen Sie als „Nicht umlagefähig“, die Zuführung zur Rücklage als „Zuführung Erhaltungsrücklage“ und Ihren Anteil an Maßnahmen, die die Gemeinschaft aus der Rücklage bezahlt hat, als „Entnahme Erhaltungsrücklage“.' },
      { page: 'kosten', view: 'positionen', text: 'Die Grundsteuer steht nicht in der Hausgeldabrechnung; erfassen Sie sie nach Ihrem Bescheid, etwa „nach Wohnfläche“.' },
      { page: 'kosten', view: 'positionen', text: 'Mit der nächsten Hausgeldabrechnung übernehmen Sie die Positionen aus dem Vorjahr (Knopf oben rechts, für 2026 Aus 2025 übernehmen …) und tragen je Zeile Ihren neuen Anteil und die Kosten der Gemeinschaft ein; Maßstab und Summe der Anteile kommen mit.' },
      { page: 'abrechnung', text: 'Prüfen Sie die Abrechnung und den Rechenweg der Positionen, bevor Sie sie verschicken.' },
    ],
    result: [
      'Die Abrechnung zeigt dem Mieter den Rechenweg mit Ihren Miteigentumsanteilen und den Kosten der Gemeinschaft. Weicht Ihr eingetragener Betrag um mehr als 1 € vom rechnerischen Anteil ab, markiert das Kostenformular das, und verteilt wird der eingetragene Betrag.',
      'Bei einer Eigentumswohnung schlägt das Kostenformular für eine neue Position ohne Vorjahr den Umlageschlüssel „laut Gemeinschaftsabrechnung“ vor, außer bei der Grundsteuer; danach den Schlüssel derselben Kostenart im Vorjahr.',
      'Nicht umlagefähige Positionen trägt der Vermieter; die Zuführung zur Erhaltungsrücklage weist die Steuerübersicht getrennt von den Werbungskosten aus, eine Entnahme steht als Erhaltungsaufwand im Jahr, in dem die Gemeinschaft das Geld ausgibt.',
      'Bei einer Eigentumswohnung erinnert die Steuerübersicht daran, dass für die Steuer das gezahlte Hausgeld zählt und nicht die Beträge der Hausgeldabrechnung.',
    ],
    example: 'Allgemeinstrom der Anlage 2.400 €, Ihre Wohnung hat 124 von 10.000 MEA: Ihr Anteil ist 2.400 € × 124/10.000 = 29,76 €. Das ist der Betrag der Position, und weil Sie in dieser Anlage nur diese eine Wohnung vermieten, trägt die Mieterin die 29,76 € ganz. Für die Steuer: Hausgeld 300 € im Monat, also 3.600 € im Jahr, davon 900 € Zuführung zur Erhaltungsrücklage; im Jahr der Zahlung sind 2.700 € abziehbar.',
    caveats: [
      { text: 'Ist mit dem Mieter nichts anderes vereinbart, gilt für die Umlage der Maßstab, nach dem die Gemeinschaft unter den Eigentümern verteilt.', norm: '§ 556a Abs. 3 BGB' },
      { text: 'Die Gemeinschaft verteilt ihre Kosten nach Miteigentumsanteilen, soweit sie nichts anderes beschlossen oder vereinbart hat.', norm: '§ 16 Abs. 2 WEG' },
      { text: 'Die Frist von zwölf Monaten für die Abrechnung an den Mieter läuft auch, solange die Hausgeldabrechnung noch fehlt. Eine Nachforderung nach Ablauf der Frist ist nur möglich, wenn Sie die Verspätung nicht zu vertreten haben.', norm: '§ 556 Abs. 3 Satz 2 und 3 BGB' },
      { text: 'Verwaltungskosten und Instandhaltung sind keine Betriebskosten und gehören nicht in die Abrechnung des Mieters.', norm: '§ 1 Abs. 2 BetrKV' },
      { text: 'Die Zuführung zur Erhaltungsrücklage ist erst abziehbar, wenn und soweit die Gemeinschaft das Geld für Erhaltungsmaßnahmen ausgibt.', norm: 'BFH, Urteil vom 14.01.2025, IX R 19/24' },
      { text: 'Werbungskosten zählen im Jahr der Zahlung, also das gezahlte Hausgeld und eine Nachzahlung im Jahr, in dem Sie sie bezahlen.', norm: '§ 11 Abs. 2 EStG' },
    ],
    gaps: [
      { text: 'Die Hausgeldabrechnung per KI in Positionen mit Maßstab und Kosten der Gemeinschaft zerlegen; heute übertragen Sie die Beträge von Hand, ab dem zweiten Jahr in die Vorlagen aus dem Vorjahr.', issue: 102 },
      { text: 'Mietfuchs führt Kosten nach dem Jahr der Abrechnung, nicht nach dem Tag der Zahlung. Weichen beide ab, gleichen Sie die Zahlen für die Anlage V mit Ihren Kontoauszügen ab.' },
    ],
    terms: ['mea', 'homeownersStatement', 'homeownersFee', 'reserveFund', 'notAllocable'],
  },
  properties: {
    group: 'property',
    title: 'Mehrere Häuser oder Wohnungen (mehrere Objekte)',
    applies: 'Sie vermieten an mehr als einer Adresse, etwa zwei Häuser, ein Haus und eine Eigentumswohnung oder einen Garagenhof, und rechnen sie getrennt ab.',
    steps: [
      { page: 'stammdaten', view: 'objekt', text: 'Klicken Sie in der Karte „Weitere Objekte“ auf „+ Objekt anlegen“, geben Sie Bezeichnung, Art und Adresse ein und legen Sie es an. Mietfuchs wechselt danach in das neue, noch leere Objekt; Ihre bisherigen Daten bleiben unverändert.' },
      { text: 'Zwischen den Objekten wechseln Sie in der Seitenleiste unter „Objekt“. Der Umschalter erscheint ab dem zweiten Objekt; am Handy steht er im Menü. Der Seitenkopf nennt auf jeder Seite das gewählte Objekt und das Abrechnungsjahr.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Legen Sie in jedem Objekt seine Wohnungen und Mietverhältnisse an; Zähler und Kosten erfassen Sie ebenfalls im jeweiligen Objekt.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Steht eine Wohnung im falschen Objekt, etwa weil Sie ein Haus nachträglich aufgeteilt haben, öffnen Sie sie mit „✎ Bearbeiten“ und wählen unter „Objekt“ das richtige. Ihre Mietverhältnisse samt Zahlungen wandern mit; Mietfuchs fragt vorher nach. Hängen noch Zähler, Kostenpositionen oder die Heizanlage des bisherigen Objekts an ihr, oder nennt eine abgeschlossene Abrechnung sie, lehnt Mietfuchs den Wechsel mit Begründung ab.' },
      { page: 'einstellungen', view: 'briefe', text: 'Vermieter, IBAN und Zahlungsfrist unter „Vermieter & Zahlung“ gelten für alle Objekte als Vorgabe. Dort schalten Sie auf Wunsch auch ein, dass Name und Anschrift auf gedruckten Berichten und Listen stehen.' },
      { page: 'stammdaten', view: 'objekt', text: 'Gehört ein Objekt jemand anderem oder hat es ein eigenes Konto, etwa das Haus der Eltern, klicken Sie in der Karte „Objekt“ auf „✎ Bearbeiten“ und setzen Sie unter „Abweichender Vermieter oder Bankverbindung“ den Haken „Für dieses Objekt abweichend“.' },
      { page: 'abrechnung', text: 'Abrechnung, Mietkonto und Steuerübersicht gelten jeweils für das gewählte Objekt.' },
      { text: 'Den Stand aller Objekte sehen Sie im Cockpit im Reiter „Alle Objekte“. Je Objekt stehen dann sein Zeitraum, der Stand der Abrechnung, die offenen Punkte und die nächste Frist da, das Dringendste zuerst, darunter „Demnächst fällig“, „Mietrückstände“ und „Belege im Eingang“ über alle Objekte. „Cockpit öffnen“ wechselt in das Objekt; Mietfuchs merkt sich die Wahl für das nächste Öffnen.' },
      { text: 'Suchen Sie etwas, ohne zu wissen, in welchem Objekt es steht, etwa einen Mieter, eine Rechnung oder einen Betrag wie „412“, klicken Sie oben in der Seitenleiste auf „Suchen …“ oder drücken Strg+K (am Mac ⌘K). Gesucht wird in allen Objekten, unter „Suche in:“ auf Wunsch nur im gewählten. Enter öffnet den Treffer und wechselt dafür in sein Objekt.' },
      // #1156
      { page: 'stammdaten', view: 'wohnungen', text: 'Suchen Sie eine Wohnung mit etwas Bestimmtem, etwa Balkon oder Badewanne, tragen Sie es an den Wohnungen unter „Merkmale“ ein. In der Liste „Wohnungen“ wählen Sie dann „Alle Objekte“ und unter „Filter“ die Merkmale; mehrere müssen alle zutreffen.' },
      { page: 'berichte', view: 'comparison', text: 'Wollen Sie Ihre Objekte vergleichen, öffnen Sie auf der Seite „Berichte“ den „Objektvergleich“: Miete und Betriebskosten je m², Leerstand, Instandhaltung und Überschuss stehen dort nebeneinander.' },
      { page: 'berichte', view: 'propertyReturn', text: 'Wie viel Miete ein Objekt im Verhältnis zu seinem Kaufpreis bringt, zeigt der Bericht „Rendite und Geldfluss“. Den Kaufpreis tragen Sie dafür in der Karte „Objekt“ über „✎ Bearbeiten“ unter „Kauf“ ein. Der Geldfluss darin, also was nach allen Kosten übrig bleibt, braucht keine weitere Angabe; mit eingetragenem Darlehen gehen auch Zinsen und Tilgung ab.' },
      { page: 'berichte', view: 'openItems', text: 'Wer heute etwas schuldet, zeigt der Bericht „Offene Posten“. Wählen Sie oben „Alle Objekte“, stehen alle Mieter in einer Liste.' },
      { page: 'steuer', text: 'Unten auf der Seite Steuer stehen unter „Alle Objekte“ Einnahmen, Werbungskosten und Überschuss jedes Objekts mit der laufenden Nummer seiner Anlage V; „Öffnen“ wechselt in das Objekt.' },
      { page: 'stammdaten', view: 'objekt', text: 'Haben Sie ein Objekt verkauft, übertragen oder selbst bezogen, wählen Sie in der Karte „Objekt“ unter „Mehr“ den Eintrag „Archivieren …“, tragen den Tag unter „Übergang von Nutzen und Lasten am“ ein, wählen den „Grund“ und klicken auf „Archivieren“. Das Fenster nennt vorher, was offen bleibt und mit welchem Monat Ihr Mietkonto endet. Mit „Archivierte anzeigen“ unter der Objektauswahl wählen Sie es weiter; „Wiederherstellen“ in der Karte holt es zurück.' },
    ],
    result: [
      'Jedes Objekt hat eigene Wohnungen, Zähler, Kosten und Abrechnungen, und jede Berechnung sieht nur ihr Objekt.',
      'Ein Zähler, eine Direktzuordnung oder ein Einzelbetrag kann nicht auf eine Wohnung eines anderen Objekts zeigen; Mietfuchs lehnt das beim Speichern ab.',
      'Die Seite „Unterlagen“ zeigt in der Ansicht „Nach Kostenart“ die Belege des gewählten Objekts; mit „Belege aller Objekte zeigen“ sehen Sie alle zusammen, und die Suche durchsucht immer alle Objekte. Ein Beleg aus dem Eingang wird nur innerhalb eines Objekts gebucht. Das Backup umfasst alle Objekte gemeinsam.',
      'Gelöscht werden kann nur ein leeres Objekt, und nie das letzte.',
      'Ein archiviertes Objekt verschwindet aus den Auswahllisten und aus Erinnerungen nach dem Übergang; Steuer, Abrechnung und Mietkonto zeigen es weiter. Nach einem Verkauf oder einer Übertragung stehen Mieten nach dem Übergang nicht mehr offen, Rückstände von davor schon.',
    ],
    example: 'Eine Gebäudeversicherung über 1.500 € gilt für zwei Häuser mit 300 und 200 m² Wohnfläche. Sie teilen sie vorab selbst nach Fläche auf und erfassen 900 € im ersten und 600 € im zweiten Objekt; dort wird jeder Teil auf die Wohnungen verteilt.',
    caveats: [
      { text: 'Prüfen Sie vor dem Erfassen, in welchem Objekt Sie arbeiten. Wechseln Sie das Objekt bei offenem Formular, fragt Mietfuchs nach und speichert nichts in das andere Objekt.' },
      { text: 'Die Frist für die Abrechnung gilt für jede Abrechnung einzeln, also für jedes Objekt.', norm: '§ 556 Abs. 3 Satz 2 und 3 BGB' },
      { text: 'Teilen Sie eine gemeinsame Rechnung nach einem Maßstab auf, den Sie dem Mieter bei der Belegeinsicht erklären können, und heben Sie die Aufteilung auf.' },
    ],
    gaps: [
      { text: 'Eine Rechnung für mehrere Objekte einmal erfassen und automatisch vorverteilen.', issue: 95 },
    ],
    terms: ['billingUnit', 'settlementDeadline', 'archiving', 'transferOfBenefits', 'globalSearch', 'unitFeatures'],
  },
  garage: {
    group: 'property',
    title: 'Garage oder Stellplatz, mitvermietet oder separat',
    applies: 'Sie vermieten eine Garage oder einen Stellplatz, an einen Mieter im Haus oder an jemand anderen.',
    steps: [
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Mietet der Mieter der Wohnung den Stellplatz im selben Vertrag und trägt der Stellplatz keine eigenen Betriebskosten, legen Sie ihn nicht als eigene Einheit an, es sei denn, Sie möchten im Bericht „Belegung“ sehen, welche Stellplätze frei sind (letzter Schritt). Wählen Sie im Mietverhältnis bei „Stellplatz oder Garage“ entweder „Mit der Wohnung vermietet, in der Kaltmiete enthalten“ oder „Eigener Posten mit eigener Miete“ und tragen Sie dann den Betrag bei „Stellplatzmiete €/Monat“ ein.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Der eigene Posten steht im Mietkonto im Soll neben der Kaltmiete; eine Zahlung tilgt ihn wie die Kaltmiete. In die Betriebskostenabrechnung geht er nicht ein, und eine Mieterhöhung der Wohnung lässt ihn unverändert.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Soll die Garage an Betriebskosten beteiligt sein, legen Sie sie mit „+ Wohnung anlegen“ als eigene Einheit mit 0 bei „Wohnfläche (m²)“ an und ihr Mietverhältnis mit 0 Personen. Mietet sie ein Wohnungsmieter, ist das ein zweites Mietverhältnis neben dem der Wohnung.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Hat die Garage keinen Wasseranschluss, entfernen Sie in ihrem Formular unter „Weitere Angaben - Anschlüsse“ das Häkchen bei „Kaltwasser“. Angeboten werden dort nur Zählerarten, die es im Objekt gibt.' },
      { page: 'kosten', view: 'positionen', text: 'Bei Positionen „nach Wohneinheiten“ zählt die Garage als eine Einheit mit. Soll sie dort nichts tragen, wählen Sie unter „Weitere Optionen: nur bestimmte Wohnungen beteiligen“ nur die Wohnungen.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Zahlt der Garagenmieter keine Betriebskosten, beantworten Sie an seinem Mietverhältnis die Frage „Wie zahlt der Mieter die Betriebskosten?“ mit „in der Miete enthalten (Inklusiv-/Warmmiete)“.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Vermieten Sie die Garage an jemanden, der bei Ihnen keine Wohnung oder anderen Räume ohne Umsatzsteuer in der Nähe mietet, wählen Sie an ihrer Einheit bei „Was ist diese Einheit?“ die Art „Stellplatz oder Garage“. Am Mietverhältnis beantworten Sie dann „Vermieten Sie den Stellplatz mit Umsatzsteuer?“ mit „Ja, ab Monat …“ und „Kommt die Umsatzsteuer zur vereinbarten Miete hinzu?“. Ist bei Ihnen noch kein Status zur Umsatzsteuer eingetragen, fragt Mietfuchs beim Speichern „Kleinunternehmer oder regelbesteuert?“; als Kleinunternehmer rechnet es keine Umsatzsteuer.' },
      { page: 'stammdaten', view: 'objekt', text: 'Mehrere Garagen auf einem eigenen Grundstück, etwa einen Garagenhof, legen Sie als eigenes Objekt mit der Art „Sonstiges (z. B. Garagen)“ an; die Art ändert an der Berechnung nichts. Verteilen Sie die Kosten dort nach Wohneinheiten, denn nach Fläche gibt es bei Garagen mit 0 m² keine Verteilbasis.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Möchten Sie sehen, welche Stellplätze frei sind, legen Sie jeden als eigene Einheit mit der Art „Stellplatz oder Garage“ an und wählen ihn im Mietverhältnis der Wohnung bei „Angelegter Stellplatz“. Im Bericht „Belegung“ steht er dann für diese Zeit als vermietet, mit Mieter, Beginn und Miete. An der Abrechnung ändert das nichts: Ist der Stellplatz an Kosten beteiligt, tragen Sie seinen Anteil weiter selbst.' },
    ],
    result: [
      'Mit 0 m² und 0 Personen trägt die Garage nach Fläche und nach Personen nichts. Die Abrechnung nennt das als Hinweis, nicht als Warnung.',
      'Bei Heizung und Warmwasser zählt eine Einheit ohne Fläche und ohne Bewohner nicht als Wohnung: keine Warnung zur Warmmiete und kein Kürzungsbetrag.',
      'Ohne Wasseranschluss fehlt der Garage kein Zähler, und Wasserkosten nach Verbrauch betreffen sie nicht.',
    ],
    example: 'Zwei Wohnungen mit 70 und 50 m² und eine vermietete Garage mit 0 m². Grundsteuer 1.200 € nach Wohnfläche: 700 € und 500 €, die Garage trägt nichts. Müllabfuhr 600 € nach Wohneinheiten: Mit der Garage trägt jede der drei Einheiten 200 €; sind nur die Wohnungen beteiligt, je 300 €.',
    caveats: [
      { text: 'Betriebskosten, bei einer separat vermieteten Garage Nebenkosten genannt (für sie gilt die Betriebskostenverordnung nicht), trägt der Mieter einer Garage nur, wenn das vereinbart ist; sonst trägt der Vermieter die Lasten der Mietsache, etwa die Grundsteuer.', norm: '§ 535 Abs. 1 Satz 3, § 556 Abs. 1 BGB' },
      { text: 'In der Anlage V fragen die Zeilen zur Gesamtwohnfläche und zur eigengenutzten Fläche nur Wohnfläche ab; Garagen gehören nicht dazu. Die Steuerübersicht erklärt das, wenn Sie selbst im Haus wohnen.' },
      { text: 'Anders als eine Wohnung ist die Vermietung einer Garage oder eines Stellplatzes nicht von der Umsatzsteuer befreit, auch an Privatpersonen. Nach Auffassung der Finanzverwaltung ist sie als Nebenleistung zur Wohnung befreit, wenn derselbe Mieter bei Ihnen eine Wohnung im selben Gebäudekomplex oder in unmittelbarer Nähe mietet, auch mit einem eigenen Vertrag; mietet sie jemand anderes, auch ein Angehöriger aus demselben Haushalt, nicht. Fällt Umsatzsteuer an, kann die Kleinunternehmerregelung sie ersparen; Wohnungsmieten zählen dabei nicht mit. Was für Sie gilt, klären Sie bitte mit Ihrem Steuerberater.', norm: '§ 4 Nr. 12 Satz 2, § 19 Abs. 1 und 2 UStG; Abschnitt 4.12.2 Abs. 3 UStAE' },
    ],
    gaps: [
      { text: 'Eine Rechnung für Haus und Garagenhof als zwei Objekte einmal erfassen und vorverteilen.', issue: 95 },
      { text: 'Für eine Garage oder einen Stellplatz mit Umsatzsteuer die Rechnung ausstellen: Ob der Mieter ihn als Unternehmer mietet, fragt Mietfuchs noch nicht. Es rechnet die Umsatzsteuer und weist sie in der Abrechnung aus; die Rechnung stellen Sie bis dahin selbst aus.', issue: 316 },
    ],
    terms: ['parkingSpace', 'noConnection', 'participants', 'inclusiveRent', 'distributionBasis', 'garageVat'],
  },
  // #697 Punkt 4 und #316: das gemischt genutzte Haus. Rechtsaussagen nach der Spezifikation „Gewerbe und Umsatzsteuer“
  // (sechste Fassung) 2.3, 2.9, 2.11 mit den dort im Original gelesenen Quellen; seit S1-1 mit der Art der Einheit, seit S1-9
  // mit dem Verweis auf die Anleitung zur Umsatzsteuer.
  mixedUseHouse: {
    group: 'property',
    title: 'Haus mit Laden, Praxis oder Büro',
    applies: 'In Ihrem Haus liegen neben Wohnungen auch Räume, die gewerblich oder freiberuflich vermietet sind, etwa ein Laden im Erdgeschoss, eine Praxis oder ein Büro.',
    steps: [
      { page: 'stammdaten', view: 'wohnungen', text: 'Legen Sie den Laden mit „+ Wohnung anlegen“ als eigene Einheit an und wählen Sie bei „Was ist diese Einheit?“ die Art „Gewerbe (Laden, Praxis, Büro)“. Die Fläche heißt dann „Nutzfläche (m²)“; tragen Sie sie ein. So trägt der Laden bei Kosten nach Fläche seinen Anteil wie eine Wohnung, und sein Anschreiben stützt sich nicht auf die Vorschriften für Wohnraum.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Legen Sie für den Gewerbemieter mit „+ Mietverhältnis anlegen“ ein Mietverhältnis an. Die Personenzahl ist bei einer Einheit der Art Gewerbe keine Pflicht: Leer gelassen gilt 0, wie bei Räumen, in denen niemand wohnt.' },
      { page: 'kosten', view: 'positionen', text: 'Kosten, die nach Personen verteilt werden, betreffen meist nur die Wohnungen. Öffnen Sie an diesen Positionen „Weitere Optionen: nur bestimmte Wohnungen beteiligen“ und wählen Sie nur die Wohnungen; ist der Laden mit 0 Personen beteiligt, trägt er dort nichts, und die Abrechnung sagt es Ihnen als Hinweis. Soll er dort mittragen, verteilen Sie die Position nach Fläche oder tragen Sie beim Mietverhältnis eine Personenzahl ein.' },
      { page: 'kosten', view: 'positionen', text: 'Rechnungen, die nur den Laden betreffen, etwa die Leerung seines eigenen Müllbehälters, erfassen Sie mit „+ Kostenposition anlegen“ als eigene Position und beteiligen unter „Weitere Optionen: nur bestimmte Wohnungen beteiligen“ nur den Laden. Kosten, die nur Ihr Gewerbemietvertrag umlegt, etwa die Verwaltung, erfassen Sie mit der Kostenart „Sonstige, nur Gewerbe laut Vertrag“. Verursacht der Laden bei einer Rechnung höhere Kosten als die Wohnungen, etwa einen Zuschlag bei der Versicherung, wählen Sie an der Position unter „Vorwegabzug für Gewerbe“ einen „Fester Betrag“ oder „Prozentsatz der Rechnung“: Dieser Teil geht vorweg an den Laden, den Rest verteilt der Umlageschlüssel unter den übrigen Einheiten. Die Abrechnung zeigt beides im Rechenweg.' },
    ],
    result: [
      'Der Laden trägt nach Fläche und nach Wohneinheiten seinen Anteil wie eine Wohnung. An Positionen, an denen nur die Wohnungen beteiligt sind, trägt er nichts, und ihre Kosten teilen sich die Wohnungen.',
      'Das Anschreiben des Gewerbemieters stützt eine Anpassung der Vorauszahlung auf den Vertrag statt auf § 560 Abs. 4 BGB. Für den Laden gilt die Abrechnungsfrist des § 556 Abs. 3 BGB nicht; Mietfuchs nennt sie trotzdem für die ganze Abrechnung, weil die Wohnungen sie haben. Erst wenn eine Abrechnung nur Gewerbe, Stellplatz oder Lager betrifft, steht die Frist als Anhalt statt als Ausschlussfrist.',
      'Ohne Option ist auch die Abrechnung des Gewerbemieters eine Abrechnung ohne Umsatzsteuer. Haben Sie für ihn auf die Steuerbefreiung verzichtet und das am Mietverhältnis angegeben, ist seine Abrechnung eine Rechnung mit Umsatzsteuer: Mietfuchs weist die Steuer aus und stellt die Rechnung mit Nummer beim Abschluss aus, als E-Rechnung, wo das Gesetz sie verlangt. Den Weg Schritt für Schritt zeigt die Anleitung zum Laden mit Umsatzsteuer.',
    ],
    example: 'Zwei Wohnungen mit 80 und 70 m² und ein Laden mit 50 m², zusammen 200 m². Grundsteuer 2.000 € nach Wohnfläche: 800 €, 700 € und 500 €. Müllabfuhr 600 € nach Personen, nur die Wohnungen beteiligt, mit 2 und 1 Personen: 400 € und 200 €. Die Leerung seines eigenen Müllbehälters, 240 €, trägt der Laden allein.',
    caveats: [
      { text: 'Für Gewerberäume gelten die Vorschriften über Betriebskosten bei Wohnraum nicht: § 578 BGB verweist nicht auf §§ 556, 556a und 560 BGB. Umlegbar ist beim Gewerbe, was der Vertrag vereinbart. Die Anpassung der Vorauszahlung nach § 560 Abs. 4 BGB und die Abrechnungsfrist des § 556 Abs. 3 BGB gelten dort nicht. Abzurechnen ist in angemessener Frist, in der Regel bis zwölf Monate nach Ende des Abrechnungszeitraums, sofern Ihr Vertrag nichts anderes sagt; danach muss der Mieter keine weiteren Vorauszahlungen leisten, eine spätere Nachforderung bleibt aber möglich.', norm: '§ 578 Abs. 1 und 2 BGB; BGH XII ZR 22/07 vom 27.01.2010, Leitsätze 1 und 2, Rn. 38, 39' },
      { text: 'Verursachen die Gewerberäume bei einer Kostenart höhere Kosten als die Wohnungen, kann ein Vorwegabzug geboten sein. Bei preisfreiem Wohnraum ist er nur nötig, wenn die Kosten des Gewerbes zu einer ins Gewicht fallenden Mehrbelastung der Wohnungsmieter führen; das muss der Mieter je Kostenart darlegen und beweisen. Ein unterlassener Vorwegabzug ist ein inhaltlicher, kein formeller Fehler der Abrechnung. Für die Grundsteuer ist kein Vorwegabzug nötig.', norm: 'BGH VIII ZR 45/10 vom 11.08.2010, Rn. 21, 22 und Leitsatz 3; BGH VIII ZR 93/15 vom 20.01.2016, Rn. 13; BGH VIII ZR 79/16 vom 10.05.2017, Leitsatz' },
      { text: `Die Vermietung von Gewerberäumen ist wie die von Wohnungen von der Umsatzsteuer befreit. Vermieten Sie an einen Unternehmer, der die Räume ausschließlich für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen (§ 9 Abs. 2 UStG), können Sie auf die Befreiung verzichten (Option); dann fällt Umsatzsteuer auch auf die Umlagen, und wird die Abrechnung 2026 ab ${E_INVOICE_FROM} ausgestellt, muss sie eine E-Rechnung sein. Mietfuchs stellt die Rechnung mit Umsatzsteuer beim Abschluss der Abrechnung aus; das Lexikon erklärt die Termine. Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.`, norm: '§ 4 Nr. 12, § 9 Abs. 2, § 10 Abs. 1, § 27 Abs. 38 Nr. 1 UStG; BGH XII ZR 6/20 vom 30.09.2020, Rn. 13 und 14' },
    ],
    gaps: [
      { text: 'Zahlen für die Umsatzsteuer-Voranmeldung; die Steuerübersicht weist nur die vereinnahmte Umsatzsteuer in einer eigenen Zeile aus.', issue: 316 },
    ],
    terms: ['eInvoice2026', 'optionEnd', 'vatOption', 'commercialSettlementDeadline', 'commercialAllocation', 'commercialPreDeduction', 'participants', 'distributionBasis', 'personDays'],
  },
  // #316, Stufe 1 (Plan S1-9): der Weg mit Option zur Umsatzsteuer, wie S1-1 bis S1-7 ihn rechnen. Beispiel Fall C1 der
  // Spezifikation (Abschnitt 3), nachgerechnet in guides.test.ts mit server/testing/vatCases.ts.
  vatShop: {
    group: 'property',
    title: 'Laden mit Umsatzsteuer abrechnen',
    applies: 'Sie vermieten Gewerberäume an einen Unternehmer und haben auf die Steuerbefreiung verzichtet (Option); im Mietvertrag ist vereinbart, dass Umsatzsteuer auf die Miete kommt. Dann ist die Abrechnung dieses Mieters eine Rechnung mit Umsatzsteuer.',
    steps: [
      { page: 'stammdaten', view: 'wohnungen', text: 'Öffnen Sie die Einheit des Ladens und wählen Sie bei „Was ist diese Einheit?“ die Art „Gewerbe (Laden, Praxis, Büro)“. Erst an einer Einheit dieser Art fragt das Mietverhältnis nach der Umsatzsteuer.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Öffnen Sie das Mietverhältnis des Ladens. Unter „Umsatzsteuer“ beantworten Sie „Ist im Mietvertrag Umsatzsteuer auf die Miete vereinbart?“ mit „Ja, ab Monat …“ und tragen bei „Umsatzsteuer ab Monat“ den ersten Monat ein. Bestätigen Sie die Nutzung des laufenden Jahres mit „Ja, bestätigt am …“ und beantworten Sie „Kommt die Umsatzsteuer zur vereinbarten Miete hinzu?“ und die Frage, ob Ihr Mietvertrag die Angaben einer Rechnung enthält.' },
      { page: 'einstellungen', view: 'briefe', text: 'Mit der Option trägt Mietfuchs Sie als regelbesteuert ein, und in den Einstellungen steht die Karte „Umsatzsteuer“. Tragen Sie dort Ihre „Steuernummer“ oder „USt-IdNr.“ ein; ohne sie stellt Mietfuchs keine Rechnung aus.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Kommt die Umsatzsteuer laut Vertrag hinzu und haben Sie die Beträge der Staffeln brutto eingetragen, stellen Sie sie in der Liste der Mietverhältnisse unter der Kaltmiete mit „Beträge auf netto umstellen“ um; die Vorschau zeigt je Staffel bisher, netto und Umsatzsteuer. Bis dahin kommt keine Steuer hinzu, und Sie tragen sie aus dem vereinbarten Betrag.' },
      { page: 'kosten', view: 'positionen', text: 'Tragen Sie mit „Umsatzsteuer nachtragen“ die in den Rechnungen enthaltene Umsatzsteuer aller Positionen des Zeitraums auf einmal ein; Grundsteuer, Versicherung und Kosten laut Gemeinschaftsabrechnung sind dort mit „keine“ vorbelegt. Bei einer einzelnen Position steht das Feld „Darin enthaltene Umsatzsteuer“ im Formular, auch bei Gebühren der Gemeinde: Tragen Sie ein, was auf dem Bescheid steht.' },
      { page: 'kosten', view: 'positionen', text: 'Kosten, die laut Mietvertrag nur der Laden trägt, etwa die Verwaltung, erfassen Sie mit der Kostenart „Sonstige, nur Gewerbe laut Vertrag“; die Wohnungen tragen sie nicht.' },
      { page: 'abrechnung', text: `Schließen Sie die Abrechnung ab. Mietfuchs stellt dabei die Rechnung des Ladens mit Nummer aus, über ${SMALL_INVOICE_EURO} € als E-Rechnung. Fehlt dafür noch eine Angabe, nennt die Seite sie, und der Abschluss geht trotzdem; danach stellen Sie die Rechnung mit „Rechnung ausstellen“ aus. Mit „Rechnung als ZIP herunterladen“ bekommen Sie XML-Datei und PDF für Ihren Mieter.` },
    ],
    result: [
      'Die Abrechnung des Ladens legt die Kosten netto um und schlägt die Umsatzsteuer auf die Summe. Weist der Mietvertrag die Vorauszahlungen als Rechnung aus, setzt sie die gezahlten Vorauszahlungen mit ihrer Steuer ab; sonst zieht sie sie nur als Zahlung ab.',
      'Die Abrechnung ist die Rechnung: mit Nummer, Ihrer Steuernummer, netto, Umsatzsteuer und brutto. Mietfuchs legt sie in der Dokumentenablage ab und sperrt sie bis zum Ende der Aufbewahrungsfrist gegen Löschen und Ändern.',
      'Zahlt der Mieter per Lastschrift, nennt die Rechnung kein Konto zur Überweisung; den Tag des Einzugs nennt das Anschreiben. Ebenso verweist sie auf das Anschreiben, wenn sie wegen offener Vorauszahlungen einen anderen Betrag zur Zahlung ausweist als der Brief.',
      'Die Wohnungen rechnen weiter ohne Umsatzsteuer; ihre Abrechnungen bleiben, wie sie waren.',
      'Ändert sich nach dem Abschluss etwas und schließen Sie neu ab, stellt Mietfuchs eine Berichtigung aus, die auf die erste Rechnung verweist.',
    ],
    example: 'Ein Laden mit 100 m² und Option, zwei Wohnungen mit 80 und 70 m², alle Vorauszahlungen gezahlt. Auf den Laden entfallen 2.504 € Kosten, darin 204 € Umsatzsteuer: netto 2.300 €, dazu 437 € Umsatzsteuer, zusammen 2.737 €. Abgesetzt werden die Vorauszahlungen mit 2.400 € netto und 456 € Umsatzsteuer: Guthaben 119 €, davon 19 € Umsatzsteuer.',
    caveats: [
      { text: 'Verzichten dürfen Sie nur gegenüber einem Unternehmer, der die Räume ausschließlich für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen; Kleinunternehmer können nicht optieren. Mit der Option trägt jede Umlage Umsatzsteuer, auch Grundsteuer und Versicherung.', norm: '§ 9 Abs. 1 und 2, § 19 Abs. 1 Satz 2 UStG; BGH XII ZR 6/20 vom 30.09.2020, Rn. 14' },
      { text: 'Zusätzlich zur Miete zahlt der Mieter die Umsatzsteuer nur, wenn das vereinbart ist. Ohne Vereinbarung rechnet Mietfuchs sie aus den Beträgen heraus, und Sie tragen sie aus der vereinbarten Miete.', norm: '§ 10 Abs. 1 UStG; BGH XII ZR 29/24, Leitsatz 1; UStAE 10.1 Abs. 3 Satz 4' },
      { text: `Wird die Abrechnung 2026 ab ${E_INVOICE_FROM} ausgestellt, muss sie eine E-Rechnung sein, wenn Ihr Mieter wie Sie ein im Inland ansässiger Unternehmer ist; bis ${SMALL_INVOICE_EURO} € Gesamtbetrag genügt immer eine sonstige Rechnung, etwa eine PDF. Ausstellen müssen Sie die Rechnung innerhalb von ${INVOICE_DUE_WORD} Monaten nach der Leistung; wer das vorsätzlich oder leichtfertig versäumt, handelt ordnungswidrig.`, norm: '§ 14 Abs. 2 Satz 2 Nr. 1, § 26a Abs. 2 Nr. 1, § 27 Abs. 38 Nr. 1 UStG; § 33 Satz 4 UStDV' },
      { text: 'Die Umsatzsteuer einer Nachzahlung gehört nach Auffassung der Verwaltung in den Voranmeldungszeitraum, in dem der Mieter zahlt; die Steuer eines Guthabens mindert die Voranmeldung des Zeitraums, in dem Sie es auszahlen oder verrechnen. Der Satz richtet sich nach dem Monat der Miete.', norm: '§ 17 Abs. 1 Satz 8, § 18 Abs. 1 Satz 3 UStG; UStAE 17.1 Abs. 2 Sätze 3 und 4' },
      { text: 'Endet die Umsatzsteuer, wählen Sie am Mietverhältnis den Grund. Fallen die Voraussetzungen beim Mieter weg, berichtigt Mietfuchs eine ausgestellte Rechnung beim nächsten Abschluss; nach einer Rücknahme der Option erst, wenn Sie den Tag der Zustimmung des Finanzamts eingetragen haben. Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.', norm: '§ 14c Abs. 1 Sätze 2 und 3, Abs. 2 Sätze 3 bis 5 UStG' },
    ],
    gaps: [
      { text: 'Vom Finanzamt erstattete und an das Finanzamt gezahlte Umsatzsteuer und die abziehbare Vorsteuer in den Werbungskosten für die Anlage V; die Seite Steuer weist nur die vereinnahmte Umsatzsteuer in einer eigenen Zeile aus.', issue: 316 },
      { text: 'Zahlen für die Umsatzsteuer-Voranmeldung und die Jahreserklärung, die Vorsteuer aus Ihren Kosten und ihre Aufteilung nach Flächen.', issue: 316 },
      { text: 'Eine Option nur für einen Teil der Räume; an der Frage zur Nutzung gibt es dafür keine Antwort.', issue: 316 },
      { text: 'Eine Dauerrechnung über die monatlichen Mieten ausstellen; ob Ihr Mietvertrag eine ist, beantworten Sie am Mietverhältnis.', issue: 316 },
      { text: 'Eine Restrechnung nur über das restliche Entgelt statt der Endrechnung, die die Vorauszahlungen absetzt.', issue: 316 },
    ],
    terms: ['vatOption', 'vatConfirmation', 'prepaymentInvoice', 'inputVat', 'municipalFees', 'commercialAllocation', 'eInvoice2026', 'eInvoiceFormat', 'invoiceNumber', 'invoiceCorrection', 'optionEnd', 'vatOnBackPayment', 'invoiceRetention'],
  },
  flatRate: {
    group: 'property',
    title: 'Pauschale oder Inklusivmiete',
    applies: 'Ihr Mietvertrag sieht für die Betriebskosten keine Vorauszahlung mit Abrechnung vor, sondern einen festen Betrag (Pauschale) oder die Betriebskosten stecken in der Miete (Inklusivmiete), ganz oder nur für die Heizung.',
    steps: [
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Öffnen Sie das Mietverhältnis; über den Beträgen steht die Frage „Wie zahlt der Mieter die Betriebskosten?“.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Wählen Sie bei den Betriebskosten und getrennt bei „Heizung und Warmwasser“ jeweils „Vorauszahlung mit Abrechnung“, „Pauschale (keine Abrechnung)“ oder „in der Miete enthalten (Inklusiv-/Warmmiete)“.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Bei einer Pauschale tragen Sie den Betrag in die „Pauschale je Monat - Staffel“ ein. Wird ein Teil weiter abgerechnet, etwa die Heizung, gehört dessen Vorauszahlung in die Staffel „NK-Vorauszahlung“.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Ist alles inklusive, tragen Sie die ganze Miete in die Staffel „Kaltmiete je Monat“ ein und lassen die Vorauszahlung leer.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Die Zahlungen erfassen Sie wie sonst mit „+ Zahlung anlegen“.' },
      { page: 'steuer', text: 'Lesen Sie die Hinweise der Steuerübersicht zu den Zeilen 20 und 24 der Anlage V.' },
    ],
    result: [
      'Ein Mietverhältnis mit Pauschale oder Inklusivmiete bekommt keine Abrechnung; die Seite Abrechnung nennt es in der Tabelle je Mieter mit „Ohne Abrechnung“ und dem Grund.',
      'Es bleibt in der Verteilbasis. Sein Anteil wird ihm nicht berechnet, sondern bleibt beim Vermieter, mit dem Grund „Betriebskostenpauschale“ oder „Inklusivmiete“. Das ist kein Eigenanteil und zählt als Werbungskosten.',
      'Das Mietkonto führt die Pauschale im monatlichen Soll; die Abrechnung rechnet sie nie an.',
      'Ist für die Heizung eine Pauschale oder Warmmiete vereinbart, obwohl das Haus nicht das selbstbewohnte Zweifamilienhaus ist, warnt die Abrechnung.',
    ],
    example: 'Zwei gleich große Wohnungen, Grundsteuer 1.200 € nach Wohnfläche. Der Mieter mit Vorauszahlung trägt 600 €. Die Mieterin nebenan zahlt eine Pauschale von 50 € im Monat, im Jahr 600 €, die im Mietkonto steht; ihr Anteil an der Grundsteuer von 600 € bleibt beim Vermieter.',
    caveats: [
      { text: 'Betriebskosten dürfen als Pauschale oder als Vorauszahlung vereinbart werden.', norm: '§ 556 Abs. 2 BGB' },
      { text: 'Eine Pauschale dürfen Sie nur erhöhen, wenn der Mietvertrag das vorsieht, durch Erklärung in Textform; sinken die Betriebskosten, ist sie ab dann herabzusetzen.', norm: '§ 560 Abs. 1 und 3 BGB' },
      { text: `Für Heizung und Warmwasser geht die Heizkostenverordnung einer Pauschale oder Warmmiete vor, außer im Gebäude mit nicht mehr als zwei Wohnungen, von denen Sie eine selbst bewohnen. Wird entgegen der Verordnung nicht nach Verbrauch abgerechnet, darf der Mieter seinen Anteil um ${CUT} Prozent kürzen.`, norm: '§ 2, § 12 Abs. 1 HeizkostenV' },
    ],
    gaps: [
      { text: 'Mietfuchs vergleicht eine Pauschale nicht mit den tatsächlichen Kosten und rechnet keine Erhöhung oder Senkung vor; das tun Sie anhand des Vermieteranteils selbst.' },
    ],
    terms: ['flatRate', 'inclusiveRent', 'prepayment', 'heatingCostOrdinance'],
  },
  meteringService: {
    group: 'heating',
    title: 'Fertige Abrechnung eines Messdienstes übernehmen',
    applies: 'Ein Messdienst wie Techem, ista, Brunata oder Minol rechnet Heizung und Warmwasser ab und nennt für jede Wohnung oder jeden Nutzer einen Betrag.',
    steps: [
      { page: 'kosten', view: 'positionen', text: 'Legen Sie mit „+ Kostenposition anlegen“ eine Position mit der Kostenart „Heizung und Warmwasser“ an. Unter „Betrag €“ tragen Sie ein, was Sie für Heizung und Warmwasser bezahlt haben, also die Kosten vor dem Abzug des CO₂-Anteils, den Sie als Vermieter tragen. Viele Messdienste ziehen diesen Anteil schon in der Kostenaufstellung ab; dann ist ihre Summe um ihn zu niedrig, und Sie rechnen: Summe aller Nutzerbeträge für Heizung und Warmwasser (einschließlich Leerstand) + CO₂-Anteil des Vermieters.' },
      { page: 'kosten', view: 'positionen', text: 'Wählen Sie den Umlageschlüssel „Einzelbeträge je Mieter (z. B. Messdienst)“ und füllen Sie bei jedem Mietverhältnis das Feld für Heizung und Warmwasser aus. Tragen Sie die Kosten ein, die die Abrechnung für den Mieter nennt; ziehen Sie selbst nichts ab, außer einer Nutzerwechselgebühr oder den Kosten einer Zwischenablesung, die der Messdienst dem ausziehenden Mieter berechnet hat: Sie gehören nur in seinen Betrag, wenn der Mietvertrag sie ihm auferlegt, sonst tragen Sie sie (BGH VIII ZR 19/07). Der Betrag der Position bleibt dabei; eine eigene Position legen Sie für die Gebühr nicht an. Hat der Messdienst auch die Vorauszahlungen aufgenommen, nennt er je Mieter Kosten, Vorauszahlung und eine Nachzahlung oder ein Guthaben: Einzutragen sind die Kosten, nicht dieser Saldo, denn die Vorauszahlungen rechnet Mietfuchs aus dem Mietverhältnis selbst an. Weist die Abrechnung den CO₂-Anteil des Vermieters nur aus, ohne ihn vorab abzuziehen, zieht Mietfuchs ihn mit einer eigenen Zeile ab. Ist ein Mieter im Jahr ausgezogen, bekommen alter und neuer Mieter je ihren Betrag. Rechnet der Messdienst auch Kaltwasser oder weitere Betriebskosten ab, erfassen Sie diese als eigene Positionen mit ihrer Kostenart und ihren Einzelbeträgen.' },
      { page: 'kosten', view: 'positionen', text: 'Bewohnen Sie selbst eine Wohnung, tragen Sie in deren Feld den Betrag ein, den die Abrechnung für Ihre Wohnung nennt, ohne etwas dazuzurechnen. Den Teil des CO₂-Anteils, der auf Ihre Wohnung entfällt, tragen Sie auf der Seite Heizkosten in der Karte „CO₂-Kosten“ unter „davon für Ihre selbst bewohnte Wohnung“ ein: Steht auf der Einzelabrechnung Ihrer Wohnung ein vom Vermieter übernommener CO₂-Betrag, nehmen Sie diesen. Nennt die Abrechnung solche Beträge bei den Mietern, aber nicht bei Ihrer Wohnung, tragen Sie 0 ein; dann gehört nichts davon ins Private. Nur wenn sie gar keine Beträge je Wohnung nennt, lassen Sie das Feld leer, und Mietfuchs rechnet näherungsweise: CO₂-Anteil × Betrag Ihrer Wohnung ÷ Summe aller Nutzerbeträge für Heizung und Warmwasser.' },
      { page: 'kosten', view: 'positionen', text: 'Nennt die Abrechnung Arbeitskosten, tragen Sie sie unter „§35a-Lohn“ ein. Die Abrechnung selbst hängen Sie unter „Beleg (Rechnungskopie)“ an.' },
      // #704: der Sammelbetrag. Getrennte Positionen (Schritt 2) bleiben der genauere Weg.
      { page: 'kosten', view: 'positionen', text: `Nennt die Abrechnung je Mieter nur einen Gesamtbetrag aus Heizung, Warmwasser, Kaltwasser und Abwasser und keine Zwischensumme für Heizung und Warmwasser, tragen Sie diesen Gesamtbetrag ein und setzen über den Betragsfeldern der Einzelbeträge den Haken „${INCLUDES_WATER_LABEL}“. An den Beträgen ändert der Haken nichts; die Abrechnung des Mieters nennt die Zeile dann mit dem Zusatz „${INCLUDES_WATER_SUFFIX}“. Legen Sie jedem Mieter die Einzelabrechnung des Messdienstes bei, denn sie schlüsselt die Kostenarten auf. Die Rechnung des Wasserversorgers, die der Messdienst schon verteilt hat, erfassen Sie dann gar nicht als eigene Position, denn ihre Kosten stecken schon im Betrag des Messdienstes; die Abrechnung warnt, wenn daneben eine Position „Wasser/Abwasser“ auf dieselben Mieter geht. Die Probe der Karte „CO₂-Kosten“ vergleicht den Betrag mit den Kosten für Heizung und Warmwasser allein und geht so nicht auf: Hat der Messdienst den CO₂-Anteil des Vermieters vor der Verteilung abgezogen, wählen Sie dort ${enclosedWay()}. Weist er ihn nur aus, passt der Sammelbetrag nicht; dann erfassen Sie Heizung und Warmwasser und das Wasser als getrennte Positionen, damit Mietfuchs den Anteil abziehen kann.` },
      { page: 'heizkosten', text: `Für Abrechnungszeiträume, die am oder nach dem ${CO2_FROM} beginnen, öffnen Sie die Seite Heizkosten und füllen die Karte „CO₂-Kosten“ aus: die Antwort auf die Frage nach der Abzugszeile, die Summe der Kosten aller Nutzer und die Zahlen der CO₂-Seite der Abrechnung. Die Zeile „Probe“ zeigt, ob der Betrag Ihrer Position dazu passt. Die Seite erscheint, sobald unter Stammdaten eine Heizanlage eingerichtet ist.` },
      { page: 'heizkosten', text: 'Statt abzutippen, können Sie die Abrechnung auf der Seite Heizkosten in der Karte „Messdienstabrechnung auslesen“ hochladen: Die KI liest Nutzerbeträge, eine darin enthaltene Nutzerwechselgebühr, Summen, CO₂-Angaben und die Ermittlung des Warmwassers und schlägt sie vor. Sie ordnen jede Nutzerzeile einem Mieter, Ihrer eigenen Wohnung oder dem Leerstand zu und prüfen jede Zahl am Beleg, bevor Sie mit „Positionen anlegen“, „CO₂-Angaben übernehmen“ und „Ermittlung übernehmen“ speichern. Den Betrag der Heizposition setzt Mietfuchs dabei schon vor dem Abzug des CO₂-Anteils an.' },
      { page: 'abrechnung', text: 'Prüfen Sie in der Abrechnung, ob für jeden Mieter ein Betrag eingetragen ist.' },
    ],
    result: [
      'Jeder Mieter trägt genau seinen Betrag, ohne Tagesanteil; bei einem Wechsel teilt der Messdienst selbst auf.',
      'Mit den CO₂-Angaben prüft Mietfuchs, ob der Betrag der Position zur Abrechnung passt. Beim Vorwegabzug steht der CO₂-Anteil des Vermieters für die vermieteten Wohnungen mit dem Grund „CO₂-Anteil des Vermieters“ beim Vermieter und in der Steuerübersicht als Werbungskosten; der Teil, der auf Ihre selbstgenutzte Wohnung entfällt, gehört zu Ihrem Eigenanteil und ist privat.',
      'Weist der Messdienst die CO₂-Kosten nur aus, ohne sie abzuziehen, bekommt jeder Mieter eine eigene Zeile „CO₂-Kosten: Anteil des Vermieters“.',
      'Fehlt für einen Mieter ein Betrag, sagt die Abrechnung es. Mehr als der Rechnungsbetrag lässt sich nicht verteilen, und eine Gutschrift nicht nach Einzelbeträgen.',
      'Für die Prüfung nach der Heizkostenverordnung zählen Einzelbeträge als Verteilung nach Verbrauch.',
      `Wählen Sie ${enclosedWay()}, prüft und bucht Mietfuchs keine CO₂-Aufteilung: Die Abrechnung jedes Mieters verweist statt des Blocks „CO₂-Kostenaufteilung“ auf die beiliegende Heizkostenabrechnung des Messdienstes, und ein Hinweis erinnert an die Beilage. ${enclosedCondition()}`,
    ],
    example: 'Die Heizkostenabrechnung nennt 1.200 € für Wohnung A, 1.100 € für Wohnung B und 600 € für Ihre eigene Wohnung, zusammen 2.900 €. Vorher abgezogen hat der Messdienst unter „abzüglich CO₂-Kosten Vermieter“ 100 €, die Sie als Vermieter tragen. Bezahlt haben Sie also 3.000 €, und das ist der Betrag der Position. Die Mieter tragen 1.200 € und 1.100 €; in das Feld Ihrer Wohnung kommen 600 €. In der Karte „CO₂-Kosten“ tragen Sie 2.900 € als Summe der Kosten aller Nutzer und 100 € als CO₂-Anteil des Vermieters ein; die Probe erwartet 3.000 € und findet sie. Die Einzelabrechnung Ihrer Wohnung nennt 20,69 € als vom Vermieter übernommen (die Näherung 100 × 600 ÷ 2.900 ergäbe dasselbe); Ihr Eigenanteil ist damit 620,69 €. Die übrigen 79,31 € stehen als CO₂-Anteil des Vermieters in der Steuerübersicht als Werbungskosten. Mit 2.900 € als Betrag fehlten sie dort.',
    caveats: [
      { text: `Bei einer Zentralheizung sind mindestens ${SHARE.min} und höchstens ${SHARE.max} Prozent der Kosten nach Verbrauch zu verteilen; das erledigt der Messdienst. Wird nicht nach Verbrauch abgerechnet, darf der Mieter um ${CUT} Prozent kürzen.`, norm: '§ 7 Abs. 1, § 8 Abs. 1, § 12 Abs. 1 HeizkostenV' },
      { text: 'Beim Mieterwechsel muss eine Zwischenablesung stattfinden; melden Sie dem Messdienst den Auszug rechtzeitig.', norm: '§ 9b HeizkostenV' },
      { text: `Fallen für die Heizung CO₂-Kosten an, sind sie zwischen Ihnen und dem Mieter nach dem CO₂-Ausstoß des Gebäudes aufzuteilen. Die Heizkostenabrechnung muss den Anteil des Mieters, die Einstufung des Gebäudes und die Berechnungsgrundlagen ausweisen; fehlt das, darf der Mieter seinen Anteil an den Heizkosten um ${CO2_CUT} Prozent kürzen. Die großen Messdienste teilen auf, wenn Sie ihnen die CO₂-Angaben Ihrer Brennstoffrechnung melden, und weisen die Angaben in ihrer Abrechnung aus; legen Sie sie dem Mieter mit Ihrer Abrechnung bei.`, norm: '§ 5 Abs. 2, § 7 Abs. 3 und 4 CO2KostAufG' },
      // #704, Rechtslage gelesen am 27.11.2026 (shared/includesWater.ts).
      { text: `Eine Betriebskostenabrechnung muss die Kosten nach Kostenarten trennen; eine unzulässige Zusammenfassung ist ein formeller Mangel der Position, der sich nach Ablauf der Abrechnungsfrist nicht mehr heilen lässt. ${COMBINED_LINE_RISK} Mit dem Haken warnt die Abrechnung und nennt je Mieter den Betrag der Zeile; die Einzelabrechnung des Messdienstes liegt in jedem Fall bei.`, norm: COMBINED_LINE_NORM },
      { text: `Legen Sie die Abrechnung des Messdienstes bei, statt die CO₂-Angaben zu übertragen, bleibt der Ausweis Ihre Pflicht: In der Heizkostenabrechnung weisen Sie den Anteil des Mieters an den CO₂-Kosten, die Einstufung des Gebäudes und die Berechnungsgrundlagen aus; fehlt das, darf der Mieter seinen Anteil an den Heizkosten ebenso kürzen. Ob der Verweis auf die beiliegende Abrechnung des Messdienstes dafür genügt, ist nicht entschieden.`, norm: '§ 7 Abs. 3 und 4 CO2KostAufG' },
      { text: `Den CO₂-Anteil des Vermieters, den der Messdienst vorab abgezogen hat, kennt Mietfuchs bei beiliegender Abrechnung nicht als eigenen Posten: Wer ihn als Werbungskosten ansetzen will, nimmt als Betrag der Position die Summe aller Nutzer plus diesen Anteil. ${ENCLOSED_SELF_USED}` },
      { text: 'Weist die Abrechnung keinen CO₂-Anteil des Vermieters aus, fragen Sie beim Messdienst nach, bevor Sie abrechnen. Oder beantworten Sie die Frage nach der Abzugszeile mit „gar nicht aufgeteilt“ und tragen die Rechnung des Versorgers auf der Seite Heizkosten als Lieferung ein, „vom Messdienst angesetzt“; dann teilt Mietfuchs selbst auf.' },
      { text: 'Nicht jeder Messdienst setzt für eine selbstgenutzte Wohnung einen vom Vermieter übernommenen CO₂-Anteil an. Sehen Sie deshalb in die Einzelabrechnung Ihrer Wohnung, bevor Sie in der Karte „CO₂-Kosten“ etwas eintragen (Schritt 3).' },
      { text: 'Wo in der Abrechnung die Summe der Kosten aller Nutzer steht, beschreibt die Anleitung zum Aufteilen der CO₂-Kosten.' },
      { text: 'Rechnet der Messdienst mit den Warmwasserkosten auch das Wasser ab, das erwärmt wird (oft „Kaltwasseranteil für Warmwasser“), gehört dieser Betrag zu „Heizung und Warmwasser“. Erfassen Sie ihn nicht noch einmal unter „Wasser/Abwasser“.', norm: '§ 8 Abs. 2 HeizkostenV' },
      { text: 'Rechnet der Messdienst auch Kaltwasser und Abwasser ab, erfassen Sie diese Kosten als eigene Position mit der Kostenart „Wasser/Abwasser“. Zahlen Ihre Mieter dafür zusammen mit Heizung und Warmwasser eine zweite Vorauszahlung neben der für die übrigen Betriebskosten, wählen Sie unter Stammdaten in der Karte „Heizung“ nach „Vorauszahlung aufteilen“ bei „Was deckt die zweite Vorauszahlung?“ den Eintrag „Heizung, Warmwasser und Wasser/Abwasser“. An den Summen der Abrechnung ändert das nichts: Die Abrechnung weist die zweite Vorauszahlung dann so aus, und bei der Anpassung der Vorauszahlung zählen die Kosten für Wasser und Abwasser zu ihrem Teil. Das geht nur, wenn Heizung und übrige Betriebskosten in einer Abrechnung stehen; eine eigene Heizkostenabrechnung je Heizperiode rechnet nur Heizung und Warmwasser ab.', norm: 'BGH, Urteil vom 26.10.2011, VIII ZR 268/10, Rn. 11; BGH, Urteil vom 28.09.2011, VIII ZR 294/10, Rn. 26' },
      { text: 'Melden Sie dem Messdienst auch den Betriebsstrom der Heizung (Brenner, Umwälzpumpe, Regelung), damit er ihn mit den Heiz- und Warmwasserkosten verteilt, oder tragen Sie ihn selbst; als Allgemeinstrom dürfen Sie ihn nicht verteilen. Läuft er über den Stromzähler des Hauses, ziehen Sie denselben Betrag beim Allgemeinstrom ab; die Karte „Betriebsstrom“ auf der Seite Heizkosten schätzt ihn nach Leistung und Heiztagen oder nimmt Ihren selbst geschätzten Betrag und legt den Abzug an. Die Geräte merkt sie sich an der Heizanlage; im nächsten Jahr tragen Sie nur die Heiztage ein, und eine gebuchte Schätzung ändern Sie in derselben Karte.', norm: '§ 7 Abs. 2, § 8 Abs. 2 HeizkostenV; BGH, Urteil vom 03.06.2016, V ZR 166/15' },
    ],
    gaps: [
      { text: 'Verschiedene Geräte in einer Heizanlage (Wärmezähler neben Heizkostenverteilern) brauchen eine Vorerfassung nach Gruppen; die rechnet Mietfuchs noch nicht.' },
    ],
    terms: ['individualAmounts', 'combinedLine', 'heatingCostOrdinance', 'ownShare', 'labor35a', 'co2Deducted', 'operatingPower'],
  },
  co2Costs: {
    group: 'heating',
    title: 'CO₂-Kosten der Heizung aufteilen',
    applies: `Sie heizen mit Gas, Heizöl, Flüssiggas oder Kohle, oder Ihr Wärmelieferant weist CO₂-Kosten aus, und ein Messdienst oder die Hausverwaltung erstellt die Heizkostenabrechnung. Für Abrechnungszeiträume, die am oder nach dem ${CO2_FROM} beginnen, sind die CO₂-Kosten zwischen Ihnen und den Mietern aufzuteilen.`,
    steps: [
      { page: 'stammdaten', view: 'heizung', text: 'Richten Sie in der Karte „Heizung“ die Heizanlage ein, falls noch nicht geschehen: den Energieträger und bei der Frage, wer abrechnet, „Ein Messdienst oder die Hausverwaltung“.' },
      { page: 'kosten', view: 'positionen', text: 'Sehen Sie zuerst in der Kostenaufstellung des Messdienstes nach, ob eine Zeile den CO₂-Anteil des Vermieters vor der Verteilung abzieht, etwa „Abzüglich CO₂-Kosten Vermieter“. Ein Betrag „vom Vermieter übernommen“ bei den einzelnen Mietern ist dafür kein Zeichen.' },
      { page: 'kosten', view: 'positionen', text: 'Erfassen Sie die Abrechnung des Messdienstes wie in der Anleitung zur fertigen Abrechnung eines Messdienstes. Mit dieser Zeile ist der Betrag die Summe der Kosten aller Nutzer plus den CO₂-Anteil des Vermieters. Ohne diese Zeile ist der Betrag die Summe der Kosten aller Nutzer. Als Einzelbeträge tragen Sie die Beträge der Mieter wie in der Abrechnung ein, ohne selbst etwas abzuziehen.' },
      { page: 'heizkosten', text: 'Öffnen Sie die Seite Heizkosten und beantworten Sie in der Karte „CO₂-Kosten“ die Frage nach der Abzugszeile. Darunter steht eine Beispielzeile, an der Sie die Zeile erkennen.' },
      { page: 'heizkosten', text: 'Tragen Sie die Summe der Kosten aller Nutzer für Heizung und Warmwasser ein, so wie sie gedruckt ist. Finden Sie diese Zeile nicht, setzen Sie den Haken „Ich finde diese Zeile nicht“ und tragen die Beträge der leeren oder nicht eingetragenen Einheiten ein; dann rechnet Mietfuchs die Summe aus den Einzelbeträgen.' },
      { page: 'heizkosten', text: 'Übertragen Sie von der CO₂-Seite der Abrechnung den Ausstoß je Quadratmeter, den Anteil des Vermieters in Prozent, die CO₂-Kosten insgesamt und den Anteil des Vermieters in Euro, dazu „CO₂-Ausstoß insgesamt laut Abrechnung (kg)“ und „Wohnfläche laut Abrechnung (m²)“: Aus diesen beiden ist der Wert je Quadratmeter berechnet, und die Abrechnung muss sie als Berechnungsgrundlagen nennen. Unter „Nutzeinheiten laut Abrechnung“ steht die Zahl der Wohnungen und anderen Einheiten, auf die der Messdienst verteilt hat, auch leere. Die Zeile „Probe“ zeigt, ob der Betrag Ihrer Position dazu passt.' },
      { page: 'heizkosten', text: 'Nennt die Abrechnung je Mieter einen Betrag „vom Vermieter übernommen“, tragen Sie ihn beim Mieter ein; sonst rechnet Mietfuchs ihn nach dem Anteil an den Heizkosten.' },
    ],
    result: [
      'Bei einer Abzugszeile bleibt jeder Mieter bei seinem Betrag; der CO₂-Anteil des Vermieters steht beim Vermieter mit dem Grund „CO₂-Anteil des Vermieters“ und in der Steuerübersicht als Werbungskosten, der Teil Ihrer eigenen Wohnung im Eigenanteil.',
      'Ohne Abzugszeile bekommt jeder Mieter eine eigene Zeile „CO₂-Kosten: Anteil des Vermieters“ mit seinem Abzug.',
      `Geht die Probe nicht auf, bucht Mietfuchs nichts und nennt die Kürzung von ${CO2_CUT} % je Mieter; ebenso, wenn der Messdienst gar nicht aufgeteilt hat.`,
      'Die Abrechnung jedes Mieters enthält den Block „CO₂-Kostenaufteilung“ mit Einstufung und Grundlagen.',
      `Wollen Sie bei einer Abzugszeile die Angaben nicht übertragen, wählen Sie ${enclosedWay()}: Mietfuchs prüft und bucht dann nichts, und die Abrechnung des Mieters verweist auf die beiliegende Heizkostenabrechnung des Messdienstes. Ohne Abzugszeile gibt es diese Wahl nicht, denn dann muss Mietfuchs den Anteil des Vermieters abziehen.`,
    ],
    example: 'Die Kostenaufstellung eines Messdienstes nennt „Anlieferung Brennstoff“ 3.540,00 €, darunter „Abzüglich CO₂-Kosten Vermieter“ 87,50 €; die Kosten aller Nutzer ergeben 3.845,51 €. Sie beantworten die Frage nach der Abzugszeile mit „Ja“ und tragen 3.845,51 € und 87,50 € ein. Der Betrag Ihrer Position ist 3.845,51 € + 87,50 € = 3.933,01 €, und die Probe geht auf. Die Mieter tragen ihre Beträge unverändert; die 87,50 € stehen beim Vermieter als CO₂-Anteil, und in der Steuerübersicht stehen 3.933,01 € als Werbungskosten.',
    caveats: [
      { text: `Fehlt die Aufteilung oder der Ausweis der CO₂-Kosten in der Heizkostenabrechnung, darf jeder Mieter seinen Anteil an den Heizkosten um ${CO2_CUT} Prozent kürzen.`, norm: '§ 7 Abs. 3 und 4 CO2KostAufG' },
      { text: 'Wo die Summe der Kosten aller Nutzer steht, ist je Messdienst verschieden. Bei Techem heißt die Zeile „Summe der Nutzerkosten Heizungsanlage“. Bei ista steht sie im Abschnitt „Aufteilung der Gesamtkosten“ als Gesamtbetrag der Zeile „Heiz- und Warmwasserkosten“; die Abzugszeile heißt dort „Abzug CO2-Kosten Anteil Vermieter“ und steht in der „Aufstellung der Gesamtkosten“ (Musterabrechnung 2025). Für Brunata, Minol und KALO liegt Mietfuchs keine Musterabrechnung vor; suchen Sie die gedruckte Summe der Kosten aller Nutzer für Heizung und Warmwasser, bei einer Abzugszeile die Summe nach dem Abzug.' },
      { text: 'Ob ein Messdienst den Anteil des Vermieters vorab abzieht, ist nicht bei allen Messdiensten gleich; deshalb fragt Mietfuchs danach, statt es je Messdienst anzunehmen.' },
      { text: 'Ist ein Abrechnungszeitraum von unter einem Jahr vereinbart, werden die Grenzen der Stufentabelle anteilig gekürzt.', norm: '§ 5 Abs. 1 Satz 4 CO2KostAufG' },
    ],
    // Keine bekannte Lücke: Das Blatt „CO₂-Angaben für den Messdienst“ gibt es auf der Seite Heizkosten (#210).
    gaps: [],
    terms: ['co2Split', 'co2Stage', 'co2Deducted', 'co2Area'],
  },
  // Heizung PR 10 (#99, Entwurf 11.4): die eigene Heizkostenabrechnung. Beispiel nachgerechnet in guides.test.ts.
  heatingSelf: {
    group: 'heating',
    title: 'Heizkosten selbst abrechnen',
    applies: 'Ihr Haus hat eine Zentralheizung, und Sie lesen die Wärmezähler oder die elektronischen Heizkostenverteiler (und, wenn die Heizung auch das Warmwasser bereitet, die Warmwasserzähler) jeder Wohnung selbst ab, oder ein Ablesedienst nennt Ihnen die Werte je Wohnung, und Sie rechnen selbst ab. Mietfuchs verteilt dann nach der Heizkostenverordnung in Grund- und Verbrauchskosten.',
    steps: [
      { page: 'stammdaten', view: 'heizung', text: 'Klicken Sie oben rechts auf „Heizung einrichten“, wählen Sie die Energie und bei der Frage, wer abrechnet, „Ich selbst, mit Zählern oder Heizkostenverteilern“.' },
      { page: 'stammdaten', view: 'heizung', text: 'Beantworten Sie danach die Fragen zu Warmwasser, Erfassung, Wärmeschutz und dem Anteil nach Verbrauch und klicken Sie auf „Speichern“. Nennt Mietfuchs Heizpositionen, wählen Sie für jede Teil und Ziel. Den Anteil und die Antwort zum Wärmeschutz ändern Sie später auf der Seite Heizkosten. Wechseln Sie später die Erfassung, etwa von Heizkostenverteilern zu den Werten eines Ablesedienstes, klicken Sie in der Karte „Heizung“ auf „Erfassung ändern“; der Anteil nach Verbrauch und Teil und Ziel der Heizpositionen bleiben dabei, wie sie sind.' },
      { page: 'zaehler', text: 'Tragen Sie die Stände der angelegten Zähler zu Beginn und Ende der Heizperiode ein, beim Mieterwechsel zum Auszugstag.' },
      { page: 'zaehler', text: 'Mit Heizkostenverteilern legen Sie je Heizkörper einen Zähler mit der Sparte „Heizkostenverteiler“ an und wählen die Skala. Bei der Einheitsskala tragen Sie den Bewertungsfaktor des Heizkörpers ein. Setzt das Gerät am Stichtag auf null, tragen Sie in seinen Ablesungen den „Stichtagswert laut Anzeige“ ein und klicken auf „Speichern“.' },
      { page: 'heizkosten', text: 'Liefert ein Ablesedienst die Werte, etwa bei Verdunstern, tragen Sie sie auf der Seite Heizkosten in der Karte „Werte des Ablesedienstes“ je Wohnung und Nutzungszeitraum ein und klicken auf „Speichern“.' },
      { page: 'kosten', view: 'positionen', text: 'Erfassen Sie Brennstoff, Betriebsstrom, Wartung und Zählermiete als Position „Heizung und Warmwasser“; der Schlüssel ist „nach Heizkostenverordnung“, dazu der Teil der Heizkosten unter „Weitere Angaben“ und das Ziel.' },
      { page: 'heizkosten', text: 'Bereitet die Heizung auch das Warmwasser, wählen Sie auf der Seite Heizkosten in der Karte „Warmwasser“, wie die Wärme dafür bestimmt wird. Ohne Wärmezähler am Speicher tragen Sie das Warmwasser in m³ und seine Temperatur ein; bei Gas wählen Sie an der Rechnung unter „Kilowattstunden der Rechnung berechnet nach“ Brennwert oder Heizwert.' },
      { page: 'heizkosten', text: 'Auf der Seite Heizkosten zeigt die Karte „Was fehlt noch“ je Heizperiode, welche Schritte offen sind. Prüfen Sie darunter in der Karte „Ablesungen“ die Ablesungen jeder Wohnung. Fehlt beim Mieterwechsel eine Zwischenablesung, antworten Sie mit „Nicht möglich“ (mit Grund) oder „Nicht durchgeführt“. Wählen Sie in der Karte Ableseergebnis jede Wohnung und klicken Sie auf „Ableseergebnis drucken“; das Blatt geht an den Mieter dieser Wohnung.' },
      { page: 'heizkosten', text: 'Kann der Verbrauch einer Wohnung nicht ordnungsgemäß erfasst werden, etwa weil ein Gerät ausgefallen ist, klicken Sie auf der Seite Heizkosten in der Karte „Schätzung (§ 9a)“ bei der Wohnung auf „Schätzung anlegen“. Mietfuchs schlägt den Durchschnitt des Gebäudes je m² vor und nennt vorher den Anteil an der Fläche; wählen Sie den Grund, tragen Sie die Begründung ein (sie steht auf der Abrechnung des Mieters), bestätigen Sie, dass der Verbrauch nicht ordnungsgemäß erfasst werden konnte, und klicken Sie im Seitenfenster auf „Anlegen“.' },
      { page: 'heizkosten', text: 'Tragen Sie auf der Seite Heizkosten in der Karte „Angaben zur Abrechnung (§ 6a)“ die Steuern und Abgaben laut Rechnung ein, den Vergleichswert eines Durchschnittsnutzers mit seiner Quelle (etwa von Ihrem Ablesedienst; rechnen Sie mit Wärmezählern ohne Ablesedienst ab, nennt die Hilfe am Feld unter „Woher bekomme ich den Vergleichswert ohne Ablesedienst?“ einen Weg), die Klimafaktoren dieser und der vorigen Heizperiode mit ihrer Quelle und ob Ihr Mietvertrag ein Verbrauchervertrag ist (Sie vermieten als Unternehmer an einen Verbraucher), und klicken Sie auf „Speichern“.' },
      { page: 'heizkosten', text: 'Sind Zähler als fernablesbar eingetragen, erstellt Mietfuchs auf der Seite Heizkosten in der Karte „Monatliche Verbrauchsinformation“ je Mieter und Monat die Information aus den Zählerständen am Monatsende. Tragen Sie dort den Vergleichswert eines Durchschnittsnutzers mit seiner Quelle ein, drucken Sie das Blatt je Mieter und vermerken Sie den Tag der Mitteilung.' },
      { page: 'heizkosten', text: 'Gilt für Ihr Haus eine Ausnahme der Heizkostenverordnung, haben Sie im Zweifamilienhaus mit eigener Wohnung etwas anderes vereinbart oder bekommen die Mieter die monatliche Verbrauchsinformation vom Messdienst, geben Sie das in der Karte „Ausnahmen und Vereinbarungen“ an; die Antwort gilt ab dieser Heizperiode.' },
    ],
    result: [
      'Die Kosten jedes Topfs (Heizung, Warmwasser) gehen zum gewählten Anteil nach Verbrauch, der Rest nach Wohnfläche, bei der Heizung auf Wunsch nach beheizter Fläche oder umbautem Raum (beides tragen Sie je Wohnung im Fenster „Eigene Heizkostenabrechnung einrichten“ ein); bei verbundener Warmwasserbereitung teilt Mietfuchs die gemeinsamen Kosten nach der Wärme für das Warmwasser: gemessen am Warmwasserspeicher oder, wo das Messen unzumutbar wäre, nach den Formeln der Heizkostenverordnung; Brennstoff in Litern, Kilogramm oder Kubikmetern mit dem Heizwert laut Rechnung.',
      'Beim Mieterwechsel trägt jeder seinen abgelesenen Verbrauch; die Grundkosten der Heizung teilen sich nach Gradtagen, die des Warmwassers nach Tagen.',
      'Leerstand und Eigennutzung sind Nutzer wie Mieter; ihren Anteil tragen Sie. Die Abrechnung druckt den Block „Heizkostenabrechnung“ mit den Preisen je m², kWh und m³, bei Heizkostenverteilern und Ablesedienst je Einheit.',
      'Bei Heizkostenverteilern zählt jedes Gerät mit seinem Bewertungsfaktor; jeder Mieter bekommt seine Geräte mit Einheiten, Skala und Faktor ausgewiesen. Die Werte eines Ablesedienstes zählen wie abgelesen.',
      'Mit der Abrechnung druckt Mietfuchs für jeden Mieter die Informationen nach § 6a: Energieträger, Steuern und Abgaben, Entgelte der Erfassung, Kontaktadressen, den Vergleich mit dem Durchschnittsnutzer und den witterungsbereinigten Vergleich mit dem vorhergehenden Abrechnungszeitraum als Balken, beides nur mit seinen eigenen Zahlen. Fehlt einem Mieter eine Angabe, nennt die Abrechnung seine Kürzung.',
      `Ein geschätzter Verbrauch gilt für die ganze Heizperiode der Wohnung; wer bis zu einem Mieterwechsel gültig abgelesen ist, behält seinen Wert. Betrifft die Schätzung mehr als ${ESTIMATE_THRESHOLD} % der Fläche, gehen die Kosten dieses Topfs nur nach der Fläche.`,
      `Haben Sie an einer Ablesung „Stand geschätzt (nicht abgelesen)“ angehakt, zählt die Fläche der Wohnung für diese Grenze mit. Darüber warnt Mietfuchs, rechnet aber weiter nach Verbrauch mit den geschätzten Ständen, bis Sie die Schätzung in der Karte „Schätzung (§ 9a)“ eintragen.`,
    ],
    example: 'Zwei Wohnungen à 50 m², Fernwärme 3.000 €, kein zentrales Warmwasser, 70 % nach Verbrauch. Grundkosten 30 %: 900 €, je Wohnung 450 €. Verbrauchskosten 70 %: 2.100 € für 10.000 kWh. Wohnung A: 4.000 kWh, 840 €, zusammen 1.290 €. Wohnung B: 6.000 kWh, zusammen 1.710 €.',
    caveats: [
      { text: `Zwischen ${SHARE.min} und ${SHARE.max} Prozent der Kosten sind nach Verbrauch zu verteilen; bei Öl- oder Gasheizung in einem Haus mit Wärmeschutz unter dem Niveau von 1994 und überwiegend gedämmten Leitungen ${FORCED} Prozent der Heizkosten. Mehr geht nur mit einer Vereinbarung. Wissen Sie es nicht, liegen Sie mit ${FORCED} Prozent in jedem Fall richtig.`, norm: '§ 7 Abs. 1, § 8 Abs. 1, § 10 HeizkostenV' },
      { text: 'Den Anteil ändern Sie nach der ersten Festlegung nur aus den dort genannten Gründen, durch Erklärung gegenüber den Mietern und nur für künftige Abrechnungszeiträume.', norm: '§ 6 Abs. 4 HeizkostenV' },
      { text: 'Beim Mieterwechsel ist eine Zwischenablesung Pflicht. Wird sie nicht durchgeführt, rechnet Mietfuchs ersatzweise nach Gradtagen und Tagen, und der Mieter kann seinen Anteil kürzen; die Abrechnung nennt die Beträge.', norm: '§ 9b HeizkostenV' },
      { text: 'Die Kosten der Zwischenablesung sind keine Betriebskosten; sie trägt der Vermieter, soweit im Mietvertrag nichts anderes vereinbart ist.', norm: 'BGH VIII ZR 19/07' },
      { text: `Wird entgegen der Verordnung nicht nach Verbrauch verteilt, etwa weil keine Zähler eingebaut sind, darf jeder Mieter seinen Anteil um ${CUT} Prozent kürzen.`, norm: '§ 12 Abs. 1 Satz 1 HeizkostenV' },
      { text: 'Bei Zählern, die nicht aus der Ferne ablesbar sind, teilen Sie jedem Mieter das Ergebnis der Ablesung in der Regel innerhalb eines Monats mit.', norm: '§ 6 Abs. 1 HeizkostenV' },
      { text: 'Verwenden dürfen Sie nur Zähler und Heizkostenverteiler, deren Eignung eine sachverständige Stelle bestätigt hat; sie müssen für das Heizsystem geeignet und fachgerecht angebracht sein. Der Bewertungsfaktor eines Heizkostenverteilers hängt am Heizkörper; lassen Sie ihn fachgerecht ermitteln, etwa vom Messdienst oder vom Betrieb, der die Geräte anbringt.', norm: '§ 5 Abs. 1 Satz 2 und 4 HeizkostenV' },
      { text: `Die Wärme für das Warmwasser ist mit einem Wärmezähler zu messen. Eine Formel ist nur erlaubt, wenn das Messen unzumutbar aufwendig wäre; sonst darf jeder Mieter seinen Anteil an den Heiz- und Warmwasserkosten um ${CUT} Prozent kürzen.`, norm: '§ 9 Abs. 2, § 12 Abs. 1 Satz 1 HeizkostenV; BGH, Urteil vom 12.01.2022, VIII ZR 151/20' },
      { text: 'Geschätzt werden darf nur, wenn der Verbrauch wegen Geräteausfalls oder aus einem anderen zwingenden Grund nicht ordnungsgemäß erfasst werden kann. Auch ein Ablesefehler ist ein solcher Grund, wenn sich der Wert nicht mehr ermitteln lässt; im entschiedenen Fall war die Ablesung nicht nachholbar. Lässt sich ein Wert noch ablesen, ist er abzulesen; eine Ablesung einige Tage neben dem Stichtag ist kein Grund zu schätzen.', norm: '§ 9a Abs. 1 HeizkostenV; BGH, Urteil vom 16.11.2005, VIII ZR 373/04' },
      { text: 'Für die Grenze des § 9a Abs. 2 zählt Mietfuchs die ganze Fläche einer Wohnung, auch wenn nur ein Teil der Heizperiode geschätzt ist, und prüft Heizung und Warmwasser getrennt. Die Verordnung sagt dazu nichts Ausdrückliches; das ist eine Auslegung von Mietfuchs.', norm: '§ 9a Abs. 2 HeizkostenV' },
      { text: `Hat eine Wohnung gar kein Gerät, die übrigen aber schon, ist das kein Geräteausfall, sondern eine Lücke der Ausstattung (§ 4 Abs. 1 und 2). Ob § 9a dann gilt, ist nicht entschieden. Mietfuchs setzt für die Wohnung den Durchschnitt je m² der abgelesenen Wohnungen an und zählt ihre Fläche für die Grenze von ${ESTIMATE_THRESHOLD} % mit; darüber, oder wenn alle übrigen Wohnungen geschätzt sind, geht der Topf nur nach Fläche. Diese Wahl ist eine Festlegung von Mietfuchs. Dafür spricht: Grundsätzlich ist jede den Verbrauch des Nutzers einbeziehende Abrechnung einer reinen Abrechnung nach Wohnflächen vorzuziehen (VIII ZR 329/14, Rn. 17); in einem Fall ohne Ausstattung oder Ablesung hat der BGH § 9a nur mangels Schätzungsgrundlage abgelehnt (VIII ZR 261/06, Rn. 15); und die Grenze von ${ESTIMATE_THRESHOLD} % ist die Grenze, bis zu der Ersatzkriterien hinzunehmen sind (VIII ZR 264/19, Rn. 28). Dagegen spricht: Rein nach Fläche ist abzurechnen, wenn ein auf den Verbrauch bezogener Anteil nicht ermittelt worden ist und nicht mehr ermittelt werden kann (VIII ZR 329/14, Rn. 18, mit Verweis auf VIII ZR 261/06 zum Haus ohne Ausstattung). Für eine einzelne Wohnung ohne Gerät neben ausgestatteten ist beides nicht entschieden. Die Mieter der Wohnung dürfen ihren Anteil an den Kosten dieses Topfs um ${CUT} % kürzen (VIII ZR 151/20, Rn. 35); für die übrigen nennt Mietfuchs die Kürzung vorsorglich, denn ihr Anteil hängt vom angesetzten Wert ab (Rn. 23: „auch nur teilweise“; Auslegung). Gekürzt wird nur der Topf ohne Erfassung, nicht der mit genutzten Geräten (VIII ZR 195/04).`, norm: '§ 4 Abs. 1 und 2, § 9a, § 12 Abs. 1 Satz 1 HeizkostenV; BGH, Urteil vom 14.09.2005, VIII ZR 195/04; BGH, Urteil vom 31.10.2007, VIII ZR 261/06, Rn. 15; BGH, Urteil vom 20.01.2016, VIII ZR 329/14, Rn. 17 f.; BGH, Urteil vom 27.10.2021, VIII ZR 264/19, Rn. 28; BGH, Versäumnisurteil vom 12.01.2022, VIII ZR 151/20, Rn. 23, 35' },
      { text: `Für Abrechnungszeiträume, die vor dem ${HEAT_PUMP_FROM} beginnen, galten die Vorschriften zur Verteilung nicht für Gebäude, die überwiegend mit Wärme aus Wärmepumpen versorgt werden. Mietfuchs fragt deshalb bei einer Wärmepumpe, ob sie mehr als die Hälfte der Wärme liefert.`, norm: '§ 11 Abs. 1 Nr. 3 Buchst. a HeizkostenV in der alten Fassung' },
      { text: `Zur Abrechnung nach Verbrauch gehören die Informationen nach § 6a; fehlen sie ganz oder teilweise, darf der Mieter, dem sie fehlen, seinen Anteil um ${INFO_CUT} Prozent kürzen. Der Vergleich mit einem Durchschnittsnutzer stammt aus Vergleichsdaten, etwa der Ablesedienste; ein Durchschnitt Ihres eigenen Hauses ist kein solcher Vergleich.`, norm: '§ 6a Abs. 3, § 12 Abs. 1 Satz 3 HeizkostenV; BR-Drs. 643/21, S. 19 und 21' },
      { text: `Hat ein Mieter im vorhergehenden Abrechnungszeitraum noch nicht in der Wohnung gewohnt, ist der Vergleich nach Nr. 5 für ihn nicht möglich. Eine Ausnahme dafür nennt die Verordnung nicht; Mietfuchs nennt deshalb bis zu ${INFO_CUT} Prozent Kürzung, das ist eine Auslegung von Mietfuchs.`, norm: '§ 6a Abs. 3 Satz 1 Nr. 5 HeizkostenV' },
    ],
    gaps: [
      { text: 'Bei Heizkostenverteilern erstellt Mietfuchs die monatliche Verbrauchsinformation nicht, denn sie ergeben keine Kilowattstunden; dort erstellt sie der Ablesedienst.' },
      { text: 'Verschiedene Geräte in einer Heizanlage (Wärmezähler neben Heizkostenverteilern) brauchen eine Vorerfassung nach Gruppen mit einem eigenen Wärmezähler je Gruppe; die rechnet Mietfuchs noch nicht. Offen ist dabei, ob eine Differenzrechnung genügt (für eine Gemeinschaft der Wohnungseigentümer BGH, V ZR 214/21; für das Mietrecht nicht entschieden) und wie § 6 Abs. 2 zu lesen ist, der auf „§ 5 Absatz 2“ verweist, gemeint ist nach Zusammenhang die Vorerfassung des § 5 Abs. 7.' },
      { text: 'Verdunster wertet Mietfuchs nicht selbst aus und hat das auch nicht vor; übernehmen Sie die Werte des Ablesedienstes.' },
      { text: 'Den Durchschnittsverbrauch einer Nutzergruppe als Grundlage der Schätzung rechnet Mietfuchs nicht, denn er setzt die Vorerfassung nach Gruppen voraus.' },
    ],
    terms: ['heatingCostOrdinance', 'baseCosts', 'consumptionCosts', 'interimReading', 'heatMeter', 'heatCostAllocator', 'hotWaterShare', 'degreeDays', 'heatingEstimate'],
  },
  tenantChange: {
    group: 'year',
    title: 'Mieterwechsel und Leerstand im Jahr',
    applies: 'Ein Mieter zieht im Laufe des Jahres aus, und die Wohnung wird gleich oder erst später wieder vermietet.',
    steps: [
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Klicken Sie beim laufenden Mietverhältnis auf „Mehr“ und dann auf „Mieterwechsel“. Im Fenster tragen Sie das „Auszugsdatum (letzter Miettag)“ ein, dann die Zählerstände zum Auszug („Zwischenablesung der Zähler“) und zuletzt den neuen Mieter.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Steht die Wohnung danach leer, setzen Sie den Haken „Wohnung bleibt vorerst leer (Leerstand)“ (bei anderen Einheiten nach ihrer Art). Mit „Speichern“ wird alles auf einmal gespeichert; den neuen Mieter legen Sie später mit „+ Mietverhältnis anlegen“ an.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Die neue Anschrift des ausgezogenen Mieters tragen Sie an seinem Mietverhältnis ein: ✎ klicken, „Weitere Angaben - Kontakt, Kaution, Vertrag, Mieterhöhung (optional)“ aufklappen und „Abweichende Anschrift (Schriftverkehr)“ ausfüllen. So haben Sie sie beim Versand der Abrechnung zur Hand; auf den Ausdruck kommt sie nicht.' },
      { page: 'zaehler', text: 'Eine Zwischenablesung können Sie auch später nachtragen: Ablesungen des Zählers aufklappen, „+ Ablesung anlegen“ klicken, Datum und Stand eintragen und „Anlegen“. Eine vertippte Ablesung korrigieren Sie mit „✎ Bearbeiten“ in ihrer Zeile und „Speichern“. Konnten Sie zum Auszug nicht ablesen und haben den Stand geschätzt, haken Sie dabei „Stand geschätzt (nicht abgelesen)“ an und tragen die „Begründung der Schätzung“ ein.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Prüfen Sie im Mietkonto, ob die Vorauszahlungen bis zum Auszug eingegangen sind.' },
      { page: 'abrechnung', text: 'Jedes Mietverhältnis bekommt seine eigene Abrechnung. Hat ein Mieter anders gezahlt als angesetzt, auch im Auszugs- oder Einzugsmonat, tragen Sie den gezahlten Betrag mit „✎ anpassen“ ein. Geht die Abrechnung an den ausgezogenen Mieter an einem anderen Tag hinaus oder fehlt noch seine Anschrift, tragen Sie das nach dem Abschluss mit „Versand …“ in seiner Zeile ein.' },
      { page: 'stammdaten', view: 'wohnungen', text: 'Ziehen Sie nach dem Auszug selbst ein oder vermieten Sie Ihre bisher eigene Wohnung zum ersten Mal, öffnen Sie die Wohnung mit „✎ Bearbeiten“ und tragen Sie unter „Nutzungswechsel“ mit „+ Wechsel ab Datum …“ den Tag und die neue Nutzung ein.' },
    ],
    result: [
      'Jeder Mieter trägt seinen Anteil für die Tage, an denen er gemietet hat. Den Anteil für die leeren Tage trägt der Vermieter, mit dem Grund „Leerstand“.',
      'Beim Personenschlüssel zählt eine leerstehende Wohnung je Leerstandstag mit einer Person, und auch diesen Anteil trägt der Vermieter. Wie eine leere Wohnung dort anzusetzen ist, ist nicht abschließend geklärt; die eine Person ist eine Auslegung von Mietfuchs.',
      'Beim Verbrauch teilt eine Zwischenablesung genau auf; ohne sie verteilt Mietfuchs den Verbrauch zwischen zwei Ablesungen tagesanteilig.',
      'Für ein Mietverhältnis, das im Jahr endet, schlägt die Abrechnung keine neue Vorauszahlung vor. Endet es vor dem Monat, ab dem die neue Vorauszahlung gelten soll, kündigt das Anschreiben auch keinen eigenen Betrag an; das Fenster „Anschreiben bearbeiten“ sagt es.',
      'Für den neuen Mieter rechnet die Abrechnung den Vorschlag auf ein volles Jahr hoch, Heizkosten nach Gradtagen. Hat er in seinem ersten Jahr kaum oder keine Heizkosten getragen, etwa weil er im Sommer einzog, gibt es keinen Vorschlag, und ein Hinweis sagt es.',
      'Bleibt nach dem Auszug ein Rückstand offen, führt das Mietkonto ihn in den Folgejahren unter „Offene Salden früherer Mietverhältnisse“ weiter; „Zahlungserinnerung drucken …“ druckt dort einen Brief mit den offenen Monaten. Er bittet um Zahlung bis zu einem Tag Ihrer Wahl und nennt keine Folgen; ob ein Mieter in Verzug ist, prüft Mietfuchs nicht.',
      'Im Auszugs- und Einzugsmonat setzt Mietfuchs Miete und Vorauszahlung anteilig nach Kalendertagen an, im Mietkonto wie in der Abrechnung; das ist eine Auslegung von Mietfuchs, und ein Hinweis nennt den angesetzten Betrag.',
      'Die erste Miete ist im Einzugsmonat spätestens am dritten Werktag ab dem Einzug fällig, wenn der Vertrag nichts anderes bestimmt; das ist eine Auslegung von Mietfuchs. Als Rückstand zählt sie im Mietkonto erst nach dem spätesten erwarteten Eingang der Überweisung. Ist laut Vertrag die erste Miete schon bei Mietbeginn fällig, haken Sie am Mietverhältnis „Erste Miete schon bei Mietbeginn fällig“ an.',
      'Mit einem Nutzungswechsel rechnet Mietfuchs jeden Abschnitt nach seinen Tagen: In der Zeit der Eigennutzung ist der Anteil Ihr Eigenanteil, eine Zeit ohne Mieter in der vermieteten Zeit ist Leerstand. Dass die Kosten gleichmäßig über das Jahr anfallen, ist eine Auslegung von Mietfuchs.',
    ],
    example: 'Eine Wohnung mit 60 von 180 m², Grundsteuer 1.800 € nach Wohnfläche, auf die Wohnung entfallen 600 €. Der alte Mieter wohnt bis 31.03.2025, 90 Tage: 147,95 €. April und Mai steht die Wohnung leer, 61 Tage: 100,27 € trägt der Vermieter. Der neue Mieter zieht am 01.06.2025 ein, 214 Tage: 351,78 €.',
    caveats: [
      { text: 'Zu Teilabrechnungen sind Sie nicht verpflichtet: Auch der ausgezogene Mieter bekommt seine Abrechnung mit der Jahresabrechnung, innerhalb derselben Frist von zwölf Monaten nach Ende des Abrechnungszeitraums.', norm: '§ 556 Abs. 3 Satz 2 und 4 BGB' },
      { text: 'Bei Heizung und Warmwasser ist beim Nutzerwechsel eine Zwischenablesung vorgeschrieben.', norm: '§ 9b HeizkostenV' },
      { text: 'Nach der Abrechnung können Sie und der neue Mieter die Vorauszahlung durch Erklärung in Textform auf eine angemessene Höhe anpassen.', norm: '§ 560 Abs. 4 BGB' },
      { text: 'Abgerechnet wird gegen die Vorauszahlungen, die der Mieter für den Abrechnungszeitraum tatsächlich geleistet hat.', norm: 'BGH, Urteil vom 18.05.2011, VIII ZR 240/10' },
    ],
    gaps: [
      { text: 'Im Fenster „Mieterwechsel“ lässt sich ein Zählerstand nicht als geschätzt kennzeichnen. Öffnen Sie die Zwischenablesung dann auf der Seite Zähler mit „✎ Bearbeiten“ in ihrer Zeile, haken Sie „Stand geschätzt (nicht abgelesen)“ an, tragen Sie die „Begründung der Schätzung“ ein und klicken Sie auf „Speichern“.' },
    ],
    terms: ['vacancy', 'personDays', 'meterReading', 'prepayment', 'partialMonth', 'settlementDeadline', 'usageChange'],
  },
  // #208: Abrechnungszeitraum, der vom Kalenderjahr abweicht (Entwurf 11.4).
  periodMayApril: {
    group: 'year',
    title: 'Abrechnungszeitraum Mai bis April',
    applies: 'Ihr Messdienst rechnet die Heizkosten von Mai bis April ab, oder Ihr Mietvertrag nennt einen anderen Abrechnungszeitraum als das Kalenderjahr.',
    steps: [
      { page: 'stammdaten', view: 'heizung', text: 'Weicht nur der Zeitraum der Heizung ab, weil Ihr Messdienst von Mai bis April abrechnet, die übrigen Kosten aber im Kalenderjahr laufen, stellen Sie nicht das ganze Objekt um: Öffnen Sie in den Stammdaten die Karte „Heizung“ und klicken Sie auf „Zeitraum der Heizung ändern“. Dann entsteht kein Rumpfzeitraum für die übrigen Kosten.' },
      { page: 'stammdaten', view: 'objekt', text: 'Soll das ganze Objekt umgestellt werden, klicken Sie in der Karte „Abrechnungszeitraum“ auf „Abrechnungszeitraum ändern“. Wählen Sie unter „Was möchten Sie ändern?“ den „Wechsel ab einem Monat“, tragen Sie den Monat ein, ab dem neu abgerechnet wird, und klicken Sie auf „Vorschau“. Wählen Sie keinen Monat, mit dem ein Rumpfzeitraum entstünde, dessen Abrechnungsfrist schon abgelaufen ist; die Vorschau sagt es rot.' },
      { page: 'stammdaten', view: 'objekt', text: 'Die Vorschau zeigt den Rumpfzeitraum davor mit seiner Frist und das Ergebnis der betroffenen Abrechnungen je Mieter vorher und nachher. Rechnungen ohne Leistungszeitraum, etwa die Grundsteuer des Jahres, teilt sie nach Tagen auf die neuen Zeiträume auf; Heizkosten teilt sie nicht, dort wählen Sie den Zeitraum, in dem die Wärme verbraucht wurde. Tragen Sie für jede Jahreskorrektur ein, was tatsächlich gezahlt wurde, oder setzen Sie den Haken „keine Korrektur (die Staffel gilt)“. Mit „Speichern“ wird alles gespeichert.' },
      { page: 'kosten', view: 'positionen', text: 'Eine Rechnung für ein Kalenderjahr, etwa die Grundsteuer, erfassen Sie mit ihrem Leistungszeitraum unter „Weitere Angaben“. Mietfuchs teilt sie beim Speichern nach Tagen auf die beiden Abrechnungszeiträume auf („Aufteilen und speichern“).' },
      { page: 'kosten', view: 'positionen', text: 'Reicht der Abrechnungszeitraum über zwei Kalenderjahre, fragt das Formular nach dem „Jahr der Zahlung (Steuer)“.' },
      { page: 'eingang', text: 'Belege im Eingang stehen nach Abrechnungszeitraum; das Feld am Beleg heißt „Zeitraum“. Eine ausgewertete Rechnung bucht Mietfuchs nach ihrem Leistungszeitraum, ohne ihn nach dem Rechnungsdatum. Reicht der Leistungszeitraum über beide Zeiträume, etwa die Grundsteuer des Kalenderjahrs, teilt Mietfuchs die Zeile nach Tagen; sie ist gelb und nennt die Teile. Rechnen Sie nach dem Jahr der Zahlung ab, wählen Sie am Beleg „nach Zahlung“, dann wird nicht geteilt.' },
    ],
    result: [
      'Vor dem Wechsel entsteht ein Rumpfzeitraum. Seine Abrechnung muss zwölf Monate nach seinem Ende zugehen.',
      'Im Rumpfzeitraum rechnet der Vorschlag für die neue Vorauszahlung kalte Kosten nach Tagen hoch und Brennstoff nach Gradtagen, wenn die Brennstoffrechnung als „Brennstoff/Energie“ gekennzeichnet ist und einen Leistungszeitraum hat.',
      'Mietkonto und Steuer bleiben beim Kalenderjahr; die Steuerübersicht nimmt die Eigenanteile aus den Abrechnungen, die das Jahr berühren.',
      'Mit dem Vorjahr vergleicht Mietfuchs erst wieder, wenn zwei gleich lange Zeiträume mit demselben Anfangsmonat vorliegen; haben Sie nur den Zeitraum der Heizung geändert, gilt das nur für die Heizkosten und die Summe.',
      'Eine Position mit Zahlungsdatum oder angegebenem Jahr der Zahlung behält beim Wechsel ihr Steuerjahr; die Vorschau nennt, was danach für die Steuer als verschoben steht. Nur eine Position ohne beides bekommt das Jahr des neuen Zeitraums.',
    ],
    example: 'Umstellung ab Mai 2025: Der Rumpfzeitraum läuft vom 01.01. bis 30.04.2025 und muss bis 30.04.2026 abgerechnet sein. Die Grundsteuer 2025 über 480 € teilt Mietfuchs in 157,81 € für den Rumpf und 322,19 € für 2025/2026.',
    caveats: [
      { text: 'Eine Verkürzung des Abrechnungszeitraums braucht einen sachlichen Grund, etwa die Angleichung an den Messdienst. Legt Ihr Mietvertrag den Zeitraum fest, braucht die Umstellung die Zustimmung der Mieter. Länger als zwölf Monate darf kein Zeitraum sein.', norm: '§ 556 Abs. 3 Satz 1 BGB' },
      { text: 'Heizkosten müssen den Verbrauch im Abrechnungszeitraum abbilden; eine Gasrechnung über einen anderen Zeitraum teilt Mietfuchs nicht nach Tagen auf. Tragen Sie sie auf der Seite Heizkosten als Lieferung ein, grenzt Mietfuchs sie nach Zählerstand oder Gradtagen ab; sonst weist es darauf hin.', norm: 'BGH, Urteil vom 01.02.2012, VIII ZR 156/11' },
    ],
    gaps: [
      { text: 'Eine Gas- oder Fernwärmerechnung über einen anderen Zeitraum grenzt Mietfuchs nur ab, wenn Sie sie auf der Seite Heizkosten als Lieferung eintragen und mit ihrer Position verknüpfen (siehe die Anleitung „Gasrechnung über die Heizperiode hinaus“); von selbst teilt es Heizkosten weder beim Erfassen noch beim Wechsel des Abrechnungszeitraums auf.' },
    ],
    terms: ['billingPeriod', 'shortPeriod', 'accrualPrinciple'],
  },
  // #228: Kaution je Mietverhältnis führen (Entwurf 2026-11-12). Gelesen ist nur § 551 Abs. 1 bis 4 BGB; zu Frist und
  // Höhe des Einbehalts beim Auszug steht hier deshalb nichts, und zur Steuer nur, was Mietfuchs tut.
  // #899: Freigabe bei Sparbuch und Bürgschaft, Quellen am 13.12.2026 gelesen (client/src/depositRelease.ts).
  deposit: {
    group: 'year',
    title: 'Kaution führen: Eingang, Raten, Verrechnung und Auszug',
    applies: 'Ihr Mieter hat eine Kaution gezahlt oder zahlt sie in Raten, und Sie möchten festhalten, was eingegangen ist, was Sie damit verrechnen und was Sie nach dem Auszug zurückzahlen.',
    steps: [
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Öffnen Sie das Mietverhältnis, klappen Sie „Weitere Angaben - Kontakt, Kaution, Vertrag, Mieterhöhung (optional)“ auf und tragen Sie die vereinbarte Höhe bei „Kaution €“ ein, dazu die „Form der Sicherheit“. Liegt die Kaution über drei Monatsmieten ohne Betriebskosten, sagt ein Hinweis am Feld es; gespeichert wird trotzdem.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Klicken Sie in der Liste der Mietverhältnisse beim Mieter auf „Mehr“ und dann auf „Kaution führen“. Im Reiter „Kautionen“ des Mietkontos öffnet derselbe Knopf in der Zeile des Mieters dasselbe Fenster. Im Fenster legen Sie jede Zahlung des Mieters mit der Art „Eingang“, Datum und Betrag an; zahlt er in Raten, ist jede Rate ein eigener Eingang. Das Fenster bleibt nach „Anlegen“ offen, und das Datum bleibt stehen.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Zinsen und andere Erträge der Anlage buchen Sie, wie Ihre Bank sie ausweist, mit der Art „Ertrag (Zinsen)“. Mit „✎ Bearbeiten“ an einer Zeile ändern Sie eine Buchung, mit „Löschen …“ entfernen Sie sie.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Verrechnen Sie die Kaution mit einer eigenen Forderung, wählen Sie die Art „Verrechnung“ und unter „Verrechnet mit“ den Grund: „Mietrückstand“, „Nachzahlung aus der Abrechnung“, „Schaden“ oder „Sonstiges“. Haben Sie den Schaden im Mietkonto als Forderung angelegt, wählen Sie ihn bei „Für Forderung (optional)“; die Verrechnung mindert die Forderung um ihren Betrag, und die Steuerübersicht zählt sie mit.' },
      { page: 'steuer', text: 'Haben Sie die Kaution früher als Mietzahlung erfasst, nennt die Seite Steuer sie unter „Ist das die Kaution?“. Mit „Als Kaution umbuchen“ wird aus der Mietzahlung ein Eingang der Kaution; die Monate, die sie gedeckt hat, sind danach wieder offen.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Ist das Mietverhältnis beendet, zeigt das Fenster hinter „Kaution führen“ oben die „Aufstellung zum Auszug“, sobald es Buchungen gibt. Wollen Sie vorerst etwas zurückhalten, etwa bis zur nächsten Betriebskostenabrechnung, tragen Sie „Einbehalt €“ und „Grund“ ein und klicken Sie auf „Einbehalt speichern“. „Aufstellung drucken“ druckt sie als Brief an den Mieter: mit Ihrem Absender, der Anschrift für den Schriftverkehr, Wohnung und Objekt im Betreff, Datum und Unterschriftszeile. Im Programmfenster speichert „Als PDF speichern …“ daneben denselben Brief als Datei.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Zahlen Sie die Kaution aus, buchen Sie das mit der Art „Rückzahlung an den Mieter“.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Haben Sie das Objekt als verkauft oder übertragen archiviert, trägt die Kaution eines Mieters, der bleibt, die Marke „noch dem Erwerber zu übergeben“. Geben Sie sie weiter, klicken Sie im Fenster auf „Übergabe erfassen“. Art und Betrag sind dann vorbelegt; prüfen Sie das Datum und klicken Sie auf „Anlegen“. Steht die Überweisung schon im Kontoauszug, ordnen Sie sie dort mit der Art „Kaution an den Erwerber übergeben“ zu.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Hat der Mieter ein Sparbuch verpfändet oder eine Bürgschaft gestellt („Form der Sicherheit“), zeigt das Fenster nach dem Ende des Mietverhältnisses auch ohne Buchung „Freigabe des Sparbuchs“ bzw. „Rückgabe der Bürgschaft“. Tragen Sie bei Bedarf „Einbehalt €“ und „Grund“ ein, klicken Sie auf „Einbehalt speichern“ und dann auf „Schreiben zur Freigabe drucken“. Haben Sie es verschickt, legt „Als versendet markieren …“ es unter „Unterlagen“ ab.' },
    ],
    result: [
      'Den Stand rechnet Mietfuchs aus den Buchungen: Eingänge und Erträge erhöhen ihn, Verrechnungen, Rückzahlungen und die Übergabe an einen Erwerber mindern ihn. Ist weniger eingegangen als vereinbart, steht die Kaution als „teilweise erhalten“ da. Ohne Buchungen gilt weiter der Stand, den Sie am Mietverhältnis gewählt haben.',
      'Solange die Kaution nicht ganz eingegangen ist, zeigt das Fenster unter „Raten der Kaution“ die drei gesetzlichen Raten mit Fälligkeit und Stand; „Eingang erfassen“ belegt die Buchung vor. Überfälliges und die nächste Rate stehen auch im Cockpit unter „Demnächst fällig“, jede offene Rate im Kalender. Haben Sie noch nichts gebucht, gilt das nur im ersten halben Jahr nach dem Einzug.',
      'Mehr verrechnen oder auszahlen, als bis zu dem Tag eingegangen ist, lässt sich nicht buchen. Vor einem Datum nach heute und vor einer Verrechnung über den offenen Mietrückstand hinaus fragt das Fenster nach.',
      'Eingang, Ertrag und Rückzahlung stehen weder im Mietkonto noch in der Steuerübersicht. Eine Verrechnung mit Mietrückstand oder Nachzahlung legt im Mietkonto eine Zahlung an diesem Tag an, die wie jede Zahlung zählt; ändern lässt sie sich nur an der Kaution. Was Sie für einen Schaden oder Sonstiges einbehalten, ist eine Einnahme aus Vermietung; die Steuerübersicht nennt es nur mit dem Betrag, eintragen tun Sie es selbst.',
      'Die Aufstellung zum Auszug nennt jede Buchung, den Einbehalt mit Grund und was auszuzahlen bleibt; der gedruckte Brief fragt dann nach dem Konto für die Auszahlung oder nennt die letzten vier Stellen der beim Mietverhältnis hinterlegten IBAN. Der Brief zeigt den Stand von heute und wird nicht gespeichert. Fehlt Ihr Name in den Einstellungen und am Objekt, weist das Fenster darauf hin, denn der Brief hat dann weder Absender noch Unterschrift. Darunter steht, nur für Sie und nicht im Druck, das Ergebnis der letzten Betriebskostenabrechnung, auch einer getrennten Heizkostenabrechnung, und welche Abrechnung noch aussteht.',
      'Solange nach dem Auszug laut den Buchungen noch Geld bei Ihnen liegt, nennt das Cockpit es unter „Demnächst fällig“ als „Kaution abrechnen“.',
      'Das Schreiben zur Freigabe eines Sparbuchs erklärt dem Mieter, dass das Pfandrecht aufgegeben wird; er kann es seiner Bank vorlegen. Mit Einbehalt gilt das nur, soweit das Guthaben den Betrag übersteigt; in dieser Höhe bleibt das Pfandrecht bestehen. Liegt das Sparbuch bei Ihnen, geben Sie es mit dem Schreiben zurück. Bei einer Bürgschaft sagt es, dass keine Ansprüche mehr geltend gemacht werden und die Urkunde mit einer Abschrift an den Bürgen zurückgeht; mit Einbehalt höchstens noch dieser Betrag, und die Urkunde bleibt bis dahin bei Ihnen.',
      'Solange das gilt, sagt auch das Anschreiben der Betriebskostenabrechnung eines ausgezogenen Mieters „Über Ihre Kaution wird gesondert abgerechnet.“; zu Verrechnung oder Einbehalt sagt es nichts. Ohne Buchungen zählt der Kautionsstatus am Mietverhältnis, „erhalten“ oder „teilweise erhalten“. Der Satz entfällt, sobald Sie die Rückzahlung buchen oder, ohne Buchungen, den Kautionsstatus „zurückgezahlt“ wählen.',
    ],
    example: 'Kaltmiete 800 €, vereinbart sind 2.400 € Kaution, das Dreifache. Der Mieter zahlt drei Raten zu 800 €; nach der zweiten liegen 1.600 € bei Ihnen, die Kaution ist teilweise erhalten. Mit der dritten Rate und 18,20 € Zinsen sind es 2.418,20 €. Nach dem Auszug verrechnen Sie 450 € Mietrückstand, es bleiben 1.968,20 €. Halten Sie bis zur nächsten Betriebskostenabrechnung 300 € zurück, bleiben 1.668,20 € auszuzahlen.',
    caveats: [
      { text: 'Die Kaution darf höchstens das Dreifache der Monatsmiete ohne die als Pauschale oder als Vorauszahlung ausgewiesenen Betriebskosten betragen. Eine Vereinbarung zum Nachteil des Mieters ist unwirksam.', norm: '§ 551 Abs. 1 und 4 BGB' },
      { text: 'Ist eine Geldsumme vereinbart, darf der Mieter sie in drei gleichen monatlichen Teilzahlungen leisten; die erste ist zu Beginn des Mietverhältnisses fällig, die weiteren mit den unmittelbar folgenden Mietzahlungen.', norm: '§ 551 Abs. 2 BGB' },
      { text: 'Eine Geldsumme legen Sie getrennt von Ihrem Vermögen bei einem Kreditinstitut an. Die Erträge stehen dem Mieter zu und erhöhen die Sicherheit; buchen Sie sie deshalb als Ertrag der Kaution.', norm: '§ 551 Abs. 3 BGB' },
      { text: 'Für die Abrechnung der Kaution nach dem Auszug gilt keine feste Frist; abzurechnen ist in angemessener Frist, die vom Einzelfall abhängt. Mietfuchs schlägt deshalb keine Frist vor und erinnert ohne Frist.', norm: 'BGH, Urteil vom 24.07.2019, VIII ZR 141/17' },
      { text: 'Ist aus einer noch ausstehenden Betriebskostenabrechnung eine Nachzahlung zu erwarten, dürfen Sie einen angemessenen Teil der Kaution zurückhalten, längstens bis zum Ablauf der Abrechnungsfrist. Den Betrag schlägt Mietfuchs nicht vor.', norm: 'BGH, Urteil vom 18.01.2006, VIII ZR 71/05' },
      { text: 'Solange das Mietverhältnis läuft, dürfen Sie die Kaution nur für unbestrittene oder rechtskräftig festgestellte Forderungen verwenden; vor einer solchen Verrechnung fragt Mietfuchs nach.', norm: 'BGH, Urteil vom 07.05.2014, VIII ZR 234/13' },
      { text: 'Behalten Sie die Kaution für einen Schaden oder eine andere Forderung ein, ist das eine Einnahme aus Vermietung.', norm: 'BFH IX R 48/96' },
      { text: 'Haben Sie die Kaution nach einem Verkauf dem Erwerber übergeben, haften Sie weiter: Bekommt der Mieter sie, soweit sie ihm zusteht, am Ende des Mietverhältnisses von ihm nicht zurück, müssen Sie sie ihm zahlen.', norm: '§ 566a BGB; BGH, Urteil vom 23.01.2013, VIII ZR 143/12' },
      { text: 'Ein Pfandrecht heben Sie auf, indem Sie gegenüber dem Verpfänder erklären, dass Sie es aufgeben; das gilt auch für das Pfandrecht an einem Sparbuch.', norm: '§ 1255 Abs. 1, § 1273 Abs. 2 Satz 1 BGB' },
      { text: 'Eine Bürgschaft ist zurückzugeben, sobald feststeht, dass sie nicht mehr in Anspruch genommen werden kann; die Urkunde geht an den Bürgen. Entschieden ist das für eine Bürgschaft am Bau, nicht für die Kaution.', norm: 'BGH, Urteil vom 04.07.2002, VII ZR 502/99, Rn. 16 und 22' },
      { text: 'Den Einbehalt bis zur Betriebskostenabrechnung hat der Bundesgerichtshof für eine Kaution in Geld entschieden. Dass er ebenso für ein Sparbuch oder eine Bürgschaft gilt, nimmt Mietfuchs an.', norm: 'BGH, Urteil vom 18.01.2006, VIII ZR 71/05' },
    ],
    gaps: [
      { text: 'Das Kautionskonto als Kontoauszug einlesen; Zinsen buchen Sie bis dahin von Hand.', issue: 285 },
      { text: 'Mietfuchs kennt keinen Ratenplan und erinnert nicht an eine ausstehende Rate; es rechnet auch keine Zinsen aus.' },
      { text: 'Der Text des Briefs zur Aufstellung steht fest und lässt sich nicht bearbeiten. Er nennt, was gebucht und was einbehalten ist, und keine Frist.' },
      { text: 'Das Schreiben zur Freigabe nennt weder die Nummer des Sparbuchs noch die Bank oder den Bürgen; Mietfuchs kennt sie nicht. Ein eigenes Schreiben an den Bürgen bietet Mietfuchs nicht an; er erhält die Abschrift.' },
    ],
    terms: ['deposit', 'paymentOrder', 'formerYearsRent', 'separateHeatingSettlement'],
  },
  // #988: Ratenvereinbarung (Entwurf docs/superpowers/specs/2026-12-18-ratenzahlung-design.md). Beschrieben ist nur, was das
  // Fenster „Ratenvereinbarung“, das Mietkonto und der Ausdruck tun; kein Rat, ob Raten oder eine Verfallklausel sinnvoll sind.
  installments: {
    group: 'year',
    title: 'Ratenzahlung vereinbaren',
    applies: 'Ein Mieter kann eine Nachzahlung aus einer Abrechnung, offene Miete oder eine sonstige Forderung (Schaden, Schlüssel) nicht auf einmal zahlen, und Sie vereinbaren mit ihm Raten.',
    steps: [
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Klicken Sie in der Liste der Mietverhältnisse beim Mieter auf „Mehr“ und dann auf „Ratenvereinbarung …“. Das Fenster zeigt die Vereinbarungen dieses Mietverhältnisses; mit „+ Ratenvereinbarung anlegen“ legen Sie eine neue an.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Wählen Sie unter „Worüber?“ die Nachzahlung aus einer Abrechnung, den Mietrückstand oder eine sonstige Forderung. Bei der Nachzahlung und der Forderung wird der ganze offene Rest vereinbart (zahlt der Mieter einen Teil sofort, ist das die erste Rate), beim Rückstand sind alle offenen Monate angehakt; nehmen Sie heraus, was nicht dazugehört.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Tragen Sie „Anzahl der Raten“ und „Erste Rate fällig am“ ein und klicken Sie auf „Raten vorschlagen“. Die Raten stehen danach einzeln da und lassen sich in Tag und Betrag ändern; ein Satz darunter sagt, ob sie den Betrag ergeben.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Soll der Ausdruck eine Verfallklausel enthalten, haken Sie „Verfallklausel in den Ausdruck aufnehmen“ an; vorgewählt ist sie nie. Klicken Sie auf „Anlegen“.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: '„Vereinbarung drucken“ druckt die Ratenzahlungsvereinbarung mit Platz für Ihre Unterschrift und die des Mieters. Mit „✎ Bearbeiten“ ändern Sie Tag der Vereinbarung, Raten, Klausel und Notiz; dort steht auch „Löschen …“.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Die Raten erfassen Sie wie jede Zahlung im Mietkonto. Ist eine Rate überfällig, druckt „Zahlungserinnerung drucken …“ in der Karte „Nachzahlungen und Guthaben aus Abrechnungen“ eine Erinnerung über die überfälligen Raten.' },
    ],
    result: [
      'Bis zu ihrem Tag ist jede Rate gestundet. Im Mietkonto steht ein gestundeter Monat mit „gestundet (Ratenvereinbarung)“ und zählt nicht als Rückstand; eine Zahlung ohne Angabe tilgt zuerst die fällige Miete.',
      'Das Fenster nennt je Rate, ob sie bezahlt, teilweise bezahlt, offen oder überfällig ist. Eine Nachzahlung in Raten trägt in der Karte „Nachzahlungen und Guthaben aus Abrechnungen“ den überfälligen Betrag; ist keine Rate überfällig, gibt es keine Zahlungserinnerung.',
      'Eine Forderung in Raten trägt in der Karte „Sonstige Forderungen“ den überfälligen Betrag; „Schreiben drucken …“ fordert nur ihn, und ohne überfällige Rate steht sie dort nicht zur Wahl. Eine Zahlung, die Sie an einer Rate erfassen, hat die Art „Forderung“.',
      'Mit Verfallklausel und überfälliger Rate nennt das Fenster den ganzen offenen Rest, den Sie nach der Klausel verlangen können. Mietfuchs rechnet trotzdem mit den einzelnen Raten weiter.',
      'Jede Rate mit offenem Betrag steht ab 90 Tagen vor ihrem Tag im Cockpit unter „Demnächst fällig“, eine überfällige, bis sie bezahlt ist; „Ratenvereinbarung öffnen“ führt in das Fenster. Im Kalender steht sie an ihrem Tag, ohne Betrag.',
    ],
    example: 'Nachzahlung 350 € aus der Abrechnung 2026, drei Raten ab dem 01.02.2027. „Raten vorschlagen“ ergibt 116,66 €, 116,66 € und 116,68 €. Am 10.03.2027 ist nur die erste gezahlt: überfällig sind 116,66 €, offen insgesamt 233,34 €.',
    caveats: [
      { text: 'Bis zu ihrem Tag ist eine gestundete Rate nicht fällig; mit einem festen Tag je Rate kommt der Mieter mit einer verpassten Rate ohne Mahnung in Verzug.', norm: '§ 286 Abs. 1 und Abs. 2 Nr. 1 BGB' },
      { text: 'Eine schon erklärte Kündigung wegen Zahlungsverzugs heilt die Vereinbarung nicht von selbst. Ob sie auf ein schon entstandenes Kündigungsrecht verzichtet, hängt vom Einzelfall ab; Mietfuchs prüft das nicht.', norm: '§ 543 Abs. 2 Satz 1 Nr. 3 und Satz 2, § 569 Abs. 3 Nr. 2 BGB' },
      { text: 'Eine Verfallklausel darf nichts aufschlagen, eine Vertragsstrafe zugunsten des Vermieters ist unwirksam. Wer verspätete Raten ohne Widerspruch annimmt, kann sich womöglich nicht mehr auf die Klausel berufen.', norm: '§ 555 BGB' },
    ],
    gaps: [
      { text: 'Zinsen und eine Prüfung der Verjährung bietet Mietfuchs nicht an. Die Raten der Kaution brauchen keine Vereinbarung; sie stehen im Fenster „Kaution führen“. Den Tag der Verjährung einer Forderung nennt es auch mit Ratenvereinbarung ohne Hemmung und Neubeginn, also den frühesten.' },
    ],
    terms: ['installmentPlan', 'settlementClaim', 'paymentOrder'],
  },
  // #191: Mieterhöhung (Entwurf 2026-11-20). Beschrieben ist nur, was das Fenster „Mieterhöhung“ tut. Gelesen sind
  // § 558a Abs. 1 bis 3, § 557b Abs. 3 und § 126b BGB (20.11.2026); die Fristen und die Kappungsgrenze kommen aus dem
  // Register. Kein Rat, ob eine Erhöhung oder eine Klage sinnvoll ist.
  rentIncrease: {
    group: 'year',
    title: 'Miete erhöhen: Vergleichsmiete oder Indexmiete, Schreiben und Zustimmung',
    applies: 'Sie möchten die Kaltmiete eines laufenden Mietverhältnisses bis zur ortsüblichen Vergleichsmiete anheben oder eine vereinbarte Indexmiete anpassen und wissen, womit Sie die Erhöhung begründen (etwa den Mietspiegel Ihrer Gemeinde) bzw. den neuen Indexwert.',
    steps: [
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Öffnen Sie das Mietverhältnis mit „✎ Bearbeiten“ und wählen Sie unter „Weitere Angaben“ die „Art der Miete“ und die Antwort auf „Schließt der Vertrag Mieterhöhungen aus?“. Ohne diese Angaben rechnet Mietfuchs keine Erhöhung. Jede frühere Änderung der Kaltmiete gehört mit ihrer Art in die Staffel.' },
      { page: 'einstellungen', view: 'briefe', text: 'Das Schreiben muss Sie als Vermieter nennen: Tragen Sie unter „Name des Vermieters“ Ihren Namen ein, bevor Sie das Schreiben anlegen. Ohne ihn warnt Mietfuchs im Fenster, am Entwurf und vor dem Speichern als versendet; dann setzen Sie Namen und Unterschrift von Hand auf den Ausdruck, wenn Ihr Briefpapier den Namen nicht trägt.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Vermieten Sie mehrere Wohnungen, verschaffen Sie sich zuerst einen Überblick: „Mieterhöhungen im Überblick“ oben rechts nennt je laufendem Mietverhältnis den frühesten Zugang, die Kappungsgrenze mit dem Spielraum bis dorthin und den möglichen Mehrbetrag, auf Wunsch mit einer „Vergleichsmiete je m² für die Übersicht“. Mit „Nur ab … € Mehrbetrag im Monat“ zählen kleinere Erhöhungen nicht als „Jetzt möglich“. Aus jeder Zeile kommen Sie direkt in das Fenster „Mieterhöhung“ des Mietverhältnisses und beim Schließen zurück in die Übersicht.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Wollen Sie mehrere Wohnungen mit denselben drei Vergleichswohnungen erhöhen, haken Sie in der Übersicht die Mietverhältnisse an und klicken auf „Gruppe bilden“. Im Fenster „Mieterhöhung für mehrere Wohnungen“ tragen Sie die Vergleichswohnungen und die Bestätigungen einmal ein, je Objekt die Kappungsgrenze und den Briefkopf, je Wohnung nur ihre Merkmale, unter „Merkmale“ auch ihre Ausstattung, und den Empfänger. Auch eine Wohnung der Gruppe dient den anderen als Vergleichswohnung, genannt mit ihrer laufenden Miete; ihr eigenes Schreiben steht dann unter „Nur einzeln“ und geht im Fenster „Mieterhöhung“ des Mietverhältnisses mit anderen Vergleichswohnungen. Unter „Ergebnis je Wohnung“ steht vor dem Anlegen, was je Wohnung geht: der Mehrbetrag, „Nicht möglich“ mit dem Grund oder dass er unter Ihrem Mindestbetrag liegt. Verlangt wird je Wohnung der Höchstbetrag; weniger tragen Sie in ihrer Zeile unter „Verlangte Miete“ ein. Der Knopf zum Anlegen legt alle angehakten Schreiben auf einmal an oder keines; jedes ist ein eigenes Verlangen. Danach drucken Sie alle Schreiben in einem Dokument, jedes ab einer neuen Seite (im Druckdialog auch als PDF, im Programmfenster je Mieter eine Datei), oder jedes einzeln im Fenster „Mieterhöhung“ des Mietverhältnisses, wo Sie es auch als versendet vermerken.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Die Schreiben einer Gruppe merkt sich Mietfuchs als Runde, benannt nach dem Monat; aus älteren Schreiben bilden Sie die erste mit „Schreiben zu einer Runde zusammenfassen …“. „Runden ansehen …“ in der Übersicht zeigt je Mieter die bisherige, verlangte und vereinbarte Miete, Zugang und Stand, darüber wie viele zugestimmt haben, wie viele offen sind und den vereinbarten Mehrbetrag im Monat. Dort benennen Sie die Runde um, ordnen weitere Schreiben zu, drucken sie oder speichern sie als CSV-Datei.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Öffnen Sie in der Liste der Mietverhältnisse beim Mieter das Fenster „Mieterhöhung“: mit dem Knopf unter der Kaltmiete oder unter „Mehr“; eine mögliche Erhöhung im Cockpit unter „Demnächst fällig“ führt ebenfalls dorthin. Wählen Sie die „Art der Erhöhung“ und haken Sie unter „Bestätigungen“ an, was zutrifft. Bei einer Erhöhung bis zur Vergleichsmiete tragen Sie die Vergleichsmiete je m² ein, wie Ihr Begründungsmittel sie nennt; bei einer Indexmiete Monat und Wert des neuen Index („Neuer Index, Wert“).' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Weicht die Wohnung von den Wohnungen ab, aus denen Ihr Wert stammt (etwa Balkon, Einfachverglasung, Lage an einer lauten Straße), tragen Sie die Vergleichsmiete je m² als Ausgangswert ein und darunter mit „+ weiteres Merkmal“ je Merkmal den „Zu- oder Abschlag“ in Prozent des Ausgangswerts oder in Euro je m². Hat der Mieter das Merkmal auf eigene Kosten geschaffen, haken Sie das an: Es bleibt außer Betracht, und das Schreiben sagt es. Ohne Merkmale rechnet Mietfuchs mit dem eingegebenen Wert.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Soll das Schreiben die Ausstattung der Wohnung nennen, klappen Sie unter den Merkmalen „Ausstattung der Wohnung“ auf und haken an, was es aufzählen soll: getrennt nach „Ausstattung“ (etwa Küche, Bad, Fenster, Energieausweis des Hauses) und „Geräte und Anlagen“ (etwa Rauchwarnmelder, nur zur Übersicht). Zur Wahl steht, was auf der Seite „Ausstattung & Wartung“ am Tag der neuen Miete eingebaut ist. Ohne Betrag ist es eine Aufzählung; weicht die Wohnung ab, legt „Zu- oder Abschlag“ ein Merkmal mit der Bezeichnung an. Was der Mieter selbst eingebaut hat, nennt das Schreiben als außer Betracht, nie mit Zuschlag.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Unter „Rechnung“ steht, ob die Erhöhung „Möglich“, „Noch nicht möglich“ oder „Nicht möglich“ ist, mit den Gründen in ganzen Sätzen, dem frühesten Zugang, dem Monat der neuen Miete und dem Rechenweg unter „Herleitung“; „Angaben fehlen“ heißt, dass noch eine Eingabe oder Bestätigung fehlt, und die Gründe nennen sie. Fehlt eine Angabe am Mietverhältnis, führt „Hier beheben → Mietverhältnis“ dorthin; Ihre Eingaben im Fenster bleiben dabei erhalten. „Zugang beim Mieter“ ist der Tag, an dem das Schreiben ankommt, nicht der Versand.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Für das Schreiben wählen Sie bei der Vergleichsmiete das „Begründungsmittel“ mit seinen Angaben, auch schon, solange Angaben fehlen; bei drei Vergleichswohnungen übernimmt Mietfuchs die niedrigste Miete je m² als Vergleichsmiete, solange Sie dort nichts Eigenes eintragen. Je Vergleichswohnung können Sie unter „Aus Ihrem Bestand“ eine Ihrer übrigen vermieteten Wohnungen wählen: Mietfuchs übernimmt Anschrift, Geschoss und Lage, Fläche und die Kaltmiete je m² des laufenden Monats, und Sie können jede Angabe danach ändern. Ob die Wohnung vergleichbar ist, entscheiden Sie. Beantworten Sie, ob es für die Gemeinde einen qualifizierten Mietspiegel gibt. Prüfen Sie den „Empfänger“ und bestätigen Sie, dass alle Vermieter und alle Mieter laut Mietvertrag genannt sind. Unter „Texte des Schreibens“ können Sie Betreff, Anrede, Einleitung, Schluss und Gruß selbst formulieren; „Als Vorlage für dieses Objekt speichern“ merkt sie für das Objekt und die Art der Mieterhöhung, die Vorlagen für alle Objekte stehen in den Einstellungen. „Schreiben als Entwurf anlegen“ speichert das Schreiben; die Miete ändert sich dadurch noch nicht.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Unter „Verlangen und Erklärungen“ lesen Sie das Schreiben mit „Schreiben ansehen“ und drucken es mit „Drucken“, im Programmfenster speichern Sie es auch mit „Als PDF speichern …“; beim Verlangen bis zur Vergleichsmiete liegt eine Zustimmungserklärung zum Zurücksenden bei. Ist das Schreiben beim Mieter angekommen, tragen Sie den Tag ein und klicken auf „Als versendet markieren …“.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Hat der Mieter geantwortet, tragen Sie den Tag der Antwort ein und klicken auf „Zugestimmt …“, „Teilweise zugestimmt …“ (mit der Angabe bei „Zugestimmte Miete €“) oder „Abgelehnt …“. Mit „Verlangen zurückziehen …“ ziehen Sie ein versandtes Verlangen zurück.' },
    ],
    result: [
      'Die neue Miete steht erst in der Kaltmiete-Staffel, wenn Sie die Zustimmung eintragen, bei einer Indexmiete schon mit „Als versendet markieren …“. Ab ihrem Monat rechnen Mietkonto, Abrechnung und Steuer damit; vorher ändert sich nichts.',
      'Nach dem Ende der Zustimmungsfrist geschieht nichts von selbst: Ohne eingetragene Zustimmung bleibt die bisherige Miete stehen.',
      'Das Schreiben bleibt, wie es angelegt wurde, mit Absender, Zahlen und Fristen dieses Tages; ein Nachdruck ergibt dasselbe Schreiben. „Als versendet markieren …“ rechnet mit dem tatsächlichen Zugang neu und lehnt ab, wenn das gedruckte Schreiben dann andere Zahlen oder Fristen nennt; dann legen Sie es neu an.',
      'Das Cockpit nennt unter „Demnächst fällig“, ab wann eine Erhöhung möglich ist, die laufende Zustimmungsfrist, nach einer Ablehnung oder teilweisen Zustimmung die Klagefrist, und die nächste Stufe einer Staffelmiete. Solange ein Entwurf offen ist, erinnert es nicht an eine mögliche Erhöhung.',
      '„Verlangen zurückziehen …“ nimmt die eingetragene Stufe wieder aus der Staffel, wenn sie seither unverändert ist und keine spätere Stufe auf ihr aufbaut.',
      'Haben Sie einen falschen Zugang oder eine falsche Antwort eingetragen, gehen „Versand ungeschehen machen …“ und „Eingetragene Antwort löschen …“ (unter „Falsch eingetragen?“) einen Schritt zurück: versendet wird wieder ein Entwurf, nach dem Löschen der Antwort gilt das Verlangen wieder als versendet. Die dabei eingetragene Stufe nimmt Mietfuchs aus der Staffel, wenn sie seither unverändert ist und keine spätere auf ihr aufbaut; erfasste Zahlungen in neuer Höhe bleiben, wie sie sind (im Mietkonto stehen sie dann als Überzahlung).',
    ],
    example: `Kaltmiete 500 € seit dem Mietbeginn im Januar 2020, die Wohnung hat 60 m², und Ihr Mietspiegel nennt 11 € je m²: Die Vergleichsmiete für die Wohnung wären 660 €. Gilt für Ihre Gemeinde keine Verordnung der Landesregierung, darf die Miete innerhalb von ${RENT_CAP.years} Jahren um höchstens ${RENT_CAP.percent} % steigen; ausgehend von 500 € sind das 600 €, und das ist der Höchstbetrag. Geht das Schreiben am 15.10.2026 zu, kann der Mieter bis zum 31.12.2026 zustimmen; mit seiner Zustimmung gilt ab Januar 2027 die neue Miete von 600 €.`,
    caveats: [
      { text: 'Das Verlangen ist dem Mieter in Textform zu erklären und zu begründen, und Textform verlangt, dass die Person des Erklärenden genannt ist. Ohne Namen des Vermieters warnt Mietfuchs deshalb, legt das Schreiben aber an: Der Name kann auch von Hand mit Ihrer Unterschrift auf den Ausdruck kommen.', norm: '§ 558a Abs. 1, § 126b BGB' },
      { text: 'Enthält ein qualifizierter Mietspiegel Angaben für die Wohnung, gehören sie in das Schreiben, auch wenn Sie die Erhöhung anders begründen. Mietfuchs fragt deshalb immer danach und legt mit „Weiß nicht“ kein Schreiben an.', norm: '§ 558a Abs. 3 BGB' },
      { text: `Schweigen ist keine Zustimmung. Der Mieter kann bis zum Ablauf des ${RENT_CONSENT.consentMonths}. Kalendermonats nach dem Zugang zustimmen; stimmt er nicht zu, sieht das Gesetz die Klage auf Zustimmung innerhalb von ${RENT_CONSENT.suitMonths} weiteren Monaten vor. Mietfuchs nennt diese Daten nur; ob Sie klagen, entscheiden Sie, am besten nach rechtlichem Rat.`, norm: '§ 558b Abs. 1 und 2 BGB' },
      { text: `Die Miete muss beim Wirksamwerden seit ${RENT_WAIT_MONTHS} Monaten unverändert sein, und das Verlangen darf frühestens ${RENT_LOCK_MONTHS} Monate nach der letzten Erhöhung zugehen; Erhöhungen wegen Modernisierung zählen dabei nicht. Mietfuchs rechnet das aus der Kaltmiete-Staffel, deshalb muss sie vollständig sein.`, norm: '§ 558 Abs. 1 BGB' },
      { text: `Ob für Ihre Gemeinde eine Verordnung der Landesregierung die Kappungsgrenze von ${RENT_CAP.percent} % auf ${RENT_CAP.reducedPercent} % senkt, weiß Mietfuchs nicht. Sie geben es am Objekt oder im Fenster an; ohne Angabe rechnet Mietfuchs mit dem niedrigeren Satz.`, norm: '§ 558 Abs. 3 BGB' },
      { text: 'Eine Ausstattung, die der Mieter auf eigene Kosten geschaffen hat, bleibt bei der Vergleichsmiete auf Dauer unberücksichtigt, außer Sie haben ihm die Kosten erstattet; eine Vereinbarung im Mietvertrag, die sie Ihnen zurechnet, ändert daran nichts. Auch der Ausgangswert muss die Wohnung ohne diese Ausstattung betreffen, etwa die Einordnung im Mietspiegel. Mietfuchs rechnet ein so markiertes Merkmal nicht mit und prüft den Ausgangswert nicht.', norm: '§ 558 Abs. 2 Satz 1, Abs. 6 BGB; BGH, Urteile vom 07.07.2010, VIII ZR 315/09, und vom 24.10.2018, VIII ZR 52/18' },
      { text: 'Die Anpassung einer Indexmiete braucht keine Zustimmung: Sie wird durch Erklärung in Textform geltend gemacht, die die Änderung des Index und die neue Miete oder die Erhöhung als Betrag nennt, und die neue Miete ist ab dem übernächsten Monat nach dem Zugang zu zahlen.', norm: '§ 557b Abs. 3 BGB' },
      { text: 'Fällt das Ende der Zustimmungsfrist auf ein Wochenende oder einen Feiertag, nennt Mietfuchs auch das verschobene Ende; ob sich die Frist dadurch verlängert, ist nicht geklärt.', norm: '§ 193 BGB' },
      { text: 'Zwei Auslegungen von Mietfuchs: Die neue Miete wird auf den Cent abgerundet, und als Zugang schlägt Mietfuchs nie einen Monatsersten vor. Mietfuchs prüft Fristen und Rechnung, nicht aber, ob Ihr Mietspiegel passt, die Wohnung richtig eingeordnet ist oder der Vertrag etwas anderes regelt; es ersetzt keine Rechtsberatung.' },
    ],
    gaps: [
      { text: 'Mietspiegel und Indexwerte kennt Mietfuchs nicht; Sie tragen ein, was Ihr Mietspiegel bzw. das Statistische Bundesamt nennt. Vergleichswohnungen bietet Mietfuchs nur aus Ihrem eigenen Bestand an, ohne Wohnungen mit Inklusivmiete; ob sie vergleichbar sind, prüft es nicht.' },
      { text: 'Eine Erhöhung nach einer Modernisierung rechnet Mietfuchs nicht und schreibt dafür kein Schreiben. Sie tragen sie als Stufe mit der Art Modernisierung in die Kaltmiete-Staffel ein.' },
      { text: 'Mietfuchs verschickt das Schreiben nicht und weiß nicht, wann es zugegangen ist; den Zugang tragen Sie ein.' },
    ],
    terms: ['rentIncreaseRequest', 'rentIncreaseRound', 'comparisonRent', 'rentCap', 'consentPeriod', 'rentJustification', 'qualifiedRentSurvey', 'indexRent', 'staggeredRent'],
  },
  // #188: Kontoauszug einlesen und Zahlungen zuordnen (Entwurf 2026-11-12). Keine Rechtsaussage: Die Frage der
  // Aufzeichnungspflichten privater Vermieter ist im Entwurf als offen festgehalten.
  bankStatement: {
    group: 'year',
    title: 'Kontoauszug einlesen und Mieteingänge zuordnen',
    applies: 'Ihre Mieter überweisen auf Ihr Konto, und Sie möchten die Eingänge nicht von Hand ins Mietkonto übertragen. Ihre Bank bietet den Kontoauszug oder die Umsätze als Datei an, im Format camt, MT940 oder CSV.',
    steps: [
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Tragen Sie an jedem Mietverhältnis unter „Weitere Angaben - Kontakt, Kaution, Vertrag, Mieterhöhung (optional)“ die IBAN des Mieters bei „Mieter-IBAN (für Lastschrift / Guthaben-Rückzahlung)“ ein. An ihr ordnet Mietfuchs einen Eingang zu. Ohne bekannte IBAN fragt Mietfuchs beim Einlesen auf einem Konto für Mieteingänge nach; Name und Betrag oder die Mieternummer im Verwendungszweck belegen die Antwort nur vor, Sie prüfen sie. Auf einem Konto nur für die Vermietung steht ein solcher Eingang ohne Vorschlag unter „Offene Umsätze“.' },
      { page: 'mietkonto', view: 'kontoauszug', text: 'Laden Sie den Auszug im Online-Banking als Datei herunter (camt.052, camt.053, camt.054 oder MT940, auch mehrere in einem ZIP, sonst CSV). Klicken Sie im Mietkonto im Reiter „Kontoauszug“ auf den Knopf „Kontoauszug einlesen“ und wählen Sie die Datei.' },
      { page: 'mietkonto', view: 'kontoauszug', text: 'Das Fenster zeigt eine Vorschau und fragt nach, wo Mietfuchs es nicht weiß. Ein Konto, das noch nie eingelesen wurde, bestätigen Sie mit „Ja, mein Konto für Mieteingänge“, ein reines Vermieterkonto gleich mit „Ja, ein Konto nur für die Vermietung“ (dann fragt Mietfuchs zu keinem Eingang nach); ein Kautionskonto lesen Sie hier nicht ein. Zu einem Eingang von einer unbekannten IBAN wählen Sie „Mieteingang“, „Kaution“ oder „privat“, bei den ersten beiden das Mietverhältnis oder „später zuordnen“ (dann steht der Eingang unter „Offene Umsätze“ und wird dort zugeordnet; ein gewähltes Mietverhältnis steht dort als gelber Vorschlag, auch ohne gemerkten Zahler); mit „Dieses Konto als Zahler merken“, das ein Mietverhältnis braucht, ordnet Mietfuchs künftige Eingänge von dort demselben Mietverhältnis zu. Nennt der Verwendungszweck die Mieternummer genau eines Mietverhältnisses oder passen Name und Betrag zu genau einem, ist die Antwort schon so vorbelegt und der Grund steht am Feld; prüfen Sie sie trotzdem. Sind viele Eingänge privat, beantwortet „Alle übrigen als privat“ den Rest in einem Klick. Dann klicken Sie auf „Einlesen“.' },
      { page: 'mietkonto', view: 'kontoauszug', text: 'Unter „Offene Umsätze“ steht jeder Umsatz mit Ampel und Grund und dem vorgeschlagenen Mietverhältnis und der Art. Prüfen Sie die gelben, ändern Sie wenn nötig „Mietverhältnis“ und „Art“ und klicken Sie auf „Buchen“. Grüne, die noch wie vorgeschlagen stehen, bucht „Alle grünen übernehmen“ in einem Schritt, nach einer Rückfrage mit Anzahl und Betrag je Art.' },
      { page: 'mietkonto', view: 'kontoauszug', text: 'Zahlt der Mieter seinen Anteil an einer Kleinreparatur, wählen Sie als Art „Forderung (Kleinreparatur, Schaden …)“ und bei „Für Forderung“ die Reparatur. Entspricht der Betrag genau dem offenen Rest einer solchen Forderung, ist das schon gelb vorgeschlagen. Die Zahlung zählt dann nicht als Miete. Erstatten Sie dem Mieter zu viel Gezahltes, wählen Sie beim Ausgang „Forderung: Erstattung des zu viel Gezahlten“; ist die Erstattung schon im Mietkonto erfasst, schlägt Mietfuchs vor, den Ausgang mit ihr zu verknüpfen.' },
      { page: 'mietkonto', view: 'kontoauszug', text: 'Ging eine Miete zurück, etwa als Rücklastschrift, schlägt Mietfuchs für den Ausgang gelb „Miete“ mit dem Tag der zurückgegangenen Zahlung vor. Steht bei „Für Monat (laut Verwendungszweck)“ ein Monat, rechnet das Mietkonto nach dem Buchen, als wäre diese Miete nie gekommen; spätere Mieten, die keinen Monat nennen, zählen dann zuerst für ältere Monate. Ohne Monat ist der Betrag bei den zuletzt bezahlten Monaten wieder offen; kennen Sie den Monat, wählen Sie ihn vor dem Buchen. Erstatten Sie eine zu viel gezahlte Miete, wählen Sie ebenso den Monat, für den sie kam. Hat die Bank ein Entgelt mit abgezogen, wird nur die Miete zurückgenommen; den Rest legen Sie unter „Beiseitelegen“ beiseite; tragen Sie das Entgelt selbst, erfassen Sie es auf der Seite Kosten als „Nicht umlagefähig“. Passt keine erfasste Miete eindeutig oder keine zum genannten Monat, fragt die Zeile nach der Art.' },
      { page: 'mietkonto', view: 'kontoauszug', text: 'Gilt eine Überweisung für zwei Mietverhältnisse, teilen Sie sie mit „+ weiterer Teil“ auf und tragen je Teil den Betrag ein. Eine Umbuchung zwischen eigenen Konten oder einen Umsatz, der nicht zur Vermietung gehört, legen Sie unter „Beiseitelegen“ beiseite. Auf einem Konto nur für die Vermietung legt „Alle Ausgänge ohne Vorschlag beiseitelegen“ nach dem Buchen der Mieten die übrigen Ausgänge in einem Schritt als „Sonstiges“ beiseite.' },
      { page: 'mietkonto', view: 'kontoauszug', text: 'Eine falsche Zuordnung lösen Sie unter „Erledigte Umsätze zeigen“ mit „Lösen …“; die Rückfrage bietet an, die Zahlung im Mietkonto zu behalten oder mit zu löschen. Einen ganzen Auszug nehmen Sie in der Karte „Konten“ mit „Zurücknehmen …“ zurück, nachdem Sie seine Zuordnungen gelöst haben. Ein versehentlich gemerktes Konto nehmen Sie in der Karte „Gemerkte Zahler“ mit „Löschen …“ heraus; danach fragt das Einlesen bei ihm wieder nach.' },
      { page: 'mietkonto', view: 'kontoauszug', text: 'Meldet die Karte „Konten“, dass in einem Auszug die eingelesenen Umsätze von den Salden abweichen, fehlt dort ein Umsatz, oder einer steht doppelt da. Lesen Sie die Datei zuerst noch einmal ein: Das holt einen fehlenden Umsatz nach und ändert sonst nichts. Bleibt der Hinweis, laden Sie in den Einstellungen mit „Backup herunterladen (ZIP)“ ein Backup herunter. Lösen Sie dann unter „Erledigte Umsätze zeigen“ jede Zuordnung dieses Auszugs mit „Lösen …“ und wählen Sie „Lösen, Zahlung behalten“ (bei einer Kaution „Lösen, Kautionsbuchung behalten“); mit „Lösen und Zahlung löschen“ wäre die Zahlung im Mietkonto weg. Nehmen Sie den Auszug mit „Zurücknehmen …“ zurück und lesen Sie die Datei neu ein. Zu jedem Umsatz, dessen Zahlung im Mietkonto steht, schlägt Mietfuchs „mit erfasster Zahlung verknüpfen“ vor; prüfen und buchen Sie diese Vorschläge, dann steht keine Zahlung doppelt da. Was Sie aus diesem Auszug beiseitegelegt oder beim Einlesen beantwortet hatten, geht mit dem Zurücknehmen verloren; legen Sie es danach erneut beiseite. Nennt der Hinweis eine CSV-Datei oder einen Tagesbericht, aus dem eine Zahlung ein zweites Mal kam, gehen Sie genauso vor, nehmen aber diese Datei zurück statt des Auszugs und lesen danach zuerst den Auszug und dann sie neu ein.' },
      { page: 'mietkonto', view: 'kontoauszug', text: 'Führen Sie ein eigenes Konto nur für die Vermietung, stellen Sie es in der Karte „Konten“ mit „Nur für die Vermietung …“ um; erst dann speichert Mietfuchs jeden Umsatz dieses Kontos einzeln. „Zurück zum Mischkonto …“ macht das für künftige Auszüge rückgängig.' },
      { page: 'mietkonto', view: 'zahlungen', text: 'Im Mietkonto stehen die gebuchten Eingänge am Buchungstag mit dem Vermerk „aus dem Kontoauszug“.' },
    ],
    result: [
      'Jedes Konto gilt als Mischkonto, bis Sie es als Konto nur für die Vermietung bestätigen. Dort speichert Mietfuchs nur Umsätze mit Ihren Mietern und gemerkten Zahlern und Eingänge, die Sie als Mieteingang oder Kaution einordnen. Ein Ausgang an eine unbekannte IBAN gilt ohne Frage als privat; ist er als Rückgabe gekennzeichnet und steht von derselben IBAN ein Eingang gleicher Höhe da, speichert Mietfuchs ihn unter „Offene Umsätze“; sonst nennt ihn die Vorschau mit Tag und Betrag, damit Sie eine zurückgegangene Miete im Mietkonto von Hand erfassen können; Privates steht nur in der Summe des Tages, nie einzeln.',
      'Zweimal eingelesene Tage ändern nichts, auch nicht in überlappenden Auszügen. Sieht ein schon eingelesener Tag in einer neuen Datei anders aus, bleibt der frühere Stand, und die Vorschau sagt es.',
      'Grün ist ein Vorschlag nur, wenn die IBAN genau ein Mietverhältnis trifft und der Betrag dem Soll des Monats im Mietkonto entspricht; steht die IBAN bei mehreren laufenden Mietverhältnissen, etwa Wohnung und Stellplatz, auch dann, wenn der Betrag genau die Miete von einem ist und zu keinem anderen mit dieser IBAN gehören kann, auch nicht als Miete eines anderen Monats, als Kaution, Nachzahlung oder Rückstand; das gilt auch, wenn eines davon erst beginnt oder eben endete. Ist ein Eingang genau die Summe ihrer Mieten, schlägt Mietfuchs gelb die Aufteilung vor; passt ein Betrag zu keiner Miete, schlägt es gelb das Mietverhältnis vor, dem Sie Eingänge über genau diesen Betrag bisher immer als Miete zugeordnet haben. Ist dieselbe Zahlung schon von Hand erfasst, gleicher Betrag und höchstens sieben Tage entfernt, wird sie nur verknüpft und nicht doppelt angelegt; bis 15 Tage entfernt ist der Vorschlag gelb. Als Kaution schlägt Mietfuchs einen Eingang gelb vor, solange die vereinbarte Kaution nicht ganz eingegangen ist: in ihrer vollen Höhe nahe dem Mietbeginn, als Drittel (eine Rate) oder mit „Kaution“ im Verwendungszweck in den ersten gut drei Monaten. Ist die Kaution so hoch wie die Monatsmiete und gehen nahe dem Mietbeginn zwei gleiche Beträge ein, sind beide gelb: Sie wählen, welcher die Kaution ist.',
      '„Buchen“ legt die Zahlung am Buchungstag im Mietkonto an, mit dem Verwendungszweck als Notiz; ein Eingang als Kaution wird eine Kautionsbuchung. Nennt der Verwendungszweck eines Mieteingangs eindeutig einen Monat, etwa das Wort Miete mit dem ausgeschriebenen Monatsnamen oder mit 11/2026, ist der Betrag genau das Soll dieses Monats und ist daneben noch etwas anderes offen, steht der Monat als Vorschlag bei „Für Monat (laut Verwendungszweck)“ und die Zeile ist gelb: Sie prüfen ihn und buchen, oder Sie leeren das Feld. Mit Monat tilgt die Zahlung diesen Monat, ohne Monat verteilt Mietfuchs sie wie jede andere auf die offenen Monate, die ältesten zuerst. Ist sonst nichts offen, träfe die Zahlung ohnehin diesen Monat; dann bleibt die Zeile grün und ohne Monat. Von selbst setzt Mietfuchs nie einen Monat; in das Feld können Sie ihn auch von Hand eintragen.',
      'Ein Monat an der Zahlung ändert, welche Forderung sie tilgt, und damit auch die Steuerübersicht: wie viel des Eingangs als Miete und wie viel als Umlagen zählt, und eine Zahlung Ende Dezember für den Januar kann im folgenden Jahr zählen. Das gilt genauso für eine Zahlung, an der Sie den Monat im Mietkonto eintragen.',
      'Je Konto steht in der Karte „Konten“, ob es lückenlos eingelesen ist. Das lässt sich nur mit Auszügen sagen, die Anfangs- und Endsaldo nennen, und es sagt nichts darüber, ob alle Mieten gezahlt sind. Eine Buchung in fremder Währung übernimmt Mietfuchs nur, wenn der Auszug ihren Betrag in Euro belegt; sonst nennt die Karte den Tag und, wenn der Auszug Salden hat, den Betrag. Sehen Sie nach, ob der Umsatz schon in Euro dasteht, erfassen Sie ihn sonst von Hand und klicken Sie auf „Erledigt“.',
      'Das Cockpit nennt Umsätze, die noch nicht zugeordnet sind. Legen Sie einen Kontoauszug auf der Seite „Eingang“ ab, weist sie ihn ab und führt mit „Zum Kontoauszug“ hierher, damit Bankdaten nie an eine KI gehen.',
    ],
    example: 'Kaltmiete 650 € und Vorauszahlung 180 €: Das Soll im Juni ist 830 €. Am 02.06.2025 gehen auf Ihrem Mischkonto 830 € von der IBAN dieses Mieters ein, 1.000 € von einem zweiten Mieter, der bei Ihnen Wohnung und Stellplatz gemietet hat, und 49,99 € gehen an eine Buchhandlung. Gespeichert werden die beiden Eingänge; vom Einkauf bleibt nur die Summe des Tages: 3 Umsätze, 1.830 € Eingang, 49,99 € Ausgang. Die 830 € stehen grün da. Die 1.000 € sind genau die Mieten von Wohnung (900 €) und Stellplatz (100 €) zusammen: Mietfuchs schlägt gelb die Aufteilung in zwei Teile vor, Sie prüfen sie und klicken auf „Buchen“.',
    caveats: [
      { text: 'Bewahren Sie die Kontoauszüge Ihrer Bank selbst auf. Mietfuchs ersetzt sie nicht: Die Datei der Bank speichert es nicht, und Zuordnungen und Importe lassen sich lösen und zurücknehmen.' },
      { text: 'Fehlt am Mietverhältnis die IBAN oder zahlt jemand anderes, etwa das Jobcenter oder ein Angehöriger, bekommt der Eingang keinen Vorschlag. Ordnen Sie ihn einmal zu und merken Sie das Konto als Zahler; danach erkennt Mietfuchs es.' },
      { text: 'Ein vorgemerkter Umsatz, den die Bank noch nicht gebucht hat, kommt nicht mit. Bei einem Tagesbericht (camt.052) zählen nur abgeschlossene Tage; der Rest kommt mit dem nächsten Auszug.' },
    ],
    gaps: [
      { text: 'Abbuchungen mit Kostenpositionen verknüpfen; Rechnungen erfassen Sie weiter auf der Seite Kosten.', issue: 292 },
      { text: 'Eine Nachzahlung aus der Abrechnung am Betrag erkennen; bis dahin wählen Sie die Art „Nachzahlung oder Guthaben“ selbst.', issue: 308 },
      { text: 'Das Kautionskonto einlesen.', issue: 285 },
      { text: 'Direkt bei der Bank abrufen kann Mietfuchs die Umsätze nicht; Sie laden sie dort als Datei herunter (camt, MT940 oder CSV).' },
    ],
    terms: ['bankImport', 'bankFormats', 'mixedAccount', 'rentalAccount', 'bankPayer', 'bankSuggestion', 'bankSetAside', 'bankCoverage', 'rentDue', 'paymentOrder', 'deposit'],
  },
  // #695: Zählerstände aus einer Tabelle (CSV) einlesen. Keine Rechtsaussage.
  readingImport: {
    group: 'year',
    title: 'Zählerstände aus einer Tabelle einlesen',
    applies: 'Sie führen Ihre Zählerstände bisher in einer Tabelle, oder Ihr Ablesedienst schickt sie als Datei, und Sie möchten sie nicht einzeln abtippen: mehrere Jahre, viele Zähler oder die Monatsstände eines Jahres.',
    steps: [
      { page: 'zaehler', text: 'Die Zähler selbst legen Sie vorher mit „+ Zähler anlegen“ an, am besten mit ihrer Zählernummer. Eingelesen werden nur Stände zu Zählern, die es im gewählten Objekt gibt; bei mehreren Objekten wählen Sie zuerst in der Seitenleiste das Objekt.' },
      { page: 'zaehler', text: 'Klicken Sie auf „Zählerstände einlesen“ und laden Sie mit „Vorlage herunterladen (CSV)“ die Vorlage. Sie hat die Spalten Zählernummer, Zähler, Wohnung, Datum und Stand und eine Beispielzeile. Füllen Sie sie im Tabellenprogramm, oder benennen Sie die Spalten Ihrer eigenen Tabelle so und speichern Sie sie als CSV. Je Zeile genügt die Zählernummer; ohne Nummer nennen Sie Name und Wohnung des Zählers.' },
      { page: 'zaehler', text: 'Haben Sie statt einer Tabelle die Ableseliste des Messdienstes als PDF oder Foto, wählen Sie sie unter „Aus PDF oder Bild lesen (KI)“ im Feld „PDF oder Foto der Ableseliste“. Die KI, die Sie in den Einstellungen unter „KI-Belegauswertung“ eingerichtet haben, liest je Zeile Zählernummer, Datum und Stand; danach geht es weiter wie mit einer Tabelle, und die Vorschau zeigt jeden Stand neben dem Text der Datei. Steht ein Stand nicht so in der Zeile der Datei oder gehört er zu einem anderen Datum der Zeile (etwa der Stand des Vorjahres), lässt Mietfuchs die Zeile mit Grund weg; stehen mehrere mögliche Stände in der Zeile oder gibt es andere Zweifel, steht die Zeile mit Rückfrage da und wird nur mit „Trotzdem einlesen“ eingelesen. Ohne KI ist das Feld gesperrt.' },
      { page: 'zaehler', text: 'Wählen Sie die Datei. Das Fenster zeigt je Zeile, was geschieht: „wird eingelesen“, „schon erfasst“, „Rückfrage“ oder „abgelehnt“ mit Zeile und Grund. Gespeichert ist bis dahin nichts.' },
      { page: 'zaehler', text: 'Kennt Mietfuchs einen Zähler der Tabelle nicht eindeutig, wählen Sie ihn im Feld darüber aus oder nehmen ihn mit „Nicht einlesen“ heraus; die Wahl gilt für alle Zeilen dieses Zählers. Eine Zeile mit Rückfrage, etwa ein Stand unter dem vorigen oder eine Zählernummer, zu der die Datei einen anderen Namen nennt, wird nur eingelesen, wenn Sie „Trotzdem einlesen“ anhaken.' },
      { page: 'zaehler', text: 'Mit „Einlesen“ werden die Stände gespeichert und stehen danach unter den Ablesungen ihres Zählers. Im Verlauf (Einstellungen, Reiter „Verlauf“) steht das Einlesen als ein Eintrag; „Rückgängig …“ nimmt es in einem Schritt zurück.' },
    ],
    result: [
      'Zahlen und Daten liest Mietfuchs in deutscher und technischer Schreibweise: 1.234,5 und 1234.5 sind derselbe Stand, 31.12.2025 und 2025-12-31 derselbe Tag. Trennzeichen (Semikolon oder Komma) und Zeichensatz erkennt es selbst.',
      'Ein Stand, der mit demselben Zähler, Tag und Wert schon erfasst ist, wird übersprungen; dieselbe Datei zweimal einzulesen ändert nichts. Nennt die Tabelle für einen Tag einen anderen Stand als den erfassten, wird die Zeile abgelehnt und der erfasste bleibt.',
      'Eine Zeile mit einem Datum in einem abgeschlossenen Abrechnungszeitraum wird abgelehnt; eine abgeschlossene Abrechnung ändert sich durch das Einlesen nie.',
      'Geprüft wird wie im Fenster der Ablesung: Ein Stand unter dem vorigen oder über dem folgenden und ein Datum in der Zukunft sind Rückfragen, kein Verbot.',
    ],
    example: 'Der Kaltwasserzähler mit der Nummer 4711 steht am 31.12.2024 bei 100 m³. Ihre Tabelle hat 4 Zeilen: für die Nummer 4711 den Stand 142,5 am 31.12.2025, dieselbe Zeile ein zweites Mal, den Stand 90 am 30.06.2025 und für einen Zähler „Wasseruhr Keller“ den Stand 12. Die Vorschau zeigt: 1 Zeile wird eingelesen, 1 Zeile ist schon in der Tabelle und wird übersprungen, 1 Zeile hat eine Rückfrage, weil 90 m³ unter dem vorigen Stand 100 m³ liegt, und für 1 Zeile wählen Sie den Zähler aus, weil es „Wasseruhr Keller“ nicht gibt.',
    caveats: [
      { text: 'Prüfen Sie die Vorschau, bevor Sie einlesen: An den Ständen hängt bei einer Umlage nach Verbrauch, wie viel jeder Mieter zahlt. Eine Rückfrage ist meist ein Tippfehler in der Tabelle.' },
      { text: 'Das Datum ist der Tag der Ablesung. Für den Stand zum Jahresende tragen Sie den wirklichen Ablesetag ein, nicht den Tag, an dem Sie die Tabelle füllen.' },
      { text: 'Ein Stand wie 123.456 oder 1,234 lässt sich auf zwei Arten lesen: mit Nachkommastellen oder als Tausender. Zeigen die übrigen Stände der Spalte nicht, wie die Datei Zahlen schreibt, fragt die Vorschau danach und liest bis zu Ihrer Antwort nichts ein. In der Spalte Stand steht immer der Wert, den Mietfuchs gelesen hat; vergleichen Sie ihn mit Ihrer Tabelle.' },
      { text: 'Hat ein Stromzähler zwei Tarife, bekommt die Vorlage die Spalte „Stand NT“: „Stand“ ist dann der Stand HT, beide stehen in derselben Zeile. Fehlt einer, wird die Zeile abgelehnt; nur vor der Umstellung auf zwei Tarife gibt es bloß den Stand HT. Die Vorschau zeigt die Summe und beide Stände.' },
      { text: 'Speichert Ihr Tabellenprogramm mit Komma als Trennzeichen, zerfällt ein Stand wie 1234,5 ohne Anführungszeichen in zwei Zellen. Solche Zeilen lehnt die Vorschau ab; speichern Sie mit Semikolon.' },
    ],
    gaps: [
      { text: 'Einen Zählerwechsel liest Mietfuchs nicht aus der Tabelle: Er braucht den Endstand des alten Zählers. Erfassen Sie ihn mit „+ Ablesung anlegen“ und dem Haken „Zählerwechsel“.' },
      { text: 'Zähler und Wohnungen legt das Einlesen nicht an, und es liest nur CSV, nicht das eigene Dateiformat eines Tabellenprogramms. Mietverhältnisse liest „Mietverhältnisse einlesen“ auf der Seite Stammdaten ein.', issue: 695 },
      { text: 'Geschätzte Stände und Hinweise zu einer Ablesung tragen Sie nach dem Einlesen an der Ablesung nach.' },
    ],
    terms: ['readingImport', 'meterReading'],
  },
  // #695, zweite Stufe: Mietverhältnisse aus einer Tabelle (CSV) einlesen. Keine Rechtsaussage; das Beispiel rechnet
  // guides.test.ts mit dem Plan nach.
  tenancyImport: {
    group: 'year',
    title: 'Mietverhältnisse aus einer Tabelle einlesen',
    applies: 'Sie führen Ihre Mieter bisher in einer Tabelle und möchten sie beim Umstieg auf Mietfuchs nicht einzeln abtippen: mehrere Wohnungen, frühere Mieter oder Mieten, die sich über die Jahre geändert haben.',
    steps: [
      { page: 'stammdaten', view: 'wohnungen', text: 'Die Wohnungen legen Sie vorher mit „+ Wohnung anlegen“ an oder lesen sie mit „Wohnungen einlesen“ aus einer Tabelle ein. Eingelesen werden nur Mietverhältnisse in Wohnungen des gewählten Objekts; bei mehreren Objekten wählen Sie zuerst in der Seitenleiste das Objekt.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Klicken Sie oben rechts auf „Mietverhältnisse einlesen“ und laden Sie mit „Vorlage herunterladen (CSV)“ die Vorlage. Sie hat die Spalten Wohnung, Mieter, Einzug, Auszug, Personen, Kaltmiete, Vorauszahlung und Gilt ab und zwei Beispielzeilen. Füllen Sie sie im Tabellenprogramm, oder benennen Sie die Spalten Ihrer eigenen Tabelle so und speichern Sie sie als CSV.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Je Mietverhältnis genügt eine Zeile mit Wohnung, Mieter, Einzug und Personenzahl. Hat sich die Kaltmiete, die Vorauszahlung oder die Personenzahl geändert, schreiben Sie eine weitere Zeile mit derselben Wohnung, demselben Mieter und demselben Einzug, nur mit der neuen Angabe und dem Tag in Gilt ab. Eine leere Zelle ändert nichts.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Wählen Sie die Datei. Das Fenster zeigt je Mietverhältnis, was geschieht: „wird angelegt“, „schon erfasst“, „Rückfrage“ oder „abgelehnt“ mit Zeile und Grund, dazu die gelesenen Beträge. Gespeichert ist bis dahin nichts.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Kennt Mietfuchs eine Wohnung der Tabelle nicht eindeutig, wählen Sie sie im Feld darüber aus oder nehmen sie mit „Nicht einlesen“ heraus. Überschneidet sich ein Mietverhältnis mit einem anderen in derselben Wohnung, wird es nur angelegt, wenn Sie „Trotzdem anlegen“ anhaken.' },
      { page: 'stammdaten', view: 'mietverhaeltnisse', text: 'Mit „Einlesen“ werden die Mietverhältnisse angelegt und stehen danach in der Karte „Mietverhältnisse“. Im Verlauf (Einstellungen, Reiter „Verlauf“) steht das Einlesen als ein Eintrag; „Rückgängig …“ nimmt es in einem Schritt zurück.' },
    ],
    result: [
      'Ein eingelesenes Mietverhältnis ist ein gewöhnliches: Abrechnung, Mietkonto und Steuer rechnen mit ihm wie mit einem von Hand angelegten. Weitere Angaben wie Kaution, Anschrift oder IBAN tragen Sie danach im Formular nach.',
      'Beträge und Daten liest Mietfuchs in deutscher und technischer Schreibweise: 650,00 und 650.00 sind derselbe Betrag, 01.03.2024 und 2024-03-01 derselbe Tag; Gilt ab darf auch nur den Monat nennen, etwa 01.2025.',
      'Ein Mietverhältnis, das es mit Wohnung, Mieter und Einzug schon genau so gibt, wird übersprungen; dieselbe Datei zweimal einzulesen ändert nichts. Weicht die Tabelle von einem erfassten ab, wird es abgelehnt; geändert wird ein erfasstes Mietverhältnis nur im Formular.',
      'Geprüft wird wie im Formular: Ein Auszug vor dem Einzug, ein Tag, den es nicht gibt, und eine fehlende Personenzahl werden abgelehnt. Ein Mietverhältnis, das in einem abgeschlossenen Abrechnungszeitraum bestünde, wird abgelehnt; eine abgeschlossene Abrechnung ändert sich durch das Einlesen nie.',
    ],
    example: 'Ihre Tabelle hat 4 Zeilen. Zwei nennen Familie Müller in der Wohnung EG links mit Einzug am 01.03.2024: die erste 2 Personen, 650,00 € Kaltmiete und 180,00 € Vorauszahlung, die zweite 200,00 € Vorauszahlung ab 01.01.2025. Die dritte nennt eine Wohnung Dachgeschoss, die es nicht gibt, die vierte einen Auszug am 31.12.2023 bei Einzug am 01.03.2024. Die Vorschau zeigt 3 Mietverhältnisse: 1 wird angelegt, mit 180,00 € Vorauszahlung und ab 01.2025 200,00 €; für 1 wählen Sie die Wohnung; 1 wird abgelehnt, weil der Auszug vor dem Einzug liegt.',
    caveats: [
      { text: 'Prüfen Sie die Vorschau, bevor Sie einlesen: Die Vorauszahlung rechnet die Abrechnung an, und die Kaltmiete ist das Soll im Mietkonto. Eine Ablehnung ist meist ein Tippfehler in der Tabelle.' },
      { text: 'Kaltmiete und Vorauszahlung gelten ab einem Monatsersten. Schreiben Sie in Gilt ab den Ersten des Monats oder nur den Monat; ein anderer Tag wird abgelehnt. Die Personenzahl gilt ab dem Tag, den Gilt ab nennt.' },
      { text: 'Speichert Ihr Tabellenprogramm mit Komma als Trennzeichen, zerfällt ein Betrag wie 650,50 ohne Anführungszeichen in zwei Zellen. Solche Zeilen lehnt die Vorschau ab, und mit ihnen ihr ganzes Mietverhältnis; speichern Sie mit Semikolon.' },
    ],
    gaps: [
      { text: 'Wohnungen und Zahlungen legt dieses Fenster nicht an, dafür gibt es „Wohnungen einlesen“ und im Mietkonto „Zahlungen einlesen“. Gelesen wird nur CSV, nicht das eigene Dateiformat eines Tabellenprogramms.', issue: 695 },
      { text: 'Kaution, Kontakt, IBAN, Art der Miete und Pauschalen kommen nicht aus der Tabelle; Sie tragen sie nach dem Einlesen im Formular des Mietverhältnisses nach.' },
    ],
    terms: ['tenancyImport', 'readingImport'],
  },
  // Heizung PR 7 (#97, Durchsicht von #233): eine Versorgerrechnung über die Heizperiode hinaus.
  supplierInvoice: {
    group: 'heating',
    title: 'Gasrechnung über die Heizperiode hinaus',
    applies: 'Ihr Versorger rechnet Gas, Fernwärme oder den Strom der Wärmepumpe über einen anderen Zeitraum ab als Ihre Heizperiode, etwa von März bis März, und Sie verteilen die Heizkosten selbst nach einem Schlüssel.',
    steps: [
      { page: 'stammdaten', view: 'heizung', text: 'Richten Sie in der Karte „Heizung“ die Heizanlage ein, falls noch nicht geschehen; bei der Frage, wer abrechnet, wählen Sie „Niemand“.' },
      { page: 'kosten', view: 'positionen', text: 'Erfassen Sie die Rechnung wie gewohnt mit „+ Kostenposition anlegen“ und der Kostenart „Heizung und Warmwasser“, und zwar im Zeitraum, in dem die Rechnung endet.' },
      { page: 'heizkosten', text: 'Klicken Sie auf der Seite Heizkosten in der Karte „Lieferungen“ auf „+ Lieferung anlegen“, tragen Sie den Rechnungszeitraum laut Rechnung ein und, wenn die Rechnung sie ausweist, die festen Preisbestandteile und die CO₂-Angaben, dann „Anlegen“. Mit „Rechnung mit KI auslesen“ füllt die KI das Formular aus der Rechnung vor, samt Teilmengen bei einer Preisänderung; prüfen Sie jede Zahl, bevor Sie speichern.' },
      { page: 'heizkosten', text: 'Wählen Sie darunter bei „Welche Position gehört zu welcher Rechnung?“ an Ihrer Position die Lieferung. Ohne diese Verknüpfung grenzt Mietfuchs nichts ab und verteilt die Position ganz in ihrem Zeitraum.' },
      { page: 'zaehler', text: 'Genauer als nach Gradtagen wird es mit einem Zählerstand des Versorgungszählers zum Ende der Heizperiode; erfassen Sie ihn mit „+ Ablesung anlegen“.' },
    ],
    result: [
      'Die Position bleibt in voller Höhe in ihrem Zeitraum. Der Teil der Heizperiode davor steht dort als eigene Zeile bei den Mietern, mit dem Schlüssel der Position, und hier als Gegenbuchung; über beide Zeiträume ist die Rechnung genau einmal verteilt.',
      'Fehlt beim Abschließen die Rechnung für einen Teil der Heizperiode, fragt Mietfuchs nach: abwarten, mit Vorbehalt schätzen oder ohne Schätzung abschließen.',
      'Die Abrechnung druckt den Block „Brennstoff“ mit dem Anteil jeder Rechnung und dem Verfahren.',
    ],
    example: 'Gasrechnung 15.03.2025–14.03.2026 über 6.500 €, Heizperiode Mai bis April, zwei Wohnungen mit 60 und 40 m² nach Wohnfläche: Nach Gradtagen gehören 848,71 ‰ in 2025/2026, das sind 5.516,61 € (Mieter A 3.309,97 €, Mieter B 2.206,64 €); 983,39 € gehören in 2024/2025 (Mieter A 590,03 €, Mieter B 393,36 €).',
    caveats: [
      { text: 'Umgelegt werden die Kosten des im Abrechnungszeitraum verbrauchten Brennstoffs, nicht der bezahlten Rechnungen; eine Abrechnung nach diesem Leistungsprinzip darf auf einer sachgerechten Schätzung beruhen.', norm: '§ 7 Abs. 2 HeizkostenV; BGH, Urteil vom 01.02.2012, VIII ZR 156/11, Rn. 14' },
      { text: 'Die Abrechnung muss dem Mieter bis zum Ablauf des zwölften Monats nach Ende des Abrechnungszeitraums zugehen; eine Nachforderung danach gibt es nur, wenn Sie die Verspätung nicht zu vertreten haben. Kommt die Rechnung des Versorgers spät, warten Sie mit dem Abschluss, solange die Frist läuft.', norm: '§ 556 Abs. 3 Satz 2 und 3 BGB' },
    ],
    gaps: [
      { text: 'Bei Etagenheizungen auf Ihren Vertrag ein gemeinsamer Gaszähler für mehrere Wohnungen; Mietfuchs braucht je Wohnung eine eigene Rechnung.' },
    ],
    terms: ['fuelDelivery', 'degreeDays', 'fixedPriceComponent', 'fuelEstimate'],
  },
  // Heizung PR 8 (#97, #99, Durchsicht von #237): Brennstoff mit Vorrat.
  stockFuel: {
    group: 'heating',
    title: 'Heizöl, Flüssiggas, Pellets oder Holz mit Tank oder Lager',
    applies: 'Sie heizen mit Heizöl, Flüssiggas, Pellets, Holz oder Kohle, kaufen den Brennstoff in Lieferungen und verteilen die Heizkosten selbst nach einem Schlüssel. Nicht jede Lieferung wird im selben Jahr verbraucht.',
    steps: [
      { page: 'stammdaten', view: 'heizung', text: 'Richten Sie in der Karte „Heizung“ die Heizanlage mit ihrem Brennstoff ein; bei der Frage, wer abrechnet, wählen Sie „Niemand“.' },
      { page: 'kosten', view: 'positionen', text: 'Erfassen Sie jede Rechnung über eine Lieferung mit „+ Kostenposition anlegen“ und der Kostenart „Heizung und Warmwasser“, im Zeitraum, in dem geliefert wurde.' },
      { page: 'heizkosten', text: 'Klicken Sie auf der Seite Heizkosten in der Karte „Lieferungen“ auf „+ Lieferung anlegen“, tragen Sie Lieferdatum, Menge und Einheit ein und, bei Heizöl, Flüssiggas und Kohle, die CO₂-Angaben laut Rechnung, dann „Anlegen“.' },
      { page: 'heizkosten', text: 'Wählen Sie darunter bei „Welche Position gehört zu welcher Rechnung?“ an der Position die Lieferung. Aus der verknüpften Position nimmt Mietfuchs den Betrag der Lieferung.' },
      { page: 'heizkosten', text: 'Tragen Sie in der Karte „Vorrat“ den Endbestand ein, wie Sie ihn am Ende der Heizperiode abgelesen haben, und nur in der ersten Heizperiode auch den Anfangsbestand mit seinem Wert; danach übernimmt Mietfuchs den Endbestand der Vorperiode. Speichern Sie mit „Speichern“.' },
    ],
    result: [
      'Die Rechnungen bleiben Positionen in voller Höhe. Den Unterschied zwischen Bezahltem und Verbrauchtem tragen zwei Zeilen „aus dem Vorrat“ und „im Vorrat“ mit dem Schlüssel der Brennstoffposition; über die Jahre ist jede Lieferung genau einmal verteilt.',
      'Die Abrechnung druckt die „Bestandsrechnung Brennstoff“ mit Anfangsbestand, Lieferungen, Endbestand und Verbrauch.',
      'Bei Heizöl, Flüssiggas und Kohle teilt Mietfuchs die CO₂-Kosten nach dem verbrauchten Brennstoff auf.',
    ],
    example: 'Anfangsbestand 2.000 l für 1.900 €, Lieferungen 3.000 l für 3.150 € und 2.500 l für 2.500 €, Endbestand 1.800 l. Er stammt aus der jüngsten Lieferung und ist 1.800 € wert. Verbraucht wurden 5.750 €, bezahlt 5.650 €. Bei zwei Wohnungen mit 60 und 40 m² nach Wohnfläche tragen die Mieter 3.450 € und 2.300 € an Heizkosten.',
    caveats: [
      { text: `Umgelegt werden die Kosten der verbrauchten Brennstoffe und ihrer Lieferung, nicht der bezahlten Rechnungen. Eine Abrechnung nach Lieferungen ist nicht zulässig, und der Fehler lässt sich nicht durch die Kürzung um ${CUT} Prozent ausgleichen.`, norm: '§ 7 Abs. 2 HeizkostenV; BGH, Urteil vom 01.02.2012, VIII ZR 156/11' },
      { text: 'Wie der Endbestand zu bewerten ist, regelt die Heizkostenverordnung nicht. Mietfuchs rechnet, als sei das älteste Öl zuerst verbraucht worden, wie es die Kommentarliteratur und die Messdienste tun; der Endbestand hat dann die Preise der jüngsten Lieferungen.', norm: 'Kinne/Schach/Bieber-Kinne, BGB § 556 Rn. 121' },
      { text: 'Brennstoff, der vor dem 01.01.2023 in Rechnung gestellt wurde, trägt keine CO₂-Kosten; seine kg zählen aber für die Einstufung. Holz und Pellets sind keine Brennstoffe im Sinne des Brennstoffemissionshandels; für sie gibt es keine CO₂-Kosten aufzuteilen.', norm: '§ 11 Abs. 2 Satz 2, § 2 Abs. 1 CO2KostAufG; Anlage 1 BEHG' },
    ],
    gaps: [
      { text: 'Den Heizwert laut Rechnung liest die Belegauswertung nicht aus; für den Warmwasseranteil der eigenen Heizkostenabrechnung tragen Sie ihn an der Lieferung ein, sonst gilt hilfsweise der Wert der Heizkostenverordnung.' },
    ],
    terms: ['fuelStock', 'fuelDelivery', 'co2Split'],
  },
  // Heizung PR 9 (Durchsicht von #238, Recht I6): zweite Heizanlage, Etagenheizung, Heizung erneuert.
  heatingRenewed: {
    group: 'heating',
    title: 'Heizung erneuert, zweite Heizanlage oder Etagenheizung',
    applies: 'Die Heizung wurde im Lauf eines Abrechnungszeitraums erneuert, etwa Öl gegen Gas; oder im Objekt heizen zwei Anlagen, etwa die Zentralheizung und eine Gastherme im Dachgeschoss; oder Thermen in den Wohnungen laufen über Ihren Gasvertrag.',
    steps: [
      { page: 'stammdaten', view: 'heizung', text: 'Wurde die Heizung erneuert, klicken Sie in der Karte „Heizung“ bei der bisherigen Anlage auf „Heizung erneuert (Kessel getauscht)“, wählen den Tag, an dem die neue in Betrieb ging, und ihren Brennstoff, dann „Speichern“.' },
      { page: 'heizkosten', text: 'Ist noch Heizöl, Flüssiggas oder Pellets im Tank, tragen Sie bei der bisherigen Anlage in der Karte „Vorrat“ den Endbestand zum letzten Betriebstag ein und speichern mit „Speichern“.' },
      { page: 'stammdaten', view: 'heizung', text: 'Heizt eine zweite Anlage gleichzeitig, legen Sie sie mit „+ Heizanlage anlegen“ an, geben beiden Anlagen einen Namen und ihre Wohnungen und sagen, ob sie im selben Gebäude steht.' },
      { page: 'kosten', view: 'positionen', text: 'Wählen Sie an jeder Heizposition unter „Heizanlage“ die Anlage, zu der die Rechnung gehört; Rechnungen einer Etagenheizung ordnen Sie mit dem Schlüssel „Direktzuordnung“ der Wohnung zu.' },
    ],
    result: [
      'Nach einem Tausch rechnet jede Anlage nur über ihre Betriebstage. Einen Restbestand übernimmt die neue Anlage, wenn sie mit demselben Brennstoff weiterheizt und Sie beim Tausch „Verheizt der neue Kessel den Brennstoff im Tank weiter?“ mit Ja beantworten; sonst tragen ihn die Mieter nicht, und er steht mit seinem Wert bei Ihnen.',
      'Eingestuft wird das Gebäude über den Ausstoß aller Anlagen, die im Jahr darin geheizt haben.',
      'Eine Heizposition, die über Wohnungen zweier Anlagen verteilt wird, meldet die Abrechnung als Fehler.',
    ],
    example: 'Ölheizung bis 30.06.2025, ab 01.07.2025 Gas, drei Wohnungen mit je 100 m² nach Wohnfläche. Anfangsbestand 2.000 l für 1.900 €, Lieferung 3.000 l für 3.150 €, Restbestand 500 l im Wert von 525 €. Die Mieter tragen 4.525 € Öl und die Gasrechnung über 1.500 €. Öl und Gas zusammen stießen 15.043,35 kg CO₂ aus, 50,1 kg je m²; Sie tragen 80 % der CO₂-Kosten.',
    caveats: [
      { text: 'Umgelegt werden die Kosten der verbrauchten Brennstoffe, nicht der Restbestand im Tank.', norm: '§ 7 Abs. 2 HeizkostenV' },
      { text: 'Eingestuft wird nach dem Ausstoß des Gebäudes pro Quadratmeter Wohnfläche und Jahr; mehrere Wohnungen mit gesonderter oder zentraler Versorgung in einem Gebäude zählen mit ihrer Gesamtwohnfläche. Wie mehrere Anlagen in einem Gebäude einzustufen sind, ist höchstrichterlich nicht geklärt; Mietfuchs stuft sie gemeinsam ein.', norm: '§ 5 Abs. 1 Satz 1 und 2 CO2KostAufG' },
      { text: 'Für Etagenheizungen gilt die Heizkostenverordnung nicht, und die Betriebskostenverordnung nennt bei ihnen nur Reinigung und Wartung. Ob Sie die Gaskosten umlegen dürfen, wenn der Gasvertrag auf Sie läuft, ist nicht geklärt; umgelegt werden dürfen Betriebskosten nur mit Vereinbarung im Mietvertrag.', norm: '§ 1 Abs. 1 HeizkostenV; § 2 Nr. 4 Buchstabe d BetrKV; § 556 Abs. 1 Satz 1 BGB' },
    ],
    gaps: [
      { text: 'Getrennte Heizkostenabrechnung (eigene Heizperiode mit eigener Vorauszahlung) zusammen mit einem Kesseltausch.' },
      { text: 'Lücken in den Gasrechnungen einer Etagenheizung je Wohnung erkennen und schätzen; heute zählt jede Rechnung der Anlage.' },
      { text: 'Ein gemeinsamer Gaszähler für mehrere Wohnungen mit Etagenheizung.' },
    ],
    terms: ['boilerSwap', 'perUnitHeating', 'heatingSystem', 'co2Stage'],
  },
  // #528, Schritt 1: Anmeldung, wenn Mietfuchs von anderen Geräten erreichbar ist.
  network: {
    group: 'operation',
    title: 'Mietfuchs im Netz: Anmeldung mit Passwort',
    applies: 'Sie öffnen Mietfuchs auch vom Handy, Tablet oder einem anderen Rechner, etwa weil es in Docker auf einem NAS läuft, als Programmdatei oder Paket auf einem Rechner im Heimnetz oder im Programmfenster mit Zugriff aus dem Heimnetz. Dann fragt Mietfuchs nach einem Passwort, damit nur Sie Ihre Daten sehen.',
    steps: [
      { text: 'Beim ersten Öffnen zeigt Mietfuchs „Mietfuchs einrichten“. Tragen Sie den „Einrichtungscode“ ein: Er steht im Konsolenfenster von Mietfuchs, bei Docker in der Ausgabe von docker compose logs mietfuchs, und in der Datei einrichtungscode.txt im Datenordner.' },
      { text: 'Tragen Sie unter „Passwort“ und „Passwort wiederholen“ ein Passwort mit mindestens 15 Zeichen ein; „Passwort vorschlagen“ trägt vier zufällige Wörter ein, die Sie sich aufschreiben. Klicken Sie auf „Passwort festlegen“.' },
      { text: 'Auf jedem anderen Gerät melden Sie sich mit diesem Passwort und „Anmelden“ an. Am Ende melden Sie sich unten in der Seitenleiste mit „Abmelden“ ab.' },
      { page: 'einstellungen', view: 'zugang', text: 'Läuft Mietfuchs schon länger ohne Passwort im Netz, steht unten in der Seitenleiste „Ohne Passwort im Netz“. Es führt zur Karte „Anmeldung“: Klicken Sie dort auf „Passwort festlegen“, tragen Sie Einrichtungscode und Passwort ein und klicken Sie auf „Speichern“.' },
      { page: 'einstellungen', view: 'zugang', text: 'Ändern lässt sich das Passwort in der Karte „Anmeldung“ mit „Passwort ändern“. Ist ein Handy verloren, melden Sie dort mit „Auf allen Geräten abmelden“ jedes andere Gerät ab. Gekoppelte Programmfenster bleiben dabei angemeldet; die löschen Sie einzeln in der Liste darunter mit „Löschen …“.' },
      { text: 'Passwort vergessen: Legen Sie im Datenordner von Mietfuchs eine leere Datei mit dem Namen passwort-zuruecksetzen an, im Container mit docker compose exec mietfuchs touch /app/server/data/passwort-zuruecksetzen. Laden Sie die Seite danach neu; Mietfuchs fragt dann wie beim ersten Öffnen nach Einrichtungscode und neuem Passwort.' },
    ],
    result: [
      'Ohne Anmeldung sehen andere Geräte nur die Anmeldeseite; Ihre Daten, Belege und das Backup gibt es erst danach.',
      'Eine Anmeldung endet nach 30 Minuten ohne Nutzung, spätestens nach 8 Stunden; Tippen, Klicken und Blättern zählen als Nutzung. Die Zeit stellen Sie in der Karte „Anmeldung“ unter „Automatisch abmelden nach“ ein, von 15 Minuten bis 8 Stunden. Kurz vor dem Ende fragt Mietfuchs mit „Angemeldet bleiben“ nach. Ist sie abgelaufen, verdeckt ein Fenster die Seite und fragt nach dem Passwort; was Sie eingegeben haben, bleibt stehen. Das Programmfenster bleibt angemeldet.',
      'Nach mehreren falschen Passwörtern wartet Mietfuchs mit dem nächsten Versuch; nach der Anmeldung nennt es die Zahl der Fehlversuche seit Ihrer letzten Anmeldung.',
      'Läuft Mietfuchs nur auf Ihrem Rechner, etwa im Programmfenster ohne Zugriff aus dem Heimnetz, fragt es nicht nach einem Passwort. Wie ein Handy oder ein zweiter Rechner Mietfuchs erreicht, nennt dann die Karte „Weitere Geräte“ in den Einstellungen im Reiter „Zugang & Geräte“.',
      'Richten Sie Mietfuchs in Docker ohne Browser ein, etwa über Portainer oder ein Skript, lässt sich das Passwort beim Start vorgeben: mit NKA_PASSWORD_FILE, dem Pfad zu einer Datei mit dem Passwort (etwa ein Docker Secret). Es gilt nur, solange noch kein Passwort festgelegt und die Anmeldung nicht ausgeschaltet ist; die Anleitung zu Docker beschreibt es.',
    ],
    example: 'Ein Passwort aus vier Wörtern wie tisch-garten-wolke-ofen hat 23 Zeichen; Mietfuchs verlangt mindestens 15. Der Einrichtungscode hat 12 Zeichen in drei Gruppen, etwa K7QM-4XPA-9TRW. Eine Anmeldung gilt in der Voreinstellung bis 30 Minuten ohne Nutzung und höchstens 8 Stunden.',
    caveats: [
      { text: 'Im Browser geht das Passwort im Heimnetz ohne Verschlüsselung über die Leitung (HTTP); wer den Verkehr im selben Netz mitschneidet, kann es lesen. Nutzen Sie Mietfuchs deshalb nur in einem Netz, dem Sie vertrauen, nicht in einem öffentlichen WLAN.' },
      { text: 'Ab Version 1.0.0-rc.1, der ersten Testversion von 1.0, verlangt Mietfuchs im Netz ein Passwort. Wer bis dahin bewusst „Ohne Passwort weiter“ gewählt hat, bleibt dabei; jedes Gerät in Ihrem Netz kann dann Ihre Daten sehen und ändern.' },
      { text: 'Der Einrichtungscode gilt nur bis zur Einrichtung. Geben Sie ihn nicht weiter: Wer ihn kennt, kann bis dahin das Passwort festlegen.' },
    ],
    gaps: [
      { text: 'Im Browser bleibt die Verbindung im Heimnetz unverschlüsselt (HTTP). Verschlüsselt geht es im Browser nur mit einem Proxy wie Caddy oder über ein VPN; ein Programmfenster auf einem anderen Rechner verbindet sich dagegen immer verschlüsselt, direkt mit dem Port von Mietfuchs oder über den Proxy (Anleitung „Programmfenster mit einem Mietfuchs im Heimnetz verbinden“).' },
    ],
    terms: ['signIn', 'setupCode'],
  },
  // #528, Schritt 2: das Programmfenster auf einem PC oder Mac mit einem Mietfuchs im Heimnetz koppeln.
  pairing: {
    group: 'operation',
    title: 'Programmfenster mit einem Mietfuchs im Heimnetz verbinden',
    applies: 'Mietfuchs läuft bei Ihnen auf einem Gerät, das immer an ist, etwa in Docker auf einem NAS oder als Paket auf einem Raspberry Pi, und Sie möchten am Windows-PC oder Mac im Programmfenster damit arbeiten statt im Browser. Das Fenster zeigt dann die Daten dieses Geräts über eine verschlüsselte Verbindung und bleibt angemeldet.',
    steps: [
      { text: 'Auf dem Gerät im Heimnetz läuft Mietfuchs ab Version 0.17 mit einem Passwort. Ohne Passwort lässt sich kein Fenster koppeln; wie Sie eines festlegen, steht in der Anleitung zur Anmeldung mit Passwort.' },
      { page: 'einstellungen', view: 'zugang', text: 'Öffnen Sie Mietfuchs auf dem Gerät im Browser, unter Einstellungen die Karte „Anmeldung“, und klicken Sie im Abschnitt „Programmfenster koppeln“ auf „Code anzeigen“.' },
      { page: 'einstellungen', view: 'zugang', text: 'Öffnen Sie im Programmfenster auf Ihrem PC oder Mac die Einstellungen. Tragen Sie in der Karte „Mietfuchs im Heimnetz“ unter „Adresse“ die Adresse des Geräts ein, so wie Sie Mietfuchs dort im Browser öffnen, etwa nas:3001, 192.168.178.23:3001 oder hinter einem Proxy wie Caddy https://nas.fritz.box, unter „Code“ den eben gezeigten Code, und klicken Sie auf „Verbinden“.' },
      { page: 'einstellungen', view: 'zugang', text: 'Zurück zu den Daten auf Ihrem Rechner geht es in derselben Karte mit „Verbindung trennen …“, oder im Menü Mietfuchs, falls die Seite des Geräts nicht lädt.' },
    ],
    result: [
      'Das Fenster zeigt die Seite des Geräts und startet keinen eigenen Mietfuchs. Beim nächsten Start verbindet es sich wieder, ohne nach dem Passwort zu fragen.',
      'Auf dem Gerät steht jedes gekoppelte Programmfenster in der Karte „Anmeldung“ mit dem Namen des Rechners und dem letzten Kontakt; „Löschen …“ meldet es dort ab.',
      'Verbunden wählt das Fenster keine Ordner und schaltet keinen Zugriff aus dem Heimnetz, denn die Daten liegen auf dem Gerät. Das Menü öffnet die Adresse des Geräts auf Wunsch im Browser.',
    ],
    example: 'Der Code hat 12 Zeichen in drei Gruppen, etwa K7QM-4XPA-9TRW, und gilt 10 Minuten und nur einmal. Nennt die Adresse keinen Port, nimmt das Fenster 3001, den Port von Docker und Programmdatei; https://nas.fritz.box heißt wie im Browser Port 443. Mit einem Gerät lassen sich bis zu 20 Programmfenster koppeln.',
    caveats: [
      { text: 'Über einen Proxy wie Caddy geben Sie die Adresse mit https:// davor ein. Das Fenster koppelt dann nur, wenn dieser Rechner das Zertifikat des Proxys kennt (bei Caddy mit tls internal das installierte Stammzertifikat root.crt) oder der Proxy das Zertifikat von Mietfuchs ausliefert, und wenn Mietfuchs dem Proxy vertraut (NKA_TRUST_PROXY, in compose.caddy.yml schon gesetzt). Fehlt etwas davon, sagt das Fenster beim Verbinden, was. Fragt der Proxy selbst nach einem Passwort (basic_auth), lässt sich kein Fenster koppeln; die Anleitung zu Docker beschreibt alle Wege.' },
      { text: 'Sagt das Fenster beim Start, der Server zeige ein anderes Zertifikat als beim Koppeln, verbinden Sie sich nicht, solange Sie den Grund nicht kennen. Wurde Mietfuchs dort neu eingerichtet oder ein Backup auf einem neuen Gerät eingespielt, trennen Sie die Verbindung und koppeln mit einem neuen Code neu.' },
      { text: 'Passwort ändern und „Auf allen Geräten abmelden“ lassen gekoppelte Fenster angemeldet. Ein verlorenes Notebook löschen Sie deshalb mit „Löschen …“ in der Liste der gekoppelten Fenster; das Zurücksetzen des Passworts löscht alle.' },
      { text: 'Fenster und Gerät sollten dieselbe Version haben. Weichen sie ab, sagt das Fenster es beim Start; aktualisieren Sie dann das ältere der beiden.' },
    ],
    gaps: [
      { text: 'Das Fenster findet Mietfuchs im Heimnetz nicht von selbst; Sie tragen die Adresse ein.' },
      { text: 'Unter Linux hat Mietfuchs kein Programmfenster; dort öffnen Sie es im Browser.' },
    ],
    terms: ['signIn', 'pairingCode'],
  },
  // Datensicherung: Backup herunterladen, aufbewahren, einspielen; der Unterschied zu den Sicherungen im Verlauf.
  backup: {
    group: 'operation',
    title: 'Backup herunterladen, aufbewahren und einspielen',
    applies: 'Mietfuchs speichert alles auf Ihrem eigenen Rechner oder Gerät, nirgends sonst. Geht er kaputt, wird er gestohlen oder löschen Sie den Datenordner, sind die Daten weg, wenn es kein Backup an einem anderen Ort gibt. Das betrifft jeden, der Mietfuchs benutzt.',
    steps: [
      { page: 'einstellungen', view: 'daten', text: 'Öffnen Sie in den Einstellungen die Karte „Daten & Sicherung“ und klicken Sie auf „⬇ Backup herunterladen (ZIP)“. Der Browser speichert eine Datei, deren Name mit mietfuchs-backup beginnt und das Datum trägt, meist im Ordner Downloads.' },
      { text: 'Kopieren Sie die Datei auf einen Datenträger, der nicht in diesem Rechner steckt, etwa einen USB-Stick oder eine externe Festplatte, und bewahren Sie ihn getrennt vom Rechner auf. Ein Backup, das nur im Ordner Downloads liegt, geht mit dem Rechner verloren.' },
      { page: 'einstellungen', view: 'daten', text: 'Das Häkchen „Verlauf der Änderungen mitsichern“ setzen Sie nur, wenn das Backup auch den Verlauf mitnehmen soll. Er enthält gelöschte Angaben früherer Mieter; ein solches Backup geben Sie nicht weiter.' },
      { page: 'einstellungen', view: 'daten', text: 'Einspielen, auch auf einem neuen Rechner mit frisch installiertem Mietfuchs: Klicken Sie in derselben Karte auf „⬆ Backup einspielen …“, wählen Sie die ZIP-Datei und bestätigen Sie mit „Einspielen“. Alle aktuellen Daten werden durch den Stand aus dem Backup ersetzt.' },
      { page: 'einstellungen', view: 'verlauf', text: 'Einen Bedienfehler der letzten Tage nehmen Sie ohne Backup zurück: Im Reiter „Verlauf“ der Einstellungen lässt sich eine Änderung zurücknehmen, und an jeder automatischen Sicherung steht „Zu diesem Stand zurückkehren …“.' },
    ],
    result: [
      'Das Backup ist eine ZIP-Datei mit der Datenbank, allen hochgeladenen Belegen sowie Logo und Briefpapier. Die Karte „Daten & Sicherung“ nennt danach, wann zuletzt ein Backup heruntergeladen wurde; ob und wo Sie die Datei gespeichert haben, sieht Mietfuchs nicht.',
      'Das Cockpit erinnert mit einem Hinweis, wenn es Daten gibt und noch kein Backup heruntergeladen wurde, das letzte zu lange her ist oder seither eine Abrechnung abgeschlossen wurde.',
      'Nach dem Einspielen lädt die Seite neu und zeigt einmal „Ihr Backup ist eingespielt“. Den Stand von vorher behält Mietfuchs als Sicherheitskopie mit dem Namen mietfuchs.sqlite.vor-restore im Datenordner.',
      'Lässt sich eine Datei nicht einspielen, etwa weil der Download unvollständig war, sagt Mietfuchs das und ändert nichts an Ihren Daten.',
    ],
    example: 'Das Cockpit erinnert, wenn das letzte Backup älter als 30 Tage ist. Unabhängig davon legt Mietfuchs selbst höchstens alle 7 Tage eine Sicherung im Datenordner an und behält davon die 4 jüngsten; der Verlauf der Änderungen reicht 12 Monate zurück. Beides liegt auf demselben Rechner wie Ihre Daten.',
    caveats: [
      { text: 'Nicht im Backup stehen die API-Schlüssel externer KI-Dienste, das Passwort der Anmeldung, das Zertifikat für die verschlüsselte Verbindung und die automatischen Sicherungen aus dem Verlauf. Nach dem Einspielen auf einem anderen Rechner tragen Sie den API-Schlüssel dort neu ein und legen das Passwort neu fest; ein gekoppeltes Programmfenster koppeln Sie neu.' },
      { text: 'Zustimmungen (Übermittlung an einen KI-Dienst, Abfrage nach Updates, ein Bankkonto „nur für die Vermietung“) bringt ein Backup nicht mit. Es gelten die des Rechners, auf dem Sie es einspielen, auf einem neuen also keine; ein solches Konto gilt dann als Mischkonto, und Sie stellen es im Mietkonto im Reiter „Kontoauszug“ wieder um.' },
      { text: 'Die automatischen Sicherungen im Verlauf ersetzen kein Backup. Sie liegen im selben Datenordner wie Ihre Daten und gehen bei einem Defekt der Festplatte, einem Diebstahl oder dem Löschen des Ordners mit verloren. Sie helfen gegen einen Bedienfehler, das Backup gegen den Verlust des Rechners.' },
      { text: 'Ein Backup enthält Namen, Anschriften, Bankverbindungen und Belege Ihrer Mieter und ist nicht verschlüsselt. Bewahren Sie es so sorgfältig auf wie Ihre Papierordner, und legen Sie es nur dann in einen Speicher im Internet, wenn Sie es vorher selbst verschlüsseln.' },
      { text: 'Ein Backup aus einer neueren Version von Mietfuchs lässt sich in einer älteren nicht einspielen. Aktualisieren Sie dann zuerst Mietfuchs.' },
    ],
    gaps: [
      { text: 'Mietfuchs legt ein Backup nicht von selbst an einem anderen Ort ab und verschlüsselt es nicht; Herunterladen und Aufbewahren bleiben Ihre Aufgabe.' },
      { text: 'Einzelne Angaben lassen sich aus einem Backup nicht zurückholen; eingespielt wird immer der ganze Stand.' },
    ],
    terms: ['backup'],
  },
  // #801, Praxisrunde A: Rauchwarnmelder vom Anlegen über die Wartung durch eine Firma bis zur Umlage. Fristen nur als
  // Empfehlung aus dem Register (DIN 14676-1), Rechtliches mit Fundstelle wie im Lexikon (`smokeDetectors`).
  smokeAlarms: {
    group: 'property',
    title: 'Rauchwarnmelder erfassen, warten, umlegen',
    applies: 'In Ihren Wohnungen hängen Rauchwarnmelder, und Sie lassen sie warten, selbst oder von einer Firma. Sie möchten sehen, wann die nächste Prüfung ansteht, eine erledigte Wartung für alle Wohnungen in einem Schritt eintragen und die Kosten auf die Mieter verteilen.',
    steps: [
      { page: 'stammdaten', view: 'wohnungen', text: 'Legen Sie zuerst die Wohnungen an. Ohne Wohnungen bietet die Seite „Ausstattung & Wartung“ nur den Weg dorthin.' },
      { page: 'wartung', view: 'geraete', text: 'Klicken Sie auf der Seite „Ausstattung & Wartung“ im Reiter „Geräte“ auf „+ Rauchwarnmelder für alle Wohnungen anlegen“. Tragen Sie je Wohnung die Anzahl der Melder ein (leer heißt keine), unter „Eingebaut seit (Jahr genügt)“ das Jahr und unter „Wann zuletzt geprüft bzw. gewartet?“ den Tag der letzten Wartung, wenn Sie ihn kennen. Dann „Anlegen“.' },
      { page: 'wartung', view: 'anstehend', text: 'Im Reiter „Anstehend“ steht die Wartung der Melder in einer Zeile für alle Wohnungen; „Wohnungen zeigen“ klappt sie auf. Kennen Sie den Tag der letzten Wartung nicht, steht sie ruhig unter „Datum der letzten Prüfung fehlt“, und das Cockpit mahnt nicht.' },
      { page: 'wartung', view: 'anstehend', text: 'Hat die Firma alle Melder geprüft, klicken Sie in der Zeile auf „Erledigt eintragen“. Das Fenster „Arbeit“ ist vorbelegt: Art, heute als Tag und unter „Erledigt die Prüfung für“ alle Melder dieser Art. Tragen Sie die Firma ein, passen Sie den Tag an und klicken Sie auf „Anlegen“.' },
      { page: 'wartung', view: 'geraete', text: 'Werden Melder ersetzt, wählen Sie im Menü „Mehr“ der Zeile „Erneuern“ und tragen den Tag unter „Eingebaut am“ ein. Die alten gelten am Tag davor als ausgebaut, der Verlauf bleibt sichtbar.' },
      { page: 'kosten', view: 'positionen', text: 'Die Rechnung der Wartung erfassen Sie auf der Seite Kosten als „Sonstige Betriebskosten“ mit dem Schlüssel „nach Anzahl der Geräte“ und der Art Rauchwarnmelder. Jede Wohnung trägt dann nach der Zahl ihrer Melder.' },
    ],
    result: [
      'Je Wohnung und Haus eine Zeile mit Anzahl, „Seit“ und Eigentum; im Reiter „Anstehend“ der nächste Termin, gleiche Prüfungen mehrerer Wohnungen zusammengefasst.',
      'Eine eingetragene Arbeit gilt als letzte Prüfung jedes gewählten Melders; der nächste Termin rückt für alle weiter. Im Cockpit steht unter „Demnächst fällig“ eine Zeile für alle Wohnungen.',
      'In der Abrechnung nennt jede Zeile, wie viele von wie vielen Meldern auf die Wohnung entfallen, tagesgenau aus Einbau und Ausbau.',
    ],
    example: 'Sechs Wohnungen mit je 2 Meldern, also 12. Die Firma wartet alle am 15.01.2026, eingetragen mit einer Arbeit. Der nächste Termin ist nach 12 Monaten am 15.01.2027, spätestens nach 15 Monaten am 15.04.2027. Die Rechnung über 75,00 € nach Anzahl der Geräte: Jede Wohnung trägt 2 von 12, also 12,50 €. Den Austausch empfiehlt die Norm nach 10 Jahren.',
    caveats: [
      { text: 'Die Abstände für Wartung und Austausch sind Empfehlungen der DIN 14676-1, keine gesetzliche Frist. Ob und wie oft Sie prüfen müssen, regelt die Bauordnung Ihres Landes; das Fenster für alle Wohnungen nennt, was sie verlangt.' },
      { text: 'Die Miete von Rauchwarnmeldern ist nicht umlagefähig, die Wartung nur als sonstige Betriebskosten, wenn der Mietvertrag sie nennt. Nennt die Rechnung Miete und Wartung, erfassen Sie die Miete als eigene Position „Nicht umlagefähig“.', norm: '§ 2 Nr. 17 BetrKV; BGH, Urteil vom 11.05.2022, VIII ZR 379/20; BGH, Urteil vom 05.10.2022, VIII ZR 117/21' },
    ],
    gaps: [
      { text: 'Ein Protokoll der Firma liest Mietfuchs nicht aus; legen Sie es als Dokument an der Arbeit ab.' },
    ],
    terms: ['smokeDetectors', 'equipment', 'inspectionDuty', 'deviceKey', 'work'],
  },
  // #893 (Entwurf 2026-12-19-meldungen-design.md): vom Anruf des Mieters bis zur erledigten Meldung.
  tenantRequests: {
    group: 'operation',
    title: 'Meldungen der Mieter erledigen',
    applies: 'Ihre Mieter melden Ihnen Anliegen, etwa einen tropfenden Hahn, eine defekte Klingel oder den Wunsch nach einem Nachschlüssel. Sie möchten sehen, was noch offen ist, und festhalten, wann und womit es erledigt wurde.',
    steps: [
      { page: 'wartung', view: 'anstehend', text: 'Klicken Sie auf der Seite „Ausstattung & Wartung“ im Reiter „Anstehend“ auf „+ Meldung anlegen“. Tragen Sie unter „Was wurde gemeldet“ das Anliegen ein, den Tag unter „Gemeldet am“, den Ort unter „Wo“ und, wer gemeldet hat. Geht es um ein eingetragenes Gerät, wählen Sie es unter „Gerät (optional)“. Dann „Anlegen“.' },
      { page: 'wartung', view: 'anstehend', text: 'Die Meldung steht nun oben in der Karte „Offene Meldungen“, die älteste zuerst, und im Cockpit unter „Demnächst fällig“. Haben Sie einen Handwerker beauftragt, setzen Sie unter „Bearbeiten“ den Stand auf „beauftragt“ und notieren ihn in der Beschreibung.' },
      { page: 'wartung', view: 'anstehend', text: 'Steht fest, wann der Handwerker kommt, wählen Sie im Menü „Mehr“ der Meldung „Termin anlegen“. Titel und Ort sind vorbelegt; tragen Sie den Tag ein und klicken Sie auf „Anlegen“. Der Termin steht unter „Eigene Termine“ und in „Demnächst fällig“ und führt zur Meldung zurück. Haken Sie ihn mit „Erledigt“ ab, bietet Mietfuchs an, die Arbeit einzutragen; die Meldung bleibt offen, bis Sie sie selbst erledigen.' },
      { page: 'wartung', view: 'anstehend', text: 'Ist die Arbeit getan, wählen Sie im Menü „Mehr“ der Meldung „Arbeit anlegen“. Das Fenster „Arbeit“ ist vorbelegt, „Meldung damit erledigt“ ist angehakt. Tragen Sie Tag und Ausführenden ein und klicken Sie auf „Anlegen“. Liegt eine Rechnung vor, klicken Sie stattdessen auf „Speichern und Kostenposition anlegen“.' },
      { page: 'wartung', view: 'anstehend', text: 'Eine Kleinigkeit ohne Rechnung, etwa einen übergebenen Schlüssel, tragen Sie mit „Heute erledigt“ im Menü „Mehr“ ein: Die Meldung gilt ab heute als erledigt.' },
      { page: 'wartung', view: 'erledigt', text: 'Erledigte Meldungen stehen im Reiter „Erledigt & Schäden“ mit der Art „Meldung“, die Arbeit darüber (die neueste steht oben). Lehnen Sie ein Anliegen ab, setzen Sie den Stand dort unter „Bearbeiten“ auf „abgelehnt oder zurückgezogen“. Mit „Drucken“ drucken Sie die Liste, wie sie gerade gefiltert ist.' },
      { page: 'wartung', view: 'erledigt', text: 'Soll der Mieter die Kosten ersetzen, etwa für einen verlorenen Schlüssel, öffnen Sie die Meldung unter „Bearbeiten“ und klicken auf „+ Forderung anlegen“. Das Formular im Mietkonto ist mit Mieter, Grund und dem Betrag der Rechnung vorbelegt; prüfen Sie den Betrag, wählen Sie die Art und klicken Sie auf „Anlegen“. „Zurück zur Meldung“ führt wieder hierher.' },
    ],
    result: [
      'Im Reiter „Anstehend“ die Karte „Offene Meldungen“ mit Tag, Ort, Mieter und Stand; ohne offene Meldung fehlt sie.',
      'Im Cockpit unter „Demnächst fällig“ eine Zeile mit der Zahl der offenen Meldungen und dem Tag der ältesten.',
      'Die Meldung steht in den Unterlagen unter „Meldungen“ bei der Wohnung und beim Mieter, mit Fotos und Schreiben.',
    ],
    example: 'Am 02.11.2026 meldet die Mieterin, dass der Abfluss im Bad verstopft ist. Der Installateur kommt am 05.11.2026; Sie tragen seine Arbeit mit „Meldung damit erledigt“ ein. Ergebnis: Die Meldung steht auf erledigt am 05.11.2026, nach 3 Tagen.',
    caveats: [
      { text: 'Ist die Meldung ein Mangel, ist die Miete gemindert, solange er besteht; kommen Sie mit der Beseitigung in Verzug, darf der Mieter ihn selbst beheben lassen und die Kosten verlangen. Ein Wunsch wie ein Nachschlüssel ist kein Mangel.', norm: '§§ 536, 536a Abs. 2 BGB' },
      { text: 'Der Mieter schuldet Ersatz nur, wenn er den Schaden zu vertreten hat, nicht für Abnutzung durch vertragsgemäßen Gebrauch.', norm: '§ 280 Abs. 1, § 538 BGB' },
      { text: 'Hat der Mieter etwas beschädigt oder zahlt eine Versicherung, führen Sie das Anliegen als Schaden: Unter „Art“ im Fenster der Meldung wählen Sie „Schaden“ und tragen dann die Ursache ein.' },
    ],
    gaps: [
      { text: 'Ein Brief an den Mieter zur Meldung entsteht nicht; ein Schreiben legen Sie als Dokument an der Meldung ab.' },
    ],
    terms: ['tenantRequest', 'damage', 'work'],
  },
  // #1148, Schritt 3: beide Fälle aus dem Issue; maßgeblich ist die Verwendung des Geldes (BFH, 06.10.2004, IX R 68/01).
  loans: {
    group: 'operation',
    title: 'Darlehen eintragen',
    applies: 'Sie haben ein Haus oder eine Wohnung mit einem Darlehen bezahlt und möchten Zinsen, Tilgung und Restschuld bei Ihrem Objekt festhalten. Ein Darlehen darf mehrere Häuser oder Wohnungen betreffen, und ein Haus darf mehrere Darlehen haben. Die Angaben sind freiwillig.',
    steps: [
      { page: 'stammdaten', view: 'objekt', text: 'Klicken Sie in den Stammdaten im Reiter „Objekt“ in der Karte „Darlehen“ auf „+ Darlehen anlegen“. Tragen Sie eine Bezeichnung und den „Darlehensbetrag €“ laut Vertrag ein, dazu, wenn Sie mögen, „Zinsbindung bis“, Auszahlung, Bank und IBAN. Nach „Anlegen“ öffnet sich „Jahreswerte und Dokumente“: Dort legen Sie mit „+ Dokument anlegen“ den Vertrag und jede Verlängerung ab. Ein Haus mit zwei Darlehen: Legen Sie zwei an.' },
      { page: 'stammdaten', view: 'objekt', text: 'Unter „Gehört zu“ steht das gewählte Objekt; wählen Sie dort ein anderes Haus oder eine einzelne Wohnung, wenn das Darlehen dafür war. Das geht auch später über „✎ Bearbeiten“ und gilt dann für alle Jahre. Hat es mehrere bezahlt, klicken Sie auf „Auf mehrere aufteilen“, wählen je Teil das Haus oder die Wohnung und tragen ein, wie viel Euro des Darlehens dafür verwendet wurden. Weitere Teile legen Sie mit „+ weiterer Teil“ an. Was übrig bleibt, nennt Mietfuchs „privat oder nicht zugeordnet“.' },
      { page: 'stammdaten', view: 'objekt', text: 'Einmal im Jahr kommt der Jahresauszug der Bank. Klicken Sie beim Darlehen auf „Jahreswerte und Dokumente“, dann auf „+ Jahr anlegen“, und übernehmen Sie Zinsen, Tilgung und Restschuld. Den Auszug legen Sie dort unter „Jahresauszug der Bank“ gleich mit ab. Hängt er schon an einer Kostenposition, wählen Sie ihn darunter unter „Oder ein Beleg, der schon in Mietfuchs liegt“.' },
      { text: 'Nach dem Jahreswechsel fragt das Cockpit von Januar bis März in der Karte „Jahresauszüge der Bank“ nach den Werten des Vorjahrs. Mit „Jahreswerte eintragen“ erfassen Sie alle Darlehen in einem Fenster, auch die Ihrer anderen Objekte, und legen die Auszüge mit ab. Ist der Auszug noch nicht da, klicken Sie auf „Prüfe ich später“; die Karte nennt, wann sie wieder fragt. Passt eine Restschuld nicht zum Vorjahr, fragt Mietfuchs nach einer Sondertilgung, einem Zuschuss oder einer Ablösung; Ihre Werte bleiben, wie Sie sie eingetragen haben.' },
      { page: 'kosten', view: 'positionen', text: 'Für die Steuer tragen Sie die Zinsen auf der Seite „Kosten“ als Position mit der Kostenart „Nicht umlagefähig“ ein, bei mehreren Häusern je Haus seinen Anteil. Den Auszug brauchen Sie nicht noch einmal hochzuladen: Wählen Sie ihn bei „oder vorhandenen Beleg zuordnen“ unter „Vom Darlehen“. Er steht bei jedem beteiligten Haus zur Wahl.' },
      { page: 'stammdaten', view: 'objekt', text: 'Sind die Zinsen beim Eintragen des Jahres schon als Position erfasst, fragt Mietfuchs danach. Haken Sie die Position an, dann zählen die Zinsen im Bericht nur einmal, und der Jahresauszug lässt sich gleich als Beleg der Position ablegen. Mit „Überspringen“ holen Sie das später nach.' },
      { page: 'berichte', view: 'propertyReturn', text: 'Öffnen Sie den Bericht „Rendite und Geldfluss“. Unter dem Geldfluss vor Finanzierung stehen Zinsen, Tilgung und was übrig bleibt. Ordnen Sie jede Position unter „Vermutlich Finanzierung“ mit „Zuordnen“ ein. Fehlt ein Jahreswert, führt ein Knopf zum Darlehen.' },
      { page: 'stammdaten', view: 'objekt', text: 'Haben Sie außer der Rate etwas zurückgezahlt, tragen Sie es unter „Jahreswerte und Dokumente“ mit „+ Zahlung anlegen“ als „Sondertilgung“ mit dem Datum ein, einen Zuschuss der Förderbank als „Tilgungszuschuss“. In der Tilgung des Jahres zählen Sie es nicht noch einmal mit.' },
      { page: 'stammdaten', view: 'objekt', text: 'Fehlt Ihnen der Auszug eines Jahres, kann Mietfuchs die Werte schätzen. Öffnen Sie das Darlehen mit „✎ Bearbeiten“, klappen Sie „Konditionen“ auf und tragen Sie „Sollzins % im Jahr“ und „Monatsrate €“ aus dem Vertrag ein, dazu weiter oben „Ausgezahlt am“ und, wenn Sie ihn kennen, den Tag der ersten Rate. Einen Anschlusszins oder eine neue Rate legen Sie mit „+ weitere Konditionen ab einem Tag“ an.' },
      { page: 'berichte', view: 'propertyReturn', text: 'Im Bericht „Rendite und Geldfluss“ zählen zuerst nur Werte der Bank. Sollen Jahre ohne Bankwert mitzählen, haken Sie „Darlehen: Jahre ohne Bankwert schätzen“ an. „Ansicht speichern“ merkt sich das Häkchen.' },
      { page: 'stammdaten', view: 'objekt', text: 'Stockt die Bank das Darlehen auf, legen Sie den Mehrbetrag als zweites Darlehen an. Erhöhen Sie stattdessen den Darlehensbetrag und gibt es schon Jahreswerte, fragt Mietfuchs nach dem Grund; bei „Das Darlehen wurde aufgestockt“ öffnet es das zweite Darlehen vorbelegt. Nennt die Bank für beide nur eine Summe, tragen Sie bei jedem den Teil ein, der darauf entfällt.' },
      { page: 'stammdaten', view: 'objekt', text: 'Ersetzt ein neues Darlehen das alte, legen Sie das neue zuerst an. Beim alten wählen Sie unter „+ Zahlung anlegen“ die Art „Ablösung“, tragen den abgelösten Betrag und, wenn Sie mögen, das neue Darlehen ein, dazu unter „✎ Bearbeiten“ das „Ende des Darlehens“. Lösen Sie mit eigenem Geld ab, ist es eine „Sondertilgung“.' },
      { page: 'stammdaten', view: 'objekt', text: 'Verkaufen Sie ein Haus oder eine Wohnung und läuft das Darlehen weiter, öffnen Sie es mit „✎ Bearbeiten“ und klicken auf „+ weitere Aufteilung ab einem Tag“. Frühere Jahre behalten die bisherige Aufteilung.' },
    ],
    result: [
      'Im Bericht „Rendite und Geldfluss“ der Geldfluss nach Raten, vor Einkommensteuer, und wie viel Prozent der Raten gedeckt sind.',
      'In der Karte „Darlehen“ jedes beteiligten Objekts der Anteil und die letzte Restschuld.',
      'Zwölf Monate vor dem Ende der Zinsbindung eine Zeile unter „Demnächst fällig“ und der Termin im Kalender.',
      'Bei „Jahreswerte und Dokumente“ je Jahr die Werte der Bank und darunter der Anteil dieses Objekts. Ändert sich die Aufteilung mitten im Jahr, teilt Mietfuchs Zinsen und Tilgung nach Tagen und kennzeichnet das Jahr als „Näherung“.',
      'Mit Konditionen auch Jahre ohne Wert der Bank, an jeder Zahl mit dem Wort „Schätzung“, und die geschätzte Restschuld am Ende der Zinsbindung. Tragen Sie den Wert der Bank ein, verschwindet die Schätzung dieses Jahres, und die Jahre danach rechnen von ihm aus weiter.',
      'Die Auszüge und Verträge stehen auch auf der Seite „Unterlagen“ im Ordner „Darlehen“ des Objekts, der Jahresauszug außerdem in den Belegen für die Steuer.',
    ],
    example: 'Ein Darlehen über 300.000 € hat Haus A mit 160.000 € und in Haus B zwei Wohnungen mit 70.000 € und 50.000 € bezahlt; 20.000 € waren privat. Von 6.000 € Zinsen im Jahr entfallen 3.200 € auf Haus A, 1.400 € und 1.000 € auf die Wohnungen und 400 € auf den privaten Teil.',
    caveats: [
      { text: 'Es zählt, wofür Sie das Geld tatsächlich verwendet haben, nicht, auf welchem Haus die Grundschuld liegt. Haben Sie mit einem Darlehen auf Haus A die Wohnung in Haus B bezahlt, gehört dieser Teil zu Haus B.', norm: '§ 9 Abs. 1 Satz 3 Nr. 1 EStG' },
      { text: 'In der Steuer zählen nur die Zinsen, nicht die Tilgung. Die Steuerübersicht liest das Darlehen nicht: Tragen Sie die Zinsen weiter als Kostenposition ein.', norm: '§ 9 Abs. 1 Satz 3 Nr. 1 EStG' },
      { text: 'Eine Schätzung ersetzt den Jahresauszug nicht und taugt nicht für die Steuererklärung.' },
      { text: 'Eine Vorfälligkeitsentschädigung gehört weder in die Zinsen noch in die Ablösung, sie ist eine eigene Kostenposition. Ob sie in der Steuer zählt, hängt davon ab, warum Sie ablösen; nach einem Verkauf meist nicht. Klären Sie das mit Ihrer Steuerberatung, bevor Sie sie eintragen, denn eine Kostenposition zählt in der Steuerübersicht mit. Im Bericht „Rendite und Geldfluss“ ordnen Sie sie als „Andere Finanzierungskosten“ ein.' },
      { text: 'Im Zweifel klären Sie die Aufteilung mit Ihrer Steuerberatung und bleiben danach bei ihr.' },
    ],
    gaps: [
      { text: `Die Schätzung bildet nicht ab: ${LOAN_ESTIMATE_LIMITS}.` },
      { text: 'Einen Bausparvertrag, mit dem Sie ein Darlehen später ablösen, führt Mietfuchs nicht: Die Sparraten tilgen das Darlehen nicht und stehen nirgends. Wird er ausgezahlt, tragen Sie das Guthaben als „Sondertilgung“ und das Bauspardarlehen als neues Darlehen mit „Ablösung“ ein.' },
    ],
    terms: ['remainingDebt', 'loanRepayment', 'fixedInterest', 'borrowingRate', 'annuity', 'cashFlowAfterRates'],
  },
  // #802 (Entwurf 2026-12-05 Abschnitte 4 bis 6): die Seite „Unterlagen“ vom Ablegen bis zum ZIP für die Steuerberatung.
  archive: {
    group: 'operation',
    title: 'Unterlagen ablegen und an den Steuerberater geben',
    applies: 'Sie möchten Verträge, Protokolle, Schreiben und Nachweise zu Ihren Häusern, Wohnungen und Mietern an einer Stelle haben und sie am Jahresende zusammen mit den Belegen der Kosten an Ihre Steuerberatung geben.',
    steps: [
      { page: 'unterlagen', text: 'Öffnen Sie die Seite „Unterlagen“. Links steht der Baum: je Objekt „Haus allgemein“, jede Wohnung und darunter ihre Mietverhältnisse, dazu Ausstattung, Schäden und Arbeiten. Schuldet ein Mieter etwas außer Miete und Abrechnung, steht es in seinem Ordner unter „Forderungen“. Wählen Sie den Ordner, zu dem ein Schriftstück gehört, etwa das Mietverhältnis.' },
      { page: 'unterlagen', text: 'Klicken Sie auf „+ Dokument anlegen“ oder ziehen Sie die Dateien in den Ordner. Im Fenster wählen Sie die Art, prüfen Titel und Datum und klicken auf „Anlegen“. Ein Vertrag oder Ausweis, der über Jahre gilt, trägt das Häkchen „Gilt dauerhaft“; endet er, tragen Sie den Tag unter „Gilt bis“ ein. Ohne gewählten Ordner fragt das Fenster unter „Ablage in“, wohin das Dokument gehört.' },
      { page: 'unterlagen', text: 'Eigene Ordner, etwa für einen Streit um eine Abrechnung, legen Sie mit „+ Unterordner anlegen“ an; Ordner für alle Objekte mit „+ Ordner anlegen“. Liegt etwas am falschen Platz, nehmen Sie in seiner Zeile „Verschieben nach …“.' },
      { page: 'unterlagen', text: 'Suchen Sie über das Feld „Suchen“ nach Titel, Mieter, Dateiname, Belegnummer oder Betrag. In der Spalte „Platz“ öffnet ein Klick den Ordner des Treffers; die Spaltenköpfe sortieren.' },
      { page: 'unterlagen', text: 'Für die Steuerberatung stellen Sie die Ansicht auf „Nach Jahr“, wählen das Jahr und klicken auf „Als ZIP“. Die Datei enthält die Unterlagen des Jahres und die Dauerunterlagen, die in diesem Jahr gelten.' },
      { page: 'steuer', text: 'Die Belege der Kosten mit Zusammenstellung je Objekt lädt auf der Seite Steuer „🧾 Belege für die Steuer (ZIP)“; mit dem Häkchen „Verträge und Dokumente mitnehmen“ kommen die Verträge des Jahres dazu.' },
    ],
    result: [
      'Jedes Dokument und jeder Beleg trägt eine Nummer und steht an genau einem Platz im Baum; Belege der Kosten erscheinen bei ihrer Kostenposition und lassen sich von dort mit „Position öffnen“ öffnen.',
      'Jeder Ordner lässt sich mit „Als ZIP“ als Ganzes herunterladen, mit allen Ordnern darunter.',
      'Ein Dokument mit Schloss ist aufzubewahren; es lässt sich bis zum genannten Tag nicht löschen.',
    ],
    example: 'Die Rechnung der Stadtwerke über 412,30 € hat die Belegnummer 0142. Die Suche nach 142 oder nach 412,30 findet sie unter „Haus allgemein“. Der Mietvertrag vom 15.02.2021 mit dem Häkchen „Gilt dauerhaft“ steht im ZIP jedes Jahres ab 2021 bei den Dauerunterlagen.',
    caveats: [
      { text: 'Wer Unternehmer im Sinne des Umsatzsteuergesetzes ist, bewahrt Rechnungen acht Jahre nach Ende des Rechnungsjahres auf; ob das für Sie gilt, klären Sie mit Ihrer Steuerberatung. Mietfuchs löscht nichts von selbst.', norm: '§ 14b Abs. 1 UStG' },
      { text: 'Beim Löschen einer Wohnung oder eines Mietverhältnisses bleiben dessen Dokumente, wenn Sie nichts anderes wählen, in einem Ordner „(gelöscht)“ erhalten.' },
      { text: 'Unter der Ansicht „Kann weg“ stehen Ordner früherer Mieter, deren Fristen abgelaufen sind, die Mietfuchs kennt. Ob Sie die Unterlagen noch brauchen, entscheiden Sie; gelöscht wird nur mit „Löschen …“ und Rückfrage.', norm: 'Art. 17 DSGVO' },
    ],
    gaps: [
      { text: 'Dokumente lassen sich im Baum nicht mit der Maus zwischen Ordnern ziehen; nehmen Sie „Verschieben nach …“.' },
    ],
    terms: ['documentArchive'],
  },
} satisfies Record<string, Guide>

export type GuideId = keyof typeof GUIDE_DATA
// Nach außen mit dem allgemeinen Typ, damit Felder wie `page` oder `issue` überall lesbar sind.
export const GUIDES: Record<GuideId, Guide> = GUIDE_DATA
