// Textzeilen: aus erkannten Wörtern saubere Zeilen machen.
//
// Tesseract liefert je Wort nur den Kasten um die sichtbare Tinte: „und“ ist
// niedriger als „gyp“, die Unterkante springt mit jeder Unterlänge. Legt man
// die Wörter so ins PDF, stehen sie auf verschiedenen Höhen, die Breite stimmt
// nicht und zwischen ihnen klaffen Löcher – beim Markieren (vor allem mit dem
// Finger) springt die Auswahl dann in die Nachbarzeile.
//
// Hier bekommt jede Zeile EINE Grundlinie (auch schräg), EINE Schriftgröße, und
// jedes Wort wird exakt auf seine Breite gezogen; Leerzeichen füllen die Lücken.
// Dieselben Zeilen nutzt der Editor, damit der Marker auf Wörter einrastet.

/** Fassung der Textebene – ältere Ergebnisse lassen sich so erkennen. */
export const TEXT_LAYER_VERSION = 2;

// Helvetica-Maße als Anteil der Schriftgröße
const CAP = 0.718;
const XHEIGHT = 0.523;
const DESC = 0.207;
const TALL = /[A-ZÄÖÜ0-9bdfhkltßijäöü€&%$§!?()[\]{}/|]/;
const DEEP = /[gjpqyQ,;()[\]{}/|§]/;
const LETTERS = /[\p{L}\p{N}]/u;

const median = (list) => {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s[s.length >> 1];
};

/** Wörter nach Zeilen gruppieren – nach Tesseracts Zeilennummer, sonst nach Lage. */
function groupWords(words) {
  const groups = [];
  let cur = null;
  let last = null;
  for (const w of words) {
    const b = w.bbox;
    let same = false;
    if (last) {
      if (w.line != null || last.line != null) same = w.line === last.line;
      else {
        const o = Math.min(b.y1, last.bbox.y1) - Math.max(b.y0, last.bbox.y0);
        same = o > 0.5 * Math.min(b.y1 - b.y0, last.bbox.y1 - last.bbox.y0) && b.x0 >= last.bbox.x0;
      }
    }
    if (!same) { cur = []; groups.push(cur); }
    cur.push(w);
    last = w;
  }
  return groups;
}

/** Schriftgröße und Grundlinie, wie dieses eine Wort sie nahelegt. */
function wordMetrics(w) {
  const h = w.bbox.y1 - w.bbox.y0;
  const deep = DEEP.test(w.text) ? DESC : 0;
  const size = h / ((TALL.test(w.text) ? CAP : XHEIGHT) + deep);
  return { size, base: w.bbox.y1 - deep * size, x: (w.bbox.x0 + w.bbox.x1) / 2, weight: Math.min(12, w.text.length) };
}

/** Steigung der Grundlinie (Median aller Paarsteigungen – Ausreißer egal). */
function slopeOf(ms, size) {
  const s = [];
  for (let i = 0; i < ms.length; i++) {
    for (let j = i + 1; j < ms.length; j++) {
      const dx = ms[j].x - ms[i].x;
      if (dx > size * 3) s.push((ms[j].base - ms[i].base) / dx);
    }
  }
  return s.length >= 3 ? median(s) : null;
}

/**
 * Wörter [{text, bbox, line?}] → Zeilen in Lesereihenfolge:
 * [{ size, slope, x0, x1, at0, words: [{text, x0, x1}] }]
 * Alles in den Einheiten der Kästen, y nach unten. Grundlinie: baseAt(zeile, x).
 */
export function layoutLines(words) {
  const usable = words
    .map((w) => ({ text: String(w.text || '').trim(), bbox: w.bbox, line: w.line }))
    .filter((w) => w.text && w.bbox && w.bbox.x1 > w.bbox.x0 && w.bbox.y1 > w.bbox.y0);
  const raw = [];
  for (const group of groupWords(usable)) {
    const good = group.filter((w) => LETTERS.test(w.text) && !(w.text.length > 2 && w.bbox.y1 - w.bbox.y0 > 2.5 * (w.bbox.x1 - w.bbox.x0)));
    if (!good.length) continue;   // nur Striche, Tabellenlinien, Flecken
    const ms = good.map(wordMetrics);
    // Lange Wörter wissen es besser als „a“ oder „1.“
    const size = median(ms.flatMap((m) => Array(m.weight).fill(m.size)));
    const fit = ms.filter((m) => m.size > size * 0.6 && m.size < size * 1.6);
    raw.push({ group, size, ms: fit.length ? fit : ms, slope: slopeOf(fit, size) });
  }
  // Kurze Zeilen verraten ihre Neigung nicht – dort gilt die der ganzen Seite
  const pageSlope = median(raw.filter((l) => l.slope != null).map((l) => l.slope));
  const lines = raw.map(({ group, size, ms, slope }) => {
    let k = slope ?? pageSlope;
    if (Math.abs(k) > 0.12) k = pageSlope;
    const at0 = median(ms.map((m) => m.base - k * m.x));
    const ws = group
      // Flecken und Tabellenstriche, die viel höher als die Zeile sind, weglassen
      .filter((w) => LETTERS.test(w.text) || w.bbox.y1 - w.bbox.y0 < size * 1.6)
      .map((w) => ({ text: w.text, x0: w.bbox.x0, x1: w.bbox.x1 }))
      .sort((a, b) => a.x0 - b.x0);
    return { size, slope: k, at0, x0: ws[0].x0, x1: Math.max(...ws.map((w) => w.x1)), words: ws };
  }).filter((l) => l.words.length);
  limitSizes(lines);
  return lines;
}

/**
 * Zeilen aus dem Text einer pdf.js-Seite (digital erstelltes PDF oder vorhandene
 * Texterkennung), in Sichtkoordinaten der Ansicht `viewport` (Maßstab 1).
 */
export function linesFromPdfText(items, viewport) {
  const [va, vb, vc, vd, ve, vf] = viewport.transform;
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '100px Helvetica, Arial, sans-serif';
  const lines = [];
  let cur = null;
  let glue = false;   // endete das letzte Stück mitten im Wort?
  for (const it of items) {
    if (!it.str || !it.str.trim()) { glue = false; continue; }
    const [a, b, c, d, e, f] = it.transform;
    const ux = va * a + vc * b;
    const uy = vb * a + vd * b;
    const size = Math.hypot(va * c + vc * d, vb * c + vd * d);
    if (!(size > 0) || ux <= 0 || Math.abs(uy / ux) > 0.18) continue;   // senkrecht oder auf dem Kopf
    const slope = uy / ux;
    const cos = Math.cos(Math.atan(slope));
    const x = va * e + vc * f + ve;
    const y = vb * e + vd * f + vf;
    const total = ctx.measureText(it.str).width || 1;
    const words = [...it.str.matchAll(/\S+/g)].map((m) => {
      const at = ctx.measureText(it.str.slice(0, m.index)).width / total;
      const w = ctx.measureText(m[0]).width / total;
      return { text: m[0], x0: x + at * it.width * cos, x1: x + (at + w) * it.width * cos };
    });
    const joins = cur && Math.abs(baseAt(cur, x) - y) < 0.35 * Math.min(size, cur.size)
      && x > cur.x1 - 0.5 * size && x < cur.x1 + 3 * size;
    if (joins) {
      const prev = cur.words[cur.words.length - 1];
      // „Rech“ + „nung“: manche PDFs zerlegen Wörter in Stücke
      if (glue && !/^\s/.test(it.str) && x - prev.x1 < 0.12 * size) {
        const first = words.shift();
        prev.text += first.text;
        prev.x1 = Math.max(prev.x1, first.x1);
      }
      cur.words.push(...words);
      cur.size = Math.max(cur.size, size);
    } else {
      cur = { size, slope, at0: y - slope * x, x0: x, x1: x, words };
      lines.push(cur);
    }
    cur.x1 = Math.max(cur.x1, cur.words[cur.words.length - 1].x1);
    glue = !/\s$/.test(it.str);
  }
  limitSizes(lines);
  return lines;
}

/** Höhe einer Zeile nie größer als der Abstand zur Nachbarzeile. */
function limitSizes(lines) {
  const mid = lines.map((l) => baseAt(l, (l.x0 + l.x1) / 2));
  const size = lines.map((l) => l.size);
  lines.forEach((a, i) => {
    lines.forEach((b, j) => {
      const gap = mid[j] - mid[i];
      if (i === j || Math.min(a.x1, b.x1) <= Math.max(a.x0, b.x0)) return;
      // Nur echte Nachbarn: fast gleiche Höhe heißt „dieselbe Zeile“, nicht „darunter“
      if (gap > 0.5 * Math.min(size[i], size[j])) b.size = Math.min(b.size, Math.max(gap, size[j] * 0.5));
    });
  });
}

export const baseAt = (line, x) => line.at0 + line.slope * x;

/** Sichtbarer Streifen einer Zeile zwischen x0 und x1 (für Marker & Treffer). */
export function bandOf(line, x0 = line.x0, x1 = line.x1) {
  const base = baseAt(line, (x0 + x1) / 2);
  return { x: x0, y: base - 0.8 * line.size, w: x1 - x0, h: 1.05 * line.size };
}

// ---------------------------------------------------------------- Unsichtbar ins PDF

/** Zeichen, die die Standardschrift nicht kennt, durch lesbare ersetzen. */
function encodable(font, text) {
  const can = (s) => { try { font.encodeText(s); return true; } catch { return false; } };
  if (can(text)) return text;
  let out = '';
  for (const ch of text) {
    if (can(ch)) { out += ch; continue; }
    // ﬁ → fi, č → c, ‐ → -
    const plain = ch.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[\u2010-\u2015\u2212]/g, '-');
    if (plain && can(plain)) out += plain;
  }
  return out;
}

/**
 * Zeilen unsichtbar (Textmodus 3) auf die Seite legen.
 * `scale` rechnet Bildpunkte in Punkte um, `pageH` ist die Seitenhöhe in pt.
 */
export function drawTextLayer(page, font, lines, scale, pageH) {
  const P = window.PDFLib;
  if (!lines.length) return;
  const key = page.node.newFontDictionary(font.name, font.ref);
  const ops = [P.pushGraphicsState(), P.beginText(), P.setTextRenderingMode(P.TextRenderingMode.Invisible)];
  for (const line of lines) {
    const size = Math.max(1, line.size * scale);
    const angle = -Math.atan(line.slope);   // PDF-Achse zeigt nach oben
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const spaceW = font.widthOfTextAtSize(' ', size);
    ops.push(P.setFontAndSize(key, size));
    line.words.forEach((w, i) => {
      const text = encodable(font, w.text);
      if (!text) return;
      const natural = font.widthOfTextAtSize(text, size);
      const width = ((w.x1 - w.x0) * scale) / cos;
      const next = line.words[i + 1];
      ops.push(
        P.setTextMatrix(cos, sin, -sin, cos, w.x0 * scale, pageH - baseAt(line, w.x0) * scale),
        P.setCharacterSqueeze((100 * width) / natural),
        P.showText(font.encodeText(text)),
      );
      // Das Leerzeichen füllt die Lücke zum nächsten Wort. Große Lücken (Spalten,
      // Tabellen) bleiben offen, damit die Auswahl nicht quer darüber läuft.
      const gap = next ? ((next.x0 - w.x1) * scale) / cos : spaceW;
      ops.push(
        P.setCharacterSqueeze(gap > 0 && gap < size * 1.5 ? (100 * gap) / spaceW : 100),
        P.showText(font.encodeText(' ')),
      );
    });
  }
  ops.push(P.endText(), P.popGraphicsState());
  page.pushOperators(...ops);
}

// ---------------------------------------------------------------- Auswahl per Finger/Maus

/** Abstand eines Punkts zu einer Zeile (0 = darauf), quer stärker gewichtet. */
function distance(line, pt) {
  const b = bandOf(line);
  const y = baseAt(line, Math.min(line.x1, Math.max(line.x0, pt.x))) - 0.8 * line.size;
  const dy = Math.max(0, y - pt.y, pt.y - (y + b.h));
  const dx = Math.max(0, line.x0 - pt.x, pt.x - line.x1);
  return dy + dx * 0.5;
}

/** Zeile unter dem Punkt; `reach` = Fangweite (gleiche Einheit wie die Zeilen). */
export function lineAt(lines, pt, reach = 0) {
  let best = -1;
  let min = Infinity;
  lines.forEach((l, i) => {
    const d = distance(l, pt);
    if (d < min) { min = d; best = i; }
  });
  return min <= reach ? best : -1;
}

/** Wörter einer Zeile zwischen zwei x-Werten; mindestens das nächstgelegene. */
function wordSpan(line, xa, xb) {
  const lo = Math.min(xa, xb);
  const hi = Math.max(xa, xb);
  const hit = line.words.filter((w) => w.x1 > lo && w.x0 < hi);
  if (hit.length) return hit;
  const gapTo = (w) => Math.max(w.x0 - hi, lo - w.x1);
  return [line.words.reduce((a, b) => (gapTo(b) < gapTo(a) ? b : a))];
}

/**
 * Auswahl von Punkt a bis Punkt b: ganze Wörter, je Zeile ein Streifen.
 * Der Finger darf in der Höhe wackeln: erst jenseits von `slack` (über den Rand
 * der Startzeile hinaus) zählt die Bewegung – und dann knapp ab dem Rand, damit
 * die Nachbarzeilen einzeln dazukommen statt sprunghaft.
 */
export function selectText(lines, start, a, b, slack = 0) {
  const from = lines[start];
  const tol = Math.max(slack, 0.55 * from.size);
  let end = start;
  const base = baseAt(from, Math.min(from.x1, Math.max(from.x0, b.x)));
  const over = b.y - (base + 0.25 * from.size);
  const under = base - 0.8 * from.size - b.y;
  if (over > tol || under > tol) {
    const shift = tol - 0.3 * from.size;
    const i = lineAt(lines, { x: b.x, y: over > tol ? b.y - shift : b.y + shift }, Infinity);
    if (i >= 0) end = i;
  }
  const mid = (l) => baseAt(l, (l.x0 + l.x1) / 2);
  const spans = [];
  if (end === start) spans.push([from, wordSpan(from, a.x, b.x)]);
  else {
    const down = mid(lines[end]) > mid(from);
    const [top, bottom, pTop, pBottom] = down ? [from, lines[end], a, b] : [lines[end], from, b, a];
    if (Math.abs(mid(top) - mid(bottom)) < 0.5 * from.size) {
      // Nebeneinander (Tabellenspalten): beide Teile, nichts dazwischen
      const [l, r, pl, pr] = top.x0 < bottom.x0 ? [top, bottom, pTop, pBottom] : [bottom, top, pBottom, pTop];
      spans.push([l, wordSpan(l, pl.x, l.x1)], [r, wordSpan(r, r.x0, pr.x)]);
    } else {
      const x0 = Math.min(top.x0, bottom.x0);
      const x1 = Math.max(top.x1, bottom.x1);
      spans.push([top, wordSpan(top, pTop.x, Math.max(pTop.x, top.x1))]);
      for (const l of lines) {
        if (l === top || l === bottom) continue;
        const between = mid(l) > mid(top) + 0.5 * top.size && mid(l) < mid(bottom) - 0.5 * bottom.size;
        if (between && l.x0 < x1 && l.x1 > x0) spans.push([l, l.words]);
      }
      spans.push([bottom, wordSpan(bottom, Math.min(pBottom.x, bottom.x0), pBottom.x)]);
    }
  }
  return {
    text: spans.map(([, ws]) => ws.map((w) => w.text).join(' ')).join('\n'),
    rects: spans.map(([l, ws]) => bandOf(l, ws[0].x0, Math.max(...ws.map((w) => w.x1)))),
  };
}
