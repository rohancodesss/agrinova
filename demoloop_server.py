#!/usr/bin/env python
"""AgriNova DemoLoop server — a standalone kiosk server (Windows & Mac).

Serves ONLY the DemoLoop slideshow, the live-chat "/demo" endpoint, and the
screen remote-control endpoints (/screensync, /screenctl, /screenstatus).

It REUSES the real bot command handlers from mac_bridge, so the live chat is
genuine — but it deliberately does NOT:
  * poll Telegram        -> so it never fights a running `agri` with HTTP 409
  * open the serial ports -> no FPGA / Arduino needed
  * start camera / auto-mist / scheduler threads

Importing mac_bridge is inert: every thread it starts lives inside its main(),
under `if __name__ == "__main__"`. We import it, then run only the web server.

Token: mac_bridge reads agrinova_secrets.json from beside this file (or beside
the .exe when frozen). The Windows build bundles it; on Mac just keep it in the
repo folder as usual.

Run:
    python demoloop_server.py     (needs the repo files beside it)
    AgriNova-DemoLoop.exe         (self-contained Windows build)
"""
import socket
import threading
import time
import webbrowser

# Defines everything, starts nothing. Needs agrinova_secrets.json present.
import mac_bridge


def _lan_ip():
    """Best-effort LAN IP so other devices on the hotspot can reach us."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))   # no packet is actually sent
        return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"
    finally:
        s.close()


def _open_browser(url):
    time.sleep(1.5)                        # let the server bind first
    try:
        webbrowser.open(url)
    except Exception:
        pass


def main():
    port = mac_bridge.CAMERA_RELAY_PORT    # 5001
    local = f"http://localhost:{port}/demoloop"
    ip = _lan_ip()
    bar = "=" * 60
    print(bar)
    print(" AgriNova DemoLoop server")
    print(f"   This screen:     {local}")
    print(f"   Other devices:   http://{ip}:{port}/demoloop")
    print(f"   Billboard:       http://{ip}:{port}/billboard")
    print(f"   Remote control:  http://{ip}:{port}/portal")
    print("   Live chat uses the real bot. No Telegram polling, no 409.")
    print("   Close this window to stop the server.")
    print(bar)

    threading.Thread(target=_open_browser, args=(local,), daemon=True).start()
    try:
        mac_bridge.camera_relay_server()   # binds 0.0.0.0:5001, serves forever
    except KeyboardInterrupt:
        pass
    except OSError as e:
        print(bar)
        print(f" Could not start the server on port {port}: {e}")
        print(" Port 5001 is busy. Is `agri` or another DemoLoop already")
        print(" running? Stop it first, then run this again.")
        print(bar)
        try:
            input("Press Enter to close…")
        except Exception:
            pass


if __name__ == "__main__":
    main()
