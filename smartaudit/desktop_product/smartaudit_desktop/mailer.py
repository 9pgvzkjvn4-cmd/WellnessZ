"""Sign-in code delivery.

SandboxMailer (mock sender): codes are written to outbox/*.eml, printed to the console and shown in
the on-screen sandbox mailbox. No email leaves the machine.
SMTPMailer: sends through the hospital's own relay with STARTTLS, so codes never leave the
hospital mail system. The relay password, if any, is read from an environment variable.
"""

import os
import re
import smtplib
import ssl
import threading
from datetime import datetime, timezone
from email.message import EmailMessage
from email.utils import formatdate, make_msgid


def _message(sender, to, subject, body):
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain="smartaudit.local")
    msg.set_content(body)
    return msg


class SandboxMailer:
    kind = "sandbox"

    def __init__(self, outbox_dir, sender="smartaudit@localhost", echo=True):
        self.dir = outbox_dir
        self.sender = sender
        self.echo = echo
        os.makedirs(outbox_dir, exist_ok=True)
        self._last = {}
        self._lock = threading.Lock()

    def send(self, to, subject, body):
        msg = _message(self.sender, to, subject, body)
        ts = datetime.now(timezone.utc)
        safe = re.sub(r"[^a-z0-9]+", "_", to.lower())[:60]
        path = os.path.join(self.dir, f"{ts.strftime('%Y%m%dT%H%M%S%f')}_{safe}.eml")
        with open(path, "wb") as fh:
            fh.write(bytes(msg))
        with self._lock:
            self._last[to.lower()] = {"to": to, "subject": subject, "body": body, "sent": ts.isoformat(timespec="seconds"),
                                      "file": os.path.basename(path)}
        if self.echo:
            print(f"[sandbox mailer] to {to}: {subject}\n{body}\n", flush=True)

    def last(self, to):
        with self._lock:
            return self._last.get((to or "").lower())


class SMTPMailer:
    kind = "smtp"

    def __init__(self, smtp_cfg, sender):
        self.c = smtp_cfg
        self.sender = sender

    def send(self, to, subject, body):
        msg = _message(self.sender, to, subject, body)
        ctx = ssl.create_default_context()
        with smtplib.SMTP(self.c["host"], int(self.c.get("port", 587)), timeout=int(self.c.get("timeout", 20))) as s:
            s.ehlo()
            if self.c.get("starttls", True):
                s.starttls(context=ctx)
                s.ehlo()
            user = self.c.get("username")
            if user:
                pw = os.environ.get(self.c.get("password_env") or "SMARTAUDIT_SMTP_PASSWORD", "")
                s.login(user, pw)
            s.send_message(msg)

    def last(self, to):
        return None


def make_mailer(cfg):
    if cfg["mailer"]["kind"] == "smtp":
        return SMTPMailer(cfg["smtp"], cfg["mailer"]["from"])
    return SandboxMailer(cfg["outbox_dir"], cfg["mailer"]["from"])
