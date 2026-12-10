// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Test} from "forge-std/Test.sol";
import {AMM} from "../src/AMM.sol";
import {TestTokenA} from "../src/TestTokenA.sol";
import {TestTokenB} from "../src/TestTokenB.sol";

contract TestAMM is Test {
    AMM amm;
    TestTokenA tokenA;
    TestTokenB tokenB;

    function setUp() public {
        uint256 initialSupply = 1_000_000 ether;

        tokenA = new TestTokenA(initialSupply);
        tokenB = new TestTokenB(initialSupply);

        amm = new AMM(address(tokenA), address(tokenB));
    }

    function testTokens() public view {
        assertEq(address(amm.tokenA()), address(tokenA));
        assertEq(address(amm.tokenB()), address(tokenB));
    }

    function testAddLiquidityFirstDeposit() public {
        uint256 amountA = 1_000 ether;
        uint256 amountB = 1_000 ether;

        // Give the AMM permission to take the tokens.
        tokenA.approve(address(amm), amountA);
        tokenB.approve(address(amm), amountB);

        // Add liquidity.
        amm.addLiquidity(amountA, amountB);

        // Check the pool reserves.
        assertEq(amm.reserveA(), amountA);
        assertEq(amm.reserveB(), amountB);

        // 1000 * 1000 = 1,000,000
        // sqrt(1,000,000) = 1000 LP tokens.
        assertEq(amm.lpToken().balanceOf(address(this)), 1_000 ether);

        // Check that the AMM actually received the tokens.
        assertEq(tokenA.balanceOf(address(amm)), amountA);
        assertEq(tokenB.balanceOf(address(amm)), amountB);
    }

    function testAddLiquiditySecondDeposit() public {
        uint256 firstAmountA = 1_000 ether;
        uint256 firstAmountB = 1_000 ether;

        uint256 secondAmountA = 100 ether;
        uint256 secondAmountB = 100 ether;

        address bob = makeAddr("bob");

        // Alice = this test contract.
        tokenA.approve(address(amm), firstAmountA);
        tokenB.approve(address(amm), firstAmountB);

        amm.addLiquidity(firstAmountA, firstAmountB);

        // Give Bob enough tokens for his deposit.
        require(tokenA.transfer(bob, secondAmountA), "Token A transfer failed");

        require(tokenB.transfer(bob, secondAmountB), "Token B transfer failed");

        // Bob approves the AMM.
        vm.startPrank(bob);

        tokenA.approve(address(amm), secondAmountA);
        tokenB.approve(address(amm), secondAmountB);

        // Bob adds liquidity.
        amm.addLiquidity(secondAmountA, secondAmountB);

        vm.stopPrank();

        // Pool should now contain 1100 of each token.
        assertEq(amm.reserveA(), 1_100 ether);
        assertEq(amm.reserveB(), 1_100 ether);

        // Alice owns 1000 LP.
        assertEq(amm.lpToken().balanceOf(address(this)), 1_000 ether);

        // Bob owns 100 LP.
        assertEq(amm.lpToken().balanceOf(bob), 100 ether);

        // Total LP supply should be 1100.
        assertEq(amm.lpToken().totalSupply(), 1_100 ether);
    }

    function testAddLiquidityRevertsWithInvalidRatio() public {
        uint256 firstAmountA = 1_000 ether;
        uint256 firstAmountB = 1_000 ether;

        uint256 secondAmountA = 100 ether;
        uint256 secondAmountB = 50 ether;

        // Initialize the pool.
        tokenA.approve(address(amm), firstAmountA);
        tokenB.approve(address(amm), firstAmountB);

        amm.addLiquidity(firstAmountA, firstAmountB);

        // Give the user enough tokens.
        address bob = makeAddr("bob");

        vm.startPrank(bob);

        tokenA.approve(address(amm), secondAmountA);
        tokenB.approve(address(amm), secondAmountB);

        // 100 TKA / 50 TKB does not match the pool ratio 1:1.
        vm.expectRevert("Invalid token ratio");
        amm.addLiquidity(secondAmountA, secondAmountB);

        vm.stopPrank();
    }

    /// @dev After a swap, a deposit respects both limits and charges only for the shares minted.
    function testFuzzBalancedDepositAfterSwap(bool tokenALimitsDeposit) public {
        tokenA.approve(address(amm), 1_200 ether);
        tokenB.approve(address(amm), 1_100 ether);
        amm.addLiquidity(1_000 ether, 1_000 ether);
        amm.swapAForB(100 ether);

        uint256 reserveA = amm.reserveA();
        uint256 reserveB = amm.reserveB();
        uint256 supply = amm.lpToken().totalSupply();
        uint256 maxA = tokenALimitsDeposit ? 10 ether : 100 ether;
        uint256 maxB = tokenALimitsDeposit ? 100 ether : 10 ether;
        uint256 expectedShares = tokenALimitsDeposit ? maxA * supply / reserveA : maxB * supply / reserveB;
        uint256 balanceA = tokenA.balanceOf(address(this));
        uint256 balanceB = tokenB.balanceOf(address(this));

        (uint256 usedA, uint256 usedB, uint256 minted) = amm.addLiquidityBalanced(maxA, maxB, expectedShares);
        assertEq(minted, expectedShares);
        assertEq(usedA, (minted * reserveA + supply - 1) / supply);
        assertEq(usedB, (minted * reserveB + supply - 1) / supply);
        assertLe(usedA, maxA);
        assertLe(usedB, maxB);
        assertEq(tokenA.balanceOf(address(this)), balanceA - usedA);
        assertEq(tokenB.balanceOf(address(this)), balanceB - usedB);
        assertEq(amm.reserveA(), reserveA + usedA);
        assertEq(amm.reserveB(), reserveB + usedB);
        assertEq(amm.lpToken().totalSupply(), supply + minted);
    }

    /// @dev A minimum share constraint also applies when the pool has no liquidity yet.
    function testBalancedDepositChecksMinimumOnFirstDeposit() public {
        tokenA.approve(address(amm), 1_000 ether);
        tokenB.approve(address(amm), 1_000 ether);
        vm.expectRevert(abi.encodeWithSelector(AMM.MinimumLiquidityNotMet.selector, 1_000 ether, 1_001 ether));
        amm.addLiquidityBalanced(1_000 ether, 1_000 ether, 1_001 ether);
        assertEq(amm.lpToken().totalSupply(), 0);

        (uint256 amountA, uint256 amountB, uint256 minted) =
            amm.addLiquidityBalanced(1_000 ether, 1_000 ether, 1_000 ether);
        assertEq(amountA, 1_000 ether);
        assertEq(amountB, 1_000 ether);
        assertEq(minted, 1_000 ether);
    }

    /// @dev The last LP holder can fully redeem both reserves, including fees.
    function testRemoveAllLiquidityAfterSwap() public {
        tokenA.approve(address(amm), 1_100 ether);
        tokenB.approve(address(amm), 1_000 ether);
        amm.addLiquidity(1_000 ether, 1_000 ether);
        amm.swapAForB(100 ether);
        amm.removeLiquidity(amm.lpToken().balanceOf(address(this)));
        assertEq(amm.reserveA(), 0);
        assertEq(amm.reserveB(), 0);
        assertEq(amm.lpToken().totalSupply(), 0);
        assertEq(tokenA.balanceOf(address(amm)), 0);
        assertEq(tokenB.balanceOf(address(amm)), 0);
    }

    function testRemoveLiquidity() public {
        uint256 amountA = 1_000 ether;
        uint256 amountB = 1_000 ether;

        // Add the initial liquidity.
        tokenA.approve(address(amm), amountA);
        tokenB.approve(address(amm), amountB);

        amm.addLiquidity(amountA, amountB);

        // Alice owns 1000 LP tokens.
        assertEq(amm.lpToken().balanceOf(address(this)), 1_000 ether);

        // Remove half of the liquidity.
        uint256 liquidityToRemove = 500 ether;

        uint256 balanceABefore = tokenA.balanceOf(address(this));
        uint256 balanceBBefore = tokenB.balanceOf(address(this));

        amm.removeLiquidity(liquidityToRemove);

        // Alice should receive half of each reserve.
        assertEq(tokenA.balanceOf(address(this)), balanceABefore + 500 ether);

        assertEq(tokenB.balanceOf(address(this)), balanceBBefore + 500 ether);

        // Alice should now have 500 LP tokens remaining.
        assertEq(amm.lpToken().balanceOf(address(this)), 500 ether);

        // The pool should contain the remaining liquidity.
        assertEq(amm.reserveA(), 500 ether);
        assertEq(amm.reserveB(), 500 ether);

        // Total LP supply should also be 500.
        assertEq(amm.lpToken().totalSupply(), 500 ether);
    }

    function testSwapAForB() public {
        address bob = makeAddr("bob");

        // Create a pool: 1000 TKA / 1000 TKB
        uint256 amountA = 1_000 ether;
        uint256 amountB = 1_000 ether;

        // Bob will swap 100 TKA.
        uint256 amountToSwap = 100 ether;

        // Add the initial liquidity.
        tokenA.approve(address(amm), amountA);
        tokenB.approve(address(amm), amountB);

        amm.addLiquidity(amountA, amountB);

        // Give TKA to Bob.
        require(tokenA.transfer(bob, amountToSwap), "Token A transfer failed");

        // Bob approves the AMM.
        vm.startPrank(bob);

        tokenA.approve(address(amm), amountToSwap);

        // Bob swaps 100 TKA for TKB.
        uint256 amountBReceived = amm.swapAForB(amountToSwap);

        vm.stopPrank();

        // Check how many TKB Bob received.
        assertEq(tokenB.balanceOf(bob), amountBReceived);

        // Check the pool reserves.
        assertEq(amm.reserveA(), 1_100 ether);

        assertEq(amm.reserveB(), 1_000 ether - amountBReceived);
    }

    function testSwapBForA() public {
        address bob = makeAddr("bob");

        // Create a pool: 1000 TKA / 1000 TKB
        uint256 amountA = 1_000 ether;
        uint256 amountB = 1_000 ether;

        // Bob will swap 100 TKB.
        uint256 amountToSwap = 100 ether;

        // Add the initial liquidity.
        tokenA.approve(address(amm), amountA);
        tokenB.approve(address(amm), amountB);

        amm.addLiquidity(amountA, amountB);

        // Give TKB to Bob.
        require(tokenB.transfer(bob, amountToSwap), "Token B transfer failed");

        // Bob approves the AMM.
        vm.startPrank(bob);

        tokenB.approve(address(amm), amountToSwap);

        // Bob swaps 100 TKB for TKA.
        uint256 amountAReceived = amm.swapBForA(amountToSwap);

        vm.stopPrank();

        // Check how many TKA Bob received.
        assertEq(tokenA.balanceOf(bob), amountAReceived);

        // Check the pool reserves.
        assertEq(amm.reserveB(), 1_100 ether);
        assertEq(amm.reserveA(), 1_000 ether - amountAReceived);
    }

    function testSwapAForBAppliesFee() public {
        address bob = makeAddr("bob");

        uint256 amountA = 1_000 ether;
        uint256 amountB = 1_000 ether;
        uint256 amountToSwap = 100 ether;

        // Add initial liquidity.
        tokenA.approve(address(amm), amountA);
        tokenB.approve(address(amm), amountB);

        amm.addLiquidity(amountA, amountB);

        // Give TKA to Bob.
        require(tokenA.transfer(bob, amountToSwap), "Token A transfer failed");

        // Calculate the expected output using the 3% fee.
        uint256 amountAInWithFee = amountToSwap * (100 - 3) / 100;

        uint256 expectedAmountBOut = (amountAInWithFee * amountB) / (amountA + amountAInWithFee);

        vm.startPrank(bob);

        tokenA.approve(address(amm), amountToSwap);

        uint256 actualAmountBOut = amm.swapAForB(amountToSwap);

        vm.stopPrank();

        // The actual result must match the formula including the 3% fee.
        assertEq(actualAmountBOut, expectedAmountBOut);
    }
}
