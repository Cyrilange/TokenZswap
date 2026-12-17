# Contract architecture

```mermaid
flowchart LR
    Browser[React interface]
    Deployment[Foundry deployment manifest]
    Wallet[Injected Ethereum wallet]
    subgraph Testnet[Anvil or Sepolia]
        AMM[AMM contract]
        Pool[Pool reserves and swap pricing]
        Market[Fixed-price NFT listings]
        TokenA[SocialFii42 / SF2]
        Faucet[SF2 distributor] -->|Transfers existing SF2| TokenA
        TokenB[TKB with minting faucet]
        LP[LP share token ERC-20]
        NFT[ERC-721 collection]
        AMM --> Pool
        AMM --> Market
        Pool --> TokenA
        Pool --> TokenB
        Pool --> LP
        Market --> NFT
        Market -->|Transfers a buyer payment directly to the seller| TokenA
        Market -->|Transfers a buyer payment directly to the seller| TokenB
    end
    Deployment -->|Supplies chain ID, addresses and ABIs| Browser
    Browser -->|Reads state and requests signatures| Wallet
    Wallet -->|Signs trades, deposits, withdrawals and listings| AMM
    Wallet -->|Approves spending| TokenA
    Wallet -->|Approves spending or claims TKB| TokenB
    Wallet -->|Requests SF2| Faucet
    Wallet -->|Approves escrow| NFT
```

## Token provenance and distribution

[SocialFii42.sol](../code/src/SocialFii42.sol) comes from [Tokenizer revision 1ca0411](https://github.com/Cyrilange/Tokenizer/blob/1ca0411c5677198870b7753032e44bb71d3b8e5d/code/sources/contract/SocialFii42.sol). Formatting and NatSpec have changed. The executable logic, including the original revert strings, is preserved. Anvil deploys a new instance with one million SF2. The Sepolia branch uses the existing contract at `0x88198937B1eC5338dAae2dFDb30E5B45Bd525c82`. The exporter reads Token A from the AMM constructor arguments because Sepolia has no SF2 creation transaction in this deployment.

The distributor only transfers its own SF2 inventory. A successful claim emits `Claimed`, moves 1,000 SF2 and sets the next claim time for that wallet. A failed transfer reverts the cooldown. The independent TKB faucet mints 1,000 TKB per claim. Both use a three-minute block timestamp interval. The local ETH button checks the loopback address, chain ID and Anvil client before requesting a transfer from an unlocked development account. The frontend disables the ethers read cache on Anvil so an immediate second balance check sees confirmed funding.

## Liquidity and swaps

The pool records balances in `reserveA` and `reserveB`. The initial liquidity provider receives `floor(sqrt(amountA × amountB))` LP units. Subsequent providers can supply the exact ratio with `addLiquidity` or pass spending limits to `addLiquidityBalanced`. The balanced deposit takes the smaller of the two LP amounts supported by the spending limits and rounds the tokens charged for those shares up to the nearest base unit. Callers can specify minimum LP shares to accept. To withdraw, `removeLiquidity` burns the caller's requested shares and pays out `floor(shares × reserve / totalShares)` from each reserve. The sole LP holder can fully redeem both reserves.

For a swap, the contract first calculates `effectiveInput = floor(input × 97 / 100)`. The buyer receives `floor(effectiveInput × reserveOut / (reserveIn + effectiveInput))`. The full input goes into the reserve, so the 3% fee accumulates in the pool and benefits LP holders. Both swap directions use the same formula. The `Swap`, `LiquidityAdded`, and `LiquidityRemoved` events record the actor and amounts used by the History tab.

### Worked example and invariants

With equal 10,000-token reserves, the pre-trade spot rate is 1 TKB per SF2. For 100 SF2, the effective input is 97 and the output is 96.068139051203327721 TKB. The difference between 97 and the actual output reflects the price impact of trading against finite reserves and the final rounding. Larger orders move the reserve ratio further.

For supply `S` and reserves `x,y`, a balanced deposit mints `L = min(floor(maxA × S / x), floor(maxB × S / y))`. The charges are `ceil(L × x / S)` and `ceil(L × y / S)`. Rounding up prevents underpayment for shares. The contract accepts a minimum LP amount. The current UI passes zero. Initial deposits set the price and the last holder can empty the pool. A new initial provider then chooses a new ratio.

[PoolInvariant.t.sol](../code/test/PoolInvariant.t.sol) runs 128 sequences of 64 bounded operations. It checks reserve backing, the single actor's share balance, `x × y ≥ S²` and a nondecreasing product across each swap. Withdrawals can reduce the product. A separate donation test documents why raw token balances can exceed accounting reserves.

## Reading price impact and history

[previewSwap](../frontend/src/market.ts) uses the same integer effective input `e` as the AMM. The pre-trade marginal rate is `y / x`. The curve gives an average execution rate of `y / (x + e)` before final output rounding. Their relative difference is `e / (x + e)`. The UI rounds this fraction to the nearest basis point and labels extremes below 0.01% or above 99.99%. The separate fee amount is `input - e`, which includes the input rounding remainder. The interface defaults to 100 basis points and accepts a maximum tolerance of 5,000 basis points (50%). It sets the contract minimum to `floor(quotedOutput × (10,000 − toleranceBps) / 10,000)`. Both swap entry points reject a smaller actual output before transferring tokens or changing reserves. The existing Sepolia AMM has the old one-argument swap ABI. The frontend must not submit swaps to it until a new AMM is deployed.

[readHistory](../frontend/src/history.ts) requests logs from the configured AMM only. It sorts by descending block and log index, reads the two closing reserves at the same end block, and checks its hash again before returning. To recover earlier closes, it subtracts each signed reserve change. A swap adds its full input and removes its output. Deposits add both amounts, withdrawals subtract both, and marketplace events have zero deltas. Only the last state per block is plotted. Missing liquidity leaves a gap in spot price.

The chart normalizes token decimals and uses integer arithmetic before converting bounded pixel offsets for SVG. It relies on the selected RPC returning complete logs and historical state. A changed end-block hash rejects that page. Refresh after a reorganization. The frontend keeps no persistent event index.

## Fixed-price NFT sales

The seller approves the AMM on the ERC-721 collection and calls `listNFT` with the collection, token ID, payment token, and price in base units. The AMM takes custody and issues a new listing ID. A buyer approves that payment amount on the matching ERC-20 and calls `buyNFT`. Only the seller can call `cancelListing`. Closed listing IDs remain readable for historical sale terms.

```mermaid
sequenceDiagram
    participant Seller
    participant Buyer
    participant AMM
    participant NFT as ERC-721 collection
    participant Token as Selected ERC-20
    Seller->>NFT: Approve AMM for the token ID
    Seller->>AMM: listNFT with payment token and price
    AMM->>NFT: Transfer the NFT into escrow
    alt Buyer purchases
        Buyer->>Token: Approve the listing price
        Buyer->>AMM: buyNFT with the listing ID
        AMM->>Token: Transfer payment from buyer to seller
        AMM->>NFT: Transfer NFT from escrow to buyer
    else Seller cancels
        Seller->>AMM: cancelListing with the listing ID
        AMM->>NFT: Return NFT from escrow to seller
    end
```

The payment goes directly from buyer to seller. If payment or delivery fails, the transaction reverts and the NFT stays listed. Sales and cancellations leave pool balances, reserves, and LP supply untouched. `NFTListed`, `NFTPurchased`, and `NFTListingCancelled` record lifecycle changes.

The [marketplace tests](../code/test/TestMarketplace.t.sol) check two cases. With liquidity, purchases in either currency leave the AMM's token balances, reserves and LP supply unchanged. With an empty pool, `testMarketplaceWorksWithoutLiquidity` lists and cancels an SF2 offer, then sells the same NFT for TKB. Both reserves and the LP supply remain zero. Run the suite from the repository root.

```sh
(cd code && forge test --match-contract TestMarketplace -vv)
```

## Known limitations

- This deployment supports a single pair of standard ERC-20 tokens. Fee-on-transfer and rebasing tokens are unsupported. Direct ERC-20 transfers to the AMM are excluded from reserves.
- New AMM swap entry points accept an input and a caller-selected minimum output. They have no deadline. The currently deployed Sepolia AMM still has its original one-argument swap entry points and must be redeployed before the UI can safely use swaps there. Very small inputs or withdrawals can round to zero and revert.
- The AMM rejects unsolicited ERC-721 safe transfers. An ERC-721 `transferFrom` bypasses the receiver hook, and the pool has no recovery path for NFTs sent that way.
- Marketplace clients must page through listing IDs or index events to show open listings. Clients should verify the collection address and token metadata before purchase.
- SF2 retains its original owner-only mint authority. TKB has no overall supply cap. The demo NFT owner alone can mint. Faucet cooldowns are per address, so many accounts can exhaust the SF2 inventory. Timing is approximate and unsuitable for production rate limits.
- The pool uses checked integer arithmetic. Extreme initial deposits or exact-ratio cross products can overflow and revert. There is no price oracle. Initial pricing, changes between signing and execution, front-running and impermanent loss remain risks.
- ERC-721 ownership checks and the reentrancy guard assume collections report ownership honestly. A malicious collection can misrepresent ownership. Only use known test collections.
- The app shows up to 12 listing IDs per page, including gaps for closed listings. Use Older to look beyond a page with no active listings.
