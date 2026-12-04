import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, when } from './api';
import { useTenant } from './tenant';
import { Loading, useLoad } from './ui';

/** /t/{code}/invite/{token}: exchanges the invite for a presenter session, then shows the demo credentials. */
export function InvitePage() {
  const { token } = useParams();
  const { base, code, cfg, reloadMe } = useTenant();
  const [info, setInfo] = useState<any>();
  const [error, setError] = useState<string>();
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return; once.current = true;
    api(`${base}/demo/invite/${token}`, { method: 'POST' }).then(async r => { await reloadMe(); setInfo(r); }).catch((e: Error) => setError(e.message));
  }, [base, token, reloadMe]);
  const start = info ? (['owner', 'superadmin', 'category', 'store', 'warehouse', 'care', 'finance'].includes(info.startPersona) ? 'admin'
    : ['supplier', 'brand', 'rider', 'advisor'].includes(info.startPersona) ? 'partner' : 'store') : 'store';
  return (
    <>
      <div className="ribbon">⚠ SANDBOX · test data · nothing here is real</div>
      <div className="page center">
        <div className="card stack" style={{ maxWidth: 640 }}>
          <h1>Welcome to the {cfg.displayName} demo</h1>
          {error && <div className="notice error">{error} Ask your contact for a new link.</div>}
          {!info && !error && <p className="muted">Opening your demo…</p>}
          {info && (
            <>
              <p>You are signed in as a presenter. Use the <b>persona switcher</b> in the yellow bar to see the shop as a shopper, the owner, staff, a supplier, a brand or a delivery rider. Everything is test data: payments use test cards, messages go to the Demo Inbox, deliveries are simulated.</p>
              <p className="small muted">“{info.label}” · this link works until {when(info.expiresAt)}.</p>
              <div className="card stack" style={{ background: '#fafbfc' }}>
                <b>Demo staff sign-in (only needed if you sign in by hand)</b>
                <span>Password: <span className="code">{info.credentials.staffPassword}</span></span>
                <span>Authenticator secret: <span className="code">{info.credentials.totpSecret}</span> <span className="small muted">(add it to any authenticator app, or use “Fill demo code” when asked)</span></span>
                <details><summary>Staff accounts</summary>{info.credentials.staff.map((s: any) => <div key={s.email} className="small">{s.displayName}: <span className="code">{s.email}</span></div>)}</details>
              </div>
              <div className="row"><button className="primary" onClick={async () => { await api(`${base}/demo/switch`, { body: { persona: info.startPersona } }); window.location.href = `/t/${code}/${start}`; }}>Start the demo as “{info.startPersona}”</button><Link className="btn" to={`/t/${code}/inbox`}>Demo Inbox</Link></div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

export function InboxPage() {
  const { base } = useTenant();
  const [recipient, setRecipient] = useState('');
  const res = useLoad(() => api<any[]>(`${base}/demo/inbox${recipient ? `?recipient=${encodeURIComponent(recipient)}` : ''}`), [base, recipient]);
  useEffect(() => { const h = setInterval(res.reload, 5000); return () => clearInterval(h); }, [res.reload]);
  return (
    <div className="page stack">
      <h1>Demo Inbox</h1>
      <p className="muted">Every SMS and e-mail the shop would send lands here instead. Nothing leaves the sandbox.</p>
      <input placeholder="Filter by recipient" value={recipient} onChange={e => setRecipient(e.target.value)} />
      <Loading {...res} />
      {res.data?.map(m => (
        <div key={m.messageId} className="card stack" style={{ gap: 4 }}>
          <div className="row"><span className="badge">{m.channel}</span><b className="grow">{m.subject}</b><span className="small muted">{when(m.createdAt)}</span></div>
          <span className="small muted">to {m.recipient}</span>
          <span>{m.body}</span>
        </div>
      ))}
    </div>
  );
}
