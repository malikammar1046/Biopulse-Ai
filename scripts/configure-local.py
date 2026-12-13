"""Write ignored, development-only env files from the verified local Docker stack."""
import argparse
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import tomllib
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]

def executable(name):
    found = shutil.which(name)
    candidates = [Path.home() / "scoop/apps/supabase/current/supabase.exe"] if name == "supabase" else [Path("C:/Program Files/Docker/Docker/resources/bin/docker.exe")]
    return found or next((str(p) for p in candidates if p.is_file()), name)

def checked_local_status():
    config = tomllib.loads((ROOT / "supabase/config.toml").read_text())
    assert config["project_id"] == "pmosense-local", "Unexpected local project"
    env = dict(os.environ)
    env["PATH"] = str(Path(executable("docker")).parent) + os.pathsep + env.get("PATH", "")
    inspect = subprocess.run([executable("docker"), "inspect", "supabase_db_pmosense-local"], capture_output=True, text=True, check=True, timeout=60)
    container = json.loads(inspect.stdout)[0]
    labels = container["Config"]["Labels"]
    assert labels["com.supabase.cli.project"] == "pmosense-local"
    assert Path(labels["com.supabase.cli.workdir"]).resolve() == ROOT
    assert any(m.get("Name") == "supabase_db_pmosense-local" for m in container["Mounts"])
    status = subprocess.run([executable("supabase"), "status", "-o", "json"], cwd=ROOT, env=env, capture_output=True, text=True, check=True, timeout=60)
    values = json.loads(status.stdout)
    assert values["API_URL"] == "http://127.0.0.1:54321"
    return values

def write_ignored(path, values):
    assert subprocess.run(["git", "check-ignore", "-q", str(path)], cwd=ROOT).returncode == 0, "Refusing to write credentials to a non-ignored file"
    path.write_text("# Generated local development configuration. Never commit.\n" + "\n".join(k + "=" + json.dumps(str(v)) for k, v in values.items()) + "\n", encoding="utf-8")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mobile-host", default="127.0.0.1", help="Loopback, Android emulator 10.0.2.2, or this computer's private LAN IP")
    args = parser.parse_args()
    host = ipaddress.ip_address(args.mobile_host)
    assert host.version == 4 and (host.is_loopback or host.is_private), "Only a local IPv4 development host is allowed"
    protected = [ROOT / ".env", ROOT / "apps/web/.env", ROOT / "backend/.env.production.example"]
    hashes = {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in protected if p.exists()}
    local = checked_local_status()
    (ROOT / "scratch").mkdir(exist_ok=True)
    old = dotenv_values(ROOT / "backend/.env.local")
    backend = {
        "SUPABASE_URL": local["API_URL"], "SUPABASE_ANON_KEY": local["ANON_KEY"],
        "SUPABASE_SERVICE_ROLE_KEY": local["SERVICE_ROLE_KEY"], "SUPABASE_SECRET_KEY": local["SERVICE_ROLE_KEY"],
        "SUPABASE_JWT_SECRET": local["JWT_SECRET"], "SUPABASE_JWT_AUDIENCE": "authenticated",
        "VITE_SUPABASE_URL": local["API_URL"], "VITE_SUPABASE_ANON_KEY": local["ANON_KEY"],
        "DJANGO_SECRET_KEY": old.get("DJANGO_SECRET_KEY") or secrets.token_urlsafe(48),
        "DJANGO_DEBUG": "true", "DJANGO_ALLOWED_HOSTS": "localhost,127.0.0.1,10.0.2.2," + args.mobile_host,
        "CORS_ALLOWED_ORIGINS": "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:8081,http://localhost:8081",
        "DATABASE_URL": "", "DJANGO_DB_PATH": str(ROOT / "scratch/local-django.sqlite3"),
        "ALLOW_LOCAL_SQLITE_FALLBACK": "false", "DISABLE_SUPABASE_NETWORK": "false",
        "DISABLE_INTELLIGENCE_PREWARM": "true", "LLM_PROVIDER": "offline",
        "GEMINI_API_KEY": "", "GROQ_API_KEY": "", "OPENAI_API_KEY": "", "LLM_API_KEY": "", "TABPFN_TOKEN": "",
        "OLLAMA_BASE_URL": "http://127.0.0.1:11434",
    }
    write_ignored(ROOT / "backend/.env.local", backend)
    write_ignored(ROOT / "apps/web/.env.development.local", {
        "VITE_SUPABASE_URL": local["API_URL"], "VITE_SUPABASE_ANON_KEY": local["ANON_KEY"],
        "VITE_BACKEND_API_URL": "http://127.0.0.1:8000/api",
    })
    write_ignored(ROOT / "apps/mobile/.env.development.local", {
        "EXPO_PUBLIC_SUPABASE_URL": f"http://{args.mobile_host}:54321",
        "EXPO_PUBLIC_SUPABASE_ANON_KEY": local["ANON_KEY"],
        "EXPO_PUBLIC_BACKEND_URL": f"http://{args.mobile_host}:8000/api",
    })
    for path, digest in hashes.items():
        assert hashlib.sha256((ROOT / path).read_bytes()).hexdigest() == digest
    (ROOT / "scratch/local-production-config-hashes.json").write_text(json.dumps(hashes, indent=2))
    print("Wrote three gitignored development environments; protected hosted configuration unchanged.")
    print("Django/Supabase: 127.0.0.1; mobile host:", args.mobile_host)

if __name__ == "__main__":
    main()
