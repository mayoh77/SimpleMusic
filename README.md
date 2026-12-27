# SimpleMusic

Eine App für alle, die gerade Gitarre oder Keyboard lernen. Man sucht ein Lied und bekommt es in der Fassung, die am leichtesten zu spielen ist.

- **Gitarre:** Text mit Akkorden, Griffbilder und Kapodaster-Vorschlag
- **Keyboard:** Noten mit dem Notennamen im Notenkopf, Akkorde als Tastenbilder, möglichst wenige schwarze Tasten
- **Eigene Lieder:** Import aus Noten-PDF, MIDI, MusicXML, ChordPro und Text, auch per Einfügen aus der Zwischenablage
- **Online-Suche:** Liedtext von [LRCLIB](https://lrclib.net) und MIDI von [BitMidi](https://bitmidi.com) suchen und zu einem Lied zusammenführen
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
| `online` | Text und MIDI suchen, Silben auf die Melodie legen |
| `songs` | Lieder und Melodien |

Das letzte Skript ohne `id` enthält die Oberfläche.

`vendor/pdf.js` ist [pdf.js](https://mozilla.github.io/pdf.js/) 4.10.38 von Mozilla, zu einer Datei gebündelt. Die App lädt es erst, wenn jemand ein PDF importiert. Neu bauen lässt es sich mit `vendor/build.sh`.

## Noten-PDF

Der Import liest PDFs, die ein Notenprogramm erzeugt hat (geprüft mit MuseScore, LilyPond und Verovio). Er erkennt Notenzeichen an ihrer Form, nicht an der Schriftart. Alles läuft im Browser, das PDF wird nirgendwohin geschickt. Scans und Fotos gehen nicht, Tabulaturen werden übergangen. In der Fassung als Claude-Artifact fehlt `vendor/pdf.js`, dort ist der PDF-Import nicht verfügbar.

## Testen

```
node test/songs.cjs
node test/merge.cjs
node test/pdf.cjs
```

`songs` prüft bei allen Liedern Taktlängen, Silben und Akkorde. `merge` misst, wie gut Text und Melodie wieder zusammenfinden. `pdf` liest gesetzte Noten freier Lieder und vergleicht sie mit den Melodien der App.

## Lieder und Lizenzen

Enthalten sind 30 gemeinfreie Lieder. Akkorde und Melodien sind zum Teil aus dem Gedächtnis notiert und noch nicht alle am Instrument geprüft. Importierte Lieder sind für den eigenen Gebrauch gedacht und gehören nicht in dieses Repository.

Die Notenzeichen stammen aus der Schrift Bravura von Steinberg, siehe `licenses/Bravura-OFL.txt`. Die Vergleichsraster im Skript `pdf` sind aus Bravura, Leland, Gonville, Petaluma, Finale Maestro und Gootville berechnet. pdf.js steht unter der Apache-Lizenz 2.0, siehe `licenses/pdfjs-Apache-2.0.txt`.
