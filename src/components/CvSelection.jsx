import { createContext, useContext, useEffect, useState } from 'react'
import { getCvShareUrl, getCvVariant, normalizeCvSelection, resolveCvSelection } from '../data/cvCatalog.js'

const CvContext = createContext(null)
const storageKey = 'portfolio-cv-selection'

function readSelection() {
  let saved = {}
  try { saved = JSON.parse(sessionStorage.getItem(storageKey) || '{}') } catch { /* Selection also works without browser storage. */ }
  return resolveCvSelection(window.location.search, saved)
}

function saveSelection(selection) {
  try { sessionStorage.setItem(storageKey, JSON.stringify(selection)) } catch { /* The URL remains shareable without storage. */ }
}

export function CvSelectionProvider({ children }) {
  const [selection, setSelection] = useState(readSelection)

  useEffect(() => { saveSelection(selection) }, [selection])

  useEffect(() => {
    if (window.location.hash !== '#cv') return
    const frame = window.requestAnimationFrame(() => document.getElementById('cv')?.scrollIntoView({ behavior: 'instant', block: 'start' }))
    return () => window.cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    function syncFromUrl() { setSelection(readSelection()) }
    window.addEventListener('popstate', syncFromUrl)
    return () => window.removeEventListener('popstate', syncFromUrl)
  }, [])

  function choose(next) {
    const clean = normalizeCvSelection(next)
    setSelection(clean)
    saveSelection(clean)
    const url = new URL(window.location.href)
    for (const key of ['country', 'role']) {
      if (clean[key]) url.searchParams.set(key, clean[key])
      else url.searchParams.delete(key)
    }
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }

  const cv = getCvVariant(selection)
  return (
    <CvContext.Provider value={{ selection, cv, shareUrl: getCvShareUrl(selection), chooseCountry: country => choose({ country, role: selection.role }), chooseRole: role => choose({ country: selection.country, role }) }}>
      {children}
    </CvContext.Provider>
  )
}

export function useCvSelection() {
  const context = useContext(CvContext)
  if (!context) throw new Error('CV selection requires its provider.')
  return context
}
