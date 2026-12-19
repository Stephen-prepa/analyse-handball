'use strict';
/* Courbes de saison HBCCS — module commun aux 3 applis (Stats, PrepaU15, Analyse).
   ATTENTION : ce fichier est COPIÉ à l'identique dans les 3 dépôts. Toute correction doit être refaite dans les 3.
   Pas de compilation, pas de module : compatible avec les vieilles tablettes (Android 8).
   Usage : HBCourbes.mount(element, { load: function () { return Promise.resolve([ ...matchs (objets m)... ]); }, version: 'v1.0' });
   Les matchs viennent de la table Supabase stats_matchs (colonne data). */
var HBCourbes = (function () {
  var VER = 'c1.3';
  var C = { bg: '#0A1628', card: '#0E1F3D', line: '#1A3060', txt: '#C8D4E8', mut: '#8AA0C0', jaune: '#F5C400', bleu: '#5BA0F0', vert: '#2ECC71', rouge: '#E8543A', noir: '#0A1628' };
  var MOIS = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* ---------- calcul des stats d'un match ---------- */
  function overlap(a0, a1, b0, b1) { return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)); }
  function keyOf(p) { return (p.name && String(p.name).replace(/^\s+|\s+$/g, '')) || ('N°' + p.num); }
  function statsMatch(m) {
    var P = {}, byNum = {}, endG = m.g || 0, ex = m.exSec || 120;
    (m.players || []).forEach(function (p) {
      byNum[p.num] = p;
      P[p.num] = { key: keyOf(p), gk: !!p.gk, shots: 0, goals: 0, faced: 0, saves: 0, conc: 0, faced7: 0, saves7: 0, duel: 0, pd: 0, bp: 0, ints: 0, faute: 0, deux: 0, sec: 0, iv: [], win: [], on: false, since: 0 };
    });
    (m.starters || []).forEach(function (n) { if (P[n]) { P[n].on = true; P[n].since = 0; } });
    (m.events || []).forEach(function (e) {
      if (e.g > endG) endG = e.g;
      var s = P[e.pnum];
      if (e.type === 'sub') {
        if (P[e.out] && P[e.out].on) { P[e.out].iv.push([P[e.out].since, e.g]); P[e.out].on = false; }
        if (P[e.inn]) { P[e.inn].on = true; P[e.inn].since = e.g; }
      } else if (e.type === 'shot' && s) {
        if (e.gk) { s.faced++; if (e.res === 'save') s.saves++; if (e.res === 'goal') s.conc++; if (e.phase === '7 m') { s.faced7++; if (e.res === 'save') s.saves7++; } }
        else { s.shots++; if (e.res === 'goal') s.goals++; }
      } else if (e.type === 'act' && s) {
        if (e.cat === 'Défense') {
          if (e.label === 'Duel perdu') s.duel++; else if (e.label === 'Faute défensive') s.faute++; else if (e.label === 'Interception' || e.label === 'Neutralisation') s.ints++;
        } else if (e.cat === 'Attaque') {
          if (e.label === 'Passe décisive') s.pd++; else if (e.label === 'Balle perdue') s.bp++;
        }
      } else if (e.type === 'sanc' && s) {
        if (e.label === '2 minutes') { s.deux++; s.win.push([e.g, e.g + ex]); }
        if (e.label === 'Carton rouge') s.win.push([e.g, 1e9]);
      }
    });
    var t = { shots: 0, goals: 0, conc: 0, duel: 0, pd: 0, bp: 0, ints: 0, faute: 0, deux: 0, players: 0 };
    var out = [];
    for (var n in P) {
      var s2 = P[n], a = s2.iv.slice();
      if (s2.on) a.push([s2.since, endG]);
      var tt = 0;
      a.forEach(function (x) { tt += x[1] - x[0]; s2.win.forEach(function (w) { tt -= overlap(x[0], x[1], w[0], w[1]); }); });
      s2.sec = Math.max(0, tt);
      t.shots += s2.shots; t.goals += s2.goals; t.conc += s2.conc; t.duel += s2.duel; t.pd += s2.pd; t.bp += s2.bp; t.ints += s2.ints; t.faute += s2.faute; t.deux += s2.deux;
      if (s2.sec > 0 || s2.shots || s2.faced || s2.duel) t.players++;
      out.push(s2);
    }
    return { date: m.date || '', opp: m.opp || '', players: out, team: t };
  }

  /* ---------- définition des courbes : chaque valeur = n / d (d=1 pour les moyennes par match) ---------- */
  function ratio(n, d) { return { n: n, d: d }; }
  function tm(k) { return function (M) { return ratio(M.team[k], 1); }; }
  function tp(k) { return function (M) { return ratio(M.team[k], Math.max(1, M.team.players)); }; }
  function pl(k) { return function (M, p) { return ratio(p[k], 1); }; }
  var NONE = function () { return null; };
  var VUES = {
    equipe: {
      att: [
        { t: 'Réussite au tir', pc: 1, dec: 0, f: function (M) { return ratio(M.team.goals, M.team.shots); }, c: NONE, l2: '' },
        { t: 'Buts marqués par match', pc: 0, dec: 1, f: tm('goals'), c: tm('conc'), l1: 'Marqués', l2: 'Encaissés' },
        { t: 'Passes décisives par match', pc: 0, dec: 1, f: tm('pd'), c: NONE, l2: '' },
        { t: 'Balles perdues par match', pc: 0, dec: 1, bad: 1, f: tm('bp'), c: NONE, l2: '' }
      ],
      def: [
        { t: 'Buts encaissés par match', pc: 0, dec: 1, bad: 1, f: tm('conc'), c: NONE, l2: '' },
        { t: 'Duels perdus par match', pc: 0, dec: 1, bad: 1, f: tm('duel'), c: NONE, l2: '' },
        { t: 'Interceptions et neutralisations par match', pc: 0, dec: 1, f: tm('ints'), c: NONE, l2: '' },
        { t: 'Sanctions 2 min par match', pc: 0, dec: 1, bad: 1, f: tm('deux'), c: NONE, l2: '' }
      ]
    },
    joueur: {
      att: [
        { t: 'Réussite au tir', pc: 1, dec: 0, f: function (M, p) { return ratio(p.goals, p.shots); }, c: function (M) { return ratio(M.team.goals, M.team.shots); }, l2: 'Moyenne équipe' },
        { t: 'Tirs par match', pc: 0, dec: 1, f: pl('shots'), c: tp('shots'), l2: 'Moyenne équipe' },
        { t: 'Passes décisives par match', pc: 0, dec: 1, f: pl('pd'), c: tp('pd'), l2: 'Moyenne équipe' },
        { t: 'Balles perdues par match', pc: 0, dec: 1, bad: 1, f: pl('bp'), c: tp('bp'), l2: 'Moyenne équipe' }
      ],
      def: [
        { t: 'Duels perdus par match', pc: 0, dec: 1, bad: 1, f: pl('duel'), c: tp('duel'), l2: 'Moyenne équipe' },
        { t: 'Interceptions et neutralisations', pc: 0, dec: 1, f: pl('ints'), c: tp('ints'), l2: 'Moyenne équipe' },
        { t: 'Fautes défensives par match', pc: 0, dec: 1, bad: 1, f: pl('faute'), c: tp('faute'), l2: 'Moyenne équipe' },
        { t: 'Sanctions 2 min par match', pc: 0, dec: 1, bad: 1, f: pl('deux'), c: tp('deux'), l2: 'Moyenne équipe' }
      ]
    },
    gardien: [
      { t: '% d’arrêts', pc: 1, dec: 0, f: function (M, p) { return ratio(p.saves, p.faced); }, c: NONE, l2: '' },
      { t: 'Tirs subis par match', pc: 0, dec: 0, bad: 1, f: function (M, p) { return ratio(p.faced, 1); }, c: NONE, l2: '' },
      { t: 'Arrêts de 7 m', pc: 1, dec: 0, f: function (M, p) { return ratio(p.saves7, p.faced7); }, c: NONE, l2: '' },
      { t: 'Buts encaissés par match', pc: 0, dec: 1, bad: 1, f: function (M, p) { return ratio(p.conc, 1); }, c: NONE, l2: '' }
    ]
  };
  function specsFor(vue, foc) { var v = VUES[vue]; return v.att ? v[foc === 'def' ? 'def' : 'att'] : v; }

  /* ---------- regroupements ---------- */
  function isoWeek(ds) {
    var d = new Date(ds + 'T12:00:00'); if (isNaN(d.getTime())) return 0;
    var t = new Date(d.getTime()); t.setDate(t.getDate() + 4 - (t.getDay() || 7));
    var y0 = new Date(t.getFullYear(), 0, 1);
    return Math.ceil(((t - y0) / 86400000 + 1) / 7);
  }
  function groupKey(M, per, i) {
    if (per === 'semaine') return { k: M.date.slice(0, 4) + '-' + isoWeek(M.date), l: 'S' + isoWeek(M.date) };
    if (per === 'mois') { var mo = +M.date.slice(5, 7) || 1; return { k: M.date.slice(0, 7), l: MOIS[mo - 1] }; }
    return { k: 'j' + i, l: 'J' + (i + 1) };
  }
  function toValue(o, pc) { if (!o || !o.d) return null; var v = o.n / o.d; return pc ? v * 100 : v; }

  /* séries d'une courbe : tableau de { l: étiquette, v: valeur, c: valeur de comparaison } */
  function serie(matchs, vue, who, spec, per) {
    var steps = [];
    matchs.forEach(function (M, i) {
      var p = null;
      if (vue !== 'equipe') {
        p = M.players.filter(function (x) { return x.key === who && (vue === 'gardien' ? x.gk : !x.gk || true); })[0];
        if (!p) return;
      }
      var g = groupKey(M, per === 'saison' ? 'journee' : per, i);
      var a = spec.f(M, p), c = spec.c(M, p);
      steps.push({ k: g.k, l: g.l, a: a, c: c });
    });
    var res = [], idx = {}, cum = { n: 0, d: 0, cn: 0, cd: 0 };
    steps.forEach(function (s) {
      if (per === 'saison') {
        cum.n += s.a.n; cum.d += s.a.d; if (s.c) { cum.cn += s.c.n; cum.cd += s.c.d; }
        res.push({ l: s.l, v: toValue({ n: cum.n, d: cum.d }, spec.pc), c: s.c ? toValue({ n: cum.cn, d: cum.cd }, spec.pc) : null });
        return;
      }
      var r = idx[s.k];
      if (!r) { r = { l: s.l, n: 0, d: 0, cn: 0, cd: 0, hc: false }; idx[s.k] = r; res.push(r); }
      r.n += s.a.n; r.d += s.a.d; if (s.c) { r.cn += s.c.n; r.cd += s.c.d; r.hc = true; }
    });
    if (per !== 'saison') res = res.map(function (r) { return { l: r.l, v: toValue({ n: r.n, d: r.d }, spec.pc), c: r.hc ? toValue({ n: r.cn, d: r.cd }, spec.pc) : null }; });
    return res;
  }

  /* ---------- dessin ---------- */
  function fnum(x, dec, pc) { if (x == null) return '–'; var s = dec ? x.toFixed(dec).replace('.', ',') : String(Math.round(x)); return s + (pc ? '%' : ''); }
  function chart(spec, pts, l1) {
    var vals = [], i;
    for (i = 0; i < pts.length; i++) { if (pts[i].v != null) vals.push(pts[i].v); if (pts[i].c != null) vals.push(pts[i].c); }
    var h = '<div class="hbc-card"><div class="hbc-ct"><span class="hbc-t">' + esc(spec.t) + '</span><span class="hbc-lg"><span style="color:' + C.jaune + '">&#9632;</span> ' + esc(spec.l1 || l1) + (spec.l2 ? ' &nbsp;<span style="color:' + C.bleu + '">&#9632;</span> ' + esc(spec.l2) : '') + ' &nbsp;<span>- - -</span> moyenne</span></div>';
    if (!vals.length) return h + '<div class="hbc-none">Pas de données</div></div>';
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), pad = (hi - lo) * 0.18 + 0.5;
    var y0 = Math.max(0, lo - pad), y1 = hi + pad;
    if (spec.pc) y1 = Math.min(100, y1);
    var n = pts.length, X = function (k) { return 44 + (n === 1 ? 253 : k * (506 / (n - 1))); }, Y = function (v) { return 170 - (v - y0) / (y1 - y0) * 150; };
    var svg = '<svg viewBox="0 0 560 190" width="100%" height="190">';
    for (i = 0; i < 4; i++) { var gv = y0 + (y1 - y0) * i / 3; svg += '<line x1="44" x2="550" y1="' + Y(gv).toFixed(1) + '" y2="' + Y(gv).toFixed(1) + '" stroke="' + C.line + '"/><text x="38" y="' + (Y(gv) + 3).toFixed(1) + '" text-anchor="end" font-size="10" fill="' + C.mut + '">' + fnum(gv, y1 - y0 < 8 ? 1 : 0, 0) + (spec.pc ? '%' : '') + '</text>'; }
    var line = '', cmp = '', area = '', sum = 0, cnt = 0, lastI = -1;
    for (i = 0; i < n; i++) {
      if (pts[i].v != null) { line += X(i).toFixed(1) + ',' + Y(pts[i].v).toFixed(1) + ' '; sum += pts[i].v; cnt++; lastI = i; }
      if (pts[i].c != null) cmp += X(i).toFixed(1) + ',' + Y(pts[i].c).toFixed(1) + ' ';
    }
    var first = -1; for (i = 0; i < n; i++) { if (pts[i].v != null) { first = i; break; } }
    if (cnt > 1) { area = 'M' + X(first).toFixed(1) + ' 170 '; for (i = 0; i < n; i++) if (pts[i].v != null) area += 'L' + X(i).toFixed(1) + ' ' + Y(pts[i].v).toFixed(1) + ' '; area += 'L' + X(lastI).toFixed(1) + ' 170 Z'; svg += '<path d="' + area + '" fill="rgba(245,196,0,.10)"/>'; }
    if (cmp && cmp.split(' ').length > 2) svg += '<polyline points="' + cmp + '" fill="none" stroke="' + C.bleu + '" stroke-width="2" stroke-linejoin="round"/>';
    if (cnt) svg += '<line x1="44" x2="550" y1="' + Y(sum / cnt).toFixed(1) + '" y2="' + Y(sum / cnt).toFixed(1) + '" stroke="' + C.mut + '" stroke-width="1.5" stroke-dasharray="6 5"/>';
    if (cnt > 1) svg += '<polyline points="' + line + '" fill="none" stroke="' + C.jaune + '" stroke-width="3" stroke-linejoin="round"/>';
    for (i = 0; i < n; i++) {
      if (pts[i].v != null) svg += '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(pts[i].v).toFixed(1) + '" r="' + (i === lastI ? 5.5 : 3) + '" fill="' + C.jaune + '"/>';
      svg += '<text x="' + X(i).toFixed(1) + '" y="184" text-anchor="middle" font-size="10" fill="' + C.mut + '">' + esc(pts[i].l) + '</text>';
    }
    if (lastI >= 0) svg += '<text x="' + (X(lastI) - 8).toFixed(1) + '" y="' + (Y(pts[lastI].v) - 10).toFixed(1) + '" text-anchor="end" font-size="13" font-weight="700" fill="' + C.jaune + '">' + fnum(pts[lastI].v, spec.dec, spec.pc) + '</text>';
    return h + svg + '</svg></div>';
  }

  var CSS = '.hbc{background:' + C.bg + ';color:' + C.txt + ';font-family:system-ui,sans-serif;padding:12px;box-sizing:border-box}' +
    '.hbc *{box-sizing:border-box}.hbc button{font:inherit;color:' + C.txt + ';cursor:pointer;border:0;background:' + C.card + ';padding:2px 6px}' +
    '.hbc .hbc-h{font-family:"Barlow Condensed","Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:1.2px;font-weight:800}' +
    '.hbc .hbc-title{font-size:26px;color:' + C.jaune + ';margin-bottom:8px}' +
    '.hbc .hbc-row{display:flex;align-items:center;flex-wrap:wrap;margin-bottom:8px}' +
    '.hbc .hbc-seg{display:flex;background:' + C.card + ';border-radius:14px;padding:4px;border:1px solid ' + C.line + ';margin:0 14px 6px 0}' +
    '.hbc .hbc-seg button{height:38px;padding:0 16px;border-radius:10px;font-size:15px}' +
    '.hbc .on{background:' + C.jaune + '!important;color:' + C.noir + '!important}.hbc .on.fa{background:' + C.vert + '!important}.hbc .on.fd{background:#C0392B!important;color:#fff!important}' +
    '.hbc .hbc-who button{height:34px;padding:0 14px;border-radius:17px;font-size:14px;font-weight:700;margin:0 8px 6px 0;border:1px solid ' + C.line + '}' +
    '.hbc .hbc-k{display:flex;flex-wrap:wrap;margin-bottom:6px}' +
    '.hbc .hbc-kc{flex:1;min-width:140px;background:' + C.card + ';border:1px solid ' + C.line + ';border-radius:12px;padding:8px 14px;margin:0 8px 8px 0}' +
    '.hbc .hbc-kc small{display:block;font-size:11px;color:' + C.mut + ';text-transform:uppercase;letter-spacing:1px}' +
    '.hbc .hbc-kc b{font-size:28px;color:#fff;font-family:"Barlow Condensed","Arial Narrow",sans-serif}.hbc .hbc-kc i{font-style:normal;font-size:13px;font-weight:700;margin-left:8px}' +
    '.hbc .hbc-g{display:flex;flex-wrap:wrap;justify-content:space-between}' +
    '.hbc .hbc-card{width:calc(50% - 6px);flex:none;background:' + C.card + ';border:1px solid ' + C.line + ';border-radius:12px;padding:8px 12px;margin:0 0 10px 0}' +
    '.hbc .hbc-ct{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap}.hbc .hbc-t{font-family:"Barlow Condensed","Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:1px;font-weight:800;font-size:17px;color:#fff}' +
    '.hbc .hbc-lg{font-size:11px;color:' + C.mut + '}.hbc .hbc-none,.hbc .hbc-msg{color:' + C.mut + ';padding:30px 8px;text-align:center}' +
    '.hbc .hbc-ver{font-size:10px;color:' + C.mut + ';text-align:right}' +
    '@media (max-width:560px){.hbc .hbc-title{font-size:22px}.hbc .hbc-seg{margin-right:0;max-width:100%}.hbc .hbc-seg button{height:34px;padding:0 8px;font-size:12px}.hbc .hbc-card{width:100%}}';

  function mount(el, opt) {
    opt = opt || {};
    var st = { vue: 'equipe', per: 'journee', foc: 'att', who: {}, matchs: null, err: '' };
    if (!document.getElementById('hbc-css')) { var s = document.createElement('style'); s.id = 'hbc-css'; s.appendChild(document.createTextNode(CSS)); document.head.appendChild(s); }
    function names(vue) {
      var seen = {}, out = [];
      (st.matchs || []).forEach(function (M) { M.players.forEach(function (p) { if ((vue === 'gardien') === !!p.gk && !seen[p.key] && (p.sec > 0 || p.shots || p.faced || p.duel || p.pd || p.bp || p.ints)) { seen[p.key] = 1; out.push(p.key); } }); });
      return out.sort();
    }
    function seg(items, cur, attr) { return '<div class="hbc-seg">' + items.map(function (x) { return '<button class="hbc-h' + (cur === x[0] ? ' on' + (attr === 'foc' ? (x[0] === 'def' ? ' fd' : ' fa') : '') : '') + '" data-' + attr + '="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>'; }
    function draw() {
      var h = '<div class="hbc"><div class="hbc-h hbc-title">Évolution de la saison</div>';
      if (st.matchs === null) h += '<div class="hbc-msg">' + (st.err ? esc(st.err) : 'Chargement des matchs…') + '</div>';
      else if (st.matchs.length < 2) h += '<div class="hbc-msg">Pas encore assez de matchs : il en faut au moins 2 avec des stats (' + st.matchs.length + ' pour l’instant).</div>';
      else {
        var vue = st.vue, lst = vue === 'equipe' ? [] : names(vue), who = st.who[vue];
        if (vue !== 'equipe' && (!who || lst.indexOf(who) < 0)) who = st.who[vue] = lst[0] || '';
        h += '<div class="hbc-row">' + seg([['equipe', 'Équipe'], ['joueur', 'Un joueur'], ['gardien', 'Un gardien']], vue, 'vue') + seg([['journee', 'Journée'], ['semaine', 'Semaine'], ['mois', 'Mois'], ['saison', 'Saison']], st.per, 'per') + (vue !== 'gardien' ? seg([['att', 'Attaque'], ['def', 'Défense']], st.foc, 'foc') : '') + '</div>';
        if (vue !== 'equipe') h += '<div class="hbc-who">' + (lst.length ? lst.map(function (n) { return '<button class="' + (n === who ? 'on' : '') + '" data-who="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') : '<span class="hbc-lg">Aucun ' + (vue === 'gardien' ? 'gardien' : 'joueur') + ' avec des stats.</span>') + '</div>';
        var specs = specsFor(vue, st.foc), ser = specs.map(function (sp) { return serie(st.matchs, vue, who, sp, st.per); });
        var s0 = ser[0], v0 = s0.filter(function (x) { return x.v != null; }), sp0 = specs[0];
        if (!v0.length) h += '<div class="hbc-msg">Aucune donnée pour cette sélection.</div>';
        else {
          var avg = 0, best = v0[0].v; v0.forEach(function (x) { avg += x.v; if (sp0.bad ? x.v < best : x.v > best) best = x.v; }); avg /= v0.length;
          var last = v0[v0.length - 1].v, prev = v0.length > 1 ? v0[v0.length - 2].v : null, diff = prev == null ? null : last - prev;
          var good = diff != null && ((diff >= 0) !== !!sp0.bad);
          var lab = st.per === 'mois' ? 'Dernier mois' : st.per === 'semaine' ? 'Dernière semaine' : st.per === 'saison' ? 'Cumul à ce jour' : 'Dernier match';
          h += '<div class="hbc-k"><div class="hbc-kc"><small>Moyenne de la saison · ' + esc(sp0.t) + '</small><b>' + fnum(avg, sp0.dec, sp0.pc) + '</b></div>' +
            '<div class="hbc-kc"><small>' + lab + '</small><b>' + fnum(last, sp0.dec, sp0.pc) + '</b>' + (diff == null || Math.abs(diff) < 1e-9 ? '' : '<i style="color:' + (good ? C.vert : C.rouge) + '">' + (diff >= 0 ? '▲ +' : '▼ -') + fnum(Math.abs(diff), sp0.dec, sp0.pc) + '</i>') + '</div>' +
            '<div class="hbc-kc"><small>Meilleure valeur</small><b>' + fnum(best, sp0.dec, sp0.pc) + '</b></div>' +
            '<div class="hbc-kc"><small>Matchs pris en compte</small><b>' + (vue === 'equipe' ? st.matchs.length : st.matchs.filter(function (M) { return M.players.some(function (p) { return p.key === who; }); }).length) + '</b><i style="color:' + C.mut + '">sur ' + st.matchs.length + '</i></div></div>';
          h += '<div class="hbc-g">' + specs.map(function (sp, i) { return chart(sp, ser[i], vue === 'equipe' ? 'HBCCS' : who); }).join('') + '</div>';
        }
      }
      h += '<div class="hbc-ver">' + esc(opt.version || '') + ' · courbes ' + VER + '</div></div>';
      el.innerHTML = h;
    }
    el.onclick = function (ev) {
      var t = ev.target;
      while (t && t !== el && !(t.getAttribute && (t.getAttribute('data-vue') || t.getAttribute('data-per') || t.getAttribute('data-foc') || t.getAttribute('data-who') != null))) t = t.parentNode;
      if (!t || t === el || !t.getAttribute) return;
      if (t.getAttribute('data-vue')) st.vue = t.getAttribute('data-vue');
      else if (t.getAttribute('data-per')) st.per = t.getAttribute('data-per');
      else if (t.getAttribute('data-foc')) st.foc = t.getAttribute('data-foc');
      else if (t.getAttribute('data-who') != null) st.who[st.vue] = t.getAttribute('data-who');
      draw();
    };
    draw();
    Promise.resolve().then(function () { return opt.load(); }).then(function (rows) {
      var seen = {};
      var ms = (rows || []).map(function (r) { return r && r.data ? r.data : r; }).filter(function (m) { return m && m.events && m.players; });
      ms = ms.filter(function (m) { var k = m.id || Math.random(); if (seen[k]) return false; seen[k] = 1; return true; });
      st.matchs = ms.map(statsMatch).filter(function (M) { return M.team.shots + M.team.conc + M.team.duel + M.team.pd + M.team.bp + M.team.ints > 0; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      draw();
    }, function (e) { st.err = 'Impossible de lire les matchs (' + (e && e.message ? e.message : 'erreur') + ').'; draw(); });
    return { refresh: draw };
  }
  return { mount: mount, _statsMatch: statsMatch, version: VER };
})();
