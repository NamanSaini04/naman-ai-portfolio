# GitHub Pages dashboards

The four selected-project dashboards are browser applications. They are sourced
from `public/dashboards/` and published from the `gh-pages` branch of this
repository. The portfolio itself remains on its existing Vercel deployment.

Public hub: https://namansaini04.github.io/naman-ai-portfolio/

| Project | Pages path |
| --- | --- |
| Incident Postmortem Explorer | `/postmortem/` |
| Network Intrusion Detection | `/intrusion/` |
| Financial Fraud Analytics | `/fraud/` |
| E-commerce Sales Analytics | `/sales/` |

## Runtime

There is no build step for the dashboard collection. It consists of HTML, CSS,
JavaScript, a portrait and versioned JSON snapshots. Links and data paths are
relative, so both a repository subpath and a dedicated domain work. The site
requires JavaScript. Fonts fall back to system fonts if Google Fonts is blocked.

No API secrets, LLM calls, Python server or live transaction scoring are needed.
The existing project repositories retain their complete original applications.

## Data provenance and limits

`data/manifest.json` records each source commit. Each dashboard links directly
to its source revision. Snapshot export is manual; these are historical project
results, not a live data feed.

- **Intrusion:** the four original CSV exports, with all seven models on both
  benchmarks. Only UNSW-NB15 has an exported per-class score table; CICIDS2017
  therefore shows class support without inventing per-class scores.
- **Fraud:** the original saved XGBoost model scores the untouched test split
  once during export. The site uses 99 threshold confusion matrices, model
  comparisons and a deliberately selected historical transaction sample.
  Browser cost calculations minimise over the exported threshold grid only.
- **Sales:** all 9,993 cleaned Superstore lines, with customer names omitted.
  Filters, grouping, distinct counts and RFM segmentation run in the browser.
  The forecast is a full-dataset snapshot, refitted during export using the
  repository's Holt-Winters method; changing filters does not refit it. The
  displayed error is calculated from that snapshot, rather than copied from
  a figure generated with an earlier package version.
- **Postmortem:** all six saved JSON and Markdown reports, extracted timelines,
  evidence records, ATT&CK mappings and actions. The original independent
  verifier runs during export. Results shown publicly are recorded export-time
  checks, not a claim that the browser re-verifies evidence or generates reports.

## Refreshing the data

Check out the four original repositories into a parent directory using the
names `postmortem-source`, `intrusion-source`, `fraud-source`, `sales-source`.
The exporter needs `pandas`, `numpy`, `scikit-learn`, `xgboost`, `joblib`,
`pyarrow`, `statsmodels` and `pydantic` locally:

```sh
python scripts/export-dashboard-data.py --sources /absolute/path/to/checkouts
node scripts/check-dashboard-data.mjs
```

Inspect the diffs and provenance commits before publishing changed snapshots.
Export asserts the original fraud cutoff counts and that all six reports pass
the original verifier. It makes no live LLM requests.

## Publishing

1. Commit the dashboard source and data changes on `main`.
2. Copy the contents of `public/dashboards/` to the root of `gh-pages`, preserving
   the `.nojekyll` marker, and commit/push that branch.
3. Repository **Settings → Pages** uses **Deploy from a branch**, **gh-pages**,
   **/(root)**. GitHub's automatic Pages deployment publishes branch updates.
4. Verify the hub, all four pages, controls and downloads on the deployed URL.

For example, an isolated worktree can publish without changing the main checkout:

```sh
git worktree add /tmp/naman-dashboard-pages gh-pages
rsync -a --delete --exclude=.git public/dashboards/ /tmp/naman-dashboard-pages/
git -C /tmp/naman-dashboard-pages add -A
git -C /tmp/naman-dashboard-pages commit -m "Publish updated dashboard snapshots"
git -C /tmp/naman-dashboard-pages push origin gh-pages
```

The legacy `NamanSaini04.github.io` repository's obsolete `www.naman-saini.com`
custom-domain association was removed to prevent project Pages sites inheriting
a redirect to the Vercel portfolio. No production DNS records were changed.
