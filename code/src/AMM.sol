// SPDX-License-Identifier: MIT
pragma solidity ^0.8.33;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {LPToken} from "./LPToken.sol";

/// @title TokenZswap automated market maker and fixed-price NFT marketplace.
contract AMM is IERC721Receiver, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice An NFT sale, priced in the smallest units of one pool token.
    /// @param seller Wallet that listed the NFT and receives the payment.
    /// @param nftContract ERC-721 collection holding ownership records.
    /// @param tokenId Identifier within the collection.
    /// @param price Fixed sale price.
    /// @param paymentToken Address of Token A or Token B.
    /// @param active Whether this NFT is still listed in escrow.
    struct Listing {
        address seller;
        address nftContract;
        uint256 tokenId;
        uint256 price;
        address paymentToken;
        bool active;
    }

    /// @notice Identifier that will be assigned to the next listing.
    uint256 public nextListingId;
    /// @notice Sale terms indexed by listing ID, including closed listings.
    mapping(uint256 => Listing) public listings;

    /// @notice ERC-20 asset on the A side of the pool.
    IERC20 public immutable tokenA;
    /// @notice ERC-20 asset on the B side of the pool.
    IERC20 public immutable tokenB;
    /// @notice Transferable ERC-20 receipts representing pool ownership.
    LPToken public immutable lpToken;

    /// @notice Accounted Token A liquidity, in base units.
    uint256 public reserveA;
    /// @notice Accounted Token B liquidity, in base units.
    uint256 public reserveB;

    /// @notice Swap fee retained by the pool, expressed as a whole percent.
    uint256 public constant FEE_PERCENT = 3;
    /// @notice Denominator for the swap fee percentage.
    uint256 public constant FEE_DENOMINATOR = 100;

    error InvalidCollection(address collection);
    error InvalidPrice();
    error InvalidPaymentToken(address paymentToken);
    error NotNFTOwner();
    error EscrowTransferFailed();
    error InactiveListing(uint256 listingId);
    error NotListingSeller(uint256 listingId);
    error UnexpectedNFTTransfer();
    error MinimumLiquidityNotMet(uint256 actual, uint256 minimum);
    error InsufficientOutputAmount(uint256 actual, uint256 minimum);

    /// @notice Emitted after the pool mints LP tokens for a deposit.
    event LiquidityAdded(address indexed provider, uint256 amountA, uint256 amountB, uint256 liquidity);
    /// @notice Emitted after the pool burns LP tokens and returns the underlying assets.
    event LiquidityRemoved(address indexed provider, uint256 amountA, uint256 amountB, uint256 liquidity);
    /// @notice Records the tokens and amounts exchanged by a wallet.
    event Swap(
        address indexed trader, address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut
    );
    /// @notice Emitted when an NFT enters escrow and becomes available to buyers.
    event NFTListed(
        uint256 indexed listingId,
        address indexed seller,
        address indexed nftContract,
        uint256 tokenId,
        address paymentToken,
        uint256 price
    );
    /// @notice Records the buyer, seller and actual payment for a completed sale.
    event NFTPurchased(
        uint256 indexed listingId, address indexed buyer, address indexed seller, address paymentToken, uint256 price
    );
    /// @notice Emitted when the seller withdraws an escrowed NFT.
    event NFTListingCancelled(uint256 indexed listingId, address indexed seller);

    /// @notice Creates a pool for two distinct ERC-20 contracts and deploys its LP token.
    /// @param _tokenA Address of the first ERC-20.
    /// @param _tokenB Address of the second ERC-20.
    constructor(address _tokenA, address _tokenB) {
        require(_tokenA.code.length != 0, "Invalid token A");
        require(_tokenB.code.length != 0, "Invalid token B");
        require(_tokenA != _tokenB, "Tokens must be different");

        tokenA = IERC20(_tokenA);
        tokenB = IERC20(_tokenB);
        lpToken = new LPToken(address(this));
    }

    /// @notice Deposits exact amounts. Once seeded, the amounts must match the reserve ratio exactly.
    /// @param amountA Amount of Token A approved and supplied by the caller.
    /// @param amountB Amount of Token B approved and supplied by the caller.
    function addLiquidity(uint256 amountA, uint256 amountB) external nonReentrant {
        require(amountA > 0, "Amount A must be greater than zero");
        require(amountB > 0, "Amount B must be greater than zero");

        uint256 liquidity;
        if (reserveA == 0) {
            liquidity = Math.sqrt(amountA * amountB);
        } else {
            require(amountA * reserveB == amountB * reserveA, "Invalid token ratio");
            liquidity = Math.mulDiv(amountA, lpToken.totalSupply(), reserveA);
        }
        _deposit(amountA, amountB, liquidity);
    }

    /// @notice Deposits at the current ratio using up to the caller's approved maximum amounts.
    /// @dev LP shares are rounded down and the tokens charged for those shares are rounded up.
    /// @param maxA Maximum Token A the caller authorizes for this deposit.
    /// @param maxB Maximum Token B the caller authorizes for this deposit.
    /// @param minLiquidity Minimum number of LP base units the caller accepts.
    /// @return amountA Actual Token A spent.
    /// @return amountB Actual Token B spent.
    /// @return liquidity LP units minted to the caller.
    function addLiquidityBalanced(uint256 maxA, uint256 maxB, uint256 minLiquidity)
        external
        nonReentrant
        returns (uint256 amountA, uint256 amountB, uint256 liquidity)
    {
        uint256 supply = lpToken.totalSupply();
        if (supply == 0) {
            amountA = maxA;
            amountB = maxB;
            liquidity = Math.sqrt(maxA * maxB);
        } else {
            liquidity = Math.min(Math.mulDiv(maxA, supply, reserveA), Math.mulDiv(maxB, supply, reserveB));
            amountA = Math.mulDiv(liquidity, reserveA, supply, Math.Rounding.Ceil);
            amountB = Math.mulDiv(liquidity, reserveB, supply, Math.Rounding.Ceil);
        }
        if (liquidity < minLiquidity) revert MinimumLiquidityNotMet(liquidity, minLiquidity);
        _deposit(amountA, amountB, liquidity);
    }

    /// @dev Pulls approved tokens, accounts for the deposit, and mints its LP shares.
    function _deposit(uint256 amountA, uint256 amountB, uint256 liquidity) private {
        require(liquidity > 0, "Insufficient liquidity");
        tokenA.safeTransferFrom(msg.sender, address(this), amountA);
        tokenB.safeTransferFrom(msg.sender, address(this), amountB);
        reserveA += amountA;
        reserveB += amountB;
        lpToken.mint(msg.sender, liquidity);
        emit LiquidityAdded(msg.sender, amountA, amountB, liquidity);
    }

    /// @notice Burns some or all of the caller's LP tokens and returns their share of each reserve.
    /// @param liquidity LP units to redeem. Both withdrawals must round to a positive amount.
    function removeLiquidity(uint256 liquidity) external nonReentrant {
        require(liquidity > 0, "Liquidity must be greater than zero");

        uint256 totalLiquidity = lpToken.totalSupply();
        require(totalLiquidity > 0, "Insufficient liquidity");

        uint256 amountA = Math.mulDiv(liquidity, reserveA, totalLiquidity);
        uint256 amountB = Math.mulDiv(liquidity, reserveB, totalLiquidity);
        require(amountA > 0, "Insufficient Token A amount");
        require(amountB > 0, "Insufficient Token B amount");

        lpToken.burn(msg.sender, liquidity);
        reserveA -= amountA;
        reserveB -= amountB;
        tokenA.safeTransfer(msg.sender, amountA);
        tokenB.safeTransfer(msg.sender, amountB);
        emit LiquidityRemoved(msg.sender, amountA, amountB, liquidity);
    }

    /// @notice Swaps approved Token A for Token B if the caller's minimum is met.
    /// @param amountAIn Token A paid by the caller.
    /// @param minAmountBOut Minimum Token B accepted by the caller.
    /// @return amountBOut Token B sent to the caller.
    function swapAForB(uint256 amountAIn, uint256 minAmountBOut) external nonReentrant returns (uint256 amountBOut) {
        amountBOut = _swapOutput(amountAIn, reserveA, reserveB);
        if (amountBOut < minAmountBOut) revert InsufficientOutputAmount(amountBOut, minAmountBOut);
        tokenA.safeTransferFrom(msg.sender, address(this), amountAIn);
        reserveA += amountAIn;
        reserveB -= amountBOut;
        tokenB.safeTransfer(msg.sender, amountBOut);
        emit Swap(msg.sender, address(tokenA), address(tokenB), amountAIn, amountBOut);
    }

    /// @notice Swaps approved Token B for Token A if the caller's minimum is met.
    /// @param amountBIn Token B paid by the caller.
    /// @param minAmountAOut Minimum Token A accepted by the caller.
    /// @return amountAOut Token A sent to the caller.
    function swapBForA(uint256 amountBIn, uint256 minAmountAOut) external nonReentrant returns (uint256 amountAOut) {
        amountAOut = _swapOutput(amountBIn, reserveB, reserveA);
        if (amountAOut < minAmountAOut) revert InsufficientOutputAmount(amountAOut, minAmountAOut);
        tokenB.safeTransferFrom(msg.sender, address(this), amountBIn);
        reserveB += amountBIn;
        reserveA -= amountAOut;
        tokenA.safeTransfer(msg.sender, amountAOut);
        emit Swap(msg.sender, address(tokenB), address(tokenA), amountBIn, amountAOut);
    }

    /// @dev Applies the fee and prices the resulting input against the constant-product reserves.
    function _swapOutput(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) private pure returns (uint256) {
        require(amountIn > 0, "Input amount must be greater than zero");
        require(reserveIn > 0 && reserveOut > 0, "Insufficient liquidity");
        uint256 amountAfterFee = Math.mulDiv(amountIn, FEE_DENOMINATOR - FEE_PERCENT, FEE_DENOMINATOR);
        uint256 amountOut = Math.mulDiv(amountAfterFee, reserveOut, reserveIn + amountAfterFee);
        require(amountOut > 0, "Insufficient output amount");
        return amountOut;
    }

    /// @notice Escrows an NFT owned by the caller and lists it at a fixed price.
    /// @param nftContract ERC-721 collection. The owner must approve this AMM before listing.
    /// @param tokenId NFT to place in escrow.
    /// @param paymentToken Token A or Token B, denominated in base units.
    /// @param price Amount the buyer must pay the seller.
    /// @return listingId Unique ID used to buy or cancel this listing.
    function listNFT(address nftContract, uint256 tokenId, address paymentToken, uint256 price)
        external
        nonReentrant
        returns (uint256 listingId)
    {
        if (nftContract.code.length == 0) revert InvalidCollection(nftContract);
        if (price == 0) revert InvalidPrice();
        if (paymentToken != address(tokenA) && paymentToken != address(tokenB)) {
            revert InvalidPaymentToken(paymentToken);
        }

        IERC721 collection = IERC721(nftContract);
        if (collection.ownerOf(tokenId) != msg.sender) revert NotNFTOwner();
        collection.safeTransferFrom(msg.sender, address(this), tokenId);
        if (collection.ownerOf(tokenId) != address(this)) revert EscrowTransferFailed();

        listingId = nextListingId++;
        listings[listingId] = Listing(msg.sender, nftContract, tokenId, price, paymentToken, true);
        emit NFTListed(listingId, msg.sender, nftContract, tokenId, paymentToken, price);
    }

    /// @notice Sends the seller the approved payment and transfers the NFT to the buyer atomically.
    /// @param listingId Active listing to purchase. The buyer must approve its payment token first.
    function buyNFT(uint256 listingId) external nonReentrant {
        Listing storage listing = listings[listingId];
        if (!listing.active) revert InactiveListing(listingId);

        listing.active = false;
        IERC20(listing.paymentToken).safeTransferFrom(msg.sender, listing.seller, listing.price);
        IERC721(listing.nftContract).safeTransferFrom(address(this), msg.sender, listing.tokenId);
        emit NFTPurchased(listingId, msg.sender, listing.seller, listing.paymentToken, listing.price);
    }

    /// @notice Closes an active listing and returns the NFT to its original seller.
    /// @param listingId Active listing owned by the caller.
    function cancelListing(uint256 listingId) external nonReentrant {
        Listing storage listing = listings[listingId];
        if (!listing.active) revert InactiveListing(listingId);
        if (listing.seller != msg.sender) revert NotListingSeller(listingId);

        listing.active = false;
        IERC721(listing.nftContract).safeTransferFrom(address(this), msg.sender, listing.tokenId);
        emit NFTListingCancelled(listingId, msg.sender);
    }

    /// @notice Accepts safe transfers initiated by this AMM while it pulls a listed NFT into escrow.
    /// @param operator Address that initiated the ERC-721 safe transfer.
    /// @return Selector confirming that escrow accepts the transfer.
    function onERC721Received(address operator, address, uint256, bytes calldata)
        external
        view
        override
        returns (bytes4)
    {
        if (operator != address(this)) revert UnexpectedNFTTransfer();
        return IERC721Receiver.onERC721Received.selector;
    }
}
