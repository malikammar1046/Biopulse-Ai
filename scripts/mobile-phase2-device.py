"""Local Android acceptance helper. Credentials come only from ignored synthetic fixtures."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ADB = ROOT / 'scratch/phase2-tools/platform-tools/adb.exe'
REMOTE = '/sdcard/Download/biopulse-phase2-window.xml'


def adb(*args, binary=False):
    try:
        return subprocess.check_output([str(ADB), *args], text=not binary, encoding=None if binary else 'utf-8', stderr=subprocess.DEVNULL)
    except subprocess.CalledProcessError:
        raise RuntimeError('ADB operation failed; inspect device connectivity.') from None


def observe():
    foreground = adb('shell', 'dumpsys', 'activity', 'activities')
    resumed = [line for line in foreground.splitlines() if 'mResumedActivity' in line or 'topResumedActivity' in line]
    if not any('host.exp.exponent/' in line for line in resumed):
        raise RuntimeError('Test app is not in the foreground; no UI or screenshot was inspected.')
    adb('shell', 'uiautomator', 'dump', REMOTE)
    raw = adb('exec-out', 'cat', REMOTE)
    (ROOT / 'scratch/phase2-android-ui.xml').write_text(raw, encoding='utf-8')
    (ROOT / 'scratch/phase2-android.png').write_bytes(adb('exec-out', 'screencap', '-p', binary=True))
    return list(ET.fromstring(raw).iter('node'))


def tap(node):
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', node.attrib['bounds']))
    adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['inspect', 'route', 'tap', 'login', 'back', 'scroll'])
    parser.add_argument('value', nargs='?')
    args = parser.parse_args()
    if args.action == 'route':
        assert args.value in ('settings', 'login', 'reports', 'clinical-summary', 'tier-progress', 'recommendations', 'nutrition', 'movement', 'ocr-upload', 'screening')
        adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', f'exp://127.0.0.1:8081/--/{args.value}', '-p', 'host.exp.exponent')
    elif args.action == 'back': adb('shell', 'input', 'keyevent', '4')
    elif args.action == 'scroll':
        size = adb('shell', 'wm', 'size'); w, h = map(int, re.findall(r'(\d+)x(\d+)', size)[0])
        adb('shell', 'input', 'swipe', str(w//2), str(h*4//5), str(w//2), str(h//3), '400')
    elif args.action == 'tap':
        nodes = observe()
        exact = [n for n in nodes if args.value in (n.attrib.get('text'), n.attrib.get('content-desc'))]
        clickable = [n for n in exact if n.attrib.get('clickable') == 'true']
        if len(clickable) == 1:
            exact = clickable
        assert len(exact) == 1, f'Expected one observed control, found {len(exact)}'
        tap(exact[0])
    elif args.action == 'login':
        assert args.value in ('female', 'male')
        account = json.loads((ROOT / 'scratch/local-test-accounts.json').read_text())[args.value]
        assert account['email'].endswith('@example.invalid')
        for index, key in enumerate(('email', 'password')):
            fields = [n for n in observe() if n.attrib.get('class') == 'android.widget.EditText']
            assert len(fields) == 2, 'Expected the email/password form'
            tap(fields[index])
            focused = [n for n in observe() if n.attrib.get('focused') == 'true' and n.attrib.get('class') == 'android.widget.EditText']
            assert len(focused) == 1, 'Input focus not confirmed'
            adb('shell', 'input', 'text', account[key])
        adb('shell', 'input', 'keyevent', '4')
        print('Entered synthetic credentials; no credentials logged')
    time.sleep(1)
    for node in observe():
        text = node.attrib.get('text') or node.attrib.get('content-desc') or ''
        if text and node.attrib.get('password') != 'true':
            print(json.dumps({'text': text, 'class': node.attrib.get('class'), 'bounds': node.attrib.get('bounds')}, ensure_ascii=True))


if __name__ == '__main__': main()
