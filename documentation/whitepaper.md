# TokenZswap whitepaper

**A constant-product exchange and a fixed-price NFT marketplace on Ethereum Sepolia**

[Run the demo](deploy.md) · [Read the contracts](../code/src/AMM.sol) · [Check deployment evidence](requirements.md#sepolia-deployment-evidence)

## Abstract

TokenZswap explores how one smart contract can support two ways of trading. A trader exchanges SF2 for TKB, or TKB for SF2, at a price determined by available liquidity. An NFT seller sets a fixed price in either token and places the NFT in escrow. Both operations use the same contract and wallet interface.

The key design rule is that **an NFT sale must leave the pool’s reserves and outstanding liquidity shares unchanged**. This paper explains how the contract enforces that rule, how liquidity providers earn swap fees and which risks remain. The project uses test assets on Sepolia and a disposable local network for evaluation.

## 1. Who controls the assets?

A user connects a browser wallet to a React application. The application reads contract state through the wallet’s Ethereum provider and prepares requests for the user to review. The contracts enforce ownership, spending limits and settlement rules. The exchange requires no operator-managed account or off-chain balance database.

| Asset                              | Purpose                                    | Issuance and control                                                                                                                        |
| ---------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [SF2](../code/src/SocialFii42.sol) | First pool asset and NFT payment currency  | The original Tokenizer contract owner retains minting authority. The [distributor](../code/src/SF2Faucet.sol) transfers existing inventory. |
| [TKB](../code/src/TestTokenB.sol)  | Second pool asset and NFT payment currency | A public test faucet mints tokens on demand, subject to a cooldown.                                                                         |
| [TZLP](../code/src/LPToken.sol)    | Transferable claim on both reserves        | Only the AMM can mint or burn shares. Transferring shares transfers the corresponding withdrawal rights.                                    |
| [ZNFT](../code/src/TestNFT.sol)    | Demonstration ERC-721 collection           | Only the collection owner can mint. A seller can also list an NFT from another compatible collection.                                       |

Each faucet distributes 1,000 tokens per successful claim and imposes a three-minute wait per address. The SF2 distributor can run out. TKB has no overall supply cap. These rules support classroom testing. The pool ratio expresses a price in the other test token and has no external price feed.

## 2. How the pool prices a trade

Let `x` be the input reserve, `y` the output reserve and `a` the amount the trader pays. Reversing the trade exchanges the roles of the reserves. The contract calculates in integer base units. Both pool assets have 18 decimals.

```text
Effective input     e = floor(97 × a / 100)
Output              q = floor(e × y / (x + e))
Closing reserves       (x + a, y − q)
```

The pricing equation comes from solving `(x + e) × (y − q) = x × y` before rounding. The contract collects the full input while using only the effective input to price the trade. The difference stays in the pool for liquidity providers. There is no separate fee withdrawal. Network gas is paid in test ETH. For newly deployed AMMs, each swap also checks a user-selected minimum output before transferring tokens or updating reserves.

For a successful swap, the closing reserve product cannot decrease under the supported token model. The full input is at least the effective input, and rounding down the output leaves extra units in the pool. A withdrawal can reduce the product because it removes assets from both sides.

The [swap preview](../frontend/src/market.ts) separates the **3% fee** from **price impact**. Before final output rounding, the average rate on the effective input is `y / (x + e)`. Relative to the starting rate `y / x`, the loss from trading against finite reserves is `e / (x + e)`. A deeper pool reduces that impact for the same order size.

## 3. How liquidity shares work

The first provider sets the opening ratio and receives `floor(sqrt(A × B))` shares for depositing amounts A and B. For an existing pool with reserves X and Y and outstanding supply S, the interface accepts maximum contributions. The more restrictive contribution determines the number of new shares.

```text
New shares L = min(floor(maxA × S / X), floor(maxB × S / Y))
A collected  = ceil(L × X / S)
B collected  = ceil(L × Y / S)
```

Rounding contributions up prevents underpayment for newly issued shares. A holder redeeming L shares receives `floor(L × X / S)` and `floor(L × Y / S)`, using supply before the burn. Partial withdrawals are allowed. Redeeming the entire supply empties both accounted reserves and lets the next provider establish a new opening ratio.

## 4. Why an NFT sale leaves the pool unchanged

The seller approves the AMM for an NFT, selects SF2 or TKB and specifies a positive price. The contract checks ownership, takes custody and verifies that the collection reports the AMM as owner. Each sale offer receives a unique listing ID.

- **Purchase.** The contract closes the listing, transfers the exact payment from buyer to seller and delivers the NFT to the buyer. A failed payment or delivery reverts the entire purchase.
- **Cancellation.** Only the seller can cancel an active listing. The contract closes it and returns the NFT. A later listing receives a new ID.

Neither path changes the reserve counters or calls the LP token. The seller receives the full asking price. A buyer’s earlier approval is a separate transaction and can remain valid after a failed purchase.

## 5. Worked example

Consider a hypothetical pool smaller than the school deployment. Alice supplies the opening liquidity. Bob adds 100 of each token and receives 100 of the resulting 1,100 shares. He now owns one eleventh of the pool. The table shows whole tokens truncated to six decimals for readability.

| Action                                  |  SF2 reserve |  TKB reserve | TZLP supply |
| --------------------------------------- | -----------: | -----------: | ----------: |
| Alice opens the pool                    |        1,000 |        1,000 |       1,000 |
| Bob deposits both assets                |        1,100 |        1,100 |       1,100 |
| A trader exchanges 100 SF2              |        1,200 | 1,010.860484 |       1,100 |
| A buyer pays a seller 25 TKB for an NFT |        1,200 | 1,010.860484 |       1,100 |
| Bob redeems all 100 of his shares       | 1,090.909090 |   918.964076 |       1,000 |

The trader receives exactly 89.139515455304928989 TKB. The pool keeps 100 SF2, including 3 SF2 in fees. Bob later receives approximately 109.090909 SF2 and 91.896408 TKB. His claim changed composition because of the swap. The 25 TKB sale had no effect on his withdrawal.

## 6. What an evaluator can verify

The [Sepolia AMM](https://sepolia.etherscan.io/address/0x974FC682cd619433DfFB3038bBC7aB7C78CdD7A1) uses chain ID `11155111`. The [deployment manifest](../deployment/sepolia/deployment.json) identifies the six public contracts. The [recorded snapshot](requirements.md#sepolia-deployment-evidence) distinguishes observed state at a specific block from live balances.

For a repeatable exercise, run `make up` and follow the [two-wallet walkthrough](../README.md#evaluation-walkthrough). Compare both reserves and TZLP supply before and after the NFT purchase. The [marketplace tests](../code/test/TestMarketplace.t.sol) check the same property for both currencies. The [pool invariant tests](../code/test/PoolInvariant.t.sol) exercise sequences of swaps, deposits and withdrawals.

The **History** tab reconstructs block closes from AMM events and the closing reserves of each requested range. It reads up to 2,000 blocks at a time. Historical availability depends on the wallet RPC. The [contract notes](contracts.md) explain the reconstruction and its assumptions.

## 7. Risks and scope

- **Execution price.** A quote can change before inclusion. The current Sepolia AMM has not yet been redeployed with the new minimum-output entry points. New deployments enforce minimum output but do not use a deadline. Transaction ordering can still cause a revert or an unfavorable execution within the chosen tolerance.
- **Liquidity exposure.** A provider may receive assets worth less at an external reference price than if they had simply held their original tokens. Fees do not guarantee compensation.
- **Asset compatibility.** The accounting assumes standard transfers. Rebasing and transfer-tax tokens are unsupported. Direct transfers can leave assets outside the recorded reserves.
- **Escrow.** Reentrancy protection and ownership checks depend on the collection reporting ownership honestly. Unsolicited NFT transfers can strand assets.
- **Assurance.** The project has automated tests and public deployment evidence. It has not undergone an independent security audit. Use test assets only.
