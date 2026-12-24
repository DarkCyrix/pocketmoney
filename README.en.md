# PocketMoney

*Read this in other languages: [Français](README.md) · [English](README.en.md)*

Children's pocket money tracked on the iPhone, with **Google Sheets as the database**.
The app is a web page (a single page, no server) that can be installed on the home screen;
every entry goes through a small **Apps Script** bridge pasted into the spreadsheet.

One child → one account, one tab, one colour. The allowance is **never typed in by hand**:
it is a **monthly allowance rule** that the app applies on its own on the 1st of each month.

The interface is available in **French, English and Spanish**: it follows the browser language,
and can be changed in ⚙︎ Settings → **Language**.

---

## 1. What the app does

- One account per child (name, colour), with a home card: balance, next allowance, spent this month.
  The "end-of-month balance over the last 8 months" chart is no longer on the home page
  (it took 52 px per card): it is shown inside the child's detail sheet, opened with the ⋯ button.
- **Monthly allowances**: one or more rows per child — amount, **start date**, **optional end date**.
  The credit happens automatically **on the 1st of each month**, between start and end, with no interaction.
  Active rules: **1st of the month only** (never a future date) and **1st of the month not already paid**
  (uid `vers:YYYY-MM:child`) → never a duplicate.
- One-off withdrawals / additions by buttons (−10, −5, −1, −0.5, −0.1 €) or free entry, with date and comment.
- Week / month / year view, spending by category, filter by month, "left of the budget", CSV export.
- Offline: if the sheet cannot be reached, entries are queued and sent later.
- Local cache: the app shows up immediately, then updates itself from the sheet.

## 2. The Google Sheets spreadsheet

| Tab | Purpose | Columns |
|---|---|---|
| `comptes` | the list of children | `id` · `nom` · `montant_mensuel` (old, unused) · `couleur` · `actif` |
| `versements` | the allowance **rules** | `uid` · `id_enfant` · `montant` · `date_debut` · `date_fin` · `commentaire` |
| one tab **per child**, named after the `id` column (`sarah`, `clement`…) | the movements | `uid` · `date` · `montant` · `categorie` · `commentaire` |

- Amounts are **numbers** in euros (negative = withdrawal); inside the app everything is in cents.
- A row without an amount in a child's tab is ignored.
- Empty `date_fin` = no end date.

**Starting data expected** (created by the initialisation, editable in `PM.SEED`):

| Child | Allowance | Starting from | Colour |
|---|---|---|---|
| Sarah | €20.00 / month | 01/01/2027, no end date | turquoise `#14b8a6` |
| Clément | €15.00 / month | 01/01/2027, no end date | red `#dc2626` |

## 3. The Apps Script bridge

1. In the spreadsheet: **Extensions → Apps Script**.
2. Clear everything, paste the content of **`appscript.gs`**, save. (In the app's setup page there is a
   **Copy the appscript.gs script** button, and a link to open the file in a tab.)
3. **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Copy the URL ending with **`/exec`** (open it in a browser: you should see a JSON `PocketMoney works`).
5. In the app: **⚙︎ → paste the URL → Save**, then the **Initialise the sheet** button.

### Where to find the `/exec` URL (and why `/dev` does not work)

There are four different URLs around an Apps Script, only one of them is usable here:

| URL | What it is for | In the app |
|---|---|---|
| `…/macros/s/XXXX/edit` | the code **editor** (the browser address bar URL) | no |
| `…/macros/s/XXXX/dev` | the **test**: reserved for your Google account, asks for a sign-in | no |
| `…/macros/library/d/<id>/1` | the **library** attached to the spreadsheet | no |
| `…/macros/s/XXXX/exec` | the **deployment** of the web app | **yes** |

To get it, in the Apps Script editor (not in Sheets):

1. **Deploy** button (top right) → **New deployment**.
2. Gear *Select deployment* → **Web app**.
3. *Description*: `v1` · *Execute as*: **Me** · *Who has access*: **Anyone**.
4. **Deploy** → allow access (warning *Google hasn't verified this project*: **Advanced → Go to project (project name) → Authorize**).
5. The **Deployment successful** window shows the **Web app URL**: that is the one to copy.
6. You find it again later here: **Deploy → Manage deployments** → *Web app* row → copy icon.

**2-second check**: open this URL followed by `?action=ping` in a browser, for example
`https://script.google.com/macros/s/XXXX/exec?action=ping`. If you see JSON (`{"ok":true,…}`), it is the right one.
If Google shows a sign-in page, the deployment is set to *Me* access (or it does not exist): start step 3 again with **Anyone**.

In the app, a pasted URL ending in `/dev` or `/edit` is **rewritten automatically to `/exec`**, and the
**Test the connection** button (⚙︎ Settings) says exactly what is blocking.

### The trap: two different ids (`AKfyc…`)

An Apps Script has **two ids** that look a lot alike:

- the **script id**: the one in the editor address bar (`…/macros/s/**AAAA**/edit`) and in the test URL (`…/macros/s/**AAAA**/dev`);
- the **deployment id**: the one shown in **Deploy → Manage deployments → Web app URL** (`…/macros/s/**BBBB**/exec`). It changes with every new deployment.

If the app holds id **AAAA** while the public deployment is **BBBB**, Google returns a sign-in page even
though "Who has access: Anyone" is set correctly. **Copy the URL with the Copy button of "Manage deployments"**
(never the editor address bar one), paste it in ⚙︎ Settings → **Save**, then check:

```
https://script.google.com/macros/s/BBBB…/exec?action=ping   →   {"ok":true,"spreadsheet":{…}}
```

preferably in **private browsing**: if a sign-in page appears, that deployment is not public (or it is not the right id).

And the URL `…/macros/library/d/<id>/1`? It is the **spreadsheet ↔ script link** (the script published as a
library of the spreadsheet). It proves your `appscript.gs` is properly attached to the sheet, but it runs nothing:
in GET it shows a sign-in page, in POST it answers `401`. It cannot be used in the app.

### Initialising the sheet on its own

The **Initialise the sheet (accounts, allowances, tabs)** button — or the URL
`https://script.google.com/macros/s/XXXX/exec?action=init` opened in a browser — does everything at once:

- creates the **`comptes`** tab and the **`versements`** tab with their columns;
- creates **one tab per child** with the movement headers;
- adds the **starting monthly allowances** (Sarah €20, Clément €15 from 01/01/2027).

The operation is **idempotent**: run it ten times, it duplicates nothing and never erases what already exists.
It returns a report, for example:
`2 tab(s) ready · 2 account(s) created · 2 allowance(s) added · 0 item(s) already present`.

The starting data are changed at the top of `appscript.gs`, in **`PM.SEED`**:

```javascript
SEED: {
  comptes:    [ { id:'sarah', nom:'Sarah', couleur:'#14b8a6' },
                { id:'clement', nom:'Clément', couleur:'#dc2626' } ],
  versements: [ { id:'sarah',   uid:'v_seed_sarah',   montant:20, date_debut:'2027-01-01', date_fin:'' },
                { id:'clement', uid:'v_seed_clement', montant:15, date_debut:'2027-01-01', date_fin:'' } ]
}
```

Other possible request shapes:

```json
{ "action": "init" }
{ "action": "init", "comptes": [ { "id":"lea", "nom":"Léa", "couleur":"#7c3aed" } ],
                    "versements": [ { "id":"lea", "montant":8, "date_debut":"2026-12-01", "date_fin":"2027-05-01" } ] }
{ "action": "init", "seed": false }
```

Available actions: `read`, `ping`, `init`, `setup`, `add`, `update`, `delete`,
`addAccount`, `updateAccount`, `deleteAccount`, `addVersement`, `updateVersement`, `deleteVersement`.

## 4. Putting the app on GitHub and on the iPhone

1. **github.com → New repository** → name `pocketmoney` → **Public**.
2. Publish the files: `index.html`, `manifest.json`, `icon.png`, `apple-touch-icon.png`
   (here: local repository + `git push`, see `build/git_push.py`).
3. **Settings → Pages** → Source: **Deploy from a branch**, Branch: `main` / `/ (root)` → **Save**.
4. Wait ~1 minute, the address is shown: `https://DarkCyrix.github.io/pocketmoney/`
5. Open this address **on the iPhone** → **Share → Add to Home Screen**:
   the app opens full screen (standalone, no Safari bar) with the turquoise € icon.
6. First run: the app asks for the `/exec` URL of the Web App → paste it → **Get started** → **Initialise the sheet**.

> GitHub Pages is HTTPS, which is required for a Web App.
> `manifest.json` is already configured (`display: standalone`, `theme_color`, 512 and 180 icons).

## 5. Demo mode

Without a sheet URL, or with `?demo=1`, the app runs with a simulated sheet inside the iPhone,
pre-filled with **Sarah €20/month from 2027-01-01 (turquoise)** and **Clément €15/month from 2027-01-01 (red)**.
**reset the demo** button to go back to that data.

## 6. Language

The app is translated in French, English and Spanish (227 strings, all in the `I18N` dictionary at the top of `index.html`).

- Priority order: `?lang=fr|en|es` in the URL (forces the language for this visit), then the language chosen in ⚙︎ Settings → Language (kept in `localStorage` key `pm.lang`), then the browser language (`navigator.languages`); `fr` as fallback.
- The setup page shows a language selector before the sheet is even connected.
- `?lang=auto` forgets the saved choice and goes back to the browser language.
- Numbers, dates and month names follow the language locale (`fr-FR`, `en-US`, `es-ES`); in English amounts are written `€20.00`, in French and Spanish `20,00 €`.
- To add a language: copy the `es` block of `I18N`, translate it, and add the code to `LANGS` and `LOCALE()`.

## 7. Project files

| File | Role |
|---|---|
| `index.html` | The whole app (interface + logic + offline) |
| `appscript.gs` | The code to paste into Apps Script (bridge + initialisation) |
| `manifest.json` | Installable Web App (PWA) |
| `icon.png`, `apple-touch-icon.png` | Icons (512 and 180) |
| `README.md` | This file (French) |
| `README.en.md` | This file (English) |
| `build/` | Local test tools (not published on the site) |

## 8. Technical notes

- **Units**: the app computes everything in **cents** (integers), the sheet is in **euros** with a decimal point.
  `appscript.gs` converts on read (`montant_mensuel` and the `versements` tab multiplied by 100); amounts in
  children's tabs are returned as they are and converted by the app. Do not change one half without the other:
  that is what produced "2,000.00 EUR / month" instead of "20.00 EUR / month".
- **Local cache**: the app keeps a copy of the data in the iPhone (`localStorage`) to work offline, with the app's
  **version number**. When the version changes (`const VERSION` at the top of `index.html`), the old cache is
  ignored and the data are reloaded from Google Sheets: a calculation fix therefore never sends a wrong amount
  at random. The same care applies to the entries sent to the sheet.
- **iPhone status bar**: the app is full screen with the status bar over the content (`black-translucent`).
  The top of the page, the banner and the panels use `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)`:
  logo, ⟳ and ⚙︎ stay under the status bar, buttons above the bottom bar. Touch targets are 44 x 44 px.
  If the iPhone returns 0 as the height to reserve (happens on some models in full screen), the app computes it
  itself: 52 px at the top and 34 px at the bottom on notch / Dynamic Island screens, 20 px otherwise (`iosSafeArea()`).
- **Language**: see section 6.
