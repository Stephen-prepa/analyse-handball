'use strict';
/* Page « Courbes » : évolution de la saison (équipe, joueur, gardien), à partir des matchs saisis dans l'appli Stats HBCCS.
   Le dessin est fait par courbes.js (module commun, copie identique de celui des appli Stats HBCCS et Prépa U15). */
function renderCourbes() {
  const el = $('#courbes');
  if (!el) return;
  if (typeof HBCourbes === 'undefined') { el.textContent = 'Module de courbes introuvable.'; return; }
  if (!Cloud.session) { el.innerHTML = '<div class="card"><p class="muted">Connecte-toi (Réglages) pour lire les matchs saisis dans l’appli Stats HBCCS.</p></div>'; return; }
  HBCourbes.mount(el, { version: 'v' + APP_VERSION, load: () => Cloud.rest('stats_matchs?select=data&order=updated_at.desc') });
}
