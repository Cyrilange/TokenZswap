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
        TokenA[Token A ERC-20]
        TokenB[Token B ERC-20]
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
    Wallet -->|Sends signed approvals and transactions| AMM
```

## Liquidity and swaps

The pool records balances in `reserveA` and `reserveB`. The initial liquidity provider receives `floor(sqrt(amountA × amountB))` LP units. Subsequent providers can supply the exact ratio with `addLiquidity` or pass spending limits to `addLiquidityBalanced`. The balanced deposit takes the smaller of the two LP amounts supported by the spending limits and rounds the tokens charged for those shares up to the nearest base unit. Callers can specify minimum LP shares to accept. To withdraw, `removeLiquidity` burns the caller's requested shares and pays out `floor(shares × reserve / totalShares)` from each reserve. The sole LP holder can fully redeem both reserves.

For a swap, the contract first calculates `effectiveInput = floor(input × 97 / 100)`. The buyer receives `floor(effectiveInput × reserveOut / (reserveIn + effectiveInput))`. The full input goes into the reserve, so the 3% fee accumulates in the pool and benefits LP holders. Both swap directions use the same formula. The `Swap`, `LiquidityAdded`, and `LiquidityRemoved` events record the actor and amounts for future transaction history.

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

## Known limitations

- This deployment supports a single pair of standard ERC-20 tokens. Fee-on-transfer and rebasing tokens are unsupported. Direct ERC-20 transfers to the AMM are excluded from reserves.
- Swap entry points currently accept only an input amount. They have no minimum-output or deadline protection. Very small inputs or withdrawals can round to zero and revert.
- The AMM rejects unsolicited ERC-721 safe transfers. An ERC-721 `transferFrom` bypasses the receiver hook, and the pool has no recovery path for NFTs sent that way.
- Marketplace clients must page through listing IDs or index events to show open listings. Clients should verify the collection address and token metadata before purchase.
- The exercise uses test tokens with unrestricted per-wallet faucet claims and a demo collection minted by its owner. The Tokenizer project source or deployed address is still needed to verify the required token reuse.
