"""Opt-in local settings. Never imported by Azure/default production startup."""
import os
from pathlib import Path
from dotenv import load_dotenv

_root = Path(__file__).resolve().parents[2]
_file = _root / "backend" / ".env.local"
if not _file.is_file():
    raise RuntimeError("Run python scripts/configure-local.py first.")
os.environ["PMOSENSE_ENV_FILE"] = str(_file)
load_dotenv(_file, override=True)
if os.environ.get("SUPABASE_URL") != "http://127.0.0.1:54321":
    raise RuntimeError("Local settings refuse a non-local Supabase target.")
if os.environ.get("SUPABASE_SECRET_KEY") != os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
    raise RuntimeError("Local backend key aliases must agree.")
if os.environ.get("DATABASE_URL"):
    raise RuntimeError("Local settings use the dedicated local Django SQLite file.")
if Path(os.environ.get("DJANGO_DB_PATH", "")).resolve() != _root / "scratch" / "local-django.sqlite3":
    raise RuntimeError("Unexpected Django database path in local settings.")

from .settings import *  # noqa: F403,E402

DEBUG = True
EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
ROOT_URLCONF = "config.urls_local"
