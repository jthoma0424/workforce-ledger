/* Ledgerwise — pop-out support viewer.
 * Clicking a support workpaper opens it in its own browser window (#sp-<client>-<support>), so it can sit
 * on a second screen next to the trial balance. The window shows the tie-out and the attached statement,
 * and both windows refresh with the latest saved data whenever they're brought to the front. */
const ARTIFACT_URL = 'https://claude.ai/artifact/BKNohEZLByQfhDeVuLCZAQ';
const VIEWER_RE = /^#sp-(c[a-z0-9]+)-(sp[a-z0-9]+)$/;
function popHref(cl, sp) {
  const h = `#sp-${cl.id}-${sp.id}`;
  return window.LW_STORE ? location.origin + location.pathname + h : ARTIFACT_URL + h;
}
const popLink = (cl, sp, inner, extra) => `<a href="${esc(popHref(cl, sp))}" target="_blank" rel="noopener" title="Open in its own window" ${extra || ''}>${inner}</a>`;
function readViewerHash() {
  const m = (location.hash || '').match(VIEWER_RE);
  S.viewer = m ? { cid: m[1], sid: m[2], file: 0 } : null;
  if (S.viewer) { S.cur = m[1]; document.body.classList.add('viewer'); document.title = 'Support — Ledgerwise'; }
}

/* ---------- attachment preview ---------- */
const previewCache = {}; // file key -> {el, w}
async function fileUrl(f) { const fb = await getFiles(); if (!fb) return null; return fb.href ? fb.href(f.key) : await fb.url(f.key); }
async function renderAttachment(f, host) {
  const width = Math.max(320, host.clientWidth - 24);
  const c = previewCache[f.key];
  if (c && Math.abs(c.w - width) < 40) { host.replaceChildren(c.el); return; }
  host.innerHTML = '<p class="muted" style="padding:20px">Loading attachment…</p>';
  try {
    const url = await fileUrl(f); if (!url) throw new Error('Attachments are not available in this view.');
    const box = document.createElement('div');
    if (/pdf/i.test(f.type || '') || /\.pdf$/i.test(f.name)) {
      await ensurePdfLibs();
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      const doc = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i); const base = page.getViewport({ scale: 1 });
        const scale = width / base.width; const ratio = window.devicePixelRatio || 1;
        const vp = page.getViewport({ scale: scale * ratio });
        const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
        cv.style.cssText = `width:${Math.round(vp.width / ratio)}px;display:block;margin:0 auto 12px;box-shadow:0 1px 6px rgba(0,0,0,.18);background:#fff`;
        await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
        box.appendChild(cv);
      }
    } else if (/^image\//.test(f.type || '') || /\.(png|jpe?g|gif|webp)$/i.test(f.name)) {
      const img = document.createElement('img'); img.src = url; img.alt = f.name; img.style.cssText = 'max-width:100%;display:block;margin:0 auto';
      box.appendChild(img);
    } else {
      box.innerHTML = `<p style="padding:20px">${esc(f.name)} can't be previewed here. <a href="${esc(url)}" target="_blank" rel="noopener">Open it</a></p>`;
    }
    previewCache[f.key] = { el: box, w: width };
    host.replaceChildren(box);
  } catch (e) { host.innerHTML = `<p class="bad" style="padding:20px">Couldn't show ${esc(f.name)}: ${esc(e.message || e)}</p>`; }
}

/* ---------- viewer page ---------- */
function renderViewer() {
  const V = S.viewer; const cl = S.clients.find(c => c.id === V.cid);
  const sp = cl && (cl.support || []).find(x => x.id === V.sid);
  const status = S.store === 'syncing' ? 'Loading…' : S.store === 'cloud' ? (S.saving ? 'Saving…' : 'Up to date') : S.store === 'error' ? '⚠ Not connected' : '';
  $('#nav').innerHTML = '';
  if (!cl || !sp) {
    $('#top').innerHTML = `<div class="brand"><span class="logo">TB</span>Ledgerwise</div><span class="sp"></span><span class="meta">${esc(status)}</span>`;
    const loading = S.store === 'syncing' || (S.store === 'local' && !S.clients.length && !noLocal());
    const home = location.origin + location.pathname;
    $('#app').innerHTML = `<div class="card empty-state">${S.store === 'error' ? `<p>Couldn't load your workpapers: ${esc(S.storeMsg || 'connection problem')}.</p><button class="btn pri" data-act="pvretry">Try again</button>`
      : loading ? 'Loading your workpapers…'
      : `<p>This support workpaper wasn't found. It may have been deleted, or it hasn't finished saving yet.</p><button class="btn pri" data-act="pvretry">Try again</button> <a class="btn" href="${esc(home)}">Open Ledgerwise</a>`}</div>`;
    renderModal(); return;
  }
  S.R = compute(cl); S.issues = [];
  const st = supStatus(cl, S.R, sp);
  const chip = st.state === 'tied' ? '<span class="pill ok">✓ Ties to TB</span>' : st.state === 'diff' ? `<span class="pill err">Difference ${plain(st.diff)}</span>` : '<span class="pill warn">Incomplete</span>';
  $('#top').innerHTML = `<div class="brand"><span class="logo">TB</span>${esc(sp.ref)}</div><span class="meta">${esc(cl.name)} · ${FORMS[cl.entity].short} ${cl.year} · ${esc(sp.title)}</span><span class="sp"></span>${chip}<span class="meta">${esc(status)}</span>`;
  const files = sp.files || []; const fi = Math.min(V.file || 0, Math.max(0, files.length - 1));
  const tabs = files.map((f, i) => `<button class="${i === fi ? 'on' : ''}" data-act="pvfile" data-i2="${i}">📎 ${esc(f.name)}</button>`).join('');
  $('#app').innerHTML = `<div class="pv-grid">
    <div class="pv-left">${supportStatic(cl, S.R, sp)}
      <div class="row"><button class="btn pri" data-act="spopen" data-id="${sp.id}">Edit workpaper</button><button class="btn" data-act="pvrefresh">Refresh</button>
      <span class="small muted">Changes saved in the main window show here when you click into this window.</span></div></div>
    <div class="pv-right">${files.length ? `<div class="subnav" style="margin-bottom:8px">${tabs}</div><div id="pv-doc" class="pv-doc"></div>` : '<div class="card empty-state">No attachment yet. Use <b>Edit workpaper</b> to attach the statement.</div>'}</div></div>`;
  renderModal();
  if (files.length) { const host = $('#pv-doc'); requestAnimationFrame(() => renderAttachment(files[fi], host)); }
}

/* ---------- keeping windows in step ---------- */
let lastReload = 0;
async function reloadLatest(force) {
  const reload = cloud.reload || (S.store === 'local' && !noLocal() ? async () => { lsLoad(); S.clients.forEach(migrate); } : null);
  if (!reload || (cloud.be && (cloud.dirty.size || cloud.busy.size)) || (S.modal && !force)) return;
  if (!force && Date.now() - lastReload < 3000) return;
  lastReload = Date.now();
  try { const keep = S.cur; await reload(); if (!S.viewer) S.cur = keep; render(); } catch (e) { /* keep what is on screen */ }
}
window.addEventListener('focus', () => reloadLatest(false));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reloadLatest(false); });
window.addEventListener('hashchange', () => { readViewerHash(); render(); });
Object.assign(ACT, {
  pvfile(t) { S.viewer.file = +t.dataset.i2; render(); },
  pvrefresh() { reloadLatest(true); },
  pvretry() { location.reload(); },
});
