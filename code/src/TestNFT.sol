// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721URIStorage} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title ERC-721 collection for demonstrating the testnet marketplace.
contract TestNFT is ERC721, ERC721URIStorage, Ownable {
    /// @dev Sequential token ID assigned at the next mint.
    uint256 private _nextTokenId;

    /// @notice Creates the demo collection and gives the deployer minting rights.
    constructor() ERC721("TokenZswap NFT", "ZNFT") Ownable(msg.sender) {}

    /// @notice Mints a demo NFT and assigns its metadata. Only the collection owner can mint.
    /// @param to Wallet or compatible contract receiving the NFT.
    /// @param uri ERC-721 metadata URI for the NFT.
    function safeMint(address to, string memory uri) external onlyOwner {
        uint256 tokenId = _nextTokenId++;
        _safeMint(to, tokenId);
        _setTokenURI(tokenId, uri);
    }

    /// @inheritdoc ERC721URIStorage
    function tokenURI(uint256 tokenId) public view override(ERC721, ERC721URIStorage) returns (string memory) {
        return super.tokenURI(tokenId);
    }

    /// @inheritdoc ERC721URIStorage
    function supportsInterface(bytes4 interfaceId) public view override(ERC721, ERC721URIStorage) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}
