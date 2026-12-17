import { useEffect, useState } from 'react';
import { Alert, Button, LinearProgress, Link, Stack } from '@mui/material';
import type { Activity, HistoryPage, PoolPoint } from './history';
import { HISTORY_BLOCKS } from './history';
import { displayAmount } from './market';
import type { Market, Pool, TokenBalance } from './market';
import { shortAddress } from './Panels';

type Metric = 'Price' | 'A' | 'B';
const PRICE_DIGITS = 18;
const PAGE_SIZE = 8;

/** Express spot in whole B per whole A, keeping 18 fractional digits.
 * An empty pool has no price. Never draw that gap as a trade at zero.
 */
function valueAt(point: PoolPoint, metric: Metric, pool: Pool) {
  if (metric !== 'Price') return point[metric];
  if (!point.A || !point.B) return null;
  return (
    (point.B * 10n ** BigInt(pool.A.decimals + PRICE_DIGITS)) /
    (point.A * 10n ** BigInt(pool.B.decimals))
  );
}

/** Render a step chart at block-close prices or reserves. Only bounded SVG
 * pixel positions are converted to Number. The slider also supports keyboards.
 */
function PoolChart({ points, pool }: { points: PoolPoint[]; pool: Pool }) {
  const [metric, setMetric] = useState<Metric>('Price');
  const [cursor, setCursor] = useState<number>();
  const last = points.length - 1;
  const selectedBlock = cursor ?? points[last].block;
  // A block without pool activity retains the most recent closing value.
  const next = points.findIndex((point) => point.block > selectedBlock);
  const selected = next === -1 ? last : next - 1;
  const values = points.map((point) => valueAt(point, metric, pool));
  const defined = values.filter((value) => value !== null);
  const low = defined.reduce((a, b) => (a < b ? a : b), defined[0]);
  const high = defined.reduce((a, b) => (a > b ? a : b), defined[0]);
  const span = points[last].block - points[0].block || 1;
  const units =
    metric === 'Price'
      ? `${pool.B.symbol} per ${pool.A.symbol}`
      : pool[metric].symbol;
  const digits = metric === 'Price' ? PRICE_DIGITS : pool[metric].decimals;
  const label = metric === 'Price' ? 'Spot price' : `${units} reserve`;
  /** Map block numbers to a shared horizontal scale, including quiet blocks. */
  function x(block: number) {
    return 6 + (488 * (block - points[0].block)) / span;
  }
  /** Normalize only the pixel offset, preserving precision for large balances. */
  function y(value: bigint) {
    return low === high
      ? 67
      : 124 - Number(((value - low) * 114n) / (high - low));
  }
  const path = values
    .map((value, i) => {
      const start = i === 0 || values[i - 1] === null;
      if (value === null) return start ? '' : `H${x(points[i].block)}`;
      return start
        ? `M${x(points[i].block)} ${y(value)}`
        : `H${x(points[i].block)} V${y(value)}`;
    })
    .join(' ');
  const current = values[selected];
  return (
    <section className="pool-chart" aria-label="Pool charts">
      <Stack direction="row" className="form-options" flexWrap="wrap">
        {(['Price', 'A', 'B'] as const).map((key) => (
          <Button
            key={key}
            size="small"
            aria-pressed={metric === key}
            onClick={() => setMetric(key)}
          >
            {key === 'Price' ? 'Spot price' : `${pool[key].symbol} reserve`}
          </Button>
        ))}
      </Stack>
      <div className="chart-reading">
        <strong>
          {current === null
            ? 'No liquidity'
            : `${displayAmount(current, digits)} ${units}`}
        </strong>
        <span>Block {selectedBlock}</span>
      </div>
      {defined.length > 0 && (
        <>
          <svg
            viewBox="0 0 500 134"
            role="img"
            aria-label={`${label} by block, low ${displayAmount(low, digits)}, high ${displayAmount(high, digits)}`}
          >
            <path
              d="M6 10H494 M6 67H494 M6 124H494"
              stroke="#354039"
              strokeDasharray="4 5"
            />
            <path
              d={path}
              fill="none"
              stroke="#c3fa77"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <path
              d={`M${x(selectedBlock)} 4V130`}
              stroke="#aab6ab"
              strokeDasharray="3 4"
            />
            {current !== null && (
              <circle
                cx={x(selectedBlock)}
                cy={y(current)}
                r="5"
                fill="#c3fa77"
              />
            )}
          </svg>
          <div className="chart-reading">
            <span>Low {displayAmount(low, digits)}</span>
            <span>High {displayAmount(high, digits)}</span>
          </div>
        </>
      )}
      {last > 0 && (
        <input
          type="range"
          min={points[0].block}
          max={points[last].block}
          value={selectedBlock}
          aria-label="Inspect chart observation"
          aria-valuetext={`Block ${selectedBlock} · ${current === null ? 'No liquidity' : displayAmount(current, digits) + ' ' + units}`}
          onChange={(event) => setCursor(event.target.valueAsNumber)}
        />
      )}
      <div className="field-note">
        Block closes · {points[0].block} – {points[last].block}
      </div>
    </section>
  );
}

/** Format event amounts with the metadata of the token being moved. */
function amount(value: bigint, asset: TokenBalance) {
  return `${displayAmount(value < 0n ? -value : value, asset.decimals)} ${asset.symbol}`;
}

/** Describe a single action. Listing IDs identify an offer across its lifecycle. */
function describeAction(event: Activity, pool: Pool) {
  if (event.kind === 'Swap')
    return `${amount(event.amountIn, pool[event.input])} → ${amount(event.amountOut, pool[event.input === 'A' ? 'B' : 'A'])}`;
  if ('shares' in event)
    return `${amount(event.deltaA, pool.A)} + ${amount(event.deltaB, pool.B)} · ${amount(event.shares, pool.lp)}`;
  return (
    `Listing #${event.id}` +
    ('price' in event ? ` · ${amount(event.price, pool[event.payment])}` : '')
  );
}

/** Page through filtered AMM events independently from the pool-wide chart. */
function Transactions({
  page,
  pool,
  account,
  sepolia,
}: {
  page: HistoryPage;
  pool: Pool;
  account: string;
  sepolia: boolean;
}) {
  const [mine, setMine] = useState(false);
  const [kind, setKind] = useState('All events');
  const [offset, setOffset] = useState(0);
  const filtered = page.events.filter(
    (event) =>
      (!mine || event.actor === account || event.seller === account) &&
      (kind === 'All events' || event.kind === kind),
  );
  return (
    <>
      <div className="history-controls">
        <label>
          <input
            type="checkbox"
            checked={mine}
            onChange={(e) => {
              setMine(e.target.checked);
              setOffset(0);
            }}
          />{' '}
          My wallet
        </label>
        <select
          aria-label="Filter transactions"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            setOffset(0);
          }}
        >
          {[
            'All events',
            'Swap',
            'Deposit',
            'Withdrawal',
            'NFT listed',
            'NFT purchased',
            'NFT cancelled',
          ].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </div>
      {!filtered.length && (
        <div className="field-note">
          No matching AMM events in this block range.
        </div>
      )}
      <ol className="event-list">
        {filtered.slice(offset, offset + PAGE_SIZE).map((event) => (
          <li key={`${event.hash}-${event.index}`}>
            <div className="chart-reading">
              <strong>
                {event.kind === 'NFT purchased' && event.seller === account
                  ? 'NFT sold'
                  : event.kind}
              </strong>
              <span>Block {event.block}</span>
            </div>
            <div>{describeAction(event, pool)}</div>
            <details>
              <summary>
                {shortAddress(event.actor)} · {shortAddress(event.hash)}
              </summary>
              <div>
                {event.kind === 'NFT purchased' ? 'Buyer' : 'Account'} ·{' '}
                {event.actor}
              </div>
              {event.kind === 'NFT purchased' && (
                <div>Seller · {event.seller}</div>
              )}
              {sepolia ? (
                <Link
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`https://sepolia.etherscan.io/tx/${event.hash}`}
                >
                  {event.hash}
                </Link>
              ) : (
                <div>{event.hash}</div>
              )}
            </details>
          </li>
        ))}
      </ol>
      {filtered.length > PAGE_SIZE && (
        <div className="history-controls">
          <Button
            disabled={!offset}
            onClick={() => setOffset(offset - PAGE_SIZE)}
          >
            Previous
          </Button>
          <span>
            {offset + 1}–{Math.min(offset + PAGE_SIZE, filtered.length)} of{' '}
            {filtered.length}
          </span>
          <Button
            disabled={offset + PAGE_SIZE >= filtered.length}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      )}
    </>
  );
}

/** Load only when this tab is open. Ignore delayed reads when a session changes. */
export function HistoryPanel({
  market,
  pool,
  account,
  sepolia,
}: {
  market: Market;
  pool: Pool;
  account: string;
  sepolia: boolean;
}) {
  const [before, setBefore] = useState<number>();
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState<HistoryPage>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    setPage(undefined);
    void market.getHistory(before).then(
      (result) => {
        if (active) setPage(result);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [market, before, retry]);
  return (
    <Stack spacing={2}>
      <div className="history-controls">
        <Button
          variant="outlined"
          size="small"
          disabled={!page?.from}
          onClick={() => setBefore(page?.from)}
        >
          Older blocks
        </Button>
        <Button
          size="small"
          disabled={!page || page.latest}
          onClick={() => setBefore((before ?? 0) + HISTORY_BLOCKS)}
        >
          Newer blocks
        </Button>
        <Button
          size="small"
          onClick={() => {
            setBefore(undefined);
            setRetry(retry + 1);
          }}
        >
          Latest
        </Button>
      </div>
      {failed ? (
        <Alert severity="warning">
          History unavailable for these blocks. Check your wallet RPC or try
          Latest.
        </Alert>
      ) : page ? (
        <>
          {page.points ? (
            <PoolChart points={page.points} pool={pool} />
          ) : (
            <Alert severity="warning">
              Chart unavailable. The RPC could not read historical reserves for
              blocks {page.from}–{page.to}.
            </Alert>
          )}
          <Transactions
            page={page}
            pool={pool}
            account={account}
            sepolia={sepolia}
          />
        </>
      ) : (
        <LinearProgress aria-label="Loading pool history" />
      )}
    </Stack>
  );
}
