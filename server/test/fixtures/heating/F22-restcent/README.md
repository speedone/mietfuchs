# F22 Eigene Heizkostenabrechnung, die nicht glatt aufgeht

Handrechnung (#1340). Drei Wohnungen: A 50 m², B 60 m², C 70 m², zusammen 180 m², alle ganzjährig vermietet. Gasheizung
ohne Warmwasser, Kalenderjahr 2025, 70 % nach Verbrauch. Jede Wohnung verbraucht 1.000 kWh. Eine Position: Erdgas
1.000,00 € (nur Heizung).

## Herleitung

**Grundkosten** 30 % = 300,00 € nach Fläche (50 : 60 : 70): A 83,3333 €, B 100,00 €, C 116,6667 €.
**Verbrauchskosten** 70 % = 700,00 € nach kWh (je ein Drittel): je 233,3333 €.

Genau: A 316,6667 €, B 333,3333 €, C 350,00 €. Die Verordnung sagt zur Rundung nichts; Mietfuchs rundet jede Position
einmal über alle Empfänger (docs/entwicklung/verteilung.md, „Eine Rundungsregel“): abgerundet 316,66 + 333,33 + 350,00
= 999,99 €, der Restcent geht an den größten Rest (A, 0,67 Cent).

| | genau | gerundet |
|---|---|---|
| A | 316,6667 € | **316,67 €** |
| B | 333,3333 € | **333,33 €** |
| C | 350,0000 € | **350,00 €** |

Der Fall hält fest, dass die Beträge zusammen genau 1.000,00 € ergeben und wer den Restcent bekommt.
