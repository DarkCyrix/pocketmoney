# PocketMoney

*Lire aussi en : [Français](README.md) · [English](README.en.md)*

Argent de poche d'enfants suivi sur l'iPhone, avec **Google Sheets comme base de données**.
L'appli est une page web (une seule page, sans serveur) installable sur l'écran d'accueil ;
toutes les écritures passent par un petit pont **Apps Script** collé dans la feuille.

Enfant → un compte, un onglet, une couleur. L'argent de poche n'est **jamais saisi à la main** :
c'est une **règle de versement mensuel** que l'appli applique toute seule le 1ᵉʳ de chaque mois.

Interface en **français, anglais et espagnol** : elle suit la langue du navigateur et se change dans ⚙︎ Réglages → **Langue**.

---

## 1. Ce que fait l'appli

- Un compte par enfant (nom, couleur), avec carte d'accueil : solde, prochain versement,
  dépensé du mois. L'histogramme « solde de fin de mois sur 8 mois » n'est plus sur la page
  d'accueil (il prenait 52 px par carte) : il est affiche dans la fiche detaillee de l'enfant,
  ouverte par le bouton ⋯.
- **Versements mensuels** : une ou plusieurs lignes par enfant — montant, **date de début**, **date de fin facultative**.
  Le crédit a lieu automatiquement **le 1ᵉʳ de chaque mois**, entre début et fin, sans aucune interaction.
  Règles actives : **1ᵉʳ du mois seulement** (jamais de date future) et **1ᵉʳ du mois pas déjà payé** (uid `vers:AAAA-MM:enfant`) → jamais de doublon.
- Retraits / ajouts ponctuels par boutons (−10, −5, −1, −0,5, −0,1 €) ou saisie libre, avec date et commentaire.
- Vue semaine / mois / année, dépenses par catégorie, filtre par mois, budget « reste du mois », export CSV.
- Hors-ligne : si la feuille n'est pas joignable, les écritures sont mises en attente puis renvoyées.
- Cache local : l'appli s'affiche immédiatement, puis se met à jour depuis la feuille.

## 2. La feuille Google Sheets

| Onglet | Rôle | Colonnes |
|---|---|---|
| `comptes` | la liste des enfants | `id` · `nom` · `montant_mensuel` (ancien, inutile) · `couleur` · `actif` |
| `versements` | les **règles** d'argent de poche | `uid` · `id_enfant` · `montant` · `date_debut` · `date_fin` · `commentaire` |
| un onglet **par enfant**, nommé d'après la colonne `id` (`sarah`, `clement`…) | les mouvements | `uid` · `date` · `montant` · `categorie` · `commentaire` |

- Les montants sont des **nombres** en euros (négatif = retrait) ; dans l'appli tout est en centimes.
- Une ligne sans montant dans l'onglet d'un enfant est ignorée.
- `date_fin` vide = sans date de fin.

**Données de départ demandées** (mises en place par l'initialisation, modifiables dans `PM.SEED`) :

| Enfant | Versement | À partir de | Couleur |
|---|---|---|---|
| Sarah | 20,00 € / mois | 01/01/2027, sans date de fin | turquoise `#14b8a6` |
| Clément | 15,00 € / mois | 01/01/2027, sans date de fin | rouge `#dc2626` |

## 3. Le pont Apps Script

1. Dans la feuille : **Extensions → Apps Script**.
2. Efface tout, colle le contenu de **`appscript.gs`**, enregistrer.
3. **Déployer → Nouveau déploiement → Application Web**
   - Exécuter en tant que : **Moi**
   - Qui peut accéder : **Tout le monde**
4. Copie l'URL qui finit par **`/exec`** (ouvre-la dans un navigateur : tu dois voir un JSON `PocketMoney fonctionne`).
5. Dans l'appli : **⚙︎ → coller l'URL → Enregistrer**, puis bouton **Initialiser la feuille**.

### Où trouver l'URL `/exec` (et pourquoi `/dev` ne marche pas)

Il y a quatre URL différentes autour d'un Apps Script, une seule est utilisable ici :

| URL | À quoi elle sert | Dans l'appli |
|---|---|---|
| `…/macros/s/XXXX/edit` | l'**éditeur** de code (l'URL de la barre du navigateur) | non |
| `…/macros/s/XXXX/dev` | le **test** : réservé à ton compte Google, demande une connexion | non |
| `…/macros/library/d/<id>/1` | la **bibliothèque** rattachée à la feuille | non |
| `…/macros/s/XXXX/exec` | le **déploiement** de l'application Web | **oui** |

Pour l'obtenir, dans l'éditeur Apps Script (et non dans Sheets) :

1. Bouton **Déployer** (en haut à droite) → **Nouveau déploiement**.
2. Engrenage *Sélectionner une configuration* → **Application Web**.
3. *Description* : `v1` · *Exécuter en tant que* : **Moi** · *Qui peut accéder* : **Tout le monde**.
4. **Déployer** → autoriser l'accès (avertissement *Google n'a pas vérifié ce projet* : **Avancé → Aller au projet (nom du projet) → Autoriser**).
5. La fenêtre **Déploiement réussi** affiche **URL de l'application Web** : c'est celle qu'il faut copier.
6. Elle se retrouve plus tard ici : **Déployer → Gérer les déploiements** → ligne *Application Web* → icone copier.

**Vérification en 2 secondes** : ouvre cette URL suivie de `?action=ping` dans un navigateur, par exemple
`https://script.google.com/macros/s/XXXX/exec?action=ping`. Si tu vois du JSON (`{"ok":true,…}`), c'est la bonne.
Si Google affiche une page de connexion, le déploiement est en accès *Moi* (ou il n'existe pas) : recommence l'étape 3 avec **Tout le monde**.

Dans l'appli, une URL collée en `/dev` ou `/edit` est **réécrite automatiquement en `/exec`**, et le bouton
**Tester la connexion** (⚙︎ Réglages) indique précisément ce qui bloque.

### Le piège : deux identifiants différents (`AKfyc…`)

Un script Apps Script a **deux identifiants** qui se ressemblent beaucoup :

- l'**identifiant du script** : celui de la barre de l'éditeur (`…/macros/s/**AAAA**/edit`) et du test (`…/macros/s/**AAAA**/dev`) ;
- l'**identifiant du déploiement** : celui affiché dans **Déployer → Gérer les déploiements → URL de l'application Web** (`…/macros/s/**BBBB**/exec`). Il change à chaque nouveau déploiement.

Si l'appli a l'identifiant **AAAA** alors que le déploiement public est **BBBB**, Google renvoie une page de connexion même si « Qui a accès : Tout le monde » est bien réglé. **Recopie l'URL avec le bouton Copier de « Gérer les déploiements »** (jamais celle de la barre de l'éditeur), colle-la dans ⚙︎ Réglages → **Enregistrer**, puis vérifie :

```
https://script.google.com/macros/s/BBBB…/exec?action=ping   →   {"ok":true,"spreadsheet":{…}}
```

à ouvrir de préférence en **navigation privée** : si une page de connexion apparaît, c'est que ce déploiement-là n'est pas public (ou que ce n'est pas le bon identifiant).

Et l'URL `…/macros/library/d/<id>/1` ? C'est la **liaison feuille ↔ script** (le script publié comme bibliothèque de la feuille). Elle prouve que ton `appscript.gs` est bien rattaché à la feuille, mais elle n'exécute rien : en GET elle affiche une page de connexion, en POST elle répond `401`. Elle ne peut pas être utilisée dans l'appli.

### Initialiser la feuille tout seul

Le bouton **Initialiser la feuille (comptes, versements, onglets)** — ou l'URL
`https://script.google.com/macros/s/XXXX/exec?action=init` ouverte dans un navigateur — fait tout d'un coup :

- crée l'onglet **`comptes`** et l'onglet **`versements`** avec leurs colonnes ;
- crée **un onglet par enfant** avec les en-têtes des mouvements ;
- ajoute les **versements mensuels de départ** (Sarah 20 €, Clément 15 € dès le 01/01/2027).

L'opération est **idempotente** : relancée dix fois, elle ne duplique rien et n'efface jamais ce qui existe déjà.
Elle renvoie un compte rendu, par exemple :
`2 onglet(s) prêt(s) · 2 compte(s) créé(s) · 2 versement(s) ajouté(s) · 0 élément(s) déjà présent(s)`.

Les données de départ se changent en haut de `appscript.gs`, dans **`PM.SEED`** :

```javascript
SEED: {
  comptes:    [ { id:'sarah', nom:'Sarah', couleur:'#14b8a6' },
                { id:'clement', nom:'Clément', couleur:'#dc2626' } ],
  versements: [ { id:'sarah',   uid:'v_seed_sarah',   montant:20, date_debut:'2027-01-01', date_fin:'' },
                { id:'clement', uid:'v_seed_clement', montant:15, date_debut:'2027-01-01', date_fin:'' } ]
}
```

Autres formes possibles de la demande :

```json
{ "action": "init" }
{ "action": "init", "comptes": [ { "id":"lea", "nom":"Léa", "couleur":"#7c3aed" } ],
                    "versements": [ { "id":"lea", "montant":8, "date_debut":"2026-12-01", "date_fin":"2027-05-01" } ] }
{ "action": "init", "seed": false }
```

Actions disponibles : `read`, `ping`, `init`, `setup`, `add`, `update`, `delete`,
`addAccount`, `updateAccount`, `deleteAccount`, `addVersement`, `updateVersement`, `deleteVersement`.

## 4. Mettre l'appli sur GitHub et sur l'iPhone

1. **github.com → New repository** → nom `pocketmoney` → **Public**.
2. Publier les fichiers : `index.html`, `manifest.json`, `icon.png`, `apple-touch-icon.png`
   (ici : dépôt local + `git push`, voir `build/git_push.py`).
3. **Settings → Pages** → Source : **Deploy from a branch**, Branch : `main` / `/ (root)` → **Save**.
4. Attends ~1 minute, l'adresse est affichée : `https://DarkCyrix.github.io/pocketmoney/`
5. Ouvre cette adresse **sur l'iPhone** → **Partager → Ajouter à l'écran d'accueil** :
   l'appli s'ouvre en plein écran (standalone, sans barre Safari) avec l'icône € turquoise.
6. Premier lancement : l'appli demande l'URL `/exec` de la Web App → colle-la → **Commencer** → **Initialiser la feuille**.

> GitHub Pages est en HTTPS, ce qui est obligatoire pour une Web App.
> `manifest.json` est déjà configuré (`display: standalone`, `theme_color`, icônes 512 et 180).

## 5. Mode démo

Sans URL de feuille, ou avec `?demo=1`, l'appli tourne avec une feuille simulée dans l'iPhone,
pré-remplie avec **Sarah 20 €/mois dès 2027-01-01 (turquoise)** et **Clément 15 €/mois dès 2027-01-01 (rouge)**.
Bouton **réinitialiser la démo** pour revenir à ces données.

## 6. Langue

L'appli est traduite en **français, anglais et espagnol** (227 clés, toutes regroupées dans le dictionnaire `I18N` en haut de `index.html`).

- Ordre de priorité : `?lang=fr|en|es` dans l'URL (force la langue pour cette visite), puis la langue choisie dans **⚙︎ Réglages → Langue** (gardée dans `localStorage`, clé `pm.lang`), puis la langue du navigateur (`navigator.languages`) ; `fr` par défaut.
- `?lang=auto` oublie le choix enregistré et revient à la langue du navigateur.
- Nombres, dates et noms de mois suivent la locale de la langue (`fr-FR`, `en-US`, `es-ES`) ; en anglais les montants s'écrivent `€20.00`, en français et en espagnol `20,00 €`.
- Sur la page de mise en route, un sélecteur de langue est proposé avant même de connecter la feuille.
- Ajouter une langue : copier le bloc `es` de `I18N`, le traduire, puis déclarer le code dans `LANGS` et `LOCALE()`.


## 7. Fichiers du projet

| Fichier | Rôle |
|---|---|
| `index.html` | L'appli complète (interface + logique + hors-ligne) |
| `appscript.gs` | Le code à coller dans Apps Script (pont + initialisation) |
| `manifest.json` | Web App installable (PWA) |
| `icon.png`, `apple-touch-icon.png` | Icônes (512 et 180) |
| `README.md` | Ce fichier (en français) |
| `README.en.md` | Version anglaise (English version) |
| `build/` | Outils de test locaux (non publiés sur le site) |

## 8. Notes techniques

- **Unites** : l'appli calcule tout en **centimes** (entiers), la feuille est en **euros**
  a virgule. `appscript.gs` convertit a la lecture (`montant_mensuel` et l'onglet
  `versements` multiplies par 100) ; les montants des onglets d'enfants sont renvoyes
  tels quels et convertis par l'appli. Ne change pas une moitie sans l'autre :
  c'est ce qui produisait « 2 000,00 EUR / mois » au lieu de « 20,00 EUR / mois ».
- **Cache local** : l'appli garde une copie des donnees dans l'iPhone (`localStorage`)
  pour fonctionner hors-ligne, avec le **numero de version** de l'appli. Quand la version
  change (`const VERSION` en haut de `index.html`), l'ancien cache est ignore et les
  donnees sont rechargees depuis Google Sheets : une correction de calcul n'envoie donc
  jamais un mauvais montant au hasard. A faire aussi sur les ecritures envoyees a la feuille.
- **Barre d'etat sur iPhone** : l'appli est en plein écran avec la barre d'etat par-dessus
  le contenu (`black-translucent`). Le haut de page, le bandeau colle et les panneaux
  utilisent `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` : logo, ⟳ et ⚙︎
  restent sous la barre d'etat, les boutons sous la barre du bas. Les zones tactiles
  font 44 x 44 px. Si l'iPhone renvoie 0 comme hauteur a reserver (arrive sur certains
  modeles en mode plein écran), l'appli la calcule elle-meme : 52 px en haut et 34 px en
  bas sur les ecrans a encoche / Dynamic Island, 20 px sinon (`iosSafeArea()`).
