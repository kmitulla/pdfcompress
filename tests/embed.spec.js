// Einbettung (?embed): PDF Presser läuft unter einem Unterpfad hinter einem
// Proxy (wie /scan/ in „Digioffice“) und spricht per postMessage
// mit der umgebenden Oberfläche.
import { test, expect } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { clearServerDocs } from './helpers.js';

const HOST_PORT = 8870;
const HOST = `http://127.0.0.1:${HOST_PORT}`;

const HOST_PAGE = `<!doctype html><meta charset="utf-8"><title>Host</title>
<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style>
<iframe id="f" src="/scan/?embed=1&accent=ff3b30&scheme=dark&paper=1c1c1f"></iframe>
<script>
  window.msgs = [];
  window.addEventListener('message', (e) => { if (e.origin === location.origin) window.msgs.push(e.data); });
  window.toFrame = (m) => document.getElementById('f').contentWindow.postMessage(m, location.origin);
  window.lastState = () => [...window.msgs].reverse().find((m) => m.type === 'pdfpresser:state');
</script>`;

/** Kleiner Reverse-Proxy: / = Host-Seite, /scan/… = App-Server ohne Präfix. */
function startHost() {
  const srv = http.createServer((req, res) => {
    if (!req.url.startsWith('/scan/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(HOST_PAGE);
    }
    const up = http.request({ host: '127.0.0.1', port: 8823, path: req.url.slice(5), method: req.method, headers: { ...req.headers, host: '127.0.0.1:8823' } }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(up);
  });
  return new Promise((ok) => srv.listen(HOST_PORT, '127.0.0.1', () => ok(srv)));
}

let host;
test.beforeAll(async () => { host = await startHost(); });
test.afterAll(async () => { await new Promise((ok) => host.close(ok)); });

test('Eingebettet unter /scan/: ohne eigene Navigation, Farben übernommen, Ansicht steuerbar', async ({ page }) => {
  await clearServerDocs();
  await page.goto(HOST);
  await page.waitForFunction(() => window.lastState()?.server === true);
  const frame = page.frameLocator('#f');
  await expect(frame.locator('html')).toHaveClass(/embedded/);
  await expect(frame.locator('.sidebar')).toBeHidden();
  await expect(frame.locator('.tabbar')).toBeHidden();
  // API-Aufrufe laufen relativ – also über /scan/api/… und nicht an die Oberfläche
  const cfgOk = await page.evaluate(async () => (await fetch('/scan/api/config')).ok);
  expect(cfgOk).toBe(true);
  // Akzentfarbe und erzwungenes Dunkel
  const look = await page.evaluate(() => {
    const d = document.getElementById('f').contentDocument.documentElement, cs = getComputedStyle(d);
    return { accent: cs.getPropertyValue('--accent').trim(), bg: cs.getPropertyValue('--bg').trim(), scheme: d.dataset.scheme };
  });
  expect(look).toEqual({ accent: '#ff3b30', bg: '#1c1c1f', scheme: 'dark' });
  const text = await page.evaluate(() => getComputedStyle(document.getElementById('f').contentDocument.documentElement).getPropertyValue('--text').trim());
  expect(text).toBe('#eef0f6');
  // Hell erzwingen
  await page.evaluate(() => window.toFrame({ type: 'pdfpresser:theme', scheme: 'light', accent: '#30a14e', paper: '#ffffff' }));
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.getElementById('f').contentDocument.documentElement).getPropertyValue('--text').trim())).toBe('#12151d');
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('f').contentDocument.documentElement).getPropertyValue('--bg').trim())).toBe('#ffffff');
  // Ansicht wechseln
  await page.evaluate(() => window.toFrame({ type: 'pdfpresser:view', view: 'settings' }));
  await expect(frame.locator('#viewSettings')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.lastState().view)).toBe('settings');
  // ⌘K wird an die Oberfläche weitergereicht
  await frame.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+k');
  await expect.poll(() => page.evaluate(() => window.msgs.some((m) => m.type === 'pdfpresser:key' && m.key === 'k'))).toBe(true);
});

test('Eingebettet: Dateien aus der Oberfläche übernehmen, nach dem Senden Bescheid geben', async ({ page }) => {
  await clearServerDocs();
  await page.goto(HOST);
  await page.waitForFunction(() => window.lastState()?.server === true && window.frames[0].PDFLib);
  // Ein PDF in der Oberfläche erzeugen und als Datei hinüberreichen
  const app = page.frames().find((f) => f.url().includes('/scan/'));
  const bytes = await app.evaluate(async () => {
    const { PDFDocument, StandardFonts } = window.PDFLib;
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([595.28, 841.89]).drawText('Eingebettet', { x: 60, y: 760, size: 28, font });
    return Array.from(await doc.save());
  });
  await page.evaluate((b) => {
    const file = new File([new Uint8Array(b)], 'Von Digioffice.pdf', { type: 'application/pdf' });
    window.toFrame({ type: 'pdfpresser:files', files: [file] });
  }, bytes);
  await expect.poll(() => page.evaluate(() => window.lastState().docs)).toBe(1);
  expect(await page.evaluate(() => window.lastState().open)).toBe(1);
  // Komprimieren und an Paperless (Test: consume-Ordner) – die Oberfläche erfährt es
  await page.evaluate(async () => {
    const p = window.frames[0].__pdfpresser, d = p.state.docs[0];
    p.enqueue(d);
    for (let i = 0; i < 300 && !p.hasFresh(d); i++) await new Promise((r) => setTimeout(r, 100));
    await p.sendToPaperless(d, { quiet: true });
  });
  await expect.poll(() => page.evaluate(() => window.msgs.find((m) => m.type === 'pdfpresser:sent')?.name)).toBe('Von Digioffice.pdf');
  await expect.poll(() => page.evaluate(() => window.lastState().open)).toBe(0);
  expect(fs.existsSync(path.join('test-results', 'consume', 'Von Digioffice.pdf'))).toBe(true);
});

test('Ohne ?embed bleibt alles wie gehabt', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__pdfpresser);
  await expect(page.locator('html')).not.toHaveClass(/embedded/);
  await expect(page.locator('.sidebar')).toBeVisible();
});
