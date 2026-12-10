// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title Transferable share of the TokenZswap liquidity pool.
contract LPToken is ERC20 {
    /// @notice The only contract authorized to issue or redeem pool shares.
    address public immutable AMM;

    /// @notice Creates the LP token for a specific pool.
    /// @param _amm Address of the pool that controls the supply.
    constructor(address _amm) ERC20("TokenZswap LP Token", "TZLP") {
        require(_amm != address(0), "Invalid AMM address");
        AMM = _amm;
    }

    /// @notice Issues pool shares after a successful deposit. Only the AMM can call this function.
    /// @param to Provider receiving the pool shares.
    /// @param amount Number of LP base units to mint.
    function mint(address to, uint256 amount) external {
        require(msg.sender == AMM, "Only AMM");
        _mint(to, amount);
    }

    /// @notice Redeems pool shares during a withdrawal. Only the AMM can call this function.
    /// @param from Provider whose LP shares are redeemed.
    /// @param amount Number of LP base units to burn.
    function burn(address from, uint256 amount) external {
        require(msg.sender == AMM, "Only AMM");
        _burn(from, amount);
    }
}
