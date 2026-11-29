import { getAutomaticCvSelection, getCvVariant } from '../src/data/cvCatalog.js'
import { showCV } from '../src/data/siteConfig.js'

export default function handler(req, res) {
  // Never cache a location-dependent redirect for a different visitor.
  res.setHeader('Cache-Control', 'private, no-store, max-age=0')
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).end()
  }
  if (!showCV) return res.status(404).end()

  const selection = getAutomaticCvSelection(req.headers['x-vercel-ip-country'])
  const cv = getCvVariant(selection)
  res.setHeader('Location', cv.url)
  return res.status(307).end()
}
