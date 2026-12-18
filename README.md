# TokenZswap

TokenZswap is a decentralized exchange for **SocialFii42 (SF2)** and **Test Token B (TKB)**. One Solidity contract manages a constant-product liquidity pool and a fixed-price ERC-721 marketplace. Liquidity providers receive transferable TZLP shares. NFT sellers choose their price and receive the entire payment directly from the buyer.

This is an educational 42 project for test assets. The local Anvil deployment includes a funded pool, two token faucets and an NFT in escrow. The [school demo](#school-demo-on-sepolia) uses an existing Sepolia pool. The original [Tokenizer SF2 contract](https://sepolia.etherscan.io/token/0x88198937b1ec5338daae2dfdb30e5b45bd525c82) already exists on Ethereum Sepolia.

[Evaluator deployment guide](documentation/deploy.md) · [Whitepaper](documentation/whitepaper.md) · [School demo](#school-demo-on-sepolia) · [Local setup](#quick-start) · [Evaluation walkthrough](#evaluation-walkthrough) · [Contracts](#how-the-exchange-works) · [Tests](#tests-and-quality-checks) · [Deploy with MetaMask](#deploy-from-another-computer-with-metamask) · [Requirements and bonuses](documentation/requirements.md) · [French course](cours.md)

| Goal                                    | Command       | Result                                                                              |
| --------------------------------------- | ------------- | ----------------------------------------------------------------------------------- |
| Inspect the existing Sepolia pool | `make demo`   | Sepolia exchange on port 8080                                                       |
| Demonstrate all mandatory workflows       | `make up`     | Anvil on port 8545 and the exchange on port 8080                                    |
| Create a separate Sepolia deployment    | `make deploy` | MetaMask deployment wizard on port 4174. Each public transaction requires approval. |

**For a full evaluation, start with [Anvil](#quick-start) and follow the [two-wallet walkthrough](#evaluation-walkthrough).** The public Sepolia pool also supports protected swaps, liquidity and NFT sales. Use Anvil for reproducible starting balances.

## Architecture

React and Material UI render the exchange. [The market service](frontend/src/market.ts) uses ethers.js to read balances and send transaction requests through the selected wallet. [The AMM](code/src/AMM.sol) executes trades, accounts for reserves and holds listed NFTs. The blockchain stores ownership and balances. Nginx serves the application and its configuration. The exchange requires no application server, database or user registration.

![Anvil swap preview for 100 SF2 with both reserves and the minimum received](documentation/screenshots/swap.png)

## School demo on Sepolia

Start in the repository root with GNU Make and permission to use Docker with Compose.

```sh
make demo
```

The Makefile detects `docker compose` or standalone `docker-compose` supporting format 3.4. The version field is retained for standalone Compose. Recent Compose versions may warn that they ignore it. No sudo, host Python, Foundry, Node.js or deployment credentials are needed. Allow network access for the image build and Sepolia.

Open [the exchange](http://127.0.0.1:8080) after the startup check succeeds. Confirm **Ethereum Sepolia** (11155111), connect a test wallet and approve the network switch if prompted. Bring Sepolia ETH for gas, including the first token claims. Use **Claim SF2** and **Claim TKB** to obtain test assets. Each faucet allows one claim of 1,000 tokens per address every three minutes. SF2 distribution depends on the remaining stock. Pool balances, faucet inventory and listings are shared and can change.

The frontend mounts the [Sepolia addresses and ABIs](deployment/sepolia/deployment.json) read-only. The school pool enforces minimum output in both directions. Check **Maximum slippage** and **Minimum received** before approving. Only SF2 was reused. TKB, LP shares, the NFT collection, the distributor and the AMM have new addresses. Old balances and permissions remain on their respective contracts. Startup checks the page and served configuration. It does not start Anvil, overwrite local exports or broadcast transactions. The demo shares the frontend service with `make up`. Reload the browser after switching modes.

Use `make demo FRONTEND_PORT=18080` if port 8080 is busy. Run `make down` to stop the project, including Anvil if already running.

### Sepolia demo addresses

| Contract            | Address on Ethereum Sepolia (11155111)                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| AMM and marketplace | [`0x88e06FD4e32Dc1e6658C3ac5f0d65aDfA3502DBb`](https://sepolia.etherscan.io/address/0x88e06FD4e32Dc1e6658C3ac5f0d65aDfA3502DBb) |
| Token A · SF2       | [`0x88198937B1eC5338dAae2dFDb30E5B45Bd525c82`](https://sepolia.etherscan.io/address/0x88198937B1eC5338dAae2dFDb30E5B45Bd525c82) |
| Token B · TKB       | [`0x49ff94bDAc8470CdE4c800Bd40aC5ea235e0fe1f`](https://sepolia.etherscan.io/address/0x49ff94bDAc8470CdE4c800Bd40aC5ea235e0fe1f) |
| Pool shares · TZLP  | [`0xC213847a27411f4626570223290D94e1ff84E97D`](https://sepolia.etherscan.io/address/0xC213847a27411f4626570223290D94e1ff84E97D) |
| Test NFT collection | [`0xd69c84F189852aFde8f839BEeF56C6a5B86C3c6E`](https://sepolia.etherscan.io/address/0xd69c84F189852aFde8f839BEeF56C6a5B86C3c6E) |
| SF2 distributor     | [`0x1b8Fc8610b22c9827D3B9A9d80F98B02C75D56C7`](https://sepolia.etherscan.io/address/0x1b8Fc8610b22c9827D3B9A9d80F98B02C75D56C7) |

Before the presentation, check [the served manifest](http://127.0.0.1:8080/deployment.json) against this table. With Foundry installed, you can also read the current reserves without a wallet.

```sh
RPC=https://ethereum-sepolia-rpc.publicnode.com
AMM=0x88e06FD4e32Dc1e6658C3ac5f0d65aDfA3502DBb
cast chain-id --rpc-url "$RPC"
cast call "$AMM" 'reserveA()(uint256)' --rpc-url "$RPC"
cast call "$AMM" 'reserveB()(uint256)' --rpc-url "$RPC"
```

Both reserves use 18 decimal places. For example, `10000000000000000000000` represents 10,000 tokens. A successful startup check only verifies the local page and manifest. Check the wallet network, gas, faucet stock and active listings separately.

## Quick start

Run commands from the repository root in a Linux or WSL shell. You need Git, GNU Make and Docker with Compose. Run `docker info` as your regular user to check daemon access. If the machine denies access, use a Docker-enabled workstation. The first build requires internet access. Docker runs Node.js 22.22.0, Foundry 1.7.1, Solidity 0.8.35 and Python 3.12.12. OpenZeppelin and forge-std are included under `code/lib/`.

```sh
git clone https://github.com/Cyrilange/TokenZswap.git
cd TokenZswap
docker info
docker compose version || docker-compose version
make up
```

Open **[http://127.0.0.1:8080](http://127.0.0.1:8080)**. The local setup needs no private key, hosted RPC, database or API account. Docker must be accessible to your user. The Makefile detects the Compose command automatically.

| Local setting    | Default                 | Purpose                                                         |
| ---------------- | ----------------------- | --------------------------------------------------------------- |
| `FRONTEND_PORT`  | `8080`                  | Nginx HTTP port on loopback                                     |
| `ANVIL_PORT`     | `8545`                  | Anvil RPC port on loopback                                      |
| `LOCAL_RPC_URL`  | `http://127.0.0.1:8545` | Container loopback. Setting this explicitly selects host Foundry and Python for a custom local RPC.                    |
| `WALLET_RPC_URL` | `http://127.0.0.1:8545` | Public wallet RPC in the browser manifest, follows `ANVIL_PORT` |

If ports are occupied, run `make up FRONTEND_PORT=18581 ANVIL_PORT=18546`. Keep the same ports in your wallet and test URLs. Use disposable accounts only. Anvil exposes unlocked development accounts and must stay on loopback.

### What starts

1. Compose starts Anvil. Make checks chain ID `31337` before local deployment.
2. [The Foundry script](code/script/DeployTokenZswap.s.sol) deploys the original SF2 code locally, creates TKB, the demo NFT collection, the AMM and the SF2 faucet. The AMM creates its own LP token.
3. The deployer funds the separate distributor with 100,000 SF2, deposits 10,000 SF2 and 10,000 TKB for 10,000 TZLP and lists NFT #0 for 25 TKB.
4. [The exporter](deployment/scripts/export_frontend.py) checks transaction receipts in the chain container. Make copies the validated chain ID, RPC URL, addresses and ABIs to `frontend/public/deployment.json`. Nginx serves this generated file without caching it. React uses ethers.js to read the contracts and request signatures from the selected wallet.

`make up` can reuse a live deployment. `make deploy-local` creates a fresh set of contracts on a running Anvil node and updates the manifest. Reload the page afterward. `make down` stops all project services and discards the in-memory local chain.

## Evaluation walkthrough

Start with a fresh Anvil deployment for the exact figures below. Use two disposable wallet accounts, Alice and Bob, distinct from the deployer. Repeat the funding steps for each. The exercise works with injected browser wallets such as MetaMask.

1. **Connect.** Choose **Connect wallet**, select the extension, then switch to **Anvil Local**. If prompted, add RPC `http://127.0.0.1:8545`, chain ID `31337` and currency `ETH`. The app uses EIP-6963 for wallet discovery and supports legacy EIP-1193 providers.
2. **Fund the accounts.** Choose **Get local test ETH** if the account has less than 0.01 ETH. This sends 1 local ETH after verifying the loopback node is Anvil. Select **Claim SF2** and **Claim TKB**. Each successful claim credits 1,000 tokens. The cooldown is three minutes per wallet and per token. Check both balances in **Wallet**.
3. **Swap as Alice.** On a fresh pool, enter 100 SF2. The preview shows approximately 96.068139 TKB and a minimum of 95.107457 TKB at 1% slippage. Approve the spend if asked, then confirm the swap. Check that the SF2 reserve reaches 10,100. Reverse direction and trade 10 TKB back.
4. **Provide liquidity.** In **Liquidity**, set both maximums to 10. Confirm the approvals and deposit. The pool uses the current reserve ratio. Check **Your LP shares**, withdraw 1 TZLP, then select **Use all LP shares** and withdraw the remainder. Alice's TZLP should return to zero.
5. **Buy and cancel.** In **NFT market**, buy NFT #0 for 25 TKB. Choose **List an NFT**, keep the demo collection address, enter token ID 0, choose SF2 and set a price of 12. Approve the NFT and confirm the listing. Cancel it as Alice. The NFT returns to Alice.
6. **Check a second buyer.** Relist NFT #0 for 12 SF2. Switch to Bob, refresh the pool and buy the listing. Check that Alice receives 12 SF2, Bob owns the NFT and neither reserve changes. The next listing ID changes each time the same NFT is relisted.

An approval and the action it authorizes are separate transactions. Wait for each confirmation. Rejecting the second request can leave an allowance in place. Use **Refresh pool** after another account trades. **Disconnect wallet** ends the app session. Wallet permissions and on-chain approvals remain separate.

![Fixed-price listing for demo NFT 0 payable in TKB](documentation/screenshots/marketplace.png)

### Prove that the NFT market is independent

Pause before and after each NFT action in steps 5 and 6. Run the [read-only checks](#verify-the-result-independently) below. Keep the two reserve values and total TZLP supply for comparison.

| Action | Owner of NFT #0 afterwards | Payment |
| --- | --- | --- |
| Alice buys the initial listing | Alice | 25 TKB to the initial seller |
| Alice lists for 12 SF2 | AMM | None |
| Alice cancels | Alice | None |
| Alice relists | AMM | None |
| Bob buys | Bob | 12 SF2 to Alice |

The same [AMM contract](code/src/AMM.sol) holds the NFT in escrow and enforces the seller's fixed price. It transfers payment directly from buyer to seller. The constant-product formula and 3% swap fee apply only to swaps. With no intervening pool activity, both reserves and total TZLP supply stay unchanged throughout the table.

### Verify the result independently

The following optional checks use host Python and Cast after `make up` with the default ports.

```sh
export ETH_RPC_URL=http://127.0.0.1:8545
AMM=$(python3 -c 'import json; print(json.load(open("frontend/public/deployment.json"))["amm"]["address"])')
NFT=$(python3 -c 'import json; print(json.load(open("frontend/public/deployment.json"))["nft"]["address"])')
cast chain-id
cast call "$AMM" 'reserveA()(uint256)'
cast call "$AMM" 'reserveB()(uint256)'
LP=$(cast call "$AMM" 'lpToken()(address)')
cast call "$LP" 'totalSupply()(uint256)'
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

With 10,000 of each token and 100 SF2 in, the formula uses 97 SF2 to calculate the output. The pool keeps all 100 SF2. The reserve product can grow through fees and rounding. Each calculation uses integer base units. The UI uses bigint and shows up to six fractional digits.

- **Deposits** issue `floor(sqrt(A × B))` shares initially. Later deposits mint proportional shares. The UI supplies spending limits and the contract rounds each amount charged up to the nearest base unit.
- **Withdrawals** burn the caller's shares and release `floor(shares × reserve / totalSupply)` of each token. Redeeming the entire supply empties both accounted reserves.
- **NFT sales** use a separate listing ID and a fixed price. The contract holds the NFT until purchase or seller cancellation. Payment goes from buyer to seller in the same transaction as delivery. A failed transfer reverts the entire sale.
- **Token distribution** preserves the [original Tokenizer implementation](https://github.com/Cyrilange/Tokenizer/blob/1ca0411c5677198870b7753032e44bb71d3b8e5d/code/sources/contract/SocialFii42.sol). Only its owner can mint. The separate [SF2 faucet](code/src/SF2Faucet.sol) transfers existing tokens. TKB has a test-only minting faucet.

See [contract diagrams, events, rounding and limitations](documentation/contracts.md), [Sepolia deployment evidence](documentation/requirements.md#sepolia-deployment-evidence) and the [optional feature review](documentation/requirements.md#optional-subject-bonuses).

## Price impact and transaction history

In **Swap**, enter a valid amount to see the estimated output, the input fee and the price impact before granting any approval. For 100 SF2 against 10,000 SF2 and 10,000 TKB, the preview shows 3 SF2 in fees, 0.96% curve impact and 96.068139 TKB out. The impact compares the average execution rate on the effective input with the pre-trade spot rate, before rounding the output. Set **Maximum slippage** before submitting. The default is 1%. The app sends a minimum output to the AMM, which reverts if execution would deliver less. Anvil and the current Sepolia pool both enforce this protection. A minimum output limits unfavorable execution after a reserve change, but does not prevent transaction ordering or guarantee inclusion.

Open **History** with a connected wallet to read the selected AMM's events. Switch between **Spot price**, **SF2 reserve** and **TKB reserve**. Drag the slider or use its arrow keys to inspect a block close. Select **My wallet** to limit the transaction list to your activity. Select a transaction type to narrow the results. NFT purchases include the seller. Expand a row to see the hash and addresses, with an explorer link on Sepolia.

![Anvil price chart and filtered swap history](documentation/screenshots/history.png)

Each request covers up to 2,000 blocks. **Older blocks**, **Newer blocks** and **Latest** change the range. List filters leave the pool chart unchanged. A quiet range can have no events and a flat chart. Wallet approvals, faucet claims and failed transactions are outside the AMM event log. Historical availability depends on the wallet RPC. When logs are available but historical reserve reads fail, the list remains visible. No indexer or new contract deployment is required.

## Tests and quality checks

For the developer test suite, use Node.js 22.22.0, Python 3.10+ and Foundry 1.7.1 to match CI. Run the following from the root.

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

`make test` runs `make test-contracts`, `make test-deployment`, `make test-frontend` and `make test-etherscan`. Forge checks the financial formulas, revert paths, access control, events, escrow, and randomized operation sequences. Python tests check manifest generation, wallet bundle generation and the demo startup checks. Vitest and Testing Library cover the wallet, forms and transaction lifecycle. Forge coverage excludes test harnesses. Frontend coverage excludes test files and both React bootstrap files. Playwright exercises the exchange in Chromium.

### Browser tests

```sh
(cd frontend && npx playwright install chromium)
make up
make test-e2e
```

Playwright uses controlled injected wallets and a real disposable Anvil node. It spends test tokens and consumes the seed listing. Start with a fresh deployment. To repeat on a running node, run `make deploy-local` before `make test-e2e`. Never point this suite at a public RPC.

For custom ports, use `FRONTEND_URL=http://127.0.0.1:18581 ANVIL_RPC_URL=http://127.0.0.1:18546 make test-e2e`. To regenerate the screenshots, set `SCREENSHOT_DIR=../documentation/screenshots` for the test command. For frontend development run `npm --prefix frontend run dev` after deploying locally.

## Ethereum Sepolia

**For the existing school pool, use [make demo](#school-demo-on-sepolia).** The following instructions create a separate deployment.

The target public network is Ethereum Sepolia, chain ID `11155111`. The script reuses the [original SF2 token](https://sepolia.etherscan.io/token/0x88198937b1ec5338daae2dfdb30e5b45bd525c82) at `0x88198937B1eC5338dAae2dFDb30E5B45Bd525c82`. It checks the symbol and decimals. The deploying wallet needs **110,000 existing SF2** for the pool and faucet, plus Sepolia ETH for gas. No SF2 mint is requested. TKB, the AMM, TZLP, the NFT collection and the SF2 distributor receive new addresses.

### Deploy from another computer with MetaMask

Use one deployment method per pool. This browser workflow uses the same four contract creation bytecodes and seven calls as the Forge script. It runs locally on the computer with your test wallet. It needs Docker with Compose, GNU Make and an injected MetaMask extension. No host Node.js, npm, Foundry, private key export or RPC credentials are required.

#### 1. Prepare for a live evaluation

If the pool is already deployed, skip to step 4 with your saved `deployment.json`. A new deployment consumes another 110,000 SF2 and creates a different exchange. For a rehearsal with disposable assets, use the [local walkthrough](#evaluation-walkthrough).

Use a trusted computer with internet access and your dedicated Sepolia test wallet. You can show the exchange on a school computer using only the public manifest. Keep the deployer wallet on your own device. Check that the SF2 owner has 110,000 SF2 and enough Sepolia ETH for 11 transactions. Evaluators need their own Sepolia ETH.

For a fresh checkout, run these commands.

```sh
git clone https://github.com/Cyrilange/TokenZswap.git
cd TokenZswap
```

For an existing checkout, run `git pull --ff-only` on the intended deployment branch. Check that the selected revision contains the two-argument swap functions and the matching wallet bundle.

#### Optional Etherscan check before deploying

Use Node.js 22.22.0 on a trusted computer. Create `.env` next to the root `Makefile` using [.env.example](.env.example) as a template. Set `ETHERSCAN_API_KEY` to your own [Etherscan API key](https://etherscan.io/myapikey). Keep this file local. Never prefix the key with `VITE_`, put it in a frontend file or add wallet secrets. An exported `ETHERSCAN_API_KEY` takes precedence.

```sh
make check-etherscan
```

Expect **Sepolia API access and local source hashes checked.** This command checks the Solidity files against the pinned build and makes one read-only Etherscan V2 request for SF2. It does not publish code or test a future submission. If access fails, check your key, connection and quota. The wallet page runs independently. You can leave the key on this computer and transfer only the public manifest back here after deployment.

#### 2. Start the deployment page

```sh
make deploy
```

Docker installs locked dependencies and builds the wizard in a Node image. An unprivileged Nginx container serves only the static page and its assets on loopback. **Starting the server sends no transaction.** The command returns once the page is ready. Stop only the wizard with `make deploy-stop`. If port 4174 is busy, choose `make deploy WIZARD_PORT=14174` before starting and keep that port for recovery.

Without Docker, a computer with Node.js 22.22.0 and npm can run the wizard in the foreground from the repository root.

```sh
npm --prefix frontend ci --no-fund --no-audit
npm --prefix frontend run sepolia
```

Open **[http://127.0.0.1:4174/](http://127.0.0.1:4174/)** in the regular browser profile with MetaMask. Select Ethereum Sepolia (`11155111`) and the SF2 owner account. Click **Connect wallet**, then **MetaMask**. Check the displayed account, balances and SF2 contract against the details above. No transaction prompt is expected yet.

#### 3. Confirm the 11 transactions

Click **Review step 1 in MetaMask**. Check each request against this table before confirming. Wait for the confirmation counter to advance before requesting the next step. Click the transaction hash to show its receipt on Sepolia Etherscan.

| Steps | Request                                                  | What to check                                                                |
| ----- | -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1–4   | Create TKB, the demo collection, AMM and SF2 distributor | Each request deploys a new contract. The AMM creates its own LP token.       |
| 5     | Fund the distributor                                     | Transfer exactly 100,000 SF2 to the address confirmed in step 4.             |
| 6–7   | Authorize the AMM                                        | Approve exactly 10,000 SF2 and 10,000 TKB for the AMM from step 3.           |
| 8     | Seed the pool                                            | Deposit 10,000 of each token in exchange for 10,000 TZLP.                    |
| 9–11  | Create, approve and list NFT #0                          | Mint to the owner, approve escrow for this NFT alone and list it for 25 TKB. |

Every **Review step** button requests one public transaction. Check the network and amounts in MetaMask. All requests send zero native ETH and require test ETH for fees. Never enter a seed phrase or key into the page. A partial deployment persists on-chain. To resume, reconnect from the same browser profile. The page saves public hashes and a pending-signature marker in local storage and verifies transaction inputs and receipts on reload. If a wallet request was interrupted or replaced, use the recovery panel with the confirmed hash from MetaMask activity. Only clear a signature request after checking that no transaction was submitted. Do not retry from a new profile or run a second deployment in parallel.

If the server stops, run `make deploy` with the same port and reopen the exact same URL. Keep port 4174 free. Switching from `127.0.0.1` to `localhost` changes the browser storage origin.

#### 4. Open the exchange and demonstrate the result

After **Deployment verified**, click **Download deployment.json**. Keep a backup for future evaluations. Run `make deploy-stop` (Ctrl+C for the optional npm workflow). Copy the downloaded file to `frontend/public/deployment.json`, creating the directory if needed.

For optional source verification on the computer with the Etherscan key, check all six addresses in `frontend/public/deployment.json`, including the reused SF2 address, against your deployment. Use the same Git revision you deployed. Run the following command once the contracts appear on Sepolia Etherscan.

```sh
make verify-sepolia
```

This explicitly submits the Solidity sources, compiler settings and constructor arguments to [Etherscan V2](https://docs.etherscan.io/api-reference/endpoint/verifysourcecode) for TKB, TestNFT, AMM, its LP token and SF2Faucet. The original SF2 is reused and excluded. No wallet signature or gas is involved. Follow the printed links and check each **Contract** tab. An existing verification is reported separately. If indexing is delayed or a job times out, retry the same command with the same manifest. Do not redeploy. Source verification does not establish contract security.

Without Make, run `npm --prefix frontend ci` once, then `node frontend/scripts/verify-sepolia.mjs check` before deployment and `node frontend/scripts/verify-sepolia.mjs verify` afterwards. Both commands also support the manifest generated by the Foundry workflow below.

To open the exchange, run this from the repository root.

```sh
make frontend-up
```

Open [the exchange](http://127.0.0.1:8080). Check `/deployment.json` on that server against your saved addresses and chain ID. Connect a separate test account on Sepolia. Before any trades, show the 10,000 SF2 / 10,000 TKB pool and NFT #0 listed for 25 TKB. Claim SF2 and TKB, perform a small swap and show the updated reserves and transaction receipt. Public state can change between demos.

Keep a backup before switching modes. `make up` can replace the active manifest with Anvil addresses. `make demo` always selects the school pool even if you have downloaded a different manifest. The Foundry commands below use a separate broadcast record that the browser does not create.

The wallet app is built separately from the exchange. Its [public bundle](frontend/sepolia/contracts.json) is generated by `make wallet-bundle` on a Foundry workstation. After contract changes, rebuild it with the pinned compiler. CI checks the file and [verification settings](deployment/verification.json) against the build using `python3 -B deployment/scripts/wallet_bundle.py --check`. Vitest excludes both React bootstrap files. Playwright exercises the exchange in Chromium. CI also checks the HTTP response of the deployment wizard. The [wallet tests](frontend/sepolia/deployment.test.tsx) use controlled providers and never request real signatures.

### Deploy with a Foundry keystore

The following commands are for an authorized public testnet deployment only. Import a dedicated test signer into the encrypted Foundry keystore interactively. Set `SEPOLIA_RPC_URL` privately in the shell. Keep credentials out of Git and browser configuration.

```sh
cast wallet import tokenzswap-sepolia --interactive
export SEPOLIA_ACCOUNT=tokenzswap-sepolia
make deploy-sepolia
make up-sepolia
```

`make deploy-sepolia` broadcasts transactions. `make up-sepolia` reads the confirmed local broadcast record and starts the frontend. The public wallet endpoint `SEPOLIA_WALLET_RPC` defaults to `https://ethereum-sepolia-rpc.publicnode.com` and must be an HTTPS origin without credentials or a path. Record the successful deployment addresses and explorer links before sharing the app. Each evaluator needs Sepolia ETH for gas.

## Troubleshooting and limitations

| Symptom                                    | Action                                                                                                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Wallet is missing or access is denied      | Enable the extension for this site, choose **Check again**, or use **Renew wallet access** after error 4100.                                                                   |
| Wallet shows the wrong chain or stale data | Check the RPC and chain ID against `/deployment.json`. Reload after changing deployments. Use a fresh disposable account if a reset chain conflicts with cached wallet nonces. |
| Swaps are disabled | Check the chain ID. Check the AMM address and reload the current manifest. Older single-argument swap ABIs are blocked. On Anvil, run `make deploy-local` to replace an older deployment in the manifest, then reload and claim fresh tokens. |
| A deposit seems to have no effect          | Check that the deposit itself confirmed after both token approvals. Select **Refresh pool** and check **Your LP shares**.                                                      |
| The NFT purchase button is unavailable     | The seller sees **Cancel listing**. Use a second account with enough of the requested token and test ETH. Check that the listing is still active.                              |
| The SF2 faucet is empty                    | Transfer existing SF2 directly to the **sf2Faucet** address from the manifest. The initial inventory covers 100 claims.                                                        |
| The demo listing is gone                   | The current owner can relist it. For a fresh local exercise, deploy again and reload.                                                                                          |
| A small trade or withdrawal reverts        | A result rounded down to zero is rejected. Try a larger amount and check reserves, approvals and balances.                                                                     |

New AMM deployments enforce a user-selected minimum output, with a default tolerance of 1% and a maximum of 50%. They have no deadline. Slippage protection does not prevent transaction ordering or guarantee execution. Fee-on-transfer and rebasing tokens are unsupported. Verify collection addresses before buying. Direct transfers to the AMM can strand assets. The contracts have not been independently audited. Use test assets only.

## Vercel hosting and CI/CD

Vite copies [the active public manifest](frontend/public/deployment.json) into the static build. Local Anvil deployments can overwrite this tracked file. The Docker bind mount used by `make demo` has no effect on a Vercel build.

Before publishing the school exchange, run this check in the checkout used for the build.

```sh
cmp frontend/public/deployment.json deployment/sepolia/deployment.json
```

A successful comparison produces no output. If the files differ, inspect the network and addresses before publishing. Keep a backup of any custom deployment. The school build should include the Sepolia manifest in `frontend/public/deployment.json`. Check the hosted `/deployment.json` after publication. Only public addresses, ABIs and a public RPC URL belong in this file.

Create a Vercel project linked to this GitHub repository and set its root directory to `frontend`. Keep the framework preset as Vite. Add these GitHub Actions repository secrets under **Settings → Secrets and variables → Actions**.

| Secret              | Where to find it                                     |
| ------------------- | ---------------------------------------------------- |
| `VERCEL_TOKEN`      | Create a deployment token in Vercel account settings |
| `VERCEL_ORG_ID`     | Vercel team or account ID from project settings      |
| `VERCEL_PROJECT_ID` | Project ID from project settings                     |

Once these secrets are configured, pushes to `main` run formatting, lint, type checks, tests, and a production build before deploying to the Vercel production domain. Pushes to `preview/*` and pull requests targeting `main` from branches in this repository create preview deployments. Pull requests from forks do not receive Vercel credentials. The workflow pins Vercel CLI to version `69.1.0` and uses Vercel's prebuilt deployment flow. No Etherscan or wallet credentials are needed by the hosted site.

If `vercel pull` fails, open the **Diagnose Vercel project access** step. It reports HTTP status codes for user, team, and project lookups using the workflow token. A `200` for the project confirms direct API access. When the API identifies a credential or permission problem, the step reports a fixed explanation. Compare the three results before changing credentials. The step omits response bodies and leaves the original failure visible.
