import {
  ZeroAddress,
  Interface,
  getCreateAddress,
  isHexString,
  parseEther,
  toQuantity,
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

/** A read can be retried without repeating the user's wallet request. */
export class WaitingForRpc extends Error {}

/** Bound individual reads and distinguish transport failures from wallet refusals. */
async function rpcRead(
  wallet: Wallet,
  request: Parameters<Wallet['request']>[0],
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      wallet.request(request),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new WaitingForRpc('The RPC read timed out.')),
          15000,
        );
      }),
    ]);
  } catch (error) {
    const { code, message } = (error ?? {}) as {
      code?: number;
      message?: string;
    };
    if (
      [429, 4900, -32005, -32603].includes(code ?? 0) ||
      /timed? out|timeout|failed to fetch|network error|rate limit|too many requests/i.test(
        message ?? '',
      )
    )
      throw new WaitingForRpc('Sepolia is temporarily unavailable.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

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

/** Require the exact emitting contract, event signature, indexed fields and data. */
function hasEvent(
  receipt: Receipt,
  emitter: string,
  asset: Asset,
  event: string,
  args: readonly unknown[],
) {
  const abi = new Interface(contracts[asset].abi);
  const expected = abi.encodeEventLog(abi.getEvent(event)!, args);
  return (receipt.logs ?? []).some(
    (log) =>
      address(log.address) === emitter &&
      log.data.toLowerCase() === expected.data &&
      log.topics.length === expected.topics.length &&
      log.topics.every(
        (topic, i) => topic.toLowerCase() === expected.topics[i],
      ),
  );
}

/** Verify wallet-wrapped calls by their on-chain effects. A combined approval and deposit covers two steps. */
async function batchSteps(
  wallet: Wallet,
  owner: string,
  known: Addresses,
  index: number,
  receipt: Receipt,
) {
  if (index < creates.length || BigInt(receipt.status) !== 1n) return 0;
  const pool = required(known.amm);
  const tokenB = required(known.tokenB);
  const nft = required(known.nft);
  switch (index) {
    case 4:
      return Number(
        hasEvent(receipt, sf2, 'tokenA', 'Transfer', [
          owner,
          required(known.sf2Faucet),
          stock,
        ]),
      );
    case 5:
      return Number(
        hasEvent(receipt, sf2, 'tokenA', 'Approval', [owner, pool, reserve]),
      );
    case 6:
    case 7: {
      if (
        hasEvent(receipt, pool, 'amm', 'LiquidityAdded', [
          owner,
          reserve,
          reserve,
          reserve,
        ]) &&
        hasEvent(receipt, sf2, 'tokenA', 'Transfer', [owner, pool, reserve]) &&
        hasEvent(receipt, tokenB, 'tokenB', 'Transfer', [owner, pool, reserve])
      ) {
        const [lp] = await read(wallet, known, 'amm', 'lpToken');
        if (
          hasEvent(receipt, address(lp), 'lp', 'Transfer', [
            ZeroAddress,
            owner,
            reserve,
          ])
        )
          return index === 6 ? 2 : 1;
        return 0;
      }
      return Number(
        index === 6 &&
          hasEvent(receipt, tokenB, 'tokenB', 'Approval', [
            owner,
            pool,
            reserve,
          ]),
      );
    }
    case 8:
      return Number(
        hasEvent(receipt, nft, 'nft', 'Transfer', [ZeroAddress, owner, 0n]) &&
          (await read(wallet, known, 'nft', 'tokenURI', [0n]))[0] === uri,
      );
    case 9:
      return Number(
        hasEvent(receipt, nft, 'nft', 'Approval', [owner, pool, 0n]),
      );
    case 10:
      return Number(
        hasEvent(receipt, pool, 'amm', 'NFTListed', [
          0n,
          owner,
          nft,
          0n,
          tokenB,
          parseEther('25'),
        ]) && hasEvent(receipt, nft, 'nft', 'Transfer', [owner, pool, 0n]),
      );
    default:
      return 0;
  }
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
  if (!tx || !tx.blockHash || !receipt.blockHash || receipt.status == null)
    throw new WaitingForRpc('The node is still indexing the transaction.');
  const expected = order(index, owner, known);
  const directCall =
    (tx.to ? address(tx.to) : undefined) === expected.to &&
    tx.input.toLowerCase() === expected.data.toLowerCase();
  if (
    tx.hash.toLowerCase() !== hash.toLowerCase() ||
    receipt.transactionHash.toLowerCase() !== hash.toLowerCase() ||
    tx.blockHash.toLowerCase() !== receipt.blockHash.toLowerCase() ||
    address(tx.from) !== owner ||
    BigInt(tx.value) !== 0n
  ) {
    throw new Error(
      `Transaction does not match step ${index + 1}. Verify the sender, value and receipt.`,
    );
  }
  if (!directCall) {
    const covered = await batchSteps(wallet, owner, known, index, receipt);
    if (!covered)
      throw new Error(
        `Transaction does not match step ${index + 1} (${steps[index]}). Check the receipt before retrying.`,
      );
    return covered;
  }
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
    // Never time out or repeat a signature request. Only reads use the bounded RPC adapter.
    this.wallet = {
      request: (request) =>
        request.method === 'eth_sendTransaction'
          ? wallet.request(request)
          : rpcRead(wallet, request),
    };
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

  /** Locate a unique replacement for a missing NFT receipt in the last 128 blocks. */
  private async findNftReceipt(index: number, pending: string) {
    const pool = required(this.known.amm);
    const nft = required(this.known.nft);
    const listing = index === 10;
    const abi = new Interface(contracts[listing ? 'amm' : 'nft'].abi);
    const topics = listing
      ? abi.encodeFilterTopics('NFTListed', [0n, this.owner, nft])
      : index === 8
        ? abi.encodeFilterTopics('Transfer', [ZeroAddress, this.owner, 0n])
        : abi.encodeFilterTopics('Approval', [this.owner, pool, 0n]);
    const tip = BigInt(
      await this.wallet.request({ method: 'eth_blockNumber' }),
    );
    const logs: { transactionHash: string; removed?: boolean }[] =
      await this.wallet.request({
        method: 'eth_getLogs',
        params: [
          {
            address: listing ? pool : nft,
            topics,
            fromBlock: toQuantity(tip > 127n ? tip - 127n : 0n),
            toBlock: toQuantity(tip),
          },
        ],
      });
    const matches = logs.filter((log) => !log.removed);
    if (matches.length !== 1) return;
    const hash = matches[0].transactionHash;
    if (!isHexString(hash, 32) || hash === pending) return;
    const receipt: Receipt | null = await this.wallet.request({
      method: 'eth_getTransactionReceipt',
      params: [hash],
    });
    if (
      !receipt ||
      !(await batchSteps(this.wallet, this.owner, this.known, index, receipt))
    )
      return;
    await verify(this.wallet, this.owner, this.known, index, hash, receipt);
    await checkWallet(this.wallet, this.owner);
    if (this.history()[index] !== pending)
      throw new Error('Another tab changed progress. Refresh first.');
    this.save(hash);
    return hash;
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
      const receipt: Receipt | null =
        hash === 'signing'
          ? null
          : await this.wallet.request({
              method: 'eth_getTransactionReceipt',
              params: [hash],
            });
      if (!receipt) {
        if (index + 1 !== hashes.length)
          throw new WaitingForRpc('Earlier receipt unavailable.');
        if (index >= 8) {
          const recovered = await this.findNftReceipt(index, hash);
          if (recovered) {
            this.confirmed.push(recovered);
            this.pending = undefined;
          }
        }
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
      if (!receipt) throw new WaitingForRpc('Previous receipt unavailable.');
      if (BigInt(receipt.status) !== 1n)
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
