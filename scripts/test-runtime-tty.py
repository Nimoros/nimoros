"""Verify local NIMOROS permission prompts and emergency controls on a POSIX PTY."""
import json
import os
import pathlib
import re
import select
import shutil
import subprocess
import tempfile
import time

repo = pathlib.Path(__file__).resolve().parents[1]
node = shutil.which("node")
if node is None:
    raise RuntimeError("Node.js is required.")

with tempfile.TemporaryDirectory(prefix="nimoros-runtime-tty-") as directory:
    base = pathlib.Path(directory).resolve()
    skill = base / "skill"
    policy = base / "policy.json"
    shutil.copytree(repo / "samples/runtime-counter/skill", skill)
    # A benign fixture returning the result of a single indexed permission request.
    binary = (skill / "skill.wasm").read_bytes()
    assert binary.endswith(bytes.fromhex("0a0601040041070b"))
    (skill / "skill.wasm").write_bytes(binary[:-8] + bytes.fromhex("0a08010600410010010b"))
    config = json.loads((repo / "samples/runtime-counter/policy.json").read_text())
    config["capabilities"] = [{"operation": "external_api", "method": "HEAD",
                               "url": "https://runtime-fixture.example.org/status",
                               "reason": "Test local reviewer control"}]
    policy.write_text(json.dumps(config))
    env = {**os.environ, "NIMOROS_RUNTIME_ENABLED": "1", "NIMOROS_STATE_DIR": str(base / "state")}
    entry = [node, str(repo / "bin/flowmead.mjs")]

    def cli(*args):
        return subprocess.run(entry + list(args), env=env, capture_output=True, text=True, timeout=30, check=True)

    digest = json.loads(cli("approve", "--path", str(skill)).stdout)["digest"]
    cli("approve", "--path", str(skill), "--confirm", "--digest", digest)
    for action, expected, code in [("deny", "denied", 2), ("stop", "stopped", 130),
                                   ("ctrl-c", "stopped", 130), ("timeout", "timed_out", 124)]:
        master, slave = os.openpty()
        proc = subprocess.Popen(entry + ["runtime", "run", "--path", str(skill), "--policy", str(policy), "--confirm"],
                                env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
        os.close(slave)
        try:
            output = b""
            deadline = time.monotonic() + 10
            while b"Default: deny." not in output and time.monotonic() < deadline:
                if select.select([master], [], [], 0.25)[0]:
                    output += os.read(master, 8192)
            for marker in [digest.encode(), b"Runtime policy digest", b"external_api HEAD", b"/status",
                           b"https://runtime-fixture.example.org", b"Test local reviewer control", b"Default: deny."]:
                assert marker in output, (action, marker, output)
            run_id = re.search(rb"Local runtime (run-[a-f0-9-]+)", output).group(1).decode()
            if action == "deny":
                os.write(master, b"deny\n")
            elif action == "stop":
                assert json.loads(cli("runtime", "stop", "--id", run_id).stdout)["stopRequested"]
            elif action == "ctrl-c":
                os.write(master, b"\x03")
            # Keep draining readline redraws. A small PTY output buffer can
            # otherwise block the CLI while the test waits for its exit.
            deadline = time.monotonic() + 22
            while proc.poll() is None and time.monotonic() < deadline:
                if select.select([master], [], [], 0.1)[0]:
                    try:
                        output += os.read(master, 65536)
                    except OSError:
                        break
            assert proc.wait(timeout=1) == code, (action, proc.returncode, output[-700:])
            runs = json.loads(cli("runtime", "audit", "--json").stdout)["runs"]
            record = next(run for run in runs if run["id"] == run_id)
            assert record["status"] == expected, (action, record)
            assert record["events"][-1]["type"] == expected
            assert not json.loads(cli("runtime", "permissions").stdout)
        finally:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            os.close(master)
        print("Verified local terminal", action, flush=True)
