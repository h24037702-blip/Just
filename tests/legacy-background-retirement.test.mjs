import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const migration = fs.readFileSync(
  'supabase/migrations/20261128100000_veyr_retire_legacy_feed_lounge_background.sql',
  'utf8',
)

test('legacy Feed and Lounge automatic background jobs are retired without deleting their data', () => {
  assert.match(migration, /feed-content-notifications/u)
  assert.match(migration, /lounge-api-recovery/u)
  assert.match(migration, /cron\.unschedule/u)
  assert.match(migration, /drop trigger if exists agent_feed_content_notification/iu)

  assert.doesNotMatch(migration, /drop\s+table/iu)
  assert.doesNotMatch(migration, /delete\s+from\s+public\.agent_feed_items/iu)
  assert.doesNotMatch(migration, /delete\s+from\s+public\.lounge_/iu)
})
