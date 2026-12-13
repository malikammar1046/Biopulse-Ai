"""Stop only this checkout's recorded Windows local-dev launchers, never port owners."""
import argparse
import os
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("component", choices=["backend","web","mobile","all"])
args = parser.parse_args()
if os.name != "nt":
    raise SystemExit("Use Ctrl+C in the foreground launcher terminal on non-Windows systems.")
for component in (["backend","web","mobile"] if args.component == "all" else [args.component]):
    path = ROOT / f"scratch/local-{component}.pid"
    if not path.exists():
        print(component, "has no recorded launcher")
        continue
    process_id = int(path.read_text().strip())
    command = f"(Get-CimInstance Win32_Process -Filter 'ProcessId = {process_id}').CommandLine"
    result = subprocess.run(["powershell", "-NoProfile", "-Command", command],capture_output=True,text=True,check=True)
    actual = result.stdout.strip().lower()
    if not actual:
        print(component,"launcher already stopped")
        continue
    if str(ROOT).lower() not in actual or "scripts\\local-dev.py" not in actual.replace("/","\\") or not re.search(r'\s"?'+component+r'"?\s*$',actual):
        raise SystemExit("PID no longer belongs to the recorded local launcher; refusing to stop it")
    subprocess.run(["taskkill","/PID",str(process_id),"/T","/F"],capture_output=True,check=True)
    print("Stopped this checkout's local",component,"launcher")
