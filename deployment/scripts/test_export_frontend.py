"""Exercise the deployment manifest with isolated Foundry records and no RPC."""

import json
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import export_frontend as exporter


class ExportTests(unittest.TestCase):
    """Check that the browser gets matching pool and faucet contracts."""

    def setUp(self) -> None:
        """Create a simulated Sepolia deployment where SF2 already exists."""
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        replacement = patch.object(exporter, "ROOT", root)
        replacement.start()
        self.addCleanup(replacement.stop)
        self.output = root / "deployment.json"
        self.rpc = "https://rpc.example.org"
        self.record = root / "code/broadcast/DeployTokenZswap.s.sol/11155111/run-latest.json"
        self.record.parent.mkdir(parents=True)
        for name in exporter.CONTRACTS.values():
            artifact = root / "code/out" / f"{name}.sol" / f"{name}.json"
            artifact.parent.mkdir(parents=True)
            artifact.write_text(json.dumps({"abi": [name]}))
        transactions = [
            {"transactionType": "CREATE", "contractName": name, "contractAddress": address, "hash": name}
            for name, address in (("AMM", "pool"), ("TestTokenB", "tkb"), ("TestNFT", "nft"), ("SF2Faucet", "faucet"))
        ]
        transactions[0].update(
            arguments=["sf2", "tkb"], additionalContracts=[{"contractName": "LPToken", "address": "lp"}]
        )
        self.run_data = {
            "chain": 11155111,
            "transactions": transactions,
            "receipts": [{"transactionHash": tx["hash"], "status": "0x1"} for tx in transactions],
        }
        self.record.write_text(json.dumps(self.run_data))

    def test_existing_token_and_new_faucet(self) -> None:
        """Use the original SF2 address and the distinct distributor ABI."""
        with redirect_stdout(StringIO()):
            exporter.export(11155111, self.rpc, self.output)
        config = json.loads(self.output.read_text())
        self.assertEqual(config["tokenA"], {"address": "sf2", "abi": ["SocialFii42"]})
        self.assertEqual(config["sf2Faucet"], {"address": "faucet", "abi": ["SF2Faucet"]})
        self.assertEqual(config["lp"]["address"], "lp")
        with redirect_stdout(StringIO()) as result:
            exporter.current_amm(11155111, self.rpc, self.output)
        self.assertEqual(result.getvalue().strip(), "pool")

    def test_legacy_manifest_requires_redeployment(self) -> None:
        """An old TKA deployment cannot be reused by an SF2 frontend."""
        config = {"amm": {"address": "old"}, "chainId": 31337, "rpcUrl": self.rpc}
        self.output.write_text(json.dumps(config))
        with redirect_stdout(StringIO()) as result:
            exporter.current_amm(31337, self.rpc, self.output)
        self.assertEqual(result.getvalue(), "")

    def test_incomplete_broadcast_preserves_manifest(self) -> None:
        """A missing receipt must leave the last confirmed manifest intact."""
        self.output.write_text("unchanged")
        self.run_data["receipts"].pop()
        self.record.write_text(json.dumps(self.run_data))
        with self.assertRaisesRegex(ValueError, "incomplete"):
            exporter.export(11155111, self.rpc, self.output)
        self.assertEqual(self.output.read_text(), "unchanged")

    def test_private_rpc_path_is_rejected(self) -> None:
        """Prevent the browser manifest from including a keyed RPC path."""
        with self.assertRaises(ValueError):
            exporter.export(11155111, self.rpc + "/private", self.output)
        self.assertFalse(self.output.exists())
