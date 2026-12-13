// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Test} from "forge-std/Test.sol";
import {DeployTokenZswap} from "../script/DeployTokenZswap.s.sol";
import {AMM} from "../src/AMM.sol";
import {TestNFT} from "../src/TestNFT.sol";
import {SF2Faucet} from "../src/SF2Faucet.sol";
import {SocialFii42} from "../src/SocialFii42.sol";
import {TestTokenB} from "../src/TestTokenB.sol";

contract TestDeployment is Test {
    /// @dev The deployment produces a seeded pool, claimable tokens, and a live marketplace listing.
    function testDemoDeployment() public {
        vm.chainId(31337);
        vm.warp(3 minutes);
        DeployTokenZswap deployment = new DeployTokenZswap();
        (AMM amm, TestNFT nft, SF2Faucet faucet) = deployment.run();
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

        assertEq(SocialFii42(address(amm.tokenA())).symbol(), "SF2");
        assertEq(address(faucet.token()), address(amm.tokenA()));
        assertEq(amm.tokenA().balanceOf(address(faucet)), 100_000 ether);
        address evaluator = makeAddr("evaluator");
        vm.startPrank(evaluator);
        faucet.faucet();
        TestTokenB(address(amm.tokenB())).faucet();
        vm.stopPrank();
        assertEq(amm.tokenA().balanceOf(evaluator), 1_000 ether);
        assertEq(amm.tokenB().balanceOf(evaluator), 1_000 ether);
    }

    /// @dev Simulates a pre-existing funded Tokenizer deployment entirely inside Forge.
    function testSepoliaReusesExistingSF2() public {
        vm.chainId(11155111);
        address original = 0x88198937B1eC5338dAae2dFDb30E5B45Bd525c82;
        SocialFii42 fixture = new SocialFii42();
        assertTrue(fixture.transfer(DEFAULT_SENDER, 110_000 ether));
        vm.etch(original, address(fixture).code);
        vm.copyStorage(address(fixture), original);
        (AMM amm,, SF2Faucet faucet) = new DeployTokenZswap().run();
        assertEq(address(amm.tokenA()), original);
        assertEq(amm.tokenA().balanceOf(address(faucet)), 100_000 ether);
        assertEq(amm.tokenA().balanceOf(address(amm)), 10_000 ether);
        assertEq(amm.tokenA().totalSupply(), 1_000_000 ether);
    }

    /// @dev Reject a different token at the expected address before creating the pool.
    function testWrongSepoliaAsset() public {
        vm.chainId(11155111);
        TestTokenB wrong = new TestTokenB(1 ether);
        address original = 0x88198937B1eC5338dAae2dFDb30E5B45Bd525c82;
        vm.etch(original, address(wrong).code);
        vm.copyStorage(address(wrong), original);
        DeployTokenZswap deployment = new DeployTokenZswap();
        vm.expectRevert("Unexpected SF2 token");
        deployment.run();
    }

    /// @dev Prevents accidental deployment of faucet-enabled demo contracts on an unsupported network.
    function testDeploymentRejectsMainnet() public {
        vm.chainId(1);
        DeployTokenZswap deployment = new DeployTokenZswap();
        vm.expectRevert(abi.encodeWithSelector(DeployTokenZswap.UnsupportedChain.selector, 1));
        deployment.run();
    }
}
