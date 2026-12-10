// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title Faucet-enabled ERC-20 for the B side of the testnet pool.
contract TestTokenB is ERC20 {
    /// @notice Amount minted to a wallet per successful claim.
    uint256 public constant FAUCET_AMOUNT = 1000 ether;
    /// @notice Time a wallet must wait between claims.
    uint256 public constant FAUCET_COOLDOWN = 3 minutes;

    /// @notice Timestamp of each wallet's last successful claim.
    mapping(address => uint256) public lastFaucet;

    /// @notice Creates the test token and issues its initial supply to the deployer.
    /// @param initialSupply Number of token base units to mint at deployment.
    constructor(uint256 initialSupply) ERC20("Test Token B", "TKB") {
        _mint(msg.sender, initialSupply);
    }

    /// @notice Mints test tokens to the caller when its claim cooldown has elapsed.
    function faucet() external {
        require(block.timestamp >= lastFaucet[msg.sender] + FAUCET_COOLDOWN, "Faucet cooldown");

        lastFaucet[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
    }
}
