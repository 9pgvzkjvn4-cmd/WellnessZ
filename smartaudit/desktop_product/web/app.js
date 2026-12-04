/* SmartAudit Desktop front end. Plain JavaScript, no build step, no external calls.
   Each screen is one render function; the server refuses calls for a later step until the
   earlier one is complete. All text is inserted with textContent (no innerHTML of data). */
"use strict";

const App = { session: null, csrf: null, view: null, cache: {}, repTab: "summary", mapTab: null, poll: null };
const STEPS = ["Sign in", "Audit areas", "Connector", "Dictionary scan", "Mapping", "Run audit", "Reports"];
const VIEWS = ["login", "areas", "connector", "scan", "mapping", "run", "reports"];

/* ---------- helpers ---------- */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const $ = (id) => document.getElementById(id);
function fill(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false)); return el; }
const fmt = (n, d = 0) => (n === null || n === undefined || isNaN(n)) ? "–" : Number(n).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x) => (x === null || x === undefined) ? "–" : (100 * x).toFixed(1) + "%";
const badge = (txt, cls) => h("span", { class: "badge b-" + (cls || txt) }, txt);
function bar(v, max = 1) {
  const span = h("span");
  const f = Math.max(0, Math.min(1, (v || 0) / max));
  span.style.width = (100 * f).toFixed(0) + "%";
  return h("div", { class: "bar " + (f >= 0.8 ? "" : f >= 0.55 ? "amber" : "red"), title: (v || 0).toFixed ? (v || 0).toFixed(2) : v }, span);
}
function toast(msg, err) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast" + (err ? " err" : "");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add("hidden"), err ? 6000 : 3000);
}
function setMain(...kids) {
  const m = $("main");
  fill(m, ...kids);
  m.focus({ preventScroll: true });
}
function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; fill(btn, h("span", { class: "spinner" }), " " + (label || "Working…")); }
  else { btn.disabled = false; btn.textContent = btn.dataset.label || btn.textContent; }
}

async function api(method, path, body) {
  const opt = { method, credentials: "same-origin", headers: {} };
  if (method === "POST") {
    opt.headers["Content-Type"] = "application/json";
    if (App.csrf) opt.headers["X-SA-CSRF"] = App.csrf;
    opt.body = JSON.stringify(body || {});
  }
  const r = await fetch(path, opt);
  let data = null;
  try { data = await r.json(); } catch (e) { data = { error: "unexpected response" }; }
  if (r.status === 401 && !path.startsWith("/api/auth/")) {
    App.session = null; App.csrf = null;
    renderLogin("Your session has ended. Sign in again.");
    throw new Error(data.error || "sign in first");
  }
  if (!r.ok) throw new Error(data.error || ("HTTP " + r.status));
  return data;
}

/* ---------- shell ---------- */
function renderNav() {
  const nav = $("steps");
  const s = App.session;
  fill(nav, ...STEPS.map((name, i) => {
    const reached = s && i > 0 && i <= s.step;
    const cur = App.view === VIEWS[i];
    return h("button", { type: "button", class: (reached ? "done " : "") + (cur ? "current" : ""), disabled: !reached && !cur,
      onclick: () => reached && go(VIEWS[i]) }, `${i}. ${name}`);
  }));
  $("user").textContent = s ? s.email : "";
  $("logout").classList.toggle("hidden", !s);
  const mode = $("mode");
  if (s) { mode.textContent = s.mode; mode.className = "badge b-" + s.mode; } else { mode.textContent = ""; mode.className = "badge hidden"; }
}

async function refreshSession() {
  App.session = await api("GET", "/api/session");
  App.csrf = App.session.csrf;
  return App.session;
}

function go(view) {
  App.view = view;
  closeDrawer();
  renderNav();
  ({ login: renderLogin, areas: renderAreas, connector: renderConnector, scan: renderScan, mapping: renderMapping,
     run: renderRun, reports: renderReports })[view]();
}

async function boot() {
  $("logout").addEventListener("click", async () => {
    try { await api("POST", "/api/auth/logout", {}); } catch (e) { /* ignore */ }
    App.session = null; App.csrf = null; App.cache = {};
    renderLogin("Signed out. The connection, data and token vault were cleared from memory.");
  });
  try {
    await refreshSession();
    go(VIEWS[Math.max(1, App.session.step)]);
  } catch (e) {
    if (!App.session) renderLogin();
  }
}

/* ---------- 0 sign in ---------- */
function renderLogin(note) {
  App.view = "login";
  App.session = null;
  renderNav();
  clearInterval(App.poll);
  const email = h("input", { type: "email", id: "email", autocomplete: "username", placeholder: "you@hospital.org", required: true, size: 32 });
  const code = h("input", { id: "code", class: "otp", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, placeholder: "······" });
  const msg = h("p", { class: "muted", id: "loginmsg" }, note || "Sign in with a one-time code sent to your work e-mail.");
  const box = h("div", { class: "card mailbox hidden", id: "mailbox" }, h("h3", {}, "Sandbox mailbox"),
    h("p", { class: "muted small" }, "Mock sender: no e-mail leaves this PC. The same message is written to outbox/."), h("pre", { id: "mailbody" }, "Waiting for a message…"));
  const codeRow = h("div", { class: "hidden", id: "coderow" }, h("label", { for: "code" }, "6-digit code"), code,
    h("div", { class: "actions" }, h("button", { class: "btn", id: "verify", type: "submit" }, "Sign in"),
      h("button", { class: "btn secondary", type: "button", id: "resend", onclick: () => send(true) }, "Send a new code")));
  const form = h("form", { id: "loginform" }, h("label", { for: "email" }, "Work e-mail"), email,
    h("div", { class: "actions" }, h("button", { class: "btn", id: "sendcode", type: "button", onclick: () => send(false) }, "Send code")), codeRow);
  async function send() {
    if (!email.value) { email.focus(); return; }
    const b = $("sendcode");
    busy(b, true, "Sending…");
    try {
      const r = await api("POST", "/api/auth/request-otp", { email: email.value });
      msg.textContent = r.message;
      codeRow.classList.remove("hidden");
      code.focus();
      if (r.sandbox_mailbox) { box.classList.remove("hidden"); pollBox(email.value); }
    } catch (e) { toast(e.message, true); } finally { busy(b, false); }
  }
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (codeRow.classList.contains("hidden")) return send();
    const b = $("verify");
    busy(b, true, "Checking…");
    try {
      const r = await api("POST", "/api/auth/verify-otp", { email: email.value, code: code.value });
      App.csrf = r.csrf;
      clearInterval(App.poll);
      await refreshSession();
      go("areas");
    } catch (e) { toast(e.message, true); busy(b, false); code.select(); }
  });
  setMain(h("div", { class: "login row" },
    h("div", { class: "card grow" }, h("h1", {}, "Sign in"), msg, form,
      h("p", { class: "muted small" }, "Codes expire after 10 minutes, work once, and are burned after 5 wrong tries.")),
    h("div", { class: "grow" }, box)));
  email.focus();
}

function pollBox(addr) {
  clearInterval(App.poll);
  let since = null;
  const tick = async () => {
    try {
      const r = await api("GET", "/api/dev/outbox?email=" + encodeURIComponent(addr));
      if (r.message && r.message.sent !== since) {
        since = r.message.sent;
        $("mailbody").textContent = `To: ${r.message.to}\nSubject: ${r.message.subject}\nSent: ${r.message.sent}\n\n${r.message.body}`;
      }
    } catch (e) { clearInterval(App.poll); }
  };
  tick();
  App.poll = setInterval(tick, 1500);
}

/* ---------- 1 audit areas ---------- */
async function renderAreas() {
  const cat = await api("GET", "/api/catalog/areas");
  const chosen = new Set(cat.selected.length ? cat.selected : cat.areas.map(a => a.id));
  const cards = {};
  const cols = cat.families.map(fam => h("div", { class: "family grow" }, h("h3", {}, fam),
    cat.areas.filter(a => a.family === fam).map(a => {
      const cb = h("input", { type: "checkbox", checked: chosen.has(a.id), "data-area": a.id });
      const card = h("label", { class: "area-card" + (chosen.has(a.id) ? " on" : "") }, cb, h("b", {}, `${a.id} ${a.name}`),
        h("div", { class: "q" }, a.question), h("div", { class: "small muted" }, "Needs: " + a.tables.join(", ")),
        h("div", { class: "small muted" }, "Owner: " + a.owner));
      cb.addEventListener("change", () => { cb.checked ? chosen.add(a.id) : chosen.delete(a.id); card.classList.toggle("on", cb.checked); upd(); });
      cards[a.id] = cb;
      return card;
    })));
  const cont = h("button", { class: "btn", type: "button", id: "areas-continue" }, "Continue to connector");
  const count = h("span", { class: "muted" });
  const upd = () => { count.textContent = `${chosen.size} of ${cat.areas.length} areas selected`; cont.disabled = chosen.size === 0; };
  cont.addEventListener("click", async () => {
    busy(cont, true);
    try { await api("POST", "/api/session/areas", { areas: [...chosen] }); await refreshSession(); go("connector"); }
    catch (e) { toast(e.message, true); busy(cont, false); }
  });
  const model = h("details", {}, h("summary", {}, "Canonical model v3: 12 tables, 72 fields (all rules are written against these names)"),
    h("div", { class: "inner" }, h("table", {}, h("tr", {}, h("th", {}, "Table"), h("th", {}, "Fields (* required)")),
      cat.canonical.map(t => h("tr", {}, h("td", {}, h("b", {}, t.table), h("div", { class: "small muted" }, t.label)),
        h("td", { class: "small" }, t.fields.map(f => f.name + (f.required ? "*" : "") + (f.ref ? ` → ${f.ref}` : "")).join(", ")))))));
  setMain(h("h1", {}, "1. Choose audit areas"),
    h("p", { class: "muted" }, "Nine areas in three families. Areas whose data cannot be mapped are skipped later with the reason shown."),
    h("div", { class: "actions" }, h("button", { class: "btn secondary small", type: "button", onclick: () => { Object.values(cards).forEach(c => { c.checked = true; c.dispatchEvent(new Event("change")); }); } }, "Select all"),
      h("button", { class: "btn secondary small", type: "button", onclick: () => { Object.values(cards).forEach(c => { c.checked = false; c.dispatchEvent(new Event("change")); }); } }, "Clear")),
    h("div", { class: "row" }, cols), model, h("div", { class: "actions" }, cont, count));
  upd();
}

/* ---------- 2 connector ---------- */
async function renderConnector() {
  const cat = await api("GET", "/api/catalog/connectors");
  const s = App.session;
  let sel = (s.connector && s.connector.vendor) || "sap_s4hana";
  const sandbox = cat.mode === "sandbox";
  const d = cat.defaults || {};
  const inp = {
    host: h("input", { id: "c-host", value: d.host || "", placeholder: "db-replica.hospital.local" }),
    port: h("input", { id: "c-port", type: "number", value: d.port || "" }),
    database: sandbox ? h("select", { id: "c-database" }, cat.sandbox_databases.map(x => h("option", { value: x }, x)))
      : h("input", { id: "c-database", value: d.database || "" }),
    schema: h("input", { id: "c-schema", value: d.schema || "", placeholder: "schema / owner" }),
    username: h("input", { id: "c-username", value: d.username || "", autocomplete: "off" }),
    password: h("input", { id: "c-password", type: "password", autocomplete: "new-password" }),
    engine: h("select", { id: "c-engine" }, ["postgres", "mssql", "oracle", "hana"].map(x => h("option", { value: x }, x))),
  };
  const grid = h("div", { class: "grid" });
  const result = h("div", {});
  const cont = h("button", { class: "btn", type: "button", id: "conn-continue", disabled: s.step < 3, onclick: () => go("scan") }, "Continue to dictionary scan");
  function pick(id) {
    sel = id;
    const v = cat.connectors.find(c => c.id === id);
    [...grid.children].forEach(c => c.classList.toggle("on", c.dataset.id === id));
    if (sandbox) inp.database.value = v.sandbox_database || inp.database.value;
    if (!d.port) inp.port.value = v.default_port;
    const ef = inp.engine.closest(".field");
    if (ef) {  // dev/live: the card's engine is the default; override it when the replica runs on another engine (e.g. the PostgreSQL dev replica)
      ef.classList.toggle("hidden", sandbox || v.planned || !v.engine || v.engine === "none");
      if (["postgres", "mssql", "oracle", "hana"].includes(v.engine)) inp.engine.value = v.engine;
    }
    fill(priv, h("b", {}, "Ask the DBA for: "), v.access, h("pre", { class: "mono small" }, (v.privilege_sql || []).join("\n")));
  }
  const priv = h("div", { class: "card small" });
  cat.connectors.forEach(c => grid.appendChild(h("button", { type: "button", class: "conn" + (c.planned ? " planned" : ""), "data-id": c.id, onclick: () => pick(c.id) },
    h("b", {}, c.name), h("div", { class: "meta" }, `${c.engine_label} · ${c.driver} · port ${c.default_port}`),
    h("div", { class: "meta" }, "Template: " + c.template_label), h("div", { class: "meta" }, "Access: " + c.access))));
  const fld = (label, el, extra) => h("div", { class: "field" + (extra || "") }, h("label", { for: el.id }, label), el);
  const form = h("div", { class: "form" },
    sandbox ? fld("Sandbox database", inp.database) : [fld("Engine", inp.engine, " hidden"), fld("Host", inp.host), fld("Port", inp.port),
      fld("Database / service", inp.database), fld("Schema", inp.schema), fld("Read-only username", inp.username), fld("Password (memory only)", inp.password)]);
  const test = h("button", { class: "btn", type: "button", id: "conn-test" }, "Test and connect");
  test.addEventListener("click", async () => {
    busy(test, true, "Connecting…");
    fill(result);
    try {
      const body = { vendor: sel, database: inp.database.value };
      if (!sandbox) Object.assign(body, { host: inp.host.value, port: inp.port.value, schema: inp.schema.value, username: inp.username.value,
        password: inp.password.value, engine: inp.engine.value });
      const r = await api("POST", "/api/connector/test", body);
      inp.password.value = "";
      fill(result, h("ul", { class: "check" }, r.steps.map(x => h("li", { class: x.ok ? "ok" : "bad" }, h("b", {}, x.name), " ", h("span", { class: "muted small" }, x.detail)))));
      if (r.session_ended) { toast(r.error, true); setTimeout(() => renderLogin(r.error), 2500); return; }
      await refreshSession();
      cont.disabled = !r.ok;
      toast(r.ok ? "Connected read-only." : "Connection checks failed.", !r.ok);
    } catch (e) { toast(e.message, true); } finally { busy(test, false); renderNav(); }
  });
  setMain(h("h1", {}, "2. Configure the connector"),
    h("p", { class: "muted" }, sandbox ? "Sandbox mode: the five fictional hospital databases are opened read-only from sandbox_data/." :
      "SmartAudit proves the account cannot write before it reads anything. The password is held in memory for this session only."),
    grid, h("div", { class: "row" }, h("div", { class: "card grow" }, h("h3", {}, "Connection"), form, h("div", { class: "actions" }, test), result), h("div", { class: "grow" }, priv)),
    h("div", { class: "actions" }, cont));
  pick(sel);
  if (s.connector) fill(result, h("p", {}, badge("connected", "ok"), " ", s.connector.vendor_name, " ", h("span", { class: "mono small" }, s.connector.database || "")));
}

/* ---------- 3 scan ---------- */
async function renderScan() {
  const out = h("div", {});
  const btn = h("button", { class: "btn", type: "button", id: "scan-run" }, App.session.has_scan ? "Scan again" : "Scan data dictionary");
  const cont = h("button", { class: "btn", type: "button", id: "scan-continue", disabled: !App.session.has_scan, onclick: () => go("mapping") }, "Continue to mapping");
  btn.addEventListener("click", async () => {
    busy(btn, true, "Scanning…");
    try { const r = await api("POST", "/api/scan", {}); App.cache.scan = r; show(r); await refreshSession(); cont.disabled = false; renderNav(); }
    catch (e) { toast(e.message, true); } finally { busy(btn, false); }
  });
  function show(r) {
    const s = r.summary;
    fill(out, 
      h("div", { class: "tiles" }, tile("Tables", s.tables, `${s.included} included`), tile("Rows (catalogue)", fmt(s.rows), `${fmt(s.columns)} columns`),
        tile("Privacy guard", s.excluded_tables + s.dropped_columns + s.masked_columns, `${s.excluded_tables} excluded · ${s.dropped_columns} dropped · ${s.masked_columns} masked`),
        tile("Join hints", s.join_hints, `sample ${fmt(s.sample_rows)} rows/table`), tile("Scan time", s.seconds + " s", s.scanned_at)),
      h("h2", {}, "Tables"),
      r.tables.map(t => h("details", {}, h("summary", {}, h("b", {}, t.name), " ", h("span", { class: "muted" }, `${fmt(t.rows)} rows · ${t.columns.length} columns `),
        t.status === "excluded" ? badge("excluded") : null, " ", h("span", { class: "small muted" }, t.reason || "")),
        h("div", { class: "inner" }, h("table", {}, h("tr", {}, ["Column", "Type", "Kind", "Empty %", "Distinct", "Examples", "Privacy"].map(x => h("th", {}, x))),
          t.columns.map(c => h("tr", {}, h("td", { class: "mono" }, c.name), h("td", { class: "small" }, c.type || ""), h("td", {}, c.kind || ""),
            h("td", { class: "n" }, c.null_pct === undefined ? "" : c.null_pct), h("td", { class: "n" }, c.distinct === undefined ? "" : fmt(c.distinct)),
            h("td", { class: "small mono" }, (c.examples || []).join(", ")), h("td", {}, c.privacy ? badge(c.privacy) : ""))))))),
      h("h2", {}, "Join hints"),
      r.join_hints.length ? h("table", {}, h("tr", {}, h("th", {}, "From"), h("th", {}, "To"), h("th", { class: "n" }, "Overlap")),
        r.join_hints.slice(0, 30).map(j => h("tr", {}, h("td", { class: "mono" }, j.from), h("td", { class: "mono" }, j.to), h("td", { class: "n" }, pct(j.overlap))))) : h("p", { class: "muted" }, "None found."));
  }
  setMain(h("h1", {}, "3. Scan the data dictionary"),
    h("p", { class: "muted" }, "Catalogue, row counts from engine statistics, and a bounded profile of every column. Tables with two or more direct patient identifiers are excluded before any value is read; patient keys are dropped; tax and bank columns are masked."),
    h("div", { class: "actions" }, btn, cont), out);
  if (App.session.has_scan) { try { show(App.cache.scan || await api("GET", "/api/scan/result")); } catch (e) { /* not yet */ } }
}
function tile(label, v, sub) { return h("div", { class: "tile" }, h("div", { class: "l" }, label), h("div", { class: "v" }, v), sub ? h("div", { class: "small muted" }, sub) : null); }

/* ---------- 4 mapping ---------- */
async function renderMapping() {
  setMain(h("h1", {}, "4. Accept or adjust the canonical mapping"), h("p", { class: "muted" }, h("span", { class: "spinner" }), " Preparing the mapping…"));
  let m;
  try { m = App.session.has_mapping ? await api("GET", "/api/mapping") : await api("POST", "/api/mapping/propose", {}); }
  catch (e) { toast(e.message, true); return; }
  await refreshSession(); renderNav();
  drawMapping(m);
}
function drawMapping(m) {
  App.cache.mapping = m;
  const st = m.stats;
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const panel = h("div", { class: "tabpanel" });
  const names = m.tables.map(t => t.canonical).concat(["codes"]);
  if (!App.mapTab || !names.includes(App.mapTab)) App.mapTab = names[0];
  names.forEach(n => {
    const t = m.tables.find(x => x.canonical === n);
    const warn = t ? t.fields.some(f => f.status === "review" || (f.required && f.status === "unmapped")) : st.unresolved_codes > 0;
    tabs.appendChild(h("button", { type: "button", role: "tab", class: App.mapTab === n ? "on" : "", onclick: () => { App.mapTab = n; drawMapping(m); } },
      n === "codes" ? `Code lists${st.unresolved_codes ? " (" + st.unresolved_codes + ")" : ""}` : n, warn ? " •" : ""));
  });
  const post = async (path, body) => {
    try { const r = await api("POST", path, body); toast(`Mapping v${r.version} saved`); drawMapping(r); }
    catch (e) { toast(e.message, true); }
  };
  if (App.mapTab === "codes") {
    panel.append(...(m.codes.length ? m.codes.map(c => h("div", {}, h("h3", {}, c.key, " ", h("span", { class: "mono small muted" }, "← " + c.column), " ",
      c.complete ? badge("full list read", "ok") : badge("sample only", "review")),
      h("table", {}, h("tr", {}, h("th", {}, "Source value"), h("th", {}, "Canonical"), h("th", {}, "Status"), h("th", {}, "Source")),
        c.values.map(v => {
          const s = h("select", { disabled: m.locked, "data-code": c.key + "|" + v.raw }, h("option", { value: "" }, "— choose —"),
            c.vocabulary.map(x => h("option", { value: x, selected: v.canonical === x }, x)));
          s.addEventListener("change", () => s.value && post("/api/mapping/code", { key: c.key, value: v.raw, canonical: s.value }));
          return h("tr", {}, h("td", { class: "mono" }, v.raw), h("td", {}, s), h("td", {}, badge(v.status)), h("td", { class: "small muted" }, v.source || ""));
        })))) : [h("p", { class: "muted" }, "No coded fields mapped.")]));
  } else {
    const t = m.tables.find(x => x.canonical === App.mapTab);
    const srcSel = h("select", { disabled: m.locked, id: "map-source" }, h("option", { value: "" }, "— none —"), m.sources.map(s => h("option", { value: s, selected: s === t.source }, s)));
    srcSel.addEventListener("change", () => post("/api/mapping/field", { canonical_table: t.canonical, table_source: srcSel.value }));
    panel.append(h("p", {}, h("b", {}, t.label), " · source table ", srcSel, " ", badge(t.status), " ", h("span", { class: "small muted" }, `score ${t.score.toFixed(2)} · ${t.reason}`)),
      h("table", {}, h("tr", {}, ["Field", "Type", "Source column", "Confidence", "Status", "Reason"].map(x => h("th", {}, x))),
        t.fields.map(f => {
          const cs = h("select", { disabled: m.locked || !t.source, "data-field": t.canonical + "." + f.name }, h("option", { value: "" }, "— unmapped —"),
            t.columns.map(c => h("option", { value: c, selected: c === f.column }, c)));
          cs.addEventListener("change", () => post("/api/mapping/field", { canonical_table: t.canonical, field: f.name, column: cs.value }));
          return h("tr", {}, h("td", {}, h("b", {}, f.name), f.required ? " *" : "", f.ref ? h("div", { class: "small muted" }, "→ " + f.ref) : null),
            h("td", { class: "small" }, f.type), h("td", {}, cs), h("td", {}, bar(f.confidence), h("span", { class: "small muted" }, f.confidence.toFixed(2))),
            h("td", {}, badge(f.status)), h("td", { class: "reason" }, f.reason));
        })));
  }
  const lock = h("button", { class: "btn", type: "button", id: "map-lock", disabled: m.locked || st.unresolved_codes > 0 }, m.locked ? `Mapping v${m.version} locked` : "Lock mapping");
  lock.addEventListener("click", async () => {
    busy(lock, true, "Locking…");
    try { await api("POST", "/api/mapping/accept", {}); await refreshSession(); go("run"); } catch (e) { toast(e.message, true); busy(lock, false); }
  });
  setMain(h("h1", {}, "4. Accept or adjust the canonical mapping"),
    h("p", { class: "muted" }, "Each canonical field shows its proposed source column, a confidence score and the reason. Fix amber items, map unresolved codes, then lock the mapping. Every change is logged and increments the version."),
    h("div", { class: "strip" }, m.readiness.map(r => h("span", { class: "chip " + (r.ready ? "ok" : "no"), title: r.missing.join(", ") || "ready" }, (r.ready ? "✓ " : "! ") + r.area))),
    h("div", { class: "tiles" }, tile("Version", "v" + m.version, m.template ? "vendor template" : "heuristic (no template)"), tile("Auto", st.auto || 0, "≥ 0.80 confidence"),
      tile("Review", st.review || 0, "0.55 – 0.80 or site customisation"), tile("Unmapped", st.unmapped || 0, "below 0.55"), tile("Accepted", st.accepted || 0, "set by you"),
      tile("Unresolved codes", st.unresolved_codes, "must be 0 to lock")),
    tabs, panel, h("div", { class: "actions" }, lock, m.locked ? h("button", { class: "btn secondary", type: "button", onclick: () => go("run") }, "Continue to run") : null));
}

/* ---------- 5 run ---------- */
function renderRun() {
  const s = App.session;
  const asof = h("input", { type: "date", id: "asof", value: s.as_of_default });
  const out = h("div", {});
  const btn = h("button", { class: "btn", type: "button", id: "run-audit" }, s.has_results ? "Run again" : "Run audit");
  btn.addEventListener("click", async () => {
    busy(btn, true, "Extracting and auditing…");
    try {
      const r = await api("POST", "/api/audit/run", { as_of: asof.value });
      const hd = r.headline;
      fill(out, h("div", { class: "tiles" }, tile("Findings", hd.findings, `${hd.critical} critical`), tile("Value at stake", fmt(hd.value), "excluding risk items"),
        tile("Expected recovery", fmt(hd.recoverable), "net of realisation"), tile("Rows extracted", fmt(r.rows), `${r.seconds} s`),
        tile("Data quality", `${r.data_quality.high} high`, `${r.data_quality.medium} medium · ${r.data_quality.low} low`)),
        r.skipped.length ? h("p", {}, badge("skipped", "skipped"), " ", r.skipped.map(a => `${a.id}: ${a.reason}`).join("; ")) : null,
        h("h2", {}, "Run log"), h("table", {}, h("tr", {}, h("th", {}, "Step"), h("th", {}, "Detail"), h("th", { class: "n" }, "Seconds")),
          r.steps.map(x => h("tr", {}, h("td", {}, x.step), h("td", { class: "small" }, x.detail), h("td", { class: "n" }, x.seconds.toFixed(3))))),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", id: "open-reports", onclick: () => { App.repTab = "summary"; go("reports"); } }, "Open reports")));
      await refreshSession(); renderNav();
    } catch (e) { toast(e.message, true); } finally { busy(btn, false); }
  });
  setMain(h("h1", {}, "5. Run the audit"),
    h("p", { class: "muted" }, "Mapped columns only are extracted into memory, encounter and staff identifiers are replaced by keyed tokens, data quality is checked and the rules run."),
    h("div", { class: "card" }, h("label", { for: "asof" }, "As-of date"), asof, h("p", { class: "small muted" }, "Scope: " + s.areas.join(", ")),
      h("p", { class: "small muted" }, "Connector: " + (s.connector ? s.connector.vendor_name : "–")), h("div", { class: "actions" }, btn)), out);
}

/* ---------- 6 reports ---------- */
async function renderReports() {
  const tabs = [["summary", "Executive summary", repSummary], ["findings", "Findings", repFindings], ["adjust", "Adjustment worklist", repAdjust],
    ["dq", "Data quality", repDQ], ["activity", "Activity log", repActivity]];
  const bar = h("div", { class: "tabs" }, tabs.map(([k, label]) => h("button", { type: "button", class: App.repTab === k ? "on" : "", "data-tab": k,
    onclick: () => { App.repTab = k; renderReports(); } }, label)));
  const panel = h("div", { class: "tabpanel" }, h("span", { class: "spinner" }));
  const ex = h("div", { class: "exports small" }, "Export: ",
    h("a", { href: "/api/reports/export/report.html", download: "" }, "report.html"), h("a", { href: "/api/reports/export/findings.csv", download: "" }, "findings.csv"),
    h("a", { href: "/api/reports/export/adjustments.csv", download: "", class: "restricted", title: "Re-identifies encounter numbers" }, "adjustments.csv (restricted)"),
    h("a", { href: "/api/reports/export/evidence.json", download: "" }, "evidence.json"));
  setMain(h("div", { class: "row" }, h("div", { class: "grow" }, h("h1", {}, "6. Reports")), ex), bar, panel);
  try {
    App.cache.summary = await api("GET", "/api/reports/summary");
    await tabs.find(t => t[0] === App.repTab)[2](panel, App.cache.summary);
  } catch (e) { fill(panel, h("p", { class: "muted" }, e.message)); }
}

function repSummary(panel, s) {
  const hd = s.headline, rv = s.revenue;
  fill(panel, 
    h("p", { class: "muted small" }, `As of ${s.as_of} · mapping v${s.mapping_version}`),
    h("div", { class: "tiles" }, tile("Findings", hd.findings, `${hd.critical} critical · ${hd.open} open`), tile("Value at stake", fmt(hd.value), "excluding risk items"),
      tile("Expected recovery", fmt(hd.recoverable), "net of payer realisation"), tile("Missed charges (gross)", fmt(rv.gross), `${fmt(rv.inside_window_gross)} inside filing windows`),
      tile("Outside filing window", rv.outside_window_findings, `${fmt(rv.outside_window_gross)} → process fixes`)),
    h("h2", {}, "Value by type"),
    h("table", {}, h("tr", {}, h("th", {}, "Type"), h("th", { class: "n" }, "Findings"), h("th", { class: "n" }, "Value"), h("th", { class: "n" }, "Recoverable")),
      s.by_value_type.map(v => h("tr", {}, h("td", {}, v.label), h("td", { class: "n" }, v.findings), h("td", { class: "n" }, fmt(v.value)), h("td", { class: "n" }, fmt(v.recoverable))))),
    h("h2", {}, "Scorecard by area"),
    h("table", {}, h("tr", {}, ["Area", "Family", "Findings", "Value", "Recoverable", "KPI", "Score"].map((x, i) => h("th", { class: i >= 2 ? "n" : "" }, x)), h("th", {}, "")),
      s.areas.filter(a => a.selected).map(a => h("tr", { class: "click", onclick: () => { App.repTab = "findings"; App.cache.filter = { area: a.id }; renderReports(); } },
        h("td", {}, h("b", {}, a.id), " ", a.name, a.status !== "run" ? h("div", { class: "small" }, badge(a.status, "skipped"), " ", a.reason) : null),
        h("td", { class: "small" }, a.family), h("td", { class: "n" }, a.findings), h("td", { class: "n" }, fmt(a.value)), h("td", { class: "n" }, fmt(a.recoverable)),
        h("td", { class: "n small" }, a.kpi_value === undefined ? "–" : `${a.kpi_label}: ${pct(a.kpi_value)}`), h("td", { class: "n" }, a.score === null ? "–" : a.score),
        h("td", {}, a.score === null ? "" : bar(a.score, 100))))),
    h("h2", {}, "Top 10 adjustments"),
    h("table", {}, h("tr", {}, h("th", {}, "ID"), h("th", {}, "Finding"), h("th", { class: "n" }, "Recoverable"), h("th", {}, "Owner"), h("th", {}, "Due")),
      s.top10.map(t => h("tr", {}, h("td", { class: "mono" }, t.finding_id), h("td", {}, h("div", {}, t.title), h("div", { class: "small muted" }, t.action)),
        h("td", { class: "n" }, fmt(t.recoverable)), h("td", { class: "small" }, t.owner), h("td", { class: "small" }, t.due)))));
}

async function repFindings(panel, s) {
  const f = App.cache.filter || {};
  App.cache.filter = {};
  const area = h("select", { id: "f-area" }, h("option", { value: "" }, "All areas"), s.areas.filter(a => a.selected).map(a => h("option", { value: a.id, selected: f.area === a.id }, a.id)));
  const sev = h("select", { id: "f-sev" }, h("option", { value: "" }, "All severities"), ["critical", "high", "medium", "low"].map(x => h("option", { value: x }, x)));
  const vt = h("select", { id: "f-vt" }, h("option", { value: "" }, "All value types"), ["REVENUE", "CASH", "STOCK", "RISK"].map(x => h("option", { value: x }, x)));
  const q = h("input", { id: "f-q", placeholder: "search title or action", type: "search" });
  const out = h("div", {});
  const load = async () => {
    const p = new URLSearchParams();
    if (area.value) p.set("area", area.value); if (sev.value) p.set("severity", sev.value); if (vt.value) p.set("value_type", vt.value); if (q.value) p.set("q", q.value);
    const r = await api("GET", "/api/reports/findings?" + p.toString());
    fill(out, h("p", { class: "muted small" }, `${r.total} of ${r.all} findings`),
      h("table", {}, h("tr", {}, ["ID", "Area", "Severity", "Finding", "Value", "Type", "Recoverable", "Owner", "Due", "Status"].map((x, i) => h("th", { class: [4, 6].includes(i) ? "n" : "" }, x))),
        r.findings.map(x => h("tr", { class: "click", onclick: () => drawer(x) }, h("td", { class: "mono" }, x.finding_id), h("td", {}, x.area), h("td", {}, badge(x.severity)),
          h("td", {}, x.title), h("td", { class: "n" }, fmt(x.value, 2)), h("td", { class: "small" }, x.value_type), h("td", { class: "n" }, fmt(x.recoverable, 2)),
          h("td", { class: "small" }, x.owner), h("td", { class: "small" }, x.due), h("td", { class: "small" }, x.status)))));
  };
  [area, sev, vt].forEach(e => e.addEventListener("change", load));
  q.addEventListener("input", () => { clearTimeout(load.t); load.t = setTimeout(load, 250); });
  fill(panel, h("div", { class: "filters" }, area, sev, vt, q), out);
  await load();
}

function drawer(f) {
  const d = $("drawer");
  fill(d, h("div", { class: "row" }, h("div", { class: "grow" }, h("h2", {}, f.finding_id + " · " + f.area)),
    h("button", { class: "btn secondary small", type: "button", id: "drawer-close", onclick: closeDrawer }, "Close")),
    h("h3", {}, f.title), h("p", {}, badge(f.severity), " ", badge(f.confidence, "low"), " ", badge(f.status, f.status === "Open" ? "ok" : "review")),
    h("dl", {}, h("dt", {}, "Value"), h("dd", {}, `${fmt(f.value, 2)} (${f.value_type})`), h("dt", {}, "Recoverable"), h("dd", {}, fmt(f.recoverable, 2)),
      h("dt", {}, "Owner"), h("dd", {}, f.owner), h("dt", {}, "Due"), h("dd", {}, f.due), h("dt", {}, "Family"), h("dd", {}, f.family)),
    h("h3", {}, "Suggested adjustment"), h("p", {}, f.action),
    h("h3", {}, "Evidence"), h("dl", {}, Object.entries(f.evidence).map(([k, v]) => [h("dt", {}, k), h("dd", { class: "mono" }, Array.isArray(v) ? v.join(", ") : String(v))])),
    h("p", { class: "small muted" }, "Encounter and staff identifiers are keyed tokens. Only the restricted worklist export re-identifies encounter numbers."));
  d.classList.remove("hidden");
}
function closeDrawer() { $("drawer").classList.add("hidden"); }
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });

async function repAdjust(panel) {
  const r = await api("GET", "/api/reports/findings");
  const open = r.findings.filter(f => f.status === "Open");
  const owners = {};
  open.forEach(f => (owners[f.owner] = owners[f.owner] || []).push(f));
  fill(panel, h("p", { class: "muted" }, `${open.length} open items grouped by owning team. SmartAudit suggests; the hospital's own teams post. The CSV export is `,
    h("span", { class: "restricted" }, "restricted"), " because it re-identifies encounter numbers; every export is logged."),
    Object.entries(owners).sort().map(([o, fs]) => h("div", { class: "owner" },
      h("h3", {}, h("span", {}, o + ` (${fs.length})`), h("span", { class: "muted" }, "expected recovery " + fmt(fs.reduce((a, f) => a + f.recoverable, 0)))),
      h("table", {}, h("tr", {}, h("th", {}, "ID"), h("th", {}, "Suggested adjustment"), h("th", { class: "n" }, "Recoverable"), h("th", {}, "Post by")),
        fs.sort((a, b) => a.due.localeCompare(b.due)).map(f => h("tr", { class: "click", onclick: () => drawer(f) }, h("td", { class: "mono" }, f.finding_id),
          h("td", {}, h("div", {}, f.action), h("div", { class: "small muted" }, f.title)), h("td", { class: "n" }, fmt(f.recoverable, 2)), h("td", { class: "small" }, f.due)))))));
}

function repDQ(panel, s) {
  const dq = s.data_quality, ms = s.mapping || {};
  fill(panel, h("div", { class: "tiles" }, tile("Rows extracted", fmt(dq.rows)), tile("High issues", dq.severity.high), tile("Medium issues", dq.severity.medium),
    tile("Low issues", dq.severity.low), tile("Mapped fields", `${(ms.fields || 0) - (ms.unmapped || 0)} / ${ms.fields || 0}`, `${ms.review || 0} reviewed · ${ms.accepted || 0} accepted`),
    tile("Tokens issued", fmt(dq.tokens), "encounter and staff IDs")),
    h("h2", {}, "Rows per canonical table"),
    h("table", {}, h("tr", {}, h("th", {}, "Canonical table"), h("th", {}, "Source"), h("th", { class: "n" }, "Rows"), h("th", { class: "n" }, "Fields mapped")),
      dq.tables.map(t => h("tr", {}, h("td", {}, t.table), h("td", { class: "mono" }, t.source || "–"), h("td", { class: "n" }, fmt(t.rows)), h("td", { class: "n" }, `${t.fields_mapped}/${t.fields}`)))),
    h("h2", {}, "Issues"),
    dq.issues.length ? h("table", {}, h("tr", {}, h("th", {}, "Field"), h("th", {}, "Check"), h("th", { class: "n" }, "Count"), h("th", {}, "Severity"), h("th", {}, "Detail")),
      dq.issues.map(i => h("tr", {}, h("td", { class: "mono" }, `${i.table}.${i.field}`), h("td", {}, i.check), h("td", { class: "n" }, fmt(i.count)), h("td", {}, badge(i.severity)), h("td", { class: "small" }, i.detail))))
      : h("p", { class: "muted" }, "No data quality issues found."));
}

async function repActivity(panel) {
  const r = await api("GET", "/api/activity");
  fill(panel, h("p", {}, r.chain.ok ? badge("hash chain verified", "ok") : badge(`chain broken at ${r.chain.broken_at}`, "bad"), " ",
    h("span", { class: "muted small" }, `${r.chain.entries} entries in the log; showing your last ${r.entries.length}`)),
    h("table", {}, h("tr", {}, h("th", { class: "n" }, "#"), h("th", {}, "Time (UTC)"), h("th", {}, "Event"), h("th", {}, "Detail"), h("th", {}, "Hash")),
      r.entries.slice().reverse().map(e => h("tr", {}, h("td", { class: "n" }, e.seq), h("td", { class: "small" }, e.ts.replace("T", " ").slice(0, 19)), h("td", {}, e.event),
        h("td", { class: "small mono" }, JSON.stringify(e.detail).slice(0, 220)), h("td", { class: "small mono" }, e.hash.slice(0, 12) + "…")))));
}

document.addEventListener("DOMContentLoaded", boot);
