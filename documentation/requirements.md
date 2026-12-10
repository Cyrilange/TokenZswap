# Requirements traceability

| 42 subject requirement | Implementation | Automated verification | Status and limitations |
| --- | --- | --- | --- |
| Manage one Token A / Token B liquidity pool | `code/src/AMM.sol`, `code/script/DeployTokenZswap.s.sol` | `TestAMM.t.sol`, `TestDeployment.t.sol` | Verified on Anvil |
| Add and remove liquidity, issue LP tokens, support partial and full withdrawal | `AMM.sol`, `LPToken.sol`, `frontend/src/Panels.tsx` | `TestAMM.t.sol`, `TestLPToken.t.sol`, Playwright exchange test | Verified partial and full withdrawal in Foundry, and full withdrawal in the browser |
| Swap tokens using constant-product pricing and charge a fee between 1% and 10% | `AMM.sol`, `frontend/src/market.ts` | `TestAMM.t.sol`, `market.test.ts`, Playwright exchange test | Verified in both directions in Foundry. The pool retains its 3% fee. Swap minimum-output protection is unavailable. |
| List an ERC-721 at a fixed price in Token A or Token B, hold it in escrow, and support purchase or cancellation | `AMM.sol`, `frontend/src/Panels.tsx` | `TestMarketplace.t.sol`, `App.test.tsx`, Playwright exchange test | Verified on Anvil. The browser test buys a Token B listing, lists the asset in Token A, and cancels. Foundry verifies payment in both tokens. |
| Use the ERC-20 token from the Tokenizer project | The current demo deploys `TestTokenA.sol` and `TestTokenB.sol`. | Pending verification of the Tokenizer source or address | Pending |
| Deploy at least two testing ERC-20s and make evaluation tokens available | `DeployTokenZswap.s.sol`, both test token contracts, wallet faucet buttons | `TestDeployment.t.sol`, Playwright exchange test | Verified on Anvil. A public Sepolia deployment is pending. |
| Provide a wallet-compatible browser UI for swaps, liquidity, reserve balances, listings and purchases | `frontend/src/App.tsx`, `frontend/src/wallets.ts`, `frontend/src/useMarket.ts`, `frontend/src/market.ts` | `App.test.tsx`, `market-contract.test.ts`, Playwright exchange and multi-wallet tests | Both official extensions appear once in the same Chromium profile. Automated transaction tests use controlled providers backed by Anvil and verify provider selection, connection rejection, account and network changes, and transactions from the selected wallet. |
| Document deployment, testing, contracts, diagrams, limitations and screenshots | `README.md`, `documentation/contracts.md`, `documentation/screenshots/` | Deployment and browser runs supply the screenshots and verify the documented local flows | Local guide and screenshots available. Sepolia addresses remain pending. |

Wallet-linked profiles and personal transaction history are additional project requirements. They are scheduled after mandatory validation and are currently pending.
