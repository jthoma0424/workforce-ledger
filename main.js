/* Ledgerwise — hosted-site entry point.
 * 1. Signs the user in (password or email link) and requires a second factor (authenticator app).
 * 2. Hands the app a Supabase-backed store (window.LW_STORE) and a Canopy API client (window.LW_API).
 * 3. Loads the app scripts from /public/app in order. Those scripts are the same ones that run as a
 *    claude.ai artifact, so features stay in step between the two.
 */
import { createClient } from '@supabase/supabase-js';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { mountAuth } from './auth.js';
import { createStore } from './store.js';
import { createCanopyApi } from './canopy-api.js';
import { createFiles } from './files.js';
import { createSecurity } from './security.js';
import { createQboApi } from './qbo-api.js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  document.getElementById('auth').innerHTML = '<div class="auth-wrap"><div class="auth-card"><h1>Setup needed</h1><p>Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> (see README), then rebuild.</p></div></div>';
  throw new Error('Supabase environment variables are missing');
}

// Heavy libraries load on demand (the app scripts use them as globals)
let pdfLoading = null;
window.LW_LOAD_PDF = () => pdfLoading || (pdfLoading = Promise.all([import('pdfjs-dist'), import('pdf-lib')]).then(([pdfjs, pdflib]) => {
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  window.pdfjsLib = pdfjs; window.PDFLib = pdflib;
}));
const loadXlsx = () => import('xlsx').then(m => { window.XLSX = m.default && m.default.read ? m.default : m; });

// Sign-in is shared by the Ledgerwise tabs open in this browser (so a support workpaper can open in its own
// window), and forgotten once the last Ledgerwise tab is closed: a tab that opens when no other Ledgerwise tab
// answers clears any saved session first.
const tabs = 'BroadcastChannel' in window ? new BroadcastChannel('lw-tabs') : null;
if (tabs) tabs.onmessage = e => { if (e.data === 'ping') tabs.postMessage('pong'); };
const otherTabOpen = () => new Promise(done => {
  if (!tabs) return done(false);
  let seen = false; const h = e => { if (e.data === 'pong') seen = true; };
  tabs.addEventListener('message', h); tabs.postMessage('ping');
  setTimeout(() => { tabs.removeEventListener('message', h); done(seen); }, 300);
});
async function forgetSessionIfFirstTab() {
  if (sessionStorage.getItem('lw-tab')) return;        // this tab was already open (a reload)
  if (!(await otherTabOpen())) Object.keys(localStorage).filter(k => k.startsWith('sb-')).forEach(k => localStorage.removeItem(k));
  sessionStorage.setItem('lw-tab', '1');
}
const ready = forgetSessionIfFirstTab();
const storage = {
  getItem: async k => { await ready; return localStorage.getItem(k); },
  setItem: async (k, v) => { await ready; localStorage.setItem(k, v); },
  removeItem: async k => { await ready; localStorage.removeItem(k); },
};
const sb = createClient(url, key, { auth: { persistSession: true, storage, autoRefreshToken: true, detectSessionInUrl: true } });

const APP_SCRIPTS = ['catalog', 'engine', 'indiv', 'papers', 'ui', 'ui2', 'support', 'coa', 'tin', 'popout', 'pdfbinder', 'canopy', 'qbo', 'hosted', 'boot'];
const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.body.appendChild(s); });

let started = false;
const IDLE_MINUTES = Math.min(Number(import.meta.env.VITE_IDLE_MINUTES || 15), 60);
async function startApp(session) {
  if (started) return; started = true;
  window.LW_USER = session.user.email;
  window.LW_STORE = createStore(sb);
  window.LW_FILES = createFiles(sb, window.LW_STORE.firmId);
  window.LW_API = createCanopyApi(sb);
  const sec = createSecurity(sb);
  window.LW_SEC = sec.SEC; window.LW_SECURE = sec.SECURE; window.LW_QBO = createQboApi(sec.callEdge);
  window.LW_IDLE_MINUTES = IDLE_MINUTES;
  sec.SEC.logEvent('signin', { ua: navigator.userAgent.slice(0, 120) });
  window.LW_SIGNOUT = signOut;
  document.getElementById('auth').innerHTML = '';
  document.body.classList.add('ready');
  await loadXlsx().catch(() => { /* Excel import will say it is unavailable */ });
  for (const f of APP_SCRIPTS) await loadScript(`/app/${f}.js?v=${__BUILD__}`);
  startIdleTimer();
}

async function signOut(reason) {
  try { await sb.auth.signOut(); } catch (e) { /* already signed out */ }
  try { Object.keys(localStorage).filter(k => k.startsWith('sb-')).forEach(k => localStorage.removeItem(k)); } catch (e) { }
  location.replace(location.origin + (reason ? '/?signedout=' + encodeURIComponent(reason) : '/'));
}

// Automatic sign-out after inactivity (tax data on an unattended screen). Activity in any Ledgerwise tab
// keeps all of them signed in, so a support window on a second screen doesn't time out while you work.
function startIdleTimer() {
  const mins = IDLE_MINUTES; const act = 'BroadcastChannel' in window ? new BroadcastChannel('lw-activity') : null;
  let t, sent = 0;
  const arm = () => { clearTimeout(t); t = setTimeout(() => signOut('idle'), mins * 60 * 1000); };
  const local = () => { arm(); if (act && Date.now() - sent > 20000) { sent = Date.now(); act.postMessage('active'); } };
  if (act) act.onmessage = () => arm();
  ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach(ev => window.addEventListener(ev, local, { passive: true }));
  arm();
}

sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT' && started) location.replace('/'); });

ready.then(() => mountAuth(sb, document.getElementById('auth'), startApp));
