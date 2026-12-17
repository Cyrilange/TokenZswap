import { beforeEach, expect, it, vi } from 'vitest';
import { createMarket } from './market';
import type { Deployment, Wallet } from './market';

const mocks = vi.hoisted(() => ({
  contracts: new Map<string, object>(),
  signer: vi.fn(),
  getBalance: vi.fn(),
  send: vi.fn(),
  localSend: vi.fn(),
  localBalance: vi.fn(),
  localWait: vi.fn(),
  localDestroy: vi.fn(),
}));
vi.mock('ethers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ethers')>();
  return {
    ...actual,
    BrowserProvider: class {
      getSigner = mocks.signer;
      getBalance = mocks.getBalance;
    },
    JsonRpcProvider: class {
      send = mocks.localSend;
      getBalance = mocks.localBalance;
      waitForTransaction = mocks.localWait;
      destroy = mocks.localDestroy;
    },
    Contract: class {
      constructor(target: string) {
        return mocks.contracts.get(target)!;
      }
    },
  };
});

const owner = '0x0000000000000000000000000000000000000001';
const seller = '0x0000000000000000000000000000000000000002';
const asset = (id: number) => ({
  address: `0x${id.toString(16).padStart(40, '0')}`,
  abi: [],
});
const deployment: Deployment = {
  chainId: 31337,
  amm: asset(3),
  tokenA: asset(4),
  sf2Faucet: asset(9),
  tokenB: asset(5),
  lp: asset(6),
  nft: asset(7),
};

/** Registers read responses and records which exact contract methods the service signs. */
function contract(target: string, reads: object = {}) {
  mocks.contracts.set(target, {
    interface: { getFunction: () => ({ inputs: [{}, {}] }) },
    ...reads,
    connect: () => ({
      getFunction:
        (method: string) =>
        (...args: unknown[]) =>
          mocks.send(target, method, ...args),
    }),
  });
}

/** Uses a configurable local wallet and in-memory contract reads to isolate orchestration. */
function setup(overrides: Partial<Deployment> = {}) {
  const wallet = { chain: '0x7a69', account: owner };
  const provider: Wallet = {
    request: async ({ method }) =>
      method === 'eth_accounts' ? [wallet.account] : wallet.chain,
  };
  const tokenA = {
    symbol: async () => 'SF2',
    balanceOf: async () => 500n,
    decimals: async () => 18n,
    allowance: vi.fn().mockResolvedValue(0n),
  };
  const tokenB = {
    ...tokenA,
    symbol: async () => 'TKB',
    allowance: vi.fn().mockResolvedValue(100n),
  };
  const listing = {
    seller,
    nftContract: deployment.nft.address,
    tokenId: 8n,
    price: 10n,
    paymentToken: deployment.tokenA.address,
    active: true,
  };
  const readListing = vi.fn(async (id: bigint) => ({
    ...listing,
    active: id === 13n || id === 0n,
  }));
  const ownerOf = vi.fn().mockResolvedValue(owner);
  const getApproved = vi.fn().mockResolvedValue(seller);
  const isApprovedForAll = vi.fn().mockResolvedValue(false);
  contract(deployment.amm.address, {
    reserveA: async () => 20n,
    reserveB: async () => 40n,
    FEE_PERCENT: async () => 3n,
    FEE_DENOMINATOR: async () => 100n,
    nextListingId: async () => 14n,
    listings: readListing,
  });
  contract(deployment.tokenA.address, tokenA);
  contract(deployment.sf2Faucet.address);
  contract(deployment.tokenB.address, tokenB);
  contract(deployment.lp.address, { ...tokenA, symbol: async () => 'TZLP' });
  contract(deployment.nft.address, { ownerOf, getApproved, isApprovedForAll });
  return {
    wallet,
    market: createMarket(provider, { ...deployment, ...overrides }, owner),
    readListing,
    ownerOf,
    getApproved,
    isApprovedForAll,
  };
}

beforeEach(() => {
  mocks.contracts.clear();
  mocks.signer.mockReset().mockResolvedValue({});
  mocks.getBalance.mockReset().mockResolvedValue(3_000_000_000_000_000_000n);
  mocks.localSend.mockReset().mockImplementation(async (method: string) => {
    if (method === 'eth_chainId') return '0x7a69';
    if (method === 'web3_clientVersion') return 'anvil/v1.7.1';
    if (method === 'eth_accounts') return [seller];
    return '0xfunded';
  });
  mocks.localBalance.mockReset().mockResolvedValue(0n);
  mocks.localWait.mockReset().mockResolvedValue({ status: 1 });
  mocks.localDestroy.mockReset();
  mocks.send
    .mockReset()
    .mockResolvedValue({ hash: '0x1234', wait: async () => ({ status: 1 }) });
});

it('funds the connected account from a verified loopback Anvil and waits for confirmation', async () => {
  const { market } = setup({ rpcUrl: 'http://127.0.0.1:8545' });
  const report = vi.fn();
  expect(market.canFundLocally).toBe(true);
  await market.fundLocalWallet(report);
  expect(mocks.localSend).toHaveBeenCalledWith('eth_sendTransaction', [
    { from: seller, to: owner, value: '0xde0b6b3a7640000' },
  ]);
  expect(mocks.localWait).toHaveBeenCalledWith('0xfunded', 1, 15000);
  expect(report).toHaveBeenCalledWith({
    phase: 'pending',
    label: 'Local test ETH',
    hash: '0xfunded',
  });
  expect(mocks.signer).not.toHaveBeenCalled();
  expect(mocks.localDestroy).toHaveBeenCalled();
});

it('blocks gas funding outside Anvil or accounts that are already funded', async () => {
  const report = vi.fn();
  await expect(
    setup({
      chainId: 11155111,
      rpcUrl: 'http://127.0.0.1:8545',
    }).market.fundLocalWallet(report),
  ).rejects.toThrow('Anvil Local');
  const { market } = setup({ rpcUrl: 'http://127.0.0.1:8545' });
  mocks.localSend.mockResolvedValueOnce('0x1');
  await expect(market.fundLocalWallet(report)).rejects.toThrow(
    'not the Anvil development node',
  );
  mocks.localBalance.mockResolvedValueOnce(10n ** 18n);
  await expect(market.fundLocalWallet(report)).rejects.toThrow(
    'already has enough',
  );
  expect(mocks.localSend).not.toHaveBeenCalledWith(
    'eth_sendTransaction',
    expect.anything(),
  );
});

it('explains why a wallet with no gas cannot request faucet tokens', async () => {
  const { market } = setup();
  mocks.getBalance.mockResolvedValueOnce(0n);
  await expect(market.claim('A', vi.fn())).rejects.toThrow(
    'Fund this account with Anvil test ETH',
  );
  expect(mocks.signer).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it('reads native ETH and an additional ERC-20 for the connected account without a signer', async () => {
  const { market } = setup();
  const tracked = asset(8).address;
  const balanceOf = vi.fn().mockResolvedValue(987n);
  contract(tracked, {
    symbol: async () => 'DEMO',
    decimals: async () => 6n,
    balanceOf,
  });
  await expect(market.getNativeBalance()).resolves.toBe(
    3_000_000_000_000_000_000n,
  );
  expect(mocks.getBalance).toHaveBeenCalledWith(owner);
  await expect(market.getTokenBalance(tracked)).resolves.toEqual({
    symbol: 'DEMO',
    decimals: 6,
    balance: 987n,
  });
  expect(balanceOf).toHaveBeenCalledWith(owner);
  expect(mocks.signer).not.toHaveBeenCalled();
});

it('separates pool balances from wallet balances and bounds paged listing reads', async () => {
  const { market, readListing } = setup();
  await expect(market.getPool()).resolves.toMatchObject({
    A: { reserve: 20n, balance: 500n },
    B: { reserve: 40n },
    lp: { symbol: 'TZLP', decimals: 18 },
    fee: 3n,
  });
  const page = await market.getListings();
  expect(page).toMatchObject({
    listings: [{ id: 13n, payment: 'A' }],
    next: 2n,
  });
  expect(readListing).toHaveBeenCalledTimes(12);
  await expect(market.getListings(2n)).resolves.toMatchObject({
    listings: [{ id: 0n }],
    next: null,
  });
});

it('uses exact approvals before contract writes and preserves explicit chain confirmation', async () => {
  const { market } = setup();
  const report = vi.fn();
  await market.claim('A', report);
  await market.claim('B', report);
  await market.swap('A', 50n, 45n, report);
  await market.swap('B', 50n, 45n, report);
  await market.addLiquidity(90n, 60n, report);
  await market.removeLiquidity(12n, report);
  expect(mocks.send.mock.calls).toEqual([
    [deployment.sf2Faucet.address, 'faucet'],
    [deployment.tokenB.address, 'faucet'],
    [deployment.tokenA.address, 'approve', deployment.amm.address, 50n],
    [deployment.amm.address, 'swapAForB', 50n, 45n],
    [deployment.amm.address, 'swapBForA', 50n, 45n],
    [deployment.tokenA.address, 'approve', deployment.amm.address, 90n],
    [deployment.amm.address, 'addLiquidityBalanced', 90n, 60n, 0n],
    [deployment.amm.address, 'removeLiquidity', 12n],
  ]);
  expect(report).toHaveBeenCalledWith({
    phase: 'wallet',
    label: 'Approve SF2',
  });
  expect(report).toHaveBeenCalledWith({
    phase: 'pending',
    label: 'Swap tokens',
    hash: '0x1234',
  });
  expect(mocks.signer).toHaveBeenCalledWith(owner);
});

it('checks NFT ownership, grants a single-token approval, and buys or cancels by listing ID', async () => {
  const { market, ownerOf, isApprovedForAll } = setup();
  const report = vi.fn();
  await market.list(deployment.nft.address, 8n, 'A', 10n, report);
  isApprovedForAll.mockResolvedValueOnce(true);
  await market.list(deployment.nft.address, 9n, 'B', 20n, report);
  const page = await market.getListings();
  await market.buy(page.listings[0], report);
  await market.cancel(15n, report);
  ownerOf.mockResolvedValueOnce(seller);
  await expect(
    market.list(deployment.nft.address, 1n, 'A', 20n, report),
  ).rejects.toThrow('does not own');
  expect(mocks.send.mock.calls).toEqual([
    [deployment.nft.address, 'approve', deployment.amm.address, 8n],
    [
      deployment.amm.address,
      'listNFT',
      deployment.nft.address,
      8n,
      deployment.tokenA.address,
      10n,
    ],
    [
      deployment.amm.address,
      'listNFT',
      deployment.nft.address,
      9n,
      deployment.tokenB.address,
      20n,
    ],
    [deployment.tokenA.address, 'approve', deployment.amm.address, 10n],
    [deployment.amm.address, 'buyNFT', 13n],
    [deployment.amm.address, 'cancelListing', 15n],
  ]);
});

it('stops after a reverted or rejected approval and rechecks the chain for every transaction', async () => {
  const { market, wallet } = setup();
  const report = vi.fn();
  mocks.send.mockResolvedValueOnce({
    hash: '0x1234',
    wait: async () => ({ status: 0 }),
  });
  await expect(market.swap('A', 12n, 1n, report)).rejects.toThrow(
    'did not confirm',
  );
  mocks.send.mockRejectedValueOnce({ code: 4001 });
  await expect(market.swap('A', 12n, 1n, report)).rejects.toEqual({
    code: 4001,
  });
  mocks.send.mockResolvedValueOnce({
    hash: '0x1234',
    wait: async () => {
      wallet.chain = '0x1';
      return { status: 1 };
    },
  });
  await expect(market.swap('A', 12n, 1n, report)).rejects.toThrow(
    'account or network changed',
  );
  expect(mocks.send).toHaveBeenCalledTimes(3);
  wallet.chain = '0x7a69';
  mocks.send.mockResolvedValueOnce({
    hash: '0x1234',
    wait: async () => {
      throw {
        code: 'TRANSACTION_REPLACED',
        cancelled: false,
        receipt: { status: 1 },
      };
    },
  });
  await expect(market.claim('B', report)).resolves.toBeUndefined();
});
