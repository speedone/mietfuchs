# Mieterhöhung: Ausstattung der eigenen Wohnung im Schreiben (#1052)

Aus #1041 (Markus3089, 19.12.): Die Ausstattung der Wohnung soll sich im Schreiben aus „Ausstattung & Wartung“
auswählen lassen, getrennt nach Ausstattung und Geräten, wahlweise mit Zu- oder Abschlag oder nur als Aufzählung.
Die energetische Beschaffenheit erfasst er als Werte des Energieausweises je Haus.

## Rechtsrahmen (gelesen am 20.12.2026 auf gesetze-im-internet.de)

- § 558 Abs. 2 Satz 1 BGB: Vergleichsmiete aus Wohnraum „vergleichbarer Art, Größe, Ausstattung, Beschaffenheit und
  Lage einschließlich der energetischen Ausstattung und Beschaffenheit“. Eine Aufzählung ohne Betrag ist keine
  Pflichtangabe, aber zulässig und macht das Verlangen nachvollziehbar.
- Vom Mieter auf eigene Kosten Geschaffenes bleibt außer Betracht, außer der Vermieter hat es erstattet (BGH VIII ZR
  52/18; Register `bgb.tenant-fixtures-excluded`). Nie ein Zuschlag.
- Das Gesetz heißt seit 2026 Gebäudemodernisierungsgesetz (GModG, vormals GEG; Paragrafen unverändert):
  - § 79 Abs. 2 Satz 1: ein Energieausweis je **Gebäude**; Abs. 3 Satz 1: zehn Jahre gültig.
  - § 85 Abs. 1 Nr. 2: Energiebedarfs- oder Energieverbrauchsausweis; Abs. 2 Nr. 5 Endenergiebedarf, Abs. 3 Nr. 1
    Endenergie- und Primärenergieverbrauch (Wohngebäude).
  - § 87 Abs. 1 (Pflichtangaben in Anzeigen, also das, was Mieter zum Vergleich kennen): Art des Ausweises, Wert des
    Endenergiebedarfs oder -verbrauchs, wesentliche Energieträger, bei Wohngebäuden Baujahr und Energieeffizienzklasse.
  - Anlage 10: Klassen A+ bis H nach Endenergie in kWh je m² Gebäudenutzfläche und Jahr.

## Entscheidungen

**E1 Energetische Beschaffenheit als Art der Ausstattung „Energieausweis“** (`energyCertificate`, nur am Haus), nicht
als Feld am Objekt. Gründe: ein Ausweis gilt für ein Gebäude (§ 79 Abs. 2), ein Objekt kann mehrere Häuser tragen,
und mehrere Zeilen am Haus gehen hier von selbst („Energieausweis Haus A“); „Erneuern“ ersetzt einen abgelaufenen
Ausweis mit Verlauf, und es gilt der am Tag des Wirksamwerdens vorhandene; das PDF hängt sich wie bei jedem Gerät an.
Keine Migration: `equipment.kind` hat keine Bedingung, `answers` ist JSON (eine ältere Fassung liest die Art als
„Sonstiges“, Entwurf #801 E2). Die Werte sind Angaben der Art über die vorhandenen Fragen: Art des Ausweises
(Bedarf/Verbrauch), Endenergie in kWh/(m²·a) (ganze Zahl), Effizienzklasse (A+ bis H), wesentlicher Energieträger
(vorhandene Frage `fuel`). „Eingebaut seit“ heißt bei dieser Art „Ausgestellt am“, die Gruppe „Angaben aus dem
Energieausweis“. Baujahr und Ablaufdatum nicht: Mieter vergleichen nach Kennwert und Klasse; Baujahr kennt der
Mietspiegel ohnehin über die Einordnung. Fenster, Fassade, Dach und Heizung bleiben daneben wählbar.

**E2 Zwei Gruppen.** „Ausstattung“ (Wohnwert, § 558 Abs. 2): Küche, Bad, Bodenbelag, Fenster, Türen, Heizung,
Therme, Wärmepumpe, Ofen, Warmwasser, Elektroanlage (Mietspiegel führen sie als Wohnwertmerkmal), Aufzug, Dach,
Fassade, Energieausweis, Sonstiges. „Geräte und Anlagen“: alles
mit bloßer Prüfpflicht oder ohne Wohnwert (Rauchwarnmelder, Trinkwasser, Tank, Gasleitung …); nur zur Übersicht,
nie mit Zu- oder Abschlag. Zur Wahl steht, was am ersten Tag des Wirksamwerdens in der Wohnung oder am Haus
vorhanden ist. Eine reine Liste in `shared/rentEquipment.ts`, beide Seiten.

**E3 Aufzählung im Schreiben, Beträge bleiben Merkmale.** Die Wahl gehört zum Schreiben: Der Rumpf von `POST
/api/tenancies/:id/rent-increases` trägt `equipmentIds`; der Server liest die Ausstattung des Objekts, prüft (gibt es,
diese Wohnung oder das Haus, am Tag vorhanden) und friert in `basis.letter.equipment` je Punkt `{ group, label, text,
byTenant? }` ein, den Text, wie er gedruckt wird. Ein Nachdruck liest nur das. Zu- und Abschläge bleiben
`request.features` (Rechnung unverändert, server/src/rentIncrease.ts unberührt): Ein angehakter Punkt der
Ausstattung bietet „Zu- oder Abschlag eintragen“ und legt ein Merkmal mit seiner Bezeichnung an. Keine Wahl: kein
Feld, das Schreiben wie vorher (Wächter rentIncreaseFrozen.json bleibt unverändert grün).

**E4 Vom Mieter Eingebautes** (Eigentum „Vom Mieter eingebaut“, nicht erstattet, ohne Mietverhältnis oder von
diesem; dieselbe Regel wie `tenantFixtureFeatures`, Einbauten eines Vormieters gelten nicht als solche): wählbar,
gedruckt im einen Satz „Außer Betracht bleibt, was Sie auf eigene Kosten geschaffen haben: …“, in der Herleitung,
wenn es eine gibt, sonst im Absatz der Ausstattung. Der bisherige Knopf „Vom Mieter Eingebautes als
Merkmal eintragen“ bleibt für die Rechnung. Ein Energieausweis ist nie vom Mieter. Kein „Zu- oder Abschlag“-Knopf. Der Server lehnt das Anlegen ab, wenn ein Merkmal mit Zuschlag so
heißt wie solch ein Punkt (ein Abschlag bleibt möglich, etwa wenn der Ausgangswert eine Küche voraussetzt, die der
Mieter selbst gestellt hat) oder wie ein gewählter Punkt der Geräte (400 mit Satz); die Oberfläche zeigt
denselben Satz vorher (eine Funktion für beide Seiten).

**E5 Schreiben.** Nach dem Absatz des Begründungsmittels (und der Tabelle der Vergleichswohnungen), vor der
Herleitung (Punkte am Haus tragen `atHouse`; ohne sie heißt es nur „der Wohnung“): „Zur Ausstattung und Beschaffenheit der Wohnung und des Gebäudes gehören: A; B; Energieausweis (Verbrauchsausweis): Endenergieverbrauch 120
kWh/(m²·a), Energieeffizienzklasse D, Energieträger Gas.“ Dann „Außer Betracht bleibt …“, dann „Außerdem vorhanden, ohne
Einfluss auf die Vergleichsmiete: Rauchwarnmelder (3).“ Trenner „; “, weil Texte Kommas tragen. Nur Vergleichsmiete; bei der Indexmiete übergeht der Server `equipmentIds`.

**E6 Vergleichswohnungen „Aus Ihrem Bestand“** (Markus' Vergleich der Häuser): Der Vorschlag der Ausstattung je
Vergleichswohnung nennt am Ende den am Tag vorhandenen Energieausweis ihres Hauses (rentComparables.ts, nicht die
Rechnung).

**E7 Formular.** Bei der Art Energieausweis heißen „Eingebaut seit“ „Ausgestellt am“ und die Fragen „Angaben aus dem
Energieausweis“; Anzahl, Hersteller, Modell, Eigentum und Zustand entfallen.

**Bekanntes Risiko** (wie #801 E2 und `breakdown`): Eine ältere Fassung liest die Art als „Sonstiges“, verliert beim
Speichern dort die Angaben des Ausweises und druckt ein Schreiben mit `letter.equipment` ohne den Absatz.

## Nicht dabei (offen)

- Mehrere Häuser in einem Objekt: Ausstattung am Haus kennt keinen Eingang; jede Wohnung sieht alle Ausweise, die
  Bezeichnung unterscheidet sie („Energieausweis Haus A“). Der Vorschlag für Vergleichswohnungen nimmt dann den
  ersten. Wasserzähler sind Zähler, keine Ausstattung; Ablauf des Ausweises als Hinweis (die Unterlage „Energieausweis“ trägt schon „gültig bis“).

## Nach der Durchsicht

- „Erneuern“ eines Energieausweises übernimmt seine Werte nicht; ein Ausweis, ausgestellt mehr als zehn Jahre vor dem Tag,
  steht mit Vermerk zur Wahl (§ 79 Abs. 3 Satz 1 GModG). „Zu- oder Abschlag“ zum Ausweis heißt „Energetische Beschaffenheit“.
- Gewählte Punkte, die am Tag nicht vorhanden sind, nennt das Fenster und lässt sie herausnehmen, statt sie still zu
  entfernen; der Tag ist auf beiden Seiten der Erste des Monats.
- Eine eingefrorene Ausstattung anderer Gestalt gilt als fremde Grundlage (`rentIncreaseBasisProblem`).
- Im Vorschlag für Vergleichswohnungen trennt „; “, sobald ein Ausweis darin steht.
