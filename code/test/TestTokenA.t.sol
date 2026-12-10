// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Test} from "forge-std/Test.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {TestTokenA} from "../src/TestTokenA.sol";

contract TestTokenATest is Test {
    TestTokenA token;

    address alice;
    address bob;

    /// @dev Creates two wallets and assigns the initial supply to the deployer.
    function setUp() public {
        alice = makeAddr("alice");
        bob = makeAddr("bob");
        token = new TestTokenA(1_000_000 ether);
    }

    /// @dev The deployer receives the full initial supply.
    function testInitialSupply() public view {
        uint256 initialSupply = 1_000_000 ether;
        assertEq(token.totalSupply(), initialSupply);
        assertEq(token.balanceOf(address(this)), initialSupply);
    }

    /// @dev A transfer debits the sender and credits the recipient.
    function testTransfer() public {
        uint256 amount = 100 ether;

        assertTrue(token.transfer(alice, amount));

        assertEq(token.balanceOf(alice), amount);
        assertEq(token.balanceOf(address(this)), 1_000_000 ether - amount);
    }

    /// @dev A holder can transfer their full balance to another wallet.
    function testAliceTransfersToBob() public {
        uint256 amount = 250 ether;
        assertTrue(token.transfer(alice, amount));
        vm.prank(alice);
        assertTrue(token.transfer(bob, amount));
        assertEq(token.balanceOf(alice), 0);
        assertEq(token.balanceOf(bob), amount);
    }

    /// @dev An approval records the allowance for the intended spender.
    function testApprove() public {
        uint256 amount = 125 ether;
        vm.prank(alice);
        assertTrue(token.approve(bob, amount));
        assertEq(token.allowance(alice, bob), amount);
    }

    /// @dev An approved spender may transfer tokens within their allowance.
    function testTransferFrom() public {
        uint256 amount = 125 ether;
        assertTrue(token.transfer(alice, amount));
        vm.prank(alice);
        token.approve(bob, amount);
        vm.prank(bob);
        assertTrue(token.transferFrom(alice, bob, amount));
        assertEq(token.balanceOf(alice), 0);
        assertEq(token.balanceOf(bob), amount);
    }

    /// @dev An approved spender cannot transfer more tokens than the allowance.
    function testTransferFromExceedsAllowance() public {
        uint256 amount = 125 ether;
        assertTrue(token.transfer(alice, 280 ether));
        vm.prank(alice);
        assertTrue(token.approve(bob, amount));

        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, bob, amount, 280 ether)
        );
        vm.prank(bob);
        bool transferred = token.transferFrom(alice, bob, 280 ether);
        assertFalse(transferred);
    }

    /// @dev A faucet claim credits the configured amount to the caller.
    function testFaucet() public {
        uint256 faucetAmount = token.FAUCET_AMOUNT();
        vm.warp(1 days);
        vm.prank(alice);
        token.faucet();

        assertEq(token.balanceOf(alice), faucetAmount);
    }

    /// @dev The same wallet cannot claim again within the cooldown.
    function testFaucetCooldown() public {
        vm.warp(1 days);
        vm.startPrank(alice);

        token.faucet();

        vm.expectRevert("Faucet cooldown");
        token.faucet();

        vm.stopPrank();
    }
}
