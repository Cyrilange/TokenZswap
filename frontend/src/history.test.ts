import { Interface } from 'ethers';
import type { BrowserProvider, Contract } from 'ethers';
import { expect, it, vi } from 'vitest';
import { readHistory } from './history';
import type { Deployment } from './market';

const actor = '0x0000000000000000000000000000000000000001';
const other = '0x0000000000000000000000000000000000000002';
const target = '0x0000000000000000000000000000000000000003';
const deployment = {
  amm: { address: target },
  tokenA: { address: actor },
  tokenB: { address: other },
} as Deployment;
const abi = new Interface([
  'event Swap(address indexed trader,address indexed tokenIn,address indexed tokenOut,uint256 amountIn,uint256 amountOut)',
  'event LiquidityAdded(address indexed provider,uint256 amountA,uint256 amountB,uint256 liquidity)',
  'event LiquidityRemoved(address indexed provider,uint256 amountA,uint256 amountB,uint256 liquidity)',
  'event NFTListed(uint256 indexed listingId,address indexed seller,address indexed nftContract,uint256 tokenId,address paymentToken,uint256 price)',
  'event NFTPurchased(uint256 indexed listingId,address indexed buyer,address indexed seller,address paymentToken,uint256 price)',
  'event NFTListingCancelled(uint256 indexed listingId,address indexed seller)',
]);

/** Use real ABI encoding so these tests exercise indexed arguments and log order. */
function log(name: string, args: unknown[], blockNumber: number, index = 0) {
  return {
    ...abi.encodeEventLog(abi.getEvent(name)!, args),
    address: target,
    transactionHash: '0xab',
    blockNumber,
    index,
    removed: false,
  };
}

/** Provide a deterministic block snapshot without a live RPC. */
function snapshot(logs: ReturnType<typeof log>[] = []) {
  const provider = {
    getBlockNumber: vi.fn().mockResolvedValue(3000),
    send: vi.fn().mockResolvedValue({ hash: 'canonical' }),
    getLogs: vi.fn().mockResolvedValue(logs),
  };
  const amm = {
    interface: abi,
    reserveA: vi.fn().mockResolvedValue(109n),
    reserveB: vi.fn().mockResolvedValue(94n),
  };
  return {
    provider,
    amm,
    read: (before?: number) =>
      readHistory(
        provider as unknown as BrowserProvider,
        amm as unknown as Contract,
        deployment,
        before,
      ),
  };
}

it('reconstructs closing reserves in reverse log order, ignoring escrow, foreign and removed logs', async () => {
  const swap = log('Swap', [actor, actor, other, 10n, 8n], 1004, 0);
  const { provider, amm, read } = snapshot([
    log('LiquidityAdded', [actor, 100n, 100n, 100n], 1002),
    swap,
    log('Swap', [other, other, actor, 2n, 1n], 1004, 1),
    log('LiquidityRemoved', [actor, 2n, 2n, 2n], 1006),
    log('LiquidityAdded', [actor, 2n, 2n, 2n], 1005),
    log('NFTListed', [0n, actor, target, 3n, other, 25n], 1003),
    log('NFTPurchased', [0n, other, actor, other, 25n], 1007),
    log('NFTListingCancelled', [1n, actor], 1008),
    { ...swap, removed: true },
    { ...swap, address: other },
  ]);
  const result = await read();
  expect(provider.getLogs).toHaveBeenCalledWith({
    address: target,
    fromBlock: 1001,
    toBlock: 3000,
  });
  expect(amm.reserveA).toHaveBeenCalledWith({ blockTag: 3000 });
  expect(result.events).toHaveLength(8);
  expect(result.events[1]).toMatchObject({
    kind: 'NFT purchased',
    actor: other,
    seller: actor,
    payment: 'B',
    price: 25n,
  });
  expect(result.events[4]).toMatchObject({
    kind: 'Swap',
    input: 'B',
    index: 1,
  });
  expect(result.points).toEqual([
    { block: 1001, A: 0n, B: 0n },
    { block: 1002, A: 100n, B: 100n },
    { block: 1004, A: 109n, B: 94n },
    { block: 1005, A: 111n, B: 96n },
    { block: 1006, A: 109n, B: 94n },
    { block: 3000, A: 109n, B: 94n },
  ]);
});

it('bounds older requests at genesis and keeps logs when historical balances are pruned', async () => {
  const { read, amm } = snapshot([
    log('NFTListingCancelled', [0n, actor], 999),
  ]);
  amm.reserveA.mockRejectedValue(new Error('pruned'));
  const page = await read(1001);
  expect(page).toMatchObject({
    from: 0,
    to: 1000,
    latest: false,
    points: undefined,
  });
  expect(page.events[0].kind).toBe('NFT cancelled');
});

it('rejects a fork change, foreign currency and inconsistent history', async () => {
  const { read, provider } = snapshot();
  provider.send.mockResolvedValueOnce({ hash: 'old' });
  await expect(read()).rejects.toThrow('changed');
  provider.send.mockResolvedValueOnce(null);
  await expect(read()).rejects.toThrow('unavailable');
  await expect(
    snapshot([log('Swap', [actor, target, other, 1n, 1n], 1002)]).read(),
  ).rejects.toThrow('Unexpected token');
  await expect(
    snapshot([log('LiquidityAdded', [actor, 200n, 100n, 100n], 2000)]).read(),
  ).rejects.toThrow('Inconsistent');
});
