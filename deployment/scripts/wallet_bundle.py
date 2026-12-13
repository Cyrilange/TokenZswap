"""Publish deterministic, public Foundry deployment inputs for a Node-only workstation."""

import argparse
import json
from pathlib import Path

from export_frontend import CONTRACTS, ROOT


def bundle(root: Path) -> str:
    """Collect only contract ABIs and the four creation bytecodes used on Sepolia."""
    contracts = {}
    for key, name in CONTRACTS.items():
        artifact = root / "code/out" / f"{name}.sol" / f"{name}.json"
        data = json.loads(artifact.read_text())
        contracts[key] = {"abi": data["abi"]}
        if key in {"tokenB", "nft", "amm", "sf2Faucet"}:
            bytecode = data["bytecode"]["object"]
            if not bytecode.startswith("0x") or not bytes.fromhex(bytecode[2:]):
                raise ValueError(f"Missing creation bytecode for {name}")
            contracts[key]["bytecode"] = bytecode
    return json.dumps(contracts, sort_keys=True, separators=(",", ":")) + "\n"


def main() -> None:
    """Regenerate the wallet bundle or reject a stale copy in CI."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    output = ROOT / "frontend/sepolia/contracts.json"
    content = bundle(ROOT)
    if args.check:
        if output.read_text() != content:
            raise SystemExit("Sepolia bundle differs from forge build. Run make wallet-bundle.")
    else:
        output.write_text(content)


if __name__ == "__main__":
    main()
