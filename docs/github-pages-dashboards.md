# GitHub Pages dashboards

All eight portfolio dashboards are browser applications. They are sourced
from `public/dashboards/` and published from the `gh-pages` branch of this
repository. The portfolio itself remains on its existing Vercel deployment.

Public hub: https://namansaini04.github.io/naman-ai-portfolio/

| Project | Pages path |
| --- | --- |
| Incident Postmortem Explorer | `/postmortem/` |
| Network Intrusion Detection | `/intrusion/` |
| Financial Fraud Analytics | `/fraud/` |
| E-commerce Sales Analytics | `/sales/` |
| Cybersecurity Incident Analytics | `/incidents/` |
| Airline Delay Analytics | `/airline/` |
| Cybersecurity SOC Copilot | `/soc/` |
| UK Data & AI Job Market | `/jobs/` |

## Runtime

There is no build step for the dashboard collection. It consists of HTML, CSS,
JavaScript, a portrait and versioned JSON snapshots. Links and data paths are
relative, so both a repository subpath and a dedicated domain work. The site
requires JavaScript. Fonts fall back to system fonts if Google Fonts is blocked.

Entry HTML uses a release query on shared JavaScript and CSS URLs so returning visitors load the expanded collection rather than a previous browser-cached script. Update that release value when changing shared assets.

All eight dashboards offer live public-data views via the existing Vercel
portfolio API. These are separate from the saved project results.
Historical and public-data views need no API keys, LLM calls, Python server or live transaction scoring. The optional SOC AI analyst uses the existing server-side AI Gateway connection.
The existing project repositories retain their complete original applications.

## Data provenance and limits

`data/manifest.json` records each source commit. Each dashboard links directly
to its source revision. Snapshot export is manual; historical tabs retain those fixed project results.
Live tabs are separate and show when their public sources were checked.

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

## Remaining four dashboards

- **Incidents:** the original cleaning pipeline reproduces 18,000 synthetic records and the saved headline totals. Null response times stay null and are excluded from the SLA denominator. A pandas-2 compatibility adapter changes only the text-column selector; totals and rates are asserted against the repository output.
- **Airline:** committed 2015 aggregates preserve carrier-specific and national scopes. The external 2024 benchmark remains a separate tab. Cost recovery is an explicitly hypothetical scenario.
- **SOC:** the deterministic workflow runs once per fixture during export, producing three saved investigations and original PDFs. Analyst review runs in session storage in the browser. Reviewed JSON includes that session history; original PDFs remain unreviewed snapshots. No actions or API calls are executed.
- **Jobs:** all six committed aggregate exports, including source completeness and low-sample flags. The data date remains visible; the historical analytics remain fixed. A separate Live vacancies tab retrieves current employer postings. Role and seniority salary quantiles are not averaged together.

## Live public-data views

`GET https://naman-saini.com/api/live-dashboard?kind=jobs` queries the same 19
public company boards configured in the original project (Greenhouse, Ashby,
Lever). Only data/AI titles are returned. Unlisted Ashby postings and unsafe
source URLs are excluded. Location and career level are indicative; visitors
must verify requirements in the linked employer advert. The response reports
unavailable boards and never treats a failed source as an empty board.

`GET https://naman-saini.com/api/live-dashboard?kind=airline` reads the FAA NAS
`https://nasstatus.faa.gov/api/airport-events` feed. It preserves original notice
text, validity times and source-update times. Operating restrictions are not
represented as blanket airport closures. These are US airport notices, not
individual flight status or new delay-risk predictions.

The API allows only five hard-coded collections (`jobs`, `airline`, `threats`,
`complaints`, `rates`); it is not a generic URL proxy. It uses public GET endpoints without API credentials. CORS supports the
GitHub Pages dashboards. Edge/warm-instance caches are up to 15 minutes for jobs
and 2 minutes for FAA notices, shortened for partial failures. Public-context
feeds are cached for up to one hour, retaining their own publication dates. Client refresh
runs only while the live view is open and visible. API failure retains the last
successful check time and labels cached results stale; a cold outage is shown
as unavailable. Historical snapshots are never substituted for live records.

The four security dashboards share `kind=threats`, a current CISA KEV catalog
feed. If cisa.gov is unavailable, the relay uses CISA’s own `cisagov/kev-data`
GitHub mirror. Catalog version and source release time are independent of fetch
time. “Unknown” ransomware use stays unknown. These records are external threat
context; they are not project detections, new model evaluations or generated
incident reports.

Fraud uses `kind=complaints`, the latest 100 CFPB search results for `fraud`,
sorted by received date. Only public metadata is relayed. Narratives, names,
addresses and ZIP codes are excluded. The UI labels these as allegations,
explains the bounded sample and publication delay, and does not rank companies
by risk or change fraud-model scores.

E-commerce uses `kind=rates`, current Frankfurter USD reference rates for ten
quote currencies, with source dates and underlying observation-date spans.
The illustrative converter does not alter historical Superstore totals or its
saved forecast. Rates are references rather than live execution or checkout
quotes; reference/pegged rates are distinguished when no contributing blended
observations are returned.

`assets/live.js` owns live filters, status, pagination and CSV exports;
`assets/context.js` renders the three public-context feed types.
`assets/live.css` retains the existing dashboard palettes. New API-fed CSV cells
are protected against spreadsheet formula injection. The existing historical
filters, calculations and exports remain independent.

Validation:

```sh
npm run test:live
node scripts/check-dashboard-data.mjs
node scripts/check-dashboard-colours.mjs
npm run test:cv
npm run build
```

## Refreshing the data

Check out the four original repositories into a parent directory using the
names `postmortem-source`, `intrusion-source`, `fraud-source`, `sales-source`.
The exporter needs `pandas`, `numpy`, `scikit-learn`, `xgboost`, `joblib`,
`pyarrow`, `statsmodels` and `pydantic` locally:

```sh
python scripts/export-dashboard-data.py --sources /absolute/path/to/checkouts
python scripts/export-remaining-dashboard-data.py --sources /absolute/path/to/checkouts
node scripts/check-dashboard-data.mjs
```

The second exporter additionally expects `airline-source`, `incidents-source`, `soc-source` and `jobs-source` directories, and uses ReportLab for the saved SOC PDFs.

Inspect the diffs and provenance commits before publishing changed snapshots.
Export asserts the original fraud cutoff counts and that all six reports pass
the original verifier. It makes no live LLM requests.

## Publishing

1. Commit the dashboard source and data changes on `main`.
2. Copy the contents of `public/dashboards/` to the root of `gh-pages`, preserving
   the `.nojekyll` marker, and commit/push that branch.
3. Repository **Settings → Pages** uses **Deploy from a branch**, **gh-pages**,
   **/(root)**. GitHub's automatic Pages deployment publishes branch updates.
4. Verify the hub, all eight pages, controls and downloads on the deployed URL.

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

## SOC AI analyst

The SOC dashboard has a separate AI analyst tab backed by
`POST https://naman-saini.com/api/soc-analyst`. It calls `openai/gpt-6.2-sol`
through the existing AI Gateway connection using the Responses API. If the primary model has no eligible provider, it falls back once to the already working `openai/gpt-4.1-mini`, before any tool exchange. Account verification, budget and rate-limit errors never trigger that fallback. Model-specific reasoning fields are omitted for GPT-4.1 mini; the UI and exported JSON report the actual model and route.
`SOC_ANALYST_MODEL` can override the server model; the browser cannot choose it.
The existing portfolio assistant is unchanged.

The bounded tool loop reads only the selected bundled synthetic case, retrieves
matching sections of that case’s saved playbook, and optionally searches the
existing cached CISA feed for a product/vendor or CVE. It does not access a live
SIEM, evaluate indicator reputation, accept uploaded evidence, read browser
review notes or execute operational actions. CISA results retain source dates
and stale status and do not establish applicability to a synthetic incident.

Each generated finding carries source IDs. The server rejects unknown IDs and
answers that have not read the case, permitting one correction attempt within
the existing four-response budget; this verifies source identity, not semantic
entailment or model accuracy. The UI separates observations, hypotheses, gaps,
proposed recommendations and public context, and exposes source excerpts.
Conversations are held in tab memory per case, with optional JSON export. A
question is sent only on an explicit button/form action. Client history is
bounded and treated as untrusted; the server retrieves evidence afresh.

The endpoint allows the portfolio and GitHub Pages origins and handles CORS
preflights. Input, tool calls, response tokens, request duration and warm-instance
burst/concurrency/hourly traffic are bounded. These best-effort instance limits
are not a durable global spending cap; Gateway account budgets remain the total
spend control. Credentials stay on the server. No provider errors or secrets
are returned to visitors. A model/source failure never becomes a canned AI
answer or changes the saved reports. `npm run test:soc` covers retrieval, source
validation, context boundaries, errors, CORS, limits and conversation isolation.

Production checks completed on 5 December 2026 after account verification.
The existing portfolio assistant and SOC analyst returned live model responses.
GPT-6.2 Sol currently returns `no_providers_available` on this account, so the
verified route uses GPT-4.1 mini; responses and exports identify that model.

Playbook sections are retrieved for the selected case before generation, and
the first model tool call is constrained to reading that case. Further CISA or
playbook lookups remain model-selected. Recommendations must cite retrieved
playbook IDs. The application permits one source-format correction within its
four-response budget and otherwise returns an error, never an uncited answer.
Fictional fixture domains/IPs must not be presented as confirmed malicious
indicators, and operational recommendations remain conditional on validation
and analyst authorization.

Live smoke checks covered the three bundled cases: authentication evidence
versus an unconfirmed compromise, phishing click-telemetry gaps and conditional
containment, and a CISA CVE-2021-44228 lookup kept separate from the endpoint
case. Source IDs resolved to returned excerpts, the CISA excerpt retained its
catalog/check dates, per-case browser conversations remained isolated, and the
JSON export retained the selected case, answer, sources and actual model route.
These three examples are functional checks, not a detection-accuracy or
production-readiness evaluation. Citation validation verifies source identity,
not that every generated statement follows from its cited source.
