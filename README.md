# TokenZswap

TokenZswap is a constant-product AMM for the 42 exercise. Its Solidity contract manages one ERC-20 pair, issues ERC-20 liquidity shares, and escrows ERC-721 collectibles for fixed-price sales in either pool token. The React and Material UI frontend sends transactions through an injected Ethereum wallet using ethers.js.

## Run the application

Install Foundry, Python 3.10 or later, and Docker with Compose. Run `make up` from the repository root and open `http://127.0.0.1:8080`. Use `make down` to stop the disposable local stack. `FRONTEND_PORT` and `ANVIL_PORT` can override the default ports. If your installation uses the standalone Compose command, pass `COMPOSE='docker-compose -f deployment/compose.yaml'` to Make.

Choose **Connect wallet**, then select MetaMask, Trust Wallet, or another installed Ethereum wallet. The picker uses [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) to detect multiple extensions in the same browser and supports older EIP-1193 injections. To change wallets, click the connected wallet in the header and choose another. Only the selected wallet receives account and transaction requests.

If the picker reports that MetaMask is missing, verify that the extension is enabled in the same browser profile and can access the TokenZswap site. Reload the page after changing browser permissions. Use **Check again** to refresh the list while the picker is open.

The **Wallet** tab shows the connected address, native ETH, both pool tokens, and LP shares on the deployment network. Use **Track token** to view another ERC-20's balance by contract address. Tracked addresses are kept for the current page session and balances follow the active account.

Select or add `Anvil Local` in the wallet, with chain ID `31337`, RPC `http://127.0.0.1:8545`, and currency symbol `ETH`. The wallet needs a disposable account funded with local test ETH. Use **Claim TKA** or **Claim TKB** to test a transaction and confirm that the token balance updates. The first demo listing costs **25 TKB** and a different wallet can buy it. This setup uses browser-injected wallets. Connecting a separate mobile wallet via QR code would require a WalletConnect integration and a reachable RPC and application URL.

If the wallet denies access with error `4100`, use **Renew wallet access** and review the account and network in the wallet's permissions for the TokenZswap page. Then repeat the claim. A dollar value displayed by the wallet is separate from transaction permission and gas availability on the selected network.

For a fresh local wallet, select **Get local test ETH** in the faucet panel. The app verifies the loopback RPC is Anvil and sends 1 test ETH from its first unlocked development account to the connected account. The button is available for loopback Anvil deployments. To fund a local wallet from the terminal, set `EVALUATOR_ADDRESS` to its public address and run the following command.

```sh
cast send "$EVALUATOR_ADDRESS" --value 1ether --unlocked \
  --from 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 --rpc-url http://127.0.0.1:8545
```

Foundry's confirmed broadcast generates a public `deployment.json` file with the network, contract addresses, and ABIs. The browser gets this file from the frontend service and sends reads and writes directly through the injected wallet.

## Screenshots

![Swap preview and live reserves on Anvil](documentation/screenshots/swap.png)

![Fixed-price NFT listing on Anvil](documentation/screenshots/marketplace.png)

## Run the contracts locally

Install Foundry and Docker with the Compose plugin, then run these commands from the repository root.

```sh
make test-contracts
make chain-up
make deploy-local
```

Compose starts Anvil at `http://127.0.0.1:8545` with chain ID `31337`. The deployment prints the AMM, both pool tokens, the LP token, and the demo NFT addresses. It deposits 10,000 TKA and 10,000 TKB, then lists NFT `0` for 25 TKB as listing `0`. `ANVIL_PORT` can override the default port. `make chain-down` removes the disposable chain and its in-memory state.

To buy the demo NFT using another Anvil wallet, set `AMM_ADDRESS`, `TOKEN_B_ADDRESS`, and `NFT_ADDRESS` to the printed addresses. The wallet below is Anvil's second pre-funded account.

```sh
export ETH_RPC_URL=http://127.0.0.1:8545
export BUYER=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
cast send "$TOKEN_B_ADDRESS" 'faucet()' --from "$BUYER" --unlocked
cast send "$TOKEN_B_ADDRESS" 'approve(address,uint256)' "$AMM_ADDRESS" 25000000000000000000 --from "$BUYER" --unlocked
cast send "$AMM_ADDRESS" 'buyNFT(uint256)' 0 --from "$BUYER" --unlocked
cast call "$NFT_ADDRESS" 'ownerOf(uint256)(address)' 0
```

Both ERC-20s issue 1,000 test tokens per faucet claim, with a three-minute cooldown for each wallet on each token. Wallets need native test ETH for gas on Sepolia. See [Ethereum network and faucet information](https://ethereum.org/developers/docs/networks/#sepolia).

## Deploy to Ethereum Sepolia

Import a funded Sepolia-only signer into Foundry's encrypted keystore. Set your Sepolia RPC URL in `SEPOLIA_RPC_URL` and use the signer alias as `SEPOLIA_ACCOUNT`.

```sh
cast wallet import tokenzswap-sepolia --interactive
export SEPOLIA_ACCOUNT=tokenzswap-sepolia
make deploy-sepolia
make up-sepolia
```

The deployment target checks chain ID `11155111` before sending transactions. Save the addresses printed by a successful deployment with its Explorer links. `make up-sepolia` serves the confirmed Sepolia deployment without starting Anvil or sending more transactions. `SEPOLIA_WALLET_RPC` is the public HTTPS RPC exposed to browser wallets and can be set independently of the Foundry RPC in `SEPOLIA_RPC_URL`. Set it only to an endpoint that does not require credentials.

## Repository guide

| Path | Contents |
| --- | --- |
| [`code/`](code/) | Solidity contracts, vendored libraries, Foundry tests, and deployment script |
| [`frontend/`](frontend/) | React, Material UI and ethers.js application with Vitest and Playwright tests |
| [`deployment/`](deployment/) | Docker Compose for the local chain |
| [`documentation/contracts.md`](documentation/contracts.md) | System and escrow diagrams, contract behavior, and known limitations |
| [`documentation/requirements.md`](documentation/requirements.md) | Subject requirements and verification status |
| [`.github/workflows/`](.github/workflows/) | Contract and frontend checks on pushes and pull requests |

## Test the frontend

Install Node.js 22.12 or later within the 22.x release line. Run `npm --prefix frontend ci`, then `make test` for both contract and frontend tests. For browser tests, install Chromium with `npm exec --prefix frontend -- playwright install chromium`, start the local application with `make up`, and run `make test-e2e`. The browser test spends evaluation tokens and buys the seed listing. Run `make deploy-local` before repeating it on an existing node. `FRONTEND_URL` and `ANVIL_RPC_URL` can override the test target URLs.

The remaining submission work includes wallet-linked profile registration and purchase history with FastAPI and PostgreSQL, confirmation of the Tokenizer project token, interactive verification with the MetaMask extension, and a public Sepolia deployment.
