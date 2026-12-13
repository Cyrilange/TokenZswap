// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @title SocialFii42 (SF2) from Cyrilange/Tokenizer, revision 1ca0411.
/// @dev Original executable code. Only comments and formatting have changed.
contract SocialFii42 {
    /// @notice Balances in base units, indexed by holder.
    mapping(address => uint256) private balances;

    /// @notice Remaining spending rights by holder and spender.
    mapping(address => mapping(address => uint256)) private allowances;

    /// @notice Issued SF2, including owner mints.
    uint256 public totalSupply;

    /// @notice Only account allowed to mint more SF2.
    address public owner;

    /// @notice Display name used by wallets.
    string public name = "SocialFii42";

    /// @notice Ticker used in the pool.
    string public symbol = "SF2";

    /// @notice Decimal places used for display.
    uint8 public decimals = 18;

    /// @notice Issues the initial million SF2 to the deployer and makes it the owner.
    constructor() {
        owner = msg.sender;
        uint256 initialSupply = 1_000_000 * 10 ** 18;
        balances[msg.sender] = initialSupply;
        totalSupply = initialSupply;
        emit Transfer(address(0), msg.sender, initialSupply);
    }

    /// @notice Issues amount base units to recipient. Reverts unless called by the owner.
    function mint(address recipient, uint256 amount) public {
        require(msg.sender == owner, "Only the owner can perform this action");
        balances[recipient] += amount;
        totalSupply += amount;
        emit Transfer(address(0), recipient, amount);
    }

    /// @notice Moves amount base units to recipient and returns true or reverts on insufficient funds.
    function transfer(address recipient, uint256 amount) public returns (bool) {
        require(amount <= balances[msg.sender], "Not enough balance.");
        balances[msg.sender] -= amount;
        balances[recipient] += amount;
        emit Transfer(msg.sender, recipient, amount);
        return true;
    }

    /// @notice Returns the SF2 balance of acc in base units.
    function balanceOf(address acc) public view returns (uint256) {
        return balances[acc];
    }

    /// @notice Records transfers and new issuance from the zero address.
    event Transfer(address indexed from, address indexed to, uint256 value);

    /// @notice Records a replacement spending allowance.
    event Approval(address indexed owner, address indexed spender, uint256 value);

    /// @notice Spends amount from sender for recipient. Returns true or reverts on insufficient balance or approval.
    function transferFrom(address sender, address recipient, uint256 amount) public returns (bool success) {
        require(amount <= balances[sender], "Not enought tokens");
        require(amount <= allowances[sender][msg.sender], "Not enought tokens allowed");
        balances[sender] -= amount;
        allowances[sender][msg.sender] -= amount;
        balances[recipient] += amount;
        emit Transfer(sender, recipient, amount);
        return true;
    }

    /// @notice Returns the remaining SF2 that spender may spend from _owner.
    function allowance(address _owner, address spender) public view returns (uint256 remaining) {
        return allowances[_owner][spender];
    }

    /// @notice Replaces the allowance for _spender with _value base units and returns true.
    function approve(address _spender, uint256 _value) public returns (bool success) {
        allowances[msg.sender][_spender] = _value;
        emit Approval(msg.sender, _spender, _value);
        return true;
    }

    /// @notice Returns the account with minting privileges.
    function getOwner() public view returns (address) {
        return owner;
    }
}
