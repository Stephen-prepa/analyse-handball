'use strict';
/* Match en plusieurs vidéos (une par période) : les parties sont mises bout à bout sur UNE seule frise.
   Le lecteur #video se comporte comme une seule vidéo (currentTime / duration en temps de match) ;
   en coulisse, on change de fichier à la jonction. Repères, tags, annotations, stats : un seul temps pour tout le match.
   Un match sans m.parts reste exactement comme avant (rien n'est modifié pour lui). */
const MP = {};
(function () {
  const v = document.getElementById('video'); if (!v) return;
  const nat = { ct: Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime'), du: Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'duration') };
  const num = x => (typeof x === 'number' && isFinite(x) && x > 0 ? x : 0);
  const hasData = m => !!(m && ((m.marks || []).length || (m.tags || []).length || (m.possessions || []).length || (m.ann || []).length || m.imp));

  MP.parts = () => (S.m && S.m.parts && S.m.parts.length ? S.m.parts : null);
  MP.state = () => { /* état de lecture (fichiers choisis dans cette session) du match ouvert */
    if (!S.m || !S.m.parts) return null;
    if (!S.mp || S.mp.id !== S.m.id) S.mp = { id: S.m.id, urls: [], cur: -1, sw: null, slot: 0, linkEdit: -1 };
    return S.mp;
  };
  MP.active = () => !!(S.m && S.m.parts && S.mp && S.mp.id === S.m.id && S.mp.cur >= 0);
  MP.offs = () => { const P = MP.parts() || [], o = []; let a = 0; P.forEach(p => { o.push(a); a += num(p.dur); }); return o; };
  MP.total = () => (MP.parts() || []).reduce((a, p) => a + num(p.dur), 0);
  MP.off = () => (MP.active() ? (MP.offs()[S.mp.cur] || 0) : 0); /* décalage de la partie en cours (0 pour un match normal) */
  MP.partOf = t => { const o = MP.offs(); let j = 0; for (let i = 0; i < o.length; i++) if (t >= o[i] - 1e-6) j = i; return j; };
  MP.endOf = t => { /* fin (en temps de match) de la partie qui contient t : sert à couper un export à la jonction */
    if (!MP.active()) return Infinity; const j = MP.partOf(t), o = MP.offs(); return o[j] + num(MP.parts()[j].dur) || Infinity;
  };
  MP.has = j => { const s = MP.state(), p = MP.parts() && MP.parts()[j]; return !!(s && p && (s.urls[j] || p.link)); };

  /* ---- le lecteur parle en temps de match ---- */
  Object.defineProperty(v, 'currentTime', {
    configurable: true,
    get() { if (!MP.active()) return nat.ct.get.call(v); if (S.mp.sw && v.readyState < 1) return S.mp.sw.g; return nat.ct.get.call(v) + MP.off(); },
    set(t) { if (!MP.active()) { nat.ct.set.call(v, t); return; } MP.seek(Number(t) || 0); }
  });
  Object.defineProperty(v, 'duration', {
    configurable: true,
    get() { if (!MP.active()) return nat.du.get.call(v); const tot = MP.total(); return tot > 0 ? tot : nat.du.get.call(v); }
  });

  MP.seek = t => {
    const tot = MP.total(), o = MP.offs(), s = S.mp;
    if (tot > 0) t = Math.min(Math.max(0, t), tot);
    const j = MP.partOf(t), local = Math.max(0, t - o[j]);
    if (j === s.cur) { if (s.sw && v.readyState < 1) { s.sw.g = t; s.sw.l = local; } else nat.ct.set.call(v, local); return; }
    if (!MP.has(j)) { toast('La partie ' + (j + 1) + ' n’est pas encore choisie : touche « Vidéo » pour la choisir.', 4500); return; }
    MP.go(j, local, !v.paused, t);
  };
  /* charge la partie j et se place à local (secondes dans cette partie) */
  MP.go = (j, local, play, g) => {
    const s = MP.state(), p = MP.parts()[j]; if (!s || !p) return;
    const o = MP.offs();
    s.sw = { g: g != null ? g : o[j] + local, l: local, play: !!play }; s.cur = j;
    if (s.urls[j]) { S.linkTry = null; v.removeAttribute('crossorigin'); v.src = s.urls[j]; }
    else if (p.link) { const c = linkToUrl(p.link); if (c.error) { toast(c.error, 5000); return; } S.linkTry = { cors: true, url: c.url }; v.crossOrigin = 'anonymous'; v.src = c.url; }
    else return;
    S.url = null; v.load();
    clearTimeout(s.wd); /* témoin : si la partie met du temps à arriver (lien lent), on le dit au lieu de rester muet */
    if (p.link && !s.urls[j]) {
      toast('Chargement de la partie ' + (j + 1) + '…', 2500);
      s.wd = setTimeout(() => { if (S.mp === s && s.cur === j && s.sw) toast('La partie ' + (j + 1) + ' met du temps à charger (lien Google Drive). Patiente encore un peu…', 6000); }, 12000);
    }
  };
  v.addEventListener('loadedmetadata', () => { /* capture : avant les autres réglages de l'app */
    if (!MP.active() || !S.mp.sw) return;
    const sw = S.mp.sw, p = MP.parts()[S.mp.cur], d = nat.du.get.call(v); S.mp.sw = null;
    if (isFinite(d) && d > 0 && (!num(p.dur) || Math.abs(p.dur - d) > 0.05)) { p.dur = d; saveMatch(); }
    try { if (sw.l > 0.001) nat.ct.set.call(v, Math.min(sw.l, Math.max(0, d - 0.05))); } catch (e) { }
    if (sw.play) { const pr = v.play(); if (pr && pr.catch) pr.catch(() => { }); }
    setTimeout(MP.bar, 0);
  }, true);
  /* fin d'une partie (pas la dernière) : on enchaîne sur la suivante sans que l'app croie que la vidéo est finie */
  const midEnd = () => MP.active() && !S.exporting && S.mp.cur < MP.parts().length - 1 && MP.has(S.mp.cur + 1);
  v.addEventListener('pause', e => { if (v.ended && midEnd()) e.stopImmediatePropagation(); }, true);
  v.addEventListener('ended', e => {
    if (!midEnd()) return;
    e.stopImmediatePropagation(); const j = S.mp.cur + 1; MP.go(j, 0, true, MP.offs()[j]);
  }, true);
  v.addEventListener('ended', () => { if (MP.active() && !S.exporting && S.mp.cur < MP.parts().length - 1 && !MP.has(S.mp.cur + 1)) toast('Fin de la partie ' + (S.mp.cur + 1) + ' : la partie suivante n’est pas encore choisie.', 5000); });

  /* ---- durée d'un fichier / d'un lien ---- */
  MP.probe = src => new Promise(res => {
    const t = document.createElement('video'); t.preload = 'metadata'; t.muted = true; t.setAttribute('playsinline', '');
    let done = false; const fin = d => { if (done) return; done = true; clearTimeout(tm); try { t.removeAttribute('src'); t.load(); } catch (e) { } res(d); };
    const tm = setTimeout(() => fin(0), 20000);
    t.onloadedmetadata = () => fin(num(t.duration)); t.onerror = () => fin(0); t.src = src;
  });

  /* nom + durée d'un lien SANS le télécharger : Google Drive donne la durée du fichier vidéo (aucune lecture, donc pas de quota) */
  MP.meta = async raw => {
    const c = linkToUrl(raw); if (c.error) return { error: esc(c.error) };
    if (c.kind === 'Google Drive') {
      const id = (/files\/([\w-]+)\?/.exec(c.url) || [])[1], key = driveKey();
      try {
        const r = await fetch('https://www.googleapis.com/drive/v3/files/' + id + '?fields=name,mimeType,size,videoMediaMetadata&supportsAllDrives=true&key=' + encodeURIComponent(key));
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { const d = await linkDiag(raw, false); return { error: d.html }; }
        let dur = j.videoMediaMetadata && Number(j.videoMediaMetadata.durationMillis) / 1000;
        if (!num(dur)) dur = await MP.probe(c.url);
        return { url: c.url, kind: c.kind, name: j.name || 'Lien Google Drive', size: Number(j.size) || null, dur: num(dur) };
      } catch (e) { const d = await linkDiag(raw, false); return { error: d.html }; }
    }
    return { url: c.url, kind: c.kind, name: 'Lien ' + c.kind, dur: await MP.probe(c.url) };
  };
  /* range un lien dans la partie i ; renvoie un message d'erreur (HTML) ou '' */
  async function setLink(i, raw) {
    const s = MP.state(), P = S.m.parts, r = await MP.meta(raw); if (r.error) return r.error;
    const old = P[i], od = old ? num(old.dur) : 0;
    if (od && r.dur && Math.abs(od - r.dur) > 1.5 && i < P.length - 1 && hasData(S.m) && !confirm('Cette vidéo ne dure pas pareil que la partie enregistrée (' + fmt(od) + ' → ' + fmt(r.dur) + ').\nLes repères des parties suivantes seront décalés. Continuer ?')) return 'Annulé.';
    if (s.urls[i]) { try { URL.revokeObjectURL(s.urls[i]); } catch (e) { } s.urls[i] = null; }
    P[i] = { name: r.name, link: String(raw).trim(), dur: r.dur || (old && old.link === String(raw).trim() ? od : 0), size: r.size };
    return '';
  }
  /* durées inconnues (ex. liens enregistrés avant la v65) : on les relit auprès de Google, sans télécharger la vidéo */
  MP.unknown = () => (MP.parts() || []).some(p => !num(p.dur));
  MP.heal = () => {
    if (MP._heal) return MP._heal;
    MP._heal = (async () => {
      const P = MP.parts() || []; let n = 0;
      for (const p of P) { if (!num(p.dur) && p.link) { const r = await MP.meta(p.link); if (r && num(r.dur)) { p.dur = r.dur; if (r.name && /^Lien /.test(p.name || '')) p.name = r.name; n++; } } }
      if (n) { saveMatch(); MP.bar(); if (S.videoReady && typeof renderTimeline === 'function') renderTimeline(); }
      MP._heal = null; return n;
    })();
    return MP._heal;
  };
  MP.reset = () => { const s = S.mp; if (s) (s.urls || []).forEach(u => { try { u && URL.revokeObjectURL(u); } catch (e) { } }); S.mp = null; };

  /* un match existant (une seule vidéo) devient « partie 1 » : ses repères ne bougent pas */
  MP.ensure = () => {
    const m = S.m; if (!m) return null;
    if (!m.parts) {
      const loaded = S.videoReady && v.getAttribute('src');
      m.parts = m.videoName || m.videoLink ? [{ name: m.videoName || 'Partie 1', size: m.videoSize || null, link: m.videoLink || undefined, dur: loaded ? num(nat.du.get.call(v)) : 0 }] : [];
      const s = (S.mp = null, MP.state());
      if (loaded && m.parts.length) { s.urls[0] = S.url || null; s.cur = 0; S.url = null; }
      saveMatch();
    }
    return MP.state();
  };

  /* ---- fenêtre « Vidéo du match » ---- */
  const dsec = d => (d ? fmt(d) : 'durée inconnue');
  MP.dlg = () => {
    const s = MP.ensure(); if (!s) return; const m = S.m, P = m.parts, data = hasData(m);
    const slots = P.map((p, i) => {
      const ok = MP.has(i), cur = s.cur === i;
      return `<div class="slot"><span class="n">${i + 1}</span>
        <div><b>${esc(p.name || 'Partie ' + (i + 1))}</b><small>${dsec(num(p.dur))} · ${p.link && !s.urls[i] ? 'lien' : ok ? 'sur l’appareil' : ''} ${cur ? '<span class="ok">● en cours</span>' : ok ? '<span class="ok">✓ prête</span>' : '<span class="wa">à rechoisir</span>'}</small>
        ${s.linkEdit === i ? `<div class="list-row" style="margin-top:6px"><input id="mp-link" type="url" placeholder="https://drive.google.com/file/d/…" value="${esc(p.link || '')}" aria-label="Lien de la partie ${i + 1}"><button class="btn small primary" type="button" data-mp="linkok:${i}">OK</button></div><p id="mp-err" class="hint" style="color:var(--red);margin:2px 0 0"></p>` : ''}</div>
        <div class="bt">${!data && i > 0 ? `<button class="btn small" type="button" data-mp="up:${i}" aria-label="Monter">↑</button>` : ''}${!data && i < P.length - 1 ? `<button class="btn small" type="button" data-mp="down:${i}" aria-label="Descendre">↓</button>` : ''}<button class="btn small ${ok ? '' : 'primary'}" type="button" data-mp="pick:${i}">${ok ? 'Changer' : 'Choisir'}</button><button class="btn small" type="button" data-mp="link:${i}">Lien</button>${i === P.length - 1 && P.length > 1 ? `<button class="btn small danger" type="button" data-mp="del:${i}" aria-label="Retirer cette partie">✕</button>` : ''}</div></div>`;
    }).join('');
    openDlg(`<h2>Vidéo du match</h2>
      <p class="hint" style="margin:0">Une vidéo par période. Elles s’enchaînent comme une seule, sur une seule frise.</p>
      ${slots || '<p class="hint">Aucune vidéo pour l’instant.</p>'}
      ${s.diag ? `<p class="hint" style="color:var(--red)">${s.diag}</p>` : ''}
      <div class="btnrow" style="margin-top:12px"><button class="btn primary" type="button" data-mp="multi">Choisir plusieurs fichiers d’un coup</button><button class="btn" type="button" data-mp="links">Coller plusieurs liens</button><button class="btn" type="button" data-mp="add">+ Ajouter une partie</button></div>
      ${s.linksEdit ? `<div style="margin-top:8px"><textarea id="mp-links" rows="4" style="width:100%" placeholder="Un lien Google Drive par ligne, dans l’ordre : partie 1, partie 2, partie 3" aria-label="Liens des parties"></textarea><div class="btnrow"><button class="btn primary" type="button" data-mp="linksok">Valider les liens</button></div></div>` : ''}
      <p class="hint">Astuce iPad : dans Fichiers, sélectionne les vidéos ensemble. Je les range par heure de tournage${data ? '. Les parties déjà connues sont reconnues par leur nom de fichier.' : ' ; tu peux inverser l’ordre avec ↑ ↓.'}</p>
      ${data ? '<p class="hint">Ce match contient déjà des repères : l’ordre des parties est verrouillé, pour ne pas décaler tes repères.</p>' : ''}
      <div class="btnrow"><button class="btn" type="button" data-mp="close">Terminé</button></div>`);
    $('#dlg').classList.add('mp-dlg');
    if (MP.unknown() && !MP._heal) MP.heal().then(n => { if (n && $('#dlg').open && $('#dlg').classList.contains('mp-dlg')) MP.dlg(); });
  };

  /* range un fichier dans la partie i (la durée est lue avant) */
  async function setFile(i, f) {
    const s = MP.state(), P = S.m.parts;
    const tmp = URL.createObjectURL(f), dur = await MP.probe(tmp); try { URL.revokeObjectURL(tmp); } catch (e) { }
    const old = P[i], od = old ? num(old.dur) : 0;
    if (od && dur && Math.abs(od - dur) > 1.5 && i < P.length - 1 && hasData(S.m) && !confirm('Cette vidéo ne dure pas pareil que la partie enregistrée (' + fmt(od) + ' → ' + fmt(dur) + ').\nLes repères des parties suivantes seront décalés de ' + Math.round(Math.abs(dur - od)) + ' s. Continuer ?')) return false;
    if (s.urls[i]) { try { URL.revokeObjectURL(s.urls[i]); } catch (e) { } }
    s.urls[i] = URL.createObjectURL(f);
    P[i] = { name: f.name, size: f.size, dur: dur || (old && old.name === f.name ? od : 0), mod: f.lastModified || 0 };
    return true;
  }
  MP.afterChange = (i) => {
    const s = MP.state(); saveMatch();
    if (s.cur < 0 && MP.has(i)) MP.go(i, 0, false, MP.offs()[i]); /* rien n'est encore à l'écran : on affiche cette partie */
    else if (s.cur === i && MP.has(i)) { const t = v.currentTime; MP.go(i, Math.max(0, t - MP.offs()[i]), false, t); }
    MP.dlg(); MP.bar(); if (typeof renderTimeline === 'function' && S.videoReady) renderTimeline();
  };
  async function pickOne(f) { const s = MP.state(); const i = s.slot; if (await setFile(i, f)) MP.afterChange(i); }
  async function pickMany(files) {
    const s = MP.state(), m = S.m, P = m.parts; if (!files.length) return;
    const F = files.slice().sort((a, b) => (a.lastModified - b.lastModified) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const assign = new Map(), used = new Set();
    P.forEach((p, i) => { const k = F.findIndex((f, n) => !used.has(n) && f.name === p.name); if (k >= 0) { assign.set(i, F[k]); used.add(k); } });
    const U = F.filter((f, n) => !used.has(n)), free = P.map((p, i) => i).filter(i => !assign.has(i));
    if (U.length && free.length && !hasData(m) && U.length >= free.length) free.forEach((i, n) => assign.set(i, U[n]));
    else if (U.length && free.length && hasData(m) && U.length === free.length) free.forEach((i, n) => assign.set(i, U[n]));
    else if (U.length && free.length && U.length < free.length) U.forEach((f, n) => assign.set(free[n], f));
    else if (U.length && free.length) free.forEach((i, n) => assign.set(i, U[n]));
    const placed = new Set(assign.values()), rest = F.filter(f => !placed.has(f));
    let firstNew = null;
    for (const f of rest) { P.push({ name: f.name, size: f.size, dur: 0 }); assign.set(P.length - 1, f); if (firstNew == null) firstNew = P.length - 1; }
    toast('Lecture des durées…', 2000);
    for (const [i, f] of [...assign.entries()].sort((a, b) => a[0] - b[0])) { if (!(await setFile(i, f))) { P[i] = P[i] || { name: f.name, dur: 0 }; } }
    const first = Math.min(...assign.keys()); MP.afterChange(first);
    toast(F.length + ' vidéo' + (F.length > 1 ? 's rangées' : ' rangée') + ' : ' + P.map((p, i) => 'P' + (i + 1) + ' = ' + p.name).join(' · '), 7000);
  }

  /* ---- barre « Partie 1 · 2 · 3 » sous le lecteur ---- */
  MP.bar = () => {
    const el = document.getElementById('partbar'); if (!el) return;
    const P = MP.parts();
    if (!P || P.length < 2 || !S.m) { el.hidden = true; el.innerHTML = ''; return; }
    const s = MP.state(), t = v.currentTime || 0, o = MP.offs(), j = s.cur >= 0 ? s.cur : -1;
    el.hidden = false;
    if (MP.unknown() && !MP._heal && !s.healTried) { s.healTried = true; MP.heal(); }
    el.innerHTML = P.map((p, i) => `<button class="pchip ${i === j ? 'on' : ''} ${MP.has(i) ? '' : 'miss'}" type="button" data-mp="goto:${i}">${MP.has(i) ? '' : '⚠ '}Partie ${i + 1}</button>`).join('') +
      `<span class="hint pb-t">${MP.unknown() ? '⚠ durée d’une partie inconnue · ' : ''}${j >= 0 ? 'dans la partie ' + (j + 1) + ' : ' + fmt(Math.max(0, t - o[j])) + ' / ' + fmt(num(P[j].dur)) : 'aucune partie chargée'}</span><button class="btn small" type="button" data-mp="open">Vidéos…</button>`;
  };
  MP.bounds = d => { /* traits de jonction sur la frise */
    const P = MP.parts(); if (!P || P.length < 2 || !d) return '';
    return MP.offs().slice(1).map((x, i) => `<div class="pbound" style="left:${(Math.min(x / d, 1) * 100).toFixed(3)}%" title="Début de la partie ${i + 2}"></div>`).join('');
  };
  ['timeupdate', 'seeked', 'loadedmetadata'].forEach(n => v.addEventListener(n, () => { if (MP.parts()) { clearTimeout(MP._bt); MP._bt = setTimeout(MP.bar, 120); } }));

  /* ---- clics ---- */
  document.addEventListener('click', e => {
    const lk = e.target.closest && e.target.closest('[data-link]');
    if (lk && S.m && S.m.parts && (lk.dataset.link === 'ask' || lk.dataset.link === 'saved')) { e.stopImmediatePropagation(); e.preventDefault(); MP.dlg(); return; }
    const b = e.target.closest && e.target.closest('[data-mp]'); if (!b) return;
    e.stopPropagation();
    const [a, x] = String(b.dataset.mp).split(':'), i = Number(x), s = MP.ensure(); if (!s) return;
    const P = S.m.parts;
    if (a === 'open') MP.dlg();
    else if (a === 'close') { closeDlg(); MP.bar(); }
    else if (a === 'pick') { s.diag = ''; s.slot = i; document.getElementById('filepart').click(); }
    else if (a === 'multi') { s.diag = ''; document.getElementById('filepartmulti').click(); }
    else if (a === 'add') { P.push({ name: 'Partie ' + (P.length + 1), dur: 0 }); s.slot = P.length - 1; saveMatch(); MP.dlg(); document.getElementById('filepart').click(); }
    else if (a === 'link') { s.linkEdit = s.linkEdit === i ? -1 : i; s.diag = ''; MP.dlg(); }
    else if (a === 'linkok') {
      const val = (document.getElementById('mp-link') || {}).value || '', er = document.getElementById('mp-err');
      if (er) er.textContent = 'Vérification du lien auprès de Google…';
      setLink(i, val).then(msg => { if (msg) { if (er) er.innerHTML = msg; return; } s.linkEdit = -1; s.diag = ''; MP.afterChange(i); });
    }
    else if (a === 'links') { s.linksEdit = !s.linksEdit; s.diag = ''; MP.dlg(); }
    else if (a === 'linksok') {
      const raws = ((document.getElementById('mp-links') || {}).value || '').split(/\s+/).filter(x => /^https?:\/\//i.test(x));
      if (!raws.length) { s.diag = 'Colle au moins un lien (un par ligne).'; MP.dlg(); return; }
      (async () => {
        s.diag = ''; const bad = [];
        for (let k = 0; k < raws.length; k++) {
          toast('Vérification du lien ' + (k + 1) + ' sur ' + raws.length + '…', 2500);
          while (P.length <= k) P.push({ name: 'Partie ' + (P.length + 1), dur: 0 });
          const msg = await setLink(k, raws[k]); if (msg) bad.push('<b>Lien ' + (k + 1) + '</b> — ' + msg);
        }
        s.linksEdit = false; s.diag = bad.join('<br>');
        const first = P.findIndex(p => p.link); MP.afterChange(first < 0 ? 0 : first);
        if (!bad.length) toast(raws.length + ' lien' + (raws.length > 1 ? 's rangés' : ' rangé') + '.', 4000);
      })();
    }
    else if (a === 'up' || a === 'down') {
      const k = a === 'up' ? i - 1 : i + 1; if (k < 0 || k >= P.length || hasData(S.m)) return;
      [P[i], P[k]] = [P[k], P[i]]; [s.urls[i], s.urls[k]] = [s.urls[k], s.urls[i]];
      if (s.cur === i) s.cur = k; else if (s.cur === k) s.cur = i;
      saveMatch(); MP.dlg(); MP.bar(); if (S.videoReady) renderTimeline();
    }
    else if (a === 'del') {
      if (i !== P.length - 1 || P.length < 2) return;
      if (!confirm('Retirer la partie ' + (i + 1) + ' de ce match ? (La vidéo elle-même n’est pas supprimée.)')) return;
      if (s.urls[i]) { try { URL.revokeObjectURL(s.urls[i]); } catch (err) { } }
      s.urls.length = i; P.pop(); saveMatch();
      if (s.cur >= P.length) MP.go(P.length - 1, 0, false, MP.offs()[P.length - 1]);
      MP.dlg(); MP.bar(); if (S.videoReady) renderTimeline();
    }
    else if (a === 'goto') {
      if (!MP.has(i)) { MP.dlg(); return; }
      const jump = () => { if (S.videoReady || s.cur >= 0) { v.currentTime = MP.offs()[i]; } else MP.go(i, 0, false, MP.offs()[i]); };
      if (i > 0 && P.slice(0, i).some(p => !num(p.dur))) { /* le début de cette partie dépend de la durée des précédentes */
        toast('Je lis la durée des parties…', 2500);
        MP.heal().then(() => { if (P.slice(0, i).some(p => !num(p.dur))) { s.diag = 'La durée d’une partie précédente est inconnue : choisis d’abord sa vidéo (ou colle de nouveau son lien) pour pouvoir aller plus loin.'; MP.dlg(); } else jump(); });
      } else jump();
    }
  }, true);
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'filepart') { const f = t.files && t.files[0]; t.value = ''; if (f && S.m) pickOne(f); }
    else if (t.id === 'filepartmulti') { const fs = [...(t.files || [])]; t.value = ''; if (fs.length && S.m) pickMany(fs); }
  });
  document.addEventListener('DOMContentLoaded', () => { const d = document.getElementById('dlg'); if (d) d.addEventListener('close', () => d.classList.remove('mp-dlg')); });
})();
