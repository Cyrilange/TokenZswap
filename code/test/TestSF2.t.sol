// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SocialFii42} from "../src/SocialFii42.sol";
import {SF2Faucet} from "../src/SF2Faucet.sol";

/// @dev Checks the original Tokenizer permissions and the independent distribution budget.
contract TestSF2 is Test {
    /// @dev The test contract owns the original issuance.
    SocialFii42 private token;
    /// @dev Starts with exactly two claims.
    SF2Faucet private faucet;
    /// @dev Separate claimant with no initial SF2.
    address private alice = makeAddr("alice");

    /// @dev Funds the distributor using existing SF2 and no new mints.
    function setUp() public {
        token = new SocialFii42();
        faucet = new SF2Faucet(IERC20(address(token)));
        assertTrue(token.transfer(address(faucet), 2_000 ether));
    }

    /// @dev Only the original Tokenizer owner can issue extra supply.
    function testTokenIdentityAndMintAuthority() public {
        assertEq(token.name(), "SocialFii42");
        assertEq(token.symbol(), "SF2");
        assertEq(token.decimals(), 18);
        assertEq(token.getOwner(), address(this));
        assertEq(token.totalSupply(), 1_000_000 ether);
        assertEq(token.balanceOf(address(this)), 998_000 ether);
        vm.expectRevert("Only the owner can perform this action");
        vm.prank(address(faucet));
        token.mint(alice, 1 ether);
        token.mint(alice, 1 ether);
        assertEq(token.balanceOf(alice), 1 ether);
        assertEq(token.totalSupply(), 1_000_001 ether);
    }

    /// @dev A spender can only move approved, available balances.
    function testDelegatedTransferLimits() public {
        assertTrue(token.approve(alice, 2 ether));
        vm.startPrank(alice);
        assertTrue(token.transferFrom(address(this), alice, 1 ether));
        assertEq(token.allowance(address(this), alice), 1 ether);
        vm.expectRevert("Not enought tokens allowed");
        assertFalse(token.transferFrom(address(this), alice, 2 ether));
        vm.expectRevert("Not enought tokens");
        assertFalse(token.transferFrom(address(this), alice, 1_000_000 ether));
        vm.expectRevert("Not enough balance.");
        assertFalse(token.transfer(address(this), 2 ether));
        vm.stopPrank();
    }

    /// @dev One wallet cannot claim twice early, even if another wallet can claim immediately.
    function testIndependentCooldownAndRefill() public {
        vm.expectEmit(true, false, false, true, address(faucet));
        emit SF2Faucet.Claimed(alice, 1_000 ether);
        vm.prank(alice);
        faucet.faucet();
        assertEq(token.balanceOf(alice), 1_000 ether);
        assertEq(faucet.nextClaim(alice), block.timestamp + 3 minutes);
        faucet.faucet();
        assertEq(token.balanceOf(address(faucet)), 0);
        vm.warp(faucet.nextClaim(alice) - 1);
        vm.expectRevert("Faucet cooldown");
        vm.prank(alice);
        faucet.faucet();
        vm.warp(faucet.nextClaim(alice));
        vm.expectRevert("SF2 faucet empty");
        vm.prank(alice);
        faucet.faucet();
        assertTrue(token.transfer(address(faucet), 1_000 ether));
        vm.prank(alice);
        faucet.faucet();
        assertEq(token.balanceOf(alice), 2_000 ether);
        assertEq(token.totalSupply(), 1_000_000 ether);
    }

    /// @dev An account cannot impersonate the asset contract.
    function testInvalidToken() public {
        vm.expectRevert("Invalid SF2 contract");
        new SF2Faucet(IERC20(alice));
    }
}
