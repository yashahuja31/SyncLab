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
