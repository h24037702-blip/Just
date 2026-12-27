// One SQLite-backed Durable Object per authenticated owner.
const DAY = 86400000
export const HISTORY_TTL = 90 * DAY
export const MAX_THREADS = 1024
export const MAX_ROUNDS = 6
export const MAX_DRAFT_BYTES = 2048
const size = value => new TextEncoder().encode(JSON.stringify(value)).byteLength
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(value)
const json = (value, status=200) => Response.json(value,{status,headers:{'Cache-Control':'no-store'}})
export const validRound = round => round && uuid(round.messageId) && uuid(round.generationId) && Number.isFinite(round.createdAt) && Array.isArray(round.calls) && round.calls.length && size({calls:round.calls,omitted:round.omitted,...(round.replyNotes ? {replyNotes:round.replyNotes} : {})}) <= MAX_DRAFT_BYTES
export const mergeRounds = (existing, round) => [...existing.filter(row => row.messageId !== round.messageId && row.generationId !== round.generationId), round].sort((a,b)=>b.createdAt-a.createdAt || b.messageId.localeCompare(a.messageId)).slice(0,MAX_ROUNDS)
export class ToolHistoryLedger {
  constructor(ctx) {
    this.ctx = ctx
    this.sql = ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS threads (session TEXT PRIMARY KEY, used INTEGER NOT NULL, rounds TEXT NOT NULL)')
    this.sql.exec('CREATE INDEX IF NOT EXISTS threads_used ON threads(used, session)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS maintenance (id INTEGER PRIMARY KEY, last_sweep INTEGER NOT NULL)')
  }
  async fetch(request) {
    if (request.method !== 'POST') return json({error:'method'},405)
    const raw = await request.text()
    if (size(raw) > 16 * 1024) return json({error:'too large'},413)
    let data
    try { data=JSON.parse(raw) } catch { return json({error:'invalid JSON'},400) }
    if (!uuid(data.sessionId)) return json({error:'invalid session'},400)
    if (!['read','append','touch','delete'].includes(data.action)) return json({error:'action'},400)
    if (data.action==='append' && !validRound(data.round)) return json({error:'invalid round'},400)
    const now = Date.now()
    return this.ctx.storage.transactionSync(() => {
      const session = data.sessionId
      const last = this.sql.exec('SELECT last_sweep FROM maintenance WHERE id=1').toArray()[0]?.last_sweep || 0
      if (now-last>=DAY) {
        this.sql.exec('DELETE FROM threads WHERE used <= ?',now-HISTORY_TTL)
        this.sql.exec('INSERT INTO maintenance(id,last_sweep) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET last_sweep=excluded.last_sweep',now)
      }
      if (data.action==='delete') { this.sql.exec('DELETE FROM threads WHERE session=?',session); return json({ok:true}) }
      const current=this.sql.exec('SELECT rounds,used FROM threads WHERE session=?',session).toArray()[0]
      const stale=current && current.used<=now-HISTORY_TTL
      if (stale) this.sql.exec('DELETE FROM threads WHERE session=?',session)
      const rounds=current&&!stale?JSON.parse(current.rounds):[]
      if (data.action==='read') return json({rounds})
      if (data.action==='touch') {
        if (current&&!stale) this.sql.exec('UPDATE threads SET used=? WHERE session=?',now,session)
        return json({ok:true})
      }
      const next=mergeRounds(rounds,data.round)
      this.sql.exec('INSERT INTO threads(session,used,rounds) VALUES(?,?,?) ON CONFLICT(session) DO UPDATE SET used=excluded.used,rounds=excluded.rounds',session,now,JSON.stringify(next))
      this.sql.exec('DELETE FROM threads WHERE session IN (SELECT session FROM threads ORDER BY used DESC,session DESC LIMIT -1 OFFSET ?)',MAX_THREADS)
      return json({ok:true,count:next.length})
    })
  }
}
