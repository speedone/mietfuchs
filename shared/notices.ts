// Hinweise der Berechnung, die Server und Oberfläche gleich lesen (#112, #319).
//
// INFORMATIONAL: reine Auskünfte ohne Handlungsbedarf. Sie färben die Ampel nicht (die Begründung je
// Code steht hier, in client/src/notices.ts und an der Stelle in calc.ts, die sie erzeugt) und sichern
// das Abschließen nicht ab.

import type { Notice } from './types.ts'

export const INFORMATIONAL: ReadonlySet<string> = new Set(['basis.unit-zero', 'usage.tenancy-outside', 'basis.tenancy-zero', 'basis.tenancy-nonresidential-no-persons', 'basis.vacancy-persons', 'basis.vacancy-no-area', 'rooms.zero-area-outside', 'heating.remote-reading', 'period.short', 'period.heating-differs',
  // Heizung PR 10: Hinweise der eigenen Heizkostenabrechnung ohne Handlungsbedarf.
  'heating.interim-reading-off', 'heating.reading-dates-differ', 'heating.change-split-time', 'heating.heat-pump-capture',
  // #314: die Gegenrichtung, nach Gradtagen bei Leerstand, Eigennutzung oder Wechsel ohne Zwischenablesung; beides ist
  // nach § 9b Abs. 2 HeizkostenV zulässig, nichts zu beheben.
  'heating.change-split-degree-days',
  // Heizung PR 13 (Entwurf 10.1: „hint (färbt nicht)“): eine bestätigte Schätzung nach § 9a, auch neben
  // vollständiger Ablesung, die der Vermieter damit als unbrauchbar markiert (Durchsicht von #242, R-I7).
  'heating.estimated', 'heating.estimate-complete',
  // Folge-PR zu #252 (#224, Entscheidung F6): Der Hinweis trifft auch den rechtmäßigen Fall „eigener Zähler,
  // Vermieter trägt den Strom selbst“ und lässt sich ohne Buchung nicht beheben; er färbt deshalb nicht.
  'heating.operating-power-missing',
  // #724: Schornsteinfeger neben einer zentralen Heizanlage. Der Hinweis trifft auch die Rechnung für Kaminöfen oder
  // Gasthermen einzelner Wohnungen, die zu Recht unter „Schornsteinfeger“ steht, und lässt sich dort nicht abstellen.
  'heating.chimney-sweep-central',
  // Durchsicht des Zweigs fix/heizung-hinweise: Heizkosten ganz nach Zählern. Mit einer rechtsgeschäftlichen Bestimmung
  // nach § 10 HeizkostenV ist das rechtmäßig, und das Modell kennt sie nicht; der Hinweis ließe sich nie abstellen.
  'heating.all-by-consumption',
  // #266: Fehlt nur die Rechnung des eigenen Stromvertrags, trägt der Vermieter eigenes Geld; den Mietern schadet das
  // nicht. „Abzug des Betriebsstroms fehlt“ steht bewusst nicht hier: Er ist der Fall des BGH mit ausdrücklicher Angabe.
  'heating.operating-power-bill-missing',
  // #270: Der Vermieter trägt den Betriebsstrom nach eigener Angabe selbst, weil er dem Messdienst nicht gemeldet ist;
  // rechtmäßig und den Mietern unschädlich.
  'heating.operating-power-not-reported',
  // Heizung PR 16 (Prüfung C-S8): Die Umstellung auf Wärmelieferung nennt jedes Jahr die Rechtslage für die Mieter von
  // vor der Umstellung; beheben lässt sie sich nicht, und sie färbt deshalb nicht.
  'heating.contracting',
  // Heizung PR 19 (Durchsicht S-5): Auskunft, nichts zu beheben. Sie steht bei jeder richtig eingerichteten Heizung,
  // deren Brennstoff der Mieter bezieht; die Hinweise zur CO₂-Erstattung (`co2.refund-*`) färben weiter.
  'co2.self-supply-items',
  // Durchsicht S-2: Ohne Angabe, wie der Betriebsstrom erfasst ist, ist der Hinweis Auskunft wie `heating.operating-power-missing`
  // (#265); ein eigener Stromvertrag der Heizung führt so nicht zu einer dauerhaft gelben Ampel.
  'heating.self-supply-operating-power',
  // #219: Auskunft zur Rohrwärme bei Heizkostenverteilern; ob sie zutrifft, kennt Mietfuchs nicht.
  'heating.pipe-heat',
  // #218: Auskunft, dass eine Vorerfassung nach § 5 Abs. 7 Satz 2 möglich ist; sie ist dort keine Pflicht.
  'heating.pre-capture',
  // #311: Auskunft, wie Mietfuchs den angebrochenen Monat ansetzt; nichts ist falsch erfasst.
  'prepayment.partial-month',
  // #258: Auskunft, dass eine Position laut Mietvertrag nicht umgelegt wird und ihr Anteil beim Vermieter bleibt; richtig
  // erfasst, nichts zu beheben. `allocation.other-unanswered` steht bewusst nicht hier: Es fragt nach einer Angabe.
  'allocation.not-agreed',
  // #316, S1-9: dieselbe Auskunft bei Gewerbe (BGH XII ZR 120/18 statt § 556 BGB).
  'allocation.not-agreed-commercial',
  // #704: Der Messdienst hat die CO₂-Kosten aufgeteilt, seine Abrechnung liegt bei. Rechtmäßig und in Mietfuchs nicht
  // abzustellen; der Hinweis erinnert jedes Jahr an die Beilage und färbt deshalb nicht.
  'co2.service-enclosed',
  // #316 (Durchsicht Geld S1-5, S3): Umsatzsteuer bewusst „enthalten“ (kein Zuschlag vereinbart); Mietfuchs rechnet sie
  // heraus, die Zahl stimmt. „Weiß ich nicht“ (`vat.on-top-unknown`) und ein nicht bestätigter Umstieg der Staffeln
  // (`vat.staffel-convert`) stehen bewusst nicht hier: Sie verlangen eine Handlung.
  'vat.not-agreed',
  // #316 (Durchsicht Geld S1-5, S4): Ohne geführtes Mietkonto gelten die Vorauszahlungen als gezahlt; wer kein Mietkonto
  // führt, hat nichts zu beheben, der Hinweis nennt nur die Annahme und den Betrag.
  // #1161: Der Zeitraum reicht über den Übergang eines verkauften Objekts; eine Auskunft, die sich nicht beheben lässt.
  'prepayment.transfer',
  'vat.prepayment-assumed',
  // #316 (S1-6a.2, Spezifikation 6.6, 15.7): Wechsel von Behandlung oder Satz im Zeitraum, und das Ende einer Option mit dem
  // Satz zu § 15a. Die Zahl ist richtig, in Mietfuchs ist nichts zu beheben; das eine klärt der Vermieter mit dem
  // Steuerberater, das andere ist nur gesagt.
  'vat.treatment-changed', 'vat.usage-left-option',
  // #1015 (Durchsicht M1): Umbau einer Einheit im Zeitraum beim Vorwegabzug für Gewerbe. Gerechnet wird nach Tagen, die Zahl
  // stimmt; der Hinweis erklärt nur, wie.
  'commercial-share.kind-changed'])

// Die Hinweise, die das Abschließen einer Abrechnung absichern (#319): Stufe `error`, also Angaben,
// die sich widersprechen (eine Position wird nicht verteilt, Mietverhältnisse überschneiden sich).
// Abgeschlossen wird dann nur nach Bestätigung, verweigert wird es nicht. Warnungen und Hinweise
// fragen nicht nach, und eine Auskunft aus INFORMATIONAL nie, auch wenn sie einmal die Stufe wechselte.
export function blockingErrors(notices: readonly Notice[]): Notice[] {
  return notices.filter((n) => n.level === 'error' && !INFORMATIONAL.has(n.code))
}

// #316 (S1-6a.3, Spezifikation 6.3 Nr. 1): Was die Zahlen eines Mieters mit Umsatzsteuer falsch einfröre, sperrt den
// Abschluss des ganzen Zeitraums, und „Trotzdem abschließen“ hebt das nicht auf: eine Position ohne Angabe zur enthaltenen
// Steuer und der fehlende Status bei einer Staffel mit Umsatzsteuer. Ein eingefrorener Stand mit falscher Bemessung wäre ein
// Archivstück mit falscher Steuer, und keine Kürzung heilt das. Behoben wird es mit einer Angabe. Beide Routen des
// Abschlusses (Objekt und getrennte Heizkostenabrechnung) und die Oberfläche lesen diese Liste.
// Die getrennte Heizkostenabrechnung rechnet seit S1-6d ein eigenes `charge`; ihre Sperre `vat.heating-separate-open`
// (Geldprüfung S1-6a, M1) ist damit entfallen.
export const CLOSE_BLOCKS: ReadonlySet<string> = new Set(['vat.input-unknown', 'vat.status-missing', 'vat.amounts-vat-exceeds', 'vat.amounts-vat-rest'])

export function closeBlocks(notices: readonly Notice[]): Notice[] {
  return notices.filter((n) => CLOSE_BLOCKS.has(n.code))
}
