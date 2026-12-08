/**
 * GET  /api/sync?since=<rev>  … その rev より後の変更を受け取る
 * POST /api/sync { changes }   … この端末の変更を送る
 */
import { requireUser } from './_lib/auth.js'
import { allow, HttpError, jsonBody, route } from './_lib/http.js'
import { pull, push, validateChanges } from './_lib/sync.js'

export default route(async (req) => {
  const method = allow(req, ['GET', 'POST'])
  const u = await requireUser(req)
  if (method === 'GET') {
    const since = Number(req.query.since ?? 0)
    if (!Number.isFinite(since) || since < 0) throw new HttpError(400, 'since が不正です')
    return pull(u.id, since)
  }
  const body = jsonBody(req)
  const rev = await push(u.id, validateChanges(body.changes))
  return { ok: true, rev }
})
