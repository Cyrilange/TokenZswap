# TokenZswap

TokenZswap is a decentralized exchange for **SocialFii42 (SF2)** and **Test Token B (TKB)**. One Solidity contract manages a constant-product liquidity pool and a fixed-price ERC-721 marketplace. Liquidity providers receive transferable TZLP shares. NFT sellers choose their price and receive the entire payment directly from the buyer.

This is an educational 42 project for test assets. The local Anvil deployment includes a funded pool, two token faucets and an NFT in escrow. **The public TokenZswap deployment is pending.** The original [Tokenizer SF2 contract](https://sepolia.etherscan.io/token/0x88198937b1ec5338daae2dfdb30e5b45bd525c82) already exists on Ethereum Sepolia.

[Quick start](#quick-start) · [Evaluation walkthrough](#evaluation-walkthrough) · [Contracts](#how-the-exchange-works) · [Tests](#tests-and-quality-checks) · [Sepolia](#ethereum-sepolia) · [Requirements](documentation/requirements.md)

![Anvil swap preview for 100 SF2 with both pool reserves visible](documentation/screenshots/swap.png)

## Quick start

Run commands from the repository root in a Linux or WSL shell. You need Git, GNU Make, Python 3.10+, Docker with Compose, and [Foundry](https://getfoundry.sh/) on the host. The tested toolchain uses Foundry 1.7.1 and Solidity 0.8.35. Foundry downloads the compiler on first use. OpenZeppelin and forge-std are included under `code/lib/`. The frontend runs in Docker. Local Node.js is only needed for frontend development and tests.

```sh
git clone https://github.com/Cyrilange/TokenZswap.git
cd TokenZswap
forge --version
cast --version
docker compose version
make up
```

Open **[http://127.0.0.1:8080](http://127.0.0.1:8080)**. The local setup needs no private key, hosted RPC, database or API account. Docker must be accessible to your user. On a workstation with standalone Compose supporting file format 3.8, use `make up COMPOSE='docker-compose -f deployment/compose.yaml'` and pass the same override to `make down`.

| Local setting | Default | Purpose |
| --- | --- | --- |
| `FRONTEND_PORT` | `8080` | Nginx HTTP port on loopback |
| `ANVIL_PORT` | `8545` | Anvil RPC port on loopback |
| `LOCAL_RPC_URL` | `http://127.0.0.1:8545` | Used by Forge and Cast, follows `ANVIL_PORT` |
| `WALLET_RPC_URL` | `http://127.0.0.1:8545` | Public wallet RPC in the browser manifest, follows `ANVIL_PORT` |

If ports are occupied, run `make up FRONTEND_PORT=18581 ANVIL_PORT=18546`. Keep the same ports in your wallet and test URLs. Use disposable accounts only. Anvil exposes unlocked development accounts and must stay on loopback.

### What starts

1. Compose starts Anvil. Make checks chain ID `31337` before local deployment.
2. [The Foundry script](code/script/DeployTokenZswap.s.sol) deploys the original SF2 code locally, creates TKB, the demo NFT collection, the AMM and the SF2 faucet. The AMM creates its own LP token.
3. The deployer deposits 10,000 SF2 and 10,000 TKB for 10,000 TZLP, funds the separate distributor with 100,000 SF2 and lists NFT #0 for 25 TKB.
4. [The exporter](deployment/scripts/export_frontend.py) checks transaction receipts and writes chain ID, RPC URL, addresses and ABIs to `frontend/public/deployment.json`. Nginx serves this generated file without caching it. React uses ethers.js to read the contracts and request signatures from the selected wallet.

`make up` can reuse a live deployment. `make deploy-local` creates a fresh set of contracts on a running Anvil node and updates the manifest. Reload the page afterward. `make down` stops both services and discards the in-memory local chain.

## Evaluation walkthrough

Use two disposable wallet accounts, Alice and Bob, distinct from the deployer. Repeat the funding steps for each. The exercise works with injected browser wallets such as MetaMask.

1. **Connect.** Choose **Connect wallet**, select the extension, then switch to **Anvil Local**. If prompted, add RPC `http://127.0.0.1:8545`, chain ID `31337` and currency `ETH`. The app uses EIP-6963 for wallet discovery and supports legacy EIP-1193 providers.
2. **Fund the accounts.** Choose **Get local test ETH** if the account has less than 0.01 ETH. This sends 1 local ETH after verifying the loopback node is Anvil. Select **Claim SF2** and **Claim TKB**. Each successful claim credits 1,000 tokens. The cooldown is three minutes per wallet and per token. Check both balances in **Wallet**.
3. **Swap as Alice.** On a fresh pool, enter 100 SF2. The preview shows approximately 96.068139 TKB. Approve the spend if asked, then confirm the swap. Check that the SF2 reserve reaches 10,100. Reverse direction and trade 10 TKB back.
4. **Provide liquidity.** In **Liquidity**, set both maximums to 10. Confirm the approvals and deposit. The pool uses the current reserve ratio. Check **Your LP shares**, withdraw 1 TZLP, then select **Use all LP shares** and withdraw the remainder. Alice's TZLP should return to zero.
5. **Buy and cancel.** In **NFT market**, buy NFT #0 for 25 TKB. Choose **List an NFT**, keep the demo collection address, enter token ID 0, choose SF2 and set a price of 12. Approve the NFT and confirm the listing. Cancel it as Alice. The NFT returns to Alice.
6. **Check a second buyer.** Relist NFT #0 for 12 SF2. Switch to Bob, refresh the pool and buy the listing. Check that Alice receives 12 SF2, Bob owns the NFT and neither reserve changes. The next listing ID changes each time the same NFT is relisted.

An approval and the action it authorizes are separate transactions. Wait for each confirmation. Rejecting the second request can leave an allowance in place. Use **Refresh pool** after another account trades. **Disconnect wallet** ends the app session. Wallet permissions and on-chain approvals remain separate.

![Fixed-price listing for demo NFT 0 payable in TKB](documentation/screenshots/marketplace.png)

### Verify the result independently

Use the addresses from the active deployment. These read-only commands work after `make up` with the default ports.

```sh
export ETH_RPC_URL=http://127.0.0.1:8545
AMM=$(python3 -c 'import json; print(json.load(open("frontend/public/deployment.json"))["amm"]["address"])')
NFT=$(python3 -c 'import json; print(json.load(open("frontend/public/deployment.json"))["nft"]["address"])')
cast chain-id
cast call "$AMM" 'reserveA()(uint256)'
cast call "$AMM" 'reserveB()(uint256)'
cast call "$AMM" 'lpToken()(address)'
cast call "$NFT" 'ownerOf(uint256)(address)' 0
```

Both ERC-20s use 18 decimal places. Divide raw reserve values by 10¹⁸ for display. Before the first purchase, the NFT owner is the AMM. After a successful purchase or cancellation, it is the buyer or returning seller.

## How the exchange works

The [AMM](code/src/AMM.sol) stores two reserves. For each trade, let `x` be the input reserve and `y` the output reserve. The contract prices the swap using the constant-product curve and retains a **3% input fee** for liquidity providers.

```text
effective = floor(input × 97 / 100)
output    = floor(effective × y / (x + effective))
newX      = x + input
newY      = y - output
```

With 10,000 of each token and 100 SF2 in, 97 SF2 contributes to pricing. The pool keeps all 100 SF2. The reserve product can grow through fees and rounding. Each calculation uses integer base units. The UI uses bigint and shows up to six fractional digits.

- **Deposits** issue `floor(sqrt(A × B))` shares initially. Later deposits mint proportional shares. The UI supplies spending limits and the contract rounds each amount charged up to the nearest base unit.
- **Withdrawals** burn the caller's shares and release `floor(shares × reserve / totalSupply)` of each token. Redeeming the entire supply empties both accounted reserves.
- **NFT sales** use a separate listing ID and a fixed price. The contract holds the NFT until purchase or seller cancellation. Payment goes from buyer to seller in the same transaction as delivery. A failed transfer reverts the entire sale.
- **Token distribution** preserves the [original Tokenizer implementation](https://github.com/Cyrilange/Tokenizer/blob/1ca0411c5677198870b7753032e44bb71d3b8e5d/code/sources/contract/SocialFii42.sol). Only its owner can mint. The separate [SF2 faucet](code/src/SF2Faucet.sol) transfers existing tokens. TKB has a test-only minting faucet.

See [contract diagrams, events, rounding and limitations](documentation/contracts.md) and [the verification matrix](documentation/requirements.md).

## Tests and quality checks

Use Node.js 22.22.0 to match CI. Run the following from the root.

```sh
npm --prefix frontend ci
make test
(cd code && forge fmt --check && forge build --sizes)
(cd code && forge test --fuzz-runs 1024 && forge coverage --exclude-tests)
npm --prefix frontend run lint
npm --prefix frontend run format:check
npm --prefix frontend run coverage
npm --prefix frontend run build
npm --prefix frontend audit --audit-level=high
```

`make test` runs `make test-contracts`, `make test-deployment` and `make test-frontend`. Forge checks the financial formulas, revert paths, access control, events, escrow, and randomized operation sequences. Python tests check manifest generation. Vitest and Testing Library cover the wallet, forms and transaction lifecycle. Forge coverage excludes test harnesses. Frontend coverage excludes test files and the React bootstrap in `main.tsx`, exercised through Playwright.

### Browser tests

```sh
(cd frontend && npx playwright install chromium)
make up
make test-e2e
```

Playwright uses controlled injected wallets and a real disposable Anvil node. It spends test tokens and consumes the seed listing. Start with a fresh deployment. To repeat on a running node, run `make deploy-local` before `make test-e2e`. Never point this suite at a public RPC.

For custom ports, use `FRONTEND_URL=http://127.0.0.1:18581 ANVIL_RPC_URL=http://127.0.0.1:18546 make test-e2e`. To regenerate the screenshots, set `SCREENSHOT_DIR=../documentation/screenshots` for the test command. For frontend development run `npm --prefix frontend run dev` after deploying locally.

## Ethereum Sepolia

The target public network is Ethereum Sepolia, chain ID `11155111`. The script reuses the [original SF2 token](https://sepolia.etherscan.io/token/0x88198937b1ec5338daae2dfdb30e5b45bd525c82) at `0x88198937B1eC5338dAae2dFDb30E5B45Bd525c82`. It checks the symbol and decimals. The deploying wallet needs **110,000 existing SF2** for the pool and faucet, plus Sepolia ETH for gas. No SF2 mint is requested. TKB, the AMM, TZLP, the NFT collection and the SF2 distributor receive new addresses.

The following commands are for an authorized public testnet deployment only. Import a dedicated test signer into the encrypted Foundry keystore interactively. Set `SEPOLIA_RPC_URL` privately in the shell. Keep credentials out of Git and browser configuration.

```sh
cast wallet import tokenzswap-sepolia --interactive
export SEPOLIA_ACCOUNT=tokenzswap-sepolia
make deploy-sepolia
make up-sepolia
```

`make deploy-sepolia` broadcasts transactions. `make up-sepolia` reads the confirmed local broadcast record and starts the frontend. The public wallet endpoint `SEPOLIA_WALLET_RPC` defaults to `https://ethereum-sepolia-rpc.publicnode.com` and must be an HTTPS origin without credentials or a path. Record the successful deployment addresses and explorer links before sharing the app. Each evaluator needs Sepolia ETH for gas.

## Troubleshooting and limitations

| Symptom | Action |
| --- | --- |
| Wallet is missing or access is denied | Enable the extension for this site, choose **Check again**, or use **Renew wallet access** after error 4100. |
| Wallet shows the wrong chain or stale data | Check the RPC and chain ID against `/deployment.json`. Reload after changing deployments. Use a fresh disposable account if a reset chain conflicts with cached wallet nonces. |
| The SF2 faucet is empty | Transfer existing SF2 directly to the **sf2Faucet** address from the manifest. The initial inventory covers 100 claims. |
| The demo listing is gone | The first buyer can relist it. For a fresh local exercise, deploy again and reload. |
| A small trade or withdrawal reverts | A result rounded down to zero is rejected. Try a larger amount and check reserves, approvals and balances. |

Swaps have no minimum output or deadline. Quoted output can change before inclusion. Fee-on-transfer and rebasing tokens are unsupported. Verify collection addresses before buying. Direct transfers to the AMM can strand assets. The contracts have not been independently audited. Use test assets only.
