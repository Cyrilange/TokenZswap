// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {TestNFT} from "../src/TestNFT.sol";

contract TestNFTTest is Test {
    TestNFT nft;

    address alice = address(0x1);

    /// @dev The test contract owns the demo collection.
    function setUp() public {
        nft = new TestNFT();
    }

    /// @dev Wallets can discover ERC-721 and metadata support.
    function testInterfaces() public view {
        assertTrue(nft.supportsInterface(0x80ac58cd));
        assertTrue(nft.supportsInterface(0x5b5e139f));
        assertFalse(nft.supportsInterface(0xffffffff));
    }

    /// @dev Unprivileged callers cannot issue demo NFTs.
    function testOnlyOwnerCanMint() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        vm.prank(alice);
        nft.safeMint(alice, "ipfs://example");
    }

    /// @dev Each token carries its own owner and URI.
    function testMint() public {
        nft.safeMint(alice, "ipfs://example");

        assertEq(nft.ownerOf(0), alice);
        assertEq(nft.tokenURI(0), "ipfs://example");
    }
}
