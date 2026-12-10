// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {Test} from "forge-std/Test.sol";
import {IERC20Errors, IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AMM} from "../src/AMM.sol";
import {TestNFT} from "../src/TestNFT.sol";
import {TestTokenA} from "../src/TestTokenA.sol";
import {TestTokenB} from "../src/TestTokenB.sol";

contract TestMarketplace is Test {
    uint256 private constant PRICE = 50 ether;
    address private seller = makeAddr("seller");
    address private buyer = makeAddr("buyer");
    AMM private amm;
    TestTokenA private tokenA;
    TestTokenB private tokenB;
    TestNFT private nft;

    /// @dev Seeds the pool and gives separate wallets assets to trade outside the pool.
    function setUp() public {
        tokenA = new TestTokenA(10_000 ether);
        tokenB = new TestTokenB(10_000 ether);
        nft = new TestNFT();
        amm = new AMM(address(tokenA), address(tokenB));
        tokenA.approve(address(amm), 1_000 ether);
        tokenB.approve(address(amm), 2_000 ether);
        amm.addLiquidity(1_000 ether, 2_000 ether);
        assertTrue(tokenA.transfer(buyer, PRICE));
        assertTrue(tokenB.transfer(buyer, PRICE));
        nft.safeMint(seller, "ipfs://demo");
    }

    /// @dev Listing pulls the NFT into escrow and publishes its immutable sale terms.
    function testListingEscrowsNFTAndPublishesTerms() public {
        vm.startPrank(seller);
        nft.approve(address(amm), 0);
        vm.expectEmit(true, true, true, true, address(amm));
        emit AMM.NFTListed(0, seller, address(nft), 0, address(tokenA), PRICE);
        assertEq(amm.listNFT(address(nft), 0, address(tokenA), PRICE), 0);
        vm.stopPrank();
        assertEq(nft.ownerOf(0), address(amm));
        assertEq(amm.nextListingId(), 1);

        (address listedSeller, address collection, uint256 tokenId, uint256 price, address paymentToken, bool active) =
            amm.listings(0);
        assertEq(listedSeller, seller);
        assertEq(collection, address(nft));
        assertEq(tokenId, 0);
        assertEq(price, PRICE);
        assertEq(paymentToken, address(tokenA));
        assertTrue(active);
    }

    /// @dev Both accepted tokens move directly from buyer to seller at the listed price.
    function testFuzzPurchaseLeavesPoolBalancesAndReservesUnchanged(bool payWithA) public {
        address payment = payWithA ? address(tokenA) : address(tokenB);
        IERC20 paymentToken = IERC20(payment);
        uint256 id = _list(payment);
        uint256 lpSupply = amm.lpToken().totalSupply();

        vm.startPrank(buyer);
        paymentToken.approve(address(amm), PRICE);
        vm.expectEmit(true, true, true, true, address(amm));
        emit AMM.NFTPurchased(id, buyer, seller, payment, PRICE);
        amm.buyNFT(id);
        vm.stopPrank();

        assertEq(nft.ownerOf(0), buyer);
        assertEq(paymentToken.balanceOf(buyer), 0);
        assertEq(paymentToken.balanceOf(seller), PRICE);
        assertEq(amm.reserveA(), 1_000 ether);
        assertEq(amm.reserveB(), 2_000 ether);
        assertEq(tokenA.balanceOf(address(amm)), amm.reserveA());
        assertEq(tokenB.balanceOf(address(amm)), amm.reserveB());
        assertEq(amm.lpToken().totalSupply(), lpSupply);
        _assertActive(id, false);

        vm.expectRevert(abi.encodeWithSelector(AMM.InactiveListing.selector, id));
        vm.prank(buyer);
        amm.buyNFT(id);
    }

    /// @dev Only the seller can cancel, and relisting gets a new ID with fresh terms.
    function testCancellationReturnsNFTAndOldIdStaysClosed() public {
        uint256 id = _list(address(tokenA));
        vm.expectRevert(abi.encodeWithSelector(AMM.NotListingSeller.selector, id));
        vm.prank(buyer);
        amm.cancelListing(id);

        vm.expectEmit(true, true, false, false, address(amm));
        emit AMM.NFTListingCancelled(id, seller);
        vm.prank(seller);
        amm.cancelListing(id);
        assertEq(nft.ownerOf(0), seller);
        _assertActive(id, false);

        vm.expectRevert(abi.encodeWithSelector(AMM.InactiveListing.selector, id));
        vm.prank(seller);
        amm.cancelListing(id);

        assertEq(_list(address(tokenB)), id + 1);
        vm.expectRevert(abi.encodeWithSelector(AMM.InactiveListing.selector, id));
        vm.prank(buyer);
        amm.buyNFT(id);
    }

    /// @dev Invalid sale terms and unapproved custody leave ownership and listing IDs untouched.
    function testInvalidListingInputsAndMissingApprovalRevert() public {
        vm.startPrank(seller);
        vm.expectRevert(abi.encodeWithSelector(AMM.InvalidCollection.selector, buyer));
        amm.listNFT(buyer, 0, address(tokenA), PRICE);
        vm.expectRevert(AMM.InvalidPrice.selector);
        amm.listNFT(address(nft), 0, address(tokenA), 0);
        vm.expectRevert(abi.encodeWithSelector(AMM.InvalidPaymentToken.selector, address(nft)));
        amm.listNFT(address(nft), 0, address(nft), PRICE);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InsufficientApproval.selector, address(amm), 0));
        amm.listNFT(address(nft), 0, address(tokenA), PRICE);
        vm.stopPrank();

        vm.expectRevert(AMM.NotNFTOwner.selector);
        vm.prank(buyer);
        amm.listNFT(address(nft), 0, address(tokenA), PRICE);
        assertEq(nft.ownerOf(0), seller);
        assertEq(amm.nextListingId(), 0);
    }

    /// @dev A failed payment reverts the entire purchase and preserves the listing.
    function testMissingPaymentApprovalKeepsNFTInEscrow() public {
        uint256 id = _list(address(tokenA));
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(amm), 0, PRICE)
        );
        vm.prank(buyer);
        amm.buyNFT(id);
        assertEq(nft.ownerOf(0), address(amm));
        assertEq(tokenA.balanceOf(seller), 0);
        assertEq(tokenA.balanceOf(buyer), PRICE);
        _assertActive(id, true);
    }

    /// @dev An ERC-721 recipient failure restores the payment and the active listing.
    function testBuyerThatCannotReceiveNFTDoesNotPay() public {
        uint256 id = _list(address(tokenA));
        tokenA.approve(address(amm), PRICE);
        uint256 balance = tokenA.balanceOf(address(this));
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(this)));
        amm.buyNFT(id);
        assertEq(tokenA.balanceOf(address(this)), balance);
        assertEq(tokenA.balanceOf(seller), 0);
        assertEq(nft.ownerOf(0), address(amm));
        _assertActive(id, true);
    }

    /// @dev Unsolicited safe transfers cannot bypass the listing flow.
    function testDirectSafeTransferToPoolReverts() public {
        vm.expectRevert(AMM.UnexpectedNFTTransfer.selector);
        vm.prank(seller);
        nft.safeTransferFrom(seller, address(amm), 0);
        assertEq(nft.ownerOf(0), seller);
        assertEq(amm.nextListingId(), 0);
    }

    /// @dev Approves and lists the fixture NFT as the seller.
    function _list(address paymentToken) private returns (uint256 listingId) {
        vm.startPrank(seller);
        nft.approve(address(amm), 0);
        listingId = amm.listNFT(address(nft), 0, paymentToken, PRICE);
        vm.stopPrank();
    }

    /// @dev Reads the listing's active flag through the same getter a client uses.
    function _assertActive(uint256 listingId, bool expected) private view {
        (,,,,, bool active) = amm.listings(listingId);
        assertEq(active, expected);
    }
}
