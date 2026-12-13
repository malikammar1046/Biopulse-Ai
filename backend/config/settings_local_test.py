"""Isolated regression tests using local configuration and no Supabase network."""
from .settings_local import *  # noqa: F403

DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
DISABLE_SUPABASE_NETWORK = True
DISABLE_INTELLIGENCE_PREWARM = True
ALLOW_LOCAL_SQLITE_FALLBACK = True
