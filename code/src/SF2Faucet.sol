// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title Distributes pre-funded Tokenizer tokens without any minting privileges.
contract SF2Faucet {
    using SafeERC20 for IERC20;

    /// @notice Existing SF2 token distributed by the faucet.
    IERC20 public immutable token;
    /// @notice Each successful claim transfers 1,000 SF2 with 18 decimals.
    uint256 public constant CLAIM_AMOUNT = 1_000 ether;
    /// @notice Earliest next claim time in Unix seconds for each wallet.
    mapping(address => uint256) public nextClaim;

    /// @notice Records the recipient of a fixed-size distribution.
    event Claimed(address indexed recipient, uint256 amount);

    /// @notice Binds the faucet permanently to the supplied SF2 contract.
    constructor(IERC20 sf2) {
        require(address(sf2).code.length > 0, "Invalid SF2 contract");
        token = sf2;
    }

    /// @notice Sends SF2 to the caller once every three minutes while inventory lasts.
    /// @dev The timestamp change rolls back if the transfer fails. Anyone can replenish the stock.
    function faucet() external {
        require(block.timestamp >= nextClaim[msg.sender], "Faucet cooldown");
        require(token.balanceOf(address(this)) >= CLAIM_AMOUNT, "SF2 faucet empty");
        nextClaim[msg.sender] = block.timestamp + 3 minutes;
        token.safeTransfer(msg.sender, CLAIM_AMOUNT);
        emit Claimed(msg.sender, CLAIM_AMOUNT);
    }
}
