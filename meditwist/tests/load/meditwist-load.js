// k6 load check for the sandbox (brief S10.3): 25 virtual users for 10 minutes, signing in by access code.
// Target: p95 under 800 ms, errors under 1 %.
//
//   docker run --rm --network host -v "$PWD/tests/load:/load:ro" -v "$PWD/sandbox/.codes:/codes:ro" \
//     -e BASE=https://localhost -e WORKSPACES=harbourview,saffron,desertrose,eastgate,rehearsal \
//     grafana/k6 run --insecure-skip-tls-verify /load/meditwist-load.js
//
// setup() enters each workspace once as a doctor (at most 5 entries: the entry limit is 5 per minute per
// address) and shares the session cookies with the virtual users. Codes are read from files, never printed.
// The virtual users only read (plus the search usage the API records), like staff during a demo.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE || 'https://localhost';
const WORKSPACES = (__ENV.WORKSPACES || 'harbourview').split(',').slice(0, 5);
const CODES = WORKSPACES.map(w => open(`/codes/${w}.txt`).trim());
const TERMS = ['sepsis', 'asthma', 'chest pain', 'heart failure', 'delirium', 'anaphylaxis', 'bronchiolitis', 'atrial fibrillation'];

export const options = {
  vus: Number(__ENV.VUS || 25),
  duration: __ENV.DURATION || '10m',
  thresholds: {
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.01'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

function cookieHeader(jar) {
  const all = jar.cookiesForURL(BASE + '/');
  return Object.keys(all).map(n => `${n}=${all[n][0]}`).join('; ');
}

export function setup() {
  const sessions = [];
  for (const code of CODES) {
    const jar = new http.CookieJar();
    const p = { jar, headers: { 'content-type': 'application/json' } };
    let token = http.get(`${BASE}/api/antiforgery`, { jar }).json('token');
    const enter = http.post(`${BASE}/sandbox/enter`, JSON.stringify({ code, noticeAccepted: true }), p);
    if (enter.status !== 200) throw new Error(`enter refused: ${enter.status}`);
    const persona = http.post(`${BASE}/sandbox/persona`, JSON.stringify({ persona: 'doctor' }),
      { jar, headers: { 'content-type': 'application/json', 'X-XSRF-TOKEN': token } });
    if (persona.status !== 200) throw new Error(`persona refused: ${persona.status}`);
    const cookie = cookieHeader(jar);
    const pathways = http.get(`${BASE}/api/pathways`, { headers: { cookie } }).json();
    sessions.push({ cookie, pathwayIds: pathways.map(x => x.pathwayId) });
  }
  return { sessions };
}

export default function (data) {
  const s = data.sessions[(__VU - 1) % data.sessions.length];
  const params = { headers: { cookie: s.cookie }, tags: {} };
  const get = (name, url) => {
    params.tags.name = name;
    const r = http.get(`${BASE}${url}`, params);
    check(r, { [`${name} 200`]: x => x.status === 200 });
    return r;
  };
  get('context', '/sandbox/context');
  get('me', '/api/me');
  sleep(1);
  get('search', `/api/search?q=${encodeURIComponent(TERMS[Math.floor(Math.random() * TERMS.length)])}`);
  sleep(1);
  get('pathways', '/api/pathways');
  const id = s.pathwayIds[Math.floor(Math.random() * s.pathwayIds.length)];
  get('pathway', `/api/pathways/${id}?lang=en`);
  sleep(2);
  get('calculators', '/api/calculators');
  get('home', '/');
  sleep(1);
}
