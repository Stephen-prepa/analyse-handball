'use strict';
/* Annotations sur la vidéo : cercle, spot, flèche, trait ; animées ; avec durée et mouvement */
const ANN_COLS = ['#FF4D4D', '#FFD83D', '#3DDC97', '#5BC0EB', '#FFFFFF', '#14181F'];
const ANN_NOIR = '#14181F', ANN_CYAN = '#5BC0EB', ANN_FLOOR = { circle: 1, spot: 1, faisceau: 1, trainee: 1, pilier: 1, ribbon: 1 }; /* dessins posés « au sol » : ils ont un aplatissement (perspective) */
const ANN_K0 = { circle: 1, spot: .62, faisceau: .42, trainee: .6, pilier: .6, ribbon: .6 }, ANN_PERSP = [[1, 'Rond'], [.85, 'Haute'], [.6, 'Moyenne'], [.42, 'Basse'], [.3, 'Très basse'], [.2, 'Rasante']], ANN_PD = { faisceau: .42 }; /* ANN_PD : aplatissement proposé d'office pour un outil (le projecteur est vu de côté) */
const ANN_FONT = '-apple-system,"Helvetica Neue","Segoe UI",Roboto,Arial,sans-serif';
const annK = a => a.k !== undefined ? a.k : ANN_K0[a.type] || 1;
const ANN_NAMES = { circle: 'Cercle', spot: 'Spot', faisceau: 'Projecteur', pilier: 'Pilier', repere: 'Repère ▼', zone: 'Zone', arrow: 'Flèche', ribbon: 'Flèche sol', line: 'Trait', trainee: 'Traînées', soustitre: 'Sous-titre', bandeau: 'Bandeau', focus: 'Fond N&B', joueur: 'Joueur', espace: 'Espace' };
const ANN_DL = [[0, 'Tout de suite'], [.5, '0,5 s'], [1, '1 s'], [1.5, '1,5 s'], [2, '2 s']];
const ANN_TOOLCOL = { pilier: '#FFD83D', repere: '#FF4D4D', zone: '#FF4D4D', ribbon: '#FF4D4D' }; /* couleur proposée par outil tant qu'on n'a pas choisi la sienne */
const ANN_RT = { circle: 1, spot: 1, faisceau: 1, pilier: 1, repere: 1 }, ANN_RMIN = { faisceau: .05, pilier: .035, repere: .02 }; /* outils qu'on dessine d'un point + un rayon */
/* fond N&B actif à l'instant t ? alors un dessin qui garde la couleur n'est teinté que très légèrement : on doit voir les vraies couleurs, avec juste un contour */
let annKT = 1;
const annKt = (a, t) => (ANN_KC[a.type] && a.kc !== 0 && annList().some(f => f.type === 'focus' && annOn(f, t) && annDelay(f, t) > 0)) ? .22 : 1;
const annHex = (c, k) => c + Math.max(0, Math.min(255, Math.round(k * annKT))).toString(16).padStart(2, '0');
const ANN_SZ_H = { circle: 1, spot: 1, faisceau: 1, pilier: 1, repere: 1, zone: 1 };
const ANN_KC = { pilier: 1, zone: 1, circle: 1, spot: 1, faisceau: 1 }; /* dessins dont l'intérieur garde sa couleur sur le fond noir et blanc (sauf si a.kc === 0) */
const annCurved = a => a.type === 'arrow' || a.type === 'line' || a.type === 'ribbon';
const ANN_ANIM = { fixe: 'Fixe', tourne: 'Tourne', clignote: 'Clignote', pulse: 'Pulse', trace: 'Se dessine' };
const A = () => (S.ann = S.ann || { on: false, tool: 'circle', col: ANN_COLS[0], anim: 'fixe', dur: 4, freeze: 'manual', persp: .6, kc: true, dl: 0, colAuto: true, zpts: null, undo: [], sel: null, follow: null, pair: null });
let annLastTap = null, annDrag = null, annMove = null, annFr = null, annLast = null, annHold = null, annScrub = null, annPrev = null, annLive = false, annBank = null;
/* un dessin posé au même instant qu'un arrêt sur image rejoint cet arrêt (il disparaît avec lui) ; retourne true si c'est le cas */
function annJoin(a) {
  if (a.freeze || a.type === 'joueur' || a.type === 'espace' || a.type === 'focus') return false;
  const o = annList().find(x => x.freeze && x.id !== a.id && !x.follow && Math.abs(x.t0 - a.t0) < .3); if (!o) return false;
  a.freeze = o.freeze; return true;
}
/* fin d'un arrêt sur image : on garde sa durée réelle, pour que le délai « Apparaît après » des dessins sans arrêt propre continue de compter */
function annHoldEnd() { if (annHold) annBank = { vt: annHold.vt, secs: (performance.now() - annHold.st) / 1000 }; annHold = null; }
/* « travail » = mode annotation + vidéo en pause (tout est montré) ; pendant un aperçu on voit les dessins comme en lecture */
const annWork = () => A().on && V().paused && !annPrev && !annHold; /* pendant un arrêt sur image en cours, même en mode annotation : le vrai timing */
function annScrubTo(x) {
  const s = annScrub; if (!s) return; const r = s.el.getBoundingClientRect(), v = V(); if (!r.width) return;
  v.pause(); annHold = null; v.currentTime = Math.max(0, Math.min(v.duration || 1e9, s.ra + Math.max(0, Math.min(1, (x - r.left) / r.width)) * (s.rb - s.ra)));
}
const annFired = new Set();
const FRZ = { 0: 'Aucun', manual: 'Jusqu’à Lecture', 2: '2 s', 4: '4 s', 6: '6 s' };
function annPush() { const st = A(); st.undo.push(JSON.stringify(annList())); if (st.undo.length > 30) st.undo.shift(); }
function annUndo() {
  const st = A(); if (!st.undo.length) { toast('Rien à annuler.'); return; }
  const id = st.sel && st.sel.id; S.m.ann = JSON.parse(st.undo.pop()); st.sel = S.m.ann.find(x => x.id === id) || null; if (typeof svUndone === 'function') svUndone(); annSave(); renderAnnTools();
}
/* arrêt sur image automatique : on détecte le passage de l'instant d'apparition pendant la lecture */
function annFreezeTick(v, cv) {
  if (S.tracking) { annLast = v.currentTime; annHold = null; return; } /* pendant le suivi, la vidéo ne doit pas s'arrêter toute seule */
  if (S.exporting && S.exportClean) { annLast = v.currentTime; annHold = null; return; } /* export « sans annotation » : aucun arrêt sur image */
  const t = v.currentTime, last = annLast; annLast = t;
  if (annPrev && !v.paused && t > annPrev.end) { v.pause(); annPrev = null; return; } /* fin de l'aperçu */
  if (!v.paused) annHoldEnd();
  for (const id of [...annFired]) { const a = annList().find(x => x.id === id); if (!a || t < a.t0 - .05) annFired.delete(id); }
  if (v.paused) { if (annHold && annHold.until && performance.now() >= annHold.until) { annHoldEnd(); v.play().catch(() => {}); } return; }
  if (v.seeking || last === null || t < last || t - last > (S.exporting ? 5 : 1)) return;
  for (const a of annList()) {
    if (!a.freeze || annFired.has(a.id)) continue;
    if (last < a.t0 && t >= a.t0) {
      /* tous les dessins posés au même instant partagent le même arrêt : c'est le plus long qui s'applique (« Jusqu'à Lecture » l'emporte) */
      const grp = annList().filter(x => x.freeze && !x.follow && x.t0 >= a.t0 - .06 && x.t0 < a.t0 + .3); grp.forEach(x => annFired.add(x.id));
      const man = grp.some(x => x.freeze === 'manual'), secs = Math.max(...grp.map(x => x.freeze === 'manual' ? 3 : Number(x.freeze)));
      const vt = Math.max(...grp.map(x => x.t0)) + .02; /* on s'arrête une image après le dernier dessin du groupe : ils sont tous là */
      v.pause(); v.currentTime = vt;
      annHold = { id: a.id, g: grp.map(x => x.id), vt, st: performance.now(), until: (man && !S.exporting) ? 0 : performance.now() + secs * 1000 };
      break;
    }
  }
}

const annList = () => (S.m && S.m.ann) || [];
const lerp = (a, b, k) => a + (b - a) * k;
/* rectangle réellement occupé par l'image dans le cadre */
function annRect(cv) {
  const v = V(), w = cv.clientWidth, h = cv.clientHeight, vw = v.videoWidth || w, vh = v.videoHeight || h;
  const s = Math.min(w / vw, h / vh), rw = vw * s, rh = vh * s;
  return { x: (w - rw) / 2, y: (h - rh) / 2, w: rw, h: rh };
}
/* position d'un dessin à l'instant t (interpolée s'il bouge) ; coordonnées 0..1 */
function annGeo(a, t) {
  if (!a.b) return a.a;
  const k = Math.max(0, Math.min(1, (t - a.t0) / ((a.t1 - a.t0) || 1))), o = {};
  for (const key in a.a) o[key] = lerp(a.a[key], a.b[key], k);
  return o;
}
/* ---- points joueurs (positions clés) et espace entre 2 joueurs ---- */
const annById = id => annList().find(x => x.id === id);
function pjPos(a, t) {
  const k = a.kf; if (t <= k[0].t) return k[0];
  const l = k[k.length - 1]; if (t >= l.t) return l;
  for (let i = 0; i < k.length - 1; i++) if (t < k[i + 1].t) { const q = (t - k[i].t) / ((k[i + 1].t - k[i].t) || 1); return { x: lerp(k[i].x, k[i + 1].x, q), y: lerp(k[i].y, k[i + 1].y, q) }; }
  return l;
}
/* point d'ancrage d'un joueur (sa position) ou d'un espace (milieu des deux joueurs) à l'instant t */
function annAnchor(f, t) {
  if (f.type === 'joueur') return pjPos(f, t);
  const P = annById(f.p1), Q = annById(f.p2); if (!P || !Q) return { x: .5, y: .5 };
  const s1 = pjPos(P, t), s2 = pjPos(Q, t); return { x: (s1.x + s2.x) / 2, y: (s1.y + s2.y) / 2 };
}
/* géométrie affichée : un dessin qui « suit » se décale comme son joueur / son espace depuis l'instant où il a été attaché */
function annShown(a, t) {
  const f = a.follow && annById(a.follow); if (!f || !a.fo || !a.a) return annGeo(a, t);
  const s = Object.assign({}, a.a), n = annAnchor(f, t), dx = n.x - a.fo.x, dy = n.y - a.fo.y;
  s.x += dx; s.y += dy; if (s.x2 !== undefined) { s.x2 += dx; s.y2 += dy; } return s;
}
/* attache un dessin à un joueur / un espace (id) ou le détache (null) sans le faire sauter : sa position actuelle est conservée */
function annFollow(a, id, t) {
  const cur = Object.assign({}, annShown(a, t)); a.a = cur; delete a.b;
  const f = id && annById(id);
  if (f) { a.follow = id; a.fo = Object.assign({}, annAnchor(f, t)); } else { delete a.follow; delete a.fo; }
}
function annNearAnchor(p, t) {
  const R = annRect(document.getElementById('annc')), asp = R.h / R.w; let best = null, bd = .05;
  annList().forEach(a => { if (a.type !== 'joueur' || t < a.t0 || t > a.t1) return; const s = pjPos(a, t), d = Math.hypot(p.x - s.x, (p.y - s.y) * asp); if (d < bd) { bd = d; best = a; } });
  if (best) return best;
  const h = annHit(p, t); return h && h.type === 'espace' ? h : null;
}
function annName(a) {
  if (a.type === 'joueur') return 'Joueur ' + (a.label || a.n || '');
  if (a.type === 'espace') { const p = annById(a.p1), q = annById(a.p2); return 'Espace ' + ((p && (p.label || p.n)) || '?') + '↔' + ((q && (q.label || q.n)) || '?'); }
  return ANN_NAMES[a.type] + (a.label ? ' · ' + a.label : '');
}
const annOrdered = () => { const r = x => x.type === 'focus' ? -1 : x.type === 'espace' ? 0 : x.type === 'joueur' ? 2 : 1; return [...annList()].sort((a, b) => r(a) - r(b)); };
function annDrawPlayer(g, a, t, R, al, selected, phase, showPath) {
  const px = n => R.x + n * R.w, py = n => R.y + n * R.h, u = R.w / 1280, s = pjPos(a, t), X = px(s.x), Y = py(s.y), r = Math.max(10, 17 * u);
  g.save(); g.globalAlpha = al;
  if (showPath && a.kf.length > 1) { g.setLineDash([6, 6]); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); a.kf.forEach((k, i) => i ? g.lineTo(px(k.x), py(k.y)) : g.moveTo(px(k.x), py(k.y))); g.stroke(); g.setLineDash([]); const dr = a.kf.length > 8 ? 2.5 : 4; a.kf.forEach(k => { g.fillStyle = '#fff'; g.beginPath(); g.arc(px(k.x), py(k.y), dr, 0, 7); g.fill(); }); }
  if (a.anim === 'pulse') { g.globalAlpha = al * .4; g.strokeStyle = a.col; g.lineWidth = 3; g.beginPath(); g.arc(X, Y, r * (1.4 + .25 * Math.sin((t - a.t0 + phase) * 7)), 0, 7); g.stroke(); g.globalAlpha = al; }
  g.fillStyle = a.col; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(X, Y, r, 0, 7); g.fill(); g.stroke();
  g.fillStyle = '#0E1318'; g.font = 'bold ' + Math.round(r * 1.1) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(a.label || a.n || ''), X, Y + 1);
  if (selected) { g.setLineDash([5, 5]); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(X, Y, r + 7, 0, 7); g.stroke(); }
  g.restore();
}
function annDrawSpace(g, a, t, R, al, selected, loc) {
  const p = annById(a.p1), q = annById(a.p2); if (!p || !q) return;
  const px = n => R.x + n * R.w, py = n => R.y + n * R.h, u = R.w / 1280, s1 = pjPos(p, t), s2 = pjPos(q, t);
  const X1 = px(s1.x), Y1 = py(s1.y), X2 = px(s2.x), Y2 = py(s2.y), d = Math.hypot(X2 - X1, Y2 - Y1), ang = Math.atan2(Y2 - Y1, X2 - X1);
  let ra = Math.max(d / 2, 12 * u); if (a.anim === 'pulse') ra *= 1 + .08 * Math.sin(loc * 7);
  const rb = Math.max(ra * .45, 16 * u);
  g.save(); g.translate((X1 + X2) / 2, (Y1 + Y2) / 2); g.rotate(ang); g.strokeStyle = a.col; g.fillStyle = a.col; g.lineWidth = Math.max(2, 5 * u); g.lineCap = 'round';
  g.globalAlpha = al * .28; g.beginPath(); g.ellipse(0, 0, ra, rb, 0, 0, 7); g.fill();
  g.globalAlpha = al; if (a.anim === 'tourne') { g.setLineDash([16 * u, 12 * u]); g.lineDashOffset = -loc * 70 * u; }
  g.beginPath(); g.ellipse(0, 0, ra, rb, 0, 0, 7); g.stroke(); g.setLineDash([6, 8]); g.globalAlpha = al * .7; g.lineWidth = Math.max(1.5, 2.5 * u); g.beginPath(); g.moveTo(-d / 2, 0); g.lineTo(d / 2, 0); g.stroke();
  if (selected) { g.globalAlpha = 1; g.setLineDash([6, 6]); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.ellipse(0, 0, ra + 8, rb + 8, 0, 0, 7); g.stroke(); }
  g.restore();
  if (a.label) { g.save(); g.globalAlpha = al; g.font = 'bold ' + Math.round(20 * u) + 'px sans-serif'; g.textAlign = 'center'; const mx = (X1 + X2) / 2, my = (Y1 + Y2) / 2 - rb - 26 * u, wd = g.measureText(a.label).width + 16 * u; g.fillStyle = '#000a'; g.fillRect(mx - wd / 2, my - 20 * u, wd, 28 * u); g.fillStyle = '#fff'; g.fillText(a.label, mx, my); g.restore(); }
}
/* point blanc au milieu d'une flèche/trait : on le tire pour courber (position sur la courbe, en pixels du cadre) */
function annCurveHandle(a, t, R) {
  const s = annShown(a, t), mx = (s.x + s.x2) / 2 + (a.cv ? a.cv.x / 2 : 0), my = (s.y + s.y2) / 2 + (a.cv ? a.cv.y / 2 : 0);
  return { x: R.x + mx * R.w, y: R.y + my * R.h };
}
/* texte d'un dessin : par défaut au-dessus (cercle, spot, projecteur) ou au milieu (flèche, trait) ; on peut le faire glisser (a.lo = décalage) */
const annLR = {}; let annFrameN = 0;
/* rectangle aux coins arrondis (chemin) */
function annRR(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
/* bandeau : titre blanc + sous-titre de couleur, fond sombre arrondi, posé où on veut (a.a = centre) */
function annDrawBandeau(g, a, s, R, u, fade, selected, t) {
  const X = R.x + s.x * R.w, sub = a.sub || '', title = a.label || '', rise = (1 - Math.min(1, (t - a.t0) / .25)) * 10 * u;
  g.save(); g.setLineDash([]); g.globalAlpha = fade; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  let f1 = 23 * u * (a.sz || 1), f2 = 19 * u * (a.sz || 1);
  g.font = 'bold ' + f1 + 'px ' + ANN_FONT; const w1 = g.measureText(title).width; g.font = 'bold ' + f2 + 'px ' + ANN_FONT; const w2 = sub ? g.measureText(sub).width : 0;
  const k = Math.min(1, (R.w * .92 - 44 * u) / (Math.max(w1, w2) || 1)); f1 *= k; f2 *= k; /* texte trop long : on réduit pour tenir dans l'image */
  const w = Math.max(w1, w2) * k + 40 * u * k, h = (sub ? f1 + f2 + 26 * u * k : f1 + 22 * u * k), x = X - w / 2, y = R.y + s.y * R.h - h / 2 + rise, r = Math.min(12 * u, h / 2);
  g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 10 * u; g.shadowOffsetY = 3 * u; g.fillStyle = 'rgba(12,16,22,.9)'; annRR(g, x, y, w, h, r); g.fill(); g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
  g.fillStyle = '#fff'; g.font = 'bold ' + f1 + 'px ' + ANN_FONT; g.fillText(title, X, y + (sub ? 11 * u * k + f1 * .8 : (h + f1 * .72) / 2));
  if (sub) { g.fillStyle = a.col === ANN_NOIR ? ANN_CYAN : a.col; g.font = 'bold ' + f2 + 'px ' + ANN_FONT; g.fillText(sub, X, y + h - 11 * u * k - f2 * .12); }
  if (selected) { g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = 2; g.setLineDash([6, 5]); annRR(g, x - 4, y - 4, w + 8, h + 8, r + 3); g.stroke(); }
  g.restore();
  if (g.canvas && g.canvas.id === 'annc') annLR[a.id] = { x: x - 6, y: y - 6, w: w + 12, h: h + 12, f: annFrameN };
}
function annDrawLabel(g, a, s, R, u, fade, selected) {
  const X = R.x + s.x * R.w, Y = R.y + s.y * R.h; let cx, cy;
  if (a.type === 'pilier') { cx = X; cy = Y - s.r * R.w * 4.6 - 30 * u; }
  else if (a.type === 'repere') { cx = X; cy = Y - s.r * R.w * 1.6 - 26 * u; }
  else if (a.type === 'zone') { cx = X; cy = R.y + (s.y + Math.min(...a.pts.map(q => q[1]))) * R.h - 26 * u; }
  else if (s.r !== undefined) { cx = X; cy = Y - s.r * R.w - 30 * u; }
  else { const X2 = R.x + s.x2 * R.w, Y2 = R.y + s.y2 * R.h; cx = (X + X2) / 2 + (a.cv ? a.cv.x * R.w / 2 : 0); cy = (Y + Y2) / 2 + (a.cv ? a.cv.y * R.h / 2 : 0) - 26 * u; }
  if (a.lo) { cx += a.lo.x * R.w; cy += a.lo.y * R.h; }
  g.save(); g.setLineDash([]); g.globalAlpha = fade; g.font = 'bold ' + Math.round(20 * u) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const wd = g.measureText(a.label).width + 16 * u, hh = 28 * u;
  g.fillStyle = 'rgba(12,16,22,.86)'; annRR(g, cx - wd / 2, cy - hh / 2, wd, hh, 8 * u); g.fill(); g.fillStyle = '#fff'; g.fillText(a.label, cx, cy + 7 * u);
  if (selected) { g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = 2; g.setLineDash([5, 4]); g.strokeRect(cx - wd / 2 - 3, cy - hh / 2 - 3, wd + 6, hh + 6); }
  g.restore();
  if (g.canvas && g.canvas.id === 'annc') annLR[a.id] = { x: cx - wd / 2 - 6, y: cy - hh / 2 - 6, w: wd + 12, h: hh + 12, f: annFrameN };
}
function annLabelHit(cx, cy) {
  const cv = document.getElementById('annc'), q0 = annPos(cv, null, cx, cy), x = q0.x, y = q0.y, list = annList();
  for (let i = list.length - 1; i >= 0; i--) { const a = list[i], b = annLR[a.id]; if (a.label && b && b.f === annFrameN && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return a; }
  return null;
}

/* ---- v5b : dessins « à la télé » : fond noir et blanc, pilier, repère, zone hachurée, flèche large au sol, sous-titre ---- */
/* le dessin est-il à afficher à l'instant t ? (durée + règle de l'arrêt sur image) */
function annOn(a, t) {
  if (t < a.t0 || t > a.t1) return false;
  if (a.freeze && !a.follow && a.type !== 'joueur' && a.type !== 'espace' && !annWork() && !(annHold && (annHold.id === a.id || (annHold.g && annHold.g.includes(a.id)))) && !(V().paused && Math.abs(t - a.t0) < .12)) return false;
  return true;
}
/* apparition progressive : 0 = pas encore là, 1 = là (entre les deux : fondu). Pendant un arrêt sur image on compte en temps réel, en lecture en temps de vidéo ; en pause simple, tout est visible */
function annDelay(a, t) {
  const d = a.dl || 0; if (!d || a.type === 'joueur' || a.type === 'espace') return 1;
  const v = V(); if (annWork()) return 1;
  let since;
  const bank = (annBank && t >= annBank.vt - .05 && a.t0 <= annBank.vt + .05) ? annBank.secs : 0; /* temps déjà passé à l'arrêt sur image */
  if (!v.paused) since = t - a.t0 + bank;
  else if (annHold && a.t0 <= annHold.vt + .05) since = (t - a.t0) + (performance.now() - (annHold.st || 0)) / 1000; /* à l'arrêt : le délai compte avec le décompte de l'arrêt */
  else return 1;
  return Math.max(0, Math.min(1, (since - d) / .25));
}
/* pilier : colonne translucide + anneau au pied (r = demi-largeur) */
function annPilierGeo(a, s, R, kk) {
  const r = s.r * R.w, X = R.x + s.x * R.w, Y = R.y + s.y * R.h, K = annK(a), H = r * 4.6 * (kk === undefined ? 1 : kk);
  return { X, Y, r, K, H, top: Y - H };
}
function annDrawPilier(g, a, s, R, al, loc) {
  const kk = a.anim === 'trace' ? Math.min(1, loc / .9) : 1, P = annPilierGeo(a, s, R, kk), c = a.col, lw = Math.max(1.2, R.w * .0026);
  g.save(); g.setLineDash([]); g.globalAlpha = al;
  const gr = g.createLinearGradient(0, P.top, 0, P.Y); gr.addColorStop(0, annHex(c, 0x1f)); gr.addColorStop(1, annHex(c, 0x66));
  g.fillStyle = gr; g.fillRect(P.X - P.r, P.top, 2 * P.r, P.H);
  g.strokeStyle = c + 'dd'; g.lineWidth = lw; g.beginPath(); g.moveTo(P.X - P.r, P.top); g.lineTo(P.X - P.r, P.Y); g.moveTo(P.X + P.r, P.top); g.lineTo(P.X + P.r, P.Y); g.stroke();
  g.beginPath(); g.ellipse(P.X, P.Y, P.r, P.r * P.K, 0, 0, 7); g.fillStyle = annHex(c, 0x55); g.fill();
  if (a.anim === 'tourne') { g.setLineDash([14 * R.w / 1280, 10 * R.w / 1280]); g.lineDashOffset = -loc * 60 * R.w / 1280; }
  g.lineWidth = Math.max(2.2, R.w * .0055); g.strokeStyle = c; g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 3; g.stroke();
  g.restore();
}
/* repère ▼ au-dessus d'un joueur : la pointe est sur le point a.a (r = demi-largeur) */
function annDrawRepere(g, a, s, R, al, loc) {
  const w = s.r * R.w, X = R.x + s.x * R.w, bob = a.anim === 'pulse' ? Math.sin(loc * 7) * w * .35 : 0, Y = R.y + s.y * R.h - bob;
  g.save(); g.setLineDash([]); g.globalAlpha = al; g.beginPath(); g.moveTo(X - w, Y - 1.6 * w); g.lineTo(X + w, Y - 1.6 * w); g.lineTo(X, Y); g.closePath();
  g.fillStyle = a.col; g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 3; g.fill(); g.shadowColor = 'transparent'; g.lineJoin = 'round'; g.lineWidth = Math.max(1, w * .12); g.strokeStyle = a.col === '#FFFFFF' ? '#000a' : '#fffc'; g.stroke(); g.restore();
}
/* zone : polygone posé au sol, hachuré ; a.a = centre, a.pts = coins relatifs au centre */
const annZonePts = (a, s, R) => a.pts.map(q => [R.x + (s.x + q[0]) * R.w, R.y + (s.y + q[1]) * R.h]);
function annZonePath(g, P) { g.beginPath(); P.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath(); }
function annDrawZone(g, a, s, R, al, loc) {
  if (!a.pts || a.pts.length < 3) return;
  const P = annZonePts(a, s, R), c = a.col, kk = a.anim === 'trace' ? Math.min(1, loc / .9) : 1, xs = P.map(q => q[0]), ys = P.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), sp = Math.max(5, R.w * .011);
  g.save(); g.setLineDash([]); g.globalAlpha = al * kk; annZonePath(g, P); g.fillStyle = annHex(c, 0x2e); g.fill();
  g.save(); g.clip(); g.strokeStyle = c + 'bb'; g.lineWidth = Math.max(1, R.w * .0028); g.beginPath();
  for (let k = x0 - (y1 - y0); k < x1; k += sp) { g.moveTo(k, y1); g.lineTo(k + (y1 - y0), y0); } g.stroke(); g.restore();
  annZonePath(g, P); g.lineJoin = 'round'; g.lineWidth = Math.max(2, R.w * .0042); g.strokeStyle = c; g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 3; g.stroke(); g.restore();
}
/* flèche large posée à plat sur le sol : ruban effilé + grosse pointe ; suit la courbe (a.cv) */
function annDrawRibbon(g, a, s, R, al, loc) {
  const px = n => R.x + n * R.w, py = n => R.y + n * R.h, X = px(s.x), Y = py(s.y), X2 = px(s.x2), Y2 = py(s.y2), CX = (X + X2) / 2 + (a.cv ? a.cv.x * R.w : 0), CY = (Y + Y2) / 2 + (a.cv ? a.cv.y * R.h : 0), kk = a.anim === 'trace' ? Math.min(1, loc / .9) : 1, K = annK(a);
  const bz = t => { const m = 1 - t; return [m * m * X + 2 * m * t * CX + t * t * X2, m * m * Y + 2 * m * t * CY + t * t * Y2]; };
  const Lc = Math.hypot(CX - X, CY - Y) + Math.hypot(X2 - CX, Y2 - CY); if (Lc < 4) return;
  const SZ = a.sz || 1, W = R.w, hf = Math.max(.14, Math.min(.42, .07 * W * SZ / Lc)), te = Math.max(.02, kk), N = 36;
  const hS = Math.max(0, te - hf), nrm = t => { const [x, y] = bz(Math.min(1, t + .01)), [x0, y0] = bz(Math.max(0, t - .01)), dx = x - x0, dy = y - y0, l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; };
  const w0 = W * .0045 * SZ, w1 = W * .0175 * SZ, wh = W * .036 * SZ, Lt = [], Rt = [];
  for (let i = 0; i <= N; i++) { const t = hS * i / N, [x, y] = bz(t), [nx, ny] = nrm(t), w = w0 + (w1 - w0) * (i / N); Lt.push([x + nx * w, y + ny * w * K]); Rt.push([x - nx * w, y - ny * w * K]); }
  const [hx, hy] = bz(hS), [tx, ty] = bz(te), [nx, ny] = nrm(hS);
  g.save(); g.setLineDash([]); g.globalAlpha = al; g.fillStyle = a.col; g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 4;
  g.beginPath(); Lt.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]));
  if (te > hS + .005) { g.lineTo(hx + nx * wh, hy + ny * wh * K); g.lineTo(tx, ty); g.lineTo(hx - nx * wh, hy - ny * wh * K); }
  for (let i = Rt.length - 1; i >= 0; i--) g.lineTo(Rt[i][0], Rt[i][1]); g.closePath(); g.fill(); g.restore();
}
/* fond noir et blanc : on redessine la vidéo en gris (légèrement assombrie) ; les piliers visibles gardent leur couleur */
function annDrawFocus(g, a, t, R, al) {
  const v = V(); if (!v.videoWidth || al <= 0) return;
  g.save(); g.beginPath(); g.rect(R.x, R.y, R.w, R.h); g.clip(); g.setLineDash([]); g.globalAlpha = al;
  g.drawImage(v, R.x, R.y, R.w, R.h);
  g.globalCompositeOperation = 'saturation'; g.fillStyle = '#808080'; g.fillRect(R.x, R.y, R.w, R.h);
  g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(R.x, R.y, R.w, R.h);
  annList().filter(p => ANN_KC[p.type] && p.kc !== 0 && annOn(p, t) && annDelay(p, t) > 0).forEach(p => {
    const s = annShown(p, t); g.save(); g.beginPath();
    if (p.type === 'pilier') { const P = annPilierGeo(p, s, R); g.rect(P.X - P.r, P.top, 2 * P.r, P.H); g.moveTo(P.X + P.r, P.Y); g.ellipse(P.X, P.Y, P.r, P.r * P.K, 0, 0, 7); }
    else if (p.type === 'zone') { if (!p.pts || p.pts.length < 3) { g.restore(); return; } annZonePts(p, s, R).forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath(); }
    else if (p.type === 'faisceau') { /* le faisceau (du plafond jusqu'au sol) + la tache au sol */
      const r = s.r * R.w, X = R.x + s.x * R.w, Y = R.y + s.y * R.h, kk = p.anim === 'trace' ? Math.min(1, (t - p.t0) / .9) : 1, yb = lerp(R.y, Y, kk), w0 = r * .38, wb = lerp(w0, r, kk);
      g.moveTo(X - w0, R.y); g.lineTo(X + w0, R.y); g.lineTo(X + wb, yb); g.lineTo(X - wb, yb); g.closePath();
      if (kk >= 1) { g.moveTo(X + r, Y); g.ellipse(X, Y, r, r * annK(p), 0, 0, 7); }
    }
    else g.ellipse(R.x + s.x * R.w, R.y + s.y * R.h, s.r * R.w, s.r * R.w * annK(p), 0, 0, 7);
    g.clip(); g.drawImage(v, R.x, R.y, R.w, R.h); g.restore();
  });
  g.restore();
}
/* sous-titre : phrases en boîtes blanches arrondies, texte noir gras, retour à la ligne automatique ; a.a = centre du bloc */
function annSubLines(g, txt, maxW) {
  const out = []; let cur = '';
  String(txt || '').split(/\s+/).filter(Boolean).forEach(w => { const tr = cur ? cur + ' ' + w : w; if (cur && g.measureText(tr).width > maxW) { out.push(cur); cur = w; } else cur = tr; });
  if (cur) out.push(cur); return out;
}
function annDrawSub(g, a, s, R, fade, selected, t) {
  const f = Math.max(13, R.w * .032) * (a.sz || 1), X = R.x + s.x * R.w, rise = (1 - Math.min(1, (t - a.t0) / .25)) * f * .5;
  g.save(); g.setLineDash([]); g.globalAlpha = fade; g.font = 'bold ' + f + 'px ' + ANN_FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
  const L = annSubLines(g, a.label, R.w * .88 - f), bh = f * 1.55, gap = f * .1, H = L.length * bh + (L.length - 1) * gap, y0 = R.y + s.y * R.h - H / 2 + rise; let bx0 = 1e9, bx1 = -1e9;
  L.forEach((ln, i) => {
    const w = g.measureText(ln).width + f * .95, x = X - w / 2, y = y0 + i * (bh + gap); bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x + w);
    g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = f * .25; g.shadowOffsetY = f * .08; g.fillStyle = 'rgba(255,255,255,.97)'; annRR(g, x, y, w, bh, f * .32); g.fill(); g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
    g.fillStyle = '#0b0b0b'; g.fillText(ln, X, y + bh / 2 + f * .04);
  });
  if (selected && L.length) { g.globalAlpha = 1; g.strokeStyle = ANN_CYAN; g.lineWidth = 2; g.setLineDash([6, 5]); annRR(g, bx0 - 5, y0 - 5, bx1 - bx0 + 10, H + 10, f * .4); g.stroke(); }
  g.restore();
  if (L.length && g.canvas && g.canvas.id === 'annc') annLR[a.id] = { x: bx0 - 6, y: y0 - 6, w: bx1 - bx0 + 12, h: H + 12, f: annFrameN };
}
/* cadre d'un dessin v5b (pour le liseré de sélection), en pixels */
function annBox(a, s, R) {
  if (a.type === 'pilier') { const P = annPilierGeo(a, s, R); return [P.X - P.r - 6, P.top - 6, 2 * P.r + 12, P.H + P.r * P.K + 12]; }
  if (a.type === 'repere') { const w = s.r * R.w, X = R.x + s.x * R.w, Y = R.y + s.y * R.h; return [X - w - 6, Y - 1.6 * w - 6, 2 * w + 12, 1.6 * w + 12]; }
  if (a.type === 'zone' && a.pts) { const P = annZonePts(a, s, R), xs = P.map(q => q[0]), ys = P.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys); return [x0 - 6, y0 - 6, Math.max(...xs) - x0 + 12, Math.max(...ys) - y0 + 12]; }
  return null;
}
/* taille : poignée au bord du dessin sélectionné (outils ronds, repère, pilier, zone) et réglage − / + */
function annSizeHandle(a, s, R) {
  const X = R.x + s.x * R.w, Y = R.y + s.y * R.h;
  if (a.type === 'circle' || a.type === 'spot' || a.type === 'faisceau') return { x: X + s.r * R.w, y: Y, cx: X, cy: Y };
  if (a.type === 'pilier') { const P = annPilierGeo(a, s, R); return { x: P.X + P.r, y: P.Y, cx: P.X, cy: P.Y }; }
  if (a.type === 'repere') { const w = s.r * R.w; return { x: X + w, y: Y - 1.6 * w, cx: X, cy: Y }; }
  if (a.type === 'zone' && a.pts && a.pts.length > 2) { const P = annZonePts(a, s, R); let m = P[0]; P.forEach(q => { if (q[0] > m[0]) m = q; }); return { x: m[0], y: m[1], cx: X, cy: Y }; }
  return null;
}
function annResize(a, f) {
  if (ANN_RT[a.type]) [a.a, a.b].forEach(o => { if (o && o.r !== undefined) o.r = Math.max(ANN_RMIN[a.type] || .015, Math.min(.5, o.r * f)); });
  else if (a.type === 'zone' && a.pts) a.pts = a.pts.map(q => [q[0] * f, q[1] * f]);
  else a.sz = Math.max(.4, Math.min(3.5, (a.sz || 1) * f));
  if (a.sz && Math.abs(a.sz - 1) < .02) delete a.sz;
}
function annSizeRow(st, sel) {
  const t = sel ? sel.type : st.tool; if (t === 'joueur' || t === 'espace' || t === 'focus') return '';
  const v = sel ? (ANN_RT[t] || t === 'zone' ? '' : Math.round((sel.sz || 1) * 100) + ' %') : Math.round((st.sz || 1) * 100) + ' %';
  return annRowG('Taille', sel ? 'ce dessin' + (ANN_RT[t] || t === 'zone' ? ' · ou tire la poignée blanche' : '') : 'prochains dessins', `<button class="btn small" type="button" data-ann="sz:.8" aria-label="Plus petit">−</button><button class="btn small" type="button" data-ann="sz:1.25" aria-label="Plus grand">+</button>${v ? `<span class="ann-sv">${v}</span>` : ''}`);
}
/* pastille « ⏱ 1 s » sur un dessin qui apparaît avec retard (mode travail seulement) */
function annDelayPill(g, a, t, R) {
  if (!a.dl || a.type === 'joueur' || a.type === 'espace' || !annOn(a, t)) return;
  const p = (a.a && a.a.x != null) ? a.a : (a.pts && a.pts[0]) || null; if (!p) return;
  const txt = '⏱ ' + String(a.dl).replace('.', ',') + ' s', fs = Math.max(11, R.h * .028);
  g.save(); g.font = '700 ' + fs + 'px system-ui,sans-serif'; const w = g.measureText(txt).width + fs, h = fs * 1.5;
  const x = Math.max(R.x + 2, Math.min(R.x + R.w - w - 2, R.x + p.x * R.w - w / 2)), y = Math.max(R.y + 2, Math.min(R.y + R.h - h - 2, R.y + p.y * R.h - h - fs * .8));
  g.fillStyle = 'rgba(10,14,20,.85)'; g.strokeStyle = '#FFB020'; g.lineWidth = 1.5; g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, h / 2) : g.rect(x, y, w, h); g.fill(); g.stroke();
  g.fillStyle = '#FFB020'; g.textBaseline = 'middle'; g.fillText(txt, x + fs / 2, y + h / 2 + 1); g.restore();
}
function annDraw(g, a, t, R, phase, selected) {
  if (!annOn(a, t)) return;
  let dk = annDelay(a, t); if (dk <= 0) return;
  if (annLive && a.dl && annWork() && a.type !== 'joueur' && a.type !== 'espace') dk *= .45; /* travail : estompé = « pas encore là en lecture » */
  annKT = annKt(a, t);
  const fade = ((a.type === 'faisceau' || a.freeze || ((a.type === 'bandeau' || a.type === 'soustitre') && V().paused) || annWork()) ? 1 : Math.min(1, (t - a.t0) / .25, (a.t1 - t) / .25)) * dk, loc = (t - a.t0) + phase;
  let al = fade;
  if (a.anim === 'clignote') al *= Math.sin(loc * Math.PI * 4) > 0 ? 1 : .15;
  if (a.type === 'joueur') { annDrawPlayer(g, a, t, R, a.anim === 'clignote' ? al : fade, selected, phase, selected && A().on); return; }
  if (a.type === 'espace') { annDrawSpace(g, a, t, R, al, selected, loc); return; }
  if (a.type === 'focus') { annDrawFocus(g, a, t, R, al); return; }
  const s = annShown(a, t), px = n => R.x + n * R.w, py = n => R.y + n * R.h, u = R.w / 1280, sz = a.sz || 1;
  if (a.type === 'bandeau') { annDrawBandeau(g, a, s, R, u, al, selected, t); return; }
  if (a.type === 'soustitre') { annDrawSub(g, a, s, R, al, selected, t); return; }
  g.save(); g.globalAlpha = al; g.strokeStyle = a.col; g.fillStyle = a.col; g.lineWidth = Math.max(2, 6 * u) * sz; g.lineCap = 'round';
  if (a.anim === 'tourne') { g.setLineDash([18 * u, 14 * u]); g.lineDashOffset = -loc * 70 * u; }
  const X = px(s.x), Y = py(s.y);
  if (a.type === 'pilier') annDrawPilier(g, a, s, R, al, loc);
  else if (a.type === 'repere') annDrawRepere(g, a, s, R, al, loc);
  else if (a.type === 'zone') annDrawZone(g, a, s, R, al, loc);
  else if (a.type === 'ribbon') annDrawRibbon(g, a, s, R, al, loc);
  else if (a.type === 'circle' || a.type === 'spot' || a.type === 'faisceau') {
    let r = s.r * R.w; if (a.anim === 'pulse') r *= 1 + .12 * Math.sin(loc * 7);
    if (a.type === 'circle') {
      const K = annK(a); g.beginPath(); g.ellipse(X, Y, r, r * K, 0, 0, 7); g.stroke();
      if (a.anim === 'pulse') { g.globalAlpha = al * .35; g.beginPath(); g.ellipse(X, Y, r * 1.35, r * 1.35 * K, 0, 0, 7); g.stroke(); }
    } else if (a.type === 'faisceau') {
      /* projecteur du plafond : un seul bloc de lumière (faisceau + tache au sol aplatie), qui éclaircit l'image au lieu de la grisonner */
      const k = a.anim === 'trace' ? Math.min(1, loc / .9) : 1, K = annK(a), top = R.y, yb = lerp(top, Y, k), w0 = r * .38, wb = lerp(w0, r, k);
      if (Y > top + 2) {
        g.save(); g.globalCompositeOperation = 'screen';
        const lg = g.createLinearGradient(0, top, 0, Y); lg.addColorStop(0, annHex(a.col, 0x33)); lg.addColorStop(.6, annHex(a.col, 0x6b)); lg.addColorStop(1, annHex(a.col, 0x8c));
        g.fillStyle = lg; g.setLineDash([]); g.beginPath(); g.moveTo(X - w0, top); g.lineTo(X + w0, top); g.lineTo(X + wb, yb);
        if (k >= 1) g.ellipse(X, Y, r, r * K, 0, 0, Math.PI); else g.lineTo(X - wb, yb);
        g.closePath(); g.fill(); g.restore();
      }
      if (k > .5) {
        g.save(); g.globalAlpha = al * Math.min(1, (k - .5) * 2);
        g.globalCompositeOperation = 'screen'; g.fillStyle = annHex(a.col, 0x4d); g.beginPath(); g.ellipse(X, Y, r, r * K, 0, 0, 7); g.fill();
        g.globalCompositeOperation = 'source-over'; g.lineWidth = Math.max(1.5, 2.2 * u); g.strokeStyle = a.col + 'c0'; g.beginPath(); g.ellipse(X, Y, r, r * K, 0, 0, 7); g.stroke(); g.restore();
      }
    } else {
      const gr = g.createRadialGradient(X, Y, 4 * u, X, Y, r); gr.addColorStop(0, annHex(a.col, 0xee)); gr.addColorStop(.6, annHex(a.col, 0x66)); gr.addColorStop(1, a.col + '00');
      g.fillStyle = gr; g.beginPath(); g.ellipse(X, Y, r, r * annK(a), 0, 0, 7); g.fill();
    }
  } else if (a.type === 'trainee') {
    /* traînées : traits effilés parallèles (fins à la queue, épais côté joueur), à plat sur le sol ; a.a = de la queue (x,y) vers la tête (x2,y2) */
    const kk = a.anim === 'trace' ? Math.min(1, loc / .9) : 1, X2 = lerp(X, px(s.x2), kk), Y2 = lerp(Y, py(s.y2), kk), dx = X2 - X, dy = Y2 - Y, L = Math.hypot(dx, dy);
    if (L > 3) {
      const ux = dx / L, uy = dy / L, nx = -uy, ny = ux, n = 5, gap = 11 * u * (annK(a) / .6) * sz, wmax = 5.5 * u * sz;
      g.setLineDash([]); g.globalAlpha = al * .93; g.fillStyle = a.col;
      for (let i = 0; i < n; i++) {
        const c = i - (n - 1) / 2, ac = Math.abs(c) / ((n - 1) / 2), len = L * (1 - .3 * ac), sx = X2 - ux * len, sy = Y2 - uy * len, off = c * gap, ax = sx + nx * off * .85, ay = sy + ny * off * .85, bx = X2 + nx * off, by = Y2 + ny * off, w = wmax * (1 - .3 * ac) / 2;
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx + nx * w, by + ny * w); g.lineTo(bx + ux * w, by + uy * w); g.lineTo(bx - nx * w, by - ny * w); g.closePath(); g.fill();
      }
    }
  } else {
    /* flèche / trait : droit, ou courbe (a.cv = décalage du point de contrôle par rapport au milieu) ; « Se dessine » trace la courbe peu à peu */
    const X2 = px(s.x2), Y2 = py(s.y2), CX = (X + X2) / 2 + (a.cv ? a.cv.x * R.w : 0), CY = (Y + Y2) / 2 + (a.cv ? a.cv.y * R.h : 0), kk = a.anim === 'trace' ? Math.min(1, loc / .9) : 1;
    const q0x = lerp(X, CX, kk), q0y = lerp(Y, CY, kk), q1x = lerp(CX, X2, kk), q1y = lerp(CY, Y2, kk), x2 = lerp(q0x, q1x, kk), y2 = lerp(q0y, q1y, kk);
    g.beginPath(); g.moveTo(X, Y); g.quadraticCurveTo(q0x, q0y, x2, y2); g.stroke(); g.setLineDash([]);
    if (a.type === 'arrow') { const an = Math.hypot(x2 - q0x, y2 - q0y) > .5 ? Math.atan2(y2 - q0y, x2 - q0x) : Math.atan2(Y2 - Y, X2 - X), h = 26 * u * sz; g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2 - h * Math.cos(an - .45), y2 - h * Math.sin(an - .45)); g.lineTo(x2 - h * Math.cos(an + .45), y2 - h * Math.sin(an + .45)); g.closePath(); g.fill(); }
  }
  if (a.label) annDrawLabel(g, a, s, R, u, fade, selected);
  if (selected && annCurved(a) && A().on) { const hp = annCurveHandle(a, t, R); g.save(); g.globalAlpha = 1; g.setLineDash([]); g.fillStyle = '#fff'; g.strokeStyle = '#000c'; g.lineWidth = 3; g.beginPath(); g.arc(hp.x, hp.y, 9, 0, 7); g.fill(); g.stroke(); g.restore(); }
  if (selected && A().on) { const hz = annSizeHandle(a, s, R); if (hz) { g.save(); g.globalAlpha = 1; g.setLineDash([]); g.fillStyle = '#fff'; g.strokeStyle = ANN_CYAN; g.lineWidth = 3.5; g.beginPath(); g.arc(hz.x, hz.y, 10, 0, 7); g.fill(); g.stroke(); g.restore(); } }
  const bxx = selected && annBox(a, s, R);
  if (bxx) { g.setLineDash([6, 6]); g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(bxx[0], bxx[1], bxx[2], bxx[3]); }
  else if (selected) { g.setLineDash([6, 6]); g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineWidth = 2; const rr = (s.r !== undefined ? s.r * R.w : Math.max(24, Math.hypot(px(s.x2) - X, py(s.y2) - Y) / 2)); const cx = s.r !== undefined ? X : (X + px(s.x2)) / 2, cy = s.r !== undefined ? Y : (Y + py(s.y2)) / 2; g.strokeRect(cx - rr - 8, cy - rr - 8, rr * 2 + 16, rr * 2 + 16); }
  g.restore();
}

/* zone en cours de tracé : les coins déjà posés, reliés, et le premier en grand (le toucher ferme la zone) */
function annZonePreview(g, z, R) {
  const P = z.map(q => [R.x + q.x * R.w, R.y + q.y * R.h]); g.save(); g.setLineDash([]);
  if (P.length > 2) { annZonePath(g, P); g.fillStyle = 'rgba(255,255,255,.16)'; g.fill(); }
  g.lineWidth = 3; g.strokeStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 3; g.beginPath(); P.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); if (P.length > 2) g.closePath(); g.stroke();
  P.forEach((q, i) => { g.beginPath(); g.arc(q[0], q[1], i === 0 && P.length >= 3 ? 11 : 6, 0, 7); g.fillStyle = i === 0 ? ANN_CYAN : '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#000b'; g.stroke(); }); g.restore();
}
function annFrame() {
  requestAnimationFrame(annFrame);
  const cv = document.getElementById('annc'); if (!cv) return;
  const st = A();
  if (S.view !== 'match' || !S.m || !S.videoReady) { if (cv.width) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); return; }
  const dpr = window.devicePixelRatio || 1, w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
  const list = annList(); if (!list.length && !annDrag && !(st.zpts && st.zpts.length)) return;
  const v = V(); annFreezeTick(v, cv); annFrameN++;
  const t = v.currentTime, R = annRect(cv), phase = v.paused ? performance.now() / 1000 : 0;
  const ph = document.getElementById('annph'), fr = document.getElementById('annfr');
  const nt = document.getElementById('annt'); if (nt) nt.textContent = '▶ ' + fmt(t);
  if (ph && fr) { const ra = Number(fr.dataset.a), rb = Number(fr.dataset.b); ph.style.left = 'calc(' + Math.max(0, Math.min(1, (t - ra) / ((rb - ra) || 1))) + ' * (100% - 12px))'; }
  annLive = true; annOrdered().forEach(a => annDraw(g, a, t, R, phase, st.on && (a === st.sel || (st.pair && a.id === st.pair)))); annLive = false;
  if (annWork()) annOrdered().forEach(a => annDelayPill(g, a, t, R));
  if (typeof svDraw === 'function') { svDraw(g, R, t); svUi(); }
  if (st.on && st.tool === 'zone' && st.zpts && st.zpts.length) annZonePreview(g, st.zpts, R);
  if (annHold && v.paused) {
    const secs = annHold.until ? Math.max(0, Math.ceil((annHold.until - performance.now()) / 1000)) : 0, txt = annHold.until ? '⏸ Arrêt sur image · reprise dans ' + secs + ' s' : '⏸ Arrêt sur image · appuie sur Lecture pour continuer';
    g.save(); g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; const wd = g.measureText(txt).width + 24; g.fillStyle = '#000b'; g.fillRect(cv.clientWidth / 2 - wd / 2, 10, wd, 30); g.fillStyle = '#fff'; g.fillText(txt, cv.clientWidth / 2, 31); g.restore();
  }
  if (annDrag) {
    /* aperçu réel pendant qu'on dessine : on voit le vrai dessin (couleur, forme) et deux repères précis */
    const d = annDrag, p = { x: (d.x - R.x) / R.w, y: (d.y - R.y) / R.h }, tmp = { type: st.tool, col: st.col, anim: 'fixe', t0: t - 1, t1: t + 99, k: st.persp };
    if (ANN_RT[st.tool]) tmp.a = { x: d.p0.x, y: d.p0.y, r: Math.max(ANN_RMIN[st.tool] || .03, Math.hypot(p.x - d.p0.x, (p.y - d.p0.y) * R.h / R.w)) };
    else tmp.a = { x: d.p0.x, y: d.p0.y, x2: p.x, y2: p.y };
    annDraw(g, tmp, t, R, 0, false);
    const cross = (x, y, big) => { g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.moveTo(x, y - 9); g.lineTo(x, y + 9); if (big) g.arc(x, y, 14, 0, 7); g.stroke(); };
    g.save(); g.lineWidth = 3; g.strokeStyle = '#000c'; cross(d.x0, d.y0, false); cross(d.x, d.y, true);
    g.lineWidth = 1.5; g.strokeStyle = '#fff'; cross(d.x0, d.y0, false); cross(d.x, d.y, true); g.restore();
  }
}

/* ---- interface ---- */
function annSeqAt(t) { return seqList().find(p => { const w = seqWin(p); return t >= w.a && t <= w.b; }); }
function renderAnnTools() {
  const box = document.getElementById('anntools'), st = A(); if (!box) return;
  box.hidden = !st.on; document.getElementById('annbtn').classList.toggle('primary', st.on);
  const rt = document.getElementById('right'); if (rt) rt.classList.toggle('annon', st.on);
  const cv = document.getElementById('annc'); cv.style.pointerEvents = st.on ? 'auto' : 'none'; cv.style.cursor = st.on ? 'crosshair' : '';
  if (!st.on) return;
  const sel = st.sel, b = (attr, val, txt, on) => `<button class="btn small ${on ? 'primary' : ''}" type="button" data-ann="${attr}:${val}">${txt}</button>`;
  const list = [...annList()].sort((a, b) => a.t0 - b.t0);
  const sv = typeof svHtml === 'function' ? svHtml() : '', svTop = !!sv && svSt().state !== 'idle'; /* pendant un suivi (en cours, perdu, terminé) le bloc passe tout en haut : il doit être sous les yeux */
  const cols = ANN_COLS.map(c => `<button class="ann-col ${st.col === c ? 'on' : ''}" type="button" data-ann="col:${c}" style="background:${c}" aria-label="Couleur"></button>`).join('');
  box.innerHTML = (svTop ? sv : '') + `<div class="ann-grp"><div class="ann-gh"><i>1</i>Le dessin</div><div class="ann-gb">
      ${annRowG('Outil', '', Object.keys(ANN_NAMES).map(k => b('tool', k, ANN_NAMES[k], st.tool === k)).join(''))}
      ${annRowG('Couleur', '', cols)}
      ${annRowG('Animation', '', Object.keys(ANN_ANIM).map(k => b('anim', k, ANN_ANIM[k], st.anim === k)).join(''))}
      ${annPerspRow(st, sel)}
      ${annSizeRow(st, sel)}
      ${annKcRow(st, sel)}
    </div></div>
    <div class="ann-grp"><div class="ann-gh"><i>2</i>Le temps</div><div class="ann-gb">
      ${annDelayRow(st, sel)}
      ${annRowG('Reste', 'durée affichée', [2, 4, 6].map(d => b('dur', d, d + ' s', st.dur === d)).join(''))}
      ${annRowG('Arrêt sur image', '', Object.keys(FRZ).map(k => b('frz', k, FRZ[k], String(sel ? (sel.freeze || 0) : (st.freeze || 0)) === k)).join(''))}
    </div></div>
    ${annFollowRow(st, sel)}
    ${annToolHint(st, sel)}
    ${svTop ? '' : sv}
    <div class="ann-row">${sel ? `<span class="ann-l">Sélection</span>${sel.type === 'joueur' ? '<button class="btn" type="button" data-ann="delkf:1">Supprimer cette position</button>' : sel.type === 'espace' ? '' : `<button class="btn" type="button" data-ann="end:1">↝ Position de fin ici</button>${sel.b ? '<button class="btn" type="button" data-ann="end:0">Supprimer le mouvement</button>' : ''}<button class="btn" type="button" data-ann="dup:1">⧉ Dupliquer plus tard</button>`}<button class="btn ${sel.type === 'bandeau' || sel.type === 'soustitre' ? 'primary' : ''}" type="button" data-ann="label:1">${sel.type === 'bandeau' || sel.type === 'soustitre' ? '✏️ Modifier le texte' : 'Texte'}</button><button class="btn danger" type="button" data-ann="del:1">🗑 ${sel.type === 'joueur' ? 'Supprimer le joueur' : sel.type === 'espace' ? 'Supprimer l’espace' : 'Supprimer le dessin'}</button>` : '<span class="muted" style="font-size:13px">Touche un dessin pour le déplacer ou le modifier.</span>'}
      <span class="grow"></span><button class="btn" type="button" data-ann="undo:1" ${st.undo.length ? '' : 'disabled'} aria-label="Annuler">↶ Annuler</button><button class="btn" type="button" data-ann="png:1">Image PNG</button><button class="btn primary" type="button" data-ann="off:1">Terminer</button></div>
    ${annCtlHtml()}${annFriseHtml(list, sel)}`;
  if (typeof svReveal === 'function') svReveal();
}
/* une ligne de réglage : titre bien visible à gauche (avec une précision en petit), boutons à droite */
const annRowG = (label, sub, inner) => `<div class="ann-r"><div class="ann-lb">${label}${sub ? '<small>' + sub + '</small>' : ''}</div><div class="ann-bs">${inner}</div></div>`;
function annDelayRow(st, sel) {
  const t = sel ? sel.type : st.tool; if (t === 'joueur' || t === 'espace') return '';
  const cur = sel ? (sel.dl || 0) : st.dl;
  return annRowG('Apparaît après', 'son début · 👁 Aperçu pour voir', ANN_DL.map(([k, n]) => b2('dl', k, n, Math.abs(cur - k) < .01)).join(''));
}
const b2 = (attr, val, txt, on) => `<button class="btn small ${on ? 'primary' : ''}" type="button" data-ann="${attr}:${val}">${txt}</button>`;
function annKcRow(st, sel) {
  const t = sel ? sel.type : st.tool; if (!ANN_KC[t]) return '';
  const on = sel ? sel.kc !== 0 : st.kc;
  return annRowG('Couleur gardée', 'sur le fond N&B', [[1, 'Oui'], [0, 'Non']].map(([k, n]) => b2('kc', k, n, !!k === on)).join(''));
}
function annPerspRow(st, sel) {
  const t = sel ? sel.type : st.tool; if (!ANN_FLOOR[t]) return '';
  const cur = sel && ANN_FLOOR[sel.type] ? annK(sel) : st.persp;
  return annRowG('Perspective', 'dessins posés au sol', ANN_PERSP.map(([k, n]) => `<button class="btn small ${Math.abs(cur - k) < .04 ? 'primary' : ''}" type="button" data-ann="persp:${k}">${n}</button>`).join(''));
}
function annFollowRow(st, sel) {
  const frz = sel ? sel.freeze : st.freeze, plain = sel && sel.type !== 'joueur' && sel.type !== 'espace' && sel.type !== 'focus';
  const fl = plain ? annList().filter(x => (x.type === 'joueur' || x.type === 'espace') && ((x.sid && x.sid === sel.sid) || (x.t1 >= sel.t0 && x.t0 <= sel.t1))) : [];
  let h = '';
  if (plain && !fl.length) h += '<div class="ann-row ann-hint"><span>🔗 Pour que ce dessin suive un joueur : repère d’abord le joueur avec l’outil « Joueur », puis reviens ici (ligne « Suit »).</span><span class="grow"></span><button class="btn small" type="button" data-ann="tool:joueur">Outil Joueur</button></div>';
  if (plain && fl.length) h += `<div class="ann-row"><span class="ann-l">🔗 Suit le joueur</span>${[['', 'Rien (fixe)', !sel.follow], ...fl.map(x => [x.id, annName(x), sel.follow === x.id])].map(c => `<button class="btn small ${c[2] ? 'primary' : ''}" type="button" data-ann="follow:${c[0]}">${esc(c[1])}</button>`).join('')}</div>`;
  if (sel && annCurved(sel)) h += `<div class="ann-row ann-hint"><span>↝ Tire le <b>point blanc</b> au milieu pour courber ${sel.type === 'line' ? 'le trait' : 'la flèche'}.</span><span class="grow"></span>${sel.cv ? '<button class="btn small" type="button" data-ann="cv0:1">Redresser</button>' : ''}</div>`;
  if (sel && sel.label && sel.type !== 'soustitre' && sel.type !== 'bandeau') h += `<div class="ann-row ann-hint"><span>✍ Glisse le texte sur la vidéo pour le déplacer.</span><span class="grow"></span>${sel.lo ? '<button class="btn small" type="button" data-ann="lo0:1">Texte à sa place</button>' : ''}</div>`;
  if (frz && !(sel && sel.follow)) h += `<div class="ann-row ann-hint"><span>⏸ ${sel ? 'Ce dessin' : 'Un dessin avec arrêt sur image'} disparaît quand la vidéo reprend. Pour qu’il continue, pose-le sur un joueur ou un espace (il le suit), ou choisis « Suit ».</span></div>`;
  return h;
}
function annToolHint(st, sel) {
  if (st.tool === 'joueur') {
    const f = st.follow && annById(st.follow);
    return `<div class="ann-row ann-hint"><span>${f ? '<b>Joueur ' + esc(String(f.label || f.n)) + '</b> sélectionné : avance la vidéo, puis touche sa nouvelle position.' : 'Touche la position d’un joueur sur la vidéo (sur pause). <span class="muted">Rouge = défense · bleu = attaque.</span>'}</span><span class="grow"></span>
      <button class="btn small" type="button" data-ann="step:-0.5">−0,5 s</button><button class="btn small" type="button" data-ann="step:0.5">+0,5 s</button><button class="btn small" type="button" data-ann="step:1">+1 s</button>${f ? '<button class="btn small primary" type="button" data-ann="newp:1">+ Nouveau joueur</button>' : ''}</div>`;
  }
  if (st.tool === 'espace') {
    const p = st.pair && annById(st.pair);
    return `<div class="ann-row ann-hint"><span>${p ? 'Joueur ' + esc(String(p.label || p.n)) + ' choisi : touche <b>le 2e joueur</b>.' : 'Touche <b>2 points joueurs</b> pour créer l’espace entre eux. <span class="muted">Pose d’abord les joueurs avec l’outil « Joueur ».</span>'}</span></div>`;
  }
  if (st.tool === 'zone') {
    const n = (st.zpts || []).length;
    return `<div class="ann-row ann-hint"><span>${n ? '<b>' + n + ' coin' + (n > 1 ? 's' : '') + '</b> posé' + (n > 1 ? 's' : '') + ' : touche le suivant' + (n >= 3 ? ', ou le <b>point bleu</b> (ou « Fermer ») pour terminer' : '') + '. Maximum 6 coins.' : 'Touche <b>3 à 6 coins</b> de la zone, <b>au sol</b>, dans l’ordre. Elle se ferme sur le point bleu.'}</span><span class="grow"></span>${n >= 3 ? '<button class="btn small primary" type="button" data-ann="zclose:1">✓ Fermer la zone</button>' : ''}${n ? '<button class="btn small" type="button" data-ann="zundo:1">↶ Dernier coin</button><button class="btn small" type="button" data-ann="zcancel:1">Annuler</button>' : ''}</div>`;
  }
  if (st.tool === 'pilier' && !sel) return '<div class="ann-row ann-hint"><span>Touche <b>les pieds</b> du joueur (ou glisse pour agrandir) : colonne jaune + anneau au sol. Pour qu’il suive un joueur : « Associer un outil » dans le suivi.</span></div>';
  if (st.tool === 'repere' && !sel) return '<div class="ann-row ann-hint"><span>Touche <b>juste au-dessus de la tête</b> du joueur : la pointe du ▼ se pose là.</span></div>';
  if (st.tool === 'ribbon' && !sel) return '<div class="ann-row ann-hint"><span>Glisse <b>du départ vers l’arrivée</b> : grosse flèche à plat sur le sol. Tire le point blanc pour la courber.</span></div>';
  if (st.tool === 'soustitre' && !sel) return '<div class="ann-row ann-hint"><span>Touche la vidéo où placer le texte : tu tapes la phrase, elle se coupe toute seule en lignes (boîtes blanches).</span></div>';
  if (st.tool === 'focus' && !sel) return '<div class="ann-row ann-hint"><span>Touche la vidéo : <b>le fond passe en noir et blanc</b>. Pose ensuite un <b>Projecteur</b>, un <b>Pilier</b>, une <b>Zone</b> ou un <b>Cercle</b> : leur intérieur <b>garde sa couleur</b>. Sans eux, toute l’image reste grise.</span></div>';
  if (st.tool === 'bandeau' && !sel) return '<div class="ann-row ann-hint"><span>Touche la vidéo à l’endroit du bandeau : tu tapes le <b>titre</b> (blanc) puis le <b>sous-titre</b> (couleur choisie ci-dessus).</span></div>';
  if (st.tool === 'trainee' && !sel) return '<div class="ann-row ann-hint"><span>Glisse <b>du départ vers le joueur</b> : les traits effilés le suivent. Mets-le sur un joueur suivi pour qu’il l’accompagne.</span></div>';
  return sel ? '' : '<div class="ann-row ann-hint"><span>Glisse sur la vidéo pour dessiner.</span></div>';
}
function annCtlHtml() {
  const v = V();
  return `<div class="fr-ctl"><button class="btn small" type="button" data-act="seek" data-d="-1" aria-label="Reculer d’une seconde">−1 s</button><button class="btn small" type="button" data-act="frame" data-d="-1" aria-label="Image précédente">−1 img</button><button class="btn primary frplay" type="button" data-act="play" aria-label="Lecture ou pause">${v.paused ? '▶ Lecture' : '⏸ Pause'}</button><button class="btn small" type="button" data-act="frame" data-d="1" aria-label="Image suivante">+1 img</button><button class="btn small" type="button" data-act="seek" data-d="1" aria-label="Avancer d’une seconde">+1 s</button><span class="grow"></span><button class="btn small" type="button" data-ann="preview:1" aria-label="Aperçu comme en lecture">👁 Aperçu</button><button class="btn" type="button" data-ann="undo:1" ${A().undo.length ? '' : 'disabled'} aria-label="Annuler la dernière action">↶ Annuler</button></div>`;
}
function annFriseHtml(list, sel) {
  if (!list.length) return '';
  const v = V(), t = v.currentTime || 0, sq = (sel && sel.sid && seqList().find(p => p.id === sel.sid)) || annSeqAt(t);
  let ra, rb; if (sq) { const w = seqWin(sq); ra = w.a; rb = w.b; } else { ra = Math.max(0, t - 10); rb = t + 20; }
  let items = list.filter(a => a.t1 >= ra && a.t0 <= rb); if (sel && !items.includes(sel)) items.push(sel);
  items.forEach(a => { ra = Math.min(ra, a.t0); rb = Math.max(rb, a.t1); });
  rb = Math.min(rb, v.duration || rb); ra = Math.max(0, ra); if (rb - ra < 4) rb = ra + 4;
  items.sort((x, y) => x.t0 - y.t0);
  const pc = x => ((x - ra) / (rb - ra) * 100).toFixed(2);
  return `<div class="ann-l" style="margin-top:6px">Frise des dessins <span class="muted">· touche une barre pour la choisir, tire ses bords pour régler apparition / disparition</span></div>
    <div class="frise" id="annfr" data-a="${ra}" data-b="${rb}"><div class="fr-ph" id="annph"></div>
    ${items.map(a => `<div class="fr-row" data-t="1">${a === sel ? '<b class="fr-x" data-ann="del:1" title="Supprimer ce dessin" role="button" aria-label="Supprimer ce dessin">🗑</b>' : ''}<div class="fr-bar ${a === sel ? 'sel' : ''}" data-id="${a.id}" style="left:${pc(a.t0)}%;width:${Math.max(1.5, pc(a.t1) - pc(a.t0))}%;background:${a.col}"><i class="fr-h l" data-h="l"></i>${typeof svBar === 'function' ? svBar(a) : ''}<span>${a.freeze ? '⏸ ' : ''}${a.follow ? '🔗 ' : ''}${esc(annName(a))}</span><i class="fr-h r" data-h="r"></i></div></div>`).join('')}
    <div class="fr-ax"><span>${fmt(ra)}</span><span id="annt" class="fr-now"></span><span>${fmt(rb)}</span></div></div>`;
}
function annDelete() {
  const st = A(); if (!st.sel) return;
  annPush(); const gone = st.sel; annList().forEach(x => { if (x.follow === gone.id) annFollow(x, null, V().currentTime); });
  S.m.ann = annList().filter(x => x !== gone && !(x.type === 'espace' && (x.p1 === gone.id || x.p2 === gone.id)));
  st.sel = null; if (st.follow === gone.id) st.follow = null; annHold = null; annSave(); renderAnnTools();
  toast('Dessin supprimé. (↶ Annuler pour le remettre)', 2500);
}
function annSet(on) {
  if (!on && typeof svAbort === 'function') svAbort();
  const st = A(); st.on = !!on; st.sel = null;
  if (on && S.fs) setFs(false);
  if (on) { if (!S.videoReady) { toast('Choisis d’abord la vidéo.'); st.on = false; return; } V().pause(); }
  renderAnnTools();
}
function annSave() { S.m.updated = Date.now(); saveMatch(); try { renderBanner(); renderJournal(); } catch (e) { } }
function annExportPNG() {
  const v = V(); if (!S.videoReady) return;
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  const g = c.getContext('2d'); g.drawImage(v, 0, 0, c.width, c.height);
  annOrdered().forEach(a => annDraw(g, a, v.currentTime, { x: 0, y: 0, w: c.width, h: c.height }, 0, false));
  c.toBlob(bl => { const u = URL.createObjectURL(bl), el = document.createElement('a'); el.href = u; el.download = slug((S.m.date || '') + '-' + S.m.adversaire + '-' + fmtL(v.currentTime).replace(/:/g, '')) + '.png'; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }, 'image/png');
}
/* position du doigt / de la souris en pixels du dessin (tient compte de « Taille de l'affichage », qui agrandit ou réduit toute la page) */
function annPos(cv, e, cx, cy) { const r = cv.getBoundingClientRect(), kx = r.width ? cv.clientWidth / r.width : 1, ky = r.height ? cv.clientHeight / r.height : 1; return { x: ((cx === undefined ? e.clientX : cx) - r.left) * kx, y: ((cy === undefined ? e.clientY : cy) - r.top) * ky }; }
function annNorm(cv, e) { const q = annPos(cv, e), R = annRect(cv); return { x: (q.x - R.x) / R.w, y: (q.y - R.y) / R.h }; }
function annHitPlayer(p, t) {
  const R = annRect(document.getElementById('annc')), asp = R.h / R.w, list = annList();
  for (let i = list.length - 1; i >= 0; i--) { const a = list[i]; if (a.type !== 'joueur' || t < a.t0 || t > a.t1) continue; const s = pjPos(a, t); if (Math.hypot(p.x - s.x, (p.y - s.y) * asp) < .03) return a; }
  return null;
}
function annPolyHit(P, p) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > p.y) !== (P[j][1] > p.y) && p.x < (P[j][0] - P[i][0]) * (p.y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; }
function annHit(p, t) {
  const hp = annHitPlayer(p, t); if (hp) return hp;
  const R = annRect(document.getElementById('annc')), asp = R.h / R.w, list = annList();
  for (let i = list.length - 1; i >= 0; i--) {
    const a = list[i]; if (t < a.t0 || t > a.t1 || a.type === 'joueur') continue;
    if (a.type === 'espace') {
      const P = annById(a.p1), Q = annById(a.p2); if (!P || !Q) continue; const s1 = pjPos(P, t), s2 = pjPos(Q, t);
      const dx = s2.x - s1.x, dy = (s2.y - s1.y) * asp, d = Math.hypot(dx, dy) || 1e-9, mx = (s1.x + s2.x) / 2, my = (s1.y + s2.y) / 2, ux = dx / d, uy = dy / d, qx = p.x - mx, qy = (p.y - my) * asp;
      const lx = qx * ux + qy * uy, ly = -qx * uy + qy * ux, ra = d / 2, rb = Math.max(ra * .45, .02);
      if ((lx * lx) / (ra * ra) + (ly * ly) / (rb * rb) <= 1.1) return a; continue;
    }
    const s = annShown(a, t);
    if (a.type === 'focus' || a.type === 'soustitre' || a.type === 'bandeau') continue;
    if (a.type === 'zone') { if (a.pts && annPolyHit(a.pts.map(q => [s.x + q[0], s.y + q[1]]), p)) return a; continue; }
    if (a.type === 'pilier') { const w = s.r, H = 4.6 * s.r / asp; if ((Math.abs(p.x - s.x) < w + .01 && p.y < s.y + .01 && p.y > s.y - H - .01) || Math.hypot(p.x - s.x, p.y - s.y) < s.r + .02) return a; continue; }
    if (a.type === 'repere') { const w = s.r; if (Math.abs(p.x - s.x) < w + .015 && p.y < s.y + .015 && p.y > s.y - 1.6 * w / asp - .015) return a; continue; }
    if (s.r !== undefined) {
      if (Math.hypot(p.x - s.x, (p.y - s.y)) < s.r + .02) return a;
      if (a.type === 'faisceau' && p.y <= s.y && s.y > 0 && Math.abs(p.x - s.x) <= lerp(s.r * .28, s.r, Math.max(0, p.y / s.y)) + .02) return a;
    }
    else {
      const cx = (s.x + s.x2) / 2 + (a.cv ? a.cv.x : 0), cy = (s.y + s.y2) / 2 + (a.cv ? a.cv.y : 0), pt = k => ({ x: (1 - k) * (1 - k) * s.x + 2 * (1 - k) * k * cx + k * k * s.x2, y: (1 - k) * (1 - k) * s.y + 2 * (1 - k) * k * cy + k * k * s.y2 });
      let prev = pt(0);
      for (let i = 1; i <= 24; i++) {
        const q = pt(i / 24), dx = q.x - prev.x, dy = q.y - prev.y, l = dx * dx + dy * dy || 1e-9, k = Math.max(0, Math.min(1, ((p.x - prev.x) * dx + (p.y - prev.y) * dy) / l));
        if (Math.hypot(p.x - (prev.x + k * dx), p.y - (prev.y + k * dy)) < .025) return a; prev = q;
      }
    }
  }
  return null;
}

document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('[data-ann],#annbtn'); if (!t) return;
  const st = A();
  if (t.id === 'annbtn') { annSet(!st.on); return; }
  const [k, v] = t.dataset.ann.split(':'); const val = t.dataset.ann.slice(k.length + 1);
  if (k === 'tool') { st.tool = val; st.sel = null; st.pair = null; if (val !== 'joueur') st.follow = null; st.zpts = null; if (val === 'trainee') st.col = ANN_NOIR; else if (val === 'bandeau') st.col = ANN_CYAN; else if (st.col === ANN_NOIR) st.col = ANN_COLS[0]; if (st.colAuto && ANN_TOOLCOL[val]) st.col = ANN_TOOLCOL[val]; if (st.perspAuto !== false) st.persp = ANN_PD[val] || .6; } else if (k === 'col') { st.col = val; st.colAuto = false; if (st.sel) { annPush(); st.sel.col = val; annSave(); } }
  else if (k === 'anim') { st.anim = val; if (st.sel) { annPush(); st.sel.anim = val; annSave(); } }
  else if (k === 'dur') { st.dur = Number(val); if (st.sel) { annPush(); st.sel.t1 = st.sel.type === 'joueur' ? st.sel.kf[st.sel.kf.length - 1].t + st.dur : st.sel.t0 + st.dur; if (st.sel.follow) st.sel.cap = st.dur; annSave(); } }
  else if (k === 'step') { const v = V(); v.pause(); v.currentTime = Math.max(0, Math.min(v.duration || 1e9, v.currentTime + Number(val))); setTimeout(renderAnnTools, 60); return; }
  else if (k === 'newp') { st.follow = null; st.sel = null; }
  else if (k === 'delkf' && st.sel && st.sel.type === 'joueur' && st.sel.kf.length > 1) { annPush(); const t = V().currentTime; let bi = 0; st.sel.kf.forEach((q, i) => { if (Math.abs(q.t - t) < Math.abs(st.sel.kf[bi].t - t)) bi = i; }); st.sel.kf.splice(bi, 1); st.sel.t0 = Math.min(st.sel.t0, st.sel.kf[0].t); annSave(); }
  else if (k === 'frz') { const f = val === 'manual' ? 'manual' : Number(val); st.freeze = f; if (st.sel) { annPush(); st.sel.freeze = f; annFired.delete(st.sel.id); annSave(); } }
  else if (k === 'follow' && st.sel) { annPush(); annFollow(st.sel, val || null, V().currentTime); annSave(); }
  else if (k === 'cv0' && st.sel) { annPush(); delete st.sel.cv; annSave(); }
  else if (k === 'lo0' && st.sel) { annPush(); delete st.sel.lo; annSave(); }
  else if (k === 'undo') { annUndo(); return; }
  else if (k === 'dup' && st.sel) {
    annPush(); const o = st.sel, d = JSON.parse(JSON.stringify(o)); d.id = uid(); const len = Math.max(1, o.t1 - o.t0);
    d.a = JSON.parse(JSON.stringify(o.b || o.a)); delete d.b; d.t0 = o.t1; d.t1 = Math.min(d.t0 + len, V().duration || d.t0 + len);
    S.m.ann = annList().concat([d]); st.sel = d; annSave(); V().pause(); V().currentTime = d.t0; toast('Copie créée à l’instant suivant. Modifie-la (déplace, change l’outil ou la couleur).', 3500);
  }
  else if (k === 'off') { annSet(false); return; }
  else if (k === 'png') { annExportPNG(); return; }
  else if (k === 'pick') { const a = annList().find(x => x.id === val); if (a) { st.sel = a; V().pause(); V().currentTime = a.t0 + .02; } }
  else if (k === 'del' && st.sel) annDelete();
  else if (k === 'end' && st.sel) {
    annPush(); if (val === '1') { if (!st.sel.b) st.sel.b = JSON.parse(JSON.stringify(st.sel.a)); toast('Déplace le dessin à sa position de fin (la vidéo doit être plus loin dans le temps).', 3500); }
    else delete st.sel.b; annSave();
  }
  else if (k === 'preview') {
    const L = annList(), v = V(), t = v.currentTime || 0; let a = st.sel; if (!a) a = L.slice().sort((x, y) => Math.abs(x.t0 - t) - Math.abs(y.t0 - t))[0];
    if (!a) { toast('Aucun dessin à prévisualiser.', 2500); return; }
    annFired.clear(); annHold = null; annBank = null; annPrev = { end: a.t1 + .5 }; v.currentTime = Math.max(0, a.t0 - 1.2); v.play().catch(() => { annPrev = null; });
    toast('Aperçu : ça se joue comme en lecture. Touche Pause pour reprendre la main.', 3000);
  }
  else if (k === 'dl') { st.dl = Number(val); if (st.sel && st.sel.type !== 'joueur' && st.sel.type !== 'espace') { annPush(); if (st.dl) st.sel.dl = st.dl; else delete st.sel.dl; annSave(); } }
  else if (k === 'kc') { st.kc = val === '1'; if (st.sel && ANN_KC[st.sel.type]) { annPush(); if (st.kc) delete st.sel.kc; else st.sel.kc = 0; annSave(); } }
  else if (k === 'sz') { const f = Number(val); if (st.sel && st.sel.type !== 'joueur' && st.sel.type !== 'espace' && st.sel.type !== 'focus') { annPush(); annResize(st.sel, f); annSave(); } else st.sz = Math.max(.4, Math.min(3.5, (st.sz || 1) * f)); }
  else if (k === 'zclose') annZoneClose(st, V().currentTime);
  else if (k === 'zundo') { if (st.zpts) st.zpts.pop(); }
  else if (k === 'zcancel') st.zpts = null;
  else if (k === 'persp') { st.persp = Number(val); st.perspAuto = false; if (st.sel && ANN_FLOOR[st.sel.type]) { annPush(); st.sel.k = st.persp; annSave(); } }
  else if (k === 'label' && st.sel) annEditText(st.sel);
  renderAnnTools();
});

/* retouche d'un joueur existant : on déplace sa position clé la plus proche, ou on en crée une à cet instant */
function annPlayerGrab(st, h, p, t) {
  st.sel = h; st.follow = h.id; st.pair = null;
  const snap = JSON.stringify(annList());
  /* position clé la plus proche de l'instant (plus serré dans une zone suivie automatiquement, où les positions sont nombreuses) */
  const dense = h.trk && h.trk.r && h.trk.r.some(r => t >= r[0] - .1 && t <= r[1] + .1);
  let kf = null, bd = dense ? .06 : .25; h.kf.forEach(k => { const d = Math.abs(k.t - t); if (d < bd) { bd = d; kf = k; } });
  if (!kf && t >= h.kf[0].t - .06 && t <= Math.max(h.kf[h.kf.length - 1].t, h.t1) + .05) { const s = pjPos(h, t); kf = { t, x: s.x, y: s.y }; h.kf.push(kf); h.kf.sort((a, b) => a.t - b.t); }
  if (kf) annMove = { snap, a: h, kf, p0: p, o: { x: kf.x, y: kf.y } };
}
/* outils « Joueur » et « Espace » : renvoie vrai si le toucher a été traité */
function annPlayerTap(st, p, t) {
  const hit = annHitPlayer(p, t);
  if (st.tool === 'espace') {
    if (!hit) { st.pair = null; return false; }
    if (!st.pair || st.pair === hit.id) { st.pair = hit.id; toast('Touche maintenant le 2e joueur.', 2500); return true; }
    const P = annById(st.pair); st.pair = null; if (!P) return true;
    annPush(); let t0 = Math.max(P.t0, hit.t0), t1 = Math.min(P.t1, hit.t1); if (t1 - t0 < 1) { t0 = t; t1 = Math.min(t + st.dur, V().duration || t + st.dur); }
    const a = { id: uid(), sid: (annSeqAt(t) || {}).id || null, type: 'espace', p1: P.id, p2: hit.id, col: st.col, anim: st.anim === 'trace' ? 'clignote' : st.anim, t0, t1 };
    if (st.freeze) a.freeze = st.freeze; S.m.ann = annList().concat([a]); st.sel = a; annFired.add(a.id); annSave(); toast('Espace créé. Lance la lecture pour le voir bouger avec les joueurs.', 3500); return true;
  }
  if (hit) return false; /* retouche d'un joueur : gérée par le cas général */
  const snap = JSON.stringify(annList()), f = st.follow && annById(st.follow);
  if (f) {
    let kf = f.kf.find(k => Math.abs(k.t - t) < .12);
    if (kf) { kf.x = p.x; kf.y = p.y; } else { kf = { t, x: p.x, y: p.y }; f.kf.push(kf); f.kf.sort((a, b) => a.t - b.t); }
    f.t0 = Math.min(f.t0, f.kf[0].t); f.t1 = Math.max(f.t1, f.kf[f.kf.length - 1].t + st.dur); st.sel = f;
    annMove = { snap, a: f, kf, p0: p, o: { x: kf.x, y: kf.y } };
  } else {
    const sid = (annSeqAt(t) || {}).id || null, n = annList().filter(x => x.type === 'joueur' && x.sid === sid && x.col === st.col).length + 1;
    const a = { id: uid(), sid, type: 'joueur', col: st.col, anim: st.anim === 'trace' ? 'fixe' : st.anim, t0: t, t1: Math.min(t + st.dur, V().duration || t + st.dur), n: String(n), kf: [{ t, x: p.x, y: p.y }], freeze: 0 };
    S.m.ann = annList().concat([a]); st.sel = a; st.follow = a.id;
    annMove = { snap, a, kf: a.kf[0], p0: p, o: { x: p.x, y: p.y } };
  }
  return true;
}
/* bandeau : on touche la vidéo à l'endroit voulu, puis on tape le titre et (facultatif) le sous-titre */
function annAddBandeau(p, t) {
  const st = A(), sub = st.tool === 'soustitre';
  annTextDlg({ title: sub ? 'Nouveau sous-titre' : 'Nouveau bandeau', sub: !sub, text: '', subText: '', hint: sub ? 'Le texte se coupe tout seul en lignes.' : 'Ex. : La 3:3 sort sur le porteur', ok: 'Poser' }, (ti, su) => {
    if (!ti) return;
    annPush(); const a = { id: uid(), sid: (annSeqAt(t) || {}).id || null, type: sub ? 'soustitre' : 'bandeau', col: st.col, anim: 'fixe', t0: t, t1: Math.min(t + Math.max(st.dur, 4), V().duration || t + 4), label: ti, a: { x: p.x, y: p.y }, freeze: 0 };
    if (!sub) a.sub = su || ''; if (st.dl) a.dl = st.dl; if (st.sz && st.sz !== 1) a.sz = st.sz;
    const jn = annJoin(a); S.m.ann = annList().concat([a]); st.sel = a; annFired.add(a.id); annSave(); renderAnnTools(); toast((sub ? 'Sous-titre posé' : 'Bandeau posé') + (jn ? ' : il fait partie de l’arrêt sur image de ce moment (il disparaît avec lui). Change « Arrêt sur image » pour modifier.' : '. Glisse-le pour le déplacer ; double-touche-le pour changer le texte.'), jn ? 6000 : 4000);
  });
}
/* fenêtre de saisie du texte (création et modification) : remplace les petites fenêtres du navigateur, peu fiables sur tablette */
let annTxtCb = null;
function annTextDlg(o, cb) {
  annTxtCb = cb;
  openDlg(`<h2>${esc(o.title)}</h2>
    <div class="list-row" style="flex-direction:column;align-items:stretch;gap:4px"><label for="at-t">${o.sub ? 'Titre' : 'Texte'}</label><textarea id="at-t" rows="${o.sub ? 2 : 3}" style="min-height:70px;padding:8px 10px;width:100%" autocapitalize="sentences" placeholder="Texte affiché sur la vidéo">${esc(o.text || '')}</textarea></div>
    ${o.sub ? `<div class="list-row" style="flex-direction:column;align-items:stretch;gap:4px"><label for="at-s">Sous-titre <span class="muted">(facultatif, en couleur)</span></label><input id="at-s" type="text" value="${esc(o.subText || '')}"></div>` : ''}
    ${o.hint ? `<p class="hint">${esc(o.hint)}</p>` : ''}
    <div class="btnrow"><button class="btn primary" type="button" data-at="ok">${esc(o.ok || 'Enregistrer')}</button><button class="btn" type="button" data-at="no">Annuler</button></div>`);
  setTimeout(() => { const i = document.getElementById('at-t'); if (i) { i.focus(); i.select(); } }, 60);
}
function annEditText(a) {
  const isB = a.type === 'bandeau', isS = a.type === 'soustitre';
  annTextDlg({ title: isB ? 'Modifier le bandeau' : isS ? 'Modifier le sous-titre' : 'Texte du dessin', sub: isB, text: a.label || '', subText: a.sub || '', hint: isB || isS ? '' : 'Laisse vide pour ne plus afficher de texte.', ok: 'Enregistrer' }, (ti, su) => {
    if (isB || isS) { if (!ti) { toast('Le texte ne peut pas être vide. Pour l’enlever, supprime le dessin.', 3500); return false; } }
    annPush(); a.label = ti; if (isB) a.sub = su || ''; annSave(); renderAnnTools();
  });
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-at]'); if (!b) return;
  const cb = annTxtCb; if (b.dataset.at === 'no' || !cb) { annTxtCb = null; closeDlg(); return; }
  const ti = (document.getElementById('at-t') || {}).value || '', su = (document.getElementById('at-s') || {}).value || '';
  const r = cb(ti.replace(/\s*\n\s*/g, ' ').trim(), su.trim()); if (r !== false) { annTxtCb = null; closeDlg(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && e.target && e.target.id === 'at-t') { e.preventDefault(); const b = document.querySelector('[data-at="ok"]'); if (b) b.click(); } });
/* zone : on pose 3 à 6 coins au sol ; le 1er (bleu) ou « Fermer » termine */
function annZoneTap(st, p, t, R) {
  const z = st.zpts, asp = R.h / R.w;
  if (z.length >= 3 && Math.hypot(p.x - z[0].x, (p.y - z[0].y) * asp) < .04) { annZoneClose(st, t); return; }
  z.push({ x: p.x, y: p.y }); if (z.length >= 6) annZoneClose(st, t);
}
function annZoneClose(st, t) {
  const z = st.zpts; if (!z || z.length < 3) { toast('Il faut au moins 3 coins.', 2500); return; }
  const cx = z.reduce((q, c) => q + c.x, 0) / z.length, cy = z.reduce((q, c) => q + c.y, 0) / z.length;
  annPush(); const a = { id: uid(), sid: (annSeqAt(t) || {}).id || null, type: 'zone', col: st.col, anim: st.anim === 'tourne' ? 'fixe' : st.anim, t0: t, t1: Math.min(t + st.dur, V().duration || t + st.dur), a: { x: cx, y: cy }, pts: z.map(c => [c.x - cx, c.y - cy]) };
  if (st.freeze) a.freeze = st.freeze; if (st.dl) a.dl = st.dl; if (!st.kc) a.kc = 0;
  annJoin(a); st.zpts = null; S.m.ann = annList().concat([a]); st.sel = a; annFired.add(a.id); annSave(); renderAnnTools();
}
/* fond noir et blanc : un « dessin » sans forme, qui grise la vidéo tant qu'il est affiché */
function annAddFocus(t) {
  const st = A(); annPush(); const a = { id: uid(), sid: (annSeqAt(t) || {}).id || null, type: 'focus', col: '#808080', anim: 'fixe', t0: t, t1: Math.min(t + Math.max(st.dur, 4), V().duration || t + 4), a: { x: .5, y: .5 } };
  if (st.freeze) a.freeze = st.freeze; if (st.dl) a.dl = st.dl;
  S.m.ann = annList().concat([a]); st.sel = a; annFired.add(a.id); annSave(); renderAnnTools(); toast('Fond noir et blanc posé. Il faut maintenant poser un Projecteur, un Pilier, une Zone ou un Cercle : leur intérieur garde sa couleur.', 5000);
}
function annInit() {
  const cv = document.getElementById('annc'); if (!cv) return;
  cv.addEventListener('pointerdown', e => {
    const st = A(); if (!st.on || S.tracking) return; e.preventDefault(); cv.setPointerCapture(e.pointerId);
    const p = annNorm(cv, e), v = V(), t = v.currentTime;
    if (typeof svLostDown === 'function' && svLostDown(p)) return;
    if (st.tool === 'joueur' || st.tool === 'espace') { if (annPlayerTap(st, p, t)) { renderAnnTools(); return; } }
    if (st.tool === 'zone' && st.zpts && st.zpts.length) { annZoneTap(st, p, t, annRect(cv)); renderAnnTools(); return; }
    const sl = st.sel;
    if (sl && annCurved(sl) && t >= sl.t0 && t <= sl.t1) {
      const hp = annCurveHandle(sl, t, annRect(cv)), rc = cv.getBoundingClientRect();
      if (Math.hypot(annPos(cv, e).x - hp.x, annPos(cv, e).y - hp.y) < 22) { annMove = { snap: JSON.stringify(annList()), a: sl, curve: true }; return; }
    }
    if (sl && ANN_SZ_H[sl.type] && t >= sl.t0 && t <= sl.t1) {
      const R0 = annRect(cv), hz = annSizeHandle(sl, annShown(sl, t), R0), rc = cv.getBoundingClientRect();
      if (hz && Math.hypot(annPos(cv, e).x - hz.x, annPos(cv, e).y - hz.y) < 24) { annMove = { snap: JSON.stringify(annList()), a: sl, size: { cx: hz.cx, cy: hz.cy, d0: Math.max(8, Math.hypot(hz.x - hz.cx, hz.y - hz.cy)), a0: JSON.parse(JSON.stringify(sl.a)), b0: sl.b ? JSON.parse(JSON.stringify(sl.b)) : null, pts0: sl.pts ? JSON.parse(JSON.stringify(sl.pts)) : null } }; return; }
    }
    const lh = annLabelHit(e.clientX, e.clientY);
    if (lh && (lh.type === 'bandeau' || lh.type === 'soustitre')) { const nw = Date.now(); if (annLastTap && annLastTap.id === lh.id && nw - annLastTap.t < 450) { annLastTap = null; st.sel = lh; renderAnnTools(); annEditText(lh); return; } annLastTap = { id: lh.id, t: nw }; st.sel = lh; annMove = { snap: JSON.stringify(annList()), a: lh, p0: p, o: JSON.parse(JSON.stringify(lh.a)), toEnd: false }; renderAnnTools(); return; }
    if (lh) { st.sel = lh; annMove = { snap: JSON.stringify(annList()), a: lh, label: true, p0: p, o: Object.assign({ x: 0, y: 0 }, lh.lo) }; renderAnnTools(); return; }
    const h = annHit(p, t);
    if (h && h.type === 'joueur') { annPlayerGrab(st, h, p, t); renderAnnTools(); return; }
    if (h && h.type === 'espace') { st.sel = h; renderAnnTools(); return; }
    if (h) { st.sel = h; const geo = annGeo(h, t); annMove = { snap: JSON.stringify(annList()), a: h, p0: p, o: JSON.parse(JSON.stringify(h.b && t > (h.t0 + h.t1) / 2 ? h.b : h.a)), toEnd: !!(h.b && t > (h.t0 + h.t1) / 2) }; renderAnnTools(); return; }
    st.sel = null; const r = annPos(cv, e);
    if (st.tool === 'bandeau' || st.tool === 'soustitre') { annAddBandeau(p, t); return; }
    if (st.tool === 'zone') { st.zpts = [{ x: p.x, y: p.y }]; renderAnnTools(); return; }
    if (st.tool === 'focus') { annAddFocus(t); return; }
    if (st.tool === 'joueur' || st.tool === 'espace') { renderAnnTools(); return; }
    annDrag = { x0: r.x, y0: r.y, x: r.x, y: r.y, p0: p }; renderAnnTools();
  });
  cv.addEventListener('pointermove', e => {
    if (typeof svTap !== 'undefined' && svTap) { svLostMove(annNorm(cv, e)); return; }
    if (annMove && annMove.curve) {
      const p = annNorm(cv, e), m = annMove, s = annShown(m.a, V().currentTime), cvx = 2 * (p.x - (s.x + s.x2) / 2), cvy = 2 * (p.y - (s.y + s.y2) / 2);
      if (Math.hypot(cvx, cvy) < .014) delete m.a.cv; else m.a.cv = { x: cvx, y: cvy };
      return;
    }
    if (annMove && annMove.size) {
      const m = annMove, z = m.size, rc = cv.getBoundingClientRect(), f = Math.max(.15, Math.min(8, Math.hypot(annPos(cv, e).x - z.cx, annPos(cv, e).y - z.cy) / z.d0)), a = m.a;
      if (ANN_RT[a.type]) { const lo = ANN_RMIN[a.type] || .015; a.a.r = Math.max(lo, Math.min(.5, z.a0.r * f)); if (a.b && z.b0 && z.b0.r !== undefined) a.b.r = Math.max(lo, Math.min(.5, z.b0.r * f)); }
      else if (a.type === 'zone' && z.pts0) a.pts = z.pts0.map(q => [q[0] * f, q[1] * f]);
      return;
    }
    if (annMove && annMove.label) { const p = annNorm(cv, e), m = annMove; m.a.lo = { x: m.o.x + p.x - m.p0.x, y: m.o.y + p.y - m.p0.y }; return; }
    if (annMove && annMove.kf) { const p = annNorm(cv, e), m = annMove; m.kf.x = m.o.x + p.x - m.p0.x; m.kf.y = m.o.y + p.y - m.p0.y; return; }
    if (annMove) { const p = annNorm(cv, e), m = annMove, tgt = m.toEnd ? m.a.b : m.a.a, dx = p.x - m.p0.x, dy = p.y - m.p0.y; tgt.x = m.o.x + dx; tgt.y = m.o.y + dy; if (tgt.x2 !== undefined) { tgt.x2 = m.o.x2 + dx; tgt.y2 = m.o.y2 + dy; } return; }
    if (annDrag) { const r = annPos(cv, e); annDrag.x = r.x; annDrag.y = r.y; }
  });
  const up = e => {
    if (typeof svTap !== 'undefined' && svTap) { svLostUp(); return; }
    if (annMove) { const m = annMove; annMove = null; if (JSON.stringify(annList()) !== m.snap) { A().undo.push(m.snap); if (A().undo.length > 30) A().undo.shift(); annSave(); } renderAnnTools(); return; }
    if (!annDrag) return; const d = annDrag; annDrag = null; const st = A(), p = annNorm(cv, e), R = annRect(cv), t = V().currentTime;
    const len = Math.hypot(p.x - d.p0.x, (p.y - d.p0.y) * R.h / R.w);
    const a = { id: uid(), sid: (annSeqAt(t) || {}).id || null, type: st.tool, col: st.col, anim: st.anim, t0: t, t1: Math.min(t + st.dur, V().duration || t + st.dur) };
    if (ANN_RT[st.tool]) a.a = { x: d.p0.x, y: d.p0.y, r: Math.max(ANN_RMIN[st.tool] || .03, Math.hypot(p.x - d.p0.x, (p.y - d.p0.y) * R.h / R.w)) };
    else { if (len < .02) { renderAnnTools(); return; } a.a = { x: d.p0.x, y: d.p0.y, x2: p.x, y2: p.y }; }
    if (ANN_FLOOR[a.type]) a.k = st.persp;
    if (!ANN_RT[a.type] && st.sz && st.sz !== 1) a.sz = st.sz;
    if (st.dl) a.dl = st.dl; if (!st.kc && ANN_KC[a.type]) a.kc = 0;
    const nf = annNearAnchor({ x: a.a.x, y: a.a.y }, t); if (nf) { a.follow = nf.id; a.fo = Object.assign({}, annAnchor(nf, t)); }
    annPush(); if (st.freeze) a.freeze = st.freeze; annJoin(a); S.m.ann = annList().concat([a]); st.sel = a; annFired.add(a.id); annSave(); renderAnnTools();
    if (nf) toast('🔗 Ce dessin suit ' + annName(nf) + '. Ligne « Suit » pour changer ou arrêter.', 4000);
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', () => { annMove = null; annDrag = null; if (typeof svTap !== 'undefined') svTap = null; });
  const box = document.getElementById('anntools');
  box.addEventListener('pointerdown', e => {
    if (e.target.closest('.fr-x')) return;
    const bar = e.target.closest('.fr-bar'), fr = document.getElementById('annfr');
    if (!fr) return;
    const rowEl = fr.querySelector('.fr-row'), W = rowEl ? rowEl.clientWidth : 1, ra = Number(fr.dataset.a), rb = Number(fr.dataset.b);
    /* tête de lecture : on la saisit (ou on touche une zone vide de la frise) et on la fait glisser pour parcourir la séquence */
    if (e.target.closest('.fr-ph') || (!bar && e.target.closest('.fr-row'))) { e.preventDefault(); annScrub = { el: rowEl || fr, ra, rb }; annScrubTo(e.clientX); return; }
    if (!bar) return;
    const a = annList().find(x => x.id === bar.dataset.id); if (!a) return; e.preventDefault();
    const h = e.target.dataset && e.target.dataset.h;
    annFr = { a, bar, h: h || 'm', x0: e.clientX, t0: a.t0, t1: a.t1, kf0: a.kf ? JSON.parse(JSON.stringify(a.kf)) : null, trk0: a.trk ? JSON.parse(JSON.stringify(a.trk)) : null, W, ra, rb, span: rb - ra, snap: JSON.stringify(annList()), moved: false };
  });
  document.addEventListener('pointermove', e => {
    if (annScrub) { annScrubTo(e.clientX); return; }
    if (!annFr) return; const f = annFr, dt = (e.clientX - f.x0) / f.W * f.span; if (Math.abs(e.clientX - f.x0) > 3) f.moved = true; if (!f.moved) return;
    const dur = V().duration || f.rb;
    if (f.h === 'm') { const len = f.t1 - f.t0; f.a.t0 = Math.max(0, Math.min(dur - len, f.t0 + dt)); f.a.t1 = f.a.t0 + len; if (f.kf0) f.a.kf = f.kf0.map(k => ({ t: k.t + (f.a.t0 - f.t0), x: k.x, y: k.y })); if (f.trk0) { const sh = f.a.t0 - f.t0; f.a.trk = { r: f.trk0.r.map(r => [r[0] + sh, r[1] + sh]), fx: f.trk0.fx.map(x => x + sh) }; } }
    else if (f.h === 'l') f.a.t0 = Math.max(0, Math.min(f.t1 - .5, f.t0 + dt));
    else f.a.t1 = Math.min(dur, Math.max(f.t0 + .5, f.t1 + dt));
    const pc = x => ((x - f.ra) / f.span * 100); f.bar.style.left = pc(f.a.t0) + '%'; f.bar.style.width = Math.max(1.5, pc(f.a.t1) - pc(f.a.t0)) + '%';
  });
  const frUp = () => {
    if (!annFr) return; const f = annFr; annFr = null; const st = A();
    if (f.moved) { if (JSON.stringify(annList()) !== f.snap) { st.undo.push(f.snap); annFired.delete(f.a.id); annSave(); } }
    else { st.sel = f.a; V().pause(); V().currentTime = f.a.t0 + .02; }
    renderAnnTools();
  };
  document.addEventListener('pointerup', () => { annScrub = null; }); document.addEventListener('pointercancel', () => { annScrub = null; });
  document.addEventListener('pointerup', frUp); document.addEventListener('pointercancel', frUp);
  requestAnimationFrame(annFrame);
}
document.addEventListener('DOMContentLoaded', annInit);
document.addEventListener('DOMContentLoaded', () => V().addEventListener('seeking', () => { if (annHold && Math.abs(V().currentTime - annHold.vt) > .15) annHold = null; })); /* l'utilisateur se déplace : l'arrêt sur image est terminé */
document.addEventListener('DOMContentLoaded', () => V().addEventListener('pause', () => { if (annPrev && !annHold) annPrev = null; })); /* l'utilisateur met en pause : fin de l'aperçu */
document.addEventListener('keydown', e => {
  if (!(S.ann && S.ann.on)) return;
  if (e.key === 'Escape') annSet(false);
  else if ((e.key === 'Delete' || e.key === 'Backspace') && S.ann.sel && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) { e.preventDefault(); annDelete(); }
  else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); annUndo(); }
});
