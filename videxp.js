'use strict';
/* Export vidéo : l'app rejoue les séquences affichées (dessins, animations et arrêts sur image inclus)
   et enregistre ce qu'on voit en MP4. Tout se passe dans l'appareil : rien n'est envoyé nulle part. */
const VX = { run: null, last: null };
/* « video/mp4 » seul est fiable sur Safari (H.264 + AAC) ; sur Chrome il peut donner du VP9, illisible sur iPhone : on l'évite */
const vxSafari = () => /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|OPR/.test(navigator.userAgent);
const vxMime = snd => (window.MediaRecorder ? (snd ? ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ...(vxSafari() ? ['video/mp4'] : []), 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
  : ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']).find(t => MediaRecorder.isTypeSupported(t)) : '') || '';
/* le son : on branche la vidéo sur un « tuyau » audio qui alimente l'enregistrement (le lecteur reste silencieux pendant l'export) */
function vxAudio() {
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  if (!VX.ac) {
    const ctx = new AC(), src = ctx.createMediaElementSource(V()), dest = ctx.createMediaStreamDestination();
    src.connect(ctx.destination); src.connect(dest); VX.ac = { ctx, src, dest };
    V().addEventListener('play', () => { if (VX.ac.ctx.state !== 'running') VX.ac.ctx.resume().catch(() => { }); });
  }
  return VX.ac;
}
const vxItems = ids => (ids ? seqList().filter(p => ids.includes(p.id)) : seqVisible()).slice().sort((a, b) => a.start - b.start);
const vxWin = p => { const w = seqWin(p); return { a: w.a, b: Math.min(w.b, V().duration || w.b) }; };
/* fenêtre réellement enregistrée : celle de la séquence, élargie pour ne pas perdre un arrêt sur image posé tout au bord */
/* titre d'un export : Action - joueur - issue (puis, pour le nom de fichier : équipe adverse - date j/m/a) */
const vxTitle = p => [
  p.phase ? lab(S.settings.phases, p.phase, p.phaseLabel) : 'Situation',
  p.pnum ? '#' + p.pnum + (p.pname ? ' ' + p.pname : '') : (p.pname || ''),
  p.issue ? lab(S.settings.issues, p.issue, p.issueLabel) : ''
].filter(Boolean).join(' - ');
const vxDate = d => { const t = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return t ? t[3] + '/' + t[2] + '/' + t[1] : (d || ''); };
const vxMatchTxt = m => [m.adversaire, vxDate(m.date)].filter(Boolean).join(' - ');
function vxExp(p) {
  const w = vxWin(p), cap = V().duration || Infinity; let a = w.a, b = w.b;
  annList().forEach(x => {
    if (x.type === 'joueur' || x.type === 'espace' || !annOwns(p, x)) return;
    const shows = (x.freeze && !x.follow) ? 0 : Math.max(0, x.t1 - x.t0); /* temps pendant lequel le dessin reste affiché en lecture (un arrêt sur image n'existe que pendant l'arrêt) */
    if (x.t0 < w.a + .3 && x.t0 >= w.a - 4) a = Math.min(a, Math.max(0, x.t0 - .3));
    if (x.t0 > w.b - .3 && x.t0 <= w.b + 4) b = Math.max(b, x.t0 + .1 + Math.min(shows, 4));
    else if (x.t0 <= w.b && shows) b = Math.max(b, Math.min(x.t0 + shows, w.b + 4));
  });
  return { a, b: Math.min(b, cap) };
}
const vxLen = l => l.reduce((s, p) => { const w = vxWin(p); return s + Math.max(0, w.b - w.a); }, 0);
const vxFmt = s => { s = Math.round(s); return s >= 60 ? Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s' : s + ' s'; };
const vxMB = b => (b / 1048576 < 10 ? (b / 1048576).toFixed(1) : Math.round(b / 1048576)) + ' Mo';
const VX_CARD = 1.5; /* durée du titre avant chaque séquence d'un montage */

function vxDlg(onlyId) {
  if (!S.m) return;
  if (S.fs) setFs(false);
  const list = onlyId ? seqList().slice().sort((a, b) => a.start - b.start) : vxItems(), f = S.seqFilter || [];
  let why = '';
  if (!S.videoReady) why = 'Choisis d’abord la vidéo du match.';
  else if (S.linkTry && !S.linkTry.cors) why = 'Cette vidéo est lue depuis un lien que le site protège : l’export vidéo n’est possible qu’avec une vidéo ouverte depuis un fichier de l’appareil (ou un lien qui l’autorise).';
  else if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream || !vxMime()) why = 'Ce navigateur ne sait pas enregistrer de vidéo. Essaie avec Safari ou Chrome à jour.';
  else if (!list.length) why = 'Aucune séquence à exporter (vérifie le filtre).';
  if (why) { openDlg(`<h2>Exporter en vidéo</h2><p class="hint">${esc(why)}</p><div class="btnrow"><button class="btn primary" type="button" data-vx="close">OK</button></div>`); return; }
  const mime = vxMime(true), webm = !/mp4/.test(mime);
  openDlg(`<h2>Exporter en vidéo</h2>
    <p class="hint">Coche les séquences à préparer${!onlyId && f.length ? ' (liste selon le filtre choisi)' : ''}. Dessins et arrêts sur image inclus.</p>
    <div class="vx-tools"><button class="btn small" type="button" data-vx="all:1">Tout cocher</button><button class="btn small" type="button" data-vx="all:0">Tout décocher</button></div>
    <div class="vx-list">${list.map(p => { const w = vxWin(p), on = onlyId ? p.id === onlyId : true; return `<label class="vx-row"><input type="checkbox" class="vx-ck" data-id="${esc(p.id)}" ${on ? 'checked' : ''}><i class="dot" style="background:${catColor(p.phase, p.phaseColor)}"></i><span><b>${esc(vxTitle(p))}</b><small class="muted"> ${fmt(w.a)} · ${Math.round(w.b - w.a)} s${seqAnnN(p) ? ' · ✎' : ''}</small></span></label>`; }).join('')}</div>
    <p class="hint" id="vx-sum"></p>
    <div class="list-row"><label><input type="radio" name="vx-mode" value="montage" checked> Un seul montage, avec un titre avant chaque séquence</label></div>
    <div class="list-row"><label><input type="radio" name="vx-mode" value="separe"> Un fichier par séquence</label></div>
    <div class="list-row"><label><input type="checkbox" id="vx-snd" checked> Avec le son de la vidéo</label></div>
    <p class="hint">L’app rejoue les séquences en temps réel pour les enregistrer. <b>Garde cet écran ouvert</b> pendant l’export (pas de verrouillage, pas d’autre application). Le lecteur reste silencieux pendant l’export. Un arrêt sur image « jusqu’à Lecture » est tenu 3 s dans le clip.</p>
    ${webm ? '<p class="hint" style="color:var(--red)">' + (/mp4/.test(vxMime(false)) ? 'Avec le son, ce navigateur enregistre en WebM, qui ne s’ouvre pas dans QuickTime ni sur iPhone. Décoche « Avec le son » pour obtenir du MP4, ou utilise Safari.' : 'Ce navigateur enregistre en WebM : le fichier ne s’ouvrira pas dans QuickTime ni sur iPhone. Utilise plutôt Safari ou un Chrome récent pour obtenir du MP4.') + '</p>' : ''}
    <div class="btnrow"><button class="btn primary" type="button" data-vx="go" id="vx-go">🎬 Lancer l’export</button><button class="btn" type="button" data-vx="close">Annuler</button></div>`);
  vxSum();
}
/* résumé en direct de ce qui est coché */
function vxSum() {
  const ids = vxChecked(), l = vxItems(ids), el = document.getElementById('vx-sum'), go = document.getElementById('vx-go'); if (!el) return;
  el.innerHTML = l.length ? `<b>${l.length} séquence${l.length > 1 ? 's' : ''}</b> · ${vxFmt(vxLen(l))} de vidéo · compte environ <b>${vxFmt(vxLen(l) + l.length * VX_CARD)}</b> pour la préparer.` : 'Aucune séquence cochée.';
  if (go) go.disabled = !l.length;
}
const vxChecked = () => [...document.querySelectorAll('.vx-ck:checked')].map(c => c.dataset.id);

async function vxRun(mode, withSound, ids) {
  const list = vxItems(ids), v = V();
  let au = null, soundMsg = '';
  if (withSound) { try { au = vxAudio(); if (au) await au.ctx.resume(); } catch (e) { au = null; } if (!au) soundMsg = 'Le son n’a pas pu être activé sur cet appareil : clip sans son.'; }
  const mime = vxMime(!!au), ext = /mp4/.test(mime) ? 'mp4' : 'webm', m = S.m;
  if (!list.length || VX.run) return;
  const sc = Math.min(1, 1280 / (v.videoWidth || 1280)), cw = (Math.round((v.videoWidth || 1280) * sc) >> 1) << 1, ch = (Math.round((v.videoHeight || 720) * sc) >> 1) << 1;
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const g = cv.getContext('2d'), R = { x: 0, y: 0, w: cw, h: ch };
  const total = vxLen(list), run = VX.run = { cancel: false, k: 0, done: 0, cur: 0, total, results: [], t0: Date.now() };
  const prev = { muted: v.muted, rate: v.playbackRate, t: v.currentTime };
  if (S.pl) plStop(); S.playWin = null; if (S.ann && S.ann.on) annSet(false);
  v.pause(); v.playbackRate = 1; S.exporting = true; prev.vol = v.volume; v.volume = 1;
  if (au) { v.muted = false; try { au.src.disconnect(au.ctx.destination); } catch (e) { } } else v.muted = true;
  let wl = null; try { wl = await navigator.wakeLock.request('screen'); } catch (e) { }
  /* nom de fichier : le contenu d'abord, puis (à la fin) l'adversaire et la date */
  const tail = slug(vxMatchTxt(m));
  const what = slug((S.seqFilter || []).length ? (S.seqFilter || []).map(id => id === '__inc' ? 'a-completer' : id === '__ann' ? 'annotees' : lab(S.settings.phases, id, '')).join('-') : 'sequences');

  const ui = () => {
    const el = document.getElementById('vx-p'); if (!el) return;
    const pct = total ? Math.min(100, Math.round((run.done + run.cur) / total * 100)) : 0, el2 = document.getElementById('vx-t');
    el.value = pct; if (el2) el2.textContent = 'Séquence ' + Math.min(run.k + 1, list.length) + ' / ' + list.length + ' · ' + pct + ' %';
  };
  openDlg(`<h2>Export en cours…</h2><p class="hint">Garde cet écran ouvert. Tu peux annuler à tout moment.</p><progress id="vx-p" max="100" value="0" style="width:100%"></progress><p id="vx-t" class="hint"></p>
    <div class="btnrow"><button class="btn danger" type="button" data-vx="cancel">Annuler l’export</button></div>`);
  const tick = setInterval(ui, 300);

  const frames = fn => new Promise(res => { const f = () => { if (run.cancel || fn()) return res(); requestAnimationFrame(f); }; f(); });
  const draw = () => {
    g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch); g.drawImage(v, 0, 0, cw, ch);
    const t = v.currentTime, ph = v.paused ? performance.now() / 1000 : 0; annOrdered().forEach(a => annDraw(g, a, t, R, ph, false));
  };
  const card = (p, k) => {
    const w = vxWin(p); g.fillStyle = '#0B1522'; g.fillRect(0, 0, cw, ch); g.textAlign = 'center'; g.fillStyle = '#9AA8B6'; g.font = Math.round(ch / 22) + 'px sans-serif';
    g.fillText(k + ' / ' + list.length + '  ·  ' + fmtL(w.a), cw / 2, ch * .38);
    g.fillStyle = '#fff'; const tt = vxTitle(p); let fs = Math.round(ch / 11); g.font = 'bold ' + fs + 'px sans-serif';
    while (fs > 14 && g.measureText(tt).width > cw * .92) { fs -= 2; g.font = 'bold ' + fs + 'px sans-serif'; }
    g.fillText(tt, cw / 2, ch * .53);
    g.fillStyle = '#9AA8B6'; g.font = Math.round(ch / 22) + 'px sans-serif';
    g.fillText(vxMatchTxt(m), cw / 2, ch * .70, cw * .9);
  };
  const mkRec = () => {
    const vs = cv.captureStream(30), st = new MediaStream([...vs.getVideoTracks(), ...(au ? au.dest.stream.getAudioTracks() : [])]), mr = new MediaRecorder(st, { mimeType: mime, videoBitsPerSecond: 4e6 }), ch2 = [];
    mr.ondataavailable = e => { if (e.data && e.data.size) ch2.push(e.data); };
    const stopped = new Promise(r => { mr.onstop = r; });
    mr.start();
    return { pause: () => { if (mr.state === 'recording') mr.pause(); }, resume: () => { if (mr.state === 'paused') mr.resume(); }, stop: async () => { if (mr.state !== 'inactive') mr.stop(); await stopped; vs.getTracks().forEach(t => t.stop()); return new Blob(ch2, { type: mime.split(';')[0] }); } };
  };
  const playSeq = async p => {
    const w = vxExp(p); v.pause(); v.currentTime = w.a;
    await new Promise(r => { v.addEventListener('seeked', r, { once: true }); setTimeout(r, 4000); });
    annLast = null; annHold = null; annFired.clear(); run.cur = 0; draw();
    try { await v.play(); } catch (e) { throw new Error('La lecture automatique a été refusée : relance l’export.'); }
    run.playing = true;
    await frames(() => { draw(); run.cur = Math.max(0, v.currentTime - w.a); return (v.currentTime >= w.b && !(annHold && v.paused)) || v.ended; });
    run.playing = false; v.pause(); run.done += Math.max(0, w.b - w.a); run.cur = 0;
  };
  /* si on quitte l'écran (autre fenêtre, verrouillage) le navigateur arrête le dessin : on met tout en pause et on reprend au retour, sans trou ni coupure */
  const onVis = () => {
    if (!VX.run) return;
    if (document.hidden) { v.pause(); try { run.rec && run.rec.pause(); } catch (e) { } }
    else { try { run.rec && run.rec.resume(); } catch (e) { } if (run.playing && !annHold) v.play().catch(() => { }); }
  };
  document.addEventListener('visibilitychange', onVis);
  let err = '';
  try {
    if (mode === 'montage') {
      card(list[0], 1); const rec = run.rec = mkRec();
      for (let i = 0; i < list.length && !run.cancel; i++) {
        run.k = i; card(list[i], i + 1); const t1 = performance.now(); await frames(() => { card(list[i], i + 1); return performance.now() - t1 > VX_CARD * 1000; });
        if (run.cancel) break; await playSeq(list[i]);
      }
      const blob = await rec.stop(); if (!run.cancel) run.results.push({ name: what + '-' + tail + '.' + ext, blob });
    } else {
      for (let i = 0; i < list.length && !run.cancel; i++) {
        run.k = i; v.currentTime = vxWin(list[i]).a; draw(); const rec = run.rec = mkRec(); await playSeq(list[i]); const blob = await rec.stop();
        if (!run.cancel) run.results.push({ name: slug(vxTitle(list[i])).slice(0, 60) + '-' + tail + '-seq' + String(i + 1).padStart(2, '0') + '.' + ext, blob });
      }
    }
  } catch (e) { err = e.message || String(e); }
  document.removeEventListener('visibilitychange', onVis); clearInterval(tick); if (wl) { try { wl.release(); } catch (e) { } }
  v.pause(); v.muted = prev.muted; v.volume = prev.vol; v.playbackRate = prev.rate; if (au) { try { au.src.connect(au.ctx.destination); } catch (e) { } } try { v.currentTime = prev.t; } catch (e) { } S.exporting = false; annHold = null; annLast = null;
  const cancelled = run.cancel; VX.run = null; VX.last = run.results;
  if (cancelled && !err) { closeDlg(); toast('Export annulé.', 2500); return; }
  if (err || !run.results.length) { openDlg(`<h2>Export interrompu</h2><p class="hint">${esc(err || 'Rien n’a été enregistré.')}</p><div class="btnrow"><button class="btn primary" type="button" data-vx="close">OK</button></div>`); return; }
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [new File([run.results[0].blob], run.results[0].name, { type: run.results[0].blob.type })] }));
  openDlg(`<h2>✅ Export terminé</h2><p class="hint">${run.results.length} fichier${run.results.length > 1 ? 's' : ''} prêt${run.results.length > 1 ? 's' : ''} · ${vxMB(run.results.reduce((s, r) => s + r.blob.size, 0))} au total. ${esc(soundMsg)} Appuie sur « Enregistrer » : le fichier ira dans le dossier de téléchargements du navigateur (ou « Fichiers » sur iPad).</p>
    ${run.results.map((r, i) => `<div class="list-row"><span class="grow" style="overflow:hidden;text-overflow:ellipsis">${esc(r.name)} <span class="muted">· ${vxMB(r.blob.size)}</span></span><button class="btn small primary" type="button" data-vx="save:${i}">⬇ Enregistrer</button>${canShare ? `<button class="btn small" type="button" data-vx="share:${i}">Partager</button>` : ''}</div>`).join('')}
    <div class="btnrow">${run.results.length > 1 ? '<button class="btn primary" type="button" data-vx="saveall">⬇ Tout enregistrer</button>' : ''}<button class="btn" type="button" data-vx="close">Fermer</button></div>`);
}
function vxSave(r) {
  const u = URL.createObjectURL(r.blob), a = document.createElement('a'); a.href = u; a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-vx]'); if (!b) return;
  const k = b.dataset.vx.split(':')[0], i = b.dataset.vx.slice(k.length + 1);
  if (k === 'ask') vxDlg(i || null);
  else if (k === 'all') { document.querySelectorAll('.vx-ck').forEach(c => { c.checked = i === '1'; }); vxSum(); }
  else if (k === 'go') { const r = document.querySelector('input[name="vx-mode"]:checked'); const sn = document.getElementById('vx-snd'); const ids = vxChecked(); if (!ids.length) { toast('Coche au moins une séquence.'); return; } vxRun(r ? r.value : 'montage', !sn || sn.checked, ids); }
  else if (k === 'cancel') { if (VX.run) VX.run.cancel = true; }
  else if (k === 'close') closeDlg();
  else if (k === 'save') { const r = (VX.last || [])[Number(i)]; if (r) vxSave(r); }
  else if (k === 'saveall') (VX.last || []).forEach((r, n) => setTimeout(() => vxSave(r), n * 500));
  else if (k === 'share') { const r = (VX.last || [])[Number(i)]; if (r) navigator.share({ files: [new File([r.blob], r.name, { type: r.blob.type })] }).catch(() => { }); }
});
document.addEventListener('DOMContentLoaded', () => { const d = document.getElementById('dlg'); if (d) d.addEventListener('close', () => { if (VX.run) VX.run.cancel = true; }); });

document.addEventListener('change', e => { if (e.target.classList && e.target.classList.contains('vx-ck')) vxSum(); });
