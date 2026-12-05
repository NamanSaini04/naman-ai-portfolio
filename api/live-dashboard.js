import { createLiveDashboardService, liveFeedKinds } from '../server/liveDashboard.js'

const service = createLiveDashboardService()

export function createLiveDashboardHandler(liveService = service) {
  return async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.setHeader('Allow', 'GET, HEAD')
      return res.status(405).json({ error: 'Use GET for public dashboard data.' })
    }
    const kind = req.query?.kind
    if (!liveFeedKinds.includes(kind)) return res.status(400).json({ error: 'Choose a supported public dashboard feed.' })
    try {
      const data = await liveService.get(kind)
      res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${data.refreshAfterSeconds}`)
      if (req.method === 'HEAD') return res.status(200).end()
      return res.status(200).json(data)
    } catch {
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30')
      return res.status(503).json({ kind, status: 'unavailable', error: 'The live source is temporarily unavailable. Historical dashboard views remain available.' })
    }
  }
}

export default createLiveDashboardHandler()
