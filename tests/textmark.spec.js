// 2.5: Text im PDF sauber markieren (Textebene), Textmarker im Editor,
// Direktansicht im Browser.
import { test, expect, devices } from '@playwright/test';
import { ready, docResult, openedUrl } from './helpers.js';

test.describe.configure({ mode: 'serial' });

const BASE = 'http://localhost:8823';
const LINES = [
  'wir bedanken uns für Ihren Auftrag und erlauben uns',
  'gyp qualmend un nun mumm aus neuen summen erneuern',
  'Angaben prüfen insbesondere Zählernummer und gegebenenfalls',
  'dann zahlen wenn kein Verbrauch vorliegt',
];

/** Gescannte Seite (nur Bild) mit bekannten Zeilen als Dokument anlegen. */
const addScan = (page, { skew = 0 } = {}) => page.evaluate(async ({ lines, skew }) => {
  const c = document.createElement('canvas'); c.width = 1654; c.height = 2339;   // A4, 200 dpi
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.rotate((skew * Math.PI) / 180);
  x.fillStyle = '#111'; x.font = '400 34px Arial';
  lines.forEach((t, i) => x.fillText(t, 170, 400 + i * 44));
  const jpg = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92))).arrayBuffer());
  const { PDFDocument } = window.PDFLib;
  const d = await PDFDocument.create();
  d.addPage([595.28, 841.89]).drawImage(await d.embedJpg(jpg), { x: 0, y: 0, width: 595.28, height: 841.89 });
  await window.__pdfpresser.addPdfDoc(new Uint8Array(await d.save()), 'Brief', { kind: 'scan' });
}, { lines: LINES, skew });

const compress = async (page) => {
  await page.click('.doc [data-act="compress"]');
  await page.waitForFunction(() => window.__pdfpresser.state.docs[0].status === 'done', null, { timeout: 120000 });
};

const textItems = (page) => page.evaluate(async () => {
  const pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
  const doc = await pdfjs.getDocument({ data: window.__pdfpresser.state.docs[0].result.slice() }).promise;
  const { items } = await (await doc.getPage(1)).getTextContent();
  await doc.destroy();
  return items.filter((i) => i.str.trim()).map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], size: Math.hypot(i.transform[2], i.transform[3]), w: i.width }));
});

test('Zeilen: gemeinsame Grundlinie und Größe trotz springender Wortkästen; Auswahl bleibt in der Zeile', async ({ page }) => {
  await ready(page);
  const r = await page.evaluate(async () => {
    const t = await import('./js/textlayer.js');
    // Tinte bei 100 px Schrift, Grundlinie 200 bzw. 320: „un“ flach, „gyp“ tief, „Hb“ hoch
    const w = (text, x0, x1, top, bottom, line) => ({ text, line, bbox: { x0, x1, y0: top, y1: bottom } });
    const lines = t.layoutLines([
      w('un', 0, 100, 148, 200, 1), w('gyp', 130, 280, 148, 221, 1), w('Hb', 310, 430, 128, 200, 1), w('|', 440, 446, 90, 330, 1),
      w('Zeile', 0, 220, 248, 320, 2), w('zwei', 250, 430, 248, 320, 2),
    ]);
    const sel = (a, b) => t.selectText(lines, t.lineAt(lines, a, 10), a, b).text;
    return {
      n: lines.length,
      size: lines.map((l) => Math.round(l.size)),
      base: lines.map((l) => Math.round(t.baseAt(l, 200))),
      words: lines[0].words.map((x) => x.text),
      wobble: sel({ x: 10, y: 180 }, { x: 400, y: 232 }),        // Finger rutscht unter die Zeile
      wobbleUp: sel({ x: 10, y: 300 }, { x: 200, y: 215 }),
      next: sel({ x: 320, y: 180 }, { x: 100, y: 300 }),          // wirklich in Zeile 2
      back: sel({ x: 100, y: 300 }, { x: 320, y: 180 }),          // rückwärts dasselbe
      tap: sel({ x: 200, y: 180 }, { x: 200, y: 180 }),
      off: t.lineAt(lines, { x: 200, y: 700 }, 20),
    };
  });
  expect(r.n).toBe(2);
  for (const s of r.size) expect(Math.abs(s - 100)).toBeLessThan(4);
  expect(Math.abs(r.base[0] - 200)).toBeLessThan(3);
  expect(Math.abs(r.base[1] - 320)).toBeLessThan(3);
  expect(r.words).toEqual(['un', 'gyp', 'Hb']);   // Tabellenstrich fliegt raus
  expect(r.wobble).toBe('un gyp Hb');
  expect(r.wobbleUp).toBe('Zeile');
  expect(r.next).toBe('Hb\nZeile');
  expect(r.back).toBe('Hb\nZeile');
  expect(r.tap).toBe('gyp');
  expect(r.off).toBe(-1);
});

for (const skew of [0, 0.6]) {
  test(`Textebene nach der Texterkennung: jede Zeile durchgehend (${skew ? 'schiefer' : 'gerader'} Scan)`, async ({ page }) => {
    await ready(page);
    await addScan(page, { skew });
    await compress(page);
    const items = await textItems(page);
    const text = items.map((i) => i.s).join(' ').replace(/\s+/g, ' ');
    for (const l of LINES) expect(text).toContain(l);
    // Wörter einer Zeile: gleiche Schriftgröße, Grundlinie auf einer Geraden
    const row = items.filter((i) => LINES[1].includes(i.s.trim()));
    const sizes = items.map((i) => i.size);
    expect(Math.max(...sizes) / Math.min(...sizes)).toBeLessThan(1.12);
    const slope = -Math.tan((skew * Math.PI) / 180);
    const base = row.map((i) => i.y - slope * i.x);
    expect(Math.max(...base) - Math.min(...base)).toBeLessThan(1);
    // Schriftgröße passt zur echten (34 px bei 200 dpi = 12,2 pt) und nie höher als der Zeilenabstand
    expect(Math.max(...sizes)).toBeLessThan(15.84);
    expect(Math.min(...sizes)).toBeGreaterThan(10.5);
  });
}

test('Ältere Ergebnisse: Textebene erneuern, ohne noch einmal an Paperless zu senden', async ({ page }) => {
  await ready(page, { autoPaperless: false });
  await addScan(page);
  await compress(page);
  await expect(page.locator('.text-renew')).toHaveCount(0);
  await page.evaluate(() => {
    const p = window.__pdfpresser;
    const d = p.state.docs[0];
    d.resultSig = d.resultSig.replace(/\|t\d+$/, '');   // Stand vor 2.5
    d.sent = true;
    p.settings.autoPaperless = true;
  });
  let sends = 0;
  await page.route('**/api/save*', (route) => { sends++; return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
  await page.evaluate(() => { const p = window.__pdfpresser; p.selectDoc(p.state.docs[0]); });   // Ansicht auffrischen
  await expect(page.locator('.text-renew')).toBeVisible();
  await expect(page.locator('.chip-warn')).toHaveCount(0);   // gilt nicht als veraltet
  await page.click('.text-renew [data-act="renewText"]');
  await page.waitForFunction(() => { const d = window.__pdfpresser.state.docs[0]; return d.status === 'done' && /\|t\d+$/.test(d.resultSig); }, null, { timeout: 120000 });
  await expect(page.locator('.text-renew')).toHaveCount(0);
  expect(await page.evaluate(() => window.__pdfpresser.state.docs[0].sent)).toBe(true);
  expect(sends).toBe(0);
});

test('Ansehen: Knopf an der Karte und in der Vorschau, echte Adresse, Umlaute, Teilabruf', async ({ page, request }) => {
  await ready(page);
  await addScan(page);
  await page.evaluate(() => { const d = window.__pdfpresser.state.docs[0]; d.name = 'Müll & Gebühr #1 (50%)'; });
  await page.waitForFunction(() => window.__pdfpresser.state.docs[0].synced, null, { timeout: 20000 });
  // Noch nicht komprimiert → Original
  const url = await openedUrl(page, '.doc [data-act="open"]');
  expect(url).toContain('/original/');
  const res = await request.get(url);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('application/pdf');
  expect(res.headers()['content-disposition']).toMatch(/^inline;/);
  expect(decodeURIComponent(res.headers()['content-disposition'].split("UTF-8''")[1])).toBe('Müll & Gebühr #1 (50%) (Original).pdf');
  const full = await res.body();
  const part = await request.get(url, { headers: { Range: 'bytes=0-4' } });
  expect(part.status()).toBe(206);
  expect((await part.body()).toString()).toBe('%PDF-');
  expect(part.headers()['content-range']).toBe(`bytes 0-4/${full.length}`);
  const tail = await request.get(url, { headers: { Range: 'bytes=-6' } });
  expect((await tail.body()).equals(full.subarray(-6))).toBe(true);
  expect((await request.get(url, { headers: { Range: `bytes=${full.length}-` } })).status()).toBe(416);
  expect((await request.head(url)).headers()['content-length']).toBe(String(full.length));
  expect((await request.get(`${BASE}/api/docs/gibtsnicht/result/x.pdf`)).status()).toBe(404);
  // Fertig → Ergebnis, auch aus der Vorschau heraus
  await compress(page);
  await page.waitForFunction(() => { const d = window.__pdfpresser.state.docs[0]; return d.srvResultSig === d.resultSig; });
  await page.click('.result-card [data-act="preview"]');
  const fertig = await openedUrl(page, '#viewerOpen');
  expect(fertig).toContain('/result/');
  expect((await (await request.get(fertig)).body()).equals(await docResult(page))).toBe(true);
  await page.click('#viewerMode [data-v="original"]');
  expect(await openedUrl(page, '#viewerOpen')).toContain('/original/');
});

test('Ansehen ohne Server-Kopie: öffnet direkt aus dem Browser', async ({ page }) => {
  await ready(page);
  await page.route('**/api/docs/**', (r) => r.abort());
  await addScan(page);
  expect(await openedUrl(page, '.doc [data-act="open"]')).toMatch(/^blob:/);
});

// ------------------------------------------------------------------ Textmarker im Editor

const marks = (page) => page.evaluate(() => {
  const e = window.__pdfeditorState();
  return e.state.pages[e.pageIdx].objects.filter((o) => o.type === 'mark');
});
/** pt-Koordinaten der Seite (von oben) → Bildschirm */
async function spot(page, x, y) {
  const b = await page.locator('#edSvg').boundingBox();
  return { x: b.x + (b.width * x) / 595.28, y: b.y + (b.height * y) / 841.89 };
}
const lineY = (i) => ((400 + i * 44 - 9) * 72) / 200;   // Mitte der Kleinbuchstaben
const X = (px) => (px * 72) / 200;

async function openMarker(page) {
  if ((page.viewportSize()?.width || 1200) < 1180) { await page.click('.doc .doc-title'); await page.waitForTimeout(400); }
  await page.click('#inspector [data-act="edit"]');
  await expect(page.locator('#editorRoot .ed-overlay')).toBeVisible();
  await page.click('[data-tool="mark"]');
  await expect(page.locator('#edMarkHint')).toContainText('ganze Wörter', { timeout: 60000 });
  await page.waitForTimeout(150);
}

test('Textmarker am Scan: rastet auf Wörter ein, Antippen entfernt, Farbe überlebt „Scan S/W“', async ({ page }) => {
  await ready(page);
  await addScan(page);
  await openMarker(page);
  const a = await spot(page, X(175), lineY(1));
  const b = await spot(page, X(560), lineY(1));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  let m = await marks(page);
  expect(m).toHaveLength(1);
  expect(m[0].rects).toHaveLength(1);
  expect(m[0].text).toMatch(/^gyp qualmend un nun/);
  expect(LINES[1].startsWith(m[0].text)).toBe(true);
  // Antippen: entfernt – und Rückgängig holt sie zurück
  await page.mouse.click(a.x + 4, a.y);
  expect(await marks(page)).toHaveLength(0);
  await page.click('#edUndoBtn');
  m = await marks(page);
  expect(m).toHaveLength(1);
  await page.click('#edApply');
  await expect(page.locator('#editorRoot')).toBeHidden({ timeout: 30000 });
  await page.waitForFunction(() => window.__pdfpresser.state.docs[0].edited);
  expect(await page.evaluate(() => window.__pdfpresser.state.docs[0].pageProfiles)).toEqual({ 1: 'extrem-farbe' });
  // Zweites Bearbeiten: die Farb-Ausnahme der markierten Seite bleibt
  await page.click('#inspector [data-act="edit"]');
  await expect(page.locator('#editorRoot .ed-overlay')).toBeVisible();
  await page.waitForFunction(() => /^1\//.test(document.querySelector('#edPageInfo')?.textContent || ''));
  await page.click('#edApply');
  await expect(page.locator('#editorRoot')).toBeHidden({ timeout: 30000 });
  await page.waitForFunction(() => window.__pdfpresser.state.docs[0].rev === 3);
  expect(await page.evaluate(() => window.__pdfpresser.state.docs[0].pageProfiles)).toEqual({ 1: 'extrem-farbe' });
  await compress(page);
  const px = await page.evaluate(async ({ x, y }) => {
    const { renderPageImage } = await import('./js/compressor.js');
    const { url } = await renderPageImage(window.__pdfpresser.state.docs[0].result, 1, 1190);
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return [...g.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data];
  }, { x: (m[0].rects[0].x + 1) / 595.28, y: (m[0].rects[0].y + 1.2) / 841.89 });
  expect(px[0]).toBeGreaterThan(200);          // gelb: viel Rot/Grün …
  expect(px[2]).toBeLessThan(px[0] - 50);      // … wenig Blau
});

test('Handy: wackelnder Finger bleibt in der Zeile, zwei Finger markieren nichts, über zwei Zeilen geht', async ({ browser }) => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  await ready(page);
  await addScan(page);
  await openMarker(page);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p.x, y: p.y, id })) });
  // Die Seite füllt gleich die volle Breite, oben angefangen (vorher: 185 px schmal)
  const box = await page.locator('#edSvg').boundingBox();
  const stage = await page.locator('#edStage').boundingBox();
  expect(box.width).toBeGreaterThan(360);
  expect(Math.abs(box.y - stage.y - 8)).toBeLessThan(2);
  // Eine Zeile ist ~8 px hoch, der Finger wackelt um ±9 px
  const from = await spot(page, X(172), lineY(1));
  const to = await spot(page, X(700), lineY(1));
  await touch('touchStart', [from]);
  for (let i = 1; i <= 12; i++) await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + (i % 2 ? 9 : -9) }]);
  await touch('touchEnd', []);
  let m = await marks(page);
  expect(m).toHaveLength(1);
  expect(m[0].rects).toHaveLength(1);
  expect(LINES[1].startsWith(m[0].text)).toBe(true);
  // Neben dem Text ziehen verschiebt die Seite, ohne etwas zu malen
  const free = { x: stage.x + 200, y: stage.y + stage.height * 0.7 };
  await touch('touchStart', [free]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [{ x: free.x, y: free.y - i * 8 }]);
  await touch('touchEnd', []);
  expect((await page.locator('#edSvg').boundingBox()).y).toBeLessThan(box.y - 30);
  expect(await page.evaluate(() => window.__pdfeditorState().state.pages[0].objects.length)).toBe(1);
  // Zwei Finger: zoomen, nichts markieren
  const zoom0 = await page.evaluate(() => window.__pdfeditorState().zoom);
  const c = await spot(page, 250, 155);
  await touch('touchStart', [c]);
  await touch('touchStart', [c, { x: c.x + 40, y: c.y + 30 }]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [c, { x: c.x + 40 + i * 8, y: c.y + 30 + i * 6 }]);
  await touch('touchEnd', []);
  expect(await marks(page)).toHaveLength(1);
  expect(await page.evaluate(() => window.__pdfeditorState().zoom)).toBeGreaterThan(zoom0 * 1.2);
  await page.click('#edZoomFit');
  await page.click('[data-tool="mark"]');   // wieder volle Breite
  await page.waitForTimeout(150);
  // Bewusst über zwei Zeilen
  const p1 = await spot(page, X(700), lineY(2));
  const p2 = await spot(page, X(400), lineY(3));
  await touch('touchStart', [p1]);
  p2.y += 8;   // Finger deutlich in der nächsten Zeile
  for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: p1.x + ((p2.x - p1.x) * i) / 8, y: p1.y + ((p2.y - p1.y) * i) / 8 }]);
  await touch('touchEnd', []);
  m = await marks(page);
  expect(m).toHaveLength(2);
  expect(m[1].rects).toHaveLength(2);
  expect(m[1].text.split('\n')[0]).toMatch(/gegebenenfalls$/);
  expect(m[1].text.split('\n')[1]).toMatch(/^dann zahlen/);
  await ctx.close();
});

test('Textmarker im digitalen PDF: nutzt den vorhandenen Text, auch auf gedrehter Seite', async ({ page }) => {
  await ready(page);
  await page.evaluate(async () => {
    const { PDFDocument, StandardFonts, degrees } = window.PDFLib;
    const d = await PDFDocument.create();
    const f = await d.embedFont(StandardFonts.Helvetica);
    for (const rot of [0, 90]) {
      const p = d.addPage([595.28, 841.89]);
      p.setRotation(degrees(rot));
      const o = rot ? { rotate: degrees(90) } : {};
      const pos = (x, y) => (rot ? { x: y, y: x } : { x, y: 841.89 - y });
      p.drawText('Erste Zeile mit Betrag 42 Euro', { ...pos(80, 200), size: 14, font: f, ...o });
      p.drawText('Zweite Zeile direkt darunter', { ...pos(80, 217), size: 14, font: f, ...o });
    }
    await window.__pdfpresser.addPdfDoc(new Uint8Array(await d.save()), 'digital', { kind: 'pdf' });
  });
  await openMarker(page);
  for (const n of [1, 2]) {
    if (n === 2) { await page.click('#edNext'); await expect(page.locator('#edPageInfo')).toHaveText('2/2'); await expect(page.locator('#edMarkHint')).toContainText('ganze Wörter'); await page.waitForTimeout(200); }
    const b = await page.locator('#edSvg').boundingBox();
    const s = b.width / (n === 1 ? 595.28 : 841.89);
    await page.mouse.move(b.x + 84 * s, b.y + 196 * s);
    await page.mouse.down();
    await page.mouse.move(b.x + 164 * s, b.y + 203 * s, { steps: 5 });
    await page.mouse.up();
    const m = await marks(page);
    expect(m).toHaveLength(1);
    expect(m[0].text).toBe('Erste Zeile mit');
  }
});
