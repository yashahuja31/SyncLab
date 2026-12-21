"""Start SyncLab and print the current, verified Cloudflare Quick Tunnel URL."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
TUNNEL = "synclab-public-room"
COMPOSE = ["docker", "compose", "--profile", "terminal"]
URL = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com(?=\s|\|)")


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def run(*args):
    subprocess.run(args, check=True)


def update_origin(origin):
    env = ROOT / ".env"
    original = env.read_text()
    text = original
    previous = re.search(r"^SYNCLAB_PUBLIC_ORIGIN=(.*)$", text, re.M)
    for name in ("CORS_ORIGINS", "CLERK_AUTHORIZED_PARTIES"):
        match = re.search(rf"^{name}=(.*)$", text, re.M)
        if not match and name == "CORS_ORIGINS":
            raise SystemExit("Set CORS_ORIGINS in .env before starting the public stack.")
        if not match or (name == "CLERK_AUTHORIZED_PARTIES" and not match[1].strip()):
            continue
        values = [v.strip() for v in match[1].split(",") if v.strip()]
        if previous and previous[1] != origin:
            values = [v for v in values if v != previous[1]]
        if origin not in values:
            values.append(origin)
        text = text[:match.start(1)] + ",".join(values) + text[match.end(1):]
    text = re.sub(r"^SYNCLAB_PUBLIC_ORIGIN=.*$", "SYNCLAB_PUBLIC_ORIGIN=" + origin, text, flags=re.M) if previous else text.rstrip() + "\nSYNCLAB_PUBLIC_ORIGIN=" + origin + "\n"
    if text != original:
        with tempfile.NamedTemporaryFile(mode="w", dir=ROOT, delete=False) as f:
            f.write(text)
        os.replace(f.name, env)


def main():
    run(*COMPOSE, "up", "-d", "proxy", "worker", "terminal-broker")
    proxy = output(*COMPOSE, "ps", "-q", "proxy")
    networks = json.loads(output("docker", "inspect", "-f", "{{json .NetworkSettings.Networks}}", proxy))
    network = next(n for n in networks if n.endswith("_edge"))
    existing = output("docker", "ps", "-a", "--filter", "name=^/" + TUNNEL + "$", "--format", "{{.Names}}")
    if existing:
        attached = json.loads(output("docker", "inspect", "-f", "{{json .NetworkSettings.Networks}}", TUNNEL))
        if network not in attached:
            raise SystemExit("Existing tunnel belongs to a different Docker network.")
        run("docker", "update", "--restart", "unless-stopped", TUNNEL)
        run("docker", "start", TUNNEL)
    else:
        run("docker", "run", "-d", "--restart", "unless-stopped", "--name", TUNNEL,
            "--network", network, "cloudflare/cloudflared:latest", "tunnel",
            "--no-autoupdate", "--protocol", "http2", "--url", "http://proxy:80")
    for _ in range(60):
        started = output("docker", "inspect", "-f", "{{.State.StartedAt}}", TUNNEL)
        logs = subprocess.check_output(["docker", "logs", "--since", started, TUNNEL],
                                       stderr=subprocess.STDOUT, text=True)
        match = URL.search(logs)
        if match and "Registered tunnel connection" in logs:
            break
        time.sleep(2)
    else:
        raise SystemExit("Cloudflare did not register the tunnel. Retry npm start.")
    origin = match[0]
    update_origin(origin)
    run(*COMPOSE, "up", "-d", "--no-deps", "server", "terminal-broker")
    for _ in range(20):
        try:
            with urlopen(origin + "/ready", timeout=5) as response:
                if json.load(response).get("status") == "ok":
                    print("\nShare SyncLab with your team: " + origin, flush=True)
                    return
        except (OSError, ValueError):
            pass
        time.sleep(2)
    raise SystemExit("Public readiness check failed for " + origin + ". Retry npm start.")


if __name__ == "__main__":
    main()
