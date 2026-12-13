"""Export public addresses and ABIs from a completed Foundry broadcast."""

import argparse
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = {
    "amm": "AMM",
    "tokenA": "SocialFii42",
    "sf2Faucet": "SF2Faucet",
    "tokenB": "TestTokenB",
    "lp": "LPToken",
    "nft": "TestNFT",
}


def validate_rpc_url(chain_id: int, rpc_url: str) -> None:
    """Accept only a public browser RPC origin without a credential-bearing path."""
    rpc = urlsplit(rpc_url)
    protocols = {"https"} if chain_id == 11155111 else {"http", "https"}
    if (
        rpc.scheme not in protocols
        or not rpc.hostname
        or any((rpc.username, rpc.password, rpc.query, rpc.fragment))
        or rpc.path not in {"", "/"}
    ):
        raise ValueError("The wallet RPC must be a public origin without credentials or a path. Sepolia requires HTTPS.")


def export(chain_id: int, rpc_url: str | None, output: Path) -> None:
    """Validate the confirmed receipt set and atomically replace the browser manifest."""
    code = ROOT / "code"
    broadcast = code / "broadcast" / "DeployTokenZswap.s.sol" / str(chain_id) / "run-latest.json"
    if not broadcast.is_file():
        target = "deploy-sepolia" if chain_id == 11155111 else "deploy-local"
        raise SystemExit(f"No deployment record for chain {chain_id}. Run `make {target}` first.")
    run = json.loads(broadcast.read_text())
    txs = run["transactions"]
    receipts = {receipt["transactionHash"]: receipt for receipt in run["receipts"]}
    if int(run["chain"]) != chain_id or not txs or any(
        receipts.get(tx["hash"], {}).get("status") != "0x1" for tx in txs
    ):
        raise ValueError("The Foundry broadcast for this chain is incomplete or failed.")

    addresses = {}
    for tx in txs:
        if tx["transactionType"] == "CREATE":
            addresses[tx["contractName"]] = tx["contractAddress"]
            # Sepolia reuses SF2, so the AMM constructor is the authoritative source on both chains.
            if tx["contractName"] == "AMM":
                addresses["SocialFii42"] = tx["arguments"][0]
        for child in tx.get("additionalContracts", []):
            addresses[child["contractName"]] = child["address"]

    config = {"chainId": chain_id}
    if rpc_url:
        validate_rpc_url(chain_id, rpc_url)
        config["rpcUrl"] = rpc_url
    for key, name in CONTRACTS.items():
        artifact = code / "out" / f"{name}.sol" / f"{name}.json"
        config[key] = {
            "address": addresses[name],
            "abi": json.loads(artifact.read_text())["abi"],
        }

    output.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", dir=output.parent, delete=False) as handle:
        json.dump(config, handle, separators=(",", ":"))
        handle.write("\n")
        temporary = Path(handle.name)
    temporary.chmod(0o644)
    temporary.replace(output)
    print(f"Frontend deployment written to {output}")


def current_amm(chain_id: int, rpc_url: str | None, output: Path) -> None:
    """Print the configured AMM when the saved chain and wallet RPC match the request."""
    try:
        config = json.loads(output.read_text())
    except (OSError, ValueError):
        return
    if not config.get("sf2Faucet"):
        return
    if config.get("chainId") == chain_id and config.get("rpcUrl") == rpc_url:
        print(config.get("amm", {}).get("address", ""))


def main() -> None:
    """Parse the chain and public wallet RPC settings from the Makefile."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("chain_id", type=int, choices=(31337, 11155111))
    parser.add_argument("--rpc-url")
    parser.add_argument("--output", type=Path, default=ROOT / "frontend/public/deployment.json")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--current-amm", action="store_true")
    mode.add_argument("--validate-rpc", action="store_true")
    args = parser.parse_args()
    if args.current_amm:
        current_amm(args.chain_id, args.rpc_url, args.output)
    elif args.validate_rpc:
        if not args.rpc_url:
            parser.error("--validate-rpc requires --rpc-url")
        validate_rpc_url(args.chain_id, args.rpc_url)
    else:
        export(args.chain_id, args.rpc_url, args.output)


if __name__ == "__main__":
    main()
