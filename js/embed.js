// ---------------------------------------------------------------------------
// Einbettung in eine andere Oberfläche (z. B. „Digioffice“).
//
// Nur aktiv, wenn die App mit „?embed“ in einem iframe geöffnet wird. Ohne den
// Parameter ändert sich nichts: PDF Presser läuft wie gewohnt allein.
//
// Eingebettet blendet die App ihre eigene Seitenleiste und Tab-Leiste aus –
// die Navigation übernimmt die umgebende Oberfläche. Beide sprechen über
// postMessage miteinander:
//
//   Oberfläche → Presser
//     { type: 'pdfpresser:theme', accent: '#0a84ff', scheme: 'auto'|'light'|'dark', paper: '#ffffff' }
//     { type: 'pdfpresser:view',  view: 'docs'|'inbox'|'settings' }
//     { type: 'pdfpresser:add',   kind: 'menu'|'files'|'camera'|'scanner' }
//     { type: 'pdfpresser:files', files: File[] }
//
//   Presser → Oberfläche
//     { type: 'pdfpresser:state', view, docs, open, sent, scanner, raw, paperless, server, version }
//     { type: 'pdfpresser:sent',  name, title, via }      (nach „An Paperless“)
//     { type: 'pdfpresser:key',   key, meta, shift }      (⌘K, ⌘, – Kürzel der Oberfläche)
//
// Die Oberfläche muss vom selben Ursprung kommen (z. B. per Reverse-Proxy unter
// /scan/) oder ihren Ursprung als „?host=https://…“ mitgeben.
// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);
export const EMBEDDED = params.has('embed') && window.parent !== window;

const hostOrigin = (() => {
  const h = params.get('host');
  try { return h ? new URL(h).origin : location.origin; } catch { return location.origin; }
})();
const trusted = (origin) => origin === location.origin || origin === hostOrigin;
const post = (msg) => { try { window.parent.postMessage(msg, hostOrigin); } catch { /* Oberfläche weg */ } };

/** Dunkle bzw. helle Werte auch dann, wenn das System etwas anderes vorgibt. */
let forcedRules = false;
function ensureForcedSchemeRules() {
  if (forcedRules) return;
  const sheet = [...document.styleSheets].find((s) => /css\/app\.css/.test(s.href || ''));
  if (!sheet) return;
  let rules;
  try { rules = [...sheet.cssRules]; } catch { return; }
  const dark = rules.find((r) => r.media && /prefers-color-scheme:\s*dark/.test(r.media.mediaText));
  const darkRoot = dark && [...dark.cssRules].find((r) => r.selectorText === ':root');
  const lightRoot = rules.find((r) => r.selectorText === ':root');
  if (!darkRoot || !lightRoot) return;
  const props = [...darkRoot.style].filter((p) => p.startsWith('--'));
  const light = props.map((p) => `${p}:${lightRoot.style.getPropertyValue(p)}`).join(';');
  sheet.insertRule(`:root[data-scheme="dark"]{${darkRoot.style.cssText}}`, sheet.cssRules.length);
  sheet.insertRule(`:root[data-scheme="light"]{${light}}`, sheet.cssRules.length);
  forcedRules = true;
}

const HEX = /^#[0-9a-f]{6}$/i;
function applyTheme({ accent, scheme, paper } = {}) {
  const r = document.documentElement;
  if (scheme === 'light' || scheme === 'dark') {
    ensureForcedSchemeRules();
    r.dataset.scheme = scheme;
    r.style.colorScheme = scheme;
  } else if (scheme) {
    delete r.dataset.scheme;
    r.style.colorScheme = '';
  }
  // Grundfläche wie die umgebende Oberfläche, damit nichts wie ein Fremdkörper wirkt
  if (HEX.test(paper || '')) r.style.setProperty('--bg', paper);
  if (HEX.test(accent || '')) {
    r.style.setProperty('--accent', accent);
    r.style.setProperty('--accent-ink', `color-mix(in srgb, ${accent} 80%, var(--text))`);
    r.style.setProperty('--accent-soft', `color-mix(in srgb, ${accent} 14%, transparent)`);
    r.style.setProperty('--accent-line', `color-mix(in srgb, ${accent} 50%, transparent)`);
    r.style.setProperty('--grad', `linear-gradient(135deg, ${accent} 0%, color-mix(in srgb, ${accent} 78%, #8a5cff) 100%)`);
  }
}

const app = () => window.__pdfpresser;
const clickView = (view) => document.querySelector(`.nav-item[data-view="${view}"]`)?.click();

function onMessage(e) {
  if (e.source !== window.parent || !trusted(e.origin)) return;
  const m = e.data || {};
  switch (m.type) {
    case 'pdfpresser:theme': applyTheme(m); break;
    case 'pdfpresser:view': if (['docs', 'inbox', 'settings'].includes(m.view)) clickView(m.view); break;
    case 'pdfpresser:add':
      if (m.kind === 'menu') document.getElementById('tabAdd')?.click();
      else document.querySelector(`[data-add="${m.kind}"]`)?.click();
      break;
    case 'pdfpresser:files':
      if (Array.isArray(m.files) && m.files.length && app()) {
        clickView('docs');
        app().addFiles(m.files);
      }
      break;
    default: break;
  }
}

/** Stand der App melden – nur wenn sich etwas geändert hat. */
let lastState = '';
function reportState() {
  const a = app();
  if (!a) return;
  const docs = a.state.docs || [];
  const s = {
    type: 'pdfpresser:state',
    view: a.state.view,
    docs: docs.length,
    open: docs.filter((d) => !d.sent).length,
    sent: docs.filter((d) => d.sent).length,
    scanner: !!a.backend.scanner,
    raw: !!a.backend.raw,
    paperless: a.backend.paperless || null,
    server: !!a.backend.server,
    version: a.backend.appVersion || a.backend.version || null,
  };
  const sig = JSON.stringify(s);
  if (sig === lastState) return;
  lastState = sig;
  post(s);
}

if (EMBEDDED) {
  document.documentElement.classList.add('embedded');
  const hex = (k) => (params.get(k) ? `#${params.get(k).replace(/^#/, '')}` : '');
  applyTheme({ accent: hex('accent'), paper: hex('paper'), scheme: params.get('scheme') || '' });
  if (params.get('scheme') === 'light' || params.get('scheme') === 'dark') {
    // Stylesheet ist evtl. noch nicht geladen – dann gleich danach anwenden
    window.addEventListener('load', () => applyTheme({ scheme: params.get('scheme') }), { once: true });
  }
  window.addEventListener('message', onMessage);
  window.addEventListener('pdfpresser:sent', (e) => post({ type: 'pdfpresser:sent', ...e.detail }));
  // Kürzel der umgebenden Oberfläche weiterreichen, solange der Fokus hier liegt
  window.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key.toLowerCase() === 'k' || e.key === ',')) {
      e.preventDefault();
      post({ type: 'pdfpresser:key', key: e.key.toLowerCase(), meta: true, shift: e.shiftKey });
    }
  });
  const start = () => {
    if (!app()) return setTimeout(start, 120);
    const v = params.get('view');
    if (v && v !== 'docs') clickView(v);
    reportState();
    setInterval(reportState, 1000);
    document.addEventListener('click', () => setTimeout(reportState, 50));
  };
  start();
}
