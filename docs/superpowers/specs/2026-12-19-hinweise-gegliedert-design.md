# Hinweise der Berechnung an der Quelle gliedern (#1014)

Rest aus #765 (Punkt 10). Heute trägt ein Hinweis der Berechnung (`Notice`, shared/types.ts) nur `title` und `text`; die
Oberfläche zerlegt `text` in Sätze und rät mit `isCitationSentence` (client/src/noticeText.ts), welcher Satz eine reine
Begründung ist und unter „Mehr dazu“ darf. Ziel: calc.ts sagt es selbst.

## Datenmodell

`Notice` bekommt drei optionale Felder, `text` bleibt:

```ts
finding?: string  // Befund: was Mietfuchs gefunden hat
todo?: string     // was zu tun ist, fehlt, wenn nichts zu tun ist
reason?: string   // Begründung mit Fundstellen, fehlt, wenn es keine gibt
```

- **`text` bleibt wortgleich der heutige Text**, in der heutigen Reihenfolge. Alles, was ihn liest, bleibt unberührt:
  `warnings` (calc-notices.test.ts verlangt `warnings == notices.map(text)`), das Cockpit, die CSV, das Zusammenfassen je
  Mieter (noticeGroups.ts), die Golden-Tests, law-wording.test.ts.
- Die drei Teile sind **dieselben Sätze**, nur aufgeteilt: Jeder Satz von `text` steht in genau einem Teil, kein Wort
  kommt dazu. Die Teile lesen sich in der Reihenfolge Befund, zu tun, Begründung; innerhalb eines Teils bleibt die
  Reihenfolge des Texts.
- Optional, weil eingefrorene Abrechnungen von vor #1014 sie nicht tragen. Fehlt `finding`, zeigt die Oberfläche den
  Hinweis wie heute (`splitNoticeText`), Wort für Wort und Satz für Satz unverändert.

## An der Quelle: Marken im Text

Die rund 280 Stellen in calc.ts bauen ihren Text als Template-Literal, oft mit bedingten Sätzen darin. Damit `text` sicher
wortgleich bleibt, bleibt der Text an seiner Stelle und bekommt nur **Marken an Satzanfängen**:

```ts
warn('tv-signal.ended', `„${item.description}“: Die Gebühren … nicht mehr umlagefähig. ${TODO}Umlegen dürfen Sie …; buchen Sie … ${REASON}Nach § 2 …`)
```

`FINDING`, `TODO`, `REASON` sind Zeichen aus dem privaten Bereich von Unicode (U+E000 bis U+E002). Ein Abschnitt gehört
zum Teil der Marke davor, der Anfang zum Befund. `makeNotice` zerlegt: `text` = alle Abschnitte ohne Marken (also der
bisherige Text), jeder Teil = seine Abschnitte, getrimmt und mit einem Leerzeichen verbunden. Ohne Marke ist alles
Befund. Marken wirken auch in bedingten Teilen (`${cond ? ` ${REASON}Satz.` : ''}`).

Regeln für die Aufteilung (mechanisch, gleich für alle Codes):

1. Eine Marke steht nur an einem Satzanfang. Ein Satz wird nie zerteilt, auch nicht für eine Fundstelle in Klammern
   mittendrin; ein Satz, der einen Befund mit Norm nennt („… ist nicht umlagefähig (§ 2 BetrKV).“), bleibt Befund.
2. **Befund**: was im Bestand gefunden wurde und was daraus für Geld oder Abrechnung folgt (Beträge, Kürzungen,
   Fristen, Folgen). **Zu tun**: Sätze, die etwas vom Vermieter verlangen („Tragen Sie …“, „Bitte …“, „Prüfen Sie …“).
   **Begründung**: warum das so ist, mit Normen, Urteilen, Drucksachen, Rechtsprechung, und Erläuterungen, die nichts
   verlangen und keine Zahl tragen.
3. Ein Teil muss für sich lesbar sein: Ein Satz in Befund oder zu tun, der auf einen Satz der Begründung zurückverweist
   („Deshalb …“, „Das …“), zieht diesen mit in seinen Teil. Die Begründung darf auf Befund und zu tun verweisen (sie steht
   dahinter).
4. Jeder Hinweis hat einen nicht leeren Befund.

## Wächter

- `noticePartsProblems(marked)` (shared/noticeParts.ts): Befund leer; ein Satz in Befund oder zu tun, den die bisherige
  Regel `isCitationSentence` einklappen würde (reine Fundstellensätze, Urteile, Drucksachen ohne Folge), außer der
  nächste Satz desselben Teils verweist auf ihn zurück (dieselbe Ausnahme wie in `splitNoticeText`, sonst widerspräche
  Regel 3 dem Wächter; ein Fundstellensatz mit Aufforderung darf in „zu tun“ stehen); eine Aufforderung (`isAction`,
  auch groß nach Doppelpunkt) im Befund; in der Begründung ein Satz, den die bisherige Regel offen gezeigt hätte (nicht
  `isCitationSentence`: Betrag, Prozent, Datum, Kürzung, Folge für Geld oder Pflichten) oder der eine Aufforderung trägt,
  auch mitten im Satz („; diesen Teil erfassen Sie …“), so wird nichts eingeklappt, was vorher offen stand (Durchsicht);
  ein Satz in „zu tun“, der sich nicht an den Vermieter richtet, nicht anschließt und nichts empfiehlt; ein Abschnitt in Befund oder „zu tun“, der
  mit einem Rückverweis auf eine Begründung direkt davor beginnt; eine Marke, die
  nicht an einem Satzanfang steht; Sätze der Teile ≠ Sätze von `text`. **Unter `node --test` (`NODE_TEST_CONTEXT`) wirft
  `makeNotice` bei einem Problem**: So prüft jeder der rund 500 Servertests jeden Hinweis, den er erzeugt, und nicht nur
  eine Auswahl. Im Betrieb wirft nichts.
- `hinweise-gegliedert.test.ts`: die Zerlegung (Marken, Wortgleichheit), der Wächter selbst mit roten Beispielen, dass
  er unter Test scharf ist, und über die Golden-Bestände, dass kein Ergebnis eine Marke enthält.
- Dafür zieht `noticeText.ts` von client/src nach shared/ (beide Seiten brauchen `sentences` und `isCitationSentence`).

## Oberfläche

- `CalcNotice`: mit `finding` sichtbar Befund, dann zu tun; „Mehr dazu“ = Begründung. Ein Fehler (`error`) steht wie
  heute ganz offen (#236), dann Befund, zu tun, Begründung hintereinander. Ohne `finding` wie heute.
- `CalcNoticeGroup` (gleiche Hinweise je Mieter): Die Gruppe bildet sich weiter über `text`. Vom gemeinsamen Text kommt
  ein Satz unter „Mehr dazu“, wenn er in der `reason` des Hinweises steht (nachgeschlagen, nicht geraten); ohne `finding`
  wie heute.
- `isQuietHint` (stille Hinweise): mit `finding` still, wenn es kein `todo` gibt und kein Satz Betrag, Prozent, Datum
  oder Kürzung trägt; ohne `finding` wie heute.
- `TextNotice` (fertige Texte der Seiten, etwa Steuer) bleibt bei `splitNoticeText`.

## Druck und eingefrorene Stände

- Gedruckt wird die Seite Abrechnung mit „Mehr dazu“ immer aufgeklappt. Mit Teilen steht die Begründung am Ende des
  Hinweises statt dort, wo `isCitationSentence` sie heraussuchte; das ist gewollt (der Wortlaut bleibt, nur die Folge
  der Sätze ändert sich wie heute schon zwischen sichtbar und „Mehr dazu“). Das gedruckte Anschreiben und die
  Abrechnung je Mieter tragen keine Hinweise und bleiben unverändert.
- Eingefrorene Stände speichern ihre Hinweise ganz (StoredSettlement). Neue Stände tragen die Teile, alte nicht.
  `FrozenExtract` nimmt die Felder **nicht** auf: Hinweistexte sind dort ausdrücklich reine Anzeige (frozenStand.ts,
  „Bewusst nicht darin“), kein Leser des Servers rechnet mit ihnen. Abgesichert über die Nachdruck-Fixtures
  (Abrechnung.nachdruck.test.tsx) decken nur die Abrechnungen je Mieter, nicht die Hinweise; deshalb prüft ein eigener
  Test, dass `CalcNotice` und `CalcNoticeGroup` ohne `finding` genau wie `splitNoticeText` zeigen.
- **Nie einen markierten Text mit `notice.text` vergleichen** (etwa beim Entdoppeln von `law.value-overridden`): erst
  die Marken abziehen (`stripMarks`).

## Umfang

calc.ts ganz (alle Codes von `noticeKinds`, auch die Hilfsfunktionen, die Texte bauen). Im zweiten Schritt die übrigen
Quellen: invoice.ts (`vat.*`, Wächter über `checkedParts`; `vat.invoice-correction-due` nimmt seine Sperren, jede ganz
und in ihrer Folge, als „zu tun“, statt Marken über die Grenze zweier Hinweise zu setzen) und die Hinweise, die die Seite
Abrechnung selbst baut (`page.*`, client/src/pageNotices.ts; die Kernfunktionen ziehen dafür nach
shared/noticeParts.ts, der Wächter wirft unter vitest). Neu im Wächter: In „zu tun“ zählt auch ein Weg für den Fall,
dass der Vermieter etwas will („Soll Ihr Wortlaut …: Text … anpassen“), und die Anrede mit „Ihr“ mitten im Satz (der
Satz zur Steuerberatung schließt so den Schritt ab, statt als Befund vor „Dafür muss …“ zu rücken). closeQuestion.ts baut keine Texte; seine
Rückfrage zeigt die Hinweise der Berechnung mit ihren Teilen ganz offen (`OpenNotice`), ebenso „Rechnung noch nicht
ausgestellt“. Die Vorschau zeigt die Hinweise der Seite über `CalcNotice` wie „Zu prüfen“.
