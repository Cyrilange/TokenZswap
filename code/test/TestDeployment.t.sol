// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Test} from "forge-std/Test.sol";
import {DeployTokenZswap} from "../script/DeployTokenZswap.s.sol";
import {AMM} from "../src/AMM.sol";
import {TestNFT} from "../src/TestNFT.sol";
import {TestTokenA} from "../src/TestTokenA.sol";
import {TestTokenB} from "../src/TestTokenB.sol";

contract TestDeployment is Test {
    /// @dev The deployment produces a seeded pool, claimable tokens, and a live marketplace listing.
    function testDemoDeployment() public {
        vm.chainId(31337);
        vm.warp(3 minutes);
        DeployTokenZswap deployment = new DeployTokenZswap();
        (AMM amm, TestNFT nft) = deployment.run();
        assertEq(amm.reserveA(), 10_000 ether);
        assertEq(amm.reserveB(), 10_000 ether);
        assertEq(amm.lpToken().balanceOf(nft.owner()), 10_000 ether);
        assertEq(nft.ownerOf(0), address(amm));
        assertEq(amm.nextListingId(), 1);
        (address seller, address collection, uint256 tokenId, uint256 price, address payment, bool active) =
            amm.listings(0);
        assertEq(seller, nft.owner());
        assertEq(collection, address(nft));
        assertEq(tokenId, 0);
        assertEq(price, 25 ether);
        assertEq(payment, address(amm.tokenB()));
        assertTrue(active);

        address evaluator = makeAddr("evaluator");
        vm.startPrank(evaluator);
        TestTokenA(address(amm.tokenA())).faucet();
        TestTokenB(address(amm.tokenB())).faucet();
        vm.stopPrank();
        assertEq(amm.tokenA().balanceOf(evaluator), 1_000 ether);
        assertEq(amm.tokenB().balanceOf(evaluator), 1_000 ether);
    }

    /// @dev Prevents accidental deployment of faucet-enabled demo contracts on an unsupported network.
    function testDeploymentRejectsMainnet() public {
        vm.chainId(1);
        DeployTokenZswap deployment = new DeployTokenZswap();
        vm.expectRevert(abi.encodeWithSelector(DeployTokenZswap.UnsupportedChain.selector, 1));
        deployment.run();
    }
}
