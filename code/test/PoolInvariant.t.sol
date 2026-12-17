// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Test} from "forge-std/Test.sol";
import {AMM} from "../src/AMM.sol";
import {SocialFii42} from "../src/SocialFii42.sol";
import {TestTokenB} from "../src/TestTokenB.sol";

/// @dev Restricts random calls to valid trades and LP operations from a funded provider.
contract PoolActions is Test {
    /// @dev The only pool that receives approvals from this actor.
    AMM public immutable pool;
    /// @dev Sticky flag so subsequent trades cannot hide a pricing violation.
    bool public productDecreased;

    /// @dev Seeds the pool at parity, leaving enough assets for the bounded sequence.
    constructor() {
        SocialFii42 sf2 = new SocialFii42();
        TestTokenB tkb = new TestTokenB(1_000_000 ether);
        pool = new AMM(address(sf2), address(tkb));
        sf2.approve(address(pool), type(uint256).max);
        tkb.approve(address(pool), type(uint256).max);
        pool.addLiquidity(10_000 ether, 10_000 ether);
    }

    /// @dev Trades up to 50 tokens in either direction and compares k before and after the swap.
    function swap(uint256 seed, bool sellA) external {
        uint256 amount = bound(seed, 1 ether, 50 ether);
        uint256 beforeProduct = pool.reserveA() * pool.reserveB();
        if (sellA) pool.swapAForB(amount, 0);
        else pool.swapBForA(amount, 0);
        if (pool.reserveA() * pool.reserveB() < beforeProduct) productDecreased = true;
    }

    /// @dev Varies both deposit limits independently to exercise proportional rounding.
    function deposit(uint256 a, uint256 b) external {
        pool.addLiquidityBalanced(bound(a, 1 ether, 50 ether), bound(b, 1 ether, 50 ether), 1);
    }

    /// @dev Keeps enough liquidity for all later actions within the configured depth.
    function withdraw(uint256 seed) external {
        pool.removeLiquidity(bound(seed, 1 ether, 50 ether));
    }
}

contract PoolInvariant is Test {
    /// @dev Only this actor can transact during a generated sequence.
    PoolActions private actor;
    /// @dev Pool created and seeded by the actor.
    AMM private pool;

    /// @dev The invariant runner targets the bounded actions only.
    function setUp() public {
        actor = new PoolActions();
        pool = actor.pool();
        targetContract(address(actor));
    }

    /// @dev Standard transfers must match reserves, shares must be backed, and swaps cannot reduce k.
    function invariantPoolAccounting() public view {
        assertFalse(actor.productDecreased());
        assertEq(pool.tokenA().balanceOf(address(pool)), pool.reserveA());
        assertEq(pool.tokenB().balanceOf(address(pool)), pool.reserveB());
        uint256 shares = pool.lpToken().totalSupply();
        assertEq(pool.lpToken().balanceOf(address(actor)), shares);
        assertGe(pool.reserveA() * pool.reserveB(), shares * shares);
    }
}
