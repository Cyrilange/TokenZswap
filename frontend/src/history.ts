import type { Contract, BrowserProvider, Log } from 'ethers';
import type { Deployment, TokenSide } from './market';

/** Cap each log request so opening the exchange never scans the whole testnet. */
export const HISTORY_BLOCKS = 2_000;

type Action =
  | { kind: 'Swap'; input: TokenSide; amountIn: bigint; amountOut: bigint }
  | { kind: 'Deposit' | 'Withdrawal'; shares: bigint }
  | {
      kind: 'NFT listed' | 'NFT purchased';
      id: bigint;
      payment: TokenSide;
      price: bigint;
    }
  | { kind: 'NFT cancelled'; id: bigint };

export type Activity = Action & {
  actor: string;
  seller?: string;
  hash: string;
  index: number;
  block: number;
  deltaA: bigint;
  deltaB: bigint;
};

export type PoolPoint = { block: number; A: bigint; B: bigint };
export type HistoryPage = {
  from: number;
  to: number;
  events: Activity[];
  points?: PoolPoint[];
  latest: boolean;
};

/** Decode only this pool's known events. Changes use the reserve's perspective. */
function decode(
  log: Log,
  amm: Contract,
  deployment: Deployment,
): Activity | undefined {
  const event = amm.interface.parseLog(log);
  if (!event) return;
  const args = event.args;
  const base = {
    hash: log.transactionHash,
    block: log.blockNumber,
    index: log.index,
    deltaA: 0n,
    deltaB: 0n,
  };
  /** Identify an ERC-20 by its address, regardless of checksum casing. */
  function side(token: string): TokenSide {
    if (token.toLowerCase() === deployment.tokenA.address.toLowerCase())
      return 'A';
    if (token.toLowerCase() === deployment.tokenB.address.toLowerCase())
      return 'B';
    throw new Error('Unexpected token in pool history.');
  }
  switch (event.name) {
    case 'Swap': {
      const input = side(args.tokenIn);
      const amountIn: bigint = args.amountIn;
      const amountOut: bigint = args.amountOut;
      return {
        ...base,
        kind: 'Swap',
        actor: args.trader,
        input,
        amountIn,
        amountOut,
        deltaA: input === 'A' ? amountIn : -amountOut,
        deltaB: input === 'B' ? amountIn : -amountOut,
      };
    }
    case 'LiquidityAdded':
    case 'LiquidityRemoved': {
      const deposit = event.name === 'LiquidityAdded';
      const sign = deposit ? 1n : -1n;
      return {
        ...base,
        kind: deposit ? 'Deposit' : 'Withdrawal',
        actor: args.provider,
        shares: args.liquidity,
        deltaA: sign * args.amountA,
        deltaB: sign * args.amountB,
      };
    }
    case 'NFTListed':
    case 'NFTPurchased': {
      const sale = event.name === 'NFTPurchased';
      return {
        ...base,
        kind: sale ? 'NFT purchased' : 'NFT listed',
        actor: sale ? args.buyer : args.seller,
        seller: args.seller,
        id: args.listingId,
        price: args.price,
        payment: side(args.paymentToken),
      };
    }
    case 'NFTListingCancelled':
      return {
        ...base,
        kind: 'NFT cancelled',
        actor: args.seller,
        id: args.listingId,
      };
  }
}

/** Undo newest-first pool events from the exact end-block reserves.
 * Keep one closing observation per changed block, including periods with no trades.
 */
function reconstruct(
  from: number,
  end: PoolPoint,
  events: Activity[],
): PoolPoint[] {
  let { A, B } = end;
  const points = [end];
  for (const event of events) {
    if (!event.deltaA && !event.deltaB) continue;
    if (event.block !== points[points.length - 1].block)
      points.push({ block: event.block, A, B });
    A -= event.deltaA;
    B -= event.deltaB;
    if (A < 0n || B < 0n) throw new Error('Inconsistent pool history.');
  }
  if (from < points[points.length - 1].block)
    points.push({ block: from, A, B });
  return points.reverse();
}

/** Read one inclusive block window through the selected wallet. Reject a changed
 * chain tip instead of combining logs and reserves from different forks.
 */
export async function readHistory(
  provider: BrowserProvider,
  amm: Contract,
  deployment: Deployment,
  before?: number,
): Promise<HistoryPage> {
  const head = await provider.getBlockNumber();
  const to = before === undefined ? head : Math.min(head, before - 1);
  const from = Math.max(0, to - HISTORY_BLOCKS + 1);
  // The provider may cache identical requests. Read block headers directly for the fork check.
  const block = await provider.send('eth_getBlockByNumber', [
    '0x' + to.toString(16),
    false,
  ]);
  if (!block?.hash) throw new Error('History block unavailable.');
  const logs = await provider.getLogs({
    address: deployment.amm.address,
    fromBlock: from,
    toBlock: to,
  });
  const events = logs
    .filter(
      (log) =>
        !log.removed &&
        log.address.toLowerCase() === deployment.amm.address.toLowerCase(),
    )
    .map((log) => decode(log, amm, deployment))
    .filter((event): event is Activity => event !== undefined)
    .sort((a, b) => b.block - a.block || b.index - a.index);
  const [A, B] = await Promise.allSettled([
    amm.reserveA({ blockTag: to }),
    amm.reserveB({ blockTag: to }),
  ]);
  if (
    (
      await provider.send('eth_getBlockByNumber', [
        '0x' + to.toString(16),
        false,
      ])
    )?.hash !== block.hash
  )
    throw new Error('History block changed. Refresh and retry.');
  return {
    from,
    to,
    events,
    latest: to === head,
    points:
      A.status === 'fulfilled' && B.status === 'fulfilled'
        ? reconstruct(from, { block: to, A: A.value, B: B.value }, events)
        : undefined,
  };
}
