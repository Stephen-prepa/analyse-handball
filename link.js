'use strict';
/* Vidéo depuis un lien (Google Drive, Dropbox ou lien direct) */
const driveKey = () => { const k = S.settings && S.settings.driveKey; return typeof k === 'string' ? k.trim() : ''; }; /* texte seulement (une ancienne version a pu y mettre un nombre) */
/* la clé est un TEXTE : on l'enregistre telle quelle (sans espaces ni retours à la ligne) et on le confirme à l'écran */
function linkKeyHtml() {
  const k = driveKey();
  if (!k) return '✗ <b>Aucune clé enregistrée.</b> Colle-la ci-dessus.';
  const good = /^AIza[\w-]{30,}$/.test(k);
  return (good ? '✓ <b>Clé enregistrée</b> (' : '⚠ <b>Enregistrée, mais elle a un format inhabituel</b> : une clé Google commence par AIza et fait 39 caractères (') + esc(k.slice(0, 4) + '…' + k.slice(-4)) + ', ' + k.length + ' caractères).';
}
function linkKeySave(v) {
  S.settings.driveKey = String(v || '').replace(/\s+/g, ''); saveSettings();
  const el = document.getElementById('dk-st'); if (el) el.innerHTML = linkKeyHtml();
  const inp = document.getElementById('dk'); if (inp && inp.value !== S.settings.driveKey) inp.value = S.settings.driveKey;
}
document.addEventListener('input', e => { if (e.target && e.target.id === 'dk') linkKeySave(e.target.value); }); /* dès qu'on colle : pas besoin de quitter le champ */

function linkToUrl(raw) {
  raw = (raw || '').trim(); if (!raw) return { error: 'Colle un lien.' };
  let u; try { u = new URL(raw); } catch (e) { return { error: 'Ce lien n’est pas valide.' }; }
  if (!/^https?:$/.test(u.protocol)) return { error: 'Le lien doit commencer par https://' };
  if (/(^|\.)drive\.google\.com$|(^|\.)docs\.google\.com$/.test(u.hostname)) {
    const mt = /\/d\/([\w-]+)/.exec(u.pathname), id = mt ? mt[1] : u.searchParams.get('id');
    if (!id) return { error: 'Je ne trouve pas le fichier dans ce lien Google Drive. Utilise « Partager › Copier le lien » sur la vidéo.' };
    if (!driveKey()) return { error: 'Pour lire une vidéo Google Drive, il faut d’abord enregistrer une clé Google dans Réglages › Vidéo depuis un lien.', needKey: true };
    return { kind: 'Google Drive', url: 'https://www.googleapis.com/drive/v3/files/' + id + '?alt=media&key=' + encodeURIComponent(driveKey()) };
  }
  if (/(^|\.)dropbox\.com$/.test(u.hostname)) { u.searchParams.delete('dl'); u.searchParams.set('raw', '1'); return { kind: 'Dropbox', url: u.toString() }; }
  return { kind: 'Lien direct', url: u.toString() };
}

function loadVideoUrl(link) {
  const c = linkToUrl(link); if (c.error) return c;
  const v = V(), m = S.m; v.pause();
  if (S.url) URL.revokeObjectURL(S.url); S.url = null; S.videoReady = false;
  S.linkTry = { cors: true, url: c.url };
  v.crossOrigin = 'anonymous'; v.src = c.url; v.load();
  m.videoLink = link.trim(); m.videoName = c.kind === 'Lien direct' ? 'Lien direct' : 'Lien ' + c.kind; m.videoSize = null; saveMatch();
  toast('Chargement de la vidéo depuis ' + c.kind + '…', 3000);
  return c;
}
/* si le site de la vidéo refuse l'accès « CORS », on réessaie sans (la lecture marche, mais pas l'export PNG) */
document.addEventListener('DOMContentLoaded', () => {
  V().addEventListener('error', () => {
    const t = S.linkTry; if (!t || !V().getAttribute('src')) return;
    if (t.cors) { t.cors = false; const v = V(); v.removeAttribute('crossorigin'); v.src = t.url; v.load(); return; }
    S.videoReady = false; document.getElementById('novideo').hidden = false;
    const pj = S.m && S.m.parts && S.mp && S.mp.cur >= 0 && S.m.parts[S.mp.cur], pl = pj && pj.link, cur = pl || (S.m && S.m.videoLink) || '';
    if (/drive\.google\.com|docs\.google\.com/.test(cur)) { /* lien Drive : on demande à Google pourquoi, et on l'affiche */
      toast('Google refuse de lire cette vidéo : je cherche pourquoi…', 4000);
      if (pl) { const n = S.mp.cur + 1; linkDiag(pl, true).then(r => { S.mp.diag = '<b>Partie ' + n + '</b> — ' + r.html + (r.ok ? '' : '<br>En attendant : choisis cette partie depuis « Fichiers › Drive » (bouton Changer) : elle est lue sur l’appareil.'); MP.dlg(); }); return; }
      linkDiag(S.m.videoLink, true).then(r => { dlgLink(); const o = document.getElementById('lk-test'); if (!o) return; o.style.color = r.ok ? 'var(--green, #3DDC97)' : 'var(--red)';
        o.innerHTML = r.html + (r.ok ? '' : '<br>En attendant : « Choisir la vidéo du match › Fichiers › Drive » la charge sur l’appareil.'); });
      return;
    }
    toast('Impossible de lire ce lien. Vérifie qu’il est partagé (« toute personne disposant du lien ») et que c’est bien une vidéo MP4.', 6000);
  });
  V().addEventListener('loadedmetadata', () => { if (S.linkTry && !S.linkTry.cors && !S.pngToast) { S.pngToast = 1; toast('Vidéo lue depuis un lien : l’export « Image PNG » des annotations ne sera pas disponible.', 5000); } });
});

function dlgLink() {
  const m = S.m; if (!m) return;
  openDlg(`<h2>Ouvrir la vidéo depuis un lien</h2>
    <p class="hint">Colle un lien de partage <b>Google Drive</b> ou <b>Dropbox</b>, ou le lien direct d’un fichier vidéo (MP4). La vidéo se lit en continu, sans être stockée sur l’appareil.</p>
    <div class="list-row"><input id="lk-url" type="url" placeholder="https://drive.google.com/file/d/…" value="${esc(m.videoLink || '')}" aria-label="Lien de la vidéo"></div>
    <p id="lk-key" class="hint">${driveKey() ? linkKeyHtml() + ' <span class="muted">(sur cet appareil)</span>' : '✗ <b>Aucune clé Google enregistrée</b> sur cet appareil : colle-la dans Réglages › Vidéo depuis un lien › Clé Google.'}</p>
    <p id="lk-err" class="hint" style="color:var(--red)"></p>
    <p id="lk-test" class="hint"></p>
    <p class="hint">Google Drive : clic droit sur la vidéo › Partager › « Toute personne disposant du lien » (lecteur), puis Copier le lien. Attention : toute personne qui a ce lien peut voir la vidéo.</p>
    <div class="btnrow"><button class="btn primary" type="button" data-link="go">Lire cette vidéo</button><button class="btn" type="button" data-link="test">Tester la clé et le lien</button><button class="btn" type="button" data-act="closedlg">Annuler</button></div>`);
  setTimeout(() => { const i = document.getElementById('lk-url'); if (i) i.focus(); }, 50);
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-link]'); if (!b || !S.m) return;
  const a = b.dataset.link;
  if (a === 'ask') dlgLink();
  else if (a === 'saved') { const r = loadVideoUrl(S.m.videoLink || ''); if (r.error) { dlgLink(); const er = document.getElementById('lk-err'); if (er) er.textContent = r.error; } }
  else if (a === 'test') linkTest();
  else if (a === 'go') { const r = loadVideoUrl(document.getElementById('lk-url').value); if (r.error) document.getElementById('lk-err').textContent = r.error; else closeDlg(); }
});

/* interroge Google pour la clé + le fichier ; renvoie { ok, html } avec la raison exacte d'un refus (clé, API désactivée, adresse de l'app, partage…) */
const LINK_MEDIA_ERR = { 1: 'lecture interrompue', 2: 'erreur réseau pendant le chargement', 3: 'décodage impossible (codec non pris en charge par cet appareil, ex. vidéo HEVC/H.265)', 4: 'source refusée ou format non reconnu (le serveur a répondu autre chose qu’une vidéo, ou l’adresse de l’app n’est pas autorisée pour la lecture)' };
function linkProbe(id, key) {
  return new Promise(res => {
    const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.setAttribute('playsinline', ''); let done = false;
    const fin = (ok, h) => { if (done) return; done = true; clearTimeout(tm); try { v.removeAttribute('src'); v.load(); } catch (e) { } res({ ok, html: h }); };
    const hevc = v.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"') ? 'oui' : 'non', h264 = v.canPlayType('video/mp4; codecs="avc1.640028"') ? 'oui' : 'non';
    const tm = setTimeout(() => fin(false, '✗ <b>Test de lecture : pas de réponse en 20 s</b> (réseau lent ou bloqué). Lecture H.264 : ' + h264 + ' · H.265 : ' + hevc + '.'), 20000);
    v.addEventListener('loadedmetadata', () => fin(true, '✓ <b>Test de lecture réussi</b> : ' + v.videoWidth + '×' + v.videoHeight + ', ' + Math.round(v.duration) + ' s. Appuie sur « Lire cette vidéo ».'));
    v.addEventListener('error', async () => {
      const c = v.error ? v.error.code : 0, base = '✗ <b>Test de lecture refusé</b> : code ' + c + ' — ' + (LINK_MEDIA_ERR[c] || 'inconnu') + '.<br><span class="muted">Cet appareil lit le H.264 : ' + h264 + ' · le H.265 (HEVC) : ' + hevc + '.</span>';
      let more = '';
      try { /* on redemande les 1ers octets pour lire la vraie réponse de Google */
        const r = await fetch('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media&supportsAllDrives=true&key=' + encodeURIComponent(key), { headers: { Range: 'bytes=0-1023' } });
        if (r.ok) { const ct = r.headers.get('content-type') || '?'; more = '<br>Google répond <b>' + r.status + '</b> (type : ' + esc(ct) + ') : l’accès marche, donc le blocage vient du lecteur vidéo de l’appareil ou du format.'; }
        else {
          const j = await r.json().catch(() => ({})), e = j.error || {}, why = ((e.errors && e.errors[0] && e.errors[0].reason) || '') + ' ' + (e.status || '') + ' ' + (e.message || '');
          if (/downloadQuotaExceeded|quota|rateLimit|userRateLimit|dailyLimit/i.test(why)) more = '<br>🔴 <b>Google a bloqué ce fichier : trop de lectures en peu de temps</b> (limite par fichier, ~24 h). Ce n’est pas ta clé. Solutions : attendre demain, ou faire une <b>copie du fichier</b> dans Drive (clic droit › Créer une copie), la partager et coller le nouveau lien.';
          else if (/cannotDownloadFile|download.*restrict|copyRequiresWriterPermission/i.test(why)) more = '<br>🔴 <b>Le propriétaire a interdit le téléchargement</b> pour ce fichier (Partager › roue dentée › cocher « Les lecteurs peuvent télécharger »).';
          else if (/referer|referrer/i.test(why)) more = '<br>🔴 <b>La clé refuse l’adresse de l’app</b> pour la lecture : ajoute <b>' + esc(location.origin) + '/*</b> dans les restrictions de la clé.';
          else more = '<br>🔴 Google répond <b>' + r.status + '</b> : ' + esc((e.message || why).trim().slice(0, 200));
        }
      } catch (err) { more = '<br>(Je n’ai pas pu lire la réponse détaillée de Google depuis le navigateur.)'; }
      fin(false, base + more);
    });
    v.src = 'https://www.googleapis.com/drive/v3/files/' + id + '?alt=media&key=' + encodeURIComponent(key); v.load();
  });
}
async function linkDiag(raw, probe) {
  raw = (raw || '').trim(); let id = null;
  try { const u = new URL(raw), mt = /\/d\/([\w-]+)/.exec(u.pathname); id = mt ? mt[1] : u.searchParams.get('id'); } catch (e) { }
  if (!id) return { ok: false, html: 'Colle d’abord un lien Google Drive (« Partager › Copier le lien »).' };
  const key = driveKey(); if (!key) return { ok: false, html: 'Aucune clé enregistrée : colle-la dans Réglages › Vidéo depuis un lien › Clé Google.' };
  try {
    const r = await fetch('https://www.googleapis.com/drive/v3/files/' + id + '?fields=name,mimeType,size&supportsAllDrives=true&key=' + encodeURIComponent(key));
    const j = await r.json().catch(() => ({})), e = j.error || {}, why = ((e.errors && e.errors[0] && e.errors[0].reason) || '') + ' ' + (e.status || '') + ' ' + (e.message || '') + ' ' + JSON.stringify(e.details || '');
    if (r.ok && probe) { /* même lecture que l'app, sur une vidéo « sonde » : on relève le code d'erreur exact du lecteur */
      const pr = await linkProbe(id, key), mo = j.size ? ' · ' + Math.round(j.size / 1048576) + ' Mo' : '';
      return { ok: pr.ok, html: '✓ Clé et fichier OK : « ' + esc(j.name || '') + ' »' + mo + '.<br>' + pr.html };
    }
    if (r.ok) { const mo = j.size ? ' · ' + Math.round(j.size / 1048576) + ' Mo' : ''; return { ok: true, html: '✓ <b>La clé fonctionne</b> et le fichier est accessible : « ' + esc(j.name || '') + ' »' + mo + '. ' + (/video/.test(j.mimeType || '') ? '' : '<br>⚠ Ce fichier n’est pas reconnu comme une vidéo (' + esc(j.mimeType || '?') + ').') }; }
    if (/referer|referrer|HTTP_REFERRER/i.test(why)) return { ok: false, html: '✗ <b>La clé refuse l’adresse de l’app.</b> Dans la console Google Cloud : ta clé › Restrictions relatives aux applications › Sites web › ajoute <b>' + esc(location.origin) + '/*</b> (ou choisis « Aucune » pour tester).' };
    if (/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(why)) return { ok: false, html: '✗ <b>L’API Google Drive n’est pas activée</b> pour ce projet : console Google Cloud › API et services › Bibliothèque › « Google Drive API » › Activer.' };
    if (/API key not valid|keyInvalid|API_KEY_INVALID|badRequest/i.test(why)) return { ok: false, html: '✗ <b>La clé n’est pas valide</b> : elle est mal collée (espace, caractère en trop) ou supprimée. Elle doit commencer par AIza.' };
    if (r.status === 404 || /notFound/i.test(why)) return { ok: false, html: '✗ <b>Fichier introuvable.</b> Vérifie le lien, et que la vidéo est partagée en « Toute personne disposant du lien ».' };
    if (r.status === 403) return { ok: false, html: '✗ <b>Accès refusé par Google</b> (' + esc((e.message || '').slice(0, 160)) + '). Vérifie le partage du fichier et les restrictions de la clé (API : Google Drive API).' };
    return { ok: false, html: '✗ Réponse inattendue de Google (' + r.status + ') : ' + esc((e.message || '').slice(0, 160)) };
  } catch (err) { return { ok: false, html: '✗ Pas de réponse de Google : réseau coupé, ou la clé est restreinte à une adresse qui n’est pas celle de l’app (essaie « Aucune » restriction pour tester).' }; }
}
async function linkTest() {
  const out = document.getElementById('lk-test'), er = document.getElementById('lk-err'); if (!out) return; if (er) er.textContent = '';
  out.style.color = 'var(--text)'; out.innerHTML = 'Test en cours…';
  const r = await linkDiag(document.getElementById('lk-url').value, true);
  out.style.color = r.ok ? 'var(--green, #3DDC97)' : 'var(--red)'; out.innerHTML = r.html;
}
function linkCard() {
  return `<div class="card"><div class="card-h"><h2>Vidéo depuis un lien</h2></div>
    <p class="hint">Pour lire une vidéo Google Drive sans la télécharger, l’app a besoin d’une « clé Google » gratuite (à créer une seule fois). Dropbox et les liens directs n’en ont pas besoin.</p>
    <div class="list-row"><label for="dk" style="width:110px">Clé Google</label><input id="dk" type="text" value="${esc(S.settings.driveKey || '')}" data-set="driveKey" placeholder="AIza…" autocapitalize="off" autocomplete="off" spellcheck="false"></div>
    <p id="dk-st" class="hint">${linkKeyHtml()}</p>
    <details class="mdet"><summary>Comment créer la clé (5 minutes, sans code)</summary>
      <ol class="hint" style="padding-left:20px;line-height:1.6">
        <li>Ouvre <b>console.cloud.google.com</b> et connecte-toi avec ton compte Google.</li>
        <li>En haut, « Sélectionner un projet » › « Nouveau projet » › nomme-le « Analyse handball » › Créer.</li>
        <li>Menu ☰ › « API et services » › « Bibliothèque » › cherche <b>Google Drive API</b> › Activer.</li>
        <li>« API et services » › « Identifiants » › « Créer des identifiants » › <b>Clé API</b>.</li>
        <li>Conseillé : clique sur la clé › « Restrictions relatives aux applications » › « Sites web » › ajoute l’adresse de ton app › « Restreindre la clé » › Google Drive API › Enregistrer.</li>
        <li>Copie la clé et colle-la ci-dessus.</li>
      </ol></details>
    <p class="hint">Les vidéos doivent être partagées par lien (« toute personne disposant du lien »). Ce sont des images de mineurs : ne partage ce lien qu’avec les personnes concernées.</p></div>`;
}
