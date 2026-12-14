# YODAWY Dashboard

Single source repository for the YODAWY Dashboard, Cloudflare Worker, isolated D1 environments, runtime engines, official Tampermonkey tools, and personal repository templates.

## Repository layout

- `CLOUDFLARE/`: Worker source, D1 migrations, static runtime, and deployed tool assets.
- `TOOLS/`: canonical source for active tools and the tool manifest.
- `LEGACY/`: retained legacy tools referenced by the runtime.
- `TEMPLATE/`: baseline files and workflow distributed to personal repositories.
- `ARCHIVE/`: retained historical repository configuration and workflows.

## Development

- All new code and fixes are developed on `develop`.
- Pushes to `develop` run Development Checks and deploy only to the dedicated `yodawy-dashboard-dev` Worker and `yodawy-dashboard-dev` D1 database.
- The DEV pipeline uses DEV-only Cloudflare API tokens, D1 token, authentication secret, portal encryption key, and setup secret.
- DEV build assets are generated under `CLOUDFLARE/.dev-build/`; canonical Production assets are not rewritten.
- DEV Loader uses separate Tampermonkey storage, separate Odoo local/session storage namespaces, and a mutual-exclusion lock with the Production Loader.
- DEV mode displays a persistent environment badge and blocks direct Odoo write RPCs, Odoo button actions, Odoo uploads, and browser-originated Portal mutations by default.
- The DEV Worker separately rejects Portal mutation operations unless its explicit external-mutation setting is deliberately changed.
- DEV and Production users, sessions, portal accounts, insurance credentials, and D1 records are not synchronized.

## Development-only tools

- `DEVELOPMENT/TOOLS/` contains Dashboard-managed tools packaged only by the Development build.
- `multi-provider-approval.js` is registered as `TOOL-023` in DEV D1 under `APPROVAL TOOLS`.
- Development supports Odoo, Portal, Mini Screens approval tasks, NiceDeer and NextCare PULSE. Production remains limited to Odoo and Portal.
- The Dashboard tool list and tool manager filter each tool by the current page's manifest match patterns.
- Multi Provider Approval uses the Loader's shared Tampermonkey-backed store and the standard Dashboard destroy lifecycle. No separate userscript installation is needed.
- CSP-restricted provider sites use the existing Loader `GM_xmlhttpRequest` grant directly from the Dashboard bootstrap. The installed Development and Production Loader scripts and their grant contracts are not changed.

## Production release

- Production deployment is manual only. There is no automatic Production deployment on push or merge to `main`.
- The sole Production release pipeline is `.github/workflows/sync-tools-to-cloudflare.yml`.
- Run it manually from the `main` branch and explicitly select `YES` for `confirm_production`.
- The job uses the `production` GitHub Environment, requires the Production D1 token, applies migrations, synchronizes the tool registry, deploys the Worker, and verifies health, readiness, site access, and CORS.
- The old duplicate `deploy-cloudflare-worker.yml` workflow has been removed to avoid bypassing the full release pipeline.

## Required GitHub configuration

Create separate GitHub Environments named `development` and `production`.

The `development` environment must contain only:
- `CLOUDFLARE_DEV_API_TOKEN`
- `CLOUDFLARE_DEV_D1_API_TOKEN`
- `CLOUDFLARE_DEV_AUTH_SECRET`
- `CLOUDFLARE_DEV_PORTALS_ENCRYPTION_KEY`
- `CLOUDFLARE_DEV_SETUP_SECRET`
- `CLOUDFLARE_DEV_D1_DATABASE_ID` (environment variable)
- `CLOUDFLARE_DEV_WORKER_URL` (environment variable)

The `production` environment must contain:
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_D1_API_TOKEN`

Configure required reviewers for the `production` Environment. Restrict its deployment branches to `main`. Protect `main` with pull requests, required status checks, and at least one approval. Protect `develop` with the Development Checks status check and pull-request review if direct pushes should be disallowed.

Cloudflare DEV tokens should have access only to DEV Worker and DEV D1 resources. Production tokens must not be stored in the `development` Environment. Keep DEV and Production D1 database IDs different; the preparation script rejects the Production ID.

Never store API tokens, passwords, or personal portal credentials in repository files. Portal credentials belong in the encrypted Cloudflare D1 account store.
