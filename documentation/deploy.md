# TokenZswap deployment guide for evaluators

Run commands from the repository root, next to the Makefile. All three launch modes use Docker without sudo. Check `docker info` and `docker compose version || docker-compose version` first. The host needs no Node.js, Python or Foundry for these modes. Use test wallets only.

| Goal                                             | Command       |
| ------------------------------------------------ | ------------- |
| Open the existing Sepolia exchange               | `make demo`   |
| Deploy and test locally on Anvil                 | `make up`     |
| Create a new Sepolia pool with the project owner | `make deploy` |

For the full evaluation, go to [Anvil setup](#2-deploy-locally-on-anvil) first. Use the existing Sepolia pool to show the public deployment. Both swap directions enforce the minimum output on that pool.

## 1. Open the school demo

You need GNU Make, Docker with Compose, internet access and MetaMask.

```sh
make demo
```

1. Open [TokenZswap](http://127.0.0.1:8080) and click **Connect wallet**.
2. Select **Ethereum Sepolia** (chain ID `11155111`). You need Sepolia ETH for gas.
3. Click **Claim SF2** and **Claim TKB**. Wait for each confirmation.
4. Open **Swap** to inspect the quote, price impact and minimum received amount. Set **Maximum slippage** and verify **Minimum received**. If authorized to trade, approve only the expected amount and confirm the swap separately.

This uses the [existing AMM](https://sepolia.etherscan.io/address/0x88e06FD4e32Dc1e6658C3ac5f0d65aDfA3502DBb). No deployment is required. Other users may have changed the reserves or purchased the demo NFT.

The school manifest points to the protected pool. Check all six addresses in the [README](../README.md#sepolia-demo-addresses) before signing.

## 2. Deploy locally on Anvil

For a repeatable demonstration, use GNU Make, Docker with Compose and a test wallet. Allow network access for the first build. Run this command in a fresh checkout with no running project containers.

```sh
make up
```

Open [TokenZswap](http://127.0.0.1:8080), connect MetaMask and select **Anvil Local**. Use RPC `http://127.0.0.1:8545` and chain ID `31337`. Click **Get local test ETH** if needed, then claim both tokens.

A fresh deployment starts with **10,000 SF2 and 10,000 TKB** in the pool and **NFT #0 listed for 25 TKB**. Use the [two-wallet walkthrough](../README.md#evaluation-walkthrough) to test the exchange.

If the initial NFT has already sold or the local swap panel reports an older AMM, run `make deploy-local` with Anvil running. Reload the page and claim tokens from the new contracts.

Run `make down` to stop Docker services. This discards the in-memory Anvil chain. Sepolia contracts remain available.

## 3. Create a new Sepolia pool only if requested

The protected AMM uses a separate browser checkpoint (v2). The wizard leaves the previous deployment history (v1) intact. If an earlier deployment is unfinished, check pending transactions in MetaMask and resume with its original code before starting a new pool. Keep the same browser profile and URL throughout the new deployment.

The project owner needs Docker with Compose, GNU Make and MetaMask with the **SF2 owner account**, at least **110,000 SF2** and enough Sepolia ETH for 11 transactions. The owner signs on their own device. Never share a private key or recovery phrase.

```sh
make deploy
```

1. Open the [deployment wizard](http://127.0.0.1:4174/) and connect the owner account on Sepolia. Starting the wizard sends no transaction.
2. Review and confirm each step in MetaMask. Wait for confirmation before continuing. The wizard creates the contracts, funds the distributor, seeds the pool and lists NFT #0.
3. When **Deployment verified** appears, click **Download deployment.json**. Keep a backup and stop the wizard with `make deploy-stop`.
4. Back up the existing `frontend/public/deployment.json`, then replace it with the downloaded file.
5. Start the new exchange and open [the local exchange](http://127.0.0.1:8080).

```sh
make frontend-up
```

Check that `/deployment.json` on that URL shows chain ID `11155111` and the new AMM address. Connect a separate test account and verify the initial reserves and listing from section 2.

**Use `make frontend-up` for this new pool.** `make demo` always opens the configured school pool. If deployment is interrupted, follow the [recovery instructions](../README.md#3-confirm-the-11-transactions) before retrying.

### Resume a wallet batch without repeating a transaction

The counter shows the number of confirmed steps. At 8/11, the next receipt is the mint of NFT #0. At 9/11, the next action is approval of the AMM for that NFT. If MetaMask uses an intermediate contract, the wizard checks the collection's mint event and metadata or the exact approval event alongside the transaction sender, value and receipt.

After updating the wizard, run `make deploy`, reload the **same origin** in the same browser profile and reconnect the same owner on Sepolia. Choose **Refresh status**. If the hash is missing after an interrupted request, use **Recover a confirmed or replaced transaction** with the correct confirmed hash from MetaMask. Never repeat a successful mint or deposit. A receipt mismatch requires investigation even if the transaction succeeded.

A delayed receipt or missing transaction details keep the wizard waiting. Normal polling runs every four seconds. Transient read errors trigger another status check every eight seconds. Only the operator can send transactions. For steps 9–11 the wizard can also locate a unique matching NFT event in the latest 128 blocks and verify its receipt. If the RPC lacks logs or multiple candidates exist, check the explorer and use manual recovery. A wrong sender, contract, amount or conflicting block hash must still be investigated.

For a separate deployment at evaluation, complete and back up the previous run first. A fresh browser origin on a trusted device (for example `make deploy WIZARD_PORT=14174`) keeps the new progress separate. Never switch origins midway through a run. Recheck the owner's balances before starting. Each new pool uses a separate 110,000 SF2 and test ETH for gas.
