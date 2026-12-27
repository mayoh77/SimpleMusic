# SimpleMusic

Eine App für alle, die gerade Gitarre oder Keyboard lernen. Man sucht ein Lied und bekommt es in der Fassung, die am leichtesten zu spielen ist.

- **Gitarre:** Text mit Akkorden, Griffbilder und Kapodaster-Vorschlag
- **Keyboard:** Noten mit dem Notennamen im Notenkopf, Akkorde als Tastenbilder, möglichst wenige schwarze Tasten
- **Eigene Lieder:** Import aus Fotos und Scans von Noten, Noten-PDF, MIDI, MusicXML, ChordPro und Text, auch per Einfügen aus der Zwischenablage
- **Online-Suche:** Liedtext von [LRCLIB](https://lrclib.net) und MIDI von [BitMidi](https://bitmidi.com) suchen und zu einem Lied zusammenführen
- **Abgleich:** eigene Lieder und Favoriten nach Google-Anmeldung auf allen Geräten sehen
- **Meine Akkorde und Favoriten:** zeigt nur Lieder, die man schon spielen kann

## Starten

`index.html` im Browser öffnen. Es gibt keinen Build und keine Installation. Lieder und Einstellungen bleiben im Browser gespeichert. Läuft die Seite als Claude-Artifact, liegen sie im Konto. Die Online-Suche ist dort nicht verfügbar.

## Aufbau

Alles steckt in `index.html`, aufgeteilt in Skripte mit eigener `id`:

| Skript | Aufgabe |
| --- | --- |
| `engine` | Akkorde lesen, transponieren und vereinfachen |
| `import` | MIDI, MusicXML, ChordPro und eingefügten Text einlesen |
| `glyphs` | Notenzeichen |
| `score` | Melodie lesen, leichte Tonart suchen, Noten und Tasten zeichnen |
| `pdf` | Noten-PDF lesen: Zeichen erkennen, Takte zusammensetzen, Wiederholungen ausschreiben |
| `scan` | Ergebnis der Bilderkennung (Fotos, gescannte PDFs) für das Skript `pdf` aufbereiten |
| `online` | Text und MIDI suchen, Silben auf die Melodie legen |
| `sync` | Stände zweier Geräte zusammenführen, Kennung für den Google-Abgleich |
| `songs` | Lieder und Melodien |

Das letzte Skript ohne `id` enthält die Oberfläche.

`vendor/pdf.js` ist [pdf.js](https://mozilla.github.io/pdf.js/) 4.10.38 von Mozilla, zu einer Datei gebündelt. Die App lädt es erst, wenn jemand ein PDF importiert. Neu bauen lässt es sich mit `vendor/build.sh`.

## Abgleich über Google Drive

Die App hat keinen Server. Nach der Anmeldung legt sie die eigenen Lieder als `simplemusic.json` in den versteckten App-Ordner im Google Drive der angemeldeten Person (Berechtigung `drive.appdata`). Andere Dateien im Drive sieht sie nicht. Je Lied gilt die jüngste Fassung oder Löschung, beim ersten Abgleich eines Geräts bleibt alles von beiden Seiten erhalten.

Google gibt einer Seite ohne Server nur für etwa eine Stunde Zugriff. In dieser Zeit gleicht die App von selbst ab, danach reicht ein Tipp auf „Jetzt abgleichen“.

Nötig ist eine OAuth-Client-ID vom Typ „Webanwendung“ mit eingeschalteter Google Drive API und der Adresse der Seite als autorisierter JavaScript-Quelle. Die Anmeldung läuft in einem Fenster. Blockiert der Browser es, wechselt die ganze Seite zu Google und zurück; dafür muss die volle Adresse (`https://mayoh77.github.io/SimpleMusic/`) als autorisierte Weiterleitungs-URI eingetragen sein. Sie steht als `GOOGLE_ID` im Skript `sync` und ist nicht geheim. Einen Clientschlüssel braucht die App nicht, er gehört auch nicht ins Repository. Ist `GOOGLE_ID` leer, ist der Abgleich ausgeblendet.

## Noten-PDF

Der Import liest PDFs, die ein Notenprogramm erzeugt hat (geprüft mit MuseScore, LilyPond und Verovio). Er erkennt Notenzeichen an ihrer Form, nicht an der Schriftart. Alles läuft im Browser, das PDF wird nirgendwohin geschickt. Seiten ohne Notenzeichen gelten als Scan und gehen an die Bilderkennung. Tabulaturen werden übergangen. In der Fassung als Claude-Artifact fehlt `vendor/pdf.js`, dort ist der PDF-Import nicht verfügbar.

## Fotos und Scans

Fotos (eine Seite pro Bild, mehrere zusammen auswählen) und gescannte PDFs liest [homr](https://github.com/liebharc/homr) 1.0.0, Text und Akkorde liest PP-OCRv6. Beides läuft im Browser in eigenen Workern (`vendor/noten/worker.js`), die Bilder werden nirgendwohin geschickt. Beim ersten Mal lädt die App nach Rückfrage rund 190 MB von derselben Seite und behält die Modelle im Browser-Cache. Eine volle Seite braucht am Rechner etwa 45 Sekunden, auf dem Handy länger.

Gemessen an sechs freien Liedern, je einmal sauber und einmal als nachgestelltes Foto (schräg, gewölbt, Schatten, unscharf): alle 608 Töne, 98 % der Silben und 98 % der Akkorde am richtigen Platz. Echte Handyfotos sind noch nicht vermessen. Handgeschriebene Noten gehen kaum. Die Seite muss über `http(s)` laufen, bei `file://` und als Claude-Artifact geht es nicht.

| Datei in `vendor/noten/` | Inhalt |
| --- | --- |
| `worker.js`, `rechner.js` | Ablauf und Rechenhelfer für die Modelle |
| `noten.py`, `onnxruntime.py` | Seite geraderichten, homr aufrufen, Text und Zeichen lesen; Brücke zu den Modellen |
| `homr.zip` | homr, für den Browser angepasst, samt den beiden Dateien darüber. Nach jeder Änderung neu bauen: `python build.py <Ordner des PyPI-Pakets homr> homr.zip` |
| `laufzeit/` | [Pyodide](https://pyodide.org) 314.0.8 mit numpy, OpenCV und Pillow, [onnxruntime-web](https://www.npmjs.com/package/onnxruntime-web) 1.31.1 |
| `modelle/` | Modelle von homr und PP-OCRv6 (small) |
| `zeichen.txt` | Zeichentabelle von PP-OCRv6 |

## Testen

```
node test/songs.cjs
node test/merge.cjs
node test/pdf.cjs
node test/scan.cjs
node test/sync.cjs
```

`songs` prüft bei allen Liedern Taktlängen, Silben und Akkorde. `merge` misst, wie gut Text und Melodie wieder zusammenfinden. `pdf` liest gesetzte Noten freier Lieder und vergleicht sie mit den Melodien der App. `scan` setzt gespeicherte Ergebnisse der Bilderkennung zu Liedern zusammen; die Erkennung selbst läuft nur im Browser. `sync` prüft, dass beim Zusammenführen zweier Geräte kein Lied verloren geht.

## Lieder und Lizenzen

Enthalten sind 30 gemeinfreie Lieder. Akkorde und Melodien sind zum Teil aus dem Gedächtnis notiert und noch nicht alle am Instrument geprüft. Importierte Lieder sind für den eigenen Gebrauch gedacht und gehören nicht in dieses Repository.

Die Notenzeichen stammen aus der Schrift Bravura von Steinberg, siehe `licenses/Bravura-OFL.txt`. Die Vergleichsraster im Skript `pdf` sind aus Bravura, Leland, Gonville, Petaluma, Finale Maestro und Gootville berechnet. pdf.js steht unter der Apache-Lizenz 2.0, siehe `licenses/pdfjs-Apache-2.0.txt`.

Die Bilderkennung enthält fremde Teile mit eigenen Lizenzen, alle Texte liegen in `licenses/`: homr (AGPL-3.0 mit Zusatzerlaubnis, Quelltext in `homr.zip`, Änderungen in `build.py`), die Modelle von homr (CC BY-SA 4.0, Urheber: Autoren von homr), PP-OCRv6 (Apache 2.0), Pyodide (MPL 2.0), Python (PSF), onnxruntime (MIT), numpy (BSD), OpenCV (Apache 2.0) und Pillow (MIT-CMU).
