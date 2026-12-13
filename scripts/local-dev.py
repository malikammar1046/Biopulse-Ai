"""Foreground local-only launch commands; keeps default deployment startup unchanged."""
import argparse
import ipaddress
import os
from pathlib import Path
import socket
import subprocess
import sys
from urllib.parse import urlparse
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]

def child_environment(component):
    relative = {"backend": "backend/.env.local", "web": "apps/web/.env.development.local", "mobile": "apps/mobile/.env.development.local"}[component]
    path = ROOT / relative
    if not path.is_file():
        raise RuntimeError("Run python scripts/configure-local.py first")
    values = {k: v or "" for k, v in dotenv_values(path).items()}
    url_key = {"backend": "SUPABASE_URL", "web": "VITE_SUPABASE_URL", "mobile": "EXPO_PUBLIC_SUPABASE_URL"}[component]
    target = urlparse(values[url_key])
    address = ipaddress.ip_address(target.hostname)
    assert target.scheme == "http" and target.port == 54321 and (address.is_loopback or address.is_private)
    if component != "mobile":
        assert target.hostname == "127.0.0.1"
    if component != "backend":
        backend_key = "VITE_BACKEND_API_URL" if component == "web" else "EXPO_PUBLIC_BACKEND_URL"
        api = urlparse(values[backend_key])
        assert api.scheme == "http" and api.hostname == target.hostname and api.port == 8000 and api.path == "/api", "Frontend backend target must match the same local host"
    env = dict(os.environ)
    for proxy_key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
        env.pop(proxy_key, None)
    env["NO_PROXY"] = "127.0.0.1,localhost"
    env["no_proxy"] = "127.0.0.1,localhost"
    env.update(values)
    if component == "backend":
        env["DJANGO_SETTINGS_MODULE"] = "config.settings_local"
        env["PMOSENSE_ENV_FILE"] = str(path)
    else:
        env["NODE_ENV"] = "development"
    if component == "mobile":
        env["EXPO_OFFLINE"] = "1"
    return env

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["backend", "web", "mobile", "migrate", "check", "test"])
    parser.add_argument("extra", nargs="*")
    args = parser.parse_args()
    component = args.command if args.command in ["web", "mobile"] else "backend"
    env = child_environment(component)
    if args.command == "test":
        env["DJANGO_SETTINGS_MODULE"] = "config.settings_local_test"
    npm = "npm.cmd" if os.name == "nt" else "npm"
    cwd = ROOT
    if component == "backend":
        commands = {"backend": ["runserver", "0.0.0.0:8000", "--noreload"], "migrate": ["migrate", "--noinput"], "check": ["check"], "test": ["test", *args.extra, "--noinput"]}
        command = [sys.executable, str(ROOT / "backend/manage.py"), *commands[args.command]]
    elif component == "web":
        cwd = ROOT / "apps/web"
        command = [npm, "run", "dev", "--", "--host", "127.0.0.1", "--port", "5173", "--strictPort"]
    else:
        cwd = ROOT / "apps/mobile"
        command = [npm, "run", "start", "--", "--port", "8081", "--offline"]
    port = {"backend": 8000, "web": 5173, "mobile": 8081}.get(args.command)
    if port:
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                raise RuntimeError(f"Port {port} already occupied; refusing a second dev server")
    raise SystemExit(subprocess.call(command, cwd=cwd, env=env))

if __name__ == "__main__":
    main()
