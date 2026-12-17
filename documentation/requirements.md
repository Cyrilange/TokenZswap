# TokenZswap v1.1 verification matrix

References use the printed pages of the official subject. The mandatory NFT clarification in IV.1 takes precedence over the optional wording in the preamble. The preamble allows any public testnet. This project targets Ethereum Sepolia. The local tests and the read-only Sepolia observations below cover separate environments.

| Subject reference and requirement | Implementation | Evidence | Status and limitations |
| --- | --- | --- | --- |
| II, p. 3 — deploy the AMM on a testnet | [Deployment script](../code/script/DeployTokenZswap.s.sol), [Makefile](../Makefile) | CI starts [the deployment wizard](../README.md#deploy-from-another-computer-with-metamask) with `make deploy` and checks its HTTP response. TestDeployment checks Anvil, simulated Sepolia reuse and rejection of mainnet. [MetaMask deployment tests](../frontend/sepolia/deployment.test.tsx) cover chain, wallet, funding, recovery and manifest verification. | [Etherscan](../README.md#check-etherscan-before-deploying) is an additional publication tool tested by `make test-etherscan`. [School demo](../README.md#school-demo-on-sepolia) verified with `make demo` and test_demo.py. Read-only Sepolia checks confirmed the configured AMM token and LP addresses, both reserves and SF2 distributor inventory. Signed wallet flows still require manual verification. |
| IV.1, p. 5 — one pool for Token A and Token B | [AMM](../code/src/AMM.sol), [SF2](../code/src/SocialFii42.sol), [TKB](../code/src/TestTokenB.sol) | TestAMM, TestDeployment, PoolInvariant | Verified locally with two distinct standard ERC-20 assets. |
| IV.1 — add and remove liquidity, issue LP tokens, allow partial and full withdrawal | [AMM](../code/src/AMM.sol), [LPToken](../code/src/LPToken.sol), [LiquidityPanel](../frontend/src/Panels.tsx) | TestAMM, TestLPToken, PoolInvariant, Playwright | Verified locally, including last-holder redemption and both withdrawal modes in the UI. Dust withdrawals can revert. |
| IV.1 — constant-product swaps with a fee between 1% and 10% | [AMM](../code/src/AMM.sol), [quoteSwap](../frontend/src/market.ts) | TestAMM fee and rounding tests, reverse-price fuzzing, PoolInvariant, market.test.ts and Playwright | Both directions verified locally. LPs retain 3%. No minimum output or deadline. |
| IV.1 — fixed-price sales in either pool asset, escrow, purchase and seller cancellation in the same AMM, independent of pool pricing | [AMM](../code/src/AMM.sol), [marketplace UI](../frontend/src/Panels.tsx) | TestMarketplace, TestNFT, market-contract.test.ts, Playwright | Verified locally, including both currencies, unauthorized cancellation, repeat purchase rejection, callback protection, failed delivery and unchanged reserves. |
| IV.1 — use the ERC-20 from the Tokenizer project | [Original source](https://github.com/Cyrilange/Tokenizer/blob/1ca0411c5677198870b7753032e44bb71d3b8e5d/code/sources/contract/SocialFii42.sol), [local SF2](../code/src/SocialFii42.sol) | TestSF2, TestDeployment and all pool tests | Original executable source compared after removing comments and whitespace. Local instance verified. Sepolia AMM tokenA matched the original SF2 address. |
| IV.1 — clear names and comments on state and functions | [Contracts](../code/src/), [deployment script](../code/script/DeployTokenZswap.s.sol) | Manual NatSpec review and Forge build | Reviewed. Comment quality requires human review. |
| IV.2, p. 6 — deploy at least two testing ERC-20s and create the first pool with minimal setup | [Makefile](../Makefile), [Compose](../deployment/compose.yaml), [exporter](../deployment/scripts/export_frontend.py) | TestDeployment, test_export_frontend.py, test_wallet_bundle.py, make up, Playwright | Verified from a clean local copy. Anvil creates both assets. Sepolia reuses the already deployed SF2 and deploys TKB. |
| IV.3, p. 6 — wallet UI for swaps, deposits, withdrawals, balances, NFT listings and purchases | [App](../frontend/src/App.tsx), [wallets](../frontend/src/wallets.ts), [market](../frontend/src/market.ts) | App.test.tsx, market-contract.test.ts, market.test.ts and [exchange.spec.ts](../frontend/e2e/exchange.spec.ts) | Verified using controlled injected providers in Chromium against Anvil. Interactive extension confirmation still needs a manual check. |
| IV.4, p. 6 — README with deployment, tests, contract behavior and screenshots, documentation with diagrams, explanations and limitations | [README](../README.md), [evaluator guide](deploy.md), [whitepaper](whitepaper.md), [contracts](contracts.md), [screenshots](screenshots/) | Playwright screenshot capture, command checks and document review | The README includes separate local and Sepolia guides, six public addresses, three screenshots and read-only checks. |
| VI, p. 8 — README.md, code, frontend, deployment and documentation in Git | [Repository guide](../README.md) | Inspect Git paths and reproduce from a clean copy | Present in the working tree. Include all changes and new files in the submission commit. |
| VI — distribute test ERC-20 tokens or make them mintable for evaluation | [SF2Faucet](../code/src/SF2Faucet.sol), [TestTokenB](../code/src/TestTokenB.sol), [wallet services](../frontend/src/market.ts) | TestSF2, TestTokenB, TestDeployment, Playwright funding and multi-wallet tests | Verified locally. Each wallet needs gas. Confirm SF2 inventory and Sepolia ETH before public evaluation. |

## Reproducing the evidence

Use the [testing commands](../README.md#tests-and-quality-checks) from the root. Foundry test files live in [code/test](../code/test/), frontend tests beside the [frontend source](../frontend/src/) and Python checks in [deployment/scripts](../deployment/scripts/). Run browser tests only on a fresh Anvil deployment.

## Sepolia deployment evidence

At [Sepolia block 12355751](https://sepolia.etherscan.io/block/12355751), read-only calls against the [school manifest](../deployment/sepolia/deployment.json) returned the following snapshot. The [README](../README.md#sepolia-demo-addresses) lists the addresses and commands for checking current reserves.

| Observation | Result |
| --- | --- |
| AMM token A, token B and LP addresses | Matched SF2, TKB and TZLP in the manifest |
| LP issuer and SF2 distributor asset | Matched the AMM and original Tokenizer SF2 respectively |
| Accounted reserves and outstanding shares | 10,000 SF2, 10,000 TKB and 10,000 TZLP |
| SF2 held by the distributor | 99,000 SF2, enough for 99 full claims at that block |
| Listing 0 | Active for NFT 0 of the configured collection at 25 TKB. The collection reported the AMM as owner. |

The runtime bytecode returned by `eth_getCode` for the AMM, LP token, TKB, NFT collection and distributor matched the local Forge build after accounting for constructor-set immutable fields. The comparison used the compiler's `immutableReferences` offsets, with the corresponding address getters checked separately. SF2 is a reused deployment. Its local Solidity implementation matched the linked Tokenizer revision after removing comments and whitespace. These observations do not establish a source publication on Etherscan or a successful public wallet transaction in this review.

## Section V review

The nine suggestions on page 7 are optional. The subject makes bonus consideration conditional on the mandatory work. The table records observable features without predicting a score.

| Suggested feature | Assessment | Evidence and scope |
| --- | --- | --- |
| On-chain price chart or history log | Implemented locally | [History reader](../frontend/src/history.ts) and [charts](../frontend/src/HistoryPanel.tsx) reconstruct spot and reserve series from block-tagged balances and AMM events. [ABI tests](../frontend/src/history.test.ts) and [Playwright](../frontend/e2e/exchange.spec.ts) verify ordering, filters, sales and swaps. Sepolia read checked on a quiet range. Wallet RPC retention limits older ranges. |
| Flash loans | Absent | The AMM has no loan entry point or repayment callback. |
| Dynamic fees | Absent | `FEE_PERCENT` and `FEE_DENOMINATOR` fix swap fees at 3%. |
| Advanced UI with charts, notifications and wallet connection | Implemented locally | [App](../frontend/src/App.tsx) shows wallet selection, progress, errors and confirmations. [History](../frontend/src/HistoryPanel.tsx) provides three interactive series. [Playwright](../frontend/e2e/exchange.spec.ts) exercises multiple providers, keyboard controls and mobile layout. |
| User-defined slippage and minimum output | Absent | Both swap entry points accept only the input amount. The minimum LP parameter on balanced deposits applies to a different operation. |
| Price impact before confirmation | Implemented locally | [SwapPanel](../frontend/src/Panels.tsx) shows curve impact separately from the input fee. [Unit tests](../frontend/src/market.test.ts) check directions, tiny and large values. Playwright checks 0.96% and 3 SF2 before the swap. |
| MEV and front-running protection | Absent | Swaps have no deadline or minimum output. The reentrancy guard addresses nested calls, not transaction ordering. |
| Impermanent loss estimator | Absent | The course contains a worked example. There is no interactive estimator in the exchange. |
| NFT royalties or creator fees | Absent | `buyNFT` transfers the full asking price directly to the seller. |
