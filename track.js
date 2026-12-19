'use strict';
/* Suivi visuel de joueurs — noyau pur (sans DOM), testable seul.
   Principe : on mémorise un petit carré de l'image autour du joueur, puis on le retrouve image après image
   (corrélation normalisée sur les 3 couleurs, poids plus forts au centre, recherche autour de la position prévue).
   Deux étages : recherche grossière (image réduite de moitié) puis affinage précis (+ sous-pixel). */
const TRK = (() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /* image RGBA -> 3 plans de nombres */
  const planar = (rgba, w, h) => {
    const n = w * h, P = { w, h, c: [new Float32Array(n), new Float32Array(n), new Float32Array(n)] };
    for (let i = 0, j = 0; i < n; i++, j += 4) { P.c[0][i] = rgba[j]; P.c[1][i] = rgba[j + 1]; P.c[2][i] = rgba[j + 2]; }
    return P;
  };
  const half = P => {
    const w = P.w >> 1, h = P.h >> 1, Q = { w, h, c: [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)] };
    for (let k = 0; k < 3; k++) {
      const a = P.c[k], b = Q.c[k], pw = P.w;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = 2 * y * pw + 2 * x; b[y * w + x] = (a[o] + a[o + 1] + a[o + pw] + a[o + pw + 1]) * .25; }
    }
    return Q;
  };
  /* une image prête à être cherchée (échelle 1 et ½) */
  function frame(rgba, w, h) { const P0 = planar(rgba, w, h); return { w, h, P0, P1: half(P0) }; }

  /* carré s×s autour du point (cx,cy), bords répétés ; 3 plans à la suite */
  function patch(P, cx, cy, s) {
    const out = new Float32Array(3 * s * s), x0 = Math.round(cx - s / 2), y0 = Math.round(cy - s / 2), n = s * s;
    for (let k = 0; k < 3; k++) { const a = P.c[k]; for (let j = 0; j < s; j++) { const yy = clamp(y0 + j, 0, P.h - 1) * P.w; for (let i = 0; i < s; i++) out[k * n + j * s + i] = a[yy + clamp(x0 + i, 0, P.w - 1)]; } }
    return out;
  }
  const down = (raw, s) => {
    const t = s >> 1, out = new Float32Array(3 * t * t), n = s * s, m = t * t;
    for (let k = 0; k < 3; k++) for (let j = 0; j < t; j++) for (let i = 0; i < t; i++) { const o = k * n + 2 * j * s + 2 * i; out[k * m + j * t + i] = (raw[o] + raw[o + 1] + raw[o + s] + raw[o + s + 1]) * .25; }
    return out;
  };
  let WSX = .2, WSY = .32;
  const wcache = {};
  const weights = s => {
    if (wcache[s]) return wcache[s];
    /* un joueur debout est plus haut que large : on pèse surtout une bande verticale au centre (moins de sol, plus de joueur) */
    const W = new Float32Array(s * s), sx = s * WSX, sy = s * WSY, c = (s - 1) / 2;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) W[j * s + i] = Math.exp(-((i - c) * (i - c) / (2 * sx * sx) + (j - c) * (j - c) / (2 * sy * sy)));
    return (wcache[s] = W);
  };
  /* modèle : plans centrés (moyenne pondérée nulle) + énergie */
  function mkTpl(raw, s) {
    const W = weights(s), n = s * s; let sw = 0; for (let i = 0; i < n; i++) sw += W[i];
    const T = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]; let e = 0;
    for (let k = 0; k < 3; k++) {
      let m = 0; for (let i = 0; i < n; i++) m += W[i] * raw[k * n + i]; m /= sw;
      for (let i = 0; i < n; i++) { const v = raw[k * n + i] - m; T[k][i] = v; e += W[i] * v * v; }
    }
    return { s, W, sw, T, sT: Math.sqrt(e) + 1e-6 };
  }
  /* corrélation normalisée du modèle posé avec son coin haut-gauche en (x,y) */
  function ncc(P, t, x, y) {
    const s = t.s, W = t.W, Tr = t.T[0], Tg = t.T[1], Tb = t.T[2], Pr = P.c[0], Pg = P.c[1], Pb = P.c[2], pw = P.w;
    let cr = 0, cg = 0, cb = 0, sr = 0, sg = 0, sb = 0, qr = 0, qg = 0, qb = 0;
    for (let j = 0; j < s; j++) {
      let o = (y + j) * pw + x, k = j * s;
      for (let i = 0; i < s; i++, o++, k++) {
        const w = W[k], vr = Pr[o], vg = Pg[o], vb = Pb[o], wr = w * vr, wg = w * vg, wb = w * vb;
        cr += Tr[k] * wr; cg += Tg[k] * wg; cb += Tb[k] * wb; sr += wr; sg += wg; sb += wb; qr += wr * vr; qg += wg * vg; qb += wb * vb;
      }
    }
    const sw = t.sw, v = (qr - sr * sr / sw) + (qg - sg * sg / sw) + (qb - sb * sb / sw);
    return (cr + cg + cb) / (t.sT * Math.sqrt(Math.max(v, 1e-6)));
  }
  function scan(P, t, xa, xb, ya, yb) {
    const nx = xb - xa + 1, ny = yb - ya + 1, map = new Float32Array(nx * ny);
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) map[(y - ya) * nx + (x - xa)] = ncc(P, t, x, y);
    return { map, nx, ny, xa, ya };
  }
  const bestOf = m => { let b = -2, bi = 0; for (let i = 0; i < m.map.length; i++) if (m.map[i] > b) { b = m.map[i]; bi = i; } return { v: b, x: m.xa + bi % m.nx, y: m.ya + (bi / m.nx | 0) }; };

  /* signature de couleur : couleur moyenne (pondérée vers le centre) de 3 bandes du carré — haut, milieu, bas (maillot, short…).
     La corrélation ci-dessus ignore la couleur « absolue » (elle compare des contrastes) : cette signature la rend visible */
  function sig(raw, s) {
    const W = weights(s), n = s * s, out = new Float32Array(9), sw = [0, 0, 0];
    for (let j = 0; j < s; j++) { const b = Math.min(2, (j * 3 / s) | 0); for (let i = 0; i < s; i++) { const w = W[j * s + i]; sw[b] += w; for (let k = 0; k < 3; k++) out[b * 3 + k] += w * raw[k * n + j * s + i]; } }
    for (let b = 0; b < 3; b++) for (let k = 0; k < 3; k++) out[b * 3 + k] /= (sw[b] || 1);
    return out;
  }
  const sigDist = (a, b) => { let d = 0; for (let i = 0; i < 9; i++) d += Math.abs(a[i] - b[i]); return d / 9 / 255; };
  function build(tr, F, raw0, fresh) {
    tr.raw0 = raw0; tr.tpl0 = mkTpl(raw0, tr.s); tr.tpl1 = mkTpl(down(raw0, tr.s), tr.s >> 1); tr.sig = sig(raw0, tr.s);
    if (fresh) { tr.rawOrig = Float32Array.from(raw0); tr.tplOrig = tr.tpl0; } /* modèle de départ, jamais modifié : sert à repérer un changement de joueur */
  }
  /* démarre le suivi d'un joueur : (x,y) en pixels de l'image de travail, size = côté du carré (pair) */
  function start(F, x, y, size, t) {
    const s = Math.max(8, (Math.round(size) >> 1) << 1), tr = { x, y, vx: 0, vy: 0, s, t: t == null ? 0 : t, score: 1, hist: [{ t: t == null ? 0 : t, x, y }] };
    build(tr, F, patch(F.P0, x, y, s), true); return tr;
  }
  /* on a corrigé la position : on mémorise de nouveau le joueur à cet endroit */
  function retarget(tr, F, x, y, t) { tr.x = x; tr.y = y; tr.vx = 0; tr.vy = 0; if (t != null) tr.t = t; tr.hist = [{ t: tr.t, x, y }]; build(tr, F, patch(F.P0, x, y, tr.s), true); }

  /* image suivante. o = { thr (0..1), amb (écart mini avec le 2e candidat), jump (× taille du carré) }
     renvoie { ok, x, y, score, second, reason: 'low'|'amb'|'edge' } — x,y = ce que l'outil croit même en cas d'échec */
  function track(tr, F, t, o) {
    const s = tr.s, s1 = s >> 1, dt = clamp(t - tr.t, 0, .3), lim = s * .6;
    let px = tr.x + clamp(tr.vx * dt, -lim, lim), py = tr.y + clamp(tr.vy * dt, -lim, lim);
    /* rayon de recherche = saut maximal autorisé (en côtés de carré) ; plus large si des images ont été sautées */
    const R = Math.max(Math.round(s * .4), Math.round(s * (o.jump || .7) * clamp(dt * 30, 1, 3))), R1 = Math.ceil(R / 2);
    const c1x = Math.round(px / 2 - s1 / 2), c1y = Math.round(py / 2 - s1 / 2), P1 = F.P1, P0 = F.P0;
    const xa = clamp(c1x - R1, 0, P1.w - s1), xb = clamp(c1x + R1, 0, P1.w - s1), ya = clamp(c1y - R1, 0, P1.h - s1), yb = clamp(c1y + R1, 0, P1.h - s1);
    if (xa > xb || ya > yb) return { ok: false, x: tr.x, y: tr.y, score: 0, second: 0, reason: 'edge' };
    const m1 = scan(P1, tr.tpl1, xa, xb, ya, yb), raw1 = Float32Array.from(m1.map);
    /* à ressemblance égale, on préfère le candidat le plus proche de la position prévue (le joueur ne saute pas) */
    const pcx = px / 2 - s1 / 2, pcy = py / 2 - s1 / 2, R1s = Math.max(R1, 1);
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) { const dx = x - pcx, dy = y - pcy; m1.map[(y - ya) * m1.nx + (x - xa)] -= (o.prior == null ? .6 : o.prior) * (dx * dx + dy * dy) / (R1s * R1s); }
    const b1 = bestOf(m1);
    /* 2e candidat : meilleur score éloigné du premier (autre joueur qui lui ressemble) */
    /* (on ignore les décalages verticaux : le haut et le bas du même joueur se ressemblent ; un autre joueur est à côté) */
    /* l'ambiguïté se juge sur les ressemblances brutes (la préférence de proximité ne doit pas la cacher) */
    let second = -1, sx = 0, sy = 0; const sep = s1 * .6, rawBest = raw1[(b1.y - ya) * m1.nx + (b1.x - xa)];
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) { if (Math.abs(x - b1.x) < sep) continue; const v = raw1[(y - ya) * m1.nx + (x - xa)]; if (v > second) { second = v; sx = x; sy = y; } }
    /* affinage à l'échelle 1 autour du meilleur point grossier */
    const fx = b1.x * 2, fy = b1.y * 2, xa0 = clamp(fx - 2, 0, P0.w - s), xb0 = clamp(fx + 2, 0, P0.w - s), ya0 = clamp(fy - 2, 0, P0.h - s), yb0 = clamp(fy + 2, 0, P0.h - s);
    const m0 = scan(P0, tr.tpl0, xa0, xb0, ya0, yb0), b0 = bestOf(m0);
    let dx = 0, dy = 0;
    const g = (x, y) => (x < xa0 || x > xb0 || y < ya0 || y > yb0) ? null : m0.map[(y - ya0) * m0.nx + (x - xa0)];
    const l = g(b0.x - 1, b0.y), r = g(b0.x + 1, b0.y), u = g(b0.x, b0.y - 1), d = g(b0.x, b0.y + 1);
    if (l !== null && r !== null) { const q = l - 2 * b0.v + r; if (q < -1e-6) dx = clamp(.5 * (l - r) / q, -.5, .5); }
    if (u !== null && d !== null) { const q = u - 2 * b0.v + d; if (q < -1e-6) dy = clamp(.5 * (u - d) / q, -.5, .5); }
    const cx = b0.x + dx + s / 2, cy = b0.y + dy + s / 2, score = b0.v;
    const orig = o.orig ? ncc(P0, tr.tplOrig, b0.x, b0.y) : 1;
    /* doute possible (à l'échelle réduite un autre endroit ressemble autant) : on vérifie à pleine résolution, où un vrai sosie (même maillot) reste proche du joueur
       alors qu'une simple tache du sol ou un bout du décor retombe nettement plus bas */
    let ambV = rawBest - second, secondV = second;
    if (second > o.thr && ambV < o.amb && score >= o.thr) {
      const gx = sx * 2, gy = sy * 2, m2 = scan(P0, tr.tpl0, clamp(gx - 2, 0, P0.w - s), clamp(gx + 2, 0, P0.w - s), clamp(gy - 2, 0, P0.h - s), clamp(gy + 2, 0, P0.h - s));
      secondV = bestOf(m2).v; ambV = score - secondV;
    }
    const res = { ok: true, x: cx, y: cy, score, orig, second: secondV, amb: ambV, reason: '', sec: second > -1 ? { x: sx * 2 + s / 2, y: sy * 2 + s / 2 } : null };
    if (score < o.thr) { res.ok = false; res.reason = 'low'; }
    else if (orig < (o.orig || 0)) { res.ok = false; res.reason = 'id'; }
    else if (secondV > o.thr && ambV < o.amb) { res.ok = false; res.reason = 'amb'; }
    else if (cx < s / 2 || cy < s / 2 || cx > P0.w - s / 2 || cy > P0.h - s / 2) { res.ok = false; res.reason = 'edge'; }
    if (!res.ok) return res;
    /* succès : vitesse (lissée) et mise à jour lente du modèle quand tout est net */
    if (dt > 0) { const k = .45; tr.vx = (1 - k) * tr.vx + k * (cx - tr.x) / dt; tr.vy = (1 - k) * tr.vy + k * (cy - tr.y) / dt; }
    tr.x = cx; tr.y = cy; tr.t = t; tr.score = score; (tr.hist = tr.hist || []).push({ t, x: cx, y: cy, sc: score }); if (tr.hist.length > 40) tr.hist.shift();
    if ((o.alpha == null ? .1 : o.alpha) > 0 && score >= .8 && rawBest - second > o.amb * 1.5) {
      const nw = patch(P0, cx, cy, s), n = 3 * s * s, a = o.alpha == null ? .1 : o.alpha, raw = tr.raw0;
      for (let i = 0; i < n; i++) raw[i] = (1 - a) * raw[i] + a * nw[i];
      build(tr, F, raw);
    }
    return res;
  }
  /* réglage « tolérance » 1 (très strict) à 5 (très souple) */
  const TOL = { 1: { thr: .75, amb: .12, jump: .45, mg: .9 }, 2: { thr: .68, amb: .09, jump: .55, mg: .75 }, 3: { thr: .6, amb: .07, jump: .7, mg: .6 }, 4: { thr: .52, amb: .05, jump: .9, mg: .45 }, 5: { thr: .45, amb: .03, jump: 1.2, mg: .3 } };
  /* ---------- croisements ----------
     Quand deux joueurs se rejoignent, l'image ne permet plus de les distinguer : au lieu de s'arrêter, le joueur « traverse » (on prolonge sa trajectoire
     en ligne droite, sans rien enregistrer). Dès que les deux se séparent, on regarde les blobs qui apparaissent et on décide qui est qui avec
     3 indices : la couleur du maillot (signature), la ressemblance de la silhouette, et la trajectoire (direction et vitesse d'avant le croisement).
     On n'accepte que si la meilleure attribution bat nettement la suivante, sinon on continue à attendre, puis on s'arrête (comme avant). */
  const hyp = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  /* position et vitesse d'avant le contact : droite ajustée sur les positions sûres (on écarte les ~0,15 s juste avant l'arrêt, déjà gênées par l'autre joueur) */
  function lineFit(tr, tFail) {
    const h = (tr.hist || []).filter(p => p.t <= tFail - .15 && p.t >= tFail - 1.1);
    if (h.length < 4) return { px: tr.x, py: tr.y, vx: tr.vx, vy: tr.vy, tref: tr.t };
    let st = 0, sx = 0, sy = 0; h.forEach(p => { st += p.t; sx += p.x; sy += p.y; }); const n = h.length, mt = st / n, mx = sx / n, my = sy / n;
    let cxt = 0, cyt = 0, vt = 0; h.forEach(p => { cxt += (p.t - mt) * (p.x - mx); cyt += (p.t - mt) * (p.y - my); vt += (p.t - mt) * (p.t - mt); });
    let vx = vt > 1e-6 ? cxt / vt : 0, vy = vt > 1e-6 ? cyt / vt : 0; const cap = tr.s * 10, sp = Math.hypot(vx, vy); if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
    return { px: mx, py: my, vx, vy, tref: mt };
  }
  const predAt = (c, t) => ({ x: c.px + c.vx * (t - c.tref), y: c.py + c.vy * (t - c.tref) });
  /* meilleur point plein-résolution autour de (x,y) (centre) : ressemblance + écart de couleur avec le joueur mémorisé */
  function evalAt(tr, F, x, y) {
    const s = tr.s, P0 = F.P0, xa = clamp(Math.round(x - s / 2), 0, P0.w - s), ya = clamp(Math.round(y - s / 2), 0, P0.h - s);
    let best = -2, bx = xa, by = ya;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = clamp(xa + dx, 0, P0.w - s), yy = clamp(ya + dy, 0, P0.h - s), v = ncc(P0, tr.tpl0, xx, yy); if (v > best) { best = v; bx = xx; by = yy; } }
    return { v: best, x: bx + s / 2, y: by + s / 2, dcol: sigDist(sig(patch(P0, bx + s / 2, by + s / 2, s), s), tr.sig) };
  }
  /* « blobs » qui ressemblent au joueur autour de (cx,cy) : maxima locaux de la corrélation à demi-résolution, repris à pleine résolution */
  function cands(tr, F, cx, cy, Rpx, o, K) {
    const s = tr.s, s1 = s >> 1, P1 = F.P1, P0 = F.P0, R1 = Math.ceil(Rpx / 2), c1x = Math.round(cx / 2 - s1 / 2), c1y = Math.round(cy / 2 - s1 / 2);
    const xa = clamp(c1x - R1, 0, P1.w - s1), xb = clamp(c1x + R1, 0, P1.w - s1), ya = clamp(c1y - R1, 0, P1.h - s1), yb = clamp(c1y + R1, 0, P1.h - s1);
    if (xa > xb || ya > yb) return [];
    const m = scan(P1, tr.tpl1, xa, xb, ya, yb), nx = m.nx, ny = m.ny, mp = m.map, pk = [], lim = (o.thr || .6) * .7;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const v = mp[y * nx + x]; if (v < lim) continue; let top = true;
      for (let dy = -1; dy <= 1 && top; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= nx || yy >= ny) continue; if (mp[yy * nx + xx] > v) { top = false; break; } }
      if (top) pk.push({ x: (m.xa + x) * 2 + s / 2, y: (m.ya + y) * 2 + s / 2, v });
    }
    pk.sort((a, b) => b.v - a.v);
    const out = [], sep = s * (CROSS.csep || .6); for (const p of pk) { if (out.some(q => hyp(q, p) < sep)) continue; out.push(p); if (out.length >= (K || 5)) break; }
    return out;
  }
  const CROSS = { maxA: 2.2, maxL: 1.3, wN: 3, wC: 6, wM: .5, dcolMax: .22, look: .1, contact: .8, sepAcc: .7, csep: .6, twin: 1.5, twinD: 1.2, twinOut: 1.5 };
  function newCross(opts) { return Object.assign({ on: true, co: {}, ev: [], pend: {} }, opts || {}); }
  /* attribution des blobs aux joueurs en traversée : la moins chère, et l'écart avec la suivante */
  function assign(C, K, cst) {
    let best = null, second = null; const used = new Array(K).fill(false), cur = new Array(C).fill(-1);
    (function rec(i, acc) {
      if (i === C) { const r = { a: cur.slice(), c: acc }; if (!best || acc < best.c) { second = best; best = r; } else if (!second || acc < second.c) second = r; return; }
      for (let k = 0; k < K; k++) if (!used[k]) { used[k] = true; cur[i] = k; rec(i + 1, acc + cst[i][k]); used[k] = false; }
    })(0, 0);
    return { best, second };
  }
  /* une image pour tous les joueurs suivis : renvoie { id: {id,x,y,score,ok,amb,reason, coast?, reacq?, t0?} } */
  function step(trs, ids, F, t, o, M) {
    const res = {}, tolK = o.tolK || 3, mg = (TOL[tolK] || TOL[3]).mg;
    for (const id of ids) {
      if (M.co[id]) continue;
      const tr = trs[id], was = Math.max(tr.score, ...(tr.hist || []).slice(-12).map(h => h.sc || 0)), r = track(tr, F, t, o);
      res[id] = { id, x: r.x, y: r.y, score: r.score, ok: r.ok, amb: r.amb, reason: r.reason };
      /* on retient quand un sosie (même couleur de maillot) a été vu tout près */
      if (M.on && r.sec && r.second > o.thr * .7 && hyp(r.sec, { x: r.x, y: r.y }) < tr.s * 2.4 && evalAt(tr, F, r.sec.x, r.sec.y).dcol < CROSS.look) tr.twinT = t;
      /* un sosie non suivi tout près (presque aussi ressemblant) : on ne peut plus être sûr de qui on suit, on traverse à l'aveugle plutôt que de risquer de glisser sur lui */
      const twin = r.ok && M.on && r.sec && r.second > o.thr && r.amb < o.amb * CROSS.twin && hyp(r.sec, { x: r.x, y: r.y }) < tr.s * CROSS.twinD;
      if ((r.ok && !twin) || !M.on) continue;
      const near = r.sec && hyp(r.sec, { x: r.x, y: r.y }) < tr.s * 2.6, many = ids.some(q => q !== id && trs[q] && hyp(trs[q], tr) < tr.s * 2.2);
      const go = twin || (r.reason === 'amb' && (near || many)) || ((r.reason === 'low' || r.reason === 'id') && was >= o.thr + .1);
      if (!go) continue;
      const tw = !many && (twin || near || t - (tr.twinT == null ? -9 : tr.twinT) < .8), f = lineFit(tr, t), c = Object.assign(f, { t0: t, tl: tr.t, xl: tr.x, yl: tr.y, tw, why: twin || tw ? 'amb' : r.reason, max: twin || tw || r.reason === 'amb' ? CROSS.maxA : CROSS.maxL });
      M.co[id] = c; res[id] = Object.assign(res[id], { ok: true, coast: true, skip: true, score: 0, reason: '' }); const p = predAt(c, t); res[id].x = p.x; res[id].y = p.y;
    }
    /* un voisin qui lui ressemble (même maillot) est entraîné dans le croisement : sinon il pourrait glisser sans le dire sur le corps de l'autre */
    if (M.on) for (const id of ids) {
      if (M.co[id]) continue; const tr = trs[id];
      const hit = ids.find(q => q !== id && M.co[q] && !(res[q] && res[q].ok === false) && sigDist(trs[q].sig, tr.sig) < CROSS.look && hyp(predAt(M.co[q], t), tr) < tr.s * 2.4);
      if (!hit) continue;
      const f = lineFit(tr, t), c = Object.assign(f, { t0: t, tl: tr.t, xl: tr.x, yl: tr.y, why: 'amb', max: CROSS.maxA }); M.co[id] = c; const p = predAt(c, t);
      res[id] = { id, x: p.x, y: p.y, score: 0, ok: true, coast: true, skip: true, reason: '' };
    }
    /* deux joueurs qui se ressemblent et se recouvrent presque : on ne peut plus les distinguer, on les fait traverser ensemble sans attendre une erreur */
    if (M.on) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j]; if (M.co[a] || M.co[b] || !trs[a] || !trs[b] || (res[a] && res[a].ok === false) || (res[b] && res[b].ok === false)) continue;
      if (hyp(trs[a], trs[b]) >= trs[a].s * CROSS.contact || sigDist(trs[a].sig, trs[b].sig) >= CROSS.look) continue;
      [a, b].forEach(id => { const tr = trs[id], f = lineFit(tr, t), c = Object.assign(f, { t0: t, tl: tr.t, xl: tr.x, yl: tr.y, why: 'amb', max: CROSS.maxA }); M.co[id] = c; const p = predAt(c, t); res[id] = { id, x: p.x, y: p.y, score: 0, ok: true, coast: true, skip: true, reason: '' }; });
    }
    const cids = ids.filter(id => M.co[id]);
    /* ceux qui traversent déjà : délai dépassé ? sinon on cherche où ils sont ressortis */
    const work = cids.filter(id => !(res[id] && res[id].coast && M.co[id].t0 === t));
    work.forEach(id => {
      const c = M.co[id], p = predAt(c, t);
      if (t - c.t0 > c.max) { res[id] = { id, x: p.x, y: p.y, score: 0, ok: false, reason: c.why === 'amb' ? 'cross' : c.why, amb: 0 }; return; }
      res[id] = { id, x: p.x, y: p.y, score: 0, ok: true, coast: true, skip: true, reason: '' };
    });
    const alive = work.filter(id => res[id].ok), groups = [];
    alive.forEach(id => { const p = res[id]; const g = groups.find(G => G.some(q => hyp(q.p, p) < 3.5 * trs[id].s)); if (g) g.push({ id, p: { x: p.x, y: p.y } }); else groups.push([{ id, p: { x: p.x, y: p.y } }]); });
    for (const G of groups) {
      const s = trs[G[0].id].s; let C = [];
      G.forEach(g => { const c = M.co[g.id], el = t - c.t0; cands(trs[g.id], F, g.p.x, g.p.y, s * Math.min(3.6, 1.5 + .9 * el), o).forEach(k => { if (!C.some(q => hyp(q, k) < s * Math.min(.5, CROSS.csep))) C.push({ x: k.x, y: k.y }); }); });
      C = C.filter(k => !ids.some(q => !M.co[q] && res[q] && res[q].ok && hyp(res[q], k) < s * .7));
      /* le sosie n'est pas suivi : tant qu'on ne voit pas distinctement deux « blobs » (donc le joueur ET son sosie), on ne peut pas savoir lequel est lequel */
      if (C.length < G.length || (C.length <= G.length && G.some(g => M.co[g.id].tw))) { G.forEach(g => delete M.pend[g.id]); continue; }
      const E = G.map(g => C.map(k => evalAt(trs[g.id], F, k.x, k.y)));
      const cst = G.map((g, i) => C.map((k, j) => { const e = E[i][j]; return CROSS.wN * (1 - clamp(e.v, 0, 1)) + CROSS.wC * e.dcol + CROSS.wM * hyp(e, g.p) / s; }));
      const A = assign(G.length, C.length, cst); if (!A.best) continue;
      const margin = A.second ? A.second.c - A.best.c : 9, ev = G.map((g, i) => E[i][A.best.a[i]]);
      let okAll = margin >= mg;
      G.forEach((g, i) => { const e = ev[i]; if (e.v < o.thr - .1 || e.dcol > CROSS.dcolMax || hyp(e, g.p) > s * 4.5) okAll = false; });
      /* sosie non suivi : on ne ré-accroche que s'il est bien à l'écart (sinon on risque de repartir sur lui juste après) */
      G.forEach((g, i) => { if (M.co[g.id].tw) C.forEach((k, j) => { if (!A.best.a.includes(j) && hyp(k, ev[i]) < s * CROSS.twinOut) okAll = false; }); });
      for (let i = 0; i < ev.length; i++) for (let j = i + 1; j < ev.length; j++) if (hyp(ev[i], ev[j]) < s * CROSS.sepAcc) okAll = false;
      if (M.dbg) M.dbg({ t, ids: G.map(g => g.id), pred: G.map(g => g.p), C, cst, best: A.best, second: A.second, margin, okAll, E: E.map(r => r.map(e => [+e.v.toFixed(2), +e.dcol.toFixed(3)])) });
      /* il faut que ce soit la même attribution deux images de suite */
      const stable = G.every((g, i) => { const q = M.pend[g.id]; return q && hyp(q, ev[i]) < s * .5; });
      G.forEach((g, i) => { M.pend[g.id] = okAll ? { x: ev[i].x, y: ev[i].y } : null; });
      if (!(okAll && stable)) continue;
      G.forEach((g, i) => {
        const c = M.co[g.id], e = ev[i], tr = trs[g.id], dt = Math.max(1e-3, t - c.tl);
        tr.x = e.x; tr.y = e.y; tr.t = t; tr.vx = clamp((e.x - c.xl) / dt, -tr.s * 10, tr.s * 10); tr.vy = clamp((e.y - c.yl) / dt, -tr.s * 10, tr.s * 10); tr.score = e.v;
        tr.hist = [{ t: c.tl, x: c.xl, y: c.yl }, { t, x: e.x, y: e.y }];
        M.ev.push({ id: g.id, t0: c.t0, t1: t, margin: +margin.toFixed(2), score: +e.v.toFixed(2), dcol: +e.dcol.toFixed(3), tl: c.tl });
        delete M.co[g.id]; delete M.pend[g.id];
        res[g.id] = { id: g.id, x: e.x, y: e.y, score: e.v, ok: true, reacq: true, t0: c.t0, tl: c.tl, margin, amb: margin };
      });
    }
    return res;
  }
  /* taille de la zone suivie (part de la largeur de l'image) : Petite / Moyenne / Grande */
  const ZF = { S: .034, M: .046, L: .062 };
  return { frame, start, retarget, track, step, newCross, CROSS, TOL, ZF, setW(a, b) { WSX = a; WSY = b; for (const k in wcache) delete wcache[k]; } };
})();

/* ---- partie navigateur : lit la vidéo image par image et fait avancer les suivis ---- */
if (typeof document !== 'undefined') {
  TRK.sizeFor = (v, zoneFrac) => { const W = Math.max(240, Math.min(v.videoWidth || 960, Math.round(24 / zoneFrac))); return { w: W, h: Math.round(W * (v.videoHeight || 540) / (v.videoWidth || 960)) }; };
  let cv = null;
  /* image actuelle de la vidéo, réduite à la largeur de travail (lève une erreur si la vidéo vient d'un site qui l'interdit) */
  TRK.grab = (v, W, H) => {
    if (!cv) cv = document.createElement('canvas');
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'medium'; g.drawImage(v, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H); return TRK.frame(d.data, W, H);
  };
  /* suivis[] = [{id, x, y}] positions de départ en 0..1 sur l'image affichée (la vidéo doit être arrêtée sur l'image de départ).
     p = { tol: 1..5, zone: 'S'|'M'|'L', dur: secondes, rate: vitesse de départ }
     cb = { frame(t, [{id,x,y,score,ok}]), stop({reason:'lost'|'done'|'end'|'error', id, t, x, y, score, why, results}) }
     renvoie { stop(), trackers } ; trackers[id] = suivi interne (pour « reprendre » après correction : TRK.retarget) */
  TRK.run = (v, items, p, cb, prev) => {
    const o = TRK.TOL[p.tol || 3], zf = TRK.ZF[p.zone || 'M'], sz = TRK.sizeFor(v, zf), t0 = v.currentTime;
    let F; try { F = TRK.grab(v, sz.w, sz.h); } catch (e) { cb.stop({ reason: 'error', why: 'Cette vidéo ne permet pas le suivi : le site qui la fournit interdit à l’app de lire l’image. Ouvre-la depuis un fichier de l’appareil, ou depuis Google Drive avec ta clé Google (Réglages › Vidéo depuis un lien).' }); return { stop() { }, trackers: {} }; }
    const trackers = (prev && prev.trackers) || {};
    items.forEach(it => { trackers[it.id] = TRK.start(F, it.x * sz.w, it.y * sz.h, 24, t0); });
    let live = true, last = t0, rate = p.rate || .5, nBusy = 0, busy = 0, hid = null, lastAt = performance.now(), wd = 0;
    const M = TRK.newCross({ on: p.cross !== false }), oo = Object.assign({}, o, { tolK: p.tol || 3 }), ids = items.map(it => it.id);
    v.muted = true; v.playbackRate = rate;
    /* fin de la vidéo ou lecture figée : plus aucune image n'arrive, il faut conclure sans attendre l'image suivante */
    const onEnded = () => end({ reason: 'end', t: v.currentTime });
    v.addEventListener('ended', onEnded);
    const watch = () => { wd = setTimeout(() => { if (!live) return; if (performance.now() - lastAt > 3500) end(v.ended ? { reason: 'end', t: v.currentTime } : { reason: 'error', why: 'La lecture de la vidéo s’est figée : relance le suivi.', t: v.currentTime }); else watch(); }, 500); };
    watch();
    const end = (info) => { if (!live) return; live = false; clearTimeout(wd); v.removeEventListener('ended', onEnded); try { v.pause(); } catch (e) { } if (v.cancelVideoFrameCallback && hid) v.cancelVideoFrameCallback(hid); info.rate = rate; info.cross = M.ev; info.coasting = Object.keys(M.co); if (info.t != null && info.reason === 'lost') { try { v.currentTime = info.t; } catch (e) { } } cb.stop(info); };
    const onFrame = (now, meta) => {
      if (!live) return;
      lastAt = performance.now();
      const t = meta && meta.mediaTime != null ? meta.mediaTime + MP.off() : v.currentTime;
      if (t > last + 1e-4) {
        const a = performance.now(); let f;
        try { f = TRK.grab(v, sz.w, sz.h); } catch (e) { end({ reason: 'error', why: 'Lecture de l’image impossible pour le suivi.' }); return; }
        const res = [], rm = TRK.step(trackers, ids, f, t, oo, M); let bad = null;
        for (const it of items) {
          const r = rm[it.id];
          res.push({ id: it.id, x: r.x / sz.w, y: r.y / sz.h, score: r.score, ok: r.ok, amb: r.amb, reason: r.reason, skip: !!r.skip, reacq: !!r.reacq, tl: r.tl });
          if (!r.ok && !bad) bad = { id: it.id, reason: r.reason, x: r.x / sz.w, y: r.y / sz.h, score: r.score };
        }
        last = t; busy += performance.now() - a; nBusy++;
        if (bad) { end({ reason: 'lost', id: bad.id, why: bad.reason, t, x: bad.x, y: bad.y, score: bad.score, results: res }); return; }
        cb.frame(t, res);
        if ((t - t0 >= p.dur && !Object.keys(M.co).length) || t - t0 >= p.dur + 3) { end({ reason: 'done', t }); return; } /* on ne s'arrête pas au milieu d'un croisement */
        /* vitesse : on accélère si le calcul est très léger, on ralentit s'il ne suit pas */
        if (nBusy % 12 === 0) { const per = 1000 / 30 / rate, load = (busy / nBusy) / per; if (load > .7 && rate > .1) rate = Math.max(.1, rate / 2); else if (load < .2 && rate < 1) rate = Math.min(1, rate * 2); v.playbackRate = rate; busy = 0; nBusy = 0; }
      }
      if (v.ended) { end({ reason: 'end', t }); return; }
      next();
    };
    const next = () => { if (v.requestVideoFrameCallback) hid = v.requestVideoFrameCallback(onFrame); else requestAnimationFrame(() => onFrame(0, null)); };
    next();
    v.play().catch(() => end({ reason: 'error', why: 'La lecture automatique a été refusée : appuie sur Suivre une nouvelle fois.' }));
    return { stop: () => end({ reason: 'user', t: v.currentTime }), trackers };
  };
}

if (typeof module !== 'undefined') module.exports = TRK;
