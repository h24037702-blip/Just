const token = process.env.SUPABASE_ACCESS_TOKEN?.trim()
const projectRef = process.env.SUPABASE_PROJECT_REF?.trim()

if (!token || !projectRef) {
  console.error('SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required')
  process.exit(2)
}

const query = `
WITH relation_sizes AS (
  SELECT
    n.nspname AS schema_name,
    c.relname AS relation_name,
    c.relkind::text AS relation_kind,
    GREATEST(c.reltuples::bigint, 0) AS estimated_rows,
    pg_table_size(c.oid)::bigint AS table_bytes,
    pg_indexes_size(c.oid)::bigint AS index_bytes,
    pg_total_relation_size(c.oid)::bigint AS total_bytes
  FROM pg_class AS c
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'm')
),
totals AS (
  SELECT
    pg_database_size(current_database())::bigint AS database_bytes,
    COALESCE(SUM(total_bytes), 0)::bigint AS public_relation_bytes,
    COALESCE(SUM(table_bytes), 0)::bigint AS public_table_bytes,
    COALESCE(SUM(index_bytes), 0)::bigint AS public_index_bytes
  FROM relation_sizes
)
SELECT
  t.database_bytes,
  t.public_relation_bytes,
  t.public_table_bytes,
  t.public_index_bytes,
  r.schema_name,
  r.relation_name,
  r.relation_kind,
  r.estimated_rows,
  r.table_bytes,
  r.index_bytes,
  r.total_bytes
FROM totals AS t
LEFT JOIN relation_sizes AS r ON TRUE
ORDER BY r.total_bytes DESC NULLS LAST, r.relation_name ASC;
`

const endpoint = `https://api.supabase.com/v1/projects/${encodeURIComponent(projectRef)}/database/query`
const response = await fetch(endpoint, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ query, read_only: true }),
})

const text = await response.text()
let payload
try {
  payload = text ? JSON.parse(text) : null
} catch {
  console.error(`Supabase Management API returned non-JSON (HTTP ${response.status})`)
  process.exit(3)
}

if (!response.ok) {
  const safe = payload && typeof payload === 'object'
    ? JSON.stringify(payload)
    : String(payload ?? '')
  console.error(`Supabase Management API query failed (HTTP ${response.status}): ${safe}`)
  process.exit(4)
}

const pickRows = (value) => {
  if (Array.isArray(value)) return value
  if (!value || typeof value !== 'object') return []
  for (const key of ['data', 'result', 'rows']) {
    if (Array.isArray(value[key])) return value[key]
  }
  return []
}

const rows = pickRows(payload)
if (rows.length === 0) {
  console.error('Database audit query returned no rows')
  process.exit(5)
}

const number = (value) => {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}
const fmtBytes = (bytes) => {
  const value = number(bytes)
  const units = ['B', 'KiB', 'MiB', 'GiB']
  let n = value
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i += 1
  }
  return `${n.toFixed(i === 0 ? 0 : 2)} ${units[i]}`
}
const esc = (value) => String(value ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ')

const first = rows[0] ?? {}
const relations = rows
  .filter((row) => row && row.relation_name)
  .map((row) => ({
    schema: String(row.schema_name ?? 'public'),
    name: String(row.relation_name),
    kind: String(row.relation_kind ?? ''),
    estimatedRows: number(row.estimated_rows),
    tableBytes: number(row.table_bytes),
    indexBytes: number(row.index_bytes),
    totalBytes: number(row.total_bytes),
  }))
  .sort((a, b) => b.totalBytes - a.totalBytes)

const classify = (name) => {
  const n = name.toLowerCase()
  if (n.startsWith('travel_')) return 'Travel'
  if (n === 'letters' || n.startsWith('letter_')) return 'Letters'
  if (n.startsWith('forum_')) return 'Forum'
  if (n.startsWith('syzygy_')) return 'Syzygy'
  if (n.startsWith('wechat_') || n.includes('wechat')) return 'WeChat'
  if (n.startsWith('diary_')) return 'Diary'
  if (n.startsWith('wallet_')) return 'Wallet'
  if (n === 'llm_usage' || n.startsWith('llm_usage_')) return 'LLM usage'
  if (n === 'messages' || n === 'sessions') return 'Chat archive'
  if (n.startsWith('rp_')) return 'RP'
  if (n.startsWith('veyr_library_')) return 'Library'
  if (n.startsWith('veyr_chat_')) return 'Chat assets/continuity'
  if (n.startsWith('memory_')) return 'Memory'
  return 'Other'
}

const families = new Map()
for (const rel of relations) {
  const family = classify(rel.name)
  const current = families.get(family) ?? { totalBytes: 0, tableBytes: 0, indexBytes: 0, estimatedRows: 0, relations: 0 }
  current.totalBytes += rel.totalBytes
  current.tableBytes += rel.tableBytes
  current.indexBytes += rel.indexBytes
  current.estimatedRows += rel.estimatedRows
  current.relations += 1
  families.set(family, current)
}
const familyRows = [...families.entries()]
  .map(([family, stats]) => ({ family, ...stats }))
  .sort((a, b) => b.totalBytes - a.totalBytes)

const lines = []
lines.push('# Veyr database space audit')
lines.push('')
lines.push(`- Project: \`${projectRef}\``)
lines.push(`- Total PostgreSQL database size: **${fmtBytes(first.database_bytes)}**`)
lines.push(`- Public table+index+TOAST footprint: **${fmtBytes(first.public_relation_bytes)}**`)
lines.push(`- Public table/TOAST bytes: **${fmtBytes(first.public_table_bytes)}**`)
lines.push(`- Public index bytes: **${fmtBytes(first.public_index_bytes)}**`)
lines.push('')
lines.push('## Largest public relations')
lines.push('')
lines.push('| Relation | Total | Table/TOAST | Index | Est. rows |')
lines.push('| --- | ---: | ---: | ---: | ---: |')
for (const rel of relations.slice(0, 40)) {
  lines.push(`| ${esc(rel.name)} | ${fmtBytes(rel.totalBytes)} | ${fmtBytes(rel.tableBytes)} | ${fmtBytes(rel.indexBytes)} | ${rel.estimatedRows.toLocaleString('en-US')} |`)
}
lines.push('')
lines.push('## Approximate feature-family footprint')
lines.push('')
lines.push('| Family | Total | Relations | Est. rows |')
lines.push('| --- | ---: | ---: | ---: |')
for (const row of familyRows) {
  lines.push(`| ${esc(row.family)} | ${fmtBytes(row.totalBytes)} | ${row.relations} | ${row.estimatedRows.toLocaleString('en-US')} |`)
}
lines.push('')
lines.push('> Read-only diagnostic only. Relation sizes are physical PostgreSQL estimates; no rows were read from user content and no database objects were modified.')

const markdown = lines.join('\n')
console.log(markdown)

const summaryPath = process.env.GITHUB_STEP_SUMMARY
if (summaryPath) {
  const fs = await import('node:fs/promises')
  await fs.appendFile(summaryPath, markdown + '\n', 'utf8')
}
