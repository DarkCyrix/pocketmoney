/** =====================================================================
 *  PocketMoney — pont entre l'appli HTML et Google Sheets
 *  ---------------------------------------------------------------------
 *  À coller dans la feuille Google :  Extensions → Apps Script,
 *  puis  Déployer → Nouveau déploiement → Application Web
 *        - Exécuter en tant que : Moi
 *        - Qui peut accéder : Tout le monde
 *  et copier l'URL finissant par /exec dans l'appli.
 *
 *  Structure de la feuille :
 *   - onglet "comptes"      : id | nom | montant_mensuel | couleur | actif
 *   - onglet "versements"   : uid | id_enfant | montant | date_debut | date_fin | commentaire
 *   - un onglet par enfant, nommé d'après la colonne "id" (ex. "sarah") :
 *                             uid | date | montant | categorie | commentaire
 *
 *  Le versement mensuel est une REGLE, pas une transaction : l'appli la calcule
 *  elle-même (crédit le 1er de chaque mois, entre date_debut et date_fin).
 *  Rien n'est à écrire dans l'onglet de l'enfant pour l'argent de poche.
 *
 *  Le script crée les onglets et les en-têtes manquants ; il n'efface jamais
 *  ce qui existe déjà. Les montants sont des nombres (négatif = retrait).
 *
 *  INITIALIZER LA FEUILLE D'UN COUP :
 *    - dans l'appli :  Réglages → « Initialiser la feuille »
 *    - ou dans un navigateur :  <URL .../exec>?action=init
 *  Cela crée les onglets comptes + versements + un onglet par enfant, et ajoute
 *  les versements mensuels de départ (voir PM.SEED plus bas). L'opération est
 *  idempotente : on peut la lancer plusieurs fois, rien n'est dupliqué ni effacé.
 *  ===================================================================== */

var PM = {
  COMPTES: 'comptes',
  COMPTES_COLS: ['id', 'nom', 'montant_mensuel', 'couleur', 'actif'],
  VERSEMENTS: 'versements',
  VERSEMENTS_COLS: ['uid', 'id_enfant', 'montant', 'date_debut', 'date_fin', 'commentaire'],
  TX_COLS: ['uid', 'date', 'montant', 'categorie', 'commentaire'],
  IGNORE_TABS: ['comptes', 'versements', 'config'],
  DATE_FORMAT: "yyyy-MM-dd'T'HH:mm",
  VERSION: '1.2',

  /* Données créées par l'action "init" quand la feuille est vide (à modifier ici au besoin). */
  SEED: {
    comptes: [
      { id: 'sarah',   nom: 'Sarah',   couleur: '#14b8a6' },   /* bleu turquoise */
      { id: 'clement', nom: 'Clément', couleur: '#dc2626' }    /* rouge */
    ],
    versements: [
      { id: 'sarah',   uid: 'v_seed_sarah',   montant: 20, date_debut: '2027-01-01', date_fin: '', commentaire: '' },
      { id: 'clement', uid: 'v_seed_clement', montant: 15, date_debut: '2027-01-01', date_fin: '', commentaire: '' }
    ]
  }
};

/* ---------------- Point d'entrée ---------------- */
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.action) return out_(handle_(p, 'GET'));
  var info = read_();
  info.message = 'PocketMoney is up / fonctionne \u00b7 send your requests as POST (JSON) \u00b7 to create the sheet structure open this URL followed by ?action=init';
  info.m = 'GET';
  return out_(info);
}

function doPost(e) {
  var p = {};
  try { p = JSON.parse((e.postData && e.postData.contents) || '{}'); }
  catch (err) { return out_({ ok: false, m: 'POST', error: 'Demande illisible : ' + err.message }); }
  return out_(handle_(p, 'POST'));
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

var WRITE_ACTIONS = ['add', 'update', 'delete', 'addAccount', 'updateAccount', 'deleteAccount',
                     'addVersement', 'updateVersement', 'deleteVersement', 'setup', 'init'];

function handle_(p, method) {
  var action = String(p.action || 'read');
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    if (WRITE_ACTIONS.indexOf(action) >= 0) { lock.waitLock(20000); locked = true; }
    var res;
    if (action === 'read') res = read_();
    else if (action === 'ping') res = { ok: true, spreadsheet: sheetInfo_() };
    else if (action === 'setup') res = setup_();
    else if (action === 'init') res = initSheet_(p);
    else if (action === 'add') res = addTx_(p);
    else if (action === 'update') res = updateTx_(p);
    else if (action === 'delete') res = deleteTx_(p);
    else if (action === 'addAccount') res = addAccount_(p);
    else if (action === 'updateAccount') res = updateAccount_(p);
    else if (action === 'deleteAccount') res = deleteAccount_(p);
    else if (action === 'addVersement') res = addVersement_(p);
    else if (action === 'updateVersement') res = updateVersement_(p);
    else if (action === 'deleteVersement') res = deleteVersement_(p);
    else res = { ok: false, error: 'Action inconnue : ' + action };

    if (res.ok && locked) { try { CacheService.getScriptCache().remove('pm_read_' + ss().getId()); } catch (e) {} }
    res.m = method;
    res.version = PM.VERSION;
    return res;
  } catch (err) {
    return { ok: false, m: method, error: String((err && err.message) || err) };
  } finally {
    if (locked) { try { lock.releaseLock(); } catch (e) {} }
  }
}

/* ---------------- Lecture ---------------- */
function read_() {
  var cache = CacheService.getScriptCache();
  var key = 'pm_read_' + ss().getId();
  var hit = null;
  try { hit = cache.get(key); } catch (e) {}
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }

  var accounts = readAccounts_();
  var transactions = [];
  accounts.forEach(function (a) {
    var sh = tabForId_(a.id, false);
    if (!sh) { a.ongletManquant = true; return; }
    readTx_(sh).forEach(function (r) { r.enfant = a.id; transactions.push(r); });
  });
  var data = {
    ok: true,
    accounts: accounts,
    transactions: transactions,
    versements: readVersements_(),
    spreadsheet: sheetInfo_(),
    syncedAt: new Date().toISOString()
  };
  try { cache.put(key, JSON.stringify(data), 15); } catch (e) {}   // feuille trop volumineuse : tant pis, on renvoie sans cache
  return data;
}

function readAccounts_() {
  var sh = sheetByName_(PM.COMPTES, false);
  if (!sh) { try { sh = ss().insertSheet(PM.COMPTES); } catch (e) { return []; } }
  ensureHeader_(sh, PM.COMPTES_COLS);
  var cols = headerMap_(sh);
  var last = sh.getLastRow();
  var out = [];
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, Math.max(1, sh.getLastColumn())).getValues();
    vals.forEach(function (r) {
      var nom = String(cols.nom != null ? r[cols.nom] : '').trim();
      var id = slug_(String(cols.id != null ? r[cols.id] : '') || nom);
      if (!id || id === 'enfant' && !nom) return;
      var actifRaw = cols.actif != null ? String(r[cols.actif] || '').toLowerCase() : '';
      out.push({
        id: id,
        nom: nom || id,
        montant: Math.round((num_(cols.montant_mensuel != null ? r[cols.montant_mensuel] : 0) || 0) * 100),
        couleur: String(cols.couleur != null ? r[cols.couleur] : '') || '#0ea5e9',
        actif: ['non', 'false', '0', 'faux', 'inactif'].indexOf(actifRaw) < 0
      });
    });
  }
  if (out.length) return out.filter(function (a) { return a.actif; });

  /* Aucun compte déclaré : on reprend les onglets existants (ex. un onglet "Léo" créé à la main). */
  var palette = ['#e11d48', '#f97316', '#f59e0b', '#22c55e', '#0ea5e9', '#2563eb', '#7c3aed', '#db2777'];
  var i = 0;
  ss().getSheets().forEach(function (s) {
    var name = s.getName();
    if (PM.IGNORE_TABS.indexOf(name.toLowerCase()) >= 0 || /^archive_/i.test(name)) return;
    out.push({ id: slug_(name), nom: name, montant: 0, couleur: palette[i++ % palette.length], actif: true,
               autoDetecte: true });
  });
  return out;
}

function readTx_(sh) {
  ensureTxHeader_(sh);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var cols = headerMap_(sh);
  var vals = sh.getRange(2, 1, last - 1, Math.max(1, sh.getLastColumn())).getValues();
  var out = [];
  vals.forEach(function (r, i) {
    var raw = cols.montant != null ? r[cols.montant] : r[2];
    if (raw === '' || raw === null || raw === undefined) return;
    var v = num_(raw);
    if (v === null) return;                       // ligne vide ou non monétaire : ignorée
    out.push({
      uid: String(cols.uid != null && r[cols.uid] !== '' && r[cols.uid] != null ? r[cols.uid] : 'row' + (i + 2)),
      date: dateStr_(cols.date != null ? r[cols.date] : r[1]),
      montant: v,
      categorie: cols.categorie != null ? String(r[cols.categorie] || '') : '',
      commentaire: cols.commentaire != null ? String(r[cols.commentaire] || '') : ''
    });
  });
  return out;
}

/* ---------------- Écritures : transactions ---------------- */
function addTx_(p) {
  var sh = tabForId_(p.enfant, true);
  if (!sh) return { ok: false, error: 'Onglet introuvable pour « ' + p.enfant + ' »' };
  ensureTxHeader_(sh);
  var cols = headerMap_(sh);
  var v = num_(p.montant);
  if (v === null || v === 0) return { ok: false, error: 'Montant invalide' };
  var row = blankRow_(sh);
  put_(row, cols, 'uid', String(p.uid || uid_()));
  put_(row, cols, 'date', String(p.date || nowIso_()));
  put_(row, cols, 'montant', v);
  put_(row, cols, 'categorie', String(p.categorie || ''));
  put_(row, cols, 'commentaire', String(p.commentaire || ''));
  sh.appendRow(row);
  return { ok: true, uid: row[cols.uid != null ? cols.uid : 0] };
}

function updateTx_(p) {
  var sh = tabForId_(p.enfant, false);
  if (!sh) return { ok: false, error: 'Onglet introuvable' };
  var row = findRow_(sh, p.uid);
  if (row < 0) return { ok: false, error: 'Transaction introuvable dans l\'onglet « ' + sh.getName() + ' »' };
  var cols = headerMap_(sh);
  if (p.date) sh.getRange(row, idx_(cols, 'date', 2)).setValue(String(p.date));
  if (p.montant != null && p.montant !== '') {
    var v = num_(p.montant);
    if (v === null) return { ok: false, error: 'Montant invalide' };
    sh.getRange(row, idx_(cols, 'montant', 3)).setValue(v);
  }
  if (p.categorie != null && cols.categorie != null) sh.getRange(row, cols.categorie + 1).setValue(String(p.categorie));
  if (p.commentaire != null && cols.commentaire != null) sh.getRange(row, cols.commentaire + 1).setValue(String(p.commentaire));
  return { ok: true };
}

function deleteTx_(p) {
  var sh = tabForId_(p.enfant, false);
  if (!sh) return { ok: false, error: 'Onglet introuvable' };
  var row = findRow_(sh, p.uid);
  if (row < 0) return { ok: false, error: 'Transaction introuvable' };
  sh.deleteRow(row);
  return { ok: true };
}

/* ---------------- Versements mensuels (règles) ---------------- */
function readVersements_() {
  var sh = sheetByName_(PM.VERSEMENTS, false);
  if (!sh) return [];
  if (sh.getLastRow() < 1) return [];                 // onglet créé mais vide : rien à lire
  ensureHeader_(sh, PM.VERSEMENTS_COLS);
  var cols = headerMap_(sh);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, Math.max(1, sh.getLastColumn())).getValues();
  var out = [];
  vals.forEach(function (r, i) {
    var ci = cols.id_enfant != null ? cols.id_enfant : cols.enfant;   // accepte "id_enfant" ou "enfant"
    var id = String(ci != null ? r[ci] : '').trim();
    var v = num_(cols.montant != null ? r[cols.montant] : r[2]);
    if (!id || v === null || v === 0) return;         // ligne vide ou incomplète : ignorée
    out.push({
      uid: String(cols.uid != null && r[cols.uid] ? r[cols.uid] : 'v' + (i + 2)),
      enfant: id,
      montant: Math.round(v * 100),
      debut: dateOnly_(cols.date_debut != null ? r[cols.date_debut] : null),
      fin: (cols.date_fin != null && r[cols.date_fin] !== '' && r[cols.date_fin] != null) ? dateOnly_(r[cols.date_fin]) : null,
      commentaire: cols.commentaire != null ? String(r[cols.commentaire] || '') : ''
    });
  });
  return out;
}

function addVersement_(p) {
  var id = slug_(p.enfant);
  if (!id) return { ok: false, error: 'Enfant inconnu' };
  var v = num_(p.montant);
  if (v === null || v === 0) return { ok: false, error: 'Montant invalide' };
  var sh = sheetByName_(PM.VERSEMENTS, true);
  ensureHeader_(sh, PM.VERSEMENTS_COLS);
  var cols = headerMap_(sh);
  var row = blankRow_(sh);
  put_(row, cols, 'uid', String(p.uid || uid_()));
  put_(row, cols, 'id_enfant', id);
  put_(row, cols, 'montant', v);
  put_(row, cols, 'date_debut', String(p.debut || '').slice(0, 10));
  put_(row, cols, 'date_fin', String(p.fin || '').slice(0, 10));
  put_(row, cols, 'commentaire', String(p.commentaire || ''));
  sh.appendRow(row);
  return { ok: true, uid: row[cols.uid != null ? cols.uid : 0] };
}

function updateVersement_(p) {
  var loc = findVersement_(p.uid);
  if (!loc) return { ok: false, error: 'Versement introuvable' };
  var cols = loc.cols, sh = loc.sh, row = loc.row;
  if (p.enfant != null) sh.getRange(row, idx_(cols, 'id_enfant', 2)).setValue(slug_(p.enfant));
  if (p.montant != null && p.montant !== '') {
    var v = num_(p.montant); if (v === null) return { ok: false, error: 'Montant invalide' };
    sh.getRange(row, idx_(cols, 'montant', 3)).setValue(v);
  }
  if (p.debut != null && cols.date_debut != null) sh.getRange(row, cols.date_debut + 1).setValue(String(p.debut).slice(0, 10));
  if (cols.date_fin != null) {
    sh.getRange(row, cols.date_fin + 1).setValue(p.fin ? String(p.fin).slice(0, 10) : '');   // vide = sans date de fin
  }
  if (p.commentaire != null && cols.commentaire != null) sh.getRange(row, cols.commentaire + 1).setValue(String(p.commentaire));
  return { ok: true };
}

function deleteVersement_(p) {
  var loc = findVersement_(p.uid);
  if (!loc) return { ok: false, error: 'Versement introuvable' };
  loc.sh.deleteRow(loc.row);
  return { ok: true };
}

function findVersement_(uid) {
  if (!uid) return null;
  var sh = sheetByName_(PM.VERSEMENTS, false);
  if (!sh || sh.getLastRow() < 2) return null;
  ensureHeader_(sh, PM.VERSEMENTS_COLS);
  var cols = headerMap_(sh), last = sh.getLastRow();
  var col = sh.getRange(2, 1, last - 1, Math.max(1, sh.getLastColumn())).getDisplayValues();
  for (var i = 0; i < col.length; i++) {
    var u = cols.uid != null ? String(col[i][cols.uid]) : '';
    if (u === String(uid)) return { sh: sh, cols: cols, row: i + 2 };
    if (!u && /^v(\d+)$/.exec(String(uid)) && parseInt(RegExp.$1, 10) === i + 2) return { sh: sh, cols: cols, row: i + 2 };
  }
  return null;
}

/* ---------------- Écritures : comptes ---------------- */
/* Initialisation complète et idempotente de la feuille :
   comptes + versements + un onglet par enfant, puis versements mensuels de départ.
   Appelé par l'appli (Réglages → Initialiser la feuille) ou par ?action=init dans un navigateur.
   Options : p.comptes = [{id,nom,couleur}], p.versements = [{id|enfant,montant,date_debut,date_fin,commentaire,uid}]
             p.seed = false pour ne rien ajouter comme données de départ. */
function initSheet_(p) {
  var rep = { ok: true, onglets: [], comptes: [], versements: [], dejaLa: [], spreadsheet: sheetInfo_() };

  var sh = sheetByName_(PM.COMPTES, true);
  ensureHeader_(sh, PM.COMPTES_COLS);
  var vs = sheetByName_(PM.VERSEMENTS, true);
  ensureHeader_(vs, PM.VERSEMENTS_COLS);

  var accounts = readAccounts_();
  var wantedAccounts = (p && p.comptes != null) ? p.comptes : (p && p.seed === false ? [] : PM.SEED.comptes);
  var seedVe = (p && p.versements != null) ? p.versements : (p && p.seed === false ? [] : PM.SEED.versements);

  /* 1. Les comptes de départ manquants sont ajoutés (un compte déjà là n'est jamais touché). */
  if (wantedAccounts && wantedAccounts.length) {
    var colsC = headerMap_(sh);
    wantedAccounts.forEach(function (a) {
      var id = slug_(a.id || a.nom);
      var nom = String(a.nom || a.id || id).trim();
      var deja = accounts.filter(function (x) { return x.id === id; });
      if (deja.length) { rep.dejaLa.push('compte ' + id); return; }
      var row = blankRow_(sh);
      put_(row, colsC, 'id', id);
      put_(row, colsC, 'nom', nom);
      put_(row, colsC, 'montant_mensuel', '');
      put_(row, colsC, 'couleur', String(a.couleur || '#0ea5e9'));
      put_(row, colsC, 'actif', 'oui');
      sh.appendRow(row);
      rep.comptes.push(id + ' (' + nom + ')');
    });
    if (rep.comptes.length) accounts = readAccounts_();
  } else {
    accounts.forEach(function (a) { rep.dejaLa.push('compte ' + a.id); });
  }

  /* 2. Un onglet par enfant, avec les en-têtes des mouvements. */
  accounts.forEach(function (a) {
    var t = tabForId_(a.id, true);
    if (t) { ensureTxHeader_(t); rep.onglets.push(t.getName()); }
  });

  /* 3. Les versements mensuels de départ, sans jamais dupliquer. */
  var existing = readVersements_();
  var usedUids = {};
  existing.forEach(function (r) { usedUids[String(r.uid)] = 1; });
  (seedVe || []).forEach(function (v) {
    var id = slug_(v.id || v.enfant);
    var ve = num_(v.montant == null ? v.montant_mensuel : v.montant);
    if (!id || ve === null || ve === 0) return;
    var debut = String(v.date_debut || v.debut || '').slice(0, 10);
    var fin = String(v.date_fin || v.fin || '').slice(0, 10);
    var uid = String(v.uid || ('v_seed_' + id));
    var same = existing.filter(function (r) {
      return slug_(r.enfant) === id && Math.round(r.montant) === Math.round(ve * 100) &&
             String(r.debut || '').slice(0, 10) === debut && String(r.fin || '').slice(0, 10) === fin;
    });
    if (same.length) { rep.dejaLa.push('versement ' + id + ' ' + ve + ' €'); return; }
    var colsV = headerMap_(vs);
    var row = blankRow_(vs);
    put_(row, colsV, 'uid', usedUids[uid] ? uid_() : uid);
    put_(row, colsV, 'id_enfant', id);
    put_(row, colsV, 'montant', ve);
    put_(row, colsV, 'date_debut', debut);
    put_(row, colsV, 'date_fin', fin);
    put_(row, colsV, 'commentaire', String(v.commentaire || ''));
    vs.appendRow(row);
    existing.push({ enfant: id, montant: ve * 100, debut: debut, fin: fin });
    rep.versements.push(id + ' : ' + ve + ' € / mois dès ' + (debut || 'le début'));
  });

  try { CacheService.getScriptCache().remove('pm_read_' + ss().getId()); } catch (e) {}
  rep.message = rep.onglets.length + ' onglet(s) prêt(s) · ' + rep.comptes.length + ' compte(s) créé(s) · '
              + rep.versements.length + ' versement(s) ajouté(s) · ' + rep.dejaLa.length + ' élément(s) déjà présent(s)';
  return rep;
}

function setup_() {
  var sh = sheetByName_(PM.COMPTES, false) || ss().insertSheet(PM.COMPTES);
  ensureHeader_(sh, PM.COMPTES_COLS);
  var vs = sheetByName_(PM.VERSEMENTS, false) || ss().insertSheet(PM.VERSEMENTS);
  ensureHeader_(vs, PM.VERSEMENTS_COLS);
  return { ok: true, spreadsheet: sheetInfo_() };
}

function addAccount_(p) {
  var nom = String(p.nom || '').trim();
  if (!nom) return { ok: false, error: 'Prénom requis' };
  var id = slug_(p.id || nom);
  var existing = readAccounts_();
  for (var i = 0; i < existing.length; i++) if (existing[i].id === id) return { ok: false, error: 'Le compte « ' + id + ' » existe déjà' };
  if (tabForId_(id, false)) id = slug_(id + '-' + (existing.length + 1));

  var sh = sheetByName_(PM.COMPTES, false) || ss().insertSheet(PM.COMPTES);
  ensureHeader_(sh, PM.COMPTES_COLS);
  var cols = headerMap_(sh);
  var row = blankRow_(sh);
  put_(row, cols, 'id', id);
  put_(row, cols, 'nom', nom);
  put_(row, cols, 'montant_mensuel', num_(p.montant) || 0);
  put_(row, cols, 'couleur', String(p.couleur || '#0ea5e9'));
  put_(row, cols, 'actif', 'oui');
  sh.appendRow(row);

  var tsh = ss().insertSheet(id.slice(0, 30));
  ensureTxHeader_(tsh);
  return { ok: true, id: id, onglet: tsh.getName() };
}

function updateAccount_(p) {
  var sh = sheetByName_(PM.COMPTES, false);
  if (!sh) return { ok: false, error: 'Onglet « comptes » introuvable' };
  ensureHeader_(sh, PM.COMPTES_COLS);
  var cols = headerMap_(sh);
  var last = sh.getLastRow();
  if (last < 2) return { ok: false, error: 'Aucun compte dans l\'onglet comptes' };
  var vals = sh.getRange(2, 1, last - 1, Math.max(1, sh.getLastColumn())).getValues();
  var target = -1;
  vals.forEach(function (r, i) {
    var id = slug_(String(cols.id != null ? r[cols.id] : ''));
    var nom = String(cols.nom != null ? r[cols.nom] : '').trim().toLowerCase();
    if (id === slug_(p.id) || (p.id && nom === String(p.id).toLowerCase())) target = i + 2;
  });
  if (target < 0) return { ok: false, error: 'Compte introuvable' };
  if (p.nom != null && cols.nom != null) sh.getRange(target, cols.nom + 1).setValue(String(p.nom).trim());
  if (p.montant != null && cols.montant_mensuel != null) sh.getRange(target, cols.montant_mensuel + 1).setValue(num_(p.montant) || 0);
  if (p.couleur != null && cols.couleur != null) sh.getRange(target, cols.couleur + 1).setValue(String(p.couleur));
  if (p.actif != null && cols.actif != null) sh.getRange(target, cols.actif + 1).setValue(p.actif ? 'oui' : 'non');
  return { ok: true };
}

function deleteAccount_(p) {
  var sh = sheetByName_(PM.COMPTES, false);
  if (!sh) return { ok: false, error: 'Onglet « comptes » introuvable' };
  ensureHeader_(sh, PM.COMPTES_COLS);
  var cols = headerMap_(sh);
  var last = sh.getLastRow();
  if (last < 2) return { ok: false, error: 'Aucun compte' };
  var vals = sh.getRange(2, 1, last - 1, Math.max(1, sh.getLastColumn())).getValues();
  var target = -1;
  vals.forEach(function (r, i) { if (slug_(String(cols.id != null ? r[cols.id] : '')) === slug_(p.id)) target = i + 2; });
  if (target < 0) return { ok: false, error: 'Compte introuvable' };
  sh.deleteRow(target);
  var tsh = tabForId_(p.id, false);
  if (tsh) {
    var name = 'archive_' + slug_(p.id);
    if (ss().getSheetByName(name)) name = 'archive_' + slug_(p.id) + '_' + Date.now().toString(36);
    tsh.setName(name.slice(0, 30));
  }
  return { ok: true };
}

/* ---------------- Aides onglets / en-têtes ---------------- */
function ss() { return SpreadsheetApp.getActiveSpreadsheet(); }
function sheetInfo_() { return { nom: ss().getName(), id: ss().getId() }; }

function sheetByName_(name, create) {
  var sheets = ss().getSheets();
  var low = String(name || '').toLowerCase();
  for (var i = 0; i < sheets.length; i++) if (sheets[i].getName().toLowerCase() === low) return sheets[i];
  return create ? ss().insertSheet(String(name).slice(0, 30)) : null;
}

/* Retrouve l'onglet d'un enfant : par nom exact, sinon par nom "slugifié" (accents/espaces ignorés). */
function tabForId_(id, create) {
  if (!id) return null;
  var key = slug_(id);
  var sheets = ss().getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var n = sheets[i].getName();
    if (n.toLowerCase() === String(id).toLowerCase() || slug_(n) === key) return sheets[i];
  }
  if (!create) return null;
  var name = key.slice(0, 30);
  if (ss().getSheetByName(name)) name = key.slice(0, 25) + '-' + Date.now().toString(36).slice(-3);
  var sh = ss().insertSheet(name);
  ensureTxHeader_(sh);
  return sh;
}

function ensureHeader_(sh, expected) {
  if (sh.getLastRow() === 0 || sh.getLastColumn() === 0) { sh.appendRow(expected); return; }
  var cols = headerMap_(sh);
  expected.forEach(function (name, i) {
    if (cols[name] == null) {
      var at = Math.min(i, Math.max(0, sh.getLastColumn()));
      sh.insertColumns(at + 1, 1);
      sh.getRange(1, at + 1).setValue(name);
      cols = headerMap_(sh);
    }
  });
}

/* En-tête d'un onglet de transactions : ajoute la colonne "uid" si elle manque. */
function ensureTxHeader_(sh) {
  if (sh.getLastRow() === 0 || sh.getLastColumn() === 0) {
    sh.appendRow(PM.TX_COLS);
    formatTxColumns_(sh, headerMap_(sh));
    return;
  }
  var cols = headerMap_(sh);
  if (cols.uid == null) {
    sh.insertColumns(1, 1);
    sh.getRange(1, 1).setValue('uid');
    var last = sh.getLastRow();
    if (last >= 2) {
      var stamp = Date.now().toString(36);
      var vals = [];
      for (var i = 2; i <= last; i++) vals.push(['u' + stamp + i]);
      sh.getRange(2, 1, last - 1, 1).setValues(vals);
    }
    cols = headerMap_(sh);
  }
  formatTxColumns_(sh, cols);
}

function formatTxColumns_(sh, cols) {
  try {
    if (cols.date != null) sh.getRange(2, cols.date + 1, Math.max(1, sh.getMaxRows() - 1), 1).setNumberFormat('@');
    if (cols.montant != null) sh.getRange(2, cols.montant + 1, Math.max(1, sh.getMaxRows() - 1), 1).setNumberFormat('#,##0.00');
  } catch (e) {}
}

function headerMap_(sh) {
  var map = {};
  if (sh.getLastRow() < 1) return map;
  var head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getDisplayValues()[0];
  head.forEach(function (v, i) {
    var k = String(v || '').trim().toLowerCase().replace(/\s+/g, '_');
    if (k && map[k] == null) map[k] = i;
  });
  return map;
}

function blankRow_(sh) {
  var n = Math.max(5, sh.getLastColumn());
  var row = [];
  for (var i = 0; i < n; i++) row.push('');
  return row;
}
function put_(row, cols, key, value) {
  var i = cols[key];
  if (i == null) return;
  if (i >= row.length) row.length = i + 1;
  row[i] = value;
}
function idx_(cols, key, fallback) { return (cols[key] != null ? cols[key] : fallback - 1) + 1; }

/* uid fourni par l'appli ; sinon "rowN" (numéro de ligne) pour les lignes tapées à la main dans Sheets */
function findRow_(sh, uid) {
  if (!uid) return -1;
  ensureTxHeader_(sh);
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var cols = headerMap_(sh);
  var wanted = String(uid);
  if (cols.uid != null) {
    var col = sh.getRange(2, cols.uid + 1, last - 1, 1).getDisplayValues();
    for (var i = 0; i < col.length; i++) if (String(col[i][0]) === wanted) return i + 2;
    return -1;
  }
  var m = /^row(\d+)$/.exec(wanted);
  if (m) { var n = parseInt(m[1], 10); if (n >= 2 && n <= last) return n; }
  return -1;
}

/* ---------------- Aides valeurs ---------------- */
function num_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (v instanceof Date) return null;
  var s = String(v).replace(/[\s\u20ac]/gi, '').replace(/eur/gi, '').replace(/[^0-9.,\-]/g, '').replace(/,/g, '.');
  var n = parseFloat(s);
  return isNaN(n) ? null : n;
}

/* Les dates sont lues puis renvoyées en texte ISO : aucun décalage de fuseau possible côté appli. */
function dateStr_(v) {
  var tz = Session.getScriptTimeZone();
  if (v instanceof Date) return Utilities.formatDate(v, tz, PM.DATE_FORMAT);
  if (typeof v === 'number') {
    var d = new Date(Math.round((v - 25569) * 86400) * 1000);   // numéro de série Google (0 = 30/12/1899)
    return Utilities.formatDate(d, tz, PM.DATE_FORMAT);
  }
  var s = String(v || '').trim();
  if (!s) return nowIso_();
  var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(s);
  if (m) return m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5];
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return s + 'T12:00';
  m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/.exec(s);
  if (m) return m[3] + '-' + pad_(m[2]) + '-' + pad_(m[1]) + 'T12:00';
  return s;
}

/* Dates des versements : toujours renvoyées en texte AAAA-MM-JJ (aucun fuseau en jeu). */
function dateOnly_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (typeof v === 'number') return Utilities.formatDate(new Date(Math.round((v - 25569) * 86400) * 1000), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = String(v || '').trim();
  if (!s) return '';
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/.exec(s);
  if (m) return m[3] + '-' + pad_(m[2]) + '-' + pad_(m[1]);
  return s;
}

function nowIso_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), PM.DATE_FORMAT); }
function pad_(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
function uid_() { return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function slug_(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'enfant';
}
