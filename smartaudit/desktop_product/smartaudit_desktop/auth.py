"""E-mail one-time code sign-in, sessions and CSRF tokens.

* 6-digit code from the OS CSPRNG, stored only as an HMAC under a per-process key; 10 minute
  expiry; single use; 5 wrong tries burns it; 30 s resend cooldown; at most 5 codes per address per
  hour; the reply is the same whether or not the address is allowed.
* Sessions: 256-bit token in an HttpOnly, SameSite=Strict cookie; separate CSRF token sent in the
  X-SA-CSRF header on every POST; 30 minute idle and 8 hour absolute timeout. Signing out or timing
  out clears the database password (connector), the canonical store and the token vault.

Email OTP is the convenience factor (NIST SP 800-63B does not accept e-mail as an out-of-band
authenticator); add TOTP or a passkey before holding re-identifiable worklists in production (E10).
"""

import hashlib
import hmac
import re
import secrets
import threading
import time

EMAIL = re.compile(r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
GENERIC = "If this address is allowed, a 6-digit sign-in code has been sent. It expires in 10 minutes."


def normalise_email(e):
    e = (e or "").strip().lower()
    return e if len(e) <= 254 and EMAIL.match(e) else None


class OTPAuth:
    def __init__(self, cfg, mailer, log):
        self.cfg = cfg
        self.otp = cfg["otp"]
        self.mailer = mailer
        self.log = log
        self._key = secrets.token_bytes(32)
        self._pending = {}
        self._sent = {}
        self._lock = threading.Lock()

    def allowed(self, email):
        al = self.cfg["allow_list"]
        if al.get("allow_any") and self.cfg["mode"] != "live":
            return True
        domain = email.rsplit("@", 1)[1]
        return email in {e.lower() for e in al.get("emails", [])} or domain in {d.lower().lstrip("@") for d in al.get("domains", [])}

    def _digest(self, email, code):
        return hmac.new(self._key, f"{email}|{code}".encode(), hashlib.sha256).digest()

    def request(self, raw_email):
        """Always returns the same reply. Sends a code only to allowed addresses within rate limits."""
        email = normalise_email(raw_email)
        if not email:
            self.log.append(None, "otp_request_invalid", {})
            return GENERIC
        now = time.time()
        with self._lock:
            if not self.allowed(email):
                self.log.append(email, "otp_request_denied", {"reason": "not on allow-list"})
                return GENERIC
            sent = [t for t in self._sent.get(email, []) if now - t < 3600]
            if sent and now - sent[-1] < self.otp["resend_cooldown_seconds"]:
                self.log.append(email, "otp_request_throttled", {"reason": "cooldown"})
                return GENERIC
            if len(sent) >= self.otp["max_per_hour"]:
                self.log.append(email, "otp_request_throttled", {"reason": "hourly limit"})
                return GENERIC
            code = f"{secrets.randbelow(10**6):06d}"
            self._pending[email] = {"digest": self._digest(email, code), "expires": now + 60 * self.otp["ttl_minutes"], "attempts": 0}
            sent.append(now)
            self._sent[email] = sent
        try:
            self.mailer.send(email, "Your SmartAudit sign-in code",
                             f"Your SmartAudit Desktop sign-in code is {code}\n\nIt expires in {self.otp['ttl_minutes']} minutes and can "
                             f"be used once. If you did not ask for it, tell your security officer.\n")
            self.log.append(email, "otp_sent", {"mailer": self.mailer.kind})
        except Exception as e:
            with self._lock:
                self._pending.pop(email, None)
            self.log.append(email, "otp_send_failed", {"error": type(e).__name__})
        return GENERIC

    def verify(self, raw_email, code):
        email = normalise_email(raw_email)
        code = (code or "").strip()
        if not email or not re.fullmatch(r"\d{6}", code):
            return None
        now = time.time()
        with self._lock:
            p = self._pending.get(email)
            if not p:
                self.log.append(email, "otp_verify_failed", {"reason": "no active code"})
                return None
            if now > p["expires"]:
                del self._pending[email]
                self.log.append(email, "otp_verify_failed", {"reason": "expired"})
                return None
            if not hmac.compare_digest(p["digest"], self._digest(email, code)):
                p["attempts"] += 1
                burned = p["attempts"] >= self.otp["max_attempts"]
                if burned:
                    del self._pending[email]
                self.log.append(email, "otp_verify_failed", {"reason": "wrong code", "attempts": p["attempts"], "burned": burned})
                return None
            del self._pending[email]
        self.log.append(email, "signed_in", {})
        return email


class Session:
    def __init__(self, email):
        self.token = secrets.token_urlsafe(32)
        self.csrf = secrets.token_urlsafe(32)
        self.email = email
        self.created = time.time()
        self.last_seen = self.created
        self.lock = threading.RLock()
        self.reset()

    def reset(self, from_step=1):
        """Clear state from a step onwards (1 = everything after sign-in)."""
        if from_step <= 1:
            self.areas = []
        if from_step <= 2:
            if getattr(self, "connector", None) is not None:
                self.connector.close()
            self.connector = None
            self.vendor = None
            self.conn_info = None
        if from_step <= 3:
            self.scan = None
            self.profiles = None
        if from_step <= 4:
            self.mapping = None
        if from_step <= 5:
            if getattr(self, "store", None) is not None:
                self.store.close()
            self.store = None
            self.dq = None
            self.results = None
            self.summary = None
            if getattr(self, "vault", None) is not None:
                self.vault.clear()
            self.vault = None
        self.step = min(getattr(self, "step", from_step), from_step) if from_step > 1 else 1

    def clear(self):
        """Sign-out / timeout: drop the connection (and with it the password), data and vault."""
        with self.lock:
            self.reset(1)
            self.step = 0


class SessionStore:
    def __init__(self, cfg, log):
        self.idle = 60 * cfg["session"]["idle_minutes"]
        self.absolute = 3600 * cfg["session"]["absolute_hours"]
        self.log = log
        self._s = {}
        self._lock = threading.Lock()

    def create(self, email):
        s = Session(email)
        with self._lock:
            self._s[s.token] = s
        return s

    def get(self, token):
        if not token:
            return None
        with self._lock:
            s = self._s.get(token)
        if not s:
            return None
        now = time.time()
        if now - s.last_seen > self.idle or now - s.created > self.absolute:
            self.destroy(token, "timeout")
            return None
        s.last_seen = now
        return s

    def destroy(self, token, reason="signed_out"):
        with self._lock:
            s = self._s.pop(token, None)
        if s:
            s.clear()
            self.log.append(s.email, "session_ended", {"reason": reason})

    def sweep(self):
        now = time.time()
        with self._lock:
            expired = [t for t, s in self._s.items() if now - s.last_seen > self.idle or now - s.created > self.absolute]
        for t in expired:
            self.destroy(t, "timeout")

    def clear_all(self):
        with self._lock:
            tokens = list(self._s)
        for t in tokens:
            self.destroy(t, "server_stopped")
