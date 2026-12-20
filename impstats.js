'use strict';
/* Import des stats de l'appli « Stats HBCCS » (fichier CSV) : chaque action se place sur la vidéo.
   Le temps d'une action = sifflet de début de la période posé sur la vidéo + temps écoulé depuis le début du jeu
   dans l'appli de stats (heure réelle de saisie, donc les temps morts sont déjà comptés).
   Réglages : décalage par période, « Caler ici » (recale toute la période), ±1 s sur une action. */

const IMP = { pend: null, filter: 'all', player: '', play: null };
const IMP_COLS = ['match', 'adversaire', 'date', 'periode', 'temps_jeu', 'horodatage', 'type', 'numero', 'joueur', 'action', 'zone', 'impact', 'issue', 'phase', 'categorie', 'cause'];
const IMP_FILT = [['all', 'Tout'], ['but', 'Buts'], ['tir', 'Tirs'], ['gk', 'Gardien'], ['act', 'Actions'], ['sanc', 'Sanctions'], ['rec', 'Récupérations'], ['rep', 'Replis']];
const IMP_TAG = { but: 'BUT', tir: 'TIR', gk: 'GB', act: 'ACTION', sanc: 'SANCTION', sub: 'CHGT', rec: 'RÉCUP', rep: 'REPLI' };
const impNorm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/* ---------- lecture du CSV ---------- */
function impCells(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const first = text.split(/\r?\n/, 1)[0] || '', sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
const impSec = s => { const p = String(s || '').split(':').map(Number); if (p.some(isNaN)) return 0; return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : (p[0] || 0) * 60 + (p[1] || 0); };
function impParse(text) {
  const rows = impCells(text);
  if (rows.length < 2) return { error: 'Le fichier est vide.' };
  const head = rows[0].map(h => impNorm(h).replace(/ /g, '_')), ix = {};
  if (head.indexOf('ligne') >= 0 && head.indexOf('video_s') >= 0) return impParseColl(rows, head); /* export « Collectif » de Stats HBCCS */
  IMP_COLS.forEach(c => { ix[c] = head.indexOf(c); });
  if (ix.match < 0 || ix.periode < 0 || ix.temps_jeu < 0 || ix.type < 0) return { error: 'Ce fichier n’a pas les colonnes de l’export « Stats HBCCS » (match, periode, temps_jeu, type…).' };
  const g = (r, c) => (ix[c] >= 0 ? (r[ix[c]] || '') : '');
  const by = new Map();
  rows.slice(1).forEach((r, n) => {
    const key = g(r, 'match'); if (!key) return;
    if (!by.has(key)) by.set(key, { key, opp: g(r, 'adversaire'), date: g(r, 'date'), ev: [] });
    by.get(key).ev.push({
      i: n, period: Number(g(r, 'periode')) || 1, pc: impSec(g(r, 'temps_jeu')), wall: Date.parse(g(r, 'horodatage')) || null,
      type: g(r, 'type'), pnum: g(r, 'numero'), name: g(r, 'joueur'), act: g(r, 'action'), zone: g(r, 'zone'), impact: g(r, 'impact'),
      res: g(r, 'issue'), phase: g(r, 'phase'), cat: g(r, 'categorie'), cause: g(r, 'cause'), adj: 0
    });
  });
  if (!by.size) return { error: 'Aucune action trouvée dans ce fichier.' };
  return { matches: [...by.values()] };
}

/* ---------- export « Collectif » (récupérations et replis) : ils portent leur heure de vidéo (video_s) ---------- */
function impParseColl(rows, head) {
  const ix = c => head.indexOf(c), g = (r, c) => (ix(c) >= 0 ? (r[ix(c)] || '') : '');
  const by = new Map();
  rows.slice(1).forEach((r, n) => {
    const key = g(r, 'match'); if (!key) return;
    if (!by.has(key)) by.set(key, { key, opp: g(r, 'adversaire'), date: g(r, 'date'), ev: [] });
    const rep = g(r, 'ligne') === 'repli', vs = g(r, 'video_s'), v = vs === '' ? null : Number(String(vs).replace(',', '.'));
    by.get(key).ev.push({
      i: n, period: Number(g(r, 'periode')) || 1, pc: impSec(g(r, 'temps_jeu')), wall: Date.parse(g(r, 'horodatage')) || null,
      type: rep ? 'repli' : 'recup', pnum: '', name: '', zone: '', impact: '', phase: '', cat: '', cause: '', adj: 0,
      act: rep ? 'Repli ' + g(r, 'n') : 'Récupération ' + g(r, 'n'),
      res: rep ? g(r, 'resultat_repli') : g(r, 'issue'),
      sec: g(r, rep ? 'secteur_repli' : 'secteur'), ctype: g(r, 'type'), tm: g(r, 'tm_provoque'), proj: g(r, 'projection'),
      sbut: g(r, 'secteur_but'), cpb: g(r, 'cause_pas_but'),
      vsec: v != null && isFinite(v) ? v : null
    });
  });
  if (!by.size) return { error: 'Aucune ligne trouvée dans ce fichier.' };
  return { matches: [...by.values()] };
}

/* ---------- classement et texte d'une action ---------- */
function impKind(e) {
  if (e.type === 'shot') return e.act === 'Tir adverse' ? 'gk' : (e.res === 'But' ? 'but' : 'tir');
  if (e.type === 'sanc') return 'sanc';
  if (e.type === 'act') return 'act';
  if (e.type === 'sub') return 'sub';
  if (e.type === 'recup') return 'rec';
  if (e.type === 'repli') return 'rep';
  return null; /* pause, reprise, fin de période : servent seulement à caler */
}
function impText(e) {
  const who = e.name ? e.name : (e.pnum ? '#' + e.pnum : '');
  if (e.type === 'recup') return ['Récup ' + e.act.replace('Récupération ', '#'), e.sec, e.ctype, e.tm === 'oui' ? 'TM provoqué' : '', e.proj, e.res, e.sbut, e.cpb].filter(Boolean).join(' · ');
  if (e.type === 'repli') return ['Repli ' + e.act.replace('Repli ', '#'), e.res, e.sec].filter(Boolean).join(' · ');
  if (e.type === 'shot') return [who, e.act, e.res, e.zone ? 'zone ' + e.zone : '', e.impact].filter(Boolean).join(' · ');
  if (e.type === 'sanc') return [who, e.act, e.cause].filter(Boolean).join(' · ');
  return [who, e.act, e.cat && e.type === 'act' && !String(e.act).includes(e.cat) ? e.cat : ''].filter(Boolean).join(' · ');
}

/* ---------- temps de vidéo ---------- */
const impMark = (m, n) => (marksOf(m, 'p' + n + 's')[0] || null);
function impAnchors(ev) {
  const a = {};
  ev.slice().sort((x, y) => x.i - y.i).forEach(e => { if (e.type === 'start' && e.wall && !a[e.period]) a[e.period] = e.wall; });
  return a;
}
function impPlace(m, imp) { /* calcule e.vt (secondes de vidéo) ou null si le sifflet de la période n'est pas posé */
  const anc = impAnchors(imp.ev);
  imp.ev.forEach(e => {
    if (e.vsec !== undefined) { /* Collectif : heure de vidéo donnée, pas besoin de sifflet */
      const o = (imp.offs && imp.offs[e.period]) || 0;
      e.vt = e.vsec == null ? null : Math.max(0, e.vsec + o + (e.adj || 0)); return;
    }
    const mk = impMark(m, e.period);
    if (!mk) { e.vt = null; return; }
    const off = (imp.offs && imp.offs[e.period]) || 0;
    const rel = (anc[e.period] && e.wall) ? (e.wall - anc[e.period]) / 1000 : e.pc;
    e.vt = Math.max(0, mk.t + rel + off + (e.adj || 0));
  });
}
const impList = (m, imp) => { impPlace(m, imp); return imp.ev.filter(e => impKind(e) && e.vt != null).sort((a, b) => a.vt - b.vt); };
const impPeriods = ev => [...new Set(ev.map(e => e.period))].sort((a, b) => a - b);
const impShown = ev => ev.filter(e => impKind(e));

/* joueurs reconnus par le numéro (feuille de match, puis effectif) */
function impKnown(m, ev) {
  const nums = new Set(); (m.sheet || []).forEach(x => x.num && nums.add(String(x.num))); (S.roster || []).forEach(p => p.num && nums.add(String(p.num)));
  const used = [...new Set(ev.filter(e => impKind(e) && e.pnum && e.type !== 'sub').map(e => String(e.pnum)))];
  return { ok: used.filter(n => nums.has(n)).length, all: used.length, missing: used.filter(n => !nums.has(n)) };
}

/* ---------- fenêtre d'import ---------- */
const impSign = x => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(1).replace('.', ',').replace(',0', '') + ' s';
function impDlg() {
  const st = IMP.pend; if (!st) return;
  const m = S.m, cur = st.matches ? st.matches[st.sel] : null;
  const imp = st.imp || { ev: cur.ev, offs: st.offs };
  impPlace(m, imp);
  const shown = impShown(imp.ev), per = impPeriods(shown);
  const rows = per.map(n => {
    const dir = shown.some(e => e.period === n && e.vsec !== undefined), nov = shown.filter(e => e.period === n && e.vsec === null).length;
    const mk = dir ? { t: 0 } : impMark(m, n), cnt = shown.filter(e => e.period === n).length - (dir ? nov : 0), off = (imp.offs[n] || 0);
    return `<tr><td><b>P${n}</b></td>
      <td>${dir ? 'Heure de vidéo notée dans l’appli' + (nov ? ' · ' + nov + ' sans heure' : '') : mk ? 'Sifflet début P' + n + ' · ' + fmtL(mk.t) : '<span class="imp-wa">à poser sur la vidéo</span>'}</td>
      <td class="imp-off"><button class="btn small" type="button" data-imp="pset:${n}:-1" aria-label="Décaler de moins une seconde">−1 s</button><b>${impSign(off)}</b><button class="btn small" type="button" data-imp="pset:${n}:1" aria-label="Décaler de plus une seconde">+1 s</button></td>
      <td class="${mk ? 'imp-ok' : 'imp-wa'}">${mk ? '✓ ' + cnt : '⚠ ' + cnt + ' sans repère'}</td></tr>`;
  }).join('');
  const missing = per.filter(n => !impMark(m, n) && !shown.some(e => e.period === n && e.vsec !== undefined));
  const pv = impShown(imp.ev).filter(e => e.vt != null).sort((a, b) => a.vt - b.vt).slice(0, 3);
  const kn = impKnown(m, imp.ev);
  const sel = st.matches && st.matches.length > 1 ? `<label class="imp-sel">Match du fichier <select data-imp-sel>${st.matches.map((x, i) => `<option value="${i}" ${i === st.sel ? 'selected' : ''}>${esc(x.opp)} · ${esc(x.date)} (${impShown(x.ev).length} actions)</option>`).join('')}</select></label>` : '';
  const total = impShown(imp.ev).filter(e => e.vt != null).length;
  openDlg(`<h2>${st.imp ? 'Régler le timing des stats' : 'Importer les stats du match'}</h2>
    <p class="hint" style="margin:0">Les actions saisies dans Stats HBCCS se placent sur la frise de la vidéo.</p>
    ${st.file ? `<div class="imp-step"><b>1</b><span>Fichier</span></div>
      <div class="imp-file"><div><b>${esc(st.file)}</b><div class="hint" style="margin:0">${st.matches.reduce((a, x) => a + impShown(x.ev).length, 0)} actions lues · ${st.matches.length} match${st.matches.length > 1 ? 's' : ''}</div></div><button class="btn small" type="button" data-imp="pick">Changer</button></div>${sel}` : ''}
    <div class="imp-step"><b>${st.file ? 2 : 1}</b><span>Repères de la vidéo et décalage</span></div>
    <table class="imp-t"><tr><th>Période</th><th>Repère posé sur la vidéo</th><th>Décalage</th><th>Actions</th></tr>${rows}</table>
    <p class="hint">${missing.length ? 'Pour ' + missing.map(n => 'P' + n).join(', ') + ' : ferme cette fenêtre, pose « Sifflet début » sur la vidéo, puis rouvre « Importer stats » : le fichier est gardé. ' : ''}Si toutes les actions arrivent trop tôt ou trop tard, change le décalage de la période. Tu pourras aussi caler depuis le journal avec « Caler ici ».</p>
    <div class="imp-step"><b>${st.file ? 3 : 2}</b><span>Aperçu · 3 premières actions</span></div>
    <div class="imp-pre">${pv.length ? pv.map(e => `<div><span class="t">P${e.period} ${fmt(e.pc)} → ${fmtL(e.vt)}</span><span>${esc(impText(e))}</span></div>`).join('') : '<p class="hint">Aucune action ne peut encore être placée : pose d’abord les sifflets de début.</p>'}</div>
    <p class="hint">Joueurs reconnus par leur numéro : ${kn.ok} sur ${kn.all}.${kn.missing.length ? ' Absents de l’effectif : ' + kn.missing.map(n => '#' + esc(n)).join(', ') + ' (gardés avec leur numéro).' : ''}</p>
    ${!st.imp && m.imp ? `<p class="hint">Un import existe déjà pour ce match : il sera remplacé (tes décalages par action sont gardés pour les actions identiques).</p>` : ''}
    <div class="btnrow" style="margin-top:12px"><button class="btn" type="button" data-imp="close">${st.imp ? 'Fermer' : 'Annuler'}</button>
      <button class="btn primary" type="button" data-imp="${st.imp ? 'close' : 'do'}" ${total || st.imp ? '' : 'disabled'}>${st.imp ? 'Terminé' : 'Importer ' + total + ' action' + (total > 1 ? 's' : '')}</button></div>`);
  const d = document.getElementById('dlg'); d.classList.add('imp-dlg');
}
function impMenu() { /* bouton de la barre : reprendre un import commencé, régler le timing, ou choisir un fichier */
  if (!S.m) return;
  if (IMP.pend && IMP.pend.matches) { impDlg(); return; }
  if (S.m.imp) { impImpOpenAdjust(); return; }
  document.getElementById('fileimpcsv').click();
}
function impImpOpenAdjust() { IMP.pend = { imp: S.m.imp, offs: S.m.imp.offs, file: null }; impDlg(); }
function impFile(f) {
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const res = impParse(String(r.result || ''));
    if (res.error) { toast(res.error, 5000); return; }
    const key = impNorm(S.m.adversaire);
    let sel = res.matches.findIndex(x => impNorm(x.opp) === key); if (sel < 0) sel = res.matches.findIndex(x => impNorm(x.opp).includes(key) || key.includes(impNorm(x.opp))); if (sel < 0) sel = res.matches.findIndex(x => x.date === S.m.date); if (sel < 0) sel = 0;
    IMP.pend = { matches: res.matches, sel, file: f.name, offs: S.m.imp && S.m.imp.offs ? Object.assign({}, S.m.imp.offs) : {} };
    impDlg();
  };
  r.onerror = () => toast('Impossible de lire ce fichier.', 4000);
  r.readAsText(f, 'utf-8');
}
function impDo() {
  const st = IMP.pend; if (!st || !st.matches) return;
  const cur = st.matches[st.sel], old = S.m.imp, adj = {};
  if (old) old.ev.forEach(e => { if (e.adj) adj[e.type + '|' + e.period + '|' + e.pc + '|' + e.pnum + '|' + e.act] = e.adj; });
  const ev = cur.ev.map(e => Object.assign({}, e, { adj: adj[e.type + '|' + e.period + '|' + e.pc + '|' + e.pnum + '|' + e.act] || 0 }));
  S.m.imp = { file: st.file, opp: cur.opp, date: cur.date, at: Date.now(), offs: Object.assign({}, st.offs), ev };
  IMP.pend = null; closeDlg(); saveMatch(); impAfter();
  const n = impList(S.m, S.m.imp).length;
  toast(n + ' actions placées sur la vidéo' + (n < impShown(ev).length ? ' · ' + (impShown(ev).length - n) + ' sans repère de période' : '') + '.', 5000);
}
function impAfter() { renderBar(); renderTimeline(); renderJournal(); }

/* ---------- affichage : journal + frise ---------- */
function impTicks() {
  const m = S.m, d = V().duration; if (!m || !m.imp || !d || !isFinite(d)) return '';
  return impList(m, m.imp).map(e => `<div class="tick i-${impKind(e)}" style="left:${(Math.min(Math.max(e.vt / d, 0), 1) * 100).toFixed(3)}%" title="${esc(impText(e))}"></div>`).join('');
}
function impFiltered(m) {
  let L = impList(m, m.imp);
  if (IMP.filter !== 'all') L = L.filter(e => impKind(e) === IMP.filter);
  if (IMP.player) L = L.filter(e => String(e.pnum) === IMP.player);
  return L;
}
function impRender() {
  const box = document.getElementById('impj'); if (!box) return;
  const m = S.m;
  if (!m || !m.imp) { box.innerHTML = ''; box.hidden = true; return; }
  box.hidden = false;
  const all = impShown(m.imp.ev), placed = impList(m, m.imp), L = impFiltered(m);
  const players = [...new Map(all.filter(e => e.pnum && e.type !== 'sub').map(e => [String(e.pnum), e.name || ('#' + e.pnum)])).entries()].sort((a, b) => (parseInt(a[0]) || 999) - (parseInt(b[0]) || 999));
  const offTxt = impPeriods(all).map(n => 'P' + n + ' ' + impSign((m.imp.offs && m.imp.offs[n]) || 0)).join(' · ');
  const pl = IMP.play;
  const rows = L.slice(0, 400).map(e => {
    const k = impKind(e), initial = e.pnum && e.type !== 'sub' ? e.pnum : '·';
    return `<div class="jr imp-r" data-imp="go:${e.i}"><span class="imp-pl i-${k}">${esc(initial)}</span>
      <span class="g">P${e.period} ${fmt(e.pc)}</span><span class="v mono">${fmtL(e.vt)}</span>
      <span class="t">${esc(impText(e))}</span><span class="imp-tag i-${k}">${IMP_TAG[k]}</span>
      <span class="bt"><button class="btn small" type="button" data-imp="nudge:${e.i}:-1" aria-label="Reculer d’une seconde">−1 s</button><button class="btn small" type="button" data-imp="nudge:${e.i}:1" aria-label="Avancer d’une seconde">+1 s</button><button class="btn small" type="button" data-imp="cal:${e.i}" title="Amène la vidéo au vrai moment de l’action puis touche ici : toute la période est recalée">Caler ici</button></span></div>`;
  }).join('');
  box.innerHTML = `<div class="jh"><div class="sect-h" style="margin:0">Stats importées · ${placed.length} actions placées${placed.length < all.length ? ' · ' + (all.length - placed.length) + ' sans repère' : ''}</div>
      <span class="bt"><button class="btn small" type="button" data-imp="adjust">Régler le timing</button><button class="btn small" type="button" data-imp="open">Réimporter</button><button class="btn small danger" type="button" data-imp="del" aria-label="Supprimer l’import">✕</button></span></div>
    <p class="hint" style="margin:2px 0 6px">${esc(m.imp.file || 'fichier')} · décalage : ${offTxt || '—'}</p>
    <div class="imp-chips">${IMP_FILT.map(([k, l]) => `<button class="imp-chip ${IMP.filter === k ? 'on' : ''}" type="button" data-imp="filt:${k}">${l}</button>`).join('')}
      <select class="imp-pick" data-imp-pl aria-label="Filtrer par joueur"><option value="">Tous les joueurs</option>${players.map(([n, nm]) => `<option value="${esc(n)}" ${IMP.player === n ? 'selected' : ''}>#${esc(n)} ${esc(nm.replace(/^#\S+$/, ''))}</option>`).join('')}</select>
      ${pl ? `<button class="btn small primary" type="button" data-imp="stop">■ Arrêter (${pl.i + 1}/${pl.ids.length})</button>` : `<button class="btn small primary" type="button" data-imp="play" ${L.length ? '' : 'disabled'}>▶ Lire la sélection (${L.length})</button>`}</div>
    ${rows || '<p class="hint" style="margin:6px 0 0">Aucune action avec ce filtre.</p>'}
    ${L.length > 400 ? '<p class="hint">Les 400 premières sont affichées : affine avec un filtre.</p>' : ''}
    <p class="hint">Touche une ligne : la vidéo saute 5 s avant l’action. « Caler ici » : amène la vidéo au vrai moment du geste, puis touche : toute la période se recale d’un coup.</p>`;
}

/* ---------- lecture enchaînée de la sélection ---------- */
function impPlayGo(i) {
  const pl = IMP.play, v = V(); if (!pl) return;
  const e = S.m.imp.ev.find(x => x.i === pl.ids[i]);
  if (!e || e.vt == null) { impStop(); return; }
  pl.i = i; pl.a = Math.max(0, e.vt - 5); pl.b = e.vt + 3;
  v.currentTime = pl.a; v.play().catch(() => { });
  impRender();
}
function impStop() { IMP.play = null; impRender(); }
function impTick() {
  const pl = IMP.play; if (!pl) return;
  const v = V(); if (v.currentTime >= pl.b) { if (pl.i + 1 < pl.ids.length) impPlayGo(pl.i + 1); else { v.pause(); toast('Fin de la sélection.', 3000); impStop(); } }
}

/* ---------- clics ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-imp]'); if (!b) return;
  if (e.target.closest('select')) return;
  const [a, x, y] = String(b.dataset.imp).split(':'), m = S.m, v = V();
  if (a === 'go') { if (e.target.closest('button')) return; if (!S.videoReady) { toast('Choisis d’abord la vidéo du match.'); return; } const ev = m.imp.ev.find(z => String(z.i) === x); if (ev && ev.vt != null) v.currentTime = Math.max(0, ev.vt - 5); return; }
  e.stopPropagation();
  if (a === 'menu') impMenu();
  else if (a === 'open') { if (m.imp && IMP.pend && IMP.pend.imp) IMP.pend = null; document.getElementById('fileimpcsv').click(); }
  else if (a === 'pick') document.getElementById('fileimpcsv').click();
  else if (a === 'close') { IMP.pend = IMP.pend && IMP.pend.imp ? null : IMP.pend; closeDlg(); }
  else if (a === 'do') impDo();
  else if (a === 'adjust') impImpOpenAdjust();
  else if (a === 'pset') {
    const st = IMP.pend; if (!st) return; const n = Number(x), tgt = st.imp ? st.imp.offs : st.offs;
    tgt[n] = Math.max(-30, Math.min(30, Math.round(((tgt[n] || 0) + Number(y)) * 10) / 10));
    if (st.imp) { saveMatch(); impAfter(); } impDlg();
  }
  else if (a === 'filt') { IMP.filter = x; impRender(); }
  else if (a === 'nudge') { const ev = m.imp.ev.find(z => String(z.i) === x); if (ev) { ev.adj = Math.round(((ev.adj || 0) + Number(y)) * 10) / 10; saveMatch(); impPlace(m, m.imp); impAfter(); if (S.videoReady && ev.vt != null) v.currentTime = Math.max(0, ev.vt - 5); } }
  else if (a === 'cal') {
    if (!S.videoReady) { toast('Choisis d’abord la vidéo du match.'); return; }
    const ev = m.imp.ev.find(z => String(z.i) === x); if (!ev || ev.vt == null) return;
    const delta = v.currentTime - ev.vt;
    if (Math.abs(delta) < .05) { toast('Déjà calé : la vidéo est au moment de l’action.', 3000); return; }
    m.imp.offs = m.imp.offs || {}; m.imp.offs[ev.period] = Math.round(((m.imp.offs[ev.period] || 0) + delta) * 10) / 10;
    saveMatch(); impAfter(); toast('P' + ev.period + ' recalée (' + impSign(m.imp.offs[ev.period]) + ' au total) : toutes les actions de la période ont bougé.', 5000);
  }
  else if (a === 'play') { const L = impFiltered(m); if (!L.length) return; if (!S.videoReady) { toast('Choisis d’abord la vidéo du match.'); return; } IMP.play = { ids: L.map(z => z.i), i: 0 }; impPlayGo(0); }
  else if (a === 'stop') { V().pause(); impStop(); }
  else if (a === 'del') { if (confirm('Supprimer l’import des stats de ce match ?')) { delete m.imp; IMP.play = null; saveMatch(); impAfter(); } }
}, true);
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'fileimpcsv') { const f = t.files && t.files[0]; t.value = ''; impFile(f); }
  else if (t.dataset && t.dataset.impSel !== undefined && IMP.pend) { IMP.pend.sel = Number(t.value) || 0; impDlg(); }
  else if (t.dataset && t.dataset.impPl !== undefined) { IMP.player = t.value; impRender(); }
});
document.addEventListener('DOMContentLoaded', () => {
  const v = V(); if (!v) return;
  v.addEventListener('timeupdate', impTick);
  v.addEventListener('pause', () => { if (IMP.play && !v.seeking && v.currentTime < IMP.play.b - .3) { IMP.play = null; impRender(); } });
  const d = document.getElementById('dlg'); if (d) d.addEventListener('close', () => d.classList.remove('imp-dlg'));
});
