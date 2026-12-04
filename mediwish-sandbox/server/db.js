// Database: SQLite (built into Node.js 22+). Schema follows section 6 of the build plan.
// Hard rules 1, 3 and the licence rule are enforced here with triggers, so that no code path
// (API, studio, seed, CLI) can publish content that breaks them.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

export const SCHEMA_VERSION = 3;

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS workspaces (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE CHECK (slug GLOB '[a-z0-9]*' AND length(slug) BETWEEN 2 AND 40),
  name TEXT NOT NULL,
  archetype TEXT,
  logo_url TEXT,
  primary_color TEXT NOT NULL DEFAULT '#0F766E',
  accent_color TEXT NOT NULL DEFAULT '#F5B54A',
  enabled_traditions TEXT NOT NULL DEFAULT '[]',
  languages TEXT NOT NULL DEFAULT '["en","hi"]',
  default_language TEXT NOT NULL DEFAULT 'en',
  region TEXT NOT NULL DEFAULT 'IN',
  disclaimer_variant TEXT NOT NULL DEFAULT 'standard',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','expired','archived')),
  expires_at TEXT,
  draft_preview INTEGER NOT NULL DEFAULT 1,
  reset_nightly INTEGER NOT NULL DEFAULT 1,
  guided_demo INTEGER NOT NULL DEFAULT 1,
  welcome_message TEXT,
  admin_code_hash TEXT NOT NULL,
  seed_snapshot TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  data_purged_at TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT,
  display_name TEXT NOT NULL,
  persona TEXT,
  platform_role TEXT CHECK (platform_role IS NULL OR platform_role IN
    ('platform_admin','editor','evidence_reviewer','tradition_expert','safety','language_reviewer')),
  home_workspace_id INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_persona ON users(home_workspace_id, persona) WHERE persona IS NOT NULL;

CREATE TABLE IF NOT EXISTS memberships (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('workspace_admin','editor','learner','viewer')),
  PRIMARY KEY (user_id, workspace_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('workspace_admin','editor','learner','viewer')),
  label TEXT,
  expires_at TEXT NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 25,
  uses INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS user_prefs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  prefs TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (user_id, workspace_id)
);

CREATE TABLE IF NOT EXISTS traditions (
  slug TEXT PRIMARY KEY,
  ord INTEGER NOT NULL,
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  region TEXT,
  i18n TEXT NOT NULL,
  lead_reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS entities (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('herb','mineral','formula','condition','practice','concept','drug','tradition')),
  canonical_name TEXT NOT NULL,
  scientific_name TEXT,
  tradition TEXT,
  wikidata_qid TEXT,
  icd11_code TEXT,
  namaste_code TEXT,
  i18n TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS entity_names (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  normalized TEXT NOT NULL,
  match_key TEXT NOT NULL,
  language TEXT,
  script TEXT,
  tradition TEXT,
  name_type TEXT NOT NULL CHECK (name_type IN ('common','scientific','classical','pinyin','transliteration','brand_excluded')),
  source_id TEXT
);
CREATE INDEX IF NOT EXISTS entity_names_key ON entity_names(match_key);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  tier TEXT NOT NULL CHECK (tier IN ('A','B','C','D')),
  type TEXT NOT NULL CHECK (type IN ('systematic_review','guideline','rct','observational','lab','pharmacopoeia',
    'classical_text','textbook','fact_sheet','regulator_notice','oral')),
  citation TEXT NOT NULL,
  doi TEXT, pmid TEXT, url TEXT, edition TEXT,
  licence TEXT NOT NULL DEFAULT 'unknown',
  reuse_allowed TEXT NOT NULL DEFAULT 'link_and_summary' CHECK (reuse_allowed IN ('none','link_and_summary','quote_short','full')),
  commercial_ok INTEGER NOT NULL DEFAULT 0,
  verified_title TEXT,
  consent_record_id TEXT,
  CHECK (tier <> 'D' OR consent_record_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  workspace_id INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  traditions TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','published','retired')),
  flagship INTEGER NOT NULL DEFAULT 0,
  serious_condition INTEGER NOT NULL DEFAULT 0,
  icon TEXT NOT NULL DEFAULT 'leaf',
  i18n TEXT NOT NULL,
  related TEXT NOT NULL DEFAULT '[]',
  origin TEXT NOT NULL DEFAULT 'ai_draft',
  model_id TEXT,
  prompt_hash TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  seeded INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  review_due_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS topics_slug ON topics(slug, ifnull(workspace_id, 0));

CREATE TABLE IF NOT EXISTS topic_sections (
  id INTEGER PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('safety','summary','classical_source','monograph','research','practice_notes')),
  ord INTEGER NOT NULL DEFAULT 0,
  tradition TEXT,
  body TEXT NOT NULL DEFAULT '{}',
  original_script_text TEXT,
  transliteration TEXT,
  source_id TEXT REFERENCES sources(id),
  locator TEXT
);

CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL DEFAULT 0,
  tradition TEXT NOT NULL,
  condition_slug TEXT,
  approach TEXT,
  approach_topic TEXT,
  claim_type TEXT NOT NULL CHECK (claim_type IN ('traditional_indication','clinical_effect','safety','mechanism','identity')),
  statement TEXT NOT NULL,
  evidence_badge TEXT NOT NULL CHECK (evidence_badge IN ('strong','moderate','limited','traditional_use','not_supported','safety_alert')),
  authenticity_tier TEXT CHECK (authenticity_tier IS NULL OR authenticity_tier IN ('A','B','C','D')),
  badge_rationale TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','published','retired')),
  origin TEXT NOT NULL DEFAULT 'ai_draft',
  model_id TEXT,
  prompt_hash TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS claims_topic ON claims(topic_id);
CREATE INDEX IF NOT EXISTS claims_condition ON claims(condition_slug);

CREATE TABLE IF NOT EXISTS claim_sources (
  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES sources(id),
  locator TEXT,
  quote TEXT,
  supports TEXT NOT NULL DEFAULT 'supports' CHECK (supports IN ('supports','contradicts','context')),
  PRIMARY KEY (claim_id, source_id)
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY,
  object_type TEXT NOT NULL CHECK (object_type IN ('topic','claim','translation','path')),
  object_id TEXT NOT NULL,
  reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewer_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('tradition_expert','evidence_reviewer','language_reviewer','safety','editor')),
  decision TEXT NOT NULL CHECK (decision IN ('approve','request_changes','reject')),
  notes TEXT,
  seeded INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS reviews_object ON reviews(object_type, object_id);

CREATE TABLE IF NOT EXISTS translations (
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  language TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'machine_draft' CHECK (status IN ('machine_draft','bilingual_reviewed','published')),
  translator TEXT,
  reviewer TEXT,
  PRIMARY KEY (object_type, object_id, language)
);

CREATE TABLE IF NOT EXISTS concept_edges (
  id INTEGER PRIMARY KEY,
  from_slug TEXT NOT NULL,
  to_slug TEXT NOT NULL,
  relation TEXT NOT NULL CHECK (relation IN ('treats_traditionally','studied_for','contains','related_concept','same_as_in_tradition','interacts_with')),
  claim_id TEXT REFERENCES claims(id) ON DELETE SET NULL,
  topic_id INTEGER REFERENCES topics(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS learning_paths (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL,
  workspace_id INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
  tradition TEXT,
  level TEXT,
  i18n TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published',
  seeded INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS paths_slug ON learning_paths(slug, ifnull(workspace_id, 0));

CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY,
  path_id INTEGER NOT NULL REFERENCES learning_paths(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  ord INTEGER NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 5,
  topic_slug TEXT,
  i18n TEXT NOT NULL,
  quiz TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  percent INTEGER NOT NULL DEFAULT 0,
  quiz_score INTEGER,
  completed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, workspace_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS library_items (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  object_type TEXT NOT NULL CHECK (object_type IN ('topic','lesson','path')),
  object_ref TEXT NOT NULL,
  collection TEXT NOT NULL DEFAULT 'Saved',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, workspace_id, object_type, object_ref)
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  object_type TEXT NOT NULL DEFAULT 'topic',
  object_ref TEXT NOT NULL,
  section TEXT,
  anchor_text TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS flashcards (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  source_type TEXT,
  source_ref TEXT,
  state TEXT NOT NULL DEFAULT 'new',
  stability REAL, difficulty REAL,
  reps INTEGER NOT NULL DEFAULT 0, lapses INTEGER NOT NULL DEFAULT 0,
  last_review TEXT,
  due_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS safety_rules (
  id INTEGER PRIMARY KEY,
  language TEXT NOT NULL,
  phrase TEXT NOT NULL,
  normalized TEXT NOT NULL,
  category TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS emergency_numbers (
  region TEXT NOT NULL,
  ord INTEGER NOT NULL,
  label TEXT NOT NULL,
  label_hi TEXT,
  number TEXT NOT NULL,
  PRIMARY KEY (region, ord)
);

CREATE TABLE IF NOT EXISTS pronunciation_lexicon (
  term TEXT NOT NULL, lang TEXT, say_as TEXT NOT NULL, say_as_hi TEXT, ipa TEXT, tradition TEXT, reviewed_by TEXT
);
CREATE TABLE IF NOT EXISTS glossary (en TEXT NOT NULL, hi TEXT NOT NULL, note TEXT);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  user_id INTEGER, user_name TEXT,
  workspace_id INTEGER,
  action TEXT NOT NULL,
  object_type TEXT, object_id TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS audit_object ON audit_log(object_type, object_id);

CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  workspace_id INTEGER NOT NULL,
  user_id INTEGER,
  type TEXT NOT NULL,
  ref TEXT,
  value REAL,
  data TEXT
);
CREATE INDEX IF NOT EXISTS analytics_ws ON analytics_events(workspace_id, at);

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id INTEGER,
  page TEXT, kind TEXT, message TEXT NOT NULL, rating INTEGER,
  viewport TEXT, user_agent TEXT, snapshot TEXT
);

CREATE TABLE IF NOT EXISTS issue_reports (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  workspace_id INTEGER, user_id INTEGER,
  claim_id TEXT, topic_slug TEXT, message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', due_at TEXT
);

CREATE TABLE IF NOT EXISTS pipeline_jobs (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  kind TEXT NOT NULL, topic_slug TEXT, model_id TEXT, prompt_hash TEXT,
  input_tokens INTEGER, output_tokens INTEGER, cost_usd REAL,
  status TEXT NOT NULL, detail TEXT
);

-- ---------------------------------------------------------------------------
-- Hard rules enforced in the database (build plan section 6)
-- ---------------------------------------------------------------------------

-- Rule 1: a claim cannot be published with zero linked (non-excluded) sources.
CREATE TRIGGER IF NOT EXISTS claim_publish_needs_source
BEFORE UPDATE OF status ON claims
WHEN NEW.status = 'published' AND (SELECT count(*) FROM claim_sources WHERE claim_id = NEW.id) = 0
BEGIN SELECT RAISE(ABORT, 'HARD_RULE_1: a claim cannot be published without at least one source'); END;

CREATE TRIGGER IF NOT EXISTS claim_insert_published_needs_source
BEFORE INSERT ON claims WHEN NEW.status = 'published'
BEGIN SELECT RAISE(ABORT, 'HARD_RULE_1: insert claims as draft, link sources, then publish'); END;

-- Rule 3: strong and moderate need an evidence_reviewer approval; safety alerts need a safety approval.
CREATE TRIGGER IF NOT EXISTS claim_publish_needs_evidence_review
BEFORE UPDATE OF status ON claims
WHEN NEW.status = 'published' AND NEW.evidence_badge IN ('strong','moderate')
 AND NOT EXISTS (SELECT 1 FROM reviews WHERE object_type='claim' AND object_id=NEW.id
                 AND role='evidence_reviewer' AND decision='approve')
BEGIN SELECT RAISE(ABORT, 'HARD_RULE_3: strong and moderate badges need an evidence reviewer approval'); END;

CREATE TRIGGER IF NOT EXISTS claim_publish_needs_safety_review
BEFORE UPDATE OF status ON claims
WHEN NEW.status = 'published' AND NEW.evidence_badge = 'safety_alert'
 AND NOT EXISTS (SELECT 1 FROM reviews WHERE object_type='claim' AND object_id=NEW.id
                 AND role='safety' AND decision='approve')
BEGIN SELECT RAISE(ABORT, 'HARD_RULE_3: safety alerts need a safety reviewer approval'); END;

-- A published claim may not silently change its badge or statement: it must go back to draft first.
CREATE TRIGGER IF NOT EXISTS claim_published_is_frozen
BEFORE UPDATE OF evidence_badge, statement ON claims
WHEN OLD.status = 'published' AND NEW.status = 'published'
BEGIN SELECT RAISE(ABORT, 'PUBLISHED_FROZEN: move the claim back to draft before editing it'); END;

-- Licence register: copied text only when the source licence allows it.
CREATE TRIGGER IF NOT EXISTS claim_source_quote_licence
BEFORE INSERT ON claim_sources
WHEN NEW.quote IS NOT NULL AND length(NEW.quote) > 0
 AND (SELECT reuse_allowed FROM sources WHERE id = NEW.source_id) NOT IN ('quote_short','full')
BEGIN SELECT RAISE(ABORT, 'LICENCE: this source does not allow copied text'); END;

CREATE TRIGGER IF NOT EXISTS section_quote_licence
BEFORE INSERT ON topic_sections
WHEN NEW.original_script_text IS NOT NULL AND length(NEW.original_script_text) > 0 AND NEW.source_id IS NOT NULL
 AND (SELECT reuse_allowed FROM sources WHERE id = NEW.source_id) NOT IN ('quote_short','full')
BEGIN SELECT RAISE(ABORT, 'LICENCE: this source does not allow quoting original text'); END;

-- Removing the last source of a published claim is not allowed either.
CREATE TRIGGER IF NOT EXISTS claim_source_delete_guard
BEFORE DELETE ON claim_sources
WHEN (SELECT status FROM claims WHERE id = OLD.claim_id) = 'published'
 AND (SELECT count(*) FROM claim_sources WHERE claim_id = OLD.claim_id) <= 1
BEGIN SELECT RAISE(ABORT, 'HARD_RULE_1: cannot remove the last source of a published claim'); END;
`;

let db;

export function openDb(file = config.dbFile) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new DatabaseSync(file);
  d.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  d.exec(SCHEMA);
  d.prepare("INSERT INTO meta(key,value) VALUES('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(String(SCHEMA_VERSION));
  return d;
}

export function getDb() {
  if (!db) db = openDb();
  return db;
}

export function setDb(d) { db = d; }

const depth = new WeakMap();
/** Run fn in a transaction. Nested calls use savepoints, so helpers can call each other safely. */
export function tx(d, fn) {
  const level = depth.get(d) || 0;
  const name = `sp${level}`;
  d.exec(level === 0 ? 'BEGIN' : `SAVEPOINT ${name}`);
  depth.set(d, level + 1);
  try {
    const r = fn();
    d.exec(level === 0 ? 'COMMIT' : `RELEASE ${name}`);
    return r;
  } catch (e) {
    try { d.exec(level === 0 ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`); } catch { /* ignore */ }
    throw e;
  } finally {
    depth.set(d, level);
  }
}

export const J = {
  parse(v, d = null) { if (v == null) return d; try { return JSON.parse(v); } catch { return d; } },
  str(v) { return JSON.stringify(v ?? null); },
};

export function now() { return new Date().toISOString(); }

export function audit(d, { user, workspaceId, action, objectType, objectId, detail }) {
  d.prepare(`INSERT INTO audit_log(user_id,user_name,workspace_id,action,object_type,object_id,detail)
             VALUES(?,?,?,?,?,?,?)`).run(user?.id ?? null, user?.display_name ?? 'system', workspaceId ?? null,
    action, objectType ?? null, objectId != null ? String(objectId) : null, detail ? JSON.stringify(detail) : null);
}
