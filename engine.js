/* Ledgerwise TB — calculation engine (no DOM) */
const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const r0 = x => Math.round(x);
const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const normName = s => String(s || '').toLowerCase().replace(/^[\d\-.]+\s*[·\-–:]?\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim();

function parseNum(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  let s = String(v).trim();
  if (!s) return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  s = s.replace(/[$,\s]/g, '');
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  const n = s === "" ? NaN : Number(s);
  if (!isFinite(n)) return NaN;
  return neg ? -n : n;
}

/* ---------- Client model ---------- */
function newClient({ name, entity, year, ein }) {
  return {
    id: uid('c'), name: name || 'New client', entity: entity || 'S', year: +year || new Date().getFullYear() - 1, ein: ein || '',
    accounts: [], entries: [], owners: [], m2: { beg: null, otherInc: 0, otherDec: 0 }, nolDeduction: 0,
    pbc: [], signoffs: {}, notes: [],
    ...(entity === 'I' ? { tp: '', sp: '', fs: 'MFJ', docs: [], rentals: [], schc: [], links: [] } : {}),
    created: Date.now(), modified: Date.now(), log: [],
  };
}

function balances(cl) {
  const b = {};
  cl.accounts.forEach(a => { b[a.id] = { unadj: +a.unadj || 0, adj: 0, tje: 0, py: +a.py || 0 }; });
  cl.entries.forEach(e => e.lines.forEach(l => {
    const x = b[l.a]; if (!x) return;
    const amt = (+l.d || 0) - (+l.c || 0);
    if (e.type === 'TJE') x.tje += amt; else x.adj += amt;
  }));
  Object.values(b).forEach(x => { x.adj = r2(x.adj); x.tje = r2(x.tje); x.book = r2(x.unadj + x.adj); x.tax = r2(x.book + x.tje); });
  return b;
}

/* ---------- Auto-mapping ---------- */
function classHints(name) {
  const n = name.toLowerCase();
  const h = { notA: false, wantL: false };
  if (/expense|\bexp\b|fuel|cost|fees?\b|repair|rent|lease|insurance|maint|suppl|tax/.test(n) && !/prepaid|accum|deposit|inventory|payable/.test(n)) h.notA = true;
  if (/payable|\bloan\b|loans\b|note[s]?\b|liabilit|credit card|accrued|line of credit/.test(n) && !/(loan|note)s? (to|receivable)|\bloan to\b|insurance/.test(n)) h.wantL = true;
  return h;
}
function compatible(code, h, bal) {
  const c = CODES[code]; if (!c) return false;
  if (h.notA && c.cls === 'A' && code !== 'a_allow') return false;
  if (h.wantL && c.cls !== 'L' && code !== 'a_loanown') return false;
  if (bal) { // revenue must carry a credit, expenses a debit
    if (c.cls === 'R' && code !== 'rev_returns' && bal > 0) return false;
    if (c.cls === 'X' && bal < 0) return false;
  }
  return true;
}
const COGS_PARENT = /direct (labor|cost|staffing|job)|cost of (goods|sales|revenue|services)|\bcogs\b|job cost/;
const LABOR_CODES = ['exp_wages', 'exp_taxes', 'exp_insur', 'exp_pension', 'exp_benefits', 'exp_contract', 'exp_officer'];
function autoMap(name, num, bal, learned, parent) {
  const key = normName((parent ? parent + ' ' : '') + name);
  if (learned && learned[key] && CODES[learned[key]]) return { code: learned[key], conf: 'learned' };
  const n = String(name).toLowerCase(); const par = String(parent || '').toLowerCase();
  const h = classHints(n);
  for (const [re, code0] of RULES) {
    if (!re.test(n)) continue;
    let code = code0;
    if (code === 'OWNERLOAN') {
      if (/(to|receivable|due from)/.test(n) && !/from (shareholder|officer|partner|member|owner)/.test(n)) code = 'a_loanown';
      else if (/(from|payable|due to)/.test(n)) code = 'l_loanown';
      else code = bal > 0 ? 'a_loanown' : 'l_loanown';
    }
    if (!compatible(code, h, bal)) continue;
    if (par && COGS_PARENT.test(par) && CODES[code].cls !== 'X') continue;   // under Cost of Goods Sold, never a balance-sheet line
    if (par && COGS_PARENT.test(par) && CODES[code].cls === 'X' && !code.startsWith('cogs')) code = LABOR_CODES.includes(code) ? 'cogs_labor' : 'cogs_other';
    return { code, conf: 'rule' };
  }
  // parent name alone can still identify the section (e.g. "Cost of Goods Sold:Freight")
  if (par && COGS_PARENT.test(par) && bal >= 0) return { code: 'cogs_other', conf: 'rule' };
  if (par && /\b(sales|revenue|income)\b/.test(par) && !/cost|expense/.test(par) && bal <= 0) return { code: 'rev_sales', conf: 'rule' };
  if (par && /fixed asset|property,? (plant|and equipment)|\bpp&?e\b/.test(par) && !/accum/.test(n)) return { code: 'a_dep', conf: 'rule' };
  return { code: '', conf: '' };
}
/* Fill accounts no rule could map, using the chart's own numbering:
   1) nearest confidently-mapped account in the same number block (e.g. 100xx bank accounts)
   2) the class most accounts with the same leading digit were mapped to in THIS chart */
const GENERIC = { A: 'a_othcur', L: 'l_othcur', Q: 'e_re', R: 'rev_other', X: 'exp_other' };
function numKey(num, len) { const d = String(num || '').replace(/\D/g, ''); return d ? d.padEnd(len, '0') : ''; }
function inferByNumber(cl, targets) {
  const len = Math.max(...cl.accounts.map(a => String(a.num || '').replace(/\D/g, '').length), 0);
  if (!len) return;
  const conf = cl.accounts.filter(a => a.code && ['rule', 'learned', 'manual'].includes(a.conf) && a.num).map(a => ({ a, k: numKey(a.num, len) })).sort((x, y) => x.k.localeCompare(y.k));
  const byDigit = {};
  conf.forEach(({ a, k }) => { const c = CODES[a.code].cls; const d = k[0]; byDigit[d] = byDigit[d] || {}; byDigit[d][c] = (byDigit[d][c] || 0) + 1; });
  targets.forEach(a => {
    if (a.code || !a.num) return;
    const k = numKey(a.num, len); const b = a.unadj || a.py || 0;
    const block = k.slice(0, Math.max(2, len - 2));
    let best = null, bestD = Infinity;
    conf.forEach(x => { if (x.k.slice(0, block.length) !== block) return; const d = Math.abs(+x.k - +k); if (d < bestD) { bestD = d; best = x.a; } });
    if (best && compatible(best.code, classHints(a.name), b)) { a.code = best.code; a.conf = 'guess'; return; }
    const votes = byDigit[k[0]];
    if (votes) {
      let cls = Object.keys(votes).sort((p, q) => votes[q] - votes[p])[0];
      if ((cls === 'R' || cls === 'X') && b) cls = b > 0 ? 'X' : 'R';
      if (votes[cls] || (cls === 'R' || cls === 'X')) { a.code = GENERIC[cls]; a.conf = 'guess'; }
    }
  });
}

/* ---------- Return computation ---------- */
function signOf(f, line, table) {
  const row = table[f].find(r => r[0] === line);
  return row ? row[2] : 1;
}
function evalPage(f, raw) {
  const v = {};
  PAGE1[f].forEach(([l, , s]) => { v[l] = typeof s === 'function' ? s(v) : r0(raw[l] || 0); });
  return v;
}

function compute(cl) {
  const f = cl.entity;
  const bal = balances(cl);
  const raw = {}, K = {}, detail = {}, Lend = {}, Lbeg = {};
  const add = (key, id, amt) => { (detail[key] = detail[key] || []).push({ id, amt }); };
  let bookNI = 0, pyNI = 0, nd = 0, ndFed = 0, te = 0, notRep = 0, tjeEff = 0, gp = 0;
  const notRepList = [], unmapped = [], naList = [];
  const tjeByAcct = {};

  cl.accounts.forEach(a => {
    const b = bal[a.id];
    const c = CODES[a.code];
    if (!c) { if (b.book || b.unadj || b.py) unmapped.push(a); return; }
    if (c.cls === 'R' || c.cls === 'X') {
      bookNI -= b.book; pyNI -= b.py;
      const d = c.dest[f][0];
      const t = b.tax;
      if (d === 'TE') { te += -b.book; add('TE', a.id, -t); return; }
      if (d === 'NA' || d.startsWith('X:')) {
        notRep += -b.book; notRepList.push({ a, amt: -b.book, d });
        if (d === 'NA' && (b.book || b.tax)) naList.push(a);
        add('X', a.id, -t); return;
      }
      tjeEff += -b.tje; if (b.tje) tjeByAcct[a.id] = -b.tje;
      if (d === 'ND') { nd += t; if (a.code === 'exp_fedtax') ndFed += t; add('ND', a.id, t); return; }
      const ndPart = c.nd ? r2(t * c.nd) : 0;
      const dedPart = t - ndPart;
      if (ndPart) { nd += ndPart; add('ND', a.id, ndPart); }
      if (a.code === 'exp_gp' && f === 'P') { gp += t; K['4a'] = (K['4a'] || 0) + t; add('K:4a', a.id, t); }
      if (d.startsWith('K:')) {
        const l = d.slice(2); const s = signOf(f, l, SCHK);
        K[l] = (K[l] || 0) + s * dedPart; add('K:' + l, a.id, s * dedPart);
      } else {
        const s = signOf(f, d, PAGE1);
        raw[d] = (raw[d] || 0) + s * dedPart; add('P1:' + d, a.id, s * dedPart);
      }
    } else if (f !== 'E') {
      // balance sheet (book basis)
      const dests = c.dest[f];
      dests.forEach(d => {
        if (d.startsWith('L:')) {
          const l = d.slice(2); const s = c.cls === 'A' ? 1 : -1;
          Lend[l] = (Lend[l] || 0) + s * b.book; Lbeg[l] = (Lbeg[l] || 0) + s * b.py;
          add('L:' + l, a.id, s * b.book);
        } else if (d.startsWith('K:')) {
          const l = d.slice(2); K[l] = (K[l] || 0) + b.book; add('K:' + l, a.id, b.book);
        }
      });
    } else if (a.code === 'eq_dist') { add('DRAW', a.id, b.book); }
  });
  bookNI = r2(bookNI); pyNI = r2(pyNI);

  // Nondeductible routing
  if (f === 'S') K['16c'] = (K['16c'] || 0) + nd;
  if (f === 'P') K['18c'] = (K['18c'] || 0) + nd;
  if (f === 'S') K['16a'] = (K['16a'] || 0) + 0, K['16a'] += sumDetail(detail, 'TE', cl, 'rev_teint'), K['16b'] = (K['16b'] || 0) + sumDetail(detail, 'TE', cl, 'rev_teoth');
  if (f === 'P') K['18a'] = (K['18a'] || 0) + sumDetail(detail, 'TE', cl, 'rev_teint'), K['18b'] = (K['18b'] || 0) + sumDetail(detail, 'TE', cl, 'rev_teoth');

  // Page 1, with 1120 limitations
  const adj = { charityExcess: 0, capLossExcess: 0 };
  if (f === 'C') {
    if ((raw['8'] || 0) < 0) { adj.capLossExcess = -raw['8']; raw['8'] = 0; }
    const ch = raw['19'] || 0;
    const pre = evalPage(f, Object.assign({}, raw, { '19': 0 }));
    const limit = Math.max(0, r0(pre['28'] * 0.10));
    if (ch > limit) { adj.charityExcess = r0(ch) - limit; raw['19'] = limit; }
  }
  const p1 = evalPage(f, raw);

  // Schedule K
  const ordinaryLine = FORMS[f].incomeLine;
  let retIncome;
  if (f === 'S' || f === 'P') {
    K['1'] = p1[ordinaryLine];
    Object.keys(K).forEach(k => { K[k] = r0(K[k]); });
    retIncome = 0;
    SCHK[f].forEach(([l, , , kind]) => {
      if (kind === 'inc') retIncome += K[l] || 0;
      if (kind === 'ded') retIncome -= K[l] || 0;
    });
  } else retIncome = p1[ordinaryLine];

  // Schedule L
  let L = null;
  if (f !== 'E') {
    const re = FORMS[f].reLine;
    Lend[re] = (Lend[re] || 0) + bookNI; Lbeg[re] = (Lbeg[re] || 0) + pyNI;
    L = { beg: {}, end: {}, TA: [0, 0], TL: [0, 0] };
    SCHL[f].forEach(([l, , side]) => {
      if (side === 'A' || side === 'L') {
        L.beg[l] = r0(Lbeg[l] || 0); L.end[l] = r0(Lend[l] || 0);
        const t = side === 'A' ? L.TA : L.TL; t[0] += L.beg[l]; t[1] += L.end[l];
      }
    });
  }

  // M-1 style reconciliation
  const m1 = [];
  const push = (label, amt, note) => { if (r0(amt)) m1.push({ label, amt: r0(amt), note }); };
  if (f === 'C') push('Federal income tax per books', ndFed);
  push(f === 'C' ? 'Other nondeductible expenses (meals, penalties, etc.)' : 'Nondeductible expenses (meals, penalties, etc.)', nd - ndFed);
  if (f === 'P') push('Guaranteed payments (deducted on books, reported on Sch K 4a)', gp);
  push('Tax-exempt income recorded on books', -te);
  notRepList.forEach(x => push(`Not reported on ${FORMS[f].short}: ${x.a.name} → ${x.d === 'NA' ? 'not applicable' : x.d.slice(2)}`, -x.amt));
  Object.entries(groupTje(cl, bal, tjeByAcct)).forEach(([ref, amt]) => push('Tax-only adjustment ' + ref, amt));
  if (adj.charityExcess) push('Charitable contributions over 10% limit (carryover)', adj.charityExcess);
  if (adj.capLossExcess) push('Capital losses in excess of capital gains (carryover)', adj.capLossExcess);
  const m1Total = r0(bookNI) + m1.reduce((s, x) => s + x.amt, 0);
  const m1Diff = retIncome - m1Total;

  // M-2
  const m2 = computeM2(cl, f, bookNI, K, p1, L, bal, nd);

  return { f, bal, raw, p1, K, L, detail, bookNI, pyNI, nd, te, gp, retIncome, m1, m1Total, m1Diff, m2, adj, unmapped, naList, notRepList };
}
function sumDetail(detail, key, cl, code) {
  const ids = new Set(cl.accounts.filter(a => a.code === code).map(a => a.id));
  return (detail[key] || []).filter(x => ids.has(x.id)).reduce((s, x) => s + x.amt, 0);
}
function groupTje(cl, bal, tjeByAcct) {
  const out = {};
  cl.entries.filter(e => e.type === 'TJE').forEach(e => {
    let eff = 0;
    e.lines.forEach(l => { if (tjeByAcct[l.a] !== undefined) eff -= (+l.d || 0) - (+l.c || 0); });
    if (r2(eff)) out[e.ref + (e.memo ? ' — ' + e.memo : '')] = eff;
  });
  return out;
}
function computeM2(cl, f, bookNI, K, p1, L, bal, nd) {
  const m = cl.m2 || {};
  const sumCode = (code, field = 'book') => cl.accounts.filter(a => a.code === code).reduce((s, a) => s + bal[a.id][field], 0);
  const dist = r0(sumCode('eq_dist'));
  if (f === 'S') {
    const ord = p1['22'];
    const l1 = r0(m.beg ?? 0);
    const incItems = ['2', '4', '5a', '6', '7', '8a', '9', '10'];
    const l3 = incItems.reduce((s, k) => s + Math.max(0, K[k] || 0), 0) + r0(m.otherInc || 0);
    const l4 = ord < 0 ? -ord : 0;
    const l5 = incItems.reduce((s, k) => s + Math.max(0, -(K[k] || 0)), 0) + (K['11'] || 0) + (K['12a'] || 0) + (K['16c'] || 0) + r0(m.otherDec || 0);
    const l2 = Math.max(0, ord);
    const l6 = l1 + l2 + l3 - l4 - l5;
    const l7 = Math.min(dist, Math.max(0, l6));
    return { title: 'Schedule M-2 — Accumulated Adjustments Account (AAA)', rows: [['1', 'Balance at beginning of tax year', l1, 'input'], ['2', 'Ordinary income from page 1, line 22', l2], ['3', 'Other additions', l3, 'otherInc'], ['4', 'Loss from page 1, line 22', l4], ['5', 'Other reductions (incl. nondeductible expenses, §179, contributions)', l5, 'otherDec'], ['6', 'Combine lines 1 through 5', l6], ['7', 'Distributions', l7], ['8', 'Balance at end of tax year', l6 - l7]], distExcess: dist - l7 };
  }
  if (f === 'P') {
    const def = L ? L.beg['21'] : 0;
    const l1 = r0(m.beg ?? def); const l2 = r0(-sumCode('eq_contrib'));
    const l3 = r0(bookNI); const l4 = r0(m.otherInc || 0); const l5 = l1 + l2 + l3 + l4;
    const l6 = dist; const l7 = r0(m.otherDec || 0); const l9 = l5 - l6 - l7;
    return { title: "Schedule M-2 — Analysis of Partners' Capital Accounts", rows: [['1', 'Balance at beginning of year', l1, 'input'], ['2', 'Capital contributed (cash)', l2], ['3', 'Net income (loss) per books', l3], ['4', 'Other increases', l4, 'otherInc'], ['5', 'Add lines 1 through 4', l5], ['6', 'Distributions (cash)', l6], ['7', 'Other decreases', l7, 'otherDec'], ['9', 'Balance at end of year', l9]], tieTo: L ? ['Sch L line 21', L.end['21']] : null, end: l9 };
  }
  if (f === 'C') {
    const def = L ? L.beg['25'] : 0;
    const l1 = r0(m.beg ?? def); const l2 = r0(bookNI); const l3 = r0(m.otherInc || 0); const l4 = l1 + l2 + l3;
    const l5 = dist; const l6 = r0(m.otherDec || 0); const l8 = l4 - l5 - l6;
    return { title: 'Schedule M-2 — Unappropriated Retained Earnings', rows: [['1', 'Balance at beginning of year', l1, 'input'], ['2', 'Net income (loss) per books', l2], ['3', 'Other increases', l3, 'otherInc'], ['4', 'Add lines 1, 2, and 3', l4], ['5', 'Distributions (cash)', l5], ['6', 'Other decreases', l6, 'otherDec'], ['8', 'Balance at end of year', l8]], tieTo: L ? ['Sch L line 25', L.end['25']] : null, end: l8 };
  }
  return null;
}

/* ---------- Review checks ---------- */
function reviewIssues(cl, R) {
  const out = []; const f = cl.entity; const b = R.bal;
  const fmt = n => '$' + Math.round(n).toLocaleString();
  const totU = r2(cl.accounts.reduce((s, a) => s + b[a.id].unadj, 0));
  const totB = r2(cl.accounts.reduce((s, a) => s + b[a.id].book, 0));
  const totP = r2(cl.accounts.reduce((s, a) => s + b[a.id].py, 0));
  if (!cl.accounts.length) out.push({ sev: 'info', msg: 'No accounts yet — import a trial balance to get started.', view: 'import' });
  if (totU) out.push({ sev: 'error', msg: `Unadjusted trial balance is out of balance by ${fmt(totU)} (debits ${totU > 0 ? '>' : '<'} credits).`, view: 'tb' });
  if (totB && totB !== totU) out.push({ sev: 'error', msg: `Adjusted trial balance is out of balance by ${fmt(totB)}.`, view: 'tb' });
  if (totP) out.push({ sev: 'warn', msg: `Prior-year column is out of balance by ${fmt(totP)}.`, view: 'tb' });
  const un = R.unmapped.length;
  if (un) out.push({ sev: 'error', msg: `${un} account${un > 1 ? 's have' : ' has'} a balance but no tax mapping.`, view: 'tb', filter: 'unmapped' });
  R.naList.forEach(a => out.push({ sev: 'warn', msg: `"${a.name}" is mapped to ${CODES[a.code].t}, which doesn't apply to ${FORMS[f].short}.`, view: 'tb', acct: a.id }));
  const guess = cl.accounts.filter(a => ['guess', 'rule'].includes(a.conf) && !a.rev && (b[a.id].book || b[a.id].py)).length;
  if (guess) out.push({ sev: 'warn', msg: `${guess} auto-mapped account${guess > 1 ? 's' : ''} not yet reviewed.`, view: 'tb', filter: 'review' });
  if (R.L) {
    const d0 = R.L.TA[0] - R.L.TL[0], d1 = R.L.TA[1] - R.L.TL[1];
    const tol = 5;
    if (Math.abs(d1) > tol) out.push({ sev: 'error', msg: `Schedule L end-of-year is out of balance by ${fmt(d1)}.`, view: 'tax', sub: 'L' });
    if (Math.abs(d0) > tol && cl.accounts.some(a => a.py)) out.push({ sev: 'warn', msg: `Schedule L beginning-of-year is out of balance by ${fmt(d0)}.`, view: 'tax', sub: 'L' });
  }
  if (Math.abs(R.m1Diff) > 5) out.push({ sev: 'error', msg: `Book-to-tax reconciliation (M-1) has an unexplained difference of ${fmt(R.m1Diff)}.`, view: 'tax', sub: 'M1' });
  const hasPY = cl.accounts.some(a => a.py);
  if (R.m2 && R.m2.tieTo && !hasPY && cl.m2.beg == null && f !== 'S') out.push({ sev: 'info', msg: `Import prior-year balances (or enter the beginning balance on M-2) so the M-2 can tie to Schedule L.`, view: 'tax', sub: 'M2' });
  else if (R.m2 && R.m2.tieTo && Math.abs(R.m2.end - R.m2.tieTo[1]) > 5) out.push({ sev: 'warn', msg: `M-2 ending balance (${fmt(R.m2.end)}) doesn't tie to ${R.m2.tieTo[0]} (${fmt(R.m2.tieTo[1])}). Check the beginning balance and contribution accounts.`, view: 'tax', sub: 'M2' });
  if (f === 'S' && cl.m2.beg == null && (R.K['16d'] || 0) > 0) out.push({ sev: 'warn', msg: `Enter the beginning AAA balance (from last year's Schedule M-2, line 8) — distributions of ${fmt(R.K['16d'])} can't be tested against AAA without it.`, view: 'tax', sub: 'M2' });
  else if (R.m2 && R.m2.distExcess > 0) out.push({ sev: 'warn', msg: `Distributions exceed AAA by ${fmt(R.m2.distExcess)} — review basis and ordering rules.`, view: 'tax', sub: 'M2' });
  if (f === 'S' || f === 'P') {
    const t = (cl.owners || []).reduce((s, o) => s + (+o.pct || 0), 0);
    if (!cl.owners.length) out.push({ sev: 'info', msg: `Add ${f === 'S' ? 'shareholders' : 'partners'} to allocate K-1 items.`, view: 'tax', sub: 'K1' });
    else if (Math.abs(t - 100) > 0.0001) out.push({ sev: 'error', msg: `Ownership percentages total ${t}% (should be 100%).`, view: 'tax', sub: 'K1' });
  }
  if (f === 'S' && R.p1['22'] > 0 && !R.p1['7'] && (R.K['16d'] || 0) > 0) out.push({ sev: 'warn', msg: `No officer compensation (line 7) but ${fmt(R.K['16d'])} of distributions — review reasonable compensation. If shareholder wages are in another wage account, reclassify them to officer compensation.`, view: 'tax', sub: 'P1' });
  if (f === 'S') {
    const sl = cl.accounts.filter(a => a.code === 'a_loanown').reduce((s, a) => s + b[a.id].book, 0);
    if (sl > 10000) out.push({ sev: 'info', msg: `Loans to shareholders total ${fmt(sl)}. Confirm there's a note, a stated interest rate (§7872) and repayments — otherwise the IRS may treat the advances as distributions.`, view: 'tax', sub: 'L' });
  }
  if (R.adj.charityExcess) out.push({ sev: 'info', msg: `Charitable contributions limited to 10% of taxable income; ${fmt(R.adj.charityExcess)} carries forward.`, view: 'tax', sub: 'P1' });
  if (R.adj.capLossExcess) out.push({ sev: 'info', msg: `Net capital loss of ${fmt(R.adj.capLossExcess)} disallowed for a C corporation (carryback/carryforward).`, view: 'tax', sub: 'P1' });
  cl.accounts.forEach(a => {
    const x = b[a.id];
    if (a.code === 'a_cash' && x.book < -0.5) out.push({ sev: 'warn', msg: `"${a.name}" has a credit balance (${fmt(x.book)}). Consider reclassifying the overdraft to a liability.`, view: 'tb', acct: a.id });
    const cc = CODES[a.code];
    if (cc && cc.cls === 'L' && x.book > 500) (out.lDebit = out.lDebit || []).push(a);
    if (cc && cc.cls === 'A' && !['a_allow', 'a_accdep', 'a_accdepl', 'a_accam', 'a_oth'].includes(a.code) && x.book < -500) out.push({ sev: 'warn', msg: `Asset "${a.name}" has a credit balance of ${fmt(x.book)}.`, view: 'tb', acct: a.id });
    if (/ask my accountant|uncategorized|suspense|reconciliation discrepanc|opening balance equity/i.test(a.name) && Math.abs(x.book) > 0.5) out.push({ sev: 'warn', msg: `Suspense/clean-up account "${a.name}" still has a balance of ${fmt(x.book)}.`, view: 'tb', acct: a.id });
    if (a.code === 'eq_dist' && x.py && Math.abs(x.unadj) > Math.abs(x.py)) out.push({ sev: 'info', msg: `Confirm "${a.name}" was closed to retained earnings at prior year end — QuickBooks doesn't close equity accounts automatically.`, view: 'tb', acct: a.id });
  });
  if (out.lDebit) {
    const L = out.lDebit; delete out.lDebit; const tot = L.reduce((s, a) => s + b[a.id].book, 0);
    out.push({ sev: 'warn', msg: L.length === 1 ? `Liability "${L[0].name}" has a debit balance of ${fmt(tot)} — consider reclassifying to other current assets.` : `${L.length} liability accounts have debit balances totaling ${fmt(tot)} (${L.slice(0, 4).map(a => a.name).join(', ')}${L.length > 4 ? '…' : ''}). Consider reclassifying — e.g., to prepaid/refundable taxes, or to distributions if these are state taxes paid on behalf of owners.`, view: 'tb', acct: L[0].id });
  }
  const ic = cl.accounts.filter(a => /intercompany|due to\/from/i.test(a.name) && Math.abs(b[a.id].book) > 0.5);
  if (ic.length) {
    const lines = new Set(ic.map(a => a.code)); const net = ic.reduce((s, a) => s + b[a.id].book, 0);
    out.push({ sev: lines.size > 1 ? 'warn' : 'info', msg: `${ic.length} intercompany account(s) carry gross balances that net to ${fmt(net)}. ${lines.size > 1 ? 'They are mapped to different lines, which grosses up Schedule L — map them to the same line.' : 'They are mapped to the same line, so they net on Schedule L. Confirm they should eliminate.'}`, view: 'tb', acct: ic[0].id });
  }
  // big swings
  const swings = cl.accounts.filter(a => { const c = CODES[a.code]; if (!c || !['R', 'X'].includes(c.cls)) return false; const x = b[a.id]; const d = Math.abs(x.book - x.py); return x.py && d > 10000 && d / Math.abs(x.py) > 0.25; })
    .sort((p, q) => Math.abs(b[q.id].book - b[q.id].py) - Math.abs(b[p.id].book - b[p.id].py)).slice(0, 5);
  swings.forEach(a => { const x = b[a.id]; out.push({ sev: 'info', msg: `"${a.name}" changed ${fmt(x.book - x.py)} (${Math.round((x.book - x.py) / Math.abs(x.py) * 100)}%) from prior year.`, view: 'tb', acct: a.id }); });
  return out;
}

/* ---------- Import ---------- */
function detectLayout(rows) {
  const lim = Math.min(rows.length, 25);
  const txt = (r, c) => String(rows[r]?.[c] ?? '').trim().toLowerCase();
  let hdr = -1, dr = -1, cr = -1, bal = -1, num = -1, acct = -1;
  for (let r = 0; r < lim && hdr < 0; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const t = txt(r, c);
      if (/^debits?$|^dr\.?$|debit/.test(t) && dr < 0) dr = c;
      if (/^credits?$|^cr\.?$|credit/.test(t) && cr < 0) cr = c;
    }
    if (dr >= 0 && cr >= 0) hdr = r; else { dr = cr = -1; }
  }
  if (hdr < 0) {
    for (let r = 0; r < lim && hdr < 0; r++) {
      const row = rows[r] || [];
      for (let c = 0; c < row.length; c++) if (/balance|amount|ending|total|net/.test(txt(r, c)) && !/account/.test(txt(r, c))) { bal = c; hdr = r; break; }
    }
  }
  const start = hdr + 1;
  const ncol = Math.max(...rows.slice(0, 200).map(r => (r || []).length), 0);
  if (hdr >= 0) for (let c = 0; c < ncol; c++) if (/^(acct\.?|account)\s*(no\.?|#|number|num)$|^(no\.?|number|num|code|gl\s*#?)$/.test(txt(hdr, c))) num = c;
  // account col = most text-like column left of the first amount column
  const firstAmt = Math.min(...[dr, cr, bal].filter(x => x >= 0), ncol);
  let best = -1, bestN = -1;
  for (let c = 0; c < Math.max(firstAmt, 1); c++) {
    if (c === num) continue;
    let n = 0;
    for (let r = Math.max(start, 0); r < Math.min(rows.length, start + 200); r++) { const v = rows[r]?.[c]; if (v != null && String(v).trim() && isNaN(parseNum(v))) n++; }
    if (n > bestN) { bestN = n; best = c; }
  }
  acct = best;
  if (hdr < 0) {
    // no header: assume last two numeric-ish columns are dr/cr, or last one is balance
    const numericCols = [];
    for (let c = 0; c < ncol; c++) { let n = 0; rows.slice(0, 100).forEach(r => { const v = r?.[c]; if (v !== '' && v != null && !isNaN(parseNum(v))) n++; }); if (n > rows.length * 0.4) numericCols.push(c); }
    if (numericCols.length >= 2) { dr = numericCols[numericCols.length - 2]; cr = numericCols[numericCols.length - 1]; }
    else if (numericCols.length === 1) bal = numericCols[0];
  }
  return { hdr, acct, num, dr, cr, bal };
}

function extractRows(rows, L) {
  const out = []; let totDr = 0, totCr = 0;
  for (let r = L.hdr + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    let name = String(row[L.acct] ?? '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    if (/^total\b|^grand total|^net income|^totals?$/i.test(name)) continue;
    if (/^(accrual|cash) basis|^\w+day,|^as of /i.test(name)) continue;
    let dr = 0, cr = 0, v;
    if (L.bal >= 0) { v = parseNum(row[L.bal]); if (isNaN(v)) continue; dr = v > 0 ? v : 0; cr = v < 0 ? -v : 0; }
    else { const a = parseNum(row[L.dr]), b = parseNum(row[L.cr]); if (isNaN(a) || isNaN(b)) continue; dr = a; cr = b; }
    let num = L.num >= 0 ? String(row[L.num] ?? '').trim() : '';
    out.push({ name, num, bal: r2(dr - cr) });
    totDr += dr; totCr += cr;
  }
  // QuickBooks sub-accounts: "13100 N/R - Related Parties:13110 Due from All Truss" → parent + leaf
  const numRe = /^(\d[\d.\-]{0,})\s*(?:·|-|–|\s)\s*(.+)$/;
  const leafs = out.map(x => { const seg = x.name.split(/\s*:\s*(?=\S)/); return { seg, leaf: seg[seg.length - 1] }; });
  const numbered = L.num < 0 && out.length && leafs.filter(l => /^\d{3,}/.test(l.leaf)).length >= out.length * 0.6;
  out.forEach((x, i) => {
    const { seg, leaf } = leafs[i];
    if (seg.length > 1) { x.parent = seg.slice(0, -1).map(p => p.replace(numRe, '$2').trim()).join(' : '); x.name = leaf.trim(); }
    if (numbered) { const m = x.name.match(numRe); if (m && /^\d/.test(m[1])) { x.num = m[1]; x.name = m[2].trim(); } }
  });
  return { rows: out, totDr: r2(totDr), totCr: r2(totCr) };
}

function applyImport(cl, rows, target, learned) {
  const field = target === 'py' ? 'py' : 'unadj';
  const byNum = {}, byName = {};
  const fullKey = x => normName((x.parent ? x.parent + ' ' : '') + x.name);
  cl.accounts.forEach(a => { if (a.num) byNum[String(a.num).toLowerCase()] = a; byName[fullKey(a)] = byName[fullKey(a)] || a; });
  const touched = new Set(); const res = { matched: 0, added: 0, zeroed: [], newAccts: [] };
  const pending = {};
  rows.forEach(x => {
    let a = (x.num && byNum[String(x.num).toLowerCase()]) || byName[fullKey(x)];
    if (!a) {
      const m = autoMap(x.name, x.num, x.bal, learned, x.parent);
      a = { id: uid('a'), num: x.num || '', name: x.name, parent: x.parent || '', unadj: 0, py: 0, code: m.code, conf: m.conf, note: '', rev: false };
      cl.accounts.push(a); res.added++; res.newAccts.push(a);
      if (a.num) byNum[String(a.num).toLowerCase()] = a; byName[fullKey(a)] = a;
    } else if (!touched.has(a.id)) res.matched++;
    pending[a.id] = r2((pending[a.id] || 0) + x.bal);
    touched.add(a.id);
  });
  cl.accounts.forEach(a => {
    if (touched.has(a.id)) a[field] = pending[a.id];
    else if (a[field]) { res.zeroed.push({ name: a.name, was: a[field] }); a[field] = 0; }
  });
  inferByNumber(cl, res.newAccts);
  sortAccounts(cl);
  return res;
}

const CLS_ORDER = { A: 1, L: 2, Q: 3, R: 4, X: 5 };
function sortAccounts(cl) {
  const numbered = cl.accounts.filter(a => a.num).length > cl.accounts.length * 0.6;
  const len = Math.max(...cl.accounts.map(a => String(a.num || '').replace(/\D/g, '').length), 0);
  const order = Object.keys(CODES);
  cl.accounts.sort((a, b) => {
    if (numbered) return numKey(a.num, len).localeCompare(numKey(b.num, len)) || String(a.num).length - String(b.num).length;
    const ca = CODES[a.code], cb = CODES[b.code];
    const oa = ca ? CLS_ORDER[ca.cls] : 9, ob = cb ? CLS_ORDER[cb.cls] : 9;
    if (oa !== ob) return oa - ob;
    const ia = order.indexOf(a.code), ib = order.indexOf(b.code);
    return ca && cb && ca.cls !== 'R' && ca.cls !== 'X' ? ia - ib : 0;
  });
}

/* ---------- Roll forward ---------- */
/* Year-end roll forward. Balance sheet accounts carry their adjusted (book) balances in as next year's
 * opening balances; income and expense accounts close to zero, and current-year net income closes into the
 * retained earnings / capital account (optionally also distributions and contributions). The prior-year
 * column keeps the pre-closing balances so comparisons and Schedule L beginning balances stay right. */
function closingAccount(cl) {
  const eq = cl.accounts.filter(a => a.code === 'e_re');
  return (eq.find(a => /retained earnings/i.test(a.name)) || eq.find(a => /capital|equity/i.test(a.name)) || eq[0] || {}).id || '';
}
function rollForward(cl, R, opts) {
  opts = Object.assign({ closeTo: closingAccount(cl), closeDist: true, closeContrib: cl.entity === 'P' || cl.entity === 'E' }, opts || {});
  const n = newClient({ name: cl.name, entity: cl.entity, year: cl.year + 1, ein: cl.ein });
  n.owners = JSON.parse(JSON.stringify(cl.owners || []));
  if (cl.tin) n.tin = Object.assign({}, cl.tin);
  if (cl.qbo) n.qbo = { realm: cl.qbo.realm, company: cl.qbo.company, basis: cl.qbo.basis, fyStart: cl.qbo.fyStart };
  let closed = 0; const detail = { ni: 0, dist: 0, contrib: 0 };
  n.accounts = cl.accounts.map(a => {
    const book = R.bal[a.id].book; const c = CODES[a.code];
    const pl = c && (c.cls === 'R' || c.cls === 'X');
    const closeEq = (opts.closeDist && a.code === 'eq_dist') || (opts.closeContrib && a.code === 'eq_contrib');
    let open = book;
    if (pl || closeEq) { closed = r2(closed + book); open = 0; if (pl) detail.ni = r2(detail.ni - book); else if (a.code === 'eq_dist') detail.dist = r2(detail.dist + book); else detail.contrib = r2(detail.contrib - book); }
    return { id: a.id, num: a.num, name: a.name, parent: a.parent || '', unadj: open, py: book, code: a.code, conf: a.code ? (a.conf === 'manual' || a.rev ? 'manual' : a.conf) : '', note: '', rev: false, ...(a.inactive ? { inactive: true } : {}), ...(a.qid ? { qid: a.qid } : {}) };
  });
  const tgt = n.accounts.find(a => a.id === opts.closeTo);
  if (tgt) tgt.unadj = r2(tgt.unadj + closed);
  n.opening = { from: cl.year, closeTo: opts.closeTo, ...detail, at: Date.now() };
  if (cl.entity === 'S' && R.m2) n.m2.beg = R.m2.rows.find(r => r[0] === '8')[2];
  n.log = [{ t: Date.now(), msg: `Rolled forward from ${cl.year}: balance sheet carried forward; ${detail.ni >= 0 ? 'net income' : 'net loss'} of ${Math.abs(detail.ni).toLocaleString('en-US', { minimumFractionDigits: 2 })} closed to ${tgt ? tgt.name : '(no closing account)'}` }];
  return n;
}

/* ---------- Demo ---------- */
function demoClient() {
  const cl = newClient({ name: 'Riverbend Landscaping, Inc. (demo)', entity: 'S', year: 2025, ein: '' });
  const rows = [
    ['Checking', 84215.33, 61402.18], ['Savings', 40000, 25000], ['Accounts Receivable (A/R)', 52340, 47880], ['Undeposited Funds', 1250, 0],
    ['Prepaid Expenses', 4800, 4200], ['Truck & Equipment', 312500, 268000], ['Accumulated Depreciation', -188400, -142650],
    ['Loan to Shareholder', 6000, 0], ['Accounts Payable (A/P)', -18420.5, -15990], ['Chase Ink Credit Card', -6215.42, -4870.11],
    ['Payroll Liabilities', -9830, -8110], ['Equipment Loan - Kubota', -58200, -79400], ['Common Stock', -1000, -1000],
    ['Retained Earnings', 0, 0], ['Shareholder Distributions', 96000, 88000],
    ['Landscaping Services', -742860, -655300], ['Snow Removal', -88450, -71200], ['Discounts given', 3120, 2400], ['Interest Earned', -412.55, -188.2],
    ['Job Materials', 158930, 139750], ['Payroll Expenses:Officer Wages', 120000, 110000], ['Payroll Expenses:Wages', 214600, 192300],
    ['Payroll Expenses:Taxes', 27410, 24690], ['Health Insurance', 18600, 16800], ['Fuel', 31240, 28950], ['Repairs & Maintenance', 22180, 19400],
    ['Insurance', 14900, 13750], ['Rent & Lease', 24000, 24000], ['Depreciation', 45750, 41200], ['Interest Paid', 4536.82, 5410],
    ['Advertising & Marketing', 6830, 5100], ['Legal & Professional Services', 7450, 6900], ['Meals & Entertainment', 3964, 2870],
    ['Utilities', 5320, 4980], ['Office Supplies & Software', 3215, 2940], ['Taxes & Licenses', 2480, 2310], ['Penalties & Settlements', 650, 0],
    ['Charitable Contributions', 2500, 1500], ['Bank Charges & Fees', 1184.2, 960], ['Ask My Accountant', 1850, 0],
  ];
  const cy = r2(rows.reduce((s, r) => s + r[1], 0)), py = r2(rows.reduce((s, r) => s + r[2], 0));
  rows.find(r => r[0] === 'Retained Earnings')[1] = -cy; rows.find(r => r[0] === 'Retained Earnings')[2] = -py;
  const imp = rows.map(r => ({ name: r[0], num: '', bal: r[1] }));
  applyImport(cl, imp, 'cy', {});
  const pyRows = rows.map(r => ({ name: r[0], num: '', bal: r[2] }));
  applyImport(cl, pyRows, 'py', {});
  const id = n => cl.accounts.find(a => a.name === n).id;
  cl.entries = [
    { id: uid('e'), ref: 'AJE-1', type: 'AJE', date: '2025-12-31', memo: 'True up depreciation to fixed asset schedule', lines: [{ a: id('Depreciation'), d: 3250, c: 0 }, { a: id('Accumulated Depreciation'), d: 0, c: 3250 }] },
    { id: uid('e'), ref: 'RJE-1', type: 'RJE', date: '2025-12-31', memo: 'Reclass personal expenses paid by company to shareholder loan', lines: [{ a: id('Loan to Shareholder'), d: 1850, c: 0 }, { a: id('Ask My Accountant'), d: 0, c: 1850 }] },
    { id: uid('e'), ref: 'TJE-1', type: 'TJE', date: '2025-12-31', memo: 'Bonus depreciation in excess of book (per 4562)', lines: [{ a: id('Depreciation'), d: 28000, c: 0 }, { a: id('Accumulated Depreciation'), d: 0, c: 28000 }] },
  ];
  cl.owners = [{ id: uid('o'), name: 'Dana Whitfield', pct: 60, gp: 0 }, { id: uid('o'), name: 'Marcus Lee', pct: 40, gp: 0 }];
  cl.m2.beg = 85000;
  return cl;
}

if (typeof module !== 'undefined') module.exports = { compute, reviewIssues, demoClient, detectLayout, extractRows, applyImport, autoMap, rollForward, balances };
