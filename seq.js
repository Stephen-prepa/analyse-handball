'use strict';
/* Bandeau de séquences (bas de l'écran) et raccourcis clavier.
   Les ajustements de début et de fin sont des décalages : la saisie d'origine n'est jamais modifiée. */
const SC_LABELS = {
  next: 'Séquence suivante', prev: 'Séquence précédente', end5: 'Finir 5 s plus tard', end10: 'Finir 10 s plus tard',
  start5: 'Commencer 5 s plus tôt', start10: 'Commencer 10 s plus tôt', replay: 'Rejouer la séquence', setIn: 'Début ici (image actuelle)', setOut: 'Fin ici (image actuelle)', fs: 'Grand écran / réduire'
};
const seqWin = p => ({ a: Math.max(0, p.start - (p.offS || 0)), b: p.end + (p.offE || 0) });
const seqList = () => (S.m ? S.m.possessions : []);
/* filtre des séquences du bas : par catégorie du marquage rapide (ou « à compléter ») */
/* nombre de dessins (annotations) rattachés à une séquence */
/* à qui appartient un dessin : à la séquence où il a été posé, à celle dont la fenêtre le contient, ou (dessin « orphelin », sans séquence) à la séquence toute proche (4 s) */
const annOwns = (p, a) => {
  if (a.sid === p.id) return true;
  const w = seqWin(p); if (a.t0 >= w.a && a.t0 <= w.b) return true;
  return !seqList().some(q => q.id === a.sid) && a.t0 >= w.a - 4 && a.t0 <= w.b + 4;
};
const seqAnnN = p => { const l = ((S.m && S.m.ann) || []).filter(a => annOwns(p, a)), n = l.filter(a => a.type !== 'joueur').length; return n || (l.length ? 1 : 0); };
const seqVisible = () => { const f = S.seqFilter || [], l = seqList(); return f.length ? l.filter(p => f.includes(p.phase) || (f.includes('__inc') && p.inc) || (f.includes('__ann') && seqAnnN(p) > 0)) : l; };
const catColor = (id, snap) => { const p = id && byId(S.settings.phases, id); return (p && p.color) || snap || '#9AA8B6'; };
const seqTitle = p => [p.phase ? lab(S.settings.phases, p.phase, p.phaseLabel) : 'Situation', p.jeu ? lab(S.settings.jeux, p.jeu, p.jeuLabel) : ''].filter(Boolean).join(' · ');
const seqInfo = p => {
  const w = seqWin(p), res = p.issue ? lab(S.settings.issues, p.issue, p.issueLabel) : '';
  return `<span class="mono">${fmt(w.a)} → ${fmt(w.b)} · ${Math.round(w.b - w.a)} s</span> · ${p.inc ? '<span class="seq-tag">à compléter</span>' : esc(res)}${p.pnum || p.pname ? ' · ' + esc(p.pnum ? '#' + p.pnum : p.pname) : ''}`;
};

function renderBanner() {
  const bar = document.getElementById('seqbar'); if (!bar) return;
  if (S.view !== 'match' || !S.m || S.fs) { bar.hidden = true; renderFsCol(); return; }
  bar.hidden = false;
  const list = seqList(), open = S.seqOpen !== false, sel = list.find(p => p.id === S.seqSel);
  const vis = seqVisible(), f = S.seqFilter || [];
  const cats = []; list.forEach(p => { if (p.phase && !cats.some(c => c.id === p.phase)) cats.push({ id: p.phase, label: lab(S.settings.phases, p.phase, p.phaseLabel), color: catColor(p.phase, p.phaseColor) }); });
  const cnt = id => list.filter(p => p.phase === id).length, nInc = list.filter(p => p.inc).length, nAnn = list.filter(p => seqAnnN(p) > 0).length;
  const chips = list.length > 1 ? `<div class="seq-f"><button type="button" class="seq-fc ${f.length ? '' : 'on'}" data-act="seqfilter" data-f="">Toutes</button>${cats.map(c => `<button type="button" class="seq-fc ${f.includes(c.id) ? 'on' : ''}" style="--cc:${c.color}" data-act="seqfilter" data-f="${esc(c.id)}">${esc(c.label)} <i>${cnt(c.id)}</i></button>`).join('')}${nInc ? `<button type="button" class="seq-fc ${f.includes('__inc') ? 'on' : ''}" style="--cc:#F5B942" data-act="seqfilter" data-f="__inc">À compléter <i>${nInc}</i></button>` : ''}${nAnn ? `<button type="button" class="seq-fc ${f.includes('__ann') ? 'on' : ''}" style="--cc:#F5D547" data-f="__ann" data-act="seqfilter">✎ Annotées <i>${nAnn}</i></button>` : ''}</div>` : '';
  const head = `<div class="seq-h"><b>Séquences · ${f.length ? vis.length + '/' : ''}${list.length}</b><span class="muted seq-hint">${list.some(p => p.inc) ? 'bord orange = à compléter' : 'touche une carte pour la revoir'}</span><span class="grow"></span>
    <button class="btn small" type="button" data-vx="ask">🎬 Exporter en vidéo</button>
    <button class="btn small" type="button" data-act="fs">Plein écran (F)</button>
    <button class="btn small" type="button" data-act="seqtoggle" aria-label="${open ? 'Réduire le bandeau' : 'Agrandir le bandeau'}">${open ? '▾' : '▴'}</button></div>`;
  if (!open) { bar.innerHTML = head; if (typeof updateScrubMode === 'function') updateScrubMode(); return; }
  const headF = head + chips;
  let editor = '<p class="seq-help">Touche une carte pour la revoir, puis règle son début et sa fin.</p>';
  if (sel) {
    const w = seqWin(sel), dur = S.videoReady && isFinite(V().duration) ? V().duration : w.b + 8;
    let rg = S.seqRng; if (!rg || rg.id !== sel.id || rg.dur !== dur || w.a < rg.r0 || w.b > rg.r1) rg = S.seqRng = { id: sel.id, dur, r0: Math.max(0, w.a - 8), r1: Math.min(dur, w.b + 8) };
    const r0 = rg.r0, r1 = rg.r1, pc = t => (((t - r0) / ((r1 - r0) || 1)) * 100).toFixed(2);
    const bt = (which, d, txt, cls) => `<button class="btn small ${cls || ''}" type="button" data-act="seqshift" data-id="${sel.id}" data-w="${which}" data-d="${d}">${txt}</button>`;
    editor = `<div class="seq-ed" style="--cc:${catColor(sel.phase, sel.phaseColor)}">
      <div class="seq-en"><b>${esc(seqTitle(sel))}</b><span class="seq-dur"><span id="seqdur">${Math.round(w.b - w.a)}</span> s <span class="muted mono">${fmt(w.a)} → ${fmt(w.b)}</span></span></div>
      <div class="seq-stripw"><div class="seq-strip" data-id="${sel.id}" data-r0="${r0}" data-r1="${r1}">
        <div class="seq-band" style="left:${pc(w.a)}%;width:${(pc(w.b) - pc(w.a)).toFixed(2)}%"></div>
        <button type="button" class="seq-hd s" style="left:${pc(w.a)}%" data-hd="s" aria-label="Début : glisser"><i></i></button>
        <button type="button" class="seq-hd e" style="left:${pc(w.b)}%" data-hd="e" aria-label="Fin : glisser"><i></i></button>
      </div><div class="seq-strip-l"><span>${fmt(r0)}</span><span>Glisse les deux bords pour régler le début et la fin</span><span>${fmt(r1)}</span></div></div>
      <div class="seq-btns">
        <div class="seq-bg"><span class="seq-bl">Début plus tôt</span>${bt('s', -1, '+1 s')}${bt('s', -2, '+2 s')}${bt('s', -5, '+5 s')}${bt('s', 1, 'Couper 1 s', 'cut')}</div>
        <div class="seq-bg"><span class="seq-bl">Fin plus tard</span>${bt('e', 1, '+1 s')}${bt('e', 2, '+2 s')}${bt('e', 5, '+5 s')}${bt('e', -1, 'Couper 1 s', 'cut')}</div>
      </div>
      <div class="seq-ea"><button class="btn small" type="button" data-act="seqplay" data-id="${sel.id}">▶ Revoir</button><button class="btn small" type="button" data-vx="ask:${sel.id}">🎬 Exporter</button><button class="btn small" type="button" data-act="seqreset" data-id="${sel.id}" ${(sel.offS || sel.offE) ? '' : 'disabled'}>↺ Origine</button></div></div>
      <p class="seq-help">Après chaque réglage, la séquence se rejoue. Ta saisie d’origine n’est jamais modifiée.</p>`;
  }
  const cards = vis.map(p => `<div class="seq-card ${p.id === S.seqSel ? 'sel' : ''} ${p.inc ? 'inc' : ''}" style="--cc:${catColor(p.phase, p.phaseColor)}" data-act="seqplay" data-id="${p.id}" role="button" tabindex="0">
      <div class="seq-t"><b>${esc(seqTitle(p))}</b>${seqAnnN(p) ? `<span class="seq-an" title="Séquence annotée">✎ ${seqAnnN(p)}</span>` : ''}</div><div class="seq-m">${seqInfo(p)}${(p.offS || p.offE) ? ' · ajustée' : ''}</div></div>`).join('');
  bar.innerHTML = headF + editor + `<div class="seq-row">${cards || `<p class="hint" style="margin:6px 0">${list.length ? 'Aucune séquence dans ce filtre. Touche « Toutes » pour tout revoir.' : 'Aucune séquence. Les situations que tu marques apparaissent ici.'}</p>`}</div>`;
  const c = bar.querySelector('.seq-card.sel'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (typeof journalSel === 'function') journalSel(true);
  if (typeof updateScrubMode === 'function') updateScrubMode();
}

/* grand écran : la vidéo remplit la fenêtre, une colonne montre les dernières séquences */
function setFs(on) {
  S.fs = !!on && S.view === 'match';
  const m = document.getElementById('match'); if (m) { m.classList.toggle('fs', S.fs); m.classList.toggle('band', fsBandOn()); }
  document.body.classList.toggle('fs', S.fs);
  { const f = fsb(); f.open = fsBandOn(); f.t0 = null; }      // mode bandeau : la palette est là dès l'entrée en grand écran
  const b = document.getElementById('fsbtn'); if (b) b.textContent = S.fs ? 'Réduire (F)' : 'Plein écran (F)';
  const mb = document.getElementById('fsmodebtn'); if (mb) mb.textContent = 'Mode : ' + (S.settings.saisie.fsMode === 'band' ? 'bandeau' : 'classique');
  renderFsCol(); if (S.m) renderBanner();
}

/* grand écran, mode « bandeau » : les étapes du marquage rapide s'affichent en bas de la vidéo, sans quitter le grand écran.
   Mêmes étapes, mêmes boutons, même enregistrement que le panneau de droite : seul l'endroit change. */
const fsBandOn = () => !!(S.fs && S.settings.saisie.fsMode === 'band');
const fsb = () => S.fsb || (S.fsb = { open: false, t0: null, wall0: 0 });
function fsbOpen() {
  if (!needVideo()) return;
  const f = fsb();
  if (!S.rq.cur) { f.t0 = V().currentTime; f.wall0 = performance.now(); }   // l'instant du « Marquer » compte, pas celui du 2e appui
  f.open = true; renderFsBand();
}
function fsbClose() { const f = fsb(); f.open = false; f.t0 = null; renderFsBand(); }
function fsModeToggle() {
  const k = S.settings.saisie; k.fsMode = k.fsMode === 'band' ? 'classic' : 'band';
  saveSettings(); fsbClose(); setFs(S.fs);
  toast(k.fsMode === 'band' ? 'Grand écran : mode bandeau' : 'Grand écran : mode classique');
}
function renderFsBand() {
  const el = document.getElementById('fsband'); if (!el) return;
  if (!fsBandOn() || !S.m) { el.hidden = true; el.dataset.h = ''; el.innerHTML = ''; return; }
  const c = S.rq.cur, f = fsb(), ord = rqOrder();
  const mk = document.getElementById('fsmark'); if (mk) { mk.textContent = c ? '● Continuer' : '● Marquer'; mk.style.display = f.open ? 'none' : ''; }
  const undo = S.rq.undoId && Date.now() < S.rq.undoUntil ? '<div class="rq-undo"><span>Situation enregistrée</span><button class="btn small" type="button" data-act="rqundo">Annuler</button><i></i></div>' : '';
  let html = '';
  if (f.open) {
    const nx = c ? rqNext(c) : ord[0], done = c ? ord.filter(s => rqFilled(s, c)) : [];
    const crumbs = done.map(s => `<button type="button" class="rq-crumb" ${s === 'phase' ? `style="--cc:${esc(catColor(c.phase))}"` : ''} data-act="rqclear" data-s="${s}">${esc(rqValueLabel(s, c[s]))} ✕</button>`).join('');
    let body = '';
    if (nx) {
      const opts = rqOptions(nx, c || {}), n = opts.length;
      const cols = nx === 'joueur' ? (n <= 8 ? n : n <= 16 ? 8 : 10) : n <= 4 ? n : n <= 8 ? 4 : n <= 10 ? 5 : 6;
      body = n ? rqGrid(nx, opts, null, Math.max(1, cols))
        : `<p class="hint">Aucun choix disponible pour cette étape.</p>${nx === 'joueur' ? '<button class="btn" type="button" data-act="sheet">Composer la feuille</button>' : ''}`;
    }
    html = `<div class="fsb-h"><span class="fsb-t">${done.length + 1} · ${nx ? STEP_TITLE[nx] : ''}</span><span class="rq-timer fsb-timer">objectif 4 s</span><span class="grow"></span><button class="btn small" type="button" data-act="fsbclose">⌄ Replier</button></div>`
      + (crumbs ? `<div class="rq-crumbs">${crumbs}</div>` : '') + body + undo;
  } else html = undo;
  el.hidden = !html;
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
}
function renderFsCol() {
  const col = document.getElementById('fscol'); if (!col) return;
  renderFsBand();
  if (!S.fs || !S.m) { col.hidden = true; return; }
  col.hidden = false;
  const band = fsBandOn();
  const first = rqOrder()[0], opts = rqOptions(first, S.rq.cur || {});
  const marks = opts.length ? rqGrid(first, opts, S.rq.cur && S.rq.cur[first], 2)
    : first === 'joueur' ? '<p class="hint">Aucun joueur sur la feuille de match.</p>' : '<p class="hint">Aucune catégorie : ajoute-en dans Réglages.</p>';
  const undo = S.rq.undoId && Date.now() < S.rq.undoUntil ? '<div class="rq-undo"><span>Situation enregistrée</span><button class="btn small" type="button" data-act="rqundo">Annuler</button><i></i></div>' : '';
  const list = [...seqList()].sort((a, b) => (b.wall || 0) - (a.wall || 0)).slice(0, band ? 2 : 3);
  col.innerHTML = (band ? '' : `<div class="sect-h" style="margin:0">Marquer · ${STEP_TITLE[first]}</div>${marks}${undo}`) + `
    <div class="sect-h" style="margin:8px 0 0">Dernières séquences</div>
    ${list.map(p => `<button type="button" class="fs-card" style="--cc:${catColor(p.phase, p.phaseColor)}" data-act="fscard" data-id="${p.id}"><b>${esc(seqTitle(p))}</b><span>${seqInfo(p)}</span></button>`).join('') || '<p class="hint" style="margin:0">Aucune séquence pour l’instant.</p>'}
    <button class="btn" type="button" data-act="fsall">Toutes les séquences</button>`;
}

function seqPlay(id, from) {
  const p = seqList().find(x => x.id === id); if (!p) return;
  S.seqSel = id;
  if (S.videoReady) {
    const w = seqWin(p), v = V(), target = from != null ? Math.min(Math.max(w.a, from), w.b - 0.5) : w.a;
    /* on attend que l'image soit bien positionnée avant de lancer : sinon certains navigateurs jouent le son sans afficher l'image */
    S.playWin = null;
    let started = false;
    const start = () => { if (started) return; started = true; v.removeEventListener('seeked', start); S.playWin = { id, b: w.b }; playV(); };
    if (Math.abs(v.currentTime - target) < 0.05 && v.readyState >= 2) start();
    else { v.addEventListener('seeked', start); v.currentTime = target; setTimeout(start, 1500); }
  }
  else toast('Choisis d’abord la vidéo du match.');
  renderBanner(); renderFsCol();
}
/* d > 0 : l'instant se décale plus tard ; d < 0 : plus tôt */
function seqShift(id, which, d) {
  const p = seqList().find(x => x.id === id); if (!p) return;
  const w = seqWin(p), dur = S.videoReady && isFinite(V().duration) ? V().duration : Infinity;
  if (which === 's') { const t = Math.min(Math.max(0, w.a + d), w.b - 1); p.offS = p.start - t; }
  else { const t = Math.max(Math.min(dur, w.b + d), w.a + 1); p.offE = t - p.end; }
  p.updated = Date.now(); saveMatch(); renderJournal(); renderTimeline();
  const n = seqWin(p); seqPlay(id, which === 's' ? n.a : n.b - 5);
}
function seqHere(id, which) {
  const p = seqList().find(x => x.id === id); if (!p) return;
  if (!S.videoReady) { toast('Choisis d’abord la vidéo du match.'); return; }
  const t = V().currentTime, w = seqWin(p);
  if (which === 's') { if (t > w.b - 1) { toast('Le début doit être avant la fin.'); return; } p.offS = p.start - t; }
  else { if (t < w.a + 1) { toast('La fin doit être après le début.'); return; } p.offE = t - p.end; }
  saveMatch(); renderJournal(); renderTimeline(); renderBanner();
  toast((which === 's' ? 'Début' : 'Fin') + ' placé à ' + fmtL(t));
}
function seqReset(id) { const p = seqList().find(x => x.id === id); if (!p) return; p.offS = 0; p.offE = 0; saveMatch(); renderJournal(); renderTimeline(); seqPlay(id); }
function seqSelect(dir) {
  let l = seqVisible(); if (!l.length) l = seqList(); if (!l.length) return;
  let i = l.findIndex(x => x.id === S.seqSel); i = i < 0 ? (dir > 0 ? 0 : l.length - 1) : Math.min(l.length - 1, Math.max(0, i + dir));
  seqPlay(l[i].id);
}
function seqTick() {
  const pw = S.playWin; if (!pw) return;
  const v = V();
  if (v.paused) { S.playWin = null; return; }
  if (v.currentTime >= pw.b) { v.pause(); S.playWin = null; if (S.pl && S.pl.auto) plAdvance(); }
}

/* raccourcis clavier : la touche de chaque action se règle dans Réglages */
document.addEventListener('keydown', e => {
  if (S.view !== 'match' || !S.m) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (['input', 'textarea', 'select'].includes(tag) || $('#dlg').open || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape' && S.fs) { if (fsBandOn() && fsb().open) fsbClose(); else setFs(false); return; }
  const ph = !e.repeat && !(S.ann && S.ann.on) && S.settings.phases.find(p => p.key && p.key === e.key);
  if (ph) { e.preventDefault(); rqPick('phase', ph.id); return; }
  const sc = S.settings.shortcuts, act = Object.keys(sc).find(k => sc[k] === e.key);
  if (!act) return;
  if (act === 'fs') { e.preventDefault(); setFs(!S.fs); return; }
  const p = seqList().find(x => x.id === S.seqSel), v = V();
  if (S.fs && S.settings.saisie.fsShrink && !fsBandOn() && (p || act === 'next' || act === 'prev')) setFs(false);
  if (act === 'next') { e.preventDefault(); seqSelect(1); return; }
  if (act === 'prev') { e.preventDefault(); seqSelect(-1); return; }
  if (act === 'replay') { e.preventDefault(); if (p) seqPlay(p.id); else if (S.videoReady) { v.currentTime = Math.max(0, v.currentTime - S.settings.saisie.replaySec); playV(); } return; }
  if (!p) { toast('Choisis d’abord une séquence (touche ] ou clic sur une carte).'); return; }
  e.preventDefault();
  if (act === 'end5') seqShift(p.id, 'e', 5);
  else if (act === 'end10') seqShift(p.id, 'e', 10);
  else if (act === 'start5') seqShift(p.id, 's', -5);
  else if (act === 'start10') seqShift(p.id, 's', -10);
  else if (act === 'setIn' && S.videoReady) { p.offS = p.start - v.currentTime; saveMatch(); renderJournal(); renderTimeline(); toast('Début de séquence : ' + fmtL(v.currentTime)); }
  else if (act === 'setOut' && S.videoReady) { p.offE = v.currentTime - p.end; saveMatch(); renderJournal(); renderTimeline(); toast('Fin de séquence : ' + fmtL(v.currentTime)); }
});

function shortcutsCard() {
  const sc = S.settings.shortcuts;
  return `<div class="card"><div class="card-h"><h2>Raccourcis clavier (Mac)</h2></div>
    <p class="hint">Touche une case puis appuie sur la touche voulue. Majuscule = Maj + la lettre. Les raccourcis agissent sur la séquence sélectionnée dans le bandeau du bas. Les touches des catégories se règlent dans la liste « Catégories ». Déjà fixes : Espace, ← → (±1 s, Maj ±5 s), virgule et point (image par image).</p>
    ${Object.keys(SC_LABELS).map(k => `<div class="list-row"><label for="sc-${k}" style="flex:1">${SC_LABELS[k]}</label><input id="sc-${k}" class="w-num" type="text" readonly value="${esc(sc[k])}" data-sc="${k}" style="text-align:center;font-weight:700"></div>`).join('')}
    <button class="btn" type="button" data-act="scdefault">Remettre les raccourcis par défaut</button></div>`;
}
document.addEventListener('keydown', e => {
  const t0 = e.target;
  if (t0.dataset && t0.dataset.pkey !== undefined) {       /* touche d'une catégorie */
    if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
    e.preventDefault();
    const ph = S.settings.phases[Number(t0.dataset.pkey)]; if (!ph) return;
    if (e.key === 'Backspace' || e.key === 'Delete') { ph.key = ''; t0.value = ''; saveSettings(); toast('Touche retirée.'); return; }
    if (e.key.length !== 1) { toast('Une touche simple (lettre, chiffre ou symbole). Retour arrière pour la retirer.'); return; }
    const sc = S.settings.shortcuts, ck = Object.keys(sc).find(k => sc[k] === e.key);
    if (ck) { toast('Déjà utilisée pour : ' + SC_LABELS[ck]); return; }
    const other = S.settings.phases.find(p => p !== ph && p.key === e.key);
    if (other) { toast('Déjà utilisée pour la catégorie : ' + other.label); return; }
    ph.key = e.key; t0.value = e.key.toUpperCase(); saveSettings(); toast('Touche ' + e.key.toUpperCase() + ' → ' + ph.label); return;
  }
  const t = e.target; if (!t.dataset || !t.dataset.sc) return;
  if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
  e.preventDefault();
  if (e.key.length !== 1 && e.key !== 'Enter') { toast('Une touche simple (lettre, chiffre ou symbole).'); return; }
  const sc = S.settings.shortcuts, clash = Object.keys(sc).find(k => k !== t.dataset.sc && sc[k] === e.key);
  if (clash) { toast('Déjà utilisée pour : ' + SC_LABELS[clash]); return; }
  const pc = S.settings.phases.find(p => p.key === e.key);
  if (pc) { toast('Déjà utilisée pour la catégorie : ' + pc.label); return; }
  sc[t.dataset.sc] = e.key; t.value = e.key; saveSettings();
});

document.addEventListener('focusin', e => { const t = e.target; if (t.dataset && t.dataset.pkey !== undefined) t.placeholder = 'Appuie sur une touche…'; });
document.addEventListener('focusout', e => { const t = e.target; if (t.dataset && t.dataset.pkey !== undefined) t.placeholder = 'aucune'; });

/* glisser les bords de la séquence sur la barre : échelle stable, zone de saisie large, la barre s'élargit si on pousse au bord */
(() => {
  let d = null;
  const f1 = t => fmt(Math.floor(t)) + '.' + Math.floor((t % 1) * 10);
  const upd = () => {
    if (!d || d.x == null) return;
    const r = d.strip.getBoundingClientRect(), f = Math.min(1, Math.max(0, (d.x - r.left) / (r.width || 1)));
    let t = d.r0 + f * (d.r1 - d.r0);
    t = d.which === 's' ? Math.min(t, d.b - 1) : Math.max(t, d.a + 1);
    t = Math.max(d.r0, Math.min(d.r1, t)); d.t = t;
    const pc = x => ((x - d.r0) / ((d.r1 - d.r0) || 1)) * 100, a = d.which === 's' ? t : d.a, b = d.which === 'e' ? t : d.b;
    const hs = d.strip.querySelector('.seq-hd.s'), he = d.strip.querySelector('.seq-hd.e');
    hs.style.left = pc(a) + '%'; he.style.left = pc(b) + '%';
    const band = d.strip.querySelector('.seq-band'); band.style.left = pc(a) + '%'; band.style.width = (pc(b) - pc(a)) + '%';
    const du = document.getElementById('seqdur'); if (du) du.textContent = Math.round(b - a);
    const lb = d.strip.parentNode.querySelectorAll('.seq-strip-l span');
    if (lb.length === 3) { lb[0].textContent = fmt(d.r0); lb[2].textContent = fmt(d.r1); lb[1].textContent = (d.which === 's' ? 'Début ' : 'Fin ') + f1(t) + ' · ' + (b - a).toFixed(1) + ' s'; }
    if (S.videoReady && Date.now() - d.last > 120) { d.last = Date.now(); const v = V(); v.pause(); S.playWin = null; v.currentTime = t; }
  };
  document.addEventListener('pointerdown', e => {
    const h = e.target.closest && e.target.closest('.seq-hd'); if (!h) return;
    const strip = h.closest('.seq-strip'), p = seqList().find(x => x.id === strip.dataset.id); if (!p) return;
    e.preventDefault(); h.setPointerCapture(e.pointerId);
    const w = seqWin(p), dur = S.videoReady && isFinite(V().duration) ? V().duration : Infinity;
    d = { h, strip, p, which: h.dataset.hd, r0: Number(strip.dataset.r0), r1: Number(strip.dataset.r1), a: w.a, b: w.b, t: null, last: 0, x: null, dur };
    h.classList.add('drag');
    /* si on pousse la poignée contre un bord de la barre, la barre s'élargit pour continuer */
    d.timer = setInterval(() => {
      if (!d || d.x == null) return; const r = d.strip.getBoundingClientRect(), span = d.r1 - d.r0, k = span * .05;
      if (d.x > r.right - 14 && d.r1 < d.dur) { d.r1 = Math.min(d.dur, d.r1 + k); upd(); }
      else if (d.x < r.left + 14 && d.r0 > 0) { d.r0 = Math.max(0, d.r0 - k); upd(); }
    }, 80);
  });
  document.addEventListener('pointermove', e => { if (!d) return; d.x = e.clientX; upd(); });
  const fin = e => {
    if (!d) return;
    const x = d; d = null; clearInterval(x.timer); x.h.classList.remove('drag');
    if (e.type === 'pointercancel' || x.t == null) { renderBanner(); return; }
    S.seqRng = { id: x.p.id, dur: x.dur === Infinity ? (S.videoReady && isFinite(V().duration) ? V().duration : x.r1 + 8) : x.dur, r0: x.r0, r1: x.r1 };
    if (x.which === 's') x.p.offS = x.p.start - x.t; else x.p.offE = x.t - x.p.end;
    x.p.updated = Date.now(); saveMatch(); renderJournal(); renderTimeline();
    const n = seqWin(x.p); seqPlay(x.p.id, x.which === 's' ? n.a : Math.max(n.a, n.b - 4));
  };
  document.addEventListener('pointerup', fin);
  document.addEventListener('pointercancel', fin);
})();
