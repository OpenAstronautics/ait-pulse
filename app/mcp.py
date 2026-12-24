"""Read-only MCP stdio adapter for a paired Pulse center.

Credentials are supplied by the caller in environment variables and are never printed.
PULSE_CENTER is an https URL; PULSE_PIN is the center certificate SHA-256.
"""
import hashlib
import http.client
import json
import os
import secrets
import ssl
import sys
import urllib.parse


def read(path):
    url = urllib.parse.urlsplit(os.environ["PULSE_CENTER"])
    pin = os.environ["PULSE_PIN"].replace(":", "").lower()
    if url.scheme != "https" or not url.hostname or url.username or url.password:
        raise ValueError("HTTPS center required")
    port = url.port or 443
    cert = ssl.get_server_certificate((url.hostname, port), timeout=5)
    if not secrets.compare_digest(hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert)).hexdigest(), pin):
        raise ValueError("Certificate pin mismatch")
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_verify_locations(cadata=cert)
    conn = http.client.HTTPSConnection(url.hostname, port, timeout=12, context=ctx)
    try:
        conn.connect()
        if not secrets.compare_digest(hashlib.sha256(conn.sock.getpeercert(True)).hexdigest(), pin):
            raise ValueError("Certificate pin mismatch")
        conn.request("GET", path, headers={"Authorization": "Bearer " + os.environ["PULSE_TOKEN"],
                                          "X-Pulse-Protocol": "1.1", "X-Pulse-Schema": "1.1",
                                          "X-Display": "yes"})
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError("Center rejected the request")
        return json.loads(response.read(4 * 1024 * 1024))
    finally:
        conn.close()


TOOLS = [
    {"name": "pulse_snapshot", "description": "Read current test plan and execution state",
     "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "pulse_interference", "description": "Read current interference warnings",
     "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
]


def dispatch(message):
    method = message.get("method")
    params = message.get("params", {})
    if method == "initialize":
        version = params.get("protocolVersion")
        return {"protocolVersion": version if version in ("2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25") else "2025-06-18",
                "capabilities": {"tools": {}}, "serverInfo": {"name": "ait-pulse", "version": "0.5.0"}}
    if method == "ping":
        return {}
    if method == "tools/list":
        return {"tools": TOOLS}
    if method == "tools/call":
        name = params.get("name")
        if name not in {tool["name"] for tool in TOOLS}:
            raise ValueError("Unknown tool")
        snapshot = read("/api/state")
        if name == "pulse_interference":
            snapshot = [t for t in snapshot["plan"]["tasks"] if t.get("risk") or t.get("warning")]
        return {"content": [{"type": "text", "text": json.dumps(snapshot, ensure_ascii=False)}]}
    raise ValueError("Unsupported method")


for line in sys.stdin:
    try:
        request = json.loads(line)
        if "id" not in request:
            continue
        reply = {"jsonrpc": "2.0", "id": request["id"]}
        try:
            reply["result"] = dispatch(request)
        except (ValueError, KeyError, OSError):
            reply["error"] = {"code": -32000, "message": "Pulse request could not be completed; check center configuration and authorization."}
        print(json.dumps(reply, ensure_ascii=True), flush=True)
    except (ValueError, TypeError):
        continue
