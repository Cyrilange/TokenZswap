// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {AMM} from "../src/AMM.sol";
import {TestNFT} from "../src/TestNFT.sol";
import {TestTokenA} from "../src/TestTokenA.sol";
import {TestTokenB} from "../src/TestTokenB.sol";

/// @title Deploys and seeds TokenZswap on Anvil or Ethereum Sepolia.
contract DeployTokenZswap is Script {
    /// @dev Starting supply of each ERC-20 issued to the deploying wallet.
    uint256 private constant INITIAL_SUPPLY = 1_000_000 ether;
    /// @dev Starting reserves produce a 1:1 spot price before the swap fee.
    uint256 private constant INITIAL_RESERVE = 10_000 ether;
    /// @dev Fixed Token B price of the first NFT listing.
    uint256 private constant DEMO_PRICE = 25 ether;
    /// @dev Self-contained ERC-721 metadata for the demo listing.
    string private constant DEMO_NFT_URI =
        "data:application/json;utf8,{\"name\":\"TokenZswap Demo NFT\",\"description\":\"Sepolia marketplace demo\"}";

    error UnsupportedChain(uint256 chainId);

    /// @notice Deploys the test assets and pool, seeds liquidity, and escrows the demo NFT.
    /// @return amm Seeded AMM, which also exposes the LP token address.
    /// @return nft Demo ERC-721 collection.
    function run() external returns (AMM amm, TestNFT nft) {
        if (block.chainid != 31337 && block.chainid != 11155111) revert UnsupportedChain(block.chainid);

        vm.startBroadcast();
        TestTokenA tokenA = new TestTokenA(INITIAL_SUPPLY);
        TestTokenB tokenB = new TestTokenB(INITIAL_SUPPLY);
        nft = new TestNFT();
        amm = new AMM(address(tokenA), address(tokenB));
        require(tokenA.approve(address(amm), INITIAL_RESERVE), "Token A approval failed");
        require(tokenB.approve(address(amm), INITIAL_RESERVE), "Token B approval failed");
        amm.addLiquidity(INITIAL_RESERVE, INITIAL_RESERVE);

        nft.safeMint(nft.owner(), DEMO_NFT_URI);
        nft.approve(address(amm), 0);
        uint256 listingId = amm.listNFT(address(nft), 0, address(tokenB), DEMO_PRICE);
        vm.stopBroadcast();

        console2.log("Chain ID", block.chainid);
        console2.log("AMM", address(amm));
        console2.log("Token A", address(tokenA));
        console2.log("Token B", address(tokenB));
        console2.log("LP token", address(amm.lpToken()));
        console2.log("Demo NFT", address(nft));
        console2.log("Demo listing ID", listingId);
    }
}
