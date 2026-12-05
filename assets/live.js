import { createPublicContextViews } from './context.js?v=20261205-context-1';

export function createLiveDashboards(core) {
  const { state, esc, num, metrics, panel, note, field, download, csv, render } = core;
  const fetchImpl = core.fetchImpl || ((...args) => fetch(...args));
  const defaults = { liveCountry:'GB', liveRole:'All data roles', liveLevel:'all', liveQuery:'', liveAirport:'', liveType:'All notices', livePage:1 };
  Object.assign(state, defaults);
  const entries = new Map();
  const entryFor = kind => { if (!entries.has(kind)) entries.set(kind, { data:null, loading:false, error:false, nextAt:0 }); return entries.get(kind); };
  let timer = null;
  const date = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toLocaleString('en-GB', { timeZone:'UTC', dateStyle:'medium', timeStyle:'short' })+' UTC' : 'Not stated';
  const input = (key, label, placeholder) => `<div class="field"><label for="${key}">${esc(label)}</label><input id="${key}" data-state="${key}" type="search" value="${esc(state[key])}" placeholder="${esc(placeholder)}" maxlength="100"></div>`;
  const href = value => { try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; } catch { return null; } };
  const context=createPublicContextViews({...core,entryFor,date,href});
  const feeds={jobs:'jobs',airline:'notices',threats:'threats',complaints:'complaints',rates:'rates'};
  const levelNames = { 'early-career':'Early-career title', senior:'Senior / leadership title', unspecified:'Level not explicit in title' };

  function filteredJobs() {
    const rows = entryFor('jobs').data?.jobs || [];
    const query = state.liveQuery.toLowerCase().trim();
    return rows.filter(job => (state.liveRole === 'All data roles' || job.role === state.liveRole)
      && (state.liveCountry === 'all' || (state.liveCountry === 'other' ? !job.countries.some(country => ['GB','DE','AE'].includes(country)) : job.countries.includes(state.liveCountry)))
      && (state.liveLevel === 'all' || job.titleLevel === state.liveLevel)
      && (!query || `${job.title} ${job.company} ${job.location}`.toLowerCase().includes(query)));
  }

  function filteredNotices() {
    const query = state.liveAirport.trim().toLowerCase();
    return (entryFor('airline').data?.notices || []).filter(item => (state.liveType === 'All notices' || item.type === state.liveType)
      && (!query || `${item.airport} ${item.airportName}`.toLowerCase().includes(query)));
  }

  function sidebar(kind) {
    if (!['jobs','airline'].includes(kind)) return context.sidebar(kind);
    if (kind === 'jobs') return field('liveCountry','Vacancy location',[['GB','United Kingdom'],['DE','Germany'],['AE','UAE'],['all','All locations'],['other','Other / unspecified']])
      + field('liveRole','Current vacancy role',['All data roles','AI Engineer','ML Engineer','Data Engineer','Data Analyst','Data Scientist','Analytics Engineer','BI Developer','Data Architect','Data Leadership'])
      + field('liveLevel','Level indicated by title',[['all','All levels'],['early-career','Graduate / intern / junior'],['senior','Senior / leadership'],['unspecified','Not explicit']])
      + input('liveQuery','Find a vacancy','Role, employer or location');
    const types = [...new Set((entryFor('airline').data?.notices || []).map(item => item.type))].sort();
    return input('liveAirport','Find an airport','IATA code or airport name') + field('liveType','FAA notice type',['All notices',...types]);
  }

  function status(kind) {
    const entry = entryFor(kind), data = entry.data;
    const outdated = data && (data.status === 'stale' || Date.now() - Date.parse(data.fetchedAt) > Math.max(data.refreshAfterSeconds * 2000, 600_000));
    const warning = entry.error || outdated;
    const message = warning ? data ? `Refresh unavailable. Showing the last successful data, checked ${date(data.fetchedAt)}.` : 'The live source is temporarily unavailable. Try again, or explore the historical views.'
      : entry.loading ? 'Checking the live source…' : data ? `Checked ${date(data.fetchedAt)} · Refreshes automatically while this view is open.` : 'Loading live data…';
    return `<section class="live-status ${warning?'live-warning':''}" aria-label="Live source status" aria-busy="${entry.loading}"><output aria-live="polite">${esc(message)}</output><button id="live-refresh" type="button" class="button" data-live="refresh" ${entry.loading?'disabled':''}>${entry.loading?'Checking…':'Refresh data'}</button></section>`;
  }

  function jobsView() {
    const entry = entryFor('jobs'), data = entry.data;
    if (!data) return status('jobs') + panel('Current data & AI vacancies','Direct public employer boards','<p class="empty">'+(entry.error?'Live vacancies could not be loaded.':'Loading current vacancies…')+'</p>');
    const rows = filteredJobs(), pages = Math.max(1, Math.ceil(rows.length / 24));
    const current = Math.min(pages, Math.max(1, state.livePage));
    const visible = rows.slice((current-1)*24,current*24);
    const available = data.sources.filter(source => source.status === 'ok');
    const unavailable = data.sources.filter(source => source.status !== 'ok');
    const cards = visible.map(job => {
      const url = href(job.url);
      return `<article class="live-job"><div class="live-job-top"><span>${esc(job.company)}</span><span class="pill">${esc(levelNames[job.titleLevel] || 'Check vacancy')}</span></div><h3>${esc(job.title)}</h3><p>${esc(job.location)}</p><p class="live-meta">${esc(job.role)} · ${esc(job.provider)}<br>${job.publishedAt?'Published: '+esc(date(job.publishedAt)):job.updatedAt?'Source updated: '+esc(date(job.updatedAt)):'Publication date not provided'}</p>${url?`<a class="button" href="${esc(url)}" target="_blank" rel="noopener noreferrer">View vacancy</a>`:'<p>Source link unavailable</p>'}</article>`;
    }).join('');
    return status('jobs') + (unavailable.length ? note(`<strong>Partial coverage:</strong> ${available.length} of ${data.sources.length} company boards responded. Unavailable: ${esc(unavailable.map(source=>source.company).join(', '))}. Totals cover responding boards only.`,true) : '')
      + metrics([['Matching vacancies',num(rows.length),'Current filters · tracked employers'],['Company boards',`${available.length} / ${data.sources.length}`,'Sources responding at last check'],['Employers matching',num(new Set(rows.map(job=>job.company)).size),'Within this selection'],['Role scope','Data & AI','Classified from vacancy titles']])
      + panel('Current vacancies','Location and career level are indicative. Check the original advert for experience, work permission and application eligibility.',cards?`<div class="live-job-grid">${cards}</div><div class="live-pagination"><button id="live-previous" type="button" class="button" data-live="previous" ${current===1?'disabled':''}>Previous</button><p>Page ${current} of ${pages} · ${rows.length} matching vacancies</p><button id="live-next" type="button" class="button" data-live="next" ${current===pages?'disabled':''}>Next</button></div>`:'<p class="empty">No current vacancies match these filters on the responding boards. Try another location, role or title level.</p>')
      + `<details class="live-sources"><summary>Live sources and coverage</summary><p>${esc(data.coverage)} Each listing links to its original employer advert. A source publication date may be older than this check; it remains published on that board.</p><ul>${data.sources.map(source=>`<li>${esc(source.company)} · ${esc(source.provider)} · ${source.status==='ok'?`${source.matched} data/AI titles`:'Unavailable'}</li>`).join('')}</ul></details>`;
  }

  function airlineView() {
    const entry = entryFor('airline'), data = entry.data;
    if (!data) return status('airline') + panel('Current US airport notices','FAA National Airspace System Status','<p class="empty">'+(entry.error?'Live airport notices could not be loaded.':'Loading the FAA feed…')+'</p>');
    const rows = filteredNotices();
    const programs = rows.filter(row => ['Ground stop','Ground delay program','Arrival delay','Departure delay'].includes(row.type));
    const cards = rows.map(row=>`<article class="live-notice"><div class="live-job-top"><span class="pill">${esc(row.type)}</span><span>${esc(row.airport)}</span></div><h3>${esc(row.airportName)}</h3><p class="live-notice-text">${esc(row.notice)}</p><dl class="live-times"><div><dt>Validity begins</dt><dd>${esc(date(row.startsAt))}</dd></div><div><dt>Validity ends</dt><dd>${esc(date(row.endsAt))}</dd></div><div><dt>Source last changed</dt><dd>${esc(date(row.updatedAt))}</dd></div></dl></article>`).join('');
    return status('airline') + note('FAA notices can apply only to specific aircraft, operating hours or operations. Read the complete notice. Counts describe published airport notices, not the proportion of delayed flights.')
      + metrics([['Matching notices',num(rows.length),'Current airport / type filters'],['Airports with notices',num(new Set(rows.map(row=>row.airport)).size),'Within the selected FAA notices'],['Delay / ground programs',num(programs.length),'Selected published notices'],['Coverage','US airports','FAA NAS operational status']])
      + panel('FAA airport status notices','This view provides current airport operating notices. Your 2015 airline results remain in the historical tabs.',cards?`<div class="live-job-grid">${cards}</div>`:'<p class="empty">No published FAA notices match these filters. This does not certify that every flight is on time.</p>')
      + `<p class="live-source-link">Source: <a href="https://nasstatus.faa.gov/" target="_blank" rel="noopener noreferrer">FAA National Airspace System Status</a> · Airport-level coverage; individual flight status is not included. For travel decisions, confirm details with the airline and airport.</p>`;
  }

  async function load(kind) {
    const entry = entryFor(kind);
    if (entry.loading) return;
    entry.loading = true;
    entry.error = false;
    render();
    try {
      const response = await fetchImpl(`https://naman-saini.com/api/live-dashboard?kind=${kind}`, { credentials:'omit', signal:AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error('Live feed unavailable');
      const data = await response.json();
      if (data.kind !== kind || !Number.isFinite(Date.parse(data.fetchedAt)) || !Array.isArray(data[feeds[kind]]) || (kind==='jobs'&&!Array.isArray(data.sources))) throw new Error('Invalid live data');
      entry.data = data;
      entry.nextAt = Date.now() + Math.max(60, Number(data.refreshAfterSeconds)||300)*1000;
    } catch {
      entry.error = true;
      entry.nextAt = Date.now() + 60_000;
    } finally {
      entry.loading = false;
      if (state.tab === 'live') render();
    }
  }

  function activate(kind) {
    if (state.tab !== 'live' || !Object.hasOwn(feeds,kind)) { if (timer) clearInterval(timer); timer=null; return; }
    const entry = entryFor(kind);
    if (!entry.loading && Date.now() >= entry.nextAt) void load(kind);
    if (!timer) timer=setInterval(()=>{ if (document.visibilityState==='visible' && state.tab==='live' && Date.now()>=entryFor(kind).nextAt) void load(kind); },30_000);
  }

  function bind(kind) {
    document.querySelectorAll('[data-live]').forEach(button=>button.addEventListener('click',()=>{
      if (button.dataset.live === 'refresh') void load(kind);
      else { state.livePage=Math.max(1,state.livePage+(button.dataset.live==='next'?1:-1)); render(); }
    }));
    activate(kind);
  }

  function exportCurrent(kind) {
    const data = entryFor(kind).data;
    if (!data) return;
    const safeCell = value => typeof value==='string' && /^[=+@\-\t\r]/.test(value) ? "'"+value : value;
    const rows = !['jobs','airline'].includes(kind) ? context.exportRows(kind) : kind === 'jobs'
      ? [['Company','Title','Role','Location','Title level','Published','Updated','Source','Vacancy URL','Checked'],...filteredJobs().map(job=>[job.company,job.title,job.role,job.location,job.titleLevel,job.publishedAt,job.updatedAt,job.provider,job.url,data.fetchedAt])]
      : [['Airport','Name','Notice type','Original notice','Validity begins','Validity ends','Source last changed','Feed checked'],...filteredNotices().map(row=>[row.airport,row.airportName,row.type,row.notice,row.startsAt,row.endsAt,row.updatedAt,data.fetchedAt])];
    download(`${kind}-current-data.csv`,csv(rows.map(row=>row.map(safeCell))),'text/csv');
  }

  return { sidebar, view:kind=>kind==='jobs'?jobsView():kind==='airline'?airlineView():status(kind)+context.view(kind), bind, load, reset:()=>{Object.assign(state,defaults);context.reset();}, exportCurrent, filteredJobs, filteredNotices, hasData:kind=>Boolean(entryFor(kind).data), context };
}
