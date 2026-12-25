# F20 CO₂-Kosten nach dem Stufenmodell in der eigenen Heizkostenabrechnung

Handrechnung nach Verordnung und Gesetz, nicht aus dem Code (#1340). Zwei Wohnungen: A 180 m², B 120 m², zusammen
300 m², beide ganzjährig vermietet. Gasheizung ohne Warmwasser, Kalenderjahr 2025, 50 % nach Verbrauch.

| Zähler | 31.12.2024 | 31.12.2025 | Verbrauch |
|---|---|---|---|
| Wärme A | 0 | 5.000 | 5.000 kWh |
| Wärme B | 0 | 15.000 | 15.000 kWh |

Eine Position: Erdgas 5.000,00 € (nur Heizung), Rechnung über 45.000 kWh mit 9.000 kg CO₂ und 600,00 € CO₂-Kosten.

## Herleitung

**Heizkosten** (§ 7 Abs. 1 HeizkostenV): Grundkosten 2.500,00 € nach Fläche (180 : 120): A 1.500,00 €, B 1.000,00 €.
Verbrauchskosten 2.500,00 € nach kWh (5.000 : 15.000): A 625,00 €, B 1.875,00 €. A 2.125,00 € (42,5 %), B 2.875,00 €
(57,5 %).

**Stufe** (§ 5 Abs. 1 und 2 CO2KostAufG mit Anlage, Wortlaut nachgelesen am 25.12.2026): 9.000 kg / 300 m² = 30,0 kg CO₂
je m² und Jahr, Stufe 27 bis unter 32: Vermieter 40 %, Mieter 60 %. Anteil des Vermieters 600,00 € × 40 % = 240,00 €.

**Je Mieter** (§ 7 Abs. 1: Der Vermieter zieht seinen Anteil ab und verteilt den Anteil der Mieter nach den §§ 6 bis 10
HeizkostenV, also wie die Heizkosten selbst; § 7 Abs. 3: Die Abrechnung weist es aus): A 240,00 € × 42,5 % = 102,00 €,
B 240,00 € × 57,5 % = 138,00 €.

| | Heizkosten | Abzug CO₂ | zu tragen |
|---|---|---|---|
| A | 2.125,00 € | −102,00 € | **2.023,00 €** |
| B | 2.875,00 € | −138,00 € | **2.737,00 €** |
| Vermieter | | | **240,00 €** |
