"""Check which public fields are safe to ship to the wallet computer."""

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from wallet_bundle import CONTRACTS, bundle, verification_settings


class BundleTests(unittest.TestCase):
    """Use minimal temporary artifacts, independent of the last Forge build."""

    def test_creation_code_and_abis_only(self) -> None:
        """Only contracts created by MetaMask require deployable bytecode."""
        with TemporaryDirectory() as directory:
            root = Path(directory)
            for name in CONTRACTS.values():
                artifact = root / "code/out" / f"{name}.sol" / f"{name}.json"
                artifact.parent.mkdir(parents=True)
                artifact.write_text(json.dumps({
                    "abi": [name], "bytecode": {"object": "0xabcd"}, "metadata": "unneeded"
                }))
            data = json.loads(bundle(root))
            for key, name in CONTRACTS.items():
                expected = {"abi": [name]}
                if key in {"tokenB", "nft", "amm", "sf2Faucet"}:
                    expected["bytecode"] = "0xabcd"
                self.assertEqual(data[key], expected)
            amm = root / "code/out/AMM.sol/AMM.json"
            amm.write_text('{"abi":[],"bytecode":{"object":"0x"}}')
            with self.assertRaisesRegex(ValueError, "AMM"):
                bundle(root)

    def test_verification_settings(self) -> None:
        """Pin the five new contracts, reject mixed builds and omit existing SF2."""
        with TemporaryDirectory() as directory:
            root = Path(directory)
            for key, name in CONTRACTS.items():
                if key == "tokenA":
                    continue
                artifact = root / "code/out" / f"{name}.sol" / f"{name}.json"
                artifact.parent.mkdir(parents=True)
                source = f"src/{name}.sol"
                metadata = {
                    "compiler": {"version": "0.8.35"},
                    "settings": {"compilationTarget": {source: name}, "evmVersion": "osaka"},
                    "sources": {source: {"keccak256": "hash"}},
                }
                artifact.write_text(json.dumps({"metadata": metadata}))
            data = json.loads(verification_settings(root))
            self.assertEqual(set(data["targets"]), set(CONTRACTS) - {"tokenA"})
            self.assertEqual(data["sources"]["src/LPToken.sol"], "hash")
            self.assertEqual(data["settings"], {"evmVersion": "osaka"})
            artifact.write_text(artifact.read_text().replace("osaka", "paris"))
            with self.assertRaisesRegex(ValueError, "matching compiler"):
                verification_settings(root)
