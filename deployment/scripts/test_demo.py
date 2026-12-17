"""Verify the Sepolia demo without Docker, RPC access or a wallet."""

import json
import unittest
from io import BytesIO
from unittest.mock import patch

import check_demo


class DemoTests(unittest.TestCase):
    """Exercise the packaged deployment and the HTTP startup checks."""

    def test_manifest(self) -> None:
        """Accept the packaged pool and reject another chain or AMM."""
        raw = check_demo.MANIFEST.read_bytes()
        check_demo.check_manifest(raw)
        for override in ({"chainId": 31337}, {"amm": {"address": "0x0"}}):
            with self.subTest(override=override), self.assertRaises(ValueError):
                check_demo.check_manifest(json.dumps(json.loads(raw) | override).encode())

    def test_swap_abi(self) -> None:
        """Reject legacy single-argument swaps even if the AMM address is right."""
        for direction in ("swapAForB", "swapBForA"):
            data = json.loads(check_demo.MANIFEST.read_bytes())
            method = next(item for item in data["amm"]["abi"] if item.get("name") == direction)
            method["inputs"].pop()
            with self.subTest(direction=direction), self.assertRaisesRegex(ValueError, direction):
                check_demo.check_manifest(json.dumps(data).encode())

    def test_startup(self) -> None:
        """Retry a connection reset while Docker starts Nginx and check both routes."""
        with patch.object(check_demo, "build_opener") as client, patch("time.sleep") as sleep:
            request = client.return_value.open
            request.side_effect = [
                ConnectionResetError(),
                BytesIO(b"demo"),
                BytesIO(b"<title>TokenZswap</title>"),
            ]
            with patch("builtins.print") as announce:
                check_demo.wait_for_demo(8080, b"demo", 18080)
            self.assertEqual(request.call_args.args[0], "http://127.0.0.1:8080/")
            sleep.assert_called_once_with(1)
            self.assertIn("127.0.0.1:18080", announce.call_args.args[0])

    def test_stale_manifest(self) -> None:
        """Fail immediately if the server still serves another deployment."""
        with patch.object(check_demo, "build_opener") as client:
            client.return_value.open.return_value = BytesIO(b"local")
            with self.assertRaisesRegex(ValueError, "served deployment"):
                check_demo.wait_for_demo(8080, b"demo")
