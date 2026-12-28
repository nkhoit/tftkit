# TFTKIT

Teamfight Tactics tools, served at **[tftkit.com](https://tftkit.com)**.

| Path | Tool | Status |
|---|---|---|
| `/` | Landing page | live |
| `/traits/` | Trait Explorer | live |

## Layout

```
web/
  index.html      landing page
  home.css        landing styles
  404.html
  shared/
    tokens.css    shared palette — every tool imports this first
  traits/         Trait Explorer (self-contained)
```

Adding a tool: drop it in `web/<tool>/`, import `/shared/tokens.css`,
add a card to `web/index.html`, and add `/<tool>/*` to the
`navigationFallback.exclude` list in `staticwebapp.config.json`.

---

## Trait Explorer

Find Teamfight Tactics boards where every trait actually does something.

Built for **Set 19 · Prismatic Tour**, using Riot Data Dragon as the official roster, cost, name, and icon source, with LoLChess data cross-checked against Blitz.

## Features

- Board size 2-12 and wasted-trait allowance 0-10, re-running live.
- Required trait breakpoints such as `Invoker 4`.
- Required and excluded units, cost filters, and unit/trait search.
- Stackable emblems that add trait points without using board slots.
- Weighted units and traits, including Avatar, Apex Predator, and Riftbeast 10.
- Debounced, cancellable searches with versioned memory and device caches.
- Quick, Balanced, and Deep search budgets with one-click refinement.
- A device-persisted **Try new experience** toggle for sampled, local-search-only
  anytime results without DFS or MILP.
- An instant precomputed result for the default landing search.
- Compact shareable URLs that restore every search control.
- Discord preview links for featured selected compositions.
- Named saved searches stored privately on the current device.
- Sorting by active traits, trait tiers, waste, or board cost.
- Team Planner code export is unavailable for Set 19 until Riot publishes a planner mapping.
- Unique one-unit traits remain visible but do not inflate the active-trait score.

### Waste

Waste is measured in trait contributions that buy nothing, not units:

- Below the first breakpoint, every contribution is wasted.
- Past a breakpoint, only the overshoot is wasted.
- Muted traits remain visible but contribute neither score nor waste.

`0` finds perfect boards only.

## Run Locally

```bash
python3 serve.py
```

Open the [local app](http://localhost:8808) — landing page at `/`, explorer at `/traits/`. Set `TFT_PORT` to override port 8808.

The deployed application is static HTML, CSS, and JavaScript with no runtime
dependencies or build step. Searches run across Web Workers to keep the UI responsive.
Complete results are cached in IndexedDB; truncated results stay in the current
session's memory cache. Local counters are available at `window.TFTSearchMetrics`.

### Discord previews

Selecting multiple comps preserves their display order. The first selected comp
is featured in Discord previews; use the preview-image action to move another
comp to the front. **Copy link** emits a managed Azure Function URL that serves Open Graph
HTML and a generated 1200×630 PNG, then redirects browsers back to the client app.
The API stores validated tokens in Azure Table Storage and returns compact,
content-addressed links; if storage is unavailable, the client falls back to the
full stateless token URL. After copying, the browser starts a separate preview
prewarm request without waiting for it. PNGs are cached in private Blob Storage
and served through a versioned short image route. Blob leases ensure concurrent
prewarm and Discord requests share one render. Search itself remains entirely
client-side.

To run the static app and managed API together locally:

```bash
npm --prefix api install
npx @azure/static-web-apps-cli start web --api-location api --func-args "--javascript"
```

Set `SHARE_STORAGE_CONNECTION_STRING` to enable short links locally. Without it,
Copy link falls back to the full stateless token URL.

Production requires `SHARE_STORAGE_CONNECTION_STRING` and
`SHARE_STORAGE_TABLE` in the Static Web App application settings. The table must
already exist. Short-link rows are immutable and retained so shared URLs do not
expire; `createdAt` is stored for operational cleanup if abuse ever requires it.
`SHARE_IMAGE_CONTAINER` selects the existing private Blob container used for
rendered preview images and defaults to `og-cache`. The connection string must
grant both Table and Blob access. Production expires cached blobs after 90 days;
an expired image is regenerated on its next request.

## Legacy Set 18 Team Planner Codes

The version 2 code format below is retained for Set 18 reference only. Set 19
planner IDs were not available when this data was built, so the Set 19 explorer
hides code export.

```text
02 + ten 3-hex-digit champion IDs + TFTSet18
```

Each champion slot is Riot's 12-bit `team_planner_code`; `000` is an empty slot.
For example, `3f7` is Cinderling and `429` is Pebbles. The builder retrieves these
IDs from Riot's team-planner dataset through CommunityDragon, and result rows encode
them directly for import into the TFT client.

Riot assigns all nine Lux origins the same planner ID (`413`), so importing a code
containing Lux cannot preserve which origin variant was shown.

## Test

```bash
npm test
npm run check
npm run test:browser
npm run benchmark:local-search
```

The local-search benchmark compares three seeded size-10 cases against one
500 ms DFS shard and prints a table plus machine-readable JSON.

## Data

`web/traits/sets/18/` and `web/traits/sets/19/` contain each set's `data.json` and
`precomputed-default.json`. Set 19 is the registry default; the Trait Explorer
selector remembers a choice and accepts `?set=18` for a shareable Set 18 URL.
`web/traits/set-selection.js` owns the set registry. The top-level `data.json`
and `precomputed-default.json` remain Set 19 compatibility aliases.

Set 19 uses Riot [Data Dragon](https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/tft-champion.json)
for the official roster, names, shop costs and icons. [LoLChess](https://lolchess.gg)
supplies champion stats, mana, abilities, traits and breakpoints, cross-checked
against Blitz. The current snapshot is Riot Data Dragon 16.24.1 (TFT patch 19.2, including the December 18 update).

```bash
python3 -m venv venv
. venv/bin/activate
python -m pip install -r requirements.txt
python build_set.py --set 19
python build_set.py --set 18
```

The Set 19 builder uses Data Dragon and cached LoLChess/Blitz responses; Set 18
continues to use the existing CommunityDragon builder path. Both builders write
their per-set files and regenerate the matching default-search snapshot.

Set data and parsing hooks live under `sets/` (`sets/set18.py`, `sets/set19.py`).
The selected configuration controls the source pipeline. `build_set18.py` remains
a compatibility wrapper for Set 18.

The builder caches large downloads under the operating system's temporary directory.
It validates roster joins, trait breakpoints, icons, champion stats, and abilities before
replacing the selected set's files. Node.js is also required because the builder
regenerates that set's versioned default-search snapshot.

To compare a directory of archived patch-note JSON files with the generated data:

```bash
python3 check_patch_notes.py path/to/patch-notes
```

The checker exits nonzero when values drift or referenced champions/traits are absent.

### Data Caveats

For Set 19, values absent from Data Dragon are sourced from LoLChess and
cross-checked with Blitz. Champion unlock conditions are shown only when
LoLChess marks them. Set 19 has no published Riot Team Planner mapping, shop
odds, or pool sizes; code export stays unavailable and the Roll Odds tool remains
labelled Set 18. The Coven calculator and Roll Odds tool remain available for
Set 18 only.

The Set 18 compatibility builder still has its original PBE-specific config and
patch-note tooling; it is separate from the current Set 19 dataset.

## Deploy

Pushes to `main` deploy to Azure Static Web Apps through
[the deployment workflow](.github/workflows/azure-static-web-apps.yml). The workflow
runs syntax checks and regression tests before staging the static site.

The deployment token is stored in the `AZURE_STATIC_WEB_APPS_API_TOKEN` repository secret.

## Credits

Game data and icons belong to Riot Games and are retrieved through
[CommunityDragon](https://communitydragon.org). Ability values are sourced from
[LoLChess](https://lolchess.gg). Not endorsed by Riot Games.

---

Not affiliated with or endorsed by Riot Games.
