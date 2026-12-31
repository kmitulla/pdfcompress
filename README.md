# PDF Presser

**Live (ohne Server-Funktionen):** https://kmitulla.github.io/pdfcompress/

PDFs, Fotos und Scans verkleinern, auf **DIN A4** bringen, per **Texterkennung**
durchsuchbar machen und an **Paperless** senden. Rendern, Komprimieren und OCR
laufen **im Browser** – Dateien verlassen das Gerät nur, wenn du sie selbst an
Paperless schickst.

![Screenshot](docs/screenshot.png)

<img src="docs/screenshot-editor.png" alt="Editor: Werkzeuge links, Eigenschaften rechts" width="49%"> <img src="docs/screenshot-mobile.png" alt="Am Handy" width="22%">

## Was die App kann

| Bereich | Funktion |
| --- | --- |
| **Hinzufügen** | PDFs, Fotos (JPG/PNG/HEIC/WebP) oder direkt **Foto aufnehmen** (Kamera-App des Handys), Ziehen & Ablegen, Einfügen aus der Zwischenablage, **Netzwerk-Scanner** (eSCL/AirScan, z. B. Epson ET-2720) |
| **Scan-Studio** | Fotos und Scans werden automatisch zugeschnitten: Flachbett-Scans mit **festem A4-Ausschnitt** (eingerichteter Bereich), Fotos mit Eckenerkennung + Perspektivkorrektur. Nachjustieren mit Lupe – wahlweise mit gesperrtem Seitenverhältnis (A4 oder fest) –, Drehen, weißer Radierer, Umsortieren |
| **Scannen über den Server** | Scan-Aufträge laufen auf dem Server: App schließen, Handy sperren – der Stapel scannt weiter, jede Seite ist sofort gesichert. Beim Öffnen wartet „Scan vom …“ zum Übernehmen. Auflösung und Farbmodus werden passend zum Gerät gewählt (kein „Scanner belegt“ mehr bei 150 dpi oder S/W) |
| **A4-Bereich einrichten** | Testscan direkt in den Einstellungen, A4-Rahmen (Seitenverhältnis gesperrt) auf die Papierkante ziehen, Ecken-Lupe, Feinschieben in 0,1–5 mm |
| **Scanner suchen** | AirScan/eSCL-Geräte im Netz finden und mit einem Tipp übernehmen |
| **Profile** | Verlustfrei · Leicht · Ausgewogen · Stark · Graustufen · Scan Farbe (16 Farben) · Scan S/W (1-Bit, CCITT G4) – pro Dokument, mit Feinabstimmung (dpi, JPEG-Qualität, Helligkeit, Kontrast, dunkle Flächen) und Ausnahmen pro Seite |
| **Vorschau & Simulation** | „Größen schätzen“ rechnet alle Profile durch (±3 % der echten Größe), die Vorschau zeigt Original, simuliertes Ergebnis und fertiges PDF Seite für Seite – mit **Dateigröße vorher → nachher und Prozent** |
| **DIN A4** | Jede Seite landet auf A4 (hoch/quer, nie verzerrt) – auch bei „Verlustfrei“ |
| **Texterkennung** | Tesseract (Deutsch/Englisch) legt einen unsichtbaren Textlayer an – zeilenweise auf einer Grundlinie, damit sich Text im PDF auch mit dem Finger sauber markieren lässt. Selbst gehostet erkennt der **Server** die Seiten (nativ, parallel – am Handy um ein Vielfaches schneller), sonst rechnet der Browser |
| **Weitergeben** | Herunterladen, **im Browser öffnen**, **Teilen** (System-Dialog), **an Paperless** (API oder consume-Ordner), Zielordner (Chrome/Edge) |
| **Paperless-Angaben** | Mit API vor dem Senden: Titel, Datum, Korrespondent, Dokumenttyp und Tags wählen – mit Vorschlägen aus dem Text (Datum, „Rechnung 2026-114 – …“) und **„Wie zuletzt“**. Abschaltbar („Vor jedem Senden fragen“) |
| **Leere Seiten** | Das Scan-Studio erkennt leere Rückseiten/Trennblätter und entfernt sie mit einem Tipp |
| **Aufteilen** | Einen Stapel in mehrere Dokumente teilen – an leeren Trennblättern, jede Seite einzeln oder frei; Seiten weglassen. Die Teile behalten Profil und Optionen |
| **Ordnung** | Suche (Name und Text im PDF) und Filter Offen/Fertig/Gesendet, Namensvorschlag für „Scan …“-Dokumente, Entfernen mit **Rückgängig** |
| **Ansehen** | Öffnet das PDF direkt in einem neuen Browser-Tab – mit eigenem Server unter einer echten Adresse samt Dateiname (`/api/docs/<id>/result/<Name>.pdf`) |
| **Bearbeiten** | Editor mit beschrifteten Werkzeugen, Eigenschaften daneben, Rückgängig. Schwärzen entfernt den Inhalt wirklich (Seite wird dafür zum Bild). Unterschrift zeichnen oder als Bild (transparente PNGs bleiben transparent), Stempel mit Vorschau & Vorlagen (Rahmen-Stempel bleiben durchsuchbar), Text, **Textmarker, der auf Wörter einrastet** (auch auf Scans), Stift, Abdecken, Schwärzen, Bilder, Seiten, Formulare |
| **Auf allen Geräten** | Selbst gehostet liegen alle Dokumente (Original, Ergebnis, Einstellungen je Dokument) auch auf dem Server: am iPhone scannen, am Laptop weitermachen. Offline wird lokal weitergearbeitet und später abgeglichen |
| **Sammelordner** | „Paperless Prepare“: Rohscans parken, sichten, als **ein** Dokument übernehmen, nach der Übergabe aufräumen |
| **Automatik** | Neue Dokumente sofort komprimieren und optional direkt an Paperless senden |

Die Oberfläche passt sich an: am Rechner Seitenleiste + Inspektor, am Handy
Tab-Leiste mit großem **+** und Blättern von unten. Hell/dunkel automatisch.

## Selbst hosten (Docker / Portainer / ZimaOS)

Mit dem mitgelieferten Server kommen Netzwerk-Scanner, Paperless, Sammelordner
und geräteübergreifende Einstellungen dazu. Das fertige Image liegt auf GitHub:
`ghcr.io/kmitulla/pdfcompress:latest` (amd64 + arm64).

```bash
docker compose up -d      # docker-compose.yml aus diesem Repository
```

**Schritt-für-Schritt (Portainer, Scanner, Paperless, Auto-Update):**
[`docs/portainer-nas-scanner-setup.md`](docs/portainer-nas-scanner-setup.md)

| Variable | Zweck |
| --- | --- |
| `SCANNER_HOST` | IP des Scanners, ggf. mit `https://` – leer = aus *(auch in der App einstellbar)* |
| `PAPERLESS_URL` + `PAPERLESS_TOKEN` | Upload direkt über die Paperless-API *(auch in der App einstellbar)* |
| `CONSUME_DIR` | consume-Ordner (Standard `/data/consume`) – auch Rückfall, wenn die API nicht erreichbar ist *(auch in der App einstellbar)* |
| `RAW_DIR` | Sammelordner (Standard `/data/raw`) – leer = aus |
| `DATA_DIR` | Profilspeicher (Einstellungen, Unterschriften, Server-Einstellungen, Scan-Aufträge **und alle Dokumente**) |
| `PORT` | Server-Port (Standard `8823`) |

### Einbetten (z. B. in „Digioffice“)

PDF Presser lässt sich in eine andere Oberfläche einbetten, ohne dass er dafür
anders betrieben wird: die umgebende Oberfläche leitet einen Unterpfad (z. B.
`/scan/`) per Reverse-Proxy an diesen Container weiter und zeigt
`/scan/?embed=1` in einem iframe. Eingebettet blendet die App ihre eigene
Seitenleiste und Tab-Leiste aus, übernimmt auf Wunsch Akzentfarbe und
Hell/Dunkel (`&accent=0a84ff&scheme=auto|light|dark`) und meldet ihren Stand
per `postMessage` (Anzahl Dokumente, Scanner, „an Paperless gesendet“). Details
zum Nachrichtenformat stehen in [`js/embed.js`](js/embed.js). Alle API-Aufrufe
sind relativ, die App läuft daher unter jedem Pfad. Ohne `?embed` ändert sich
nichts.

### Updates

Jeder Push auf `main` baut automatisch ein neues Image (`.github/workflows/docker.yml`)
und aktualisiert GitHub Pages. Der Watchtower-Dienst in der Compose holt neue
Images alle 5 Minuten selbst ab; die App im Browser erkennt die neue Version
über den Service Worker und lädt sich neu (nie mitten in der Arbeit).

## Entwicklung

```bash
npm install
npm start          # Server mit API: http://localhost:8823
npm test           # Playwright-Tests (Rechenkern, Oberfläche, Studio, Editor, Server, PWA)
```

| Baustein | Zweck |
| --- | --- |
| [pdf.js](https://mozilla.github.io/pdf.js/) | Seiten rendern |
| [pdf-lib](https://pdf-lib.js.org/) | PDFs bauen und bearbeiten |
| `js/ccitt-g4.js` | eigener CCITT-G4-Encoder (ITU-T T.6) |
| [tesseract.js](https://tesseract.projectnaptha.com/) | OCR als WebAssembly |

Alle Bibliotheken liegen in `vendor/` – keine CDN-Abhängigkeiten, die App läuft
als installierte PWA auch offline.
