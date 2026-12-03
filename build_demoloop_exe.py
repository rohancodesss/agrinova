#!/usr/bin/env python3
"""Build a standalone Windows .exe of the AgriNova DemoLoop kiosk server.

Scope: serves the DemoLoop slideshow + live-chat (/demo, real bot handlers) +
screen remote-control, and auto-opens the browser. No Telegram polling, no
serial, no camera threads. The heavy calls/speech/vision stack is excluded.

Bundles kiosk/ (the pages) and, if present, agrinova_secrets.json (the token),
so the resulting exe is self-contained.

Runs on Windows in CI (GitHub Actions) or on the box itself:  python build_demoloop_exe.py
Produces dist/AgriNova-DemoLoop/AgriNova-DemoLoop.exe
"""
import importlib.util
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def have(mod):
    try:
        return importlib.util.find_spec(mod) is not None
    except Exception:
        return False


args = [
    sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean",
    "--onedir", "--contents-directory", ".", "--name", "AgriNova-DemoLoop",
    "--console",
    "--hidden-import", "serial.tools.list_ports",
    "--collect-submodules", "serial",
]

# bundle the pages the server serves, and the token so it is self-contained
for d in ("kiosk",):
    p = os.path.join(HERE, d)
    if os.path.isdir(p):
        args += ["--add-data", f"{p}{os.pathsep}{d}"]
        print(f"[build] bundling {d}/")

secrets = os.path.join(HERE, "agrinova_secrets.json")
if os.path.isfile(secrets):
    args += ["--add-data", f"{secrets}{os.pathsep}."]
    print("[build] bundling agrinova_secrets.json (token baked in)")
else:
    print("[build] NOTE: agrinova_secrets.json not found — the exe will need it "
          "dropped beside it to run.")

# the calls / speech / vision stacks are not used by the demoloop server
for ex in ("pyrogram", "pytgcalls", "ntgcalls", "whisper", "torch",
           "torchaudio", "tgcrypto", "tkinter", "crop_vision",
           "ai_edge_litert", "tflite_runtime", "cv2"):
    args += ["--exclude-module", ex]

# collect optional deps only if installed (so the live chat's /graph, images,
# etc. still work); never fail the build when one is missing
for mod in ("edge_tts", "matplotlib", "PIL", "numpy", "qrcode"):
    if have(mod):
        args += ["--collect-all", mod]
        print(f"[build] collecting {mod}")
    else:
        print(f"[build] skipping {mod} (not installed)")

args += [os.path.join(HERE, "demoloop_server.py")]

print("[build] " + " ".join(args))
subprocess.run(args, check=True)
print("[build] done -> dist/AgriNova-DemoLoop/AgriNova-DemoLoop.exe")
print("[build] Double-click the exe: it starts the server and opens /demoloop.")
