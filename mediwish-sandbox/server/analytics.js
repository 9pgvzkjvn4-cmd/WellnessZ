// Per-workspace analytics (build plan C13). No health data is ever stored: events are product usage only.
import { getDb, J } from './db.js';

export const EVENT_TYPES = new Set(['session_start', 'search', 'topic_view', 'listen', 'lesson_complete', 'compare_view', 'map_view',
  'flashcard_review', 'emergency_shown', 'dose_guard_shown', 'offline_download', 'language_switch', 'demo_step', 'feedback']);

export function track(workspaceId, userId, type, ref = null, value = null, data = null) {
  if (!EVENT_TYPES.has(type)) return;
  getDb().prepare('INSERT INTO analytics_events(workspace_id, user_id, type, ref, value, data) VALUES(?,?,?,?,?,?)')
    .run(workspaceId, userId ?? null, type, ref == null ? null : String(ref).slice(0, 120), value == null ? null : Number(value), data ? JSON.stringify(data).slice(0, 500) : null);
}

export function dashboard(workspaceId, days = 30) {
  const db = getDb();
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const count = (type) => db.prepare('SELECT count(*) n FROM analytics_events WHERE workspace_id=? AND type=? AND at>=?').get(workspaceId, type, since).n;
  const activeUsers = db.prepare('SELECT count(DISTINCT user_id) n FROM analytics_events WHERE workspace_id=? AND at>=? AND user_id IS NOT NULL').get(workspaceId, since).n;
  const listenSeconds = db.prepare("SELECT coalesce(sum(value),0) s FROM analytics_events WHERE workspace_id=? AND type='listen' AND at>=?").get(workspaceId, since).s;
  const topTopics = db.prepare(`SELECT ref, count(*) n FROM analytics_events WHERE workspace_id=? AND type='topic_view' AND at>=? AND ref IS NOT NULL
                                GROUP BY ref ORDER BY n DESC LIMIT 8`).all(workspaceId, since).map((r) => ({ ...r }));
  const topSearches = db.prepare(`SELECT lower(ref) ref, count(*) n FROM analytics_events WHERE workspace_id=? AND type='search' AND at>=? AND ref IS NOT NULL
                                  GROUP BY lower(ref) ORDER BY n DESC LIMIT 8`).all(workspaceId, since).map((r) => ({ ...r }));
  const daily = db.prepare(`SELECT substr(at,1,10) day, count(*) events, count(DISTINCT user_id) users FROM analytics_events
                            WHERE workspace_id=? AND at>=? GROUP BY day ORDER BY day`).all(workspaceId, since).map((r) => ({ ...r }));
  const feedback = db.prepare('SELECT count(*) n FROM feedback WHERE workspace_id=? AND at>=?').get(workspaceId, since).n;
  return {
    days, active_users: activeUsers, searches: count('search'), topic_views: count('topic_view'),
    listening_minutes: Math.round((listenSeconds / 60) * 10) / 10, lessons_completed: count('lesson_complete'),
    compare_views: count('compare_view'), emergency_cards: count('emergency_shown'), feedback, top_topics: topTopics, top_searches: topSearches, daily,
  };
}

function csvCell(v) {
  if (v == null) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function eventsCsv(workspaceId) {
  const rows = getDb().prepare(`SELECT e.at, e.type, e.ref, e.value, u.display_name user FROM analytics_events e LEFT JOIN users u ON u.id = e.user_id
                                WHERE e.workspace_id = ? ORDER BY e.at`).all(workspaceId);
  const lines = ['at,type,ref,value,user'];
  for (const r of rows) lines.push([r.at, r.type, r.ref, r.value, r.user].map(csvCell).join(','));
  return lines.join('\n');
}

export function feedbackCsv(workspaceId) {
  const rows = getDb().prepare(`SELECT f.at, f.kind, f.rating, f.page, f.message, u.display_name user FROM feedback f LEFT JOIN users u ON u.id = f.user_id
                                WHERE f.workspace_id = ? ORDER BY f.at`).all(workspaceId);
  const lines = ['at,kind,rating,page,message,user'];
  for (const r of rows) lines.push([r.at, r.kind, r.rating, r.page, r.message, r.user].map(csvCell).join(','));
  return lines.join('\n');
}

export function listFeedback(workspaceId) {
  return getDb().prepare(`SELECT f.id, f.at, f.kind, f.rating, f.page, f.message, f.viewport, f.snapshot, u.display_name user FROM feedback f
                          LEFT JOIN users u ON u.id = f.user_id WHERE f.workspace_id = ? ORDER BY f.at DESC LIMIT 200`).all(workspaceId)
    .map((r) => ({ ...r, snapshot: J.parse(r.snapshot, null) }));
}
