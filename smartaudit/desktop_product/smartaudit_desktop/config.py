"""Configuration loading and validation.

Profiles:
  sandbox  SQLite sandbox databases + mock mailer (codes shown on screen and in outbox/)
  dev      DB-API connectors to a dev replica (e.g. the PostgreSQL dev database) + mock mailer
  live     DB-API connectors to the hospital replica + SMTP relay; allow-list required
"""

import copy
import ipaddress
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

DEFAULTS = {
    "mode": "sandbox",
    "host": "127.0.0.1",
    "port": 8765,
    "allow_list": {"emails": [], "domains": [], "allow_any": False},
    "mailer": {"kind": "sandbox", "from": "smartaudit@localhost"},
    "smtp": {"host": "", "port": 587, "starttls": True, "username": "", "password_env": "SMARTAUDIT_SMTP_PASSWORD", "timeout": 20},
    "otp": {"ttl_minutes": 10, "max_attempts": 5, "resend_cooldown_seconds": 30, "max_per_hour": 5},
    "session": {"idle_minutes": 30, "absolute_hours": 8},
    "sample_rows": 4000,
    "as_of": None,
    "sandbox_data_dir": "sandbox_data",
    "outbox_dir": "outbox",
    "log_dir": "logs",
    "connection_defaults": {},
    "engine": {},
}


def _merge(base, over):
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


class ConfigError(Exception):
    pass


def load(path=None):
    path = path or os.environ.get("SMARTAUDIT_CONFIG") or os.path.join(ROOT, "config.json")
    data = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    cfg = _merge(DEFAULTS, {k: v for k, v in data.items() if not k.startswith("_")})
    for k in ("sandbox_data_dir", "outbox_dir", "log_dir"):
        if not os.path.isabs(cfg[k]):
            cfg[k] = os.path.join(ROOT, cfg[k])
    cfg["_path"] = path
    validate(cfg)
    return cfg


def validate(cfg):
    if cfg["mode"] not in ("sandbox", "dev", "live"):
        raise ConfigError("mode must be sandbox, dev or live")
    try:
        if not ipaddress.ip_address(cfg["host"]).is_loopback:
            raise ConfigError("SmartAudit listens on the loopback interface only (host must be 127.0.0.1)")
    except ValueError:
        raise ConfigError("host must be a loopback IP address such as 127.0.0.1") from None
    if not (1024 <= int(cfg["port"]) <= 65535):
        raise ConfigError("port must be between 1024 and 65535")
    al = cfg["allow_list"]
    if cfg["mode"] == "live":
        if al.get("allow_any"):
            raise ConfigError("live mode requires an allow-list: set allow_list.allow_any to false")
        if not (al.get("emails") or al.get("domains")):
            raise ConfigError("live mode requires allow_list.emails or allow_list.domains")
        if cfg["mailer"]["kind"] != "smtp":
            raise ConfigError("live mode requires mailer.kind = smtp")
        if not cfg["smtp"]["host"]:
            raise ConfigError("live mode requires smtp.host (the hospital's internal relay)")
    if cfg["mailer"]["kind"] not in ("sandbox", "smtp"):
        raise ConfigError("mailer.kind must be sandbox or smtp")
