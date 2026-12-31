"""Run synthetic regression checks from a clean source checkout, without a desktop."""
import argparse
import ast
import json
from pathlib import Path
import subprocess
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[1]


def read_json(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def check_versions():
    version = read_json("package.json")["version"]
    lock = read_json("package-lock.json")
    with (ROOT / "host/Cargo.toml").open("rb") as file:
        cargo = tomllib.load(file)
    with (ROOT / "host/Cargo.lock").open("rb") as file:
        packages = tomllib.load(file)["package"]
    versions = [
        lock["version"], lock["packages"][""]["version"],
        cargo["package"]["version"], read_json("host/tauri.conf.json")["version"],
        next(pkg["version"] for pkg in packages if pkg["name"] == cargo["package"]["name"]),
    ]
    module = ast.parse((ROOT / "app/field.py").read_text(encoding="utf-8"))
    versions.append(next(ast.literal_eval(node.value) for node in module.body
                         if isinstance(node, ast.Assign) and any(
                             isinstance(t, ast.Name) and t.id == "VERSION" for t in node.targets)))
    if set(versions) != {version}:
        raise ValueError(f"Inconsistent versions for {version}: {versions}")
    print(f"Pulse {version}", flush=True)


def run(*args):
    print(">", *args, flush=True)
    subprocess.run(args, cwd=ROOT, check=True)


def check_source(python):
    for script in sorted((ROOT / "app/web").glob("*.js")):
        run("node", "--check", str(script.relative_to(ROOT)))
    run("node", "--test", "qa/exchange.test.mjs")
    for name in ("entry-civil", "clock-monotonic", "poll-cadence-071", "frame-fence-066"):
        run("node", f"qa/{name}.cjs")
    for name in ("clock-monotonic", "clock-preferences", "site-time", "network-modes-066",
                 "combined-access", "session-archive-066", "archive-070", "backup-070", "migration-070",
                 "lifecycle-070", "startup-contention-071", "snapshot-072"):
        run(*python, f"qa/{name}.py")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tls-only", action="store_true", help="test loopback HTTPS with cryptography")
    options = parser.parse_args()
    check_versions()
    python = (sys.executable, "-X", "utf8", "-B")
    if options.tls_only:
        run(*python, "qa/recovery-integrity-071.py")
        run(*python, "qa/overlap-072.py")
        run(*python, "qa/overlap-072.py", "app", "--operators")
    else:
        check_source(python)


if __name__ == "__main__":
    main()
