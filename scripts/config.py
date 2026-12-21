#!/usr/bin/env python3
# @author denovochen
"""Check sanitized profiles and render local import files."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[1]
SECRETS = ROOT / ".local" / "secrets.json"
PROFILES = {
    "surge-mac.conf": ("SURGE_SUBSCRIPTION_URL",),
    "surge-mac-native-tailscale.conf": ("SURGE_SUBSCRIPTION_URL",),
    "mihomo.yaml": ("MIHOMO_SUBSCRIPTION_URL",),
    "loon.conf": (
        "LOON_SUBSCRIPTION_URL",
        "LOON_CA_P12",
        "LOON_CA_PASSPHRASE",
    ),
    "stash.yaml": ("STASH_SUBSCRIPTION_URL",),
}
KEYS = {key for keys in PROFILES.values() for key in keys}
TOKEN = re.compile(r"__([A-Z][A-Z0-9_]+)__")
COMMON_SECRETS = re.compile(
    r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"
    r"|\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b"
    r"|\b(?:sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{20,})\b"
    r"|\btoken=[A-Za-z0-9_-]{12,}"
    r"|ca-p12\s*=\s*MII[A-Za-z0-9+/=]{20,}"
    r"|/Users/(?!<user>|yourname)[A-Za-z0-9._-]+/"
    r"|\b[A-Za-z0-9._%+-]+@" + r"gmail\.com\b"
)


def load_secrets(required: bool) -> dict[str, str]:
    if not SECRETS.is_file():
        if required:
            raise ValueError("Missing .local/secrets.json; follow README.md to create it.")
        return {}
    if SECRETS.stat().st_mode & 0o077:
        raise ValueError("Set .local/secrets.json permissions to 600 before continuing.")
    data = json.loads(SECRETS.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or set(data) != KEYS:
        raise ValueError("Secret field names must match secrets.example.json exactly.")
    for key, value in data.items():
        if not isinstance(value, str) or any(char in value for char in "\r\n\0"):
            raise ValueError("Secret must be a single-line string: " + key)
        if required and not value:
            raise ValueError("Missing secret value: " + key)
        if value and key.endswith("_URL"):
            url = urlsplit(value)
            if url.scheme not in {"http", "https"} or not url.netloc:
                raise ValueError("Invalid subscription URL: " + key)
        if TOKEN.search(value):
            raise ValueError("Secret value contains an unresolved placeholder: " + key)
    return data


def templates() -> dict[str, str]:
    result = {}
    for name, expected in PROFILES.items():
        text = (ROOT / "configs" / name).read_text(encoding="utf-8")
        if set(TOKEN.findall(text)) != set(expected):
            raise ValueError("Unexpected or missing placeholders in configs/" + name)
        result[name] = text
    return result


def git_files(*arguments: str) -> list[str]:
    result = subprocess.run(
        ["git", "ls-files", "-z", *arguments],
        cwd=ROOT,
        check=True,
        capture_output=True,
    )
    return [name.decode("utf-8") for name in result.stdout.split(b"\0") if name]


def check() -> None:
    templates()
    data = load_secrets(required=False)
    values = {value for value in data.values() if value}
    indexed = git_files("--cached")
    if any(name.startswith(".local/") for name in indexed):
        raise ValueError(".local/ must not be tracked or staged by Git.")
    names = set(indexed + git_files("--others", "--exclude-standard"))
    for name in sorted(names):
        path = ROOT / name
        versions = []
        if path.is_file():
            versions.append(path.read_bytes())
        if name in indexed:
            versions.append(subprocess.check_output(["git", "show", ":" + name], cwd=ROOT))
        for content in versions:
            text = content.decode("utf-8", errors="replace")
            if any(value in text for value in values):
                raise ValueError("A local sensitive value occurs in repository file: " + name)
            if COMMON_SECRETS.search(text):
                raise ValueError("A possible private key or token occurs in repository file: " + name)
    email = subprocess.check_output(["git", "config", "user.email"], cwd=ROOT, text=True).strip()
    if not email.endswith("@users.noreply.github.com"):
        raise ValueError("Configure this repository's GitHub noreply commit email.")
    print("Checked working files and Git index: " + str(len(names)) + " files.")
    if not values:
        print("No local sensitive values supplied; only placeholders and common key formats were checked.")


def render() -> None:
    sources = templates()
    data = load_secrets(required=True)
    rendered = {
        name: TOKEN.sub(lambda match: data[match.group(1)], text)
        for name, text in sources.items()
    }
    output = ROOT / ".local" / "generated"
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    output.parent.chmod(0o700)
    output.chmod(0o700)
    for name, text in rendered.items():
        with tempfile.NamedTemporaryFile(dir=output, delete=False) as stream:
            temporary = Path(stream.name)
            try:
                stream.write(text.encode("utf-8"))
                stream.flush()
                os.fchmod(stream.fileno(), 0o600)
            except BaseException:
                temporary.unlink(missing_ok=True)
                raise
        try:
            os.replace(temporary, output / name)
        finally:
            temporary.unlink(missing_ok=True)
        print("Generated .local/generated/" + name)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("check", "render"))
    arguments = parser.parse_args()
    try:
        if arguments.command == "check":
            check()
        else:
            render()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print("Error: " + str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
