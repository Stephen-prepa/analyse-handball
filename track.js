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

  function build(tr, F, raw0, fresh) {
    tr.raw0 = raw0; tr.tpl0 = mkTpl(raw0, tr.s); tr.tpl1 = mkTpl(down(raw0, tr.s), tr.s >> 1);
    if (fresh) { tr.rawOrig = Float32Array.from(raw0); tr.tplOrig = tr.tpl0; } /* modèle de départ, jamais modifié : sert à repérer un changement de joueur */
  }
  /* démarre le suivi d'un joueur : (x,y) en pixels de l'image de travail, size = côté du carré (pair) */
  function start(F, x, y, size, t) {
    const s = Math.max(8, (Math.round(size) >> 1) << 1), tr = { x, y, vx: 0, vy: 0, s, t: t == null ? 0 : t, score: 1 };
    build(tr, F, patch(F.P0, x, y, s), true); return tr;
  }
  /* on a corrigé la position : on mémorise de nouveau le joueur à cet endroit */
  function retarget(tr, F, x, y, t) { tr.x = x; tr.y = y; tr.vx = 0; tr.vy = 0; if (t != null) tr.t = t; build(tr, F, patch(F.P0, x, y, tr.s), true); }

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
    const res = { ok: true, x: cx, y: cy, score, orig, second: secondV, amb: ambV, reason: '' };
    if (score < o.thr) { res.ok = false; res.reason = 'low'; }
    else if (orig < (o.orig || 0)) { res.ok = false; res.reason = 'id'; }
    else if (secondV > o.thr && ambV < o.amb) { res.ok = false; res.reason = 'amb'; }
    else if (cx < s / 2 || cy < s / 2 || cx > P0.w - s / 2 || cy > P0.h - s / 2) { res.ok = false; res.reason = 'edge'; }
    if (!res.ok) return res;
    /* succès : vitesse (lissée) et mise à jour lente du modèle quand tout est net */
    if (dt > 0) { const k = .45; tr.vx = (1 - k) * tr.vx + k * (cx - tr.x) / dt; tr.vy = (1 - k) * tr.vy + k * (cy - tr.y) / dt; }
    tr.x = cx; tr.y = cy; tr.t = t; tr.score = score;
    if ((o.alpha == null ? .1 : o.alpha) > 0 && score >= .8 && rawBest - second > o.amb * 1.5) {
      const nw = patch(P0, cx, cy, s), n = 3 * s * s, a = o.alpha == null ? .1 : o.alpha, raw = tr.raw0;
      for (let i = 0; i < n; i++) raw[i] = (1 - a) * raw[i] + a * nw[i];
      build(tr, F, raw);
    }
    return res;
  }
  /* réglage « tolérance » 1 (très strict) à 5 (très souple) */
  const TOL = { 1: { thr: .75, amb: .12, jump: .45 }, 2: { thr: .68, amb: .09, jump: .55 }, 3: { thr: .6, amb: .07, jump: .7 }, 4: { thr: .52, amb: .05, jump: .9 }, 5: { thr: .45, amb: .03, jump: 1.2 } };
  /* taille de la zone suivie (part de la largeur de l'image) : Petite / Moyenne / Grande */
  const ZF = { S: .034, M: .046, L: .062 };
  return { frame, start, retarget, track, TOL, ZF, setW(a, b) { WSX = a; WSY = b; for (const k in wcache) delete wcache[k]; } };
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
    v.muted = true; v.playbackRate = rate;
    /* fin de la vidéo ou lecture figée : plus aucune image n'arrive, il faut conclure sans attendre l'image suivante */
    const onEnded = () => end({ reason: 'end', t: v.currentTime });
    v.addEventListener('ended', onEnded);
    const watch = () => { wd = setTimeout(() => { if (!live) return; if (performance.now() - lastAt > 3500) end(v.ended ? { reason: 'end', t: v.currentTime } : { reason: 'error', why: 'La lecture de la vidéo s’est figée : relance le suivi.', t: v.currentTime }); else watch(); }, 500); };
    watch();
    const end = (info) => { if (!live) return; live = false; clearTimeout(wd); v.removeEventListener('ended', onEnded); try { v.pause(); } catch (e) { } if (v.cancelVideoFrameCallback && hid) v.cancelVideoFrameCallback(hid); info.rate = rate; if (info.t != null && info.reason === 'lost') { try { v.currentTime = info.t; } catch (e) { } } cb.stop(info); };
    const onFrame = (now, meta) => {
      if (!live) return;
      lastAt = performance.now();
      const t = meta && meta.mediaTime != null ? meta.mediaTime : v.currentTime;
      if (t > last + 1e-4) {
        const a = performance.now(); let f;
        try { f = TRK.grab(v, sz.w, sz.h); } catch (e) { end({ reason: 'error', why: 'Lecture de l’image impossible pour le suivi.' }); return; }
        const res = []; let bad = null;
        for (const it of items) {
          const r = TRK.track(trackers[it.id], f, t, o);
          res.push({ id: it.id, x: r.x / sz.w, y: r.y / sz.h, score: r.score, ok: r.ok, amb: r.amb, reason: r.reason });
          if (!r.ok && !bad) bad = { id: it.id, reason: r.reason, x: r.x / sz.w, y: r.y / sz.h, score: r.score };
        }
        last = t; busy += performance.now() - a; nBusy++;
        if (bad) { end({ reason: 'lost', id: bad.id, why: bad.reason, t, x: bad.x, y: bad.y, score: bad.score, results: res }); return; }
        cb.frame(t, res);
        if (t - t0 >= p.dur) { end({ reason: 'done', t }); return; }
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
