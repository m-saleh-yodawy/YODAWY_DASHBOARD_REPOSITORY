# Release notes: Odoo-matched Material design (2026-12-11)

Branch: `develop` (DEVELOPMENT). Production is untouched: no merge to `main`, no run of
`sync-tools-to-cloudflare.yml`, no change to `CLOUDFLARE/tampermonkey-loader.js`.

## What changed

### One design layer for everything
`CLOUDFLARE/public/runtime/material-theme.css` now ends with the **Odoo harmony layer
(surface contract 3)**. It is composed last, so it sets the final look of the injected
dashboard, its dialogs and menus, the injected tool panels and the standalone admin page
(`CLOUDFLARE/public/index.html`).

Colour roles match odoo.yodawy.com (Odoo 14):

| Role | Token | Value | Used for |
|---|---|---|---|
| Action (teal) | `--yd-o-action` | `#017E84` (hover `#01666B`, press `#015A5E`) | Filled buttons, links, focus rings, checkboxes, switches |
| Where you are (purple) | `--yd-o-brand` | `#875A7B` (dark `#68465F`, container `#EEE7ED`) | Header strip, active navigation, selected options, role chips |
| Text | `--yd-o-text` / `-2` / `muted` | `#212529` / `#495057` / `#5C636A` | All text, AA on every surface |
| Lines | `--yd-o-line` / `outline` | `#DEE2E6` / `#8C959F` | Dividers / field and outlined-button borders |
| Status | success / warning / error / info | `#1E7E34` / `#8A5A00` / `#B42318` / `#0B5FA5` | Status only, always with a label |

Odoo's own `#00A09D` and `#3AADAA` give white text less than 4.5:1, so they stay decorative.

Material rules applied:
- 4px spacing grid
- radius scale 4 / 8 / 12 / 16 (999px for chips only)
- 12px type floor, 13px body (the Odoo backend size)
- 36px buttons, 40px outlined fields, 40x24 switches, 32px icon buttons
- elevation levels 1–3
- one filled action per group: a second primary becomes outlined
- destructive buttons are red outlined, not filled
- a visible teal focus ring on keyboard focus
- tables in the Odoo list look: sticky light header, 48px rows, hover tint

The dashboard stays light when the OS is in dark mode, like light Odoo.

### Normalisation of existing styles
Font sizes below 12px, off-scale radii and off-grid spacing were snapped to the scale in:
- `material-theme.css`
- the CSS template in `dashboard-ui.js`
- `core-tools-manager.js`
- `error-message-engine.js`
- the 13 active tools in `TOOLS/`

Then the tool hashes in `TOOLS/manifest.json` were recomputed. `CLOUDFLARE/public/tools/` copies of
`stock-checker.js` and `limited-drug-table-v3.js` were recopied (they must stay identical).

Contrast fixes in tools (text that was below 4.5:1):
- **no-items and ordered footers:** `#999` → `#5C636A`.
- **open-erx pending:** `#A96916` → `#8A5A00`.
- **stock-checker:**
  - muted text → `#5C636A`;
  - error and out-of-stock → `#B42318`;
  - gold badge → `#8A5A00`.

### Sign-in and error cards
Both launchers (`cloud-bootstrap.js` for Tampermonkey, `bookmark-bootstrap.js` for the
bookmarklet) have a restyled sign-in card:
- visible "User ID" and "Password" labels;
- 40px outlined fields;
- teal Sign in button with hover, press and focus states;
- `role="alert"` errors.

The error card uses `role="alertdialog"` and an outlined Close button.

## Logic fixes

1. **The bookmarklet never loaded the theme.** `bookmark-bootstrap.js` injected the dashboard
   without `material-theme.css`, so bookmarklet users saw the unthemed UI. It now fetches the
   stylesheet and fails clearly (`MATERIAL_THEME_UNAVAILABLE` /
   `MATERIAL_THEME_STYLESHEET_NOT_APPLIED`) instead of rendering half-styled.
2. **JS painted grey over every input.** `syncInputSurfaceBackgrounds` in `dashboard-ui.js` set
   `background-color: #e1e1e1 !important` inline on fields, which no stylesheet could correct.
   It now only clears inline fill, and the stylesheet owns field colours.
3. **Focused fields jumped.** Focus switched the border from 1px to 2px (layout shift). Focus
   is now a 1px teal border plus a 3px ring.
4. **Keyboard focus on navigation was invisible.** The nav focus outline had been removed; it
   is back as a teal ring.

## Cache versions
- `bookmark-bootstrap.js` `ASSET_VERSION` → `20261211-odoo-material-v36` (and `launcher.js`
  requests `v36`).
- `cloud-bootstrap.js` `ASSET_VERSION` → `20261211-odoo-material-v5`.
- `validate-development.mjs` checks both.

## New validator checks (`CLOUDFLARE/scripts/validate-development.mjs`)
- the bookmarklet bootstrap must load `material-theme.css`;
- `material-theme.css` must declare `--yd-ui-surface-contract: 3;`, `--yd-o-action: #017e84;`
  and `--yd-o-brand: #875a7b;`;
- no `font-size` below 12px in `material-theme.css`.

## How it was checked
- `node CLOUDFLARE/scripts/validate-development.mjs`: passes (13 active tools).
- `node --check` on `dashboard-ui.js` and every tool; both bootstraps parse.
- Live browser review (Playwright on a local `wrangler dev` with a local D1 built from the
  migrations and synthetic users, injected into a mock Odoo 14 page). All 11 dashboard pages
  were audited for:
  - text below 12px;
  - text contrast below 4.5:1;
  - off-scale radii;
  - touch targets.

  Results:
  - Clean at 1440px, in light and OS-dark mode. The only remaining items are two 18x18 checkboxes on Sites.
  - States reviewed by eye: sign-in, keyboard focus, row hover, Add User dialog, open dropdown, delete confirm, profile menu.
  - Phone layout reviewed at 390px.
  - The standalone admin page (`index.html`) was reviewed on its sign-in and Users screens.
- A static contrast scan of the tool CSS finds only disabled-state pairs, which WCAG exempts.

## Known limits
- **The injected tools were not rendered live.** They need real Odoo screens and RPC, which a
  local mock cannot provide, and DEV tests must not mutate Odoo or the Portal. Their CSS was
  fixed statically and is themed by the harmony layer. Check the tools once on DEV inside
  Odoo before releasing to Production.
- `UI/` holds older copies of two runtime files. Nothing reads them, and they were left as they were.

## Releasing to Production
Production is released only by Mohamed:
1. Check DEV inside Odoo: dashboard, sign-in through both launchers, and each tool panel.
2. Open a Pull Request from `develop` to `main` and approve it.
3. Run **Sync Tools to Cloudflare** (`sync-tools-to-cloudflare.yml`) from `main` with
   `confirm_production = YES` and pass the Production Environment approval.

`tampermonkey-loader.js` is unchanged, so installed Tampermonkey users need nothing new.
