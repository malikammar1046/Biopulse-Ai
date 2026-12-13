"""Check local replay provenance and ordering without any database connection."""
from pathlib import Path
import hashlib
import json
import re
import tomllib

root = Path(__file__).resolve().parents[1]
base = root / "supabase"
migrations = sorted((base / "migrations").glob("*.sql"))
versions = [p.name.split("_", 1)[0] for p in migrations]
assert len(versions) == len(set(versions)), "Duplicate migration versions"
assert all(re.fullmatch(r"[0-9]{14}", v) for v in versions), "Use unique 14-digit versions"
assert len(migrations) == 23, "Update the tested migration count when adding migrations"
assert migrations[0].name == "20260901000000_local_baseline_from_project_schema.sql"
source = (base / "schema.sql").read_text()
prefix = source[:source.index("-- 72. Nutrition Plans Table")]
assert migrations[0].read_text().endswith(prefix), "Baseline differs from verified snapshot prefix"
assert not any("seed_part" in p.name for p in migrations), "Clinical exports must not be executable migrations"
modified = {"20260918_stage1_schema_additions.sql", "20260918_stage3_security_hardening.sql"}
manifest = json.loads((base / "migration-archive/migration-map.json").read_text())
assert len(manifest) == 18
for entry in manifest:
    path = root / entry["current"]
    assert path.is_file(), f"Missing historical file: {path.name}"
    if entry["original"] not in modified:
        assert hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"], path.name
config = tomllib.loads((base / "config.toml").read_text())
assert config["project_id"] == "pmosense-local"
assert config["db"]["migrations"]["enabled"]
assert config["db"]["migrations"]["schema_paths"] == []
assert config["db"]["seed"]["sql_paths"] == ["./seed.sql"]
assert not re.search(r"(?im)^\s*(INSERT|COPY)\b", (base / "seed.sql").read_text())
assert not (base / ".temp/project-ref").exists(), "Local checkout must not be linked to a cloud project"
print(f"PASS: {len(migrations)} unique ordered migrations; baseline provenance; 16 byte-identical historical files; isolated local config; no clinical seed replay")
