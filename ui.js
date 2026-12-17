/* Ledgerwise TB — UI */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, dec = 2) => { n = +n || 0; if (Math.abs(n) < (dec ? 0.005 : 0.5)) return '<span class="muted">—</span>'; const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }); return n < 0 ? `<span class="neg">(${s})</span>` : s; };
const fmtD = n => fmt(n, 0);
const plain = (n, dec = 2) => (+n || 0).toFixed(dec);
const CONF_LABEL = { manual: 'mapped', learned: 'learned', rule: 'auto', guess: 'guess', qbo: 'QB type', '': 'unmapped' };

const S = {
  clients: [], learned: {}, cur: null, view: 'clients', sub: 'P1', q: '', mode: 'all', hideZero: true,
  sel: new Set(), open: {}, modal: null, imp: null, impResult: null, je: null, store: 'local', storeMsg: '', saving: false,
};
const cur = () => S.clients.find(c => c.id === S.cur);
const isInd = c => c && c.entity === 'I';
const calc = c => isInd(c) ? computeIndiv(c, S.clients) : compute(c);
const issuesFor = (c, R) => (isInd(c) ? indivIssues(c, R) : reviewIssues(c, R)).concat(typeof extraIssues === 'function' ? extraIssues(c) : []);
const homeView = c => isInd(c) ? 'docs' : (c.accounts.length ? 'tb' : 'import');
const VIEWS = {};

/* ================= Storage =================
 * Two backends share one code path:
 *  - window.LW_STORE (the hosted site: Supabase, set up by src/main.js before this script loads)
 *  - the Claude artifact "db" capability (when running as a claude.ai artifact)
 * Without either, data stays in this browser's localStorage. */
const LS = 'ledgerwise.v1';
const noLocal = () => !!(window.LW_STORE && window.LW_STORE.noLocalCache);
function lsLoad() { try { const d = JSON.parse(localStorage.getItem(LS) || 'null'); if (!d) return; S.cur = d.cur || null; if (noLocal()) return; S.clients = d.clients || []; S.learned = d.learned || {}; } catch (e) { } }
function lsSave() { try { localStorage.setItem(LS, JSON.stringify(noLocal() ? { cur: S.cur } : { clients: S.clients, learned: S.learned, cur: S.cur })); } catch (e) { } }
const cloud = { be: null, dirty: new Set(), timer: null, busy: new Set() };
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej({ code: 'timeout' }), ms))]);

async function initCloud() {
  if (window.LW_STORE) return initStore(window.LW_STORE);
  if (!window.claude || typeof claude.use !== 'function') { S.store = 'local'; renderTop(); return; }
  try {
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    if (!db || !user) { S.store = 'local'; renderTop(); return; }
    const id = await user.id();
    if (!id) { S.store = 'local'; renderTop(); return; }
    const col = db.collection('data/users/' + id);
    S.store = 'syncing'; renderTop();
    const snap = await withTimeout(col.get(), 10000);
    const remote = {}; let learned = null;
    snap.docs.forEach(d => { const x = d.data() || {}; if (d.id === 'learned') learned = x.map || {}; else if (d.id.startsWith('c_') && x.client) remote[x.client.id] = JSON.parse(JSON.stringify(x.client)); });
    cloud.reload = async () => {
      const sn = await withTimeout(col.get(), 10000); const list = []; let lm = null;
      sn.docs.forEach(d => { const x = d.data() || {}; if (d.id === 'learned') lm = x.map || {}; else if (d.id.startsWith('c_') && x.client) list.push(JSON.parse(JSON.stringify(x.client))); });
      S.clients = list.map(c => typeof migrate === 'function' ? migrate(c) : c).sort((a, b) => a.name.localeCompare(b.name) || a.year - b.year); if (lm) S.learned = lm; lsSave();
    };
    cloud.be = {
      set: (k, body) => { if (JSON.stringify(body).length > 250000) { toast('This client is too large to sync (over 250 KB). It is saved in this browser only.'); return Promise.resolve(); } return col.doc(k).set(body); },
      del: k => col.doc(k).delete(),
    };
    mergeRemote(remote, learned);
  } catch (e) { S.store = 'local'; S.storeMsg = 'Account sync unavailable right now — changes are kept in this browser.'; renderTop(); }
}
async function initStore(st) {
  S.store = 'syncing'; renderTop();
  try {
    const d = await st.load();
    cloud.reload = async () => { const x = await st.load(); S.clients = (x.clients || []).map(c => typeof migrate === 'function' ? migrate(c) : c).sort((a, b) => a.name.localeCompare(b.name) || a.year - b.year); S.learned = x.learned || {}; };
    cloud.be = {
      set: (k, body) => k === 'learned' ? st.saveLearned(body.map) : st.saveClient(body.client),
      del: k => st.deleteClient(k.slice(2)),
    };
    if (d.settings) Object.assign(S.settings || (S.settings = {}), d.settings);
    const remote = {}; (d.clients || []).forEach(c => remote[c.id] = c);
    mergeRemote(remote, d.learned || null);
  } catch (e) { S.store = 'error'; S.storeMsg = (e && e.message) || 'Could not load your clients.'; if (S.viewer) render(); else renderTop(); toast(S.storeMsg); }
}
function mergeRemote(remote, learned) {
  const merged = Object.assign({}, remote);
  S.clients.forEach(c => { if (!merged[c.id] || (c.modified || 0) > (merged[c.id].modified || 0)) { merged[c.id] = c; cloud.dirty.add('c_' + c.id); } });
  S.clients = Object.values(merged).map(c => typeof migrate === 'function' ? migrate(c) : c).sort((a, b) => a.name.localeCompare(b.name) || a.year - b.year);
  if (learned) S.learned = Object.assign({}, learned, S.learned);
  if (Object.keys(S.learned).length && !learned) cloud.dirty.add('learned');
  if (S.cur && !cur()) S.cur = null;
  if (S.cur && cur() && S.view === 'clients') S.view = homeView(cur());
  S.store = 'cloud'; if (typeof patchDemos === 'function') patchDemos(); lsSave(); render(); flush();
}
function touch(cl, msg) {
  if (cl) { cl.modified = Date.now(); if (msg) { cl.log = cl.log || []; cl.log.unshift({ t: Date.now(), msg }); cl.log.length = Math.min(cl.log.length, 60); } cloud.dirty.add('c_' + cl.id); }
  lsSave();
  if (cloud.be) { clearTimeout(cloud.timer); cloud.timer = setTimeout(flush, 1200); S.saving = true; renderTop(); }
}
function markLearned() { cloud.dirty.add('learned'); }
async function flush() {
  if (!cloud.be) return;
  const keys = [...cloud.dirty].filter(k => !cloud.busy.has(k));
  for (const k of keys) {
    cloud.dirty.delete(k); cloud.busy.add(k);
    try {
      if (k === 'learned') await cloud.be.set(k, { map: S.learned });
      else { const c = S.clients.find(x => 'c_' + x.id === k); if (!c) await cloud.be.del(k); else await cloud.be.set(k, { client: c, name: c.name, year: c.year }); }
    } catch (e) {
      const code = e && e.code;
      if (code === 'unavailable' || code === 'network') cloud.dirty.add(k);
      else if (code === 'quota_exceeded') toast('Storage is full — delete old clients or export a backup.');
      else if (code === 'conflict') toast('This client was changed in another window. Reload the page to get the latest version before editing.');
      else if (code === 'revoked' || code === 'not_granted' || code === 'auth') { cloud.be = null; S.store = 'error'; S.storeMsg = 'Signed out — changes are not being saved.'; toast(S.storeMsg); }
      else { cloud.dirty.add(k); S.storeMsg = (e && e.message) || 'Save failed'; }
    }
    cloud.busy.delete(k);
  }
  if (cloud.dirty.size) { clearTimeout(cloud.timer); cloud.timer = setTimeout(flush, 2500); } else S.saving = false;
  renderTop();
}

/* ================= Helpers ================= */
function toast(msg) { const t = $('#toast'); t.innerHTML = `<div class="toast">${esc(msg)}</div>`; clearTimeout(toast.t); toast.t = setTimeout(() => t.innerHTML = '', 3200); }
/* Mapping dropdown: only lines that appear on this client's return */
function mapOptions(f, sel) {
  const canon = sel && sel !== '__' ? canonCode(sel, f) : '';
  let h = `<option value="">— Not mapped —</option>`;
  if (sel && sel !== '__' && CODES[sel] && !canon) h += `<option value="${sel}" selected>⚠ ${esc(CODES[sel].t)} — not on ${FORMS[f].short}</option>`;
  let g = null;
  lineOptions(f).forEach(o => {
    if (o.grp !== g) { if (g) h += '</optgroup>'; g = o.grp; h += `<optgroup label="${esc(g)}">`; }
    h += `<option value="${o.code}"${o.code === canon ? ' selected' : ''}>${esc(o.label)}</option>`;
  });
  return h + (g ? '</optgroup>' : '');
}
const learnKey = a => normName((a.parent ? a.parent + ' ' : '') + a.name);
const lineName = (code, f) => { const c = canonCode(code, f); return c ? lineOptions(f).find(o => o.code === c).label : (CODES[code] ? CODES[code].t : ''); };
const acctLabel = a => (a.num ? a.num + ' · ' : '') + (a.parent ? a.parent.split(' : ').pop() + ' : ' : '') + a.name;
async function download(filename, text) {
  try {
    const d = window.claude && typeof claude.use === 'function' ? await claude.use('downloads') : null;
    if (d) { await d.save({ filename, data: text }); toast('Saved ' + filename); return; }
  } catch (e) { if (e && e.code === 'declined') return; }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { }
  if (window.self !== window.top) { S.modal = { type: 'text', title: filename, text }; renderModal(); }
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied — paste into Excel or your tax software'); }
  catch (e) { S.modal = { type: 'text', title: 'Copy this text', text }; renderModal(); }
}
const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const toCSV = rows => rows.map(r => r.map(csvCell).join(',')).join('\n');
const toTSV = rows => rows.map(r => r.join('\t')).join('\n');
const looksLikeTin = v => /^\s*(\d{3}-?\d{2}-?\d{4}|\d{2}-?\d{7})\s*$/.test(String(v || ''));
const slug = s => String(s).replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');

/* ================= Top / nav ================= */
function renderTop(issues) {
  if (S.viewer) return;
  const cl = cur();
  if (cl && !isInd(cl) && (!S.R || !S.R.bal || cl.accounts.some(a => !S.R.bal[a.id]))) S.R = calc(cl);
  const R = S.R;
  const opts = S.clients.map(c => `<option value="${c.id}"${c.id === S.cur ? ' selected' : ''}>${esc(c.name)} — ${FORMS[c.entity].short} ${c.year}</option>`).join('');
  let pills = '';
  if (cl && R && isInd(cl)) {
    const exp = (cl.docs || []).filter(d => d.status === 'expected').length, rec = (cl.docs || []).filter(d => d.status === 'received').length;
    pills += exp ? `<span class="pill warn">${exp} doc${exp > 1 ? 's' : ''} outstanding</span>` : `<span class="pill ok">✓ ${rec} docs received</span>`;
    pills += `<span class="pill mut">Total income: ${Math.round(R.totals.income).toLocaleString()}</span>`;
  } else if (cl && R) {
    const tot = r2(cl.accounts.reduce((s, a) => s + R.bal[a.id].book, 0));
    pills += tot ? `<span class="pill err">TB out by ${Math.abs(tot).toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>` : `<span class="pill ok">✓ TB in balance</span>`;
    pills += R.unmapped.length ? `<span class="pill err">${R.unmapped.length} unmapped</span>` : `<span class="pill ok">✓ all mapped</span>`;
    pills += `<span class="pill mut">${FORMS[cl.entity].short} income: ${Math.round(R.retIncome).toLocaleString()}</span>`;
  }
  const st = S.store === 'cloud' ? (S.saving ? 'Saving…' : 'Saved to your account') : S.store === 'syncing' ? 'Connecting…' : S.store === 'error' ? '⚠ Not saving' : 'Saved in this browser';
  $('#top').innerHTML = `<div class="brand"><span class="logo">TB</span>Ledgerwise</div>
    <select data-f="client" aria-label="Client">${S.clients.length ? (S.cur ? '' : '<option value="">Select a client…</option>') + opts : '<option>No clients yet</option>'}</select>
    ${cl ? `<span class="meta">${esc(FORMS[cl.entity].name)} · Tax year ${cl.year} · <a href="#" data-act="editclient" data-id="${cl.id}" style="color:#9fd3cf">change</a></span>` : ''}
    <span class="sp"></span>${pills}<span class="meta" title="${esc(S.storeMsg)}">${st}</span>${window.LW_SIGNOUT ? `<button class="btn sm" data-act="signout" style="background:#1e2f3d;color:#e8edf2;border-color:#2d4252">Sign out${window.LW_USER ? ' · ' + esc(window.LW_USER) : ''}</button>` : ''}`;
}
function renderNav(cl, issues) {
  const n = issues ? issues.filter(i => i.sev !== 'info').length : 0;
  const rv = ['review', 'Review' + (n ? `<span class="badge">${n}</span>` : '')];
  const tabs = !cl ? [['clients', 'Clients'], ['import', 'Import TB'], ['tb', 'Trial Balance'], ['tax', 'Tax Return'], rv]
    : isInd(cl) ? [['clients', 'Clients'], ['docs', 'Source Documents'], ['summary', 'Income & Deductions'], ['sched', 'Sch C / E / K-1'], ['pdf', 'PDF Binder'], ['pbc', 'Requests (PBC)'], ['binder', 'Workpapers'], rv]
    : [['clients', 'Clients'], ['import', 'Import TB'], ['tb', 'Trial Balance'], ['je', 'Journal Entries' + (cl.entries.length ? ` (${cl.entries.length})` : '')], ['support', 'Account Support'], ['tax', 'Tax Return'], ...(cl.entity === 'S' || cl.entity === 'P' ? [['basis', cl.entity === 'S' ? 'Basis' : 'Capital']] : []), ['pbc', 'Requests (PBC)'], ['binder', 'Workpapers'], rv];
  $('#nav').innerHTML = tabs.map(([k, t]) => `<button data-act="view" data-v="${k}" class="${S.view === k ? 'on' : ''}" ${!cl && k !== 'clients' ? 'disabled' : ''}>${t}</button>`).join('');
}

/* ================= Render ================= */
function render() {
  if (S.viewer && typeof renderViewer === 'function') return renderViewer();
  const cl = cur();
  if (!cl && S.view !== 'clients') S.view = 'clients';
  S.R = cl ? calc(cl) : null;
  const issues = cl ? issuesFor(cl, S.R) : [];
  S.issues = issues;
  const ae = document.activeElement; const fid = ae && ae.id; const pos = ae && ae.selectionStart;
  renderTop(issues); renderNav(cl, issues);
  const V = Object.assign({ clients: viewClients, import: viewImport, tb: viewTB, je: viewJE, tax: viewTax, review: viewReview }, VIEWS);
  if (!V[S.view]) S.view = homeView(cl);
  $('#app').innerHTML = V[S.view](cl, S.R, issues) + `<div class="foot">Ledgerwise TB prototype · Form line references follow the 2024–2025 federal forms. Review all output before filing.</div>`;
  renderModal();
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); try { if (pos != null) el.setSelectionRange(pos, pos); } catch (e) { } } }
}

/* ---------- Clients ---------- */
function viewClients() {
  const rows = S.clients.map(c => {
    const R = calc(c); const iss = issuesFor(c, R); const e = iss.filter(i => i.sev === 'error').length;
    const cnt = isInd(c) ? (c.docs || []).length + (c.links || []).length : c.accounts.length;
    return `<tr><td><span class="acct" data-act="open" data-id="${c.id}">${esc(c.name)}</span>${c.ein || (c.tin && c.tin.last4) ? `<div class="small muted">${esc([c.ein, c.tin && c.tin.last4 ? (c.tin.kind || 'TIN') + ' •••' + c.tin.last4 : ''].filter(Boolean).join(' · '))}</div>` : ''}</td>
      <td>${FORMS[c.entity].short}${isInd(c) && (c.links || []).length ? ` <span class="small muted">· ${(c.links || []).length} linked</span>` : ''}</td><td>${c.year}</td><td class="n">${cnt}</td>
      <td>${cnt ? (e ? `<span class="conf none">${e} error${e > 1 ? 's' : ''}</span>` : '<span class="conf manual">ready for review</span>') : '<span class="muted">no TB yet</span>'}</td>
      <td class="small muted">${new Date(c.modified || c.created).toLocaleDateString()}</td>
      <td style="text-align:right"><button class="btn sm" data-act="open" data-id="${c.id}">Open</button>
      <button class="btn sm" data-act="rollfwd" data-id="${c.id}" title="Create ${c.year + 1} engagement with mappings and prior-year balances">Roll forward → ${c.year + 1}</button>
      <button class="btn sm" data-act="editclient" data-id="${c.id}">Settings</button>
      <button class="btn sm dan" data-act="delclient" data-id="${c.id}">Delete</button></td></tr>`;
  }).join('');
  const y = new Date().getFullYear() - 1;
  return `
  ${S.clients.length ? `<div class="card"><h2>Clients</h2><div class="scroll"><table class="tbl"><thead><tr><th>Client</th><th>Return</th><th>Year</th><th class="n">Accounts / docs</th><th>Status</th><th>Modified</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`
      : `<div class="card empty-state"><h2>Welcome to Ledgerwise TB</h2><p>Import a QuickBooks or Excel trial balance, map it to tax lines once, post adjusting entries, and get a tax-ready 1120-S, 1065, 1120 or Schedule C summary.</p><button class="btn pri" data-act="demo">Load a demo S corporation</button> <span class="muted">or add a client below</span></div>`}
  <div class="grid2">
    <div class="card"><h2>New client</h2>
      <div class="row" style="align-items:flex-end">
        <label class="f" style="flex:2">Client name<input id="nc-name" placeholder="e.g. Acme Plumbing, LLC"></label>
        <label class="f">Return<select id="nc-ent">${Object.values(FORMS).map(f => `<option value="${f.id}">${f.short} — ${f.entity}</option>`).join('')}</select></label>
        <label class="f" style="width:90px">Tax year<input id="nc-year" type="number" value="${y}"></label>
        <label class="f" style="flex:1">Client ID (optional)<input id="nc-ein" placeholder="internal ID"></label>
        <button class="btn pri" data-act="newclient">Create</button>
      </div>
      ${S.clients.length ? `<p class="small muted" style="margin-bottom:0">Want to explore first? <a href="#" data-act="demo">Load the demo S corporation</a>.</p>` : ''}
    </div>
    <div class="card"><h2>Backup &amp; storage</h2>
      <p class="small muted" style="margin-top:0">${S.store === 'cloud' ? 'Clients are saved privately to your Claude account and follow you across devices. Only you can see them.' : 'Clients are saved in this browser. Export a backup regularly.'} Learned mappings (${Object.keys(S.learned).length}) are reused for every new client.</p>
      <div class="row"><button class="btn" data-act="backup" ${S.clients.length ? '' : 'disabled'}>Export backup (.json)</button>
      <label class="btn">Restore from backup<input type="file" accept=".json" data-f="restore" hidden></label></div>
    </div>
  </div>`;
}

/* ---------- Import ---------- */
function viewImport(cl) {
  let res = '';
  if (S.impResult) {
    const r = S.impResult;
    res = `<div class="card" style="border-color:#9fd3cf"><h2>✓ Imported ${r.target === 'py' ? 'prior-year' : 'current-year'} balances from ${esc(r.fname)}</h2>
      <div class="row"><span><b>${r.matched}</b> matched existing accounts</span><span>·</span><span><b>${r.added}</b> new accounts (${r.newAccts.filter(a => a.code).length} auto-mapped)</span>${r.zeroed.length ? `<span>·</span><span><b>${r.zeroed.length}</b> accounts not in file set to zero</span>` : ''}</div>
      ${r.zeroed.length ? `<p class="small muted">Zeroed: ${r.zeroed.slice(0, 12).map(z => esc(z.name)).join(', ')}${r.zeroed.length > 12 ? '…' : ''}</p>` : ''}
      <div class="row" style="margin-top:10px"><button class="btn pri" data-act="view" data-v="tb" data-mode="review">Review mappings →</button><button class="btn" data-act="clearres">Import another file</button></div></div>`;
  }
  if (!S.imp) return res + `
    <div class="grid2">
    <div class="card"><h2>Import a trial balance</h2>
      <div class="row" style="margin-bottom:12px"><label class="f">Import into<select id="imp-target"><option value="cy">Current year — unadjusted balances</option><option value="py">Prior year — final balances</option></select></label></div>
      <label class="btn pri">Choose file (.xlsx, .xls, .csv)<input type="file" accept=".xlsx,.xls,.csv,.txt" data-f="impfile" hidden></label>
      <span class="small muted">&nbsp;${window.XLSX ? '' : 'Excel reader is loading… CSV works now.'}</span>
      <h3>…or paste from Excel</h3>
      <textarea id="imp-paste" rows="7" placeholder="Copy the account and debit/credit columns in Excel, then paste here"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn" data-act="parsepaste">Read pasted data</button></div>
    </div>
    <div class="card"><h2>Where to get the file</h2>
      <p><b>QuickBooks Online:</b> Reports → search “Trial Balance” → set the period to the tax year end → Accrual or Cash basis to match the return → Export → Export to Excel.</p>
      <p><b>QuickBooks Desktop:</b> Reports → Accountant &amp; Taxes → Trial Balance → set dates → Excel → Create New Worksheet. Account numbers like “1000 · Checking” are split out automatically.</p>
      <p><b>Client spreadsheets:</b> any layout with an account column and either Debit/Credit columns or one signed Balance column. You can adjust the columns after reading the file.</p>
      <p class="small muted">Re-importing updates balances in place and keeps every mapping, note and journal entry. Accounts are matched by number, then by name.</p>
    </div></div>`;
  const I = S.imp; const L = I.L; const ex = extractRows(I.grid, L);
  const ncol = Math.max(...I.grid.slice(0, 100).map(r => (r || []).length), 1);
  const colSel = (key, label, allowNone) => `<label class="f">${label}<select data-f="impcol" data-k="${key}">${allowNone ? '<option value="-1">(none)</option>' : ''}${Array.from({ length: ncol }, (_, c) => `<option value="${c}"${L[key] === c ? ' selected' : ''}>Column ${String.fromCharCode(65 + c)}${L.hdr >= 0 && I.grid[L.hdr] && I.grid[L.hdr][c] ? ' — ' + esc(String(I.grid[L.hdr][c]).slice(0, 18)) : ''}</option>`).join('')}</select></label>`;
  const byNum = {}, byName = {}; cl.accounts.forEach(a => { if (a.num) byNum[String(a.num).toLowerCase()] = 1; byName[normName((a.parent ? a.parent + ' ' : '') + a.name)] = 1; });
  const isMatch = x => (x.num && byNum[String(x.num).toLowerCase()]) || byName[normName((x.parent ? x.parent + ' ' : '') + x.name)];
  let matched = 0; ex.rows.forEach(x => { if (isMatch(x)) matched++; });
  const diff = r2(ex.totDr - ex.totCr);
  const asOf = reportDate(I.grid); const wantY = I.target === 'py' ? cl.year - 1 : cl.year;
  const dateWarn = asOf && !(asOf.getFullYear() === wantY && asOf.getMonth() === 11 && asOf.getDate() === 31)
    ? `<div class="issue warn"><span class="ic">!</span><div>This report is as of <b>${asOf.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</b>, not December 31, ${wantY}. That's fine for an interim or fiscal-year look — just re-import the year-end trial balance before preparing the return.</div></div>` : '';
  const prev = ex.rows.slice(0, 400).map(x => `<tr><td class="num">${esc(x.num)}</td><td>${x.parent ? `<span class="muted small">${esc(x.parent)} : </span>` : ''}${esc(x.name)}</td><td class="n">${x.bal > 0 ? fmt(x.bal) : ''}</td><td class="n">${x.bal < 0 ? fmt(-x.bal) : ''}</td><td>${isMatch(x) ? '<span class="conf manual">match</span>' : '<span class="conf learned">new</span>'}</td></tr>`).join('');
  return res + `<div class="card"><h2>Check columns — ${esc(I.fname)}</h2>
    <div class="row" style="align-items:flex-end">
      ${I.sheets && I.sheets.length > 1 ? `<label class="f">Sheet<select data-f="impsheet">${I.sheets.map(s => `<option${s === I.sheet ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>` : ''}
      <label class="f" style="width:110px">Header row<input type="number" min="0" value="${L.hdr + 1}" data-f="imphdr"></label>
      ${colSel('acct', 'Account name')}${colSel('num', 'Account #', true)}
      <label class="f">Amounts<select data-f="impmode"><option value="drcr"${L.bal < 0 ? ' selected' : ''}>Debit &amp; Credit columns</option><option value="bal"${L.bal >= 0 ? ' selected' : ''}>One signed balance column</option></select></label>
      ${L.bal < 0 ? colSel('dr', 'Debit') + colSel('cr', 'Credit') : colSel('bal', 'Balance (debit +)')}
      <label class="f">Import into<select data-f="imptarget"><option value="cy"${I.target === 'cy' ? ' selected' : ''}>Current year (unadjusted)</option><option value="py"${I.target === 'py' ? ' selected' : ''}>Prior year</option></select></label>
    </div>
    ${dateWarn ? '<div style="margin-top:12px">' + dateWarn + '</div>' : ''}
    <div class="kpis" style="margin-top:14px">
      <div class="kpi"><div class="k">Accounts found</div><div class="v">${ex.rows.length}</div></div>
      <div class="kpi"><div class="k">Total debits</div><div class="v">${fmt(ex.totDr)}</div></div>
      <div class="kpi"><div class="k">Total credits</div><div class="v">${fmt(ex.totCr)}</div></div>
      <div class="kpi"><div class="k">Difference</div><div class="v ${diff ? 'bad' : 'ok'}">${diff ? fmt(diff) : '✓ 0.00'}</div></div>
      <div class="kpi"><div class="k">Match existing</div><div class="v">${matched} / ${ex.rows.length}</div></div>
    </div>
    <div class="row" style="margin-bottom:10px"><button class="btn pri" data-act="doimport" ${ex.rows.length ? '' : 'disabled'}>Import ${ex.rows.length} accounts</button><button class="btn" data-act="cancelimp">Cancel</button>
    ${diff ? '<span class="small bad">The file is out of balance — check the columns, or import anyway and fix it on the Trial Balance.</span>' : ''}</div>
    <div class="scroll" style="max-height:440px;overflow:auto"><table class="tbl"><thead><tr><th>#</th><th>Account</th><th class="n">Debit</th><th class="n">Credit</th><th></th></tr></thead><tbody>${prev || '<tr><td colspan="5" class="muted">No rows found with these settings.</td></tr>'}</tbody></table></div></div>`;
}
function reportDate(grid) {
  for (const r of grid.slice(0, 8)) for (const v of r || []) {
    const t = String(v || ''); let m = t.match(/as of\s+(.+)$/i) || t.match(/(?:through|ending|-)\s*([A-Za-z]+\.? \d{1,2},? \d{4})\s*$/i);
    if (!m) m = t.match(/^\s*(?:january|february|march|april|may|june|july|august|september|october|november|december)\s*-\s*(\w+),?\s*(\d{4})\s*$/i) && [0, t.replace(/^.*-\s*(\w+),?\s*(\d{4}).*$/, '$1 1, $2')];
    if (m) { const d = new Date(m[1].replace(/(\d)(st|nd|rd|th)/, '$1')); if (!isNaN(d)) { if (!/\d{1,2},/.test(m[1])) d.setMonth(d.getMonth() + 1, 0); return d; } }
  }
  return null;
}
function loadGrid(grid, fname, extra) {
  grid = grid.filter(r => r && r.some(v => String(v ?? '').trim() !== ''));
  S.imp = Object.assign({ grid, L: detectLayout(grid), fname, target: ($('#imp-target') || {}).value || 'cy' }, extra || {});
  S.impResult = null; render();
}
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  const delim = (text.split('\n')[0].match(/\t/g) || []).length ? '\t' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
async function readFile(file) {
  const name = file.name;
  if (/\.(csv|txt)$/i.test(name) || !window.XLSX) {
    if (!/\.(csv|txt)$/i.test(name)) { toast('Excel reader is still loading — try again in a moment, or save as CSV.'); return; }
    loadGrid(parseCSV(await file.text()), name); return;
  }
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheet = wb.SheetNames.find(n => /trial/i.test(n)) || wb.SheetNames[0];
  S.wb = wb;
  loadGrid(XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, raw: true, defval: '' }), name, { sheets: wb.SheetNames, sheet });
}

/* ---------- Trial balance ---------- */
function tbFilter(cl, R) {
  const q = S.q.trim().toLowerCase();
  return cl.accounts.filter(a => {
    const b = R.bal[a.id]; const c = CODES[a.code];
    if (a.inactive && !b.unadj && !b.book && !b.py && !b.tax) return false;
    if (S.hideZero && !b.unadj && !b.book && !b.py && !b.tax && S.mode !== 'unmapped') return false;
    if (q && !(a.name.toLowerCase().includes(q) || (a.parent || '').toLowerCase().includes(q) || String(a.num).toLowerCase().includes(q) || (c && (c.t.toLowerCase().includes(q) || lineName(a.code, cl.entity).toLowerCase().includes(q))) || (a.note || '').toLowerCase().includes(q))) return false;
    switch (S.mode) {
      case 'review': return !a.code || (['rule', 'guess', 'learned', 'qbo'].includes(a.conf) && !a.rev);
      case 'unmapped': return !a.code;
      case 'bs': return c && ['A', 'L', 'Q'].includes(c.cls);
      case 'is': return c && ['R', 'X'].includes(c.cls);
      case 'adj': return b.adj || b.tje;
      case 'notes': return !!a.note;
    }
    return true;
  });
}
function viewTB(cl, R) {
  const f = cl.entity; const list = tbFilter(cl, R);
  const T = { py: 0, unadj: 0, adj: 0, book: 0, tje: 0, tax: 0 };
  cl.accounts.forEach(a => { const b = R.bal[a.id]; for (const k in T) T[k] += b[k]; });
  const opt = mapOptions(f, '__');
  const smap = typeof acctSupportMap === 'function' ? acctSupportMap(cl, R) : null;
  const rows = list.map(a => {
    const b = R.bal[a.id]; const d = b.book - b.py; const pct = b.py ? Math.round(d / Math.abs(b.py) * 100) : null;
    const cc = a.code ? canonCode(a.code, f) : '';
    const o = !a.code ? opt : cc ? opt.replace(`value="${cc}"`, `value="${cc}" selected`) : `<option value="${a.code}" selected>⚠ ${esc(CODES[a.code].t)} — not on ${FORMS[f].short}</option>` + opt;
    return `<tr id="r-${a.id}" class="${S.sel.has(a.id) ? 'sel' : ''}${S.flash === a.id ? ' flash' : ''}">
      <td><input type="checkbox" data-f="sel" data-id="${a.id}" ${S.sel.has(a.id) ? 'checked' : ''}></td>
      <td>${a.parent ? `<div class="small muted">${esc(a.parent)}</div>` : ''}<span class="num">${esc(a.num)}</span> <span class="acct" data-act="acct" data-id="${a.id}">${esc(a.name)}</span>${a.note ? ' <span class="note-dot" title="' + esc(a.note) + '">✎</span>' : ''}</td>
      <td><select class="map${a.code ? '' : ' empty'}" data-f="map" data-id="${a.id}">${o}</select>${a.code && !canonCode(a.code, f) ? `<div class="dest bad">Not on ${FORMS[f].short} — pick a line</div>` : ''}</td>
      <td><span class="conf ${a.code ? a.conf || 'manual' : 'none'}">${a.code ? CONF_LABEL[a.conf || 'manual'] : 'unmapped'}</span></td>
      <td class="n">${fmt(b.py)}</td><td class="n">${fmt(b.unadj)}</td>
      <td class="n">${b.adj ? `<a href="#" data-act="showadj" data-id="${a.id}">${fmt(b.adj)}</a>` : fmt(0)}</td>
      <td class="n"><b>${fmt(b.book)}</b></td>
      <td class="n">${b.tje ? `<a href="#" data-act="showadj" data-id="${a.id}" style="color:var(--tje)">${fmt(b.tje)}</a>` : fmt(0)}</td>
      <td class="n">${fmt(b.tax)}</td>
      <td class="n">${fmt(d, 0)}${pct !== null && Math.abs(d) >= 1 ? `<div class="small muted">${pct > 0 ? '+' : ''}${pct}%</div>` : ''}</td>
      <td style="text-align:center"><input type="checkbox" title="Reviewed" data-f="rev" data-id="${a.id}" ${a.rev ? 'checked' : ''}></td>${smap ? `<td style="white-space:nowrap">${supCell(cl, R, a, smap)}</td>` : ''}</tr>`;
  }).join('');
  const nrev = cl.accounts.filter(a => a.rev).length;
  const modes = [['all', 'All'], ['review', 'Needs review'], ['unmapped', 'Unmapped'], ['bs', 'Balance sheet'], ['is', 'Income statement'], ['adj', 'Adjusted'], ['notes', 'Has notes']];
  const bulk = S.sel.size ? `<div class="card" style="padding:10px 14px;background:#f0f8f7;border-color:#9fd3cf"><div class="row"><b>${S.sel.size} selected</b>
      <select id="bulk-map" class="map">${mapOptions(f, '')}</select><button class="btn sm pri" data-act="bulkmap">Map selected</button>
      <button class="btn sm" data-act="bulkrev">Mark reviewed</button><button class="btn sm" data-act="selnone">Clear selection</button></div></div>` : '';
  const ok = v => Math.abs(v) < 0.005;
  return `<div class="card" style="padding:12px 14px"><div class="row">
      <input id="tb-q" data-i="q" placeholder="Search accounts, numbers, tax lines, notes…" value="${esc(S.q)}" style="width:280px">
      <div class="chips">${modes.map(([k, t]) => `<span class="chip${S.mode === k ? ' on' : ''}" data-act="mode" data-m="${k}">${t}</span>`).join('')}</div>
      <label class="small"><input type="checkbox" data-f="hidezero" ${S.hideZero ? 'checked' : ''}> Hide zero</label>
      <span class="sp" style="flex:1"></span>
      <span class="small muted">${nrev}/${cl.accounts.length} reviewed</span>
      <button class="btn sm" data-act="coa">Chart of accounts</button><button class="btn sm" data-act="addacct">+ Account</button><button class="btn sm" data-act="exptb">Export CSV</button><button class="btn sm" data-act="copytb">Copy</button>
    </div></div>${bulk}
    <div class="card" style="padding:0"><div class="tbwrap"><table class="tbl sticky">
    <thead><tr><th><input type="checkbox" data-f="selall" ${list.length && list.every(a => S.sel.has(a.id)) ? 'checked' : ''}></th><th>Account</th><th>Tax mapping</th><th></th><th class="n">Prior year</th><th class="n">Unadjusted</th><th class="n">AJE / RJE</th><th class="n">Adjusted</th><th class="n">Tax-only</th><th class="n">Tax basis</th><th class="n">Change</th><th>✓</th>${smap ? '<th>Support</th>' : ''}</tr></thead>
    <tbody>${rows || `<tr><td colspan="13" class="empty-state">${cl.accounts.length ? 'No accounts match this filter.' : 'No accounts yet. <a href="#" data-act="view" data-v="import">Import a trial balance</a>.'}</td></tr>`}</tbody>
    <tfoot><tr><td></td><td colspan="3">Net (debits − credits) — whole trial balance</td>
      ${['py', 'unadj', 'adj', 'book', 'tje', 'tax'].map(k => `<td class="n ${ok(T[k]) ? 'ok' : 'bad'}">${ok(T[k]) ? '✓ 0.00' : fmt(T[k])}</td>`).join('')}<td></td><td></td>${smap ? '<td></td>' : ''}</tr></tfoot>
    </table></div></div>
    <p class="small muted">Amounts are debit-positive; credits show in (parentheses). AJE/RJE adjust book balances. Tax-only entries (TJE) flow to the return and appear on the M-1, but not on Schedule L.</p>`;
}

/* ---------- Journal entries ---------- */
function nextRef(cl, type) { const n = cl.entries.filter(e => e.type === type).map(e => +(e.ref.match(/(\d+)$/) || [0, 0])[1]); return type + '-' + ((n.length ? Math.max(...n) : 0) + 1); }
function viewJE(cl) {
  const acc = Object.fromEntries(cl.accounts.map(a => [a.id, a]));
  const ed = S.je ? jeEditor(cl) : '';
  const tot = e => e.lines.reduce((s, l) => s + (+l.d || 0), 0);
  const list = cl.entries.map(e => `<div class="card" style="padding:12px 14px">
      <div class="row"><span class="tag ${e.type}">${e.type}</span><b>${esc(e.ref)}</b><span class="muted">${esc(e.date || '')}</span><span>${esc(e.memo)}</span><span style="flex:1"></span>
      <span class="n" style="font-family:var(--mono)">${fmt(tot(e))}</span><button class="btn sm" data-act="editje" data-id="${e.id}">Edit</button><button class="btn sm dan" data-act="delje" data-id="${e.id}">Delete</button></div>
      <table class="tbl" style="margin-top:6px"><tbody>${e.lines.map(l => { const a = acc[l.a]; return `<tr><td style="padding-left:${l.c ? 30 : 8}px">${a ? esc(acctLabel(a)) : '<span class="bad">missing account</span>'}</td><td class="n" style="width:130px">${l.d ? fmt(+l.d) : ''}</td><td class="n" style="width:130px">${l.c ? fmt(+l.c) : ''}</td></tr>`; }).join('')}</tbody></table></div>`).join('');
  return `<div class="card" style="padding:12px 14px"><div class="row"><b>New entry:</b>
      <button class="btn sm" data-act="newje" data-t="AJE"><span class="tag AJE">AJE</span> Adjusting</button>
      <button class="btn sm" data-act="newje" data-t="RJE"><span class="tag RJE">RJE</span> Reclassifying</button>
      <button class="btn sm" data-act="newje" data-t="TJE"><span class="tag TJE">TJE</span> Tax-only</button>
      <span style="flex:1"></span>${cl.entries.length ? '<button class="btn sm" data-act="expje">Export entries CSV</button>' : ''}</div>
      <p class="small muted" style="margin:8px 0 0">AJEs and RJEs change book balances (give AJEs to the client to post). TJEs change only the tax basis — e.g. bonus depreciation over book — and show up automatically on the M-1.</p></div>
    ${ed}${list || (ed ? '' : '<div class="card empty-state">No entries yet.</div>')}`;
}
function jeEditor(cl) {
  const J = S.je; const dr = J.lines.reduce((s, l) => s + (+l.d || 0), 0), cr = J.lines.reduce((s, l) => s + (+l.c || 0), 0);
  const opts = sel => `<option value="">Select account…</option>` + cl.accounts.filter(a => !a.inactive || a.id === sel).map(a => `<option value="${a.id}"${a.id === sel ? ' selected' : ''}>${esc(acctLabel(a))}</option>`).join('') + `<option value="__new">+ New account…</option>`;
  return `<div class="card" style="border-color:#9fd3cf"><h2>${J.id ? 'Edit' : 'New'} <span class="tag ${J.type}">${J.type}</span> entry</h2>
    <div class="row" style="align-items:flex-end;margin-bottom:10px">
      <label class="f">Type<select data-f="jetype"><option value="AJE"${J.type === 'AJE' ? ' selected' : ''}>AJE — Adjusting</option><option value="RJE"${J.type === 'RJE' ? ' selected' : ''}>RJE — Reclassifying</option><option value="TJE"${J.type === 'TJE' ? ' selected' : ''}>TJE — Tax-only</option></select></label>
      <label class="f" style="width:100px">Reference<input id="je-ref" data-i="je" data-k="ref" value="${esc(J.ref)}"></label>
      <label class="f">Date<input type="date" id="je-date" data-i="je" data-k="date" value="${esc(J.date)}"></label>
      <label class="f" style="flex:1;min-width:240px">Description<input id="je-memo" data-i="je" data-k="memo" value="${esc(J.memo)}" placeholder="What and why"></label></div>
    <table class="tbl je-lines"><thead><tr><th>Account</th><th class="n">Debit</th><th class="n">Credit</th><th></th></tr></thead><tbody>
    ${J.lines.map((l, i) => `<tr><td><select data-f="jeacct" data-i2="${i}">${opts(l.a)}</select></td>
      <td class="n"><input id="je-d${i}" data-i="jeamt" data-k="d" data-i2="${i}" value="${l.d || ''}" inputmode="decimal"></td>
      <td class="n"><input id="je-c${i}" data-i="jeamt" data-k="c" data-i2="${i}" value="${l.c || ''}" inputmode="decimal"></td>
      <td><button class="btn sm" data-act="jedel" data-i2="${i}" ${J.lines.length <= 2 ? 'disabled' : ''}>✕</button></td></tr>`).join('')}
    </tbody><tfoot><tr><td><button class="btn sm" data-act="jeadd">+ Line</button></td><td class="n" id="je-tdr">${fmt(dr)}</td><td class="n" id="je-tcr">${fmt(cr)}</td><td id="je-diff" class="${r2(dr - cr) ? 'bad' : 'ok'}">${r2(dr - cr) ? 'Out ' + plain(Math.abs(dr - cr)) : '✓'}</td></tr></tfoot></table>
    <div class="row" style="margin-top:10px"><button class="btn pri" data-act="jesave">Save entry</button><button class="btn" data-act="jecancel">Cancel</button><span class="small muted">Tip: type an amount in Debit, then Tab — the balancing credit can be filled with “=” in the next line’s credit box.</span></div></div>`;
}

/* ---------- Tax return ---------- */
function viewTax(cl, R) {
  const f = cl.entity;
  const subs = [['P1', f === 'E' ? 'Schedule C' : 'Page 1'], ...(f === 'S' || f === 'P' ? [['K', 'Schedule K']] : []), ...(f !== 'E' ? [['L', 'Schedule L']] : []),
    ['M1', f === 'E' ? 'Book to tax' : 'M-1 reconciliation'], ...(f !== 'E' ? [['M2', 'M-2']] : []), ...(f === 'S' || f === 'P' ? [['K1', 'K-1 allocation']] : []), ['LD', 'Lead sheets']];
  if (!subs.find(s => s[0] === S.sub)) S.sub = 'P1';
  const distr = R.K['16d'] || R.K['19a'] || 0;
  const Lok = R.L ? Math.abs(R.L.TA[1] - R.L.TL[1]) <= 5 : null;
  const head = `<div class="kpis">
    <div class="kpi"><div class="k">Net income per books</div><div class="v">${fmtD(R.bookNI)}</div></div>
    <div class="kpi"><div class="k">${f === 'S' || f === 'P' ? 'Ordinary business income' : f === 'C' ? 'Taxable income (line 28)' : 'Net profit (line 31)'}</div><div class="v">${fmtD(R.p1[FORMS[f].incomeLine])}</div></div>
    ${f === 'S' || f === 'P' ? `<div class="kpi"><div class="k">Distributions</div><div class="v">${fmtD(distr)}</div></div>` : ''}
    ${R.L ? `<div class="kpi"><div class="k">Schedule L</div><div class="v ${Lok ? 'ok' : 'bad'}">${Lok ? '✓ balances' : 'Out ' + Math.round(R.L.TA[1] - R.L.TL[1]).toLocaleString()}</div></div>` : ''}
    <div class="kpi"><div class="k">M-1 reconciles</div><div class="v ${Math.abs(R.m1Diff) <= 5 ? 'ok' : 'bad'}">${Math.abs(R.m1Diff) <= 5 ? '✓ yes' : 'Off ' + Math.round(R.m1Diff).toLocaleString()}</div></div></div>`;
  const nav = `<div class="row" style="justify-content:space-between;margin-bottom:12px"><div class="subnav" style="margin:0">${subs.map(([k, t]) => `<button data-act="sub" data-s="${k}" class="${S.sub === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="row"><button class="btn sm" data-act="exptax">Export tax summary CSV</button><button class="btn sm" data-act="copytax">Copy for tax software</button></div></div>`;
  const body = { P1: taxP1, K: taxK, L: taxL, M1: taxM1, M2: taxM2, K1: taxK1, LD: taxLD }[S.sub](cl, R);
  const warn = R.unmapped.length ? `<div class="issue error"><span class="ic">!</span><div>${R.unmapped.length} account(s) aren't mapped, so they're left out of the return. <a href="#" data-act="view" data-v="tb" data-mode="unmapped">Map them →</a></div></div>` : '';
  return head + warn + nav + body;
}
function drillRows(cl, R, key, colspan, dec) {
  if (!S.open[key]) return '';
  const acc = Object.fromEntries(cl.accounts.map(a => [a.id, a]));
  const items = (R.detail[key] || []).filter(x => Math.abs(x.amt) >= 0.005);
  return items.map(x => `<tr class="drill"><td></td><td style="padding-left:26px"><span class="acct" data-act="acct" data-id="${x.id}">${esc(acctLabel(acc[x.id]))}</span> <span class="muted small">· ${esc(CODES[acc[x.id].code]?.t || '')}</span></td>${colspan ? '<td></td>'.repeat(colspan) : ''}<td class="n">${fmt(x.amt)}</td></tr>`).join('');
}
function lineRow(cl, R, key, l, label, amt, cls, extraCols) {
  const has = (R.detail[key] || []).some(x => Math.abs(x.amt) >= 0.005);
  return `<tr class="${cls || ''}${has ? ' click' : ''}" ${has ? `data-act="drill" data-k="${key}"` : ''}><td class="l">${l}</td><td>${has ? `<span class="caret">${S.open[key] ? '▾' : '▸'}</span>` : '<span class="caret"></span>'}${esc(label)}</td>${extraCols || ''}<td class="n">${fmtD(amt)}</td></tr>` + (has ? drillRows(cl, R, key, extraCols ? 1 : 0) : '');
}
function taxP1(cl, R) {
  const f = cl.entity; let h = '';
  PAGE1[f].forEach(([l, t, s]) => {
    const calc = typeof s === 'function'; const big = l === FORMS[f].incomeLine;
    h += lineRow(cl, R, 'P1:' + l, l, t, R.p1[l], big ? 'big' : calc ? 'calc' : '');
  });
  if (f === 'C') {
    const ti = Math.max(0, R.p1['28'] - r0(cl.nolDeduction || 0));
    h += `<tr><td class="l">29a</td><td>Net operating loss deduction <input type="number" data-f="nol" value="${cl.nolDeduction || 0}" style="width:120px;margin-left:8px"></td><td class="n">${fmtD(cl.nolDeduction || 0)}</td></tr>
      <tr class="calc"><td class="l">30</td><td>Taxable income (before special deductions, line 29b)</td><td class="n">${fmtD(ti)}</td></tr>
      <tr class="big"><td class="l">31</td><td>Estimated tax at 21%</td><td class="n">${fmtD(Math.round(ti * 0.21))}</td></tr>`;
  }
  const note = f === 'E' ? 'Line 30 (business use of home) and Part IV vehicle information are completed in the tax software.' : f === 'C' ? 'Dividends-received and other special deductions (line 29b) are completed in the tax software.' : '';
  const x = (R.detail['X'] || []).length ? `<p class="small muted">Items reported outside this form: ${R.notRepList.map(n => esc(n.a.name) + ' → ' + (n.d === 'NA' ? 'not applicable' : n.d.slice(2))).join('; ')}.</p>` : '';
  return `<div class="card" style="padding:0"><table class="tbl form-tbl"><thead><tr><th>Line</th><th>${FORMS[f].name}</th><th class="n">Amount</th></tr></thead><tbody>${h}</tbody></table></div>
    <p class="small muted">Click a line to see the accounts behind it. ${note}</p>${x}`;
}
function taxK(cl, R) {
  const f = cl.entity; let h = '';
  SCHK[f].forEach(([l, t, , kind]) => { h += lineRow(cl, R, l === '1' ? 'P1:' + FORMS[f].incomeLine : 'K:' + l, l, t + (kind === 'memo' ? '' : ''), R.K[l] || 0, kind === 'memo' ? '' : ''); });
  h += `<tr class="big"><td class="l">${f === 'S' ? '18' : 'Anl 1'}</td><td>${esc(FORMS[f].retIncLabel)}</td><td class="n">${fmtD(R.retIncome)}</td></tr>`;
  return `<div class="card" style="padding:0"><table class="tbl form-tbl"><thead><tr><th>Line</th><th>Schedule K — ${FORMS[f].short}</th><th class="n">Amount</th></tr></thead><tbody>${h}</tbody></table></div>
  <p class="small muted">Tax-exempt income, nondeductible expenses and distributions are memo items and don't enter the line ${f === 'S' ? '18' : '1 analysis'} total.</p>`;
}
function taxL(cl, R) {
  const f = cl.entity; let h = '';
  SCHL[f].forEach(([l, t, side]) => {
    if (side === 'TA' || side === 'TL') { const v = side === 'TA' ? R.L.TA : R.L.TL; h += `<tr class="calc"><td class="l">${l}</td><td>${esc(t)}</td><td class="n">${fmtD(v[0])}</td><td class="n">${fmtD(v[1])}</td></tr>`; return; }
    const key = 'L:' + l; const has = (R.detail[key] || []).some(x => Math.abs(x.amt) >= .005) || (l === FORMS[f].reLine);
    h += `<tr class="${has ? 'click' : ''}" ${has ? `data-act="drill" data-k="${key}"` : ''}><td class="l">${l}</td><td>${has ? `<span class="caret">${S.open[key] ? '▾' : '▸'}</span>` : '<span class="caret"></span>'}${esc(t)}</td><td class="n">${fmtD(R.L.beg[l])}</td><td class="n">${fmtD(R.L.end[l])}</td></tr>`;
    if (has && S.open[key]) {
      h += drillRows(cl, R, key, 1);
      if (l === FORMS[f].reLine) h += `<tr class="drill"><td></td><td style="padding-left:26px">Current-year net income per books</td><td class="n">${fmt(R.pyNI)}</td><td class="n">${fmt(R.bookNI)}</td></tr>`;
    }
  });
  const d0 = R.L.TA[0] - R.L.TL[0], d1 = R.L.TA[1] - R.L.TL[1];
  h += `<tr><td></td><td><b>Difference</b></td><td class="n ${Math.abs(d0) > 5 ? 'bad' : 'ok'}">${Math.abs(d0) > 5 ? fmtD(d0) : '✓'}</td><td class="n ${Math.abs(d1) > 5 ? 'bad' : 'ok'}">${Math.abs(d1) > 5 ? fmtD(d1) : '✓'}</td></tr>`;
  return `<div class="card" style="padding:0"><table class="tbl form-tbl"><thead><tr><th>Line</th><th>Schedule L — Balance sheets per books</th><th class="n">Beginning of year</th><th class="n">End of year</th></tr></thead><tbody>${h}</tbody></table></div>
  <p class="small muted">Book basis (AJE/RJE included, TJE excluded). ${f === 'P' ? "All equity accounts roll into line 21, partners' capital." : 'Current-year net income and distributions roll into retained earnings.'} Contra-asset lines show in parentheses.</p>`;
}
function taxM1(cl, R) {
  const f = cl.entity;
  let h = `<tr class="calc"><td>Net income (loss) per books</td><td class="n">${fmtD(R.bookNI)}</td></tr>`;
  R.m1.forEach(x => { h += `<tr><td style="padding-left:22px">${x.amt > 0 ? 'Add' : 'Less'}: ${esc(x.label)}</td><td class="n">${fmtD(x.amt)}</td></tr>`; });
  if (!R.m1.length) h += `<tr><td style="padding-left:22px" class="muted">No book-tax differences.</td><td></td></tr>`;
  const rd = r0(R.m1Diff);
  if (rd) h += `<tr><td style="padding-left:22px" class="${Math.abs(rd) > 5 ? 'bad' : 'muted'}">${Math.abs(rd) > 5 ? 'Unreconciled difference — check mappings' : 'Rounding to whole dollars'}</td><td class="n">${fmtD(rd)}</td></tr>`;
  h += `<tr class="big"><td>${esc(FORMS[f].retIncLabel)}</td><td class="n">${fmtD(R.retIncome)}</td></tr>`;
  return `<div class="card" style="padding:0"><table class="tbl form-tbl"><thead><tr><th>${f === 'E' ? 'Book income to Schedule C net profit' : 'Schedule M-1 support — reconciliation of book income to the return'}</th><th class="n">Amount</th></tr></thead><tbody>${h}</tbody></table></div>
  <p class="small muted">Each difference is generated from your mappings and tax-only entries — nothing is typed in. Assign them to the official M-1 lines in your tax software (e.g., meals and penalties are expenses on books not deducted; tax depreciation over book is a deduction not charged against book income).</p>`;
}
function taxM2(cl, R) {
  const m = R.m2; if (!m) return '';
  const h = m.rows.map(([l, t, v, inp]) => {
    let cell = fmtD(v);
    if (inp === 'input') cell = `<input type="number" data-f="m2" data-k="beg" value="${cl.m2.beg ?? v}" style="width:130px;text-align:right">`;
    if (inp === 'otherInc' || inp === 'otherDec') { const own = r0(cl.m2[inp] || 0); cell = `${own ? '' : ''}<input type="number" data-f="m2" data-k="${inp}" value="${own}" style="width:110px;text-align:right" title="Manual amount added to the computed figure"> ${fmtD(v)}`; }
    return `<tr class="${['6', '5', '4', '8', '9'].includes(l) && !inp && (l === m.rows[m.rows.length - 1][0] || /Combine|Add/.test(t)) ? 'calc' : ''}"><td class="l">${l}</td><td>${esc(t)}</td><td class="n">${cell}</td></tr>`;
  }).join('');
  const tie = m.tieTo ? `<p class="${Math.abs(m.end - m.tieTo[1]) > 5 ? 'bad' : 'ok'}">${Math.abs(m.end - m.tieTo[1]) > 5 ? `Ending balance doesn't tie to ${m.tieTo[0]} (${Math.round(m.tieTo[1]).toLocaleString()}).` : `✓ Ties to ${m.tieTo[0]}.`}</p>` : '';
  return `<div class="card" style="padding:0"><table class="tbl form-tbl"><thead><tr><th>Line</th><th>${esc(m.title)}</th><th class="n">Amount</th></tr></thead><tbody>${h}</tbody></table></div>${tie}
  <p class="small muted">${cl.entity === 'S' ? 'AAA beginning balance carries forward automatically when you roll the client forward. Distributions are limited to AAA; tax-exempt income goes to OAA, not AAA.' : 'Beginning balance defaults to Schedule L; override if the tax-basis capital differs.'}</p>`;
}
function taxK1(cl, R) {
  const f = cl.entity; const O = cl.owners || [];
  const tot = O.reduce((s, o) => s + (+o.pct || 0), 0);
  const ed = `<div class="card"><h2>${f === 'S' ? 'Shareholders' : 'Partners'}</h2>
    <table class="tbl"><thead><tr><th>Name</th><th class="n">Ownership %</th>${f === 'P' ? '<th class="n">Guaranteed payments</th>' : ''}<th></th></tr></thead><tbody>
    ${O.map((o, i) => `<tr><td><input data-f="own" data-k="name" data-i2="${i}" value="${esc(o.name)}" style="width:100%"></td><td class="n"><input type="number" step="0.0001" data-f="own" data-k="pct" data-i2="${i}" value="${o.pct}" style="width:110px;text-align:right"></td>${f === 'P' ? `<td class="n"><input type="number" data-f="own" data-k="gp" data-i2="${i}" value="${o.gp || 0}" style="width:120px;text-align:right"></td>` : ''}<td><button class="btn sm dan" data-act="delown" data-i2="${i}">Remove</button></td></tr>`).join('')}
    </tbody><tfoot><tr><td><button class="btn sm" data-act="addown">+ Add ${f === 'S' ? 'shareholder' : 'partner'}</button></td><td class="n ${Math.abs(tot - 100) < 0.0001 ? 'ok' : 'bad'}">${tot}%</td>${f === 'P' ? `<td class="n ${r0(O.reduce((s, o) => s + (+o.gp || 0), 0)) === r0(R.K['4a'] || 0) ? 'ok' : 'bad'}">${fmtD(O.reduce((s, o) => s + (+o.gp || 0), 0))} of ${fmtD(R.K['4a'] || 0)}</td>` : ''}<td></td></tr></tfoot></table></div>`;
  if (!O.length) return ed;
  const lines = SCHK[f].filter(([l]) => R.K[l]);
  const alloc = (amt, l) => {
    if (f === 'P' && l === '4a') return O.map(o => r0(+o.gp || 0));
    let left = r0(amt); return O.map((o, i) => { if (i === O.length - 1) return left; const v = r0(amt * (+o.pct || 0) / 100); left -= v; return v; });
  };
  const body = lines.map(([l, t]) => { const a = alloc(R.K[l], l); return `<tr><td class="l">${l}</td><td>${esc(t)}</td>${a.map(v => `<td class="n">${fmtD(v)}</td>`).join('')}<td class="n"><b>${fmtD(R.K[l])}</b></td></tr>`; }).join('');
  return ed + `<div class="card" style="padding:0"><div class="scroll"><table class="tbl form-tbl"><thead><tr><th>Line</th><th>K-1 item</th>${O.map(o => `<th class="n">${esc(o.name || '—')}<div class="small muted">${o.pct}%</div></th>`).join('')}<th class="n">Total</th></tr></thead><tbody>${body}</tbody></table></div></div>
  <p class="small muted">Pro-rata allocation by year-end ownership (rounding goes to the last owner). Distributions are allocated pro rata for reference — use actual amounts per owner. Mid-year ownership changes and special allocations are handled in the tax software.</p>`;
}
function leadData(cl, R) {
  const f = cl.entity; const acc = Object.fromEntries(cl.accounts.map(a => [a.id, a]));
  const titles = {}; PAGE1[f].forEach(([l, t]) => titles['P1:' + l] = (f === 'E' ? 'Sch C ' : 'Page 1 ') + 'line ' + l + ' — ' + t);
  (SCHK[f] || []).forEach(([l, t]) => titles['K:' + l] = 'Sch K line ' + l + ' — ' + t);
  (SCHL[f] || []).forEach(([l, t]) => titles['L:' + l] = 'Sch L line ' + l + ' — ' + t);
  titles.ND = 'Nondeductible expenses'; titles.TE = 'Tax-exempt income'; titles.X = 'Reported outside this return'; titles.DRAW = 'Owner draws';
  const order = Object.keys(titles);
  return Object.keys(R.detail).sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(k => ({ k, title: titles[k] || k, items: R.detail[k].filter(x => Math.abs(x.amt) >= .005).map(x => ({ a: acc[x.id], amt: x.amt, b: R.bal[x.id] })) })).filter(g => g.items.length);
}
function taxLD(cl, R) {
  return leadData(cl, R).map(g => `<div class="card" style="padding:0;margin-bottom:10px"><table class="tbl"><thead><tr><th>${esc(g.title)}</th><th class="n">Unadjusted</th><th class="n">Adjustments</th><th class="n">Tax-only</th><th class="n">On return</th></tr></thead><tbody>
    ${g.items.map(x => `<tr><td><span class="num">${esc(x.a.num)}</span> <span class="acct" data-act="acct" data-id="${x.a.id}">${esc(x.a.name)}</span></td><td class="n">${fmt(x.b.unadj)}</td><td class="n">${fmt(x.b.adj)}</td><td class="n">${fmt(x.b.tje)}</td><td class="n">${fmt(x.amt)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Total</td><td></td><td></td><td></td><td class="n">${fmt(g.items.reduce((s, x) => s + x.amt, 0))}</td></tr></tfoot></table></div>`).join('') + '<p class="small muted">Lead sheets show balances with the sign used on the return (income positive, deductions positive). Book-only Sch L lines use book balances.</p>';
}
function taxSummaryRows(cl, R) {
  const f = cl.entity; const rows = [['Section', 'Line', 'Description', 'Amount', 'Beginning of year']];
  PAGE1[f].forEach(([l, t]) => rows.push([f === 'E' ? 'Schedule C' : 'Page 1', l, t, R.p1[l] || 0, '']));
  if (SCHK[f]) { SCHK[f].forEach(([l, t]) => rows.push(['Schedule K', l, t, R.K[l] || 0, ''])); rows.push(['Schedule K', f === 'S' ? '18' : 'Analysis 1', FORMS[f].retIncLabel, R.retIncome, '']); }
  if (R.L) SCHL[f].forEach(([l, t, side]) => rows.push(['Schedule L', l, t, side === 'TA' ? R.L.TA[1] : side === 'TL' ? R.L.TL[1] : R.L.end[l], side === 'TA' ? R.L.TA[0] : side === 'TL' ? R.L.TL[0] : R.L.beg[l]]));
  rows.push(['M-1', '', 'Net income (loss) per books', r0(R.bookNI), '']);
  R.m1.forEach(x => rows.push(['M-1', '', x.label, x.amt, '']));
  if (R.m2) R.m2.rows.forEach(([l, t, v]) => rows.push(['M-2', l, t, v, '']));
  return rows;
}

/* ---------- Review ---------- */
function viewReview(cl, R, issues) {
  const ind = isInd(cl);
  const n = ind ? (cl.docs || []).filter(d => d.status !== 'na').length : cl.accounts.length, rv = ind ? (cl.docs || []).filter(d => d.status === 'received').length : cl.accounts.filter(a => a.rev).length;
  const ic = { error: '✕', warn: '!', info: 'i' };
  const list = issues.map(i => `<div class="issue ${i.sev}"><span class="ic">${ic[i.sev]}</span><div style="flex:1">${esc(i.msg)}</div>${i.view ? `<button class="btn sm" data-act="go" data-v="${i.view}" data-s="${i.sub || ''}" data-mode="${i.filter || ''}" data-supf="${i.supf || ''}" data-id="${i.acct || ''}">Go</button>` : ''}</div>`).join('');
  const e = issues.filter(i => i.sev === 'error').length, w = issues.filter(i => i.sev === 'warn').length;
  const log = (cl.log || []).slice(0, 20).map(l => `<tr><td class="small muted" style="white-space:nowrap">${new Date(l.t).toLocaleString()}</td><td>${esc(l.msg)}</td></tr>`).join('');
  return `<div class="kpis"><div class="kpi"><div class="k">Errors</div><div class="v ${e ? 'bad' : 'ok'}">${e}</div></div><div class="kpi"><div class="k">Warnings</div><div class="v">${w}</div></div>
    <div class="kpi"><div class="k">${ind ? 'Documents received' : 'Accounts reviewed'}</div><div class="v">${rv} / ${n}</div><div class="progress" style="margin-top:6px"><div style="width:${n ? rv / n * 100 : 0}%"></div></div></div>
    <div class="kpi"><div class="k">${ind ? 'Linked K-1s / Sch C' : 'Journal entries'}</div><div class="v">${ind ? (cl.links || []).length : cl.entries.length}</div></div></div>
    <div class="card"><h2>Review checklist</h2>${list || '<div class="issue info"><span class="ic">✓</span><div>No issues found. The trial balance is balanced, mapped and reconciled.</div></div>'}</div>
    <div class="card"><h2>Activity</h2>${log ? `<table class="tbl"><tbody>${log}</tbody></table>` : '<p class="muted">No activity yet.</p>'}</div>`;
}

/* ---------- Modal ---------- */
function renderModal() {
  const M = S.modal; const el = $('#modal');
  if (!M) { el.innerHTML = ''; return; }
  let h = '';
  if (M.type === 'confirm') h = `<h2>${esc(M.title)}</h2><p>${esc(M.text)}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-act="mclose">Cancel</button><button class="btn ${M.danger ? 'dan' : 'pri'}" data-act="mok">${esc(M.ok || 'OK')}</button></div>`;
  if (M.type === 'text') h = `<h2>${esc(M.title)}</h2><p class="small muted">Downloads aren't available here — select all and copy.</p><textarea rows="16" readonly>${esc(M.text)}</textarea><div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-act="mclose">Close</button></div>`;
  if (M.type === 'client') {
    const c = M.c;
    h = `<h2>Client settings</h2>
      <div class="row" style="align-items:flex-end">
        <label class="f" style="flex:2">Client name<input id="mc-name" value="${esc(c.name)}"></label>
        <label class="f">Return<select id="mc-ent">${Object.values(FORMS).map(f => `<option value="${f.id}"${f.id === c.entity ? ' selected' : ''}>${f.short} — ${f.entity}</option>`).join('')}</select></label>
        <label class="f" style="width:90px">Tax year<input id="mc-year" type="number" value="${c.year}"></label>
        <label class="f" style="flex:1">Client ID / reference<input id="mc-ein" value="${esc(c.ein || '')}" placeholder="Your own reference — not a tax ID"></label></div>
      ${typeof tinFieldHTML === 'function' && S.clients.includes(c) ? tinFieldHTML(c) : ''}
      ${c.entity === 'I' ? `<div class="row" style="align-items:flex-end;margin-top:10px">
        <label class="f" style="flex:1">Taxpayer<input id="mc-tp" value="${esc(c.tp || '')}"></label>
        <label class="f" style="flex:1">Spouse<input id="mc-sp" value="${esc(c.sp || '')}"></label>
        <label class="f">Filing status<select id="mc-fs">${['Single', 'MFJ', 'MFS', 'HOH', 'QSS'].map(f => `<option${c.fs === f ? ' selected' : ''}>${f}</option>`).join('')}</select></label></div>` : ''}
      <p class="small muted">Changing the return type keeps every mapping, entry and note — balances simply flow to the new form's lines. For an LLC taxed as an S corporation, choose 1120-S.</p>
      ${c.entity !== 'I' && S.clients.includes(c) ? `<div class="card" style="margin:6px 0 12px;padding:12px 14px;background:var(--bg)"><div class="row" style="justify-content:space-between"><div><b>Chart of accounts</b><div class="small muted">${c.accounts.filter(a => !a.inactive).length} active accounts · add, rename, renumber or retire accounts</div></div><button class="btn" data-act="coa">Edit chart of accounts</button></div>
        <div class="row" style="justify-content:space-between;margin-top:10px;padding-top:10px;border-top:1px solid var(--line)"><div><b>Year-end roll forward</b><div class="small muted">Start ${c.year + 1}: balance sheet carries forward, P&amp;L closes to retained earnings</div></div><button class="btn" data-act="rollfwd" data-id="${c.id}">Roll forward to ${c.year + 1}…</button></div></div>` : ''}
      <div class="row" style="justify-content:flex-end"><button class="btn" data-act="mclose">Cancel</button><button class="btn pri" data-act="saveclient">Save</button></div>`;
  }
  if (M.type === 'acct') {
    const cl = cur(); const a = M.a; const f = cl.entity; const R = S.R;
    const b = R && R.bal[a.id] || { unadj: 0, py: 0, adj: 0, tje: 0, book: 0, tax: 0 };
    const used = cl.entries.filter(e => e.lines.some(l => l.a === a.id));
    h = `<h2>${M.isNew ? 'Add account' : esc(acctLabel(a))}</h2>
      <div class="row" style="align-items:flex-end">
        <label class="f" style="width:110px">Account #<input id="ma-num" value="${esc(a.num)}"></label>
        <label class="f" style="flex:1">Name<input id="ma-name" value="${esc(a.name)}"></label></div>
      <div class="row" style="align-items:flex-end;margin-top:10px">
        <label class="f" style="flex:1">Tax mapping<select id="ma-code" class="map" style="max-width:none">${mapOptions(f, a.code)}</select></label>
        <label class="f" style="width:150px">Unadjusted (debit +)<input id="ma-unadj" type="number" step="0.01" value="${a.unadj || 0}"></label>
        <label class="f" style="width:150px">Prior year (debit +)<input id="ma-py" type="number" step="0.01" value="${a.py || 0}"></label></div>
      ${a.code && CODES[a.code] && lineName(a.code, f) !== CODES[a.code].t ? `<p class="small muted">Auto-mapped detail: ${esc(CODES[a.code].t)} — reported on ${esc(lineName(a.code, f))}</p>` : ''}
      <label class="f" style="margin-top:10px">Workpaper note<textarea id="ma-note" rows="3" style="font-family:inherit">${esc(a.note || '')}</textarea></label>
      <label class="small" style="display:block;margin-top:8px"><input type="checkbox" id="ma-rev" ${a.rev ? 'checked' : ''}> Reviewed</label>
      ${!M.isNew && typeof acctSupportHTML === 'function' ? acctSupportHTML(cl, a) : ''}
      ${!M.isNew ? `<h3>Balances</h3><table class="tbl"><tbody><tr><td>Unadjusted</td><td class="n">${fmt(b.unadj)}</td><td>AJE / RJE</td><td class="n">${fmt(b.adj)}</td><td>Adjusted</td><td class="n">${fmt(b.book)}</td></tr><tr><td>Tax-only</td><td class="n">${fmt(b.tje)}</td><td>Tax basis</td><td class="n">${fmt(b.tax)}</td><td>Prior year</td><td class="n">${fmt(b.py)}</td></tr></tbody></table>
      <h3>Entries affecting this account</h3>${used.length ? `<table class="tbl"><tbody>${used.map(e => { const amt = e.lines.filter(l => l.a === a.id).reduce((s, l) => s + (+l.d || 0) - (+l.c || 0), 0); return `<tr><td><span class="tag ${e.type}">${e.type}</span> ${esc(e.ref)}</td><td>${esc(e.memo)}</td><td class="n">${fmt(amt)}</td></tr>`; }).join('')}</tbody></table>` : '<p class="muted small">None.</p>'}` : ''}
      <div class="row" style="justify-content:space-between;margin-top:14px">
        <div>${!M.isNew ? `<button class="btn dan" data-act="delacct" ${used.length ? 'disabled title="Remove it from journal entries first"' : ''}>Delete account</button>` : ''}</div>
        <div class="row"><button class="btn" data-act="mclose">Cancel</button><button class="btn pri" data-act="saveacct">Save</button></div></div>`;
  }
  el.innerHTML = `<div class="modal-bg" data-act="mbg"><div class="modal" role="dialog">${h}</div></div>`;
}

/* ================= Actions ================= */
const ACT = {
  signout() { if (window.LW_SIGNOUT) window.LW_SIGNOUT(); },
  view(t) { S.view = t.dataset.v; if (t.dataset.mode) S.mode = t.dataset.mode; S.sel.clear(); render(); window.scrollTo(0, 0); },
  go(t) {
    S.view = t.dataset.v; if (t.dataset.s) S.sub = t.dataset.s; if (t.dataset.mode) { S.mode = t.dataset.mode; S.q = ''; }
    if (t.dataset.id) { S.mode = 'all'; S.hideZero = false; S.q = ''; S.flash = t.dataset.id; }
    render(); if (t.dataset.id) { const r = document.getElementById('r-' + t.dataset.id); if (r) r.scrollIntoView({ block: 'center' }); setTimeout(() => S.flash = null, 1700); } else window.scrollTo(0, 0);
  },
  open(t) { S.cur = t.dataset.id; S.view = homeView(cur()); S.sel.clear(); S.open = {}; S.imp = null; S.impResult = null; lsSave(); render(); },
  demo() {
    const c = demoClient(); c.pbc = defaultPBC(c); S.clients.push(c); touch(c, 'Demo client created');
    if (typeof demoSupport === 'function') demoSupport(c);
    const h = demoHousehold(c); S.clients.push(h); touch(h, 'Demo household created');
    S.cur = c.id; S.view = 'tb'; S.mode = 'all'; render(); toast('Demo loaded: an S corp plus its owner’s 1040 (Dana Whitfield), linked by K-1.');
  },
  newclient() {
    const name = $('#nc-name').value.trim(); if (!name) { toast('Enter a client name'); $('#nc-name').focus(); return; }
    if (looksLikeTin($('#nc-ein').value)) { toast('That looks like an EIN or SSN. Add tax IDs in Client settings → Tax ID, where they are protected.'); return; }
    const c = newClient({ name, entity: $('#nc-ent').value, year: $('#nc-year').value, ein: $('#nc-ein').value.trim() });
    if (c.entity === 'I') { c.tp = name; c.pbc = defaultPBC(c); } else c.pbc = defaultPBC(c);
    S.clients.push(c); S.cur = c.id; S.view = homeView(c); touch(c, 'Client created'); render();
  },
  editclient(t, e) { if (e) e.preventDefault(); const c = S.clients.find(x => x.id === t.dataset.id); S.modal = { type: 'client', c }; renderModal(); },
  saveclient() {
    const c = S.modal.c; const name = $('#mc-name').value.trim(); if (!name) { toast('Enter a client name'); return; }
    if (looksLikeTin($('#mc-ein').value)) { toast('That looks like an EIN or SSN. Put tax ID numbers in the Tax ID field instead, where they are protected.'); $('#mc-ein').focus(); return; }
    const ent = $('#mc-ent').value; const changed = ent !== c.entity;
    if ((ent === 'I') !== (c.entity === 'I')) { toast('Individual and business clients can\'t be converted into each other — create a new client instead.'); return; }
    Object.assign(c, { name, entity: ent, year: +$('#mc-year').value || c.year, ein: $('#mc-ein').value.trim() });
    if (ent === 'I') Object.assign(c, { tp: $('#mc-tp').value.trim(), sp: $('#mc-sp').value.trim(), fs: $('#mc-fs').value });
    if (changed) { c.m2 = { beg: null, otherInc: 0, otherDec: 0 }; S.sub = 'P1'; }
    S.modal = null; touch(c, changed ? 'Changed return type to ' + FORMS[ent].short : 'Updated client settings'); render();
    if (changed) toast('Now preparing ' + FORMS[ent].name + '. Mappings and entries were kept.');
  },
  rollfwd(t) {
    const c = S.clients.find(x => x.id === t.dataset.id);
    const ex = S.clients.find(x => x.name === c.name && x.year === c.year + 1);
    const go = () => { const n = isInd(c) ? rollForwardIndiv(c, S.clients) : rollForwardBiz(c, compute(c)); S.clients.push(n); S.cur = n.id; S.view = homeView(n); S.imp = null; S.impResult = null; touch(n); render(); toast(isInd(n) ? `Created ${n.year}. Last year's documents are listed as expected, with prior-year amounts for comparison.` : `Created ${n.year}. Prior-year balances and mappings carried over — now import the ${n.year} trial balance.`); };
    if (ex) { S.modal = { type: 'confirm', title: 'Roll forward again?', text: `${c.name} already has a ${c.year + 1} engagement. Create another copy?`, ok: 'Create copy', fn: go }; renderModal(); } else go();
  },
  delclient(t) {
    const c = S.clients.find(x => x.id === t.dataset.id);
    S.modal = { type: 'confirm', danger: true, ok: 'Delete client', title: 'Delete ' + c.name + ' (' + c.year + ')?', text: 'This removes the trial balance, mappings, entries and notes for this year. Export a backup first if you might need it.', fn: () => { S.clients = S.clients.filter(x => x !== c); if (S.cur === c.id) S.cur = null; cloud.dirty.add('c_' + c.id); touch(null); render(); } };
    renderModal();
  },
  backup() { download(`ledgerwise-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'ledgerwise', v: 1, clients: S.clients, learned: S.learned }, null, 1)); },
  parsepaste() { const t = $('#imp-paste').value; if (!t.trim()) { toast('Paste some rows first'); return; } loadGrid(parseCSV(t), 'pasted data'); },
  doimport() {
    const cl = cur(); const I = S.imp; const ex = extractRows(I.grid, I.L);
    const res = applyImport(cl, ex.rows, I.target, S.learned);
    S.impResult = Object.assign(res, { fname: I.fname, target: I.target }); S.imp = null;
    touch(cl, `Imported ${ex.rows.length} ${I.target === 'py' ? 'prior-year' : 'current-year'} balances from ${I.fname}`); render(); window.scrollTo(0, 0);
  },
  cancelimp() { S.imp = null; render(); },
  clearres() { S.impResult = null; render(); },
  mode(t) { S.mode = t.dataset.m; render(); },
  acct(t, e) { e.preventDefault(); const a = cur().accounts.find(x => x.id === t.dataset.id); S.modal = { type: 'acct', a }; renderModal(); },
  addacct() { S.modal = { type: 'acct', isNew: true, a: { id: uid('a'), num: '', name: '', unadj: 0, py: 0, code: '', conf: 'manual', note: '', rev: false } }; renderModal(); },
  saveacct() {
    const cl = cur(); const M = S.modal; const a = M.a;
    const name = $('#ma-name').value.trim(); if (!name) { toast('Account name is required'); return; }
    let code = $('#ma-code').value;
    if (sameLine(code, a.code, cur().entity)) code = a.code; // same return line: keep the more detailed mapping
    if (code !== a.code) { a.conf = 'manual'; if (code) { S.learned[normName((a.parent ? a.parent + ' ' : '') + name)] = code; markLearned(); } }
    Object.assign(a, { num: $('#ma-num').value.trim(), name, code, unadj: r2(parseNum($('#ma-unadj').value) || 0), py: r2(parseNum($('#ma-py').value) || 0), note: $('#ma-note').value, rev: $('#ma-rev').checked });
    if (M.isNew) { cl.accounts.push(a); sortAccounts(cl); }
    S.modal = null; touch(cl, (M.isNew ? 'Added' : 'Edited') + ' account ' + name);
    if (M.cb) M.cb(a);
    render();
  },
  delacct() { const cl = cur(); const a = S.modal.a; cl.accounts = cl.accounts.filter(x => x !== a); S.modal = null; touch(cl, 'Deleted account ' + a.name); render(); },
  mclose() { S.modal = null; renderModal(); },
  mbg(t, e) { if (e.target === t) { S.modal = null; renderModal(); } },
  mok() { const fn = S.modal.fn; S.modal = null; renderModal(); fn && fn(); },
  bulkmap() { const cl = cur(); const code = $('#bulk-map').value; cl.accounts.forEach(a => { if (S.sel.has(a.id)) { if (!sameLine(code, a.code, cl.entity)) a.code = code; a.conf = 'manual'; a.rev = !!code; if (code) S.learned[learnKey(a)] = a.code; } }); markLearned(); touch(cl, `Mapped ${S.sel.size} accounts`); S.sel.clear(); render(); },
  bulkrev() { const cl = cur(); cl.accounts.forEach(a => { if (S.sel.has(a.id)) a.rev = true; }); touch(cl, `Marked ${S.sel.size} accounts reviewed`); S.sel.clear(); render(); },
  selnone() { S.sel.clear(); render(); },
  showadj(t, e) { e.preventDefault(); ACT.acct(t, e); },
  exptb() {
    const cl = cur(); const R = S.R;
    const rows = [['Acct #', 'Account', 'Tax line', 'Flows to', 'Prior year', 'Unadjusted', 'AJE/RJE', 'Adjusted', 'Tax-only', 'Tax basis', 'Reviewed', 'Note']];
    cl.accounts.forEach(a => { const b = R.bal[a.id]; rows.push([a.num, a.name, a.code ? lineName(a.code, cl.entity) : '', a.code ? destLabel(a.code, cl.entity) : '', plain(b.py), plain(b.unadj), plain(b.adj), plain(b.book), plain(b.tje), plain(b.tax), a.rev ? 'Y' : '', a.note || '']); });
    download(`${slug(cl.name)}_${cl.year}_trial_balance.csv`, toCSV(rows));
  },
  copytb() { const cl = cur(); const R = S.R; const rows = [['Acct #', 'Account', 'Tax line', 'Prior year', 'Unadjusted', 'AJE/RJE', 'Adjusted', 'Tax-only', 'Tax basis']]; cl.accounts.forEach(a => { const b = R.bal[a.id]; rows.push([a.num, a.name, a.code ? lineName(a.code, cl.entity) : '', plain(b.py), plain(b.unadj), plain(b.adj), plain(b.book), plain(b.tje), plain(b.tax)]); }); copyText(toTSV(rows)); },
  exptax() { const cl = cur(); download(`${slug(cl.name)}_${cl.year}_${FORMS[cl.entity].short.replace(/\W/g, '')}_tax_summary.csv`, toCSV(taxSummaryRows(cl, S.R))); },
  copytax() { copyText(toTSV(taxSummaryRows(cur(), S.R).filter((r, i) => i === 0 || r[3]))); },
  expje() {
    const cl = cur(); const acc = Object.fromEntries(cl.accounts.map(a => [a.id, a]));
    const rows = [['Ref', 'Type', 'Date', 'Description', 'Acct #', 'Account', 'Debit', 'Credit']];
    cl.entries.forEach(e => e.lines.forEach(l => rows.push([e.ref, e.type, e.date, e.memo, acc[l.a]?.num || '', acc[l.a]?.name || '', l.d ? plain(l.d) : '', l.c ? plain(l.c) : ''])));
    download(`${slug(cl.name)}_${cl.year}_journal_entries.csv`, toCSV(rows));
  },
  sub(t) { S.sub = t.dataset.s; render(); },
  drill(t) { const k = t.dataset.k; S.open[k] = !S.open[k]; render(); },
  newje(t) { const cl = cur(); S.je = { type: t.dataset.t, ref: nextRef(cl, t.dataset.t), date: cl.year + '-12-31', memo: '', lines: [{ a: '', d: '', c: '' }, { a: '', d: '', c: '' }] }; render(); setTimeout(() => $('#je-memo') && $('#je-memo').focus(), 0); },
  editje(t) { const e = cur().entries.find(x => x.id === t.dataset.id); S.je = JSON.parse(JSON.stringify(e)); render(); window.scrollTo(0, 0); },
  delje(t) { const cl = cur(); const e = cl.entries.find(x => x.id === t.dataset.id); S.modal = { type: 'confirm', danger: true, ok: 'Delete', title: 'Delete ' + e.ref + '?', text: e.memo || 'This entry will be removed.', fn: () => { cl.entries = cl.entries.filter(x => x !== e); touch(cl, 'Deleted ' + e.ref); render(); } }; renderModal(); },
  jeadd() { S.je.lines.push({ a: '', d: '', c: '' }); render(); },
  jedel(t) { S.je.lines.splice(+t.dataset.i2, 1); render(); },
  jecancel() { S.je = null; render(); },
  jesave() {
    const cl = cur(); const J = S.je;
    const lines = J.lines.map(l => ({ a: l.a, d: r2(parseNum(l.d) || 0), c: r2(parseNum(l.c) || 0) })).filter(l => l.a && (l.d || l.c));
    if (J.lines.some(l => !l.a && (parseNum(l.d) || parseNum(l.c)))) { toast('Pick an account for every line with an amount'); return; }
    if (lines.length < 2) { toast('An entry needs at least two lines'); return; }
    const dr = r2(lines.reduce((s, l) => s + l.d, 0)), cr = r2(lines.reduce((s, l) => s + l.c, 0));
    if (dr !== cr) { toast(`Entry is out of balance by ${plain(Math.abs(dr - cr))}`); return; }
    if (!dr) { toast('Entry has no amounts'); return; }
    const e = { id: J.id || uid('e'), ref: J.ref || nextRef(cl, J.type), type: J.type, date: J.date, memo: J.memo, lines };
    const i = cl.entries.findIndex(x => x.id === e.id); if (i >= 0) cl.entries[i] = e; else cl.entries.push(e);
    const ord = { AJE: 1, RJE: 2, TJE: 3 }; cl.entries.sort((a, b) => ord[a.type] - ord[b.type] || a.ref.localeCompare(b.ref, undefined, { numeric: true }));
    S.je = null; touch(cl, `${i >= 0 ? 'Edited' : 'Posted'} ${e.ref}: ${e.memo}`); render(); toast(e.ref + ' saved');
  },
  addown() { const cl = cur(); cl.owners.push({ id: uid('o'), name: '', pct: 0, gp: 0 }); touch(cl); render(); },
  delown(t) { const cl = cur(); cl.owners.splice(+t.dataset.i2, 1); touch(cl); render(); },
};
const CHG = {
  client(t) { if (!t.value) return; S.cur = t.value; S.sel.clear(); S.open = {}; S.imp = null; S.impResult = null; S.je = null; S.view = homeView(cur()); lsSave(); render(); },
  map(t) {
    const cl = cur(); const a = cl.accounts.find(x => x.id === t.dataset.id);
    if (sameLine(t.value, a.code, cl.entity)) { a.conf = 'manual'; a.rev = true; touch(cl); render(); return; }
    a.code = t.value; a.conf = 'manual'; a.rev = !!t.value;
    if (t.value) { S.learned[learnKey(a)] = t.value; markLearned(); }
    touch(cl, `Mapped ${a.name} → ${t.value ? lineName(t.value, cl.entity) : 'unmapped'}`); render();
  },
  rev(t) { const cl = cur(); const a = cl.accounts.find(x => x.id === t.dataset.id); a.rev = t.checked; touch(cl); render(); },
  sel(t) { if (t.checked) S.sel.add(t.dataset.id); else S.sel.delete(t.dataset.id); render(); },
  selall(t) { const list = tbFilter(cur(), S.R); list.forEach(a => t.checked ? S.sel.add(a.id) : S.sel.delete(a.id)); render(); },
  hidezero(t) { S.hideZero = t.checked; render(); },
  impfile(t) { const f = t.files[0]; if (f) readFile(f).catch(err => toast('Could not read that file: ' + (err.message || err))); },
  restore(t) {
    const f = t.files[0]; if (!f) return;
    f.text().then(txt => {
      const d = JSON.parse(txt); if (!d || !Array.isArray(d.clients)) throw new Error('not a Ledgerwise backup');
      let n = 0; d.clients.forEach(c => { const i = S.clients.findIndex(x => x.id === c.id); if (i >= 0) S.clients[i] = c; else S.clients.push(c); cloud.dirty.add('c_' + c.id); n++; });
      Object.assign(S.learned, d.learned || {}); markLearned(); touch(null); render(); toast(`Restored ${n} client${n === 1 ? '' : 's'}`);
    }).catch(err => toast('Restore failed: ' + (err.message || err)));
  },
  impcol(t) { S.imp.L[t.dataset.k] = +t.value; render(); },
  imphdr(t) { S.imp.L.hdr = Math.max(-1, (+t.value || 0) - 1); render(); },
  impmode(t) { const L = S.imp.L; if (t.value === 'bal') { L.bal = L.dr >= 0 ? L.dr : 1; } else { L.bal = -1; if (L.dr < 0) L.dr = 1; if (L.cr < 0) L.cr = 2; } render(); },
  imptarget(t) { S.imp.target = t.value; render(); },
  impsheet(t) { const ws = S.wb.Sheets[t.value]; S.imp.sheet = t.value; const g = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }).filter(r => r && r.some(v => String(v ?? '').trim() !== '')); S.imp.grid = g; S.imp.L = detectLayout(g); render(); },
  jetype(t) { S.je.type = t.value; if (!S.je.id) S.je.ref = nextRef(cur(), t.value); render(); },
  jeacct(t) {
    const i = +t.dataset.i2;
    if (t.value === '__new') { t.value = S.je.lines[i].a || ''; S.modal = { type: 'acct', isNew: true, a: { id: uid('a'), num: '', name: '', unadj: 0, py: 0, code: '', conf: 'manual', note: '', rev: false }, cb: a => { S.je.lines[i].a = a.id; } }; renderModal(); return; }
    S.je.lines[i].a = t.value;
  },
  nol(t) { const cl = cur(); cl.nolDeduction = Math.max(0, parseNum(t.value) || 0); touch(cl); render(); },
  m2(t) { const cl = cur(); const v = t.value === '' ? null : parseNum(t.value); cl.m2[t.dataset.k] = (t.dataset.k === 'beg') ? v : (v || 0); touch(cl, 'Updated M-2 ' + t.dataset.k); render(); },
  own(t) { const cl = cur(); const o = cl.owners[+t.dataset.i2]; const k = t.dataset.k; o[k] = k === 'name' ? t.value : (parseNum(t.value) || 0); touch(cl); render(); },
};
const INP = {
  q(t) { S.q = t.value; render(); },
  je(t) { S.je[t.dataset.k] = t.value; },
  jeamt(t) {
    const i = +t.dataset.i2, k = t.dataset.k; const J = S.je;
    if (t.value.trim() === '=') { // fill balancing amount
      const others = J.lines.reduce((s, l, j) => j === i ? s : s + (parseNum(l.d) || 0) - (parseNum(l.c) || 0), 0);
      const need = k === 'd' ? -others : others; t.value = need > 0 ? plain(need) : '';
    }
    J.lines[i][k] = t.value; if (t.value) J.lines[i][k === 'd' ? 'c' : 'd'] = '';
    const other = document.getElementById(`je-${k === 'd' ? 'c' : 'd'}${i}`); if (t.value && other) other.value = '';
    const dr = J.lines.reduce((s, l) => s + (parseNum(l.d) || 0), 0), cr = J.lines.reduce((s, l) => s + (parseNum(l.c) || 0), 0);
    $('#je-tdr').innerHTML = fmt(dr); $('#je-tcr').innerHTML = fmt(cr);
    const d = $('#je-diff'); d.className = r2(dr - cr) ? 'bad' : 'ok'; d.textContent = r2(dr - cr) ? 'Out ' + plain(Math.abs(dr - cr)) : '✓';
  },
};
document.addEventListener('click', e => { const t = e.target.closest('[data-act]'); if (!t || t.disabled) return; if (t.tagName === 'A') e.preventDefault(); const fn = ACT[t.dataset.act]; if (fn) fn(t, e); });
document.addEventListener('change', e => { const t = e.target.closest('[data-f]'); if (t && CHG[t.dataset.f]) CHG[t.dataset.f](t, e); });
document.addEventListener('input', e => { const t = e.target.closest('[data-i]'); if (t && INP[t.dataset.i]) INP[t.dataset.i](t, e); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.modal) { S.modal = null; renderModal(); } if (e.key === 'Enter' && e.target.id === 'nc-name') ACT.newclient(); });
document.addEventListener('dragover', e => { if (S.view === 'import') e.preventDefault(); });
document.addEventListener('drop', e => { if (S.view !== 'import') return; e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) readFile(f).catch(err => toast('Could not read that file: ' + (err.message || err))); });
window.addEventListener('load', () => { if (S.view === 'import' && !S.imp) render(); });

