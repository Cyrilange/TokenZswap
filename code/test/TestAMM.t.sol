// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Test} from "forge-std/Test.sol";
import {AMM} from "../src/AMM.sol";
import {SocialFii42} from "../src/SocialFii42.sol";
import {TestTokenB} from "../src/TestTokenB.sol";

contract TestAMM is Test {
    AMM amm;
    SocialFii42 tokenA;
    TestTokenB tokenB;

    /// @dev Deploys the original Tokenizer and a separate TKB instance.
    function setUp() public {
        uint256 initialSupply = 1_000_000 ether;

        tokenA = new SocialFii42();
        tokenB = new TestTokenB(initialSupply);

        amm = new AMM(address(tokenA), address(tokenB));
    }

    /// @dev Confirms the economic pair is bound in the correct order.
    function testTokens() public view {
        assertEq(address(amm.tokenA()), address(tokenA));
        assertEq(address(amm.tokenB()), address(tokenB));
    }

    /// @dev Verifies the first deposit and geometric mean share issuance.
    function testAddLiquidityFirstDeposit() public {
        uint256 amountA = 1_000 ether;
        uint256 amountB = 1_000 ether;

        // Give the AMM permission to take the tokens.
        tokenA.approve(address(amm), amountA);
        tokenB.approve(address(amm), amountB);

        vm.expectEmit(true, false, false, true, address(amm));
        emit AMM.LiquidityAdded(address(this), amountA, amountB, 1_000 ether);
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

    /// @dev A second provider receives proportional shares.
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

    /// @dev A mismatched exact deposit cannot dilute other providers.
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

        // 100 SF2 / 50 TKB does not match the pool ratio 1:1.
        vm.expectRevert("Invalid token ratio");
        amm.addLiquidity(secondAmountA, secondAmountB);

        vm.stopPrank();
    }

    /// @dev After a swap, a deposit respects both limits and charges only for the shares minted.
    function testFuzzBalancedDepositAfterSwap(bool tokenALimitsDeposit) public {
        tokenA.approve(address(amm), 1_200 ether);
        tokenB.approve(address(amm), 1_100 ether);
        amm.addLiquidity(1_000 ether, 1_000 ether);
        amm.swapAForB(100 ether, 0);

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
        amm.swapAForB(100 ether, 0);
        amm.removeLiquidity(amm.lpToken().balanceOf(address(this)));
        assertEq(amm.reserveA(), 0);
        assertEq(amm.reserveB(), 0);
        assertEq(amm.lpToken().totalSupply(), 0);
        assertEq(tokenA.balanceOf(address(amm)), 0);
        assertEq(tokenB.balanceOf(address(amm)), 0);
    }

    /// @dev Burning half the shares releases half of both reserves.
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

        vm.expectEmit(true, false, false, true, address(amm));
        emit AMM.LiquidityRemoved(address(this), 500 ether, 500 ether, liquidityToRemove);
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

    /// @dev Checks the reserve changes and the amount received in TKB.
    function testSwapAForB() public {
        address bob = makeAddr("bob");

        // Create a pool: 1000 SF2 / 1000 TKB
        uint256 amountA = 1_000 ether;
        uint256 amountB = 1_000 ether;

        // Bob will swap 100 SF2.
        uint256 amountToSwap = 100 ether;

        // Add the initial liquidity.
        tokenA.approve(address(amm), amountA);
        tokenB.approve(address(amm), amountB);

        amm.addLiquidity(amountA, amountB);

        // Give SF2 to Bob.
        require(tokenA.transfer(bob, amountToSwap), "Token A transfer failed");

        // Bob approves the AMM.
        vm.startPrank(bob);

        tokenA.approve(address(amm), amountToSwap);

        // Bob swaps 100 SF2 for TKB.
        uint256 amountBReceived = amm.swapAForB(amountToSwap, 0);

        vm.stopPrank();

        // Check how many TKB Bob received.
        assertEq(tokenB.balanceOf(bob), amountBReceived);

        // Check the pool reserves.
        assertEq(amm.reserveA(), 1_100 ether);

        assertEq(amm.reserveB(), 1_000 ether - amountBReceived);
    }

    /// @dev Checks the reserve changes and the amount received in SF2.
    function testSwapBForA() public {
        address bob = makeAddr("bob");

        // Create a pool: 1000 SF2 / 1000 TKB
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

        // Bob swaps 100 TKB for SF2.
        uint256 amountAReceived = amm.swapBForA(amountToSwap, 0);

        vm.stopPrank();

        // Check how many SF2 Bob received.
        assertEq(tokenA.balanceOf(bob), amountAReceived);

        // Check the pool reserves.
        assertEq(amm.reserveB(), 1_100 ether);
        assertEq(amm.reserveA(), 1_000 ether - amountAReceived);
    }

    /// @dev Rejects a swap below the caller's minimum and leaves balances and reserves unchanged.
    function testSwapAForBEnforcesMinimumOutput() public {
        tokenA.approve(address(amm), 1_000 ether);
        tokenB.approve(address(amm), 1_000 ether);
        amm.addLiquidity(1_000 ether, 1_000 ether);
        tokenA.approve(address(amm), 100 ether);
        uint256 beforeA = tokenA.balanceOf(address(this));
        uint256 beforeB = tokenB.balanceOf(address(this));
        vm.expectRevert(
            abi.encodeWithSelector(AMM.InsufficientOutputAmount.selector, 88.422971741112123974 ether, 90 ether)
        );
        amm.swapAForB(100 ether, 90 ether);
        assertEq(tokenA.balanceOf(address(this)), beforeA);
        assertEq(tokenB.balanceOf(address(this)), beforeB);
        assertEq(amm.reserveA(), 1_000 ether);
        assertEq(amm.reserveB(), 1_000 ether);
        amm.swapAForB(100 ether, 88 ether);
    }

    /// @dev Enforces minimum output symmetrically for Token B to Token A swaps.
    function testSwapBForAEnforcesMinimumOutput() public {
        tokenA.approve(address(amm), 1_000 ether);
        tokenB.approve(address(amm), 1_000 ether);
        amm.addLiquidity(1_000 ether, 1_000 ether);
        tokenB.approve(address(amm), 100 ether);
        vm.expectRevert(
            abi.encodeWithSelector(AMM.InsufficientOutputAmount.selector, 88.422971741112123974 ether, 90 ether)
        );
        amm.swapBForA(100 ether, 90 ether);
    }

    /// @dev Checks that only the effective input contributes to the quote.
    function testSwapAForBAppliesFee() public {
        address bob = makeAddr("bob");

        uint256 amountA = 1_000 ether;
        uint256 amountB = 1_000 ether;
        uint256 amountToSwap = 100 ether;

        // Add initial liquidity.
        tokenA.approve(address(amm), amountA);
        tokenB.approve(address(amm), amountB);

        amm.addLiquidity(amountA, amountB);

        // Give SF2 to Bob.
        require(tokenA.transfer(bob, amountToSwap), "Token A transfer failed");

        // Calculate the expected output using the 3% fee.
        uint256 amountAInWithFee = amountToSwap * (100 - 3) / 100;

        uint256 expectedAmountBOut = (amountAInWithFee * amountB) / (amountA + amountAInWithFee);

        vm.startPrank(bob);

        tokenA.approve(address(amm), amountToSwap);

        uint256 actualAmountBOut = amm.swapAForB(amountToSwap, 0);

        vm.stopPrank();

        // The actual result must match the formula including the 3% fee.
        assertEq(actualAmountBOut, expectedAmountBOut);
    }

    /// @dev A pair needs two distinct deployed assets.
    function testInvalidPairs() public {
        vm.expectRevert("Invalid token A");
        new AMM(address(0), address(tokenB));
        vm.expectRevert("Invalid token B");
        new AMM(address(tokenA), address(0));
        vm.expectRevert("Tokens must be different");
        new AMM(address(tokenA), address(tokenA));
    }

    /// @dev Invalid orders must fail before any tokens are pulled.
    function testEmptyAndZeroOrders() public {
        vm.expectRevert("Amount A must be greater than zero");
        amm.addLiquidity(0, 1);
        vm.expectRevert("Amount B must be greater than zero");
        amm.addLiquidity(1, 0);
        vm.expectRevert("Insufficient liquidity");
        amm.addLiquidityBalanced(1, 0, 0);
        vm.expectRevert("Liquidity must be greater than zero");
        amm.removeLiquidity(0);
        vm.expectRevert("Insufficient liquidity");
        amm.removeLiquidity(1);
        vm.expectRevert("Input amount must be greater than zero");
        amm.swapAForB(0, 0);
        vm.expectRevert("Insufficient liquidity");
        amm.swapBForA(1 ether, 0);
    }

    /// @dev Neither zero-output swaps nor dust redemptions should consume balances.
    function testDustRounding() public {
        tokenA.approve(address(amm), 101 ether);
        tokenB.approve(address(amm), 102 ether);
        amm.addLiquidity(100 ether, 100 ether);
        vm.expectRevert("Insufficient output amount");
        amm.swapAForB(1, 0);
        amm.swapAForB(1 ether, 0);
        vm.expectRevert("Insufficient Token B amount");
        amm.removeLiquidity(1);
        amm.swapBForA(1 ether, 0);
        assertGt(amm.reserveB(), 100 ether);
        amm.swapBForA(0.1 ether, 0);
        vm.expectRevert("Insufficient Token A amount");
        amm.removeLiquidity(1);
        assertEq(amm.lpToken().totalSupply(), 100 ether);
    }

    /// @dev A missing SF2 allowance cannot corrupt the pool, and direct donations do not mint LP shares.
    function testMissingApprovalAndDonation() public {
        tokenA.approve(address(amm), 1 ether);
        tokenB.approve(address(amm), 1 ether);
        amm.addLiquidity(1 ether, 1 ether);
        vm.expectRevert("Not enought tokens allowed");
        amm.swapAForB(0.1 ether, 0);
        assertTrue(tokenA.transfer(address(amm), 2 ether));
        assertEq(amm.reserveA(), 1 ether);
        assertEq(amm.lpToken().totalSupply(), 1 ether);
        amm.removeLiquidity(1 ether);
        assertEq(tokenA.balanceOf(address(amm)), 2 ether);
        assertEq(amm.reserveA(), 0);
    }

    /// @dev Check the two floors in the reverse direction with arbitrary base-unit inputs.
    function testFuzzReversePrice(uint256 seed) public {
        uint256 amount = bound(seed, 10, 500 ether);
        tokenA.approve(address(amm), 1_000 ether);
        tokenB.approve(address(amm), 2_000 ether + amount);
        amm.addLiquidity(1_000 ether, 2_000 ether);
        uint256 effective = amount * 97 / 100;
        uint256 expected = effective * 1_000 ether / (2_000 ether + effective);
        vm.expectEmit(true, true, true, true, address(amm));
        emit AMM.Swap(address(this), address(tokenB), address(tokenA), amount, expected);
        assertEq(amm.swapBForA(amount, 0), expected);
        assertEq(amm.reserveB(), 2_000 ether + amount);
    }
}
