'use strict';
/* Suivi automatique des joueurs : les ancres « Joueur » suivent le joueur pendant la lecture.
   Le calcul se fait sur l'appareil (module track.js, rien n'est envoyé). Ici : panneau, réglages,
   écriture des positions dans les ancres, arrêt immédiat, correction et reprise. */
const SV_TOL = { 1: 'Très strict', 2: 'Strict', 3: 'Normal', 4: 'Souple', 5: 'Très souple' };
const SV_TNOTE = {
  1: 'S’arrête au moindre doute. Utile quand les joueurs sont très serrés, mais tu devras corriger souvent.',
  2: 'S’arrête facilement : peu de risque de se tromper de joueur.',
  3: 'Réglage de départ : bon équilibre entre arrêts et erreurs.',
  4: 'S’arrête moins souvent mais accepte plus de doutes : surveille la traînée pointillée.',
  5: 'Ne s’arrête presque jamais : l’ancre peut passer sur un autre joueur sans le dire.'
};
const SV_ZONE = { S: 'Petite', M: 'Moyenne', L: 'Grande' };
const SV_WHY = {
  low: 'Il est masqué, flou ou sorti du cadre.',
  amb: 'Deux joueurs se ressemblent trop : mieux vaut s’arrêter que de se tromper.',
  edge: 'Il est arrivé au bord de l’image.',
  id: 'Ce n’est plus le même joueur qu’au départ.',
  cross: 'Après le croisement, impossible de savoir qui est qui.'
};
const SV = { run: null, sess: null, raw: {}, ui: 0 };
const svdec = n => (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');
const svT = t => fmt(t) + ',' + Math.floor((Math.max(0, t) % 1) * 10);
const svCap = x => Math.min(x, V().duration || x);

/* état du panneau (propre au match ouvert) */
const svSt = () => {
  const a = A(), id = S.m && S.m.id;
  if (!a.sv || a.sv.mid !== id) a.sv = { mid: id, state: 'idle', set: false, lost: null, done: null, err: '' };
  return a.sv;
};
/* réglages enregistrés avec les autres réglages de l'app */
const svCfg = () => Object.assign({ tol: 3, zone: 'M', dur: 7, cross: true, tool: 'faisceau' }, (S.settings && S.settings.suivi) || {});
function svSetCfg(k, v) { S.settings.suivi = Object.assign(svCfg(), { [k]: v }); try { saveSettings(); } catch (e) { } }
/* ancres visibles à l'instant t */
const svAncs = t => annList().filter(a => a.type === 'joueur' && t >= a.t0 - .06 && t <= a.t1 + .06);
/* le suivi est-il possible avec cette vidéo ? (renvoie la raison sinon) */
function svCan() {
  if (typeof TRK === 'undefined' || !TRK.run) return 'Le module de suivi n’est pas chargé : ferme et rouvre l’app.';
  if (!S.m || !S.videoReady) return 'Choisis d’abord la vidéo du match.';
  if (S.exporting) return 'Un export vidéo est en cours : attends sa fin.';
  if (S.linkTry && !S.linkTry.cors) return 'Cette vidéo est lue depuis un lien que le site protège : l’app ne peut pas lire l’image pour la suivre. Ouvre-la depuis un fichier de l’appareil, ou depuis Google Drive avec ta clé Google (Réglages › Vidéo depuis un lien).';
  return '';
}
/* l'image affichée est-elle dans une zone déjà suivie ? 'end' = tout au bout (on peut poursuivre), 'in' = au milieu (on peut reprendre ici) */
function svCtx(ancs, t) {
  let c = null;
  ancs.forEach(a => ((a.trk && a.trk.r) || []).forEach(r => {
    if (t < r[0] - .05 || t > r[1] + .05) return;
    const k = Math.abs(t - r[1]) < .15 ? 'end' : (t > r[0] + .05 && t < r[1]) ? 'in' : null;
    if (k === 'in' || (k === 'end' && c !== 'in')) c = k;
  }));
  return c;
}

/* ---- positions : lissage léger puis allègement (on ne garde que les points utiles) ---- */
function svSmooth(p) {
  const n = p.length, o = p.map(q => ({ t: q.t, x: q.x, y: q.y }));
  if (n < 5) return o;
  const W = [1, 2, 3, 2, 1];
  /* pas de lissage près d'un trou (croisement traversé à l'aveugle) : on ne mélange pas de points éloignés dans le temps */
  const gap = i => p[i + 1].t - p[i].t > .25;
  for (let i = 2; i < n - 2; i++) {
    if (gap(i - 2) || gap(i - 1) || gap(i) || gap(i + 1)) continue;
    let sx = 0, sy = 0, sw = 0;
    for (let k = -2; k <= 2; k++) { const w = W[k + 2]; sx += p[i + k].x * w; sy += p[i + k].y * w; sw += w; }
    o[i].x = sx / sw; o[i].y = sy / sw;
  }
  return o;
}
function svThin(p, eps, asp) {
  const n = p.length; if (n < 3) return p.slice();
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const P0 = p[a], P1 = p[b], dt = (P1.t - P0.t) || 1e-6; let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const k = (p[i].t - P0.t) / dt, qx = P0.x + (P1.x - P0.x) * k, qy = P0.y + (P1.y - P0.y) * k, d = Math.hypot(p[i].x - qx, (p[i].y - qy) * asp);
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps || (P1.t - P0.t > .8)) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

/* ---- lancement ---- */
function svStart(resume) {
  const v = V(), st = svSt(), cfg = svCfg(), why = svCan();
  if (S.tracking) return;
  if (why) { st.err = why; toast(why, 5000); renderAnnTools(); return; }
  v.pause(); S.playWin = null; if (S.pl) { try { plStop(); } catch (e) { } }
  const t = v.currentTime;
  let sess = resume ? SV.sess : null, ancs;
  if (sess) ancs = sess.ids.map(annById).filter(a => a && t >= a.t0 - .06 && t <= a.t1 + .06);
  else ancs = svAncs(t);
  if (!ancs.length) { toast('Pose d’abord des ancres sur l’image (outil « Joueur »), puis lance le suivi.', 4500); return; }
  let dur = cfg.dur;
  if (sess) {
    /* reprise après correction : on garde la durée prévue au départ (réglable), sans en redonner de nouvelles */
    dur = Math.max(1, sess.t0 + cfg.dur - t);
    ancs.forEach(a => { const g = sess.ghost[a.id], p = pjPos(a, t); if (g && Math.hypot(p.x - g.x, p.y - g.y) > .004) { sess.fixes++; sess.fx[a.id] = (sess.fx[a.id] || 0) + 1; (a.trk = a.trk || { r: [], fx: [] }).fx.push(t); } });
  } else {
    annPush(); const un = A().undo;
    sess = SV.sess = { t0: t, ids: [], snap: un[un.length - 1], undoLen: un.length - 1, base: {}, conf: {}, trail: {}, ghost: {}, fixes: 0, fx: {}, t1o: {} };
    ancs.forEach(a => { sess.t1o[a.id] = a.t1; });
  }
  sess.co = {}; sess.nx = 0; sess.plan = cfg.dur; sess.tol = cfg.tol; sess.zone = cfg.zone; sess.t = t; sess.tStart = t; sess.ids = ancs.map(a => a.id); sess.prev = { muted: v.muted };
  SV.raw = {};
  ancs.forEach(a => {
    const p = pjPos(a, t);
    a.kf = a.kf.filter(k => k.t < t - .02); a.kf.push({ t, x: p.x, y: p.y }); a.t0 = Math.min(a.t0, a.kf[0].t); a.t1 = Math.max(a.t1, svCap(t + dur + 1));
    sess.base[a.id] = a.kf.slice(); SV.raw[a.id] = [{ t, x: p.x, y: p.y }];
    (sess.trail[a.id] = sess.trail[a.id] || []).push({ t, x: p.x, y: p.y });
    a.trk = a.trk || { r: [], fx: [] }; a.trk.cx = (a.trk.cx || []).filter(c => c[1] <= t + .02);
    a.trk.r = a.trk.r.map(r => [r[0], Math.min(r[1], t)]).filter(r => r[1] - r[0] > .05); a.trk.fx = a.trk.fx.filter(f => f <= t + .02);
  });
  if (!resume && cfg.tool && cfg.tool !== 'none') {
    sess.made = sess.made || [];
    ancs.forEach(a => {
      if (annList().some(d => d.follow === a.id && d.type === cfg.tool && t >= d.t0 - .05 && t <= d.t1 + .05)) return;
      const d = svMake(cfg.tool, a, t, svCap(t + (A().dur || 4))); if (d) { S.m.ann = annList().concat([d]); annFired.add(d.id); sess.made.push(d.id); }
    });
  }
  const st0 = A(); st0.sel = null;
  S.tracking = true; document.body.classList.add('trk-on'); annHold = null; annLast = null;
  st.state = 'run'; st.lost = null; st.done = null; st.err = ''; st.set = false;
  renderAnnTools();
  const items = ancs.map(a => { const q = a.kf[a.kf.length - 1]; return { id: a.id, x: q.x, y: q.y }; });
  const r = TRK.run(v, items, { tol: cfg.tol, zone: cfg.zone, dur, rate: .5, cross: cfg.cross !== false }, { frame: svFrame, stop: svFinish });
  if (S.tracking) SV.run = r;
}
function svFrame(t, res) {
  const sess = SV.sess; if (!sess) return;
  if (!S.m || S.view !== 'match') { if (SV.run) SV.run.stop(); return; }
  sess.t = t;
  res.forEach(r => {
    const a = annById(r.id); if (!a || !SV.raw[r.id]) return;
    sess.co[r.id] = !!r.skip;
    if (r.skip) return; /* croisement en cours : pas de point enregistré, la position sera reliée à la sortie du croisement */
    if (r.reacq) { (a.trk = a.trk || { r: [], fx: [] }); const cx = (a.trk.cx = a.trk.cx || []), n0 = Math.max(sess.t0, r.tl != null ? r.tl : t), q = cx[cx.length - 1];
      if (q && n0 - q[1] < .8) q[1] = t; else cx.push([n0, t]); }
    const pt = { t, x: r.x, y: r.y }; SV.raw[r.id].push(pt); a.kf.push(pt); sess.conf[r.id] = r.score; sess.trail[r.id].push(pt);
  });
}
/* range les positions d'une ancre : lissage, allègement, zone suivie (pour la frise) */
function svCommit(a, sess, isGhost) {
  const raw = SV.raw[a.id] || [], base = sess.base[a.id] || a.kf, good = isGhost ? raw.slice(0, -1) : raw;
  if (!good.length) return;
  const v = V(), asp = (v.videoHeight || 9) / (v.videoWidth || 16);
  const th = svThin(svSmooth(good), .0012, asp);
  a.kf = base.concat(th.slice(1));
  const tGood = good[good.length - 1].t, tStart = sess.tStart;
  if (isGhost) { const g = raw[raw.length - 1]; a.kf.push({ t: g.t, x: g.x, y: g.y }); sess.ghost[a.id] = { t: g.t, x: g.x, y: g.y }; }
  a.t0 = Math.min(a.t0, a.kf[0].t);
  a.t1 = Math.max(sess.t1o[a.id] != null ? sess.t1o[a.id] : a.t1, svCap(a.kf[a.kf.length - 1].t + 1));
  a.trk = a.trk || { r: [], fx: [] };
  if (tGood - tStart > .05) {
    const r = a.trk.r, last = r[r.length - 1];
    if (last && tStart - last[1] < .15) last[1] = tGood; else r.push([tStart, tGood]);
  }
}
function svFinish(info) {
  const st = svSt(), sess = SV.sess, v = V(); SV.run = null;
  S.tracking = false; document.body.classList.remove('trk-on');
  if (!sess) { st.state = 'idle'; return; }
  try { v.muted = sess.prev.muted; v.playbackRate = SPEEDS[S.speedIdx]; } catch (e) { }
  annLast = null; annHold = null;
  const lostIds = [];
  if (info.reason === 'lost' && info.results) {
    info.results.forEach(r => {
      if (!SV.raw[r.id]) return;
      SV.raw[r.id].push({ t: info.t, x: r.x, y: r.y }); sess.conf[r.id] = r.score;
      if (!r.ok) lostIds.push(r.id);
    });
  }
  const tracked = sess.ids.some(id => (SV.raw[id] || []).length >= 3) || (info.reason === 'lost' && lostIds.length);
  if (!tracked && info.reason !== 'lost') {
    /* rien n'a été suivi : on remet tout comme avant */
    svCancel(true); st.err = info.reason === 'error' ? (info.why || 'Le suivi n’a pas pu démarrer.') : info.reason === 'end' ? 'Il n’y a plus d’image à suivre : la vidéo est arrivée à sa fin. Place-toi plus tôt dans la vidéo.' : 'Le suivi a été arrêté avant la première image.';
    renderAnnTools(); return;
  }
  sess.ids.forEach(id => { const a = annById(id); if (a) svCommit(a, sess, lostIds.includes(id)); });
  if (info.reason === 'lost' && lostIds.length) {
    const sc = {}; (info.results || []).forEach(r => { sc[r.id] = r.score; });
    const am = {}; (info.results || []).forEach(r => { am[r.id] = r.amb; });
    st.state = 'lost'; st.lost = { ids: lostIds, pending: lostIds.slice(), why: info.why || 'low', t: info.t, score: sc, amb: am };
    try { v.currentTime = info.t; } catch (e) { }
    A().sel = annById(lostIds[0]) || null;
    annSave(); renderAnnTools(); return;
  }
  let note = '';
  if (info.reason === 'user') note = 'Arrêté par toi à ' + svT(info.t) + '.';
  else if (info.reason === 'error') note = (info.why || 'Le suivi s’est arrêté.');
  else if (info.reason === 'end') note = 'Fin de la vidéo.';
  svDone(note);
}
/* fin d'un suivi : on prolonge les dessins attachés pour qu'ils restent affichés tant que l'ancre est suivie */
function svExtend(tEnd, ids) {
  let n = 0;
  annList().forEach(d => {
    if (d.type === 'joueur') { if (ids.includes(d.id)) d.t1 = Math.max(d.t1, svCap(tEnd + 1)); return; }
    const fs = d.type === 'espace' ? [d.p1, d.p2] : (d.follow ? [d.follow] : []);
    const hit = fs.some(id => { const f = annById(id); return ids.includes(id) || (f && f.type === 'espace' && (ids.includes(f.p1) || ids.includes(f.p2))); });
    /* un outil attaché à un joueur disparaît au bout du temps « Reste » choisi, même si le suivi continue */
    const lim = d.cap ? Math.min(tEnd, d.t0 + d.cap) : tEnd;
    if (hit && d.t1 < lim) { d.t1 = lim; n++; }
  });
  return n;
}
function svDone(note) {
  const st = svSt(), sess = SV.sess; if (!sess) return;
  const ids = sess.ids.filter(id => annById(id));
  const tEnd = Math.max(sess.t0, ...ids.map(id => { const a = annById(id); return a.kf[a.kf.length - 1].t; }));
  const ext = svExtend(tEnd, ids);
  (sess.made || []).forEach(id => { const d = annById(id); if (d) d.t1 = Math.max(d.t0 + 1, Math.min(d.t1, svCap(tEnd + .3), d.t0 + (d.cap || 99))); });
  st.state = 'done'; st.lost = null; /* un même croisement peut se découper en plusieurs « sorties » successives : on fusionne ceux qui se touchent (tous joueurs confondus) */
  const cxs = []; ids.forEach(id => ((annById(id).trk || {}).cx || []).forEach(c => { if (c[1] > sess.t0 - .01) cxs.push([c[0], c[1]]); })); cxs.sort((x, y) => x[0] - y[0]);
  let ncx = 0, ce = -9; cxs.forEach(c => { if (c[0] - ce > .8) ncx++; ce = Math.max(ce, c[1]); });
  st.done = { cx: ncx, dur: tEnd - sess.t0, n: ids.length, fixes: sess.fixes, ext, tEnd, note: note || '', made: (sess.made || []).map(id => annById(id)).filter(Boolean).map(d => ANN_NAMES[d.type] || d.type) };
  annSave(); renderAnnTools();
}
/* « Terminer ici » : on garde ce qui a été suivi, l'ancre perdue reste sur sa dernière bonne position */
function svEndHere() {
  const st = svSt(), sess = SV.sess; if (!sess || !st.lost) return;
  st.lost.ids.forEach(id => {
    const a = annById(id), g = sess.ghost[id]; if (!a || !g || a.kf.length < 2) return;
    const q = a.kf[a.kf.length - 1];
    if (Math.abs(q.t - g.t) < .02 && Math.hypot(q.x - g.x, q.y - g.y) < .004) a.kf.pop();
  });
  svDone('Terminé ici : ' + st.lost.ids.map(id => { const a = annById(id); return a ? annName(a) : ''; }).join(', ') + ' perdu à ' + svT(st.lost.t) + '.');
}
/* « Annuler » : tout redevient comme avant le suivi */
function svCancel(silent) {
  const st = svSt(), sess = SV.sess, a0 = A();
  if (!sess) { st.state = 'idle'; return; }
  S.m.ann = JSON.parse(sess.snap); a0.undo.length = Math.min(a0.undo.length, sess.undoLen); a0.sel = null;
  try { V().currentTime = sess.t0; } catch (e) { }
  SV.sess = null; SV.raw = {}; st.state = 'idle'; st.lost = null; st.done = null;
  annSave(); renderAnnTools();
  if (!silent) toast('Suivi annulé : les ancres sont revenues comme avant.', 3000);
}
/* « ↶ Annuler » (annulation générale) est remonté jusqu'avant le suivi : le compte rendu n'a plus de sens */
function svUndone() {
  const sess = SV.sess, st = svSt(); if (!sess || S.tracking) return;
  if (A().undo.length <= sess.undoLen) { SV.sess = null; SV.raw = {}; st.state = 'idle'; st.lost = null; st.done = null; }
}
function svAbort() { if (S.tracking && SV.run) SV.run.stop(); }

/* ---- panneau ---- */
function svRow(a, st, thr) {
  const sess = SV.sess, lost = st.state === 'lost' && st.lost && st.lost.ids.includes(a.id);
  let pct = sess && sess.conf[a.id] != null ? Math.round(sess.conf[a.id] * 100) : null;
  if (lost && st.lost.score[a.id] != null) pct = Math.round(st.lost.score[a.id] * 100);
  let stx = 'prête';
  if (st.state === 'run') stx = sess && sess.co && sess.co[a.id] ? 'croisement…' : pct == null ? '…' : pct + ' %';
  else if (st.state === 'lost') stx = lost ? (pct == null ? '' : pct + ' % · ') + 'perdu' : (pct == null ? 'ok' : pct + ' %');
  else if (st.state === 'done') { const n = (sess && sess.fx[a.id]) || 0; stx = 'suivi OK' + (n ? ' · ' + n + ' correction' + (n > 1 ? 's' : '') : ''); }
  const red = lost || (pct != null && pct < thr);
  const bar = (st.state === 'run' || st.state === 'lost') ? `<span class="trk-cb"><i class="trk-cf" id="trk-c-${a.id}" style="width:${pct || 0}%;background:${red ? '#FF4D4D' : 'var(--green)'}"></i><i class="trk-cm" style="left:${thr}%"></i></span>` : '';
  return `<div class="trk-ar"><i class="trk-d" style="background:${a.col}">${esc(String(a.label || a.n || ''))}</i><span>${esc(annName(a))}</span>${bar}<span class="trk-s ${lost ? 'bad' : ''}" id="trk-s-${a.id}">${esc(stx)}</span></div>`;
}
/* ---- associer un outil à un joueur : 1 · on choisit le joueur, 2 · on touche l'outil → il est posé sur lui et le suit ---- */
const SV_TOOLS = [['faisceau', 'Projecteur'], ['spot', 'Spot'], ['circle', 'Cercle'], ['arrow', 'Flèche'], ['line', 'Trait'], ['trainee', 'Traînées'], ['pilier', 'Pilier'], ['repere', 'Repère ▼']];
/* le joueur choisi parmi ceux qu'on voit à cet instant (par défaut : le dernier touché, sinon le premier) */
function svWho(ancs) { return ancs.find(a => a.id === SV.who) || ancs.find(a => a.id === A().follow) || ancs[0] || null; }
function svAssocHtml(ancs) {
  if (!ancs.length) return '';
  const who = svWho(ancs);
  return `<div class="trk-as"><div class="trk-h2">Attacher un autre outil à un joueur</div>
    ${ancs.length > 1 ? `<div class="ann-row"><span class="ann-l">Joueur</span>${ancs.map(a => `<button class="btn small ${a === who ? 'primary' : ''}" type="button" data-trk="who:${a.id}"><i class="trk-d trk-dm" style="background:${a.col}">${esc(String(a.label || a.n || ''))}</i> ${esc(annName(a))}</button>`).join('')}</div>` : ''}
    <div class="ann-row"><span class="ann-l">Outil</span>${SV_TOOLS.map(([k, n]) => `<button class="btn small" type="button" data-trk="mk:${k}">${n}</button>`).join('')}</div>
    <div class="trk-hint">Posé sur <b>${esc(annName(who))}</b> à l’image affichée ; il le suit, y compris dans l’export.</div></div>`;
}
/* fabrique un outil attaché à un joueur (sans rien enregistrer) : posé sur lui à l'instant t, il le suit ensuite */
function svMake(kind, p, t, t1) {
  const st = A(), cv = document.getElementById('annc'); if (!p || !cv) return null;
  const s = pjPos(p, t), R = annRect(cv), asp = R.h / R.w;
  const a = { id: uid(), sid: (annSeqAt(t) || {}).id || null, type: kind, col: st.col, anim: st.anim, t0: t, t1 };
  if (kind === 'circle' || kind === 'spot' || kind === 'faisceau' || kind === 'pilier') a.a = { x: s.x, y: s.y, r: (kind === 'faisceau' ? .06 : kind === 'spot' ? .045 : .04) * (st.sz || 1) };
  else if (kind === 'repere') a.a = { x: s.x, y: Math.max(.03, s.y - .12), r: .02 * (st.sz || 1) }; /* la pointe un peu au-dessus de l'ancre (posée aux pieds) */
  else {
    /* flèche / trait : dans le sens de course du joueur s'il bouge, sinon une flèche qui le pointe d'en haut */
    const q = pjPos(p, Math.min(t + .6, Math.max(p.t1, t))), dx = q.x - s.x, dy = (q.y - s.y) * asp, L = Math.hypot(dx, dy);
    if (kind === 'trainee') { /* traînées derrière le joueur : la tête sur lui, la queue d'où il vient */
      const q0 = pjPos(p, Math.max(p.t0, t - .6)), bx = s.x - q0.x, by = (s.y - q0.y) * asp, M = Math.hypot(bx, by), ux = M > .012 ? bx / M : -1, uy = M > .012 ? by / M : 0;
      a.a = { x: s.x - ux * .16, y: s.y - uy * .16 / asp, x2: s.x, y2: s.y };
    } else if (L > .012) { const ux = dx / L, uy = dy / L; a.a = { x: s.x + ux * .03, y: s.y + uy * .03 / asp, x2: s.x + ux * .15, y2: s.y + uy * .15 / asp }; }
    else a.a = kind === 'arrow' ? { x: s.x, y: Math.max(.02, s.y - .12 / asp), x2: s.x, y2: Math.max(.05, s.y - .03 / asp) } : { x: s.x + .03, y: s.y, x2: s.x + .15, y2: s.y };
  }
  if (ANN_FLOOR[kind]) a.k = st.persp;
  if (!ANN_RT[kind] && st.sz && st.sz !== 1) a.sz = st.sz;
  if (st.dl) a.dl = st.dl; if (!st.kc && ANN_KC[kind]) a.kc = 0;
  if (kind === 'trainee') a.col = ANN_NOIR; else if (ANN_TOOLCOL[kind] && st.colAuto) a.col = ANN_TOOLCOL[kind];
  a.follow = p.id; a.fo = Object.assign({}, annAnchor(p, t)); a.cap = st.dur || 4;
  if (st.freeze) a.freeze = st.freeze;
  return a;
}
function svAssoc(kind) {
  if (S.tracking) return;
  const st = A(), v = V(), t = v.currentTime || 0, p = svWho(svAncs(t));
  if (!p) { toast('Pose d’abord un joueur avec l’outil « Joueur ».', 3000); return; }
  /* durée : jusqu'au bout de la zone suivie qui contient cet instant ; sinon la durée réglée */
  const rg = ((p.trk && p.trk.r) || []).find(r => t >= r[0] - .1 && t <= r[1] + .1);
  const t1 = svCap(t + (st.dur || 4)); void rg;
  const a = svMake(kind, p, t, t1); if (!a) return;
  annPush(); S.m.ann = annList().concat([a]); st.sel = a; annFired.add(a.id); annSave(); renderAnnTools();
  toast('🔗 ' + ANN_NAMES[kind] + ' posé sur ' + annName(p) + ' : il le suit. Glisse-le pour le déplacer.', 4000);
}
const SV_TOOL_CHIPS = [['faisceau', 'Projecteur'], ['pilier', 'Pilier'], ['circle', 'Cercle'], ['spot', 'Spot'], ['repere', 'Repère ▼'], ['none', 'Aucun']];
const SV_TOL_SHORT = { 1: 'Très stricte', 2: 'Stricte', 3: 'Normale', 4: 'Souple', 5: 'Très souple' };
/* réglages avancés : une ligne et une phrase par réglage (repliés par défaut) */
function svSettings(cfg) {
  const ch = (act, cur, items) => items.map(([k, n]) => `<button class="btn small ${String(cur) === String(k) ? 'primary' : ''}" type="button" data-trk="${act}:${k}">${n}</button>`).join('');
  return `<div class="trk-set">
    <div class="ann-row"><span class="ann-l">Précision</span>${ch('tol', cfg.tol, [1, 2, 3, 4, 5].map(n => [n, SV_TOL_SHORT[n]]))}</div>
    <div class="trk-hint">${SV_TNOTE[cfg.tol]}</div>
    <div class="ann-row"><span class="ann-l">Croisements</span>${ch('cross', cfg.cross !== false ? 1 : 0, [[1, 'Traverser'], [0, 'M’arrêter']])}</div>
    <div class="trk-hint">Traverser : l’app continue quand deux joueurs se croisent, et s’arrête si elle n’est pas sûre d’eux à la sortie.</div>
    <div class="ann-row"><span class="ann-l">Zone du joueur</span>${ch('zone', cfg.zone, [['S', 'Petite'], ['M', 'Moyenne'], ['L', 'Grande']])}</div>
    <div class="trk-hint">Petite : plus précis quand les joueurs sont serrés. Grande : plus stable si le joueur tourne.</div>
    <div class="ann-row"><span class="ann-l">Durée</span><button class="btn small" type="button" data-trk="dur:-1" aria-label="Moins de durée">−</button><b class="trk-big">${cfg.dur} s</b><button class="btn small" type="button" data-trk="dur:1" aria-label="Plus de durée">+</button></div>
    <div class="trk-hint">De 4 à 15 s par suivi ; « Poursuivre » enchaîne les suivis.</div>
  </div>`;
}
function svHtml() { try { return svHtml0(); } catch (e) { console.error(e); return ''; } }
function svHtml0() {
  if (typeof TRK === 'undefined') return '';
  const a0 = A(), st = svSt(), cfg = svCfg(), v = V(), t = v.currentTime || 0, sess = SV.sess; SV.sig = svSig();
  const ancs = st.state === 'idle' ? svAncs(t) : [], ids = st.state === 'idle' ? ancs.map(a => a.id) : (sess ? sess.ids.filter(id => annById(id)) : []);
  if (st.state === 'idle' && !ids.length && a0.tool !== 'joueur' && a0.tool !== 'espace') return '';
  const o = TRK.TOL[cfg.tol], thr = Math.round(o.thr * 100);
  const pill = st.state === 'run' ? 'en cours' : st.state === 'lost' ? 'arrêté' : st.state === 'done' ? 'terminé' : (ids.length ? ids.length + ' joueur' + (ids.length > 1 ? 's' : '') : '');
  const adv = `<div class="trk-adv"><button class="btn small ghost" type="button" data-trk="set">⚙ Avancé ${st.set ? '▴' : '▾'}</button></div>`;
  let h = `<div class="trk-box"><div class="trk-h"><span>Suivi automatique</span>${pill ? `<span class="trk-pill">${pill}</span>` : ''}</div>`;
  h += ids.map(id => svRow(annById(id), st, thr)).join('');
  if (st.state === 'idle') {
    const why = svCan(), ctx = svCtx(ancs, t), q = annSeqAt(t), tracked = annList().some(a => a.trk && a.trk.r && a.trk.r.length);
    if (!ids.length) h += '<div class="trk-hint">Touche un joueur sur l’image (outil « Joueur »). Pour un espace : outil « Espace », puis deux joueurs.</div>';
    if (st.err) h += `<div class="trk-ko"><b>Suivi impossible</b>${esc(st.err)}</div>`;
    else if (why && ids.length) h += `<div class="trk-ko"><b>Suivi indisponible sur cette vidéo</b>${esc(why)}</div>`;
    if (ids.length && ctx !== 'end' && ctx !== 'in') h += `<div class="trk-hint" style="margin-bottom:2px">Attacher à ${ids.length > 1 ? 'chaque joueur' : 'ce joueur'} :</div><div class="trk-tools">${SV_TOOL_CHIPS.map(([k, n]) => `<button class="btn small ${(cfg.tool || 'none') === k ? 'primary' : ''}" type="button" data-trk="tool:${k}">${n}</button>`).join('')}</div>`;
    const lab = ctx === 'end' ? 'Poursuivre +' + cfg.dur + ' s' : ctx === 'in' ? 'Reprendre ici' : 'Suivre';
    h += `<div class="ann-row">${ids.length && !why ? `<button class="btn primary big" type="button" data-trk="go">▶ ${lab}</button>` : ''}${q && tracked ? '<button class="btn big" type="button" data-trk="exp">Exporter la séquence</button>' : ''}</div>`;
    if (ctx === 'in') h += '<div class="trk-hint">Une ancre a glissé sur un autre joueur ? Remets-la sur le bon joueur, puis « Reprendre ici ».</div>';
    h += adv;
    if (st.set) h += svSettings(cfg) + svAssocHtml(ancs);
  } else if (st.state === 'run') {
    h += `<div class="trk-prog"><i id="trk-pf"></i></div><div class="ann-row"><b class="trk-t" id="trk-pt">0,0 s / ${svdec(sess ? sess.plan : cfg.dur)} s</b><span class="grow"></span><button class="btn danger big" type="button" data-trk="stop">Arrêter</button></div>`;
  } else if (st.state === 'lost' && st.lost) {
    const L = st.lost, nm = id => { const a = annById(id); return a ? annName(a) : ''; }, nxt = (L.pending && L.pending[0]) || L.ids[0];
    const names = L.ids.map(nm).filter(Boolean).join(' · ');
    h += `<div class="trk-ko"><b>${esc(names)} perdu à ${esc(svT(L.t))}</b>${esc(SV_WHY[L.why] || SV_WHY.low)}</div>
      <div class="trk-hint trk-tap">👆 <b>Touche ${esc(nm(nxt))} sur la vidéo</b> : le suivi repart tout seul. Tu peux ajuster avant de relâcher.</div>
      <div class="ann-row"><button class="btn big danger" type="button" data-trk="endhere">Terminer ici</button><button class="btn small ghost" type="button" data-trk="cancel">Annuler le suivi</button></div>`;
  } else if (st.state === 'done' && st.done) {
    const D = st.done, q = annSeqAt(t), who = ids.map(id => annName(annById(id))).join(' · ');
    h += `<div class="trk-ok"><b>✓ Suivi terminé</b> · ${svdec(D.dur)} s${D.made && D.made.length ? '<br>' + esc(D.made[0]) + ' attaché à ' + esc(who) + ' : il le suit en lecture et dans l’export.' : ''}${D.fixes ? '<br>' + D.fixes + ' correction' + (D.fixes > 1 ? 's' : '') : ''}${D.cx ? '<br>↔ ' + D.cx + ' croisement' + (D.cx > 1 ? 's' : '') + ' traversé' + (D.cx > 1 ? 's' : '') + ' (◇ sur la frise) : vérifie que chaque joueur est resté le bon.' : ''}${D.note ? '<br>' + esc(D.note) : ''}</div>
      <div class="ann-row"><button class="btn primary big" type="button" data-trk="go">▶ Poursuivre +${cfg.dur} s</button>${q ? '<button class="btn big" type="button" data-trk="exp">Exporter la séquence</button>' : ''}</div>`;
    h += adv;
    if (st.set) h += svSettings(cfg) + svAssocHtml(svAncs(t));
  }
  return h + '</div>';
}
/* aux moments clés (suivi lancé, contact perdu, terminé) on remonte le panneau pour que le bloc soit sous les yeux, boutons compris */
function svReveal() {
  const st = svSt();
  if (st.state === 'idle') { SV.shown = ''; return; }
  const key = st.state + (st.lost ? st.lost.t : ''); if (SV.shown === key) return; SV.shown = key;
  const r = document.getElementById('right'); if (r) r.scrollTop = 0;
  const b = document.querySelector('.trk-box'); if (!b) return;
  const q = b.getBoundingClientRect(); if (q.top < 0 || q.bottom > innerHeight) b.scrollIntoView({ block: 'nearest' });
}
/* mises à jour légères pendant le suivi (pas de reconstruction du panneau) */
/* ce que le panneau affiche dépend de l'endroit où l'on se trouve (ancres visibles, zone déjà suivie, séquence) */
function svSig() {
  const t = V().currentTime || 0, ancs = svAncs(t), ctx = svCtx(ancs, t), q = annSeqAt(t);
  return ancs.map(a => a.id).join(',') + '|' + (ctx || '') + '|' + (q ? q.id : '') + '|' + A().tool + '|' + (svCan() ? 'x' : '');
}
function svUi() { try { svUi0(); } catch (e) { } }
function svUi0() {
  const st = svSt(), sess = SV.sess, v = V();
  if (A().on && !S.tracking && st.state !== 'run') {
    const sg = svSig(), ae = document.activeElement;
    if (sg !== SV.sig && !annMove && !annDrag && !annFr && !annScrub && !(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.closest && ae.closest('#anntools'))) { SV.sig = sg; renderAnnTools(); }
  }
  if (!sess) return;
  if (S.tracking && st.state === 'run') {
    const now = performance.now(); if (now - SV.ui < 90) return; SV.ui = now;
    const pf = document.getElementById('trk-pf'), pt = document.getElementById('trk-pt'), el = Math.max(0, sess.t - sess.t0);
    if (pf) pf.style.width = Math.min(100, el / Math.max(.1, sess.plan) * 100).toFixed(1) + '%';
    if (pt) pt.textContent = svdec(el) + ' s / ' + svdec(sess.plan) + ' s';
    const thr = Math.round(TRK.TOL[sess.tol].thr * 100);
    sess.ids.forEach(id => {
      const c = sess.conf[id]; if (c == null) return; const p = Math.round(c * 100), f = document.getElementById('trk-c-' + id), s = document.getElementById('trk-s-' + id);
      if (f) { f.style.width = p + '%'; f.style.background = p < thr ? '#FF4D4D' : 'var(--green)'; } if (s) s.textContent = sess.co && sess.co[id] ? 'croisement…' : p + ' %';
    });
  } else if (st.state === 'done' && st.done && (!v.paused || Math.abs(v.currentTime - st.done.tEnd) > .6)) {
    /* le compte rendu disparaît dès qu'on relance la lecture ou qu'on s'éloigne */
    st.state = 'idle'; renderAnnTools();
  }
}
/* par-dessus la vidéo : traînée, zone suivie, ancre perdue */
function svDraw(g, R, t) { try { svDraw0(g, R, t); } catch (e) { } }
function svDraw0(g, R, t) {
  const st = svSt(), sess = SV.sess; if (!sess || st.state === 'idle') return;
  const u = R.w / 1280;
  if (st.state === 'run' || st.state === 'lost') {
    const side = TRK.ZF[sess.zone] * R.w, lostIds = (st.state === 'lost' && st.lost) ? st.lost.ids : [];
    g.save(); g.setLineDash([]);
    sess.ids.forEach(id => {
      const a = annById(id); if (!a) return;
      const tr = sess.trail[id] || [];
      g.fillStyle = a.col; g.globalAlpha = .9;
      for (let i = 0; i < tr.length; i += 2) { const p = tr[i]; if (p.t > t + .05) break; g.beginPath(); g.arc(R.x + p.x * R.w, R.y + p.y * R.h, Math.max(2, 2.6 * u), 0, 7); g.fill(); }
      const s = pjPos(a, t), X = R.x + s.x * R.w, Y = R.y + s.y * R.h, isLost = lostIds.includes(id), gh = sess.ghost[id], moved = isLost && gh && Math.hypot(s.x - gh.x, s.y - gh.y) > .004, hot = isLost && !moved;
      g.globalAlpha = 1; g.lineWidth = hot ? 3 : 2; g.strokeStyle = hot ? '#FF4D4D' : (isLost ? '#fff' : a.col); g.setLineDash(hot ? [] : [6, 5]);
      g.strokeRect(X - side / 2, Y - side / 2, side, side); g.setLineDash([]);
      if (hot) {
        const k = .5 + .5 * Math.sin(performance.now() / 160); g.globalAlpha = .3 + .4 * k; g.strokeStyle = '#FF4D4D'; g.lineWidth = 4; g.beginPath(); g.arc(X, Y, Math.max(16, 26 * u) + 6 * k, 0, 7); g.stroke();
        g.globalAlpha = 1; const bx = X + side / 2, by = Y - side / 2; g.fillStyle = '#FF4D4D'; g.beginPath(); g.arc(bx, by, 11, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', bx, by + 1);
      }
    });
    g.restore();
  }
  let txt = '', bg = '#000b';
  if (st.state === 'run') txt = 'Suivi en cours · ' + svdec(Math.max(0, sess.t - sess.t0)) + ' s / ' + svdec(sess.plan) + ' s';
  else if (st.state === 'lost' && st.lost) { txt = 'Contact perdu · ' + st.lost.ids.map(id => { const a = annById(id); return a ? annName(a) : ''; }).filter(Boolean).join(' · ') + ' · vidéo arrêtée'; bg = '#B3261E'; }
  else if (st.state === 'done' && st.done) { txt = 'Suivi terminé · ' + svdec(st.done.dur) + ' s'; bg = '#1E7B55'; }
  if (txt) {
    g.save(); g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const wd = g.measureText(txt).width + 24, cx = R.x + R.w / 2, y0 = R.y + 10;
    g.fillStyle = bg; g.fillRect(cx - wd / 2, y0, wd, 30); g.fillStyle = '#fff'; g.fillText(txt, cx, y0 + 21); g.restore();
  }
}
/* frise des dessins : zones suivies (bande sombre), corrections (losange), perte de contact (trait rouge) */
function svBar(a) {
  if (!a || a.type !== 'joueur' || !a.trk) return '';
  const L = (a.t1 - a.t0) || 1, pc = t => Math.max(0, Math.min(100, (t - a.t0) / L * 100));
  let h = (a.trk.r || []).map(r => `<i class="fr-t" style="left:${pc(r[0]).toFixed(2)}%;width:${Math.max(.8, pc(r[1]) - pc(r[0])).toFixed(2)}%"></i>`).join('');
  h += (a.trk.cx || []).map(c => `<i class="fr-cx" title="Croisement traversé" style="left:${pc(c[0]).toFixed(2)}%;width:${Math.max(.8, pc(c[1]) - pc(c[0])).toFixed(2)}%"></i>`).join('');
  h += (a.trk.fx || []).map(f => `<i class="fr-fx" style="left:${pc(f).toFixed(2)}%"></i>`).join('');
  const st = svSt(); if (st.state === 'lost' && st.lost && st.lost.ids.includes(a.id)) h += `<i class="fr-lo" style="left:${pc(st.lost.t).toFixed(2)}%"></i>`;
  return h;
}

/* ---- commandes ---- */
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-trk]'); if (!b || !S.m) return;
  const k = b.dataset.trk, i = k.indexOf(':'), act = i < 0 ? k : k.slice(0, i), val = i < 0 ? '' : k.slice(i + 1), st = svSt();
  if (act === 'go') { svStart(false); return; }
  if (act === 'stop') { svAbort(); return; }
  if (act === 'resume') { svStart(true); return; }
  if (act === 'endhere') { svEndHere(); return; }
  if (act === 'cancel') { svCancel(); return; }
  if (act === 'who') SV.who = val;
  else if (act === 'mk') { svAssoc(val); return; }
  else if (act === 'set') st.set = !st.set;
  else if (act === 'tool') svSetCfg('tool', val);
  else if (act === 'tol') svSetCfg('tol', Number(val));
  else if (act === 'cross') svSetCfg('cross', val === '1');
  else if (act === 'zone') svSetCfg('zone', val);
  else if (act === 'dur') svSetCfg('dur', Math.max(4, Math.min(15, svCfg().dur + Number(val))));
  else if (act === 'exp') { const q = annSeqAt(V().currentTime); if (q && typeof vxDlg === 'function') vxDlg(q.id); else toast('Place-toi dans une séquence pour l’exporter.', 3000); return; }
  renderAnnTools();
});
/* pendant le suivi : Espace ou Échap arrêtent ; les autres touches sont ignorées */
window.addEventListener('keydown', e => {
  if (!S.tracking) return;
  e.stopImmediatePropagation(); e.preventDefault();
  if (e.code === 'Space' || e.key === 'Escape') svAbort();
}, true);
/* si l'app passe en arrière-plan, la lecture se fige : on arrête proprement */
document.addEventListener('visibilitychange', () => { if (document.hidden && S.tracking) { svAbort(); toast('Suivi interrompu : l’app est passée en arrière-plan.', 4000); } });

/* ---- contact perdu : on touche le joueur sur la vidéo (on peut glisser pour ajuster), au relâchement le suivi repart ---- */
let svTap = null;
function svSetPos(a, t, p) {
  let kf = null, bd = .06; a.kf.forEach(k => { const d = Math.abs(k.t - t); if (d < bd) { bd = d; kf = k; } });
  if (!kf) { kf = { t, x: p.x, y: p.y }; a.kf.push(kf); a.kf.sort((x, y) => x.t - y.t); }
  kf.x = p.x; kf.y = p.y;
}
function svLostDown(p) {
  const st = svSt(); if (st.state !== 'lost' || !st.lost || S.tracking) return false;
  const id = (st.lost.pending && st.lost.pending[0]) || st.lost.ids[0], a = annById(id); if (!a) return false;
  svTap = { id, t: V().currentTime }; svSetPos(a, svTap.t, p); return true;
}
function svLostMove(p) { if (!svTap) return; const a = annById(svTap.id); if (a) svSetPos(a, svTap.t, p); }
function svLostUp() {
  if (!svTap) return; const st = svSt(), tp = svTap; svTap = null;
  if (!st.lost) return;
  st.lost.pending = (st.lost.pending || st.lost.ids.slice()).filter(id => id !== tp.id);
  A().sel = annById(st.lost.pending[0]) || A().sel;
  if (st.lost.pending.length) { renderAnnTools(); return; }
  svStart(true);
}
