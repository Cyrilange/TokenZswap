import {
  ZeroAddress,
  Interface,
  getCreateAddress,
  isHexString,
  parseEther,
} from 'ethers';
import { address, walletState } from '../src/market';
import type { Deployment, Wallet } from '../src/market';
import contracts from './contracts.json';

export const sf2 = '0x88198937B1eC5338dAae2dFDb30E5B45Bd525c82';
const chain = 11155111;
const reserve = parseEther('10000');
const stock = parseEther('100000');
const uri =
  'data:application/json;utf8,{"name":"TokenZswap Demo NFT","description":"TokenZswap marketplace demo"}';
const creates = ['tokenB', 'nft', 'amm', 'sf2Faucet'] as const;
type Asset = keyof typeof contracts;
type Addresses = Partial<Record<Asset, string>>;
type Order = { to?: string; data: string };
type Receipt = {
  status: string;
  contractAddress: string | null;
  transactionHash: string;
  blockHash: string;
  logs?: { address: string; topics: string[]; data: string }[];
};
type Transaction = {
  from: string;
  to: string | null;
  input: string;
  value: string;
  nonce: string;
  blockHash: string;
  hash: string;
};

export const steps = [
  'Deploy TKB · 1,000,000 to your account',
  'Deploy the demo NFT collection',
  'Deploy the SF2 / TKB pool and LP token',
  'Deploy the SF2 faucet',
  'Transfer 100,000 SF2 to the faucet',
  'Approve 10,000 SF2 for the pool',
  'Approve 10,000 TKB for the pool',
  'Deposit 10,000 SF2 and 10,000 TKB',
  'Mint NFT #0 to your account',
  'Approve the pool to escrow NFT #0',
  'List NFT #0 for 25 TKB',
];

/** Reject a missing dependency before encoding any wallet request. */
function required(value?: string) {
  if (!value) throw new Error('Missing confirmed contract address.');
  return address(value);
}

/** Encode the next Forge-equivalent transaction using confirmed addresses only. */
export function order(index: number, account: string, known: Addresses): Order {
  if (index < creates.length) {
    const asset = creates[index];
    const artifact = contracts[asset];
    const args =
      asset === 'tokenB'
        ? [parseEther('1000000')]
        : asset === 'amm'
          ? [sf2, required(known.tokenB)]
          : asset === 'sf2Faucet'
            ? [sf2]
            : [];
    return {
      data:
        artifact.bytecode +
        new Interface(artifact.abi).encodeDeploy(args).slice(2),
    };
  }
  const pool = required(known.amm);
  const calls: [Asset, string, unknown[]][] = [
    ['tokenA', 'transfer', [required(known.sf2Faucet), stock]],
    ['tokenA', 'approve', [pool, reserve]],
    ['tokenB', 'approve', [pool, reserve]],
    ['amm', 'addLiquidity', [reserve, reserve]],
    ['nft', 'safeMint', [account, uri]],
    ['nft', 'approve', [pool, 0n]],
    [
      'amm',
      'listNFT',
      [required(known.nft), 0n, required(known.tokenB), parseEther('25')],
    ],
  ];
  const [asset, method, args] = calls[index - creates.length];
  return {
    to: required(known[asset]),
    data: new Interface(contracts[asset].abi).encodeFunctionData(method, args),
  };
}

/** Bind all reads and sends to the originally selected owner on Sepolia. */
async function checkWallet(wallet: Wallet, owner: string) {
  const state = await walletState(wallet);
  if (state.chainId !== chain || state.account !== owner)
    throw new Error(
      'Select Ethereum Sepolia and the same SF2 owner account, then reconnect.',
    );
}

/** Read one public contract getter from the injected provider. */
async function read(
  wallet: Wallet,
  known: Addresses,
  key: Asset,
  method: string,
  args: unknown[] = [],
) {
  const abi = new Interface(contracts[key].abi);
  const data = abi.encodeFunctionData(method, args);
  const result = await wallet.request({
    method: 'eth_call',
    params: [{ to: required(known[key]), data }, 'latest'],
  });
  return abi.decodeFunctionResult(method, result);
}

/** Match the exact indexed ERC-721 event from our collection, even inside a wallet batch. */
function hasNftEvent(
  receipt: Receipt,
  collection: string,
  event: 'Transfer' | 'Approval',
  from: string,
  to: string,
) {
  const abi = new Interface(contracts.nft.abi);
  const expected = abi.encodeEventLog(abi.getEvent(event)!, [from, to, 0n]);
  return (receipt.logs ?? []).some(
    (log) =>
      address(log.address) === collection &&
      log.data === expected.data &&
      log.topics.length === expected.topics.length &&
      log.topics.every(
        (topic, i) => topic.toLowerCase() === expected.topics[i],
      ),
  );
}

/** Rebuild the deployment from the wallet's chain, never trusting browser-supplied addresses. */
async function verify(
  wallet: Wallet,
  owner: string,
  known: Addresses,
  index: number,
  hash: string,
  receipt: Receipt,
) {
  const tx: Transaction | null = await wallet.request({
    method: 'eth_getTransactionByHash',
    params: [hash],
  });
  const expected = order(index, owner, known);
  const directCall =
    (tx?.to ? address(tx.to) : undefined) === expected.to &&
    tx?.input.toLowerCase() === expected.data.toLowerCase();
  const bundledSf2Transfer =
    index === 4 &&
    BigInt(receipt.status) === 1n &&
    (receipt.logs ?? []).some((log) => {
      if (address(log.address) !== sf2) return false;
      try {
        const [from, to, amount] = new Interface(contracts.tokenA.abi).parseLog(
          { topics: log.topics, data: log.data },
        )!.args;
        return (
          address(from) === owner &&
          address(to) === known.sf2Faucet &&
          amount === stock
        );
      } catch {
        return false;
      }
    });
  let bundledLiquidity = false;
  if ((index === 6 || index === 7) && BigInt(receipt.status) === 1n) {
    const ammInterface = new Interface(contracts.amm.abi);
    const tokenAInterface = new Interface(contracts.tokenA.abi);
    const tokenBInterface = new Interface(contracts.tokenB.abi);
    const [lpAddress] = await read(wallet, known, 'amm', 'lpToken');
    let liquidityEvent = false;
    let tokenATransfer = false;
    let tokenBTransfer = false;
    let lpMint = false;
    for (const log of receipt.logs ?? []) {
      try {
        if (address(log.address) === known.amm) {
          const parsed = ammInterface.parseLog({
            topics: log.topics,
            data: log.data,
          });
          if (parsed?.name === 'LiquidityAdded') {
            const [provider, amountA, amountB, liquidity] = parsed.args;
            liquidityEvent =
              address(provider) === owner &&
              amountA === reserve &&
              amountB === reserve &&
              liquidity === reserve;
          }
        } else if (address(log.address) === sf2) {
          const parsed = tokenAInterface.parseLog({
            topics: log.topics,
            data: log.data,
          });
          tokenATransfer ||=
            parsed?.name === 'Transfer' &&
            address(parsed.args[0]) === owner &&
            address(parsed.args[1]) === known.amm &&
            parsed.args[2] === reserve;
        } else if (address(log.address) === known.tokenB) {
          const parsed = tokenBInterface.parseLog({
            topics: log.topics,
            data: log.data,
          });
          tokenBTransfer ||=
            parsed?.name === 'Transfer' &&
            address(parsed.args[0]) === owner &&
            address(parsed.args[1]) === known.amm &&
            parsed.args[2] === reserve;
        } else if (address(log.address) === address(lpAddress)) {
          const parsed = new Interface(contracts.lp.abi).parseLog({
            topics: log.topics,
            data: log.data,
          });
          lpMint ||=
            parsed?.name === 'Transfer' &&
            String(parsed.args[0]).toLowerCase() ===
              '0x0000000000000000000000000000000000000000' &&
            address(parsed.args[1]) === owner &&
            parsed.args[2] === reserve;
        }
      } catch {
        continue;
      }
    }
    bundledLiquidity =
      liquidityEvent && tokenATransfer && tokenBTransfer && lpMint;
  }
  // The outer destination of a MetaMask batch can be a wallet executor.
  let bundledNftAction = false;
  if (
    !directCall &&
    BigInt(receipt.status) === 1n &&
    (index === 8 || index === 9)
  ) {
    const collection = required(known.nft);
    if (index === 8) {
      bundledNftAction =
        hasNftEvent(receipt, collection, 'Transfer', ZeroAddress, owner) &&
        (await read(wallet, known, 'nft', 'tokenURI', [0n]))[0] === uri;
    } else {
      bundledNftAction = hasNftEvent(
        receipt,
        collection,
        'Approval',
        owner,
        required(known.amm),
      );
    }
  }
  let bundledListing = false;
  if (index === 10 && BigInt(receipt.status) === 1n) {
    const ammInterface = new Interface(contracts.amm.abi);
    const nftInterface = new Interface(contracts.nft.abi);
    let listingEvent = false;
    let escrowTransfer = false;
    for (const log of receipt.logs ?? []) {
      try {
        if (address(log.address) === known.amm) {
          const parsed = ammInterface.parseLog({
            topics: log.topics,
            data: log.data,
          });
          if (parsed?.name === 'NFTListed') {
            const [, seller, nftContract, tokenId, paymentToken, price] =
              parsed.args;
            listingEvent =
              address(seller) === owner &&
              address(nftContract) === known.nft &&
              tokenId === 0n &&
              address(paymentToken) === known.tokenB &&
              price === parseEther('25');
          }
        } else if (address(log.address) === known.nft) {
          const parsed = nftInterface.parseLog({
            topics: log.topics,
            data: log.data,
          });
          escrowTransfer ||=
            parsed?.name === 'Transfer' &&
            address(parsed.args[0]) === owner &&
            address(parsed.args[1]) === known.amm &&
            parsed.args[2] === 0n;
        }
      } catch {
        continue;
      }
    }
    bundledListing = listingEvent && escrowTransfer;
  }
  if (
    !tx ||
    tx.hash !== hash ||
    receipt.transactionHash !== hash ||
    tx.blockHash !== receipt.blockHash ||
    address(tx.from) !== owner ||
    (!directCall &&
      !bundledSf2Transfer &&
      !bundledLiquidity &&
      !bundledNftAction &&
      !bundledListing) ||
    BigInt(tx.value) !== 0n
  ) {
    throw new Error(
      `Transaction does not match step ${index + 1} (${steps[index]}). Check the receipt before retrying.`,
    );
  }
  if (bundledLiquidity) return index === 6 ? 2 : 1;
  if (bundledListing) return 1;
  if (index < creates.length && BigInt(receipt.status) === 1n) {
    const created = getCreateAddress({ from: owner, nonce: BigInt(tx.nonce) });
    if (
      !receipt.contractAddress ||
      address(receipt.contractAddress) !== created
    )
      throw new Error('Unexpected creation address.');
    known[creates[index]] = created;
  }
}

/** Resolve the child LP contract and check the deployed pair, escrow terms and faucet binding. */
async function manifest(
  wallet: Wallet,
  known: Addresses,
  owner: string,
): Promise<Deployment> {
  const [lp] = await read(wallet, known, 'amm', 'lpToken');
  known.lp = address(lp);
  const [a, b, pool, asset, listing] = await Promise.all([
    read(wallet, known, 'amm', 'tokenA'),
    read(wallet, known, 'amm', 'tokenB'),
    read(wallet, known, 'lp', 'AMM'),
    read(wallet, known, 'sf2Faucet', 'token'),
    read(wallet, known, 'amm', 'listings', [0n]),
  ]);
  if (
    a[0] !== sf2 ||
    b[0] !== known.tokenB ||
    pool[0] !== known.amm ||
    asset[0] !== sf2 ||
    listing.seller !== owner ||
    listing.nftContract !== known.nft ||
    listing.tokenId !== 0n ||
    listing.price !== parseEther('25') ||
    listing.paymentToken !== known.tokenB
  )
    throw new Error(
      'On-chain deployment checks failed. Do not publish this manifest.',
    );
  const config = (key: Asset) => ({
    address: required(known[key]),
    abi: contracts[key].abi,
  });
  return {
    chainId: chain,
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    tokenA: config('tokenA'),
    tokenB: config('tokenB'),
    nft: config('nft'),
    amm: config('amm'),
    lp: config('lp'),
    sf2Faucet: config('sf2Faucet'),
  };
}

/** Separate checkpoints by owner and deployment version. Only public transaction hashes are persisted. */
export class Session {
  readonly key: string;
  readonly known: Addresses = { tokenA: sf2 };
  readonly confirmed: string[] = [];
  pending?: string;
  deployment?: Deployment;
  balance = 0n;
  gas = 0n;

  /** Pin a selected provider and account before reading checkpoints. */
  constructor(
    readonly wallet: Wallet,
    readonly owner: string,
  ) {
    this.key = 'tokenzswap:sepolia:v2:' + owner;
  }

  /** Permit only a contiguous confirmed prefix and at most one outstanding signature. */
  private history(): string[] {
    const hashes = JSON.parse(localStorage.getItem(this.key) ?? '[]');
    if (
      !Array.isArray(hashes) ||
      hashes.length > steps.length ||
      hashes.some(
        (h, i) =>
          !(isHexString(h, 32) || (h === 'signing' && i === hashes.length - 1)),
      ) ||
      this.confirmed.some((hash, i) => hash !== hashes[i])
    )
      throw new Error(
        'Inconsistent progress. Reconnect in the original browser profile.',
      );
    return hashes;
  }

  /** Store the next public hash before waiting for a receipt, including across reloads. */
  private save(hash?: string) {
    localStorage.setItem(
      this.key,
      JSON.stringify(hash ? [...this.confirmed, hash] : this.confirmed),
    );
    this.pending = hash;
  }

  /** Refresh confirmations and balances. A mined revert can be explicitly retried. */
  async refresh() {
    await checkWallet(this.wallet, this.owner);
    const [owner] = await read(this.wallet, this.known, 'tokenA', 'getOwner');
    if (owner !== this.owner)
      throw new Error('Select the SF2 owner account in MetaMask.');
    const hashes = this.history();
    this.pending = undefined;
    while (this.confirmed.length < hashes.length) {
      const index = this.confirmed.length;
      const hash = hashes[index];
      this.pending = hash;
      if (hash === 'signing') break;
      const receipt: Receipt | null = await this.wallet.request({
        method: 'eth_getTransactionReceipt',
        params: [hash],
      });
      if (!receipt) {
        if (index + 1 !== hashes.length)
          throw new Error('Earlier receipt unavailable. Check your RPC.');
        break;
      }
      const covered = await verify(
        this.wallet,
        this.owner,
        this.known,
        index,
        hash,
        receipt,
      );
      if (BigInt(receipt.status) !== 1n) {
        if (index + 1 === hashes.length) this.save();
        throw new Error(
          'Transaction reverted. Check the explorer before retrying.',
        );
      }
      this.confirmed.push(hash);
      if (covered === 2) this.confirmed.push(hash);
      this.pending = undefined;
      // Replaying a saved two-step receipt must preserve subsequent hashes.
      if (covered === 2 && index + 1 === hashes.length) this.save();
    }
    this.balance = (
      await read(this.wallet, this.known, 'tokenA', 'balanceOf', [this.owner])
    )[0];
    this.gas = BigInt(
      await this.wallet.request({
        method: 'eth_getBalance',
        params: [this.owner, 'latest'],
      }),
    );
    if (this.confirmed.length === steps.length)
      this.deployment = await manifest(this.wallet, this.known, this.owner);
    await checkWallet(this.wallet, this.owner);
  }

  /** Explain the amount still needed, accounting for an already funded faucet or pool. */
  get fundingError() {
    const n = this.confirmed.length;
    if (n === steps.length) return '';
    if (!this.gas) return 'This wallet needs Sepolia ETH for gas.';
    if (n < 5 && this.balance < stock + reserve)
      return 'The owner needs 110,000 SF2 before funding the faucet.';
    if (n < 8 && this.balance < reserve)
      return 'Keep 10,000 SF2 available for the pool deposit.';
    return '';
  }

  /** Request exactly the step the operator reviewed, with zero ETH and fresh preconditions. */
  async send(index: number) {
    await this.refresh();
    if (
      index !== this.confirmed.length ||
      this.pending ||
      index >= steps.length
    )
      throw new Error('Deployment progress changed. Review the current step.');
    if (this.fundingError) throw new Error(this.fundingError);
    // Recheck the latest dependency before asking for the next signature.
    if (index > 0) {
      const hash = this.confirmed[index - 1];
      const receipt: Receipt | null = await this.wallet.request({
        method: 'eth_getTransactionReceipt',
        params: [hash],
      });
      if (!receipt || BigInt(receipt.status) !== 1n)
        throw new Error(
          'Previous confirmation missing. Reconnect and verify the chain.',
        );
      await verify(
        this.wallet,
        this.owner,
        { ...this.known },
        index - 1,
        hash,
        receipt,
      );
    }
    if (
      index === 7 &&
      (await read(this.wallet, this.known, 'amm', 'reserveA'))[0] !== 0n
    )
      throw new Error(
        'The pool was already seeded. Stop and inspect the deployment.',
      );
    const tx = {
      ...order(index, this.owner, this.known),
      from: this.owner,
      chainId: '0xaa36a7',
      value: '0x0',
    };
    const gas = BigInt(
      await this.wallet.request({ method: 'eth_estimateGas', params: [tx] }),
    );
    const price = BigInt(await this.wallet.request({ method: 'eth_gasPrice' }));
    if (gas * price > this.gas)
      throw new Error('Insufficient Sepolia ETH for the estimated gas.');
    await checkWallet(this.wallet, this.owner);
    if (this.history().length !== index)
      throw new Error('Another tab changed progress. Refresh first.');
    this.save('signing');
    try {
      const hash = await this.wallet.request({
        method: 'eth_sendTransaction',
        params: [tx],
      });
      if (!isHexString(hash, 32))
        throw new Error('Missing hash. Check MetaMask activity.');
      this.save(hash);
    } catch (error) {
      if ((error as { code?: number }).code === 4001) this.save();
      throw error;
    }
  }

  /** Recover an interrupted signature from wallet activity without resending the transaction. */
  async recover(hash: string) {
    await checkWallet(this.wallet, this.owner);
    const n = this.confirmed.length;
    if (!this.pending || this.history()[n] !== this.pending)
      throw new Error('Refresh before recovery.');
    if (hash) {
      if (!isHexString(hash, 32))
        throw new Error('Enter a confirmed transaction hash.');
      const receipt: Receipt | null = await this.wallet.request({
        method: 'eth_getTransactionReceipt',
        params: [hash],
      });
      if (!receipt) throw new Error('Receipt not available yet.');
      await verify(
        this.wallet,
        this.owner,
        { ...this.known },
        n,
        hash,
        receipt,
      );
    } else if (this.pending !== 'signing')
      throw new Error('A submitted transaction cannot be cleared.');
    this.save(hash);
  }
}
