import { useState } from 'react'
import RevealSection from './RevealSection'
import SectionHeading from './SectionHeading'
import ArrowIcon from './ArrowIcon'
import { cvCountries, getCvRoles } from '../data/cvCatalog.js'
import { useCvSelection } from './CvSelection.jsx'

export default function CvSection() {
  const { selection, cv, shareUrl, chooseCountry, chooseRole } = useCvSelection()
  const [copyResult, setCopyResult] = useState(null)
  const roles = getCvRoles(selection.country)
  const copyState = copyResult?.url === shareUrl ? copyResult.state : ''

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopyResult({ url: shareUrl, state: 'copied' })
    } catch {
      setCopyResult({ url: shareUrl, state: 'manual' })
    }
  }

  return (
    <RevealSection id="cv" className="grid gap-6 border-t border-white/10 py-12 sm:py-16 md:grid-cols-[1fr_1.5fr] md:gap-12" aria-labelledby="cv-title">
      <SectionHeading id="cv-title" label="07 / CV" title="Curriculum vitae." />
      <div className="surface rounded-2xl border border-white/10 p-6 sm:p-7">
        <p className="leading-relaxed text-slate-300">Choose a country and role to view or download the matching CV. Share its link to open this selection automatically.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-slate-200" htmlFor="cv-country">
            Country
            <select id="cv-country" value={selection.country} onChange={event => chooseCountry(event.target.value)} className="min-h-12 w-full rounded-xl border border-white/20 bg-slate-900 px-3 py-3 text-base text-white">
              <option value="">Select country</option>
              {cvCountries.map(country => <option key={country.id} value={country.id}>{country.label}</option>)}
            </select>
          </label>
          <label className="grid gap-2 text-sm font-medium text-slate-200" htmlFor="cv-role">
            Role
            <select id="cv-role" value={selection.role} onChange={event => chooseRole(event.target.value)} disabled={!selection.country} className="min-h-12 w-full rounded-xl border border-white/20 bg-slate-900 px-3 py-3 text-base text-white disabled:cursor-not-allowed disabled:opacity-50">
              <option value="">Select role</option>
              {roles.map(role => <option key={role.id} value={role.id}>{role.label}</option>)}
            </select>
          </label>
        </div>
        <div className="mt-6" aria-live="polite" aria-atomic="true">
          {cv ? <>
            <h3 className="text-base font-medium text-cyan-300">{cv.headline} · {cv.countryLabel}</h3>
            <p className="mt-3 leading-relaxed text-slate-300">{cv.summary}</p>
          </> : <p className="text-sm leading-relaxed text-slate-400">{selection.country ? 'Select a role to see the matching CV.' : 'Select a country and role to see the matching CV.'}</p>}
        </div>
        {cv && <>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href={cv.url} target="_blank" rel="noopener noreferrer" className="button-primary inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-cyan-300 px-6 py-3 text-sm font-medium text-slate-950 hover:bg-cyan-200" aria-label={`View Naman Saini’s ${cv.countryLabel} ${cv.roleLabel} CV in a new tab`}>
              View CV <ArrowIcon />
            </a>
            <a href={cv.url} download={cv.downloadName} className="button-secondary inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-white/20 px-6 py-3 text-sm font-medium hover:bg-white/10">
              Download PDF <ArrowIcon />
            </a>
            <button type="button" onClick={copyLink} className="inline-flex min-h-12 items-center justify-center rounded-full border border-cyan-300/30 px-5 py-3 text-sm font-medium text-cyan-200 transition-colors hover:bg-cyan-300/10">Copy sharing link</button>
          </div>
          <output className="mt-3 block text-sm text-slate-400">{copyState === 'copied' ? 'Sharing link copied.' : copyState === 'manual' ? 'Copy the sharing link below.' : 'This link includes your selected country and role.'}</output>
          {copyState === 'manual' && <label className="mt-3 grid gap-2 text-sm text-slate-300" htmlFor="cv-share-link">Sharing link<input id="cv-share-link" readOnly value={shareUrl} onFocus={event => event.target.select()} className="min-h-12 min-w-0 w-full rounded-xl border border-white/20 bg-slate-900 px-3 text-sm text-white" /></label>}
        </>}
      </div>
    </RevealSection>
  )
}
