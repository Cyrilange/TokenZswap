"""Check the school demo configuration without requesting a wallet or RPC."""

import json
import sys
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener

MANIFEST = Path(__file__).resolve().parents[1] / "sepolia" / "deployment.json"
AMM = "0x88e06FD4e32Dc1e6658C3ac5f0d65aDfA3502DBb"


def check_manifest(raw: bytes) -> None:
    """Reject another network or pool before Compose starts the frontend."""
    data = json.loads(raw)
    if data.get("chainId") != 11155111 or data.get("amm", {}).get("address") != AMM:
        raise ValueError("Expected the school demo AMM on Ethereum Sepolia")
    for direction in ("swapAForB", "swapBForA"):
        signatures = [
            [argument["type"] for argument in entry["inputs"]]
            for entry in data["amm"].get("abi", [])
            if entry.get("type") == "function" and entry.get("name") == direction
        ]
        if signatures != [["uint256", "uint256"]]:
            raise ValueError(f"Expected a protected {direction} signature")


def wait_for_demo(port: int, expected: bytes, public_port: int | None = None) -> None:
    """Probe Nginx on its internal port and advertise the host port only after validation."""
    url = f"http://127.0.0.1:{port}"
    client = build_opener(ProxyHandler({}))
    for _ in range(20):
        try:
            with client.open(url + "/deployment.json", timeout=2) as response:
                if response.read() != expected:
                    raise ValueError("The served deployment differs from the demo file")
            with client.open(url + "/", timeout=2) as page:
                if b"<title>TokenZswap</title>" not in page.read():
                    raise ValueError("Unexpected frontend page")
            browser_url = f"http://127.0.0.1:{public_port or port}"
            print(f"Open {browser_url} and connect your test wallet to Ethereum Sepolia (11155111).")
            return
        except (URLError, TimeoutError, ConnectionError):
            time.sleep(1)
    raise SystemExit("The demo did not start. Check the frontend container logs.")


if __name__ == "__main__":
    manifest = MANIFEST.read_bytes()
    check_manifest(manifest)
    if len(sys.argv) > 1:
        wait_for_demo(int(sys.argv[1]), manifest, int(sys.argv[2]) if len(sys.argv) > 2 else None)
