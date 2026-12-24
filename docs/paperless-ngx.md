# Belege aus Paperless-ngx holen

Liegen deine Rechnungen in [Paperless-ngx](https://docs.paperless-ngx.com/), musst du sie nicht herunterladen und in
Mietfuchs noch einmal ablegen: Mietfuchs holt alle Dokumente mit einem Schlagwort deiner Wahl als Kopie in den Eingang.
Dort erfasst du sie wie jeden anderen Beleg. Ohne diese Verbindung ändert sich an Mietfuchs nichts.

## Einrichten

1. **Schlagwort anlegen.** Lege in Paperless-ngx ein Schlagwort an, etwa „Mietfuchs“, und gib es den Rechnungen, die in
   deine Abrechnung gehören. Soll Paperless-ngx Geholtes markieren, lege noch ein zweites an, etwa „übernommen“.
2. **Schlüssel kopieren.** Klicke in Paperless-ngx oben rechts auf deinen Benutzernamen und auf „Mein Profil“. Dort steht
   der API-Authentifizierungstoken. Ist das Feld leer, erzeugt ihn der Knopf mit dem Kreispfeil daneben.
3. **Verbinden.** Trage in Mietfuchs unter *Einstellungen*, Reiter „Daten & Sicherung“, Karte „Belege aus Paperless-ngx“
   die Adresse und den Schlüssel ein und klicke auf „Verbinden“. Die Adresse ist die, unter der du Paperless-ngx im Browser
   öffnest, etwa `http://192.168.1.20:8000`. Mietfuchs prüft beides sofort und speichert es erst, wenn es passt.
4. **Schlagwort wählen** und speichern. Mit dem Häkchen „Regelmäßig holen“ fragt Mietfuchs nach dem Start und dann jede
   Stunde von selbst nach, solange es läuft. Ohne das Häkchen holt es nur, wenn du es anklickst.

Danach steht im *Eingang* neben „Dateien ablegen …“ der Knopf „Aus Paperless-ngx holen“. In der Karte der Einstellungen
heißt er „Jetzt holen“; dort steht auch, was der letzte Lauf ergeben hat.

**Beim ersten Mal** warten oft Jahre an Belegen. Ab 20 Dokumenten fragt Mietfuchs deshalb vorher und nennt die Zahl. Sind
es zu viele, gib das Schlagwort in Paperless-ngx zuerst nur den Rechnungen des Jahres, das du abrechnen willst. Das Holen
läuft im Hintergrund und lässt sich in der Karte abbrechen; was schon da ist, bleibt, der Rest kommt beim nächsten Mal.

## Was Mietfuchs holt

- **PDF, Bilder und E-Rechnungen (XML)** im Original, mit denselben Prüfungen wie beim Hochladen. Aus anderen Dateien, etwa
  einem Word-Dokument, nimmt Mietfuchs die PDF-Fassung, die Paperless-ngx angelegt hat.
- **Nicht übernommen** werden Kontoauszüge der Bank (die gehören ins Mietkonto), Dateien über 25 MB und solche, die
  Programmcode enthalten können. Mietfuchs nennt sie mit dem Grund und versucht sie nicht jedes Mal neu.
- **Ausgewertet wird nichts von selbst**, auch nicht, wenn du eine KI eingerichtet hast. Das entscheidest du am Beleg.
- **Objekt:** Hast du ein Haus, gehört der Beleg gleich dazu. Bei mehreren liegt er ohne Objekt im Eingang, bis du ihn
  zuordnest.
- **Herkunft:** Am Beleg steht „Aus Paperless-ngx“, der Link öffnet das Dokument dort.

## Jeder Beleg nur einmal

Mietfuchs merkt sich, welche Dokumente es schon geholt hat, und vergleicht zusätzlich den Inhalt der Datei. Deshalb kommt ein
Dokument nicht doppelt, auch wenn du dieselbe Datei schon von Hand hochgeladen hast; an diesem Beleg steht dann „Auch in
Paperless-ngx“. Hast du einen geholten Beleg gelöscht, als „Ist keine Rechnung“ markiert oder in die Unterlagen gelegt, holt
Mietfuchs ihn ebenfalls nicht wieder, auch nicht nach einem Sprung zurück im Verlauf.

Brauchst du Gelöschtes doch wieder, klicke in der Karte auf „Gelöschte wieder holen …“.

Mietfuchs hat eine Kopie. Änderst du das Dokument später in Paperless-ngx oder lädst dort eine neue Fassung hoch, bleibt der
Beleg in Mietfuchs, wie er ist. Umgekehrt löscht Mietfuchs dort nichts und ändert höchstens das Schlagwort im nächsten Absatz.

**Geholtes markieren:** Wählst du in der Karte ein Schlagwort dafür, fügt Mietfuchs es allen Dokumenten hinzu, die es geholt
oder schon gehabt hat. Die übrigen Schlagworte bleiben. Der Benutzer, dem der Schlüssel gehört, muss die Dokumente dafür
ändern dürfen; sonst genügt das Recht, sie anzusehen.

## Wenn es nicht klappt

Fällt Paperless-ngx aus, läuft Mietfuchs ganz normal weiter. Der Grund steht in der Karte, und beim nächsten Holen geht es
dort weiter, wo es aufgehört hat.

| Meldung | Was hilft |
| --- | --- |
| Paperless-ngx ist nicht erreichbar | Läuft es? Stimmt die Adresse samt Port? Läuft Mietfuchs in [Docker](docker.md), ist `localhost` der Container selbst: Nimm die Adresse des Rechners im Heimnetz oder den Namen des Containers, wenn beide im selben Docker-Netz sind. |
| Der Schlüssel wird nicht angenommen | Kopiere ihn unter „Mein Profil“ noch einmal. Wird dort ein neuer erzeugt, gilt der alte nicht mehr. |
| Mietfuchs vertraut dem Zertifikat nicht | Das Zertifikat ist selbst ausgestellt. Im Heimnetz geht meist auch die Adresse mit `http://`. |
| Paperless-ngx leitet weiter | Trage die Adresse ein, die nach dem Öffnen im Browser oben steht. Mietfuchs folgt Weiterleitungen nicht, damit der Schlüssel nie bei einem anderen Rechner landet. |

## Wo der Schlüssel liegt

Adresse und Schlüssel stehen in `secrets.json` im Datenordner, nicht in der Datenbank. Sie gehen in kein Backup ein, und
Mietfuchs zeigt vom Schlüssel nur die letzten Zeichen. Nach dem Umzug auf einen anderen Rechner über ein Backup verbindest du
Paperless-ngx dort neu; was schon geholt wurde, weiß Mietfuchs dann trotzdem noch. Zu einer anderen Adresse gehört immer ein
neu eingetragener Schlüssel. „Verbindung trennen …“ löscht beides, die geholten Belege bleiben.

Wer den Schlüssel hat, kommt an alles, was sein Benutzer in Paperless-ngx sieht. Lege dort am besten einen eigenen Benutzer
für Mietfuchs an, der nur die nötigen Dokumente sehen darf. Liegt Paperless-ngx im Internet, nimm eine Adresse mit
`https://`.
