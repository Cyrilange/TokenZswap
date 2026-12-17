import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { formatUnits } from 'ethers';
import {
  Alert,
  Box,
  Button,
  IconButton,
  Link,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  ArrowDownUp,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  ImageIcon,
} from 'lucide-react';
import {
  address,
  displayAmount,
  errorMessage,
  parseAmount,
  parseSlippageBps,
  minimumOutput,
  parseTokenId,
  quoteSwap,
  previewSwap,
} from './market';
import type { ListingPage, Pool, Token, TokenSide } from './market';
import type { MarketSession } from './useMarket';

type PanelProps = Pick<
  MarketSession,
  'account' | 'deployment' | 'market' | 'status' | 'transact' | 'revision'
> & { pool: Pool };

/** Shortens a hexadecimal wallet or collection address for compact display. */
export function shortAddress(value: string) {
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

/** Parses the typed deposit or payment and ensures the current wallet can afford it. */
function spend(value: string, token: Token) {
  const amount = parseAmount(value, token.decimals);
  if (amount > token.balance)
    throw new Error(`Insufficient ${token.symbol} balance.`);
  return amount;
}

/** A decimal amount field with its asset and the current wallet balance. */
function AmountField({
  label,
  value,
  token,
  update,
  disabled,
}: {
  label: string;
  value: string;
  token: Token;
  update: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <TextField
      fullWidth
      label={label}
      value={value}
      onChange={(event) => update(event.target.value)}
      disabled={disabled}
      placeholder="0.00"
      helperText={`Available ${displayAmount(token.balance, token.decimals)} ${token.symbol}`}
      slotProps={{
        inputLabel: { shrink: true },
        htmlInput: { inputMode: 'decimal', autoComplete: 'off' },
        input: {
          endAdornment: <span className="field-token">{token.symbol}</span>,
        },
      }}
    />
  );
}

/** Lets the user swap either pool asset and previews the output at the current reserves. */
export function SwapPanel({ pool, status, transact, market }: PanelProps) {
  const [side, setSide] = useState<TokenSide>('A');
  const [amount, setAmount] = useState('');
  const [slippage, setSlippage] = useState('1');
  const [validation, setValidation] = useState('');
  const input = pool[side];
  const output = pool[side === 'A' ? 'B' : 'A'];
  let quote: ReturnType<typeof previewSwap>;
  if (amount) {
    try {
      quote = previewSwap(parseAmount(amount, input.decimals), side, pool);
    } catch {
      /* Validate on submit. */
    }
  }
  let minimumLabel = 'Choose from 0% to 50%';
  try {
    if (quote)
      minimumLabel = `Minimum received ${displayAmount(minimumOutput(quote.received, parseSlippageBps(slippage)), output.decimals)} ${output.symbol}`;
  } catch {
    minimumLabel = 'Enter a slippage tolerance from 0% to 50%';
  }

  /** Validates the input and starts the approval and swap sequence. */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation('');
    try {
      const parsed = spend(amount, input);
      const expected = quoteSwap(parsed, side, pool);
      if (!expected)
        throw new Error(
          'The pool cannot return a positive output for this amount.',
        );
      const minOutput = minimumOutput(expected, parseSlippageBps(slippage));
      if (
        await transact(
          (market, report) => market.swap(side, parsed, minOutput, report),
          'Swap confirmed.',
        )
      )
        setAmount('');
    } catch (failure) {
      setValidation(errorMessage(failure));
    }
  }

  return (
    <Box component="form" onSubmit={submit}>
      <Stack spacing={2.25}>
        {market && !market.supportsSlippage && (
          <Alert severity="warning">
            This Sepolia AMM does not support minimum-output protection yet.
            Swaps are disabled until its owner deploys the updated AMM.
          </Alert>
        )}
        <AmountField
          label="You pay"
          value={amount}
          token={input}
          update={setAmount}
          disabled={Boolean(status)}
        />
        <div className="direction-row">
          <IconButton
            aria-label="Reverse swap direction"
            onClick={() => {
              setSide(side === 'A' ? 'B' : 'A');
              setValidation('');
            }}
            disabled={Boolean(status)}
          >
            <ArrowDownUp size={19} />
          </IconButton>
        </div>
        <div className="quote-box">
          <div>
            <div className="field-note">Estimated output</div>
            <div className="quote-number">
              {displayAmount(quote?.received ?? 0n, output.decimals)}
            </div>
          </div>
          <span className="field-token">{output.symbol}</span>
        </div>
        {quote && (
          <dl className="stats" aria-live="polite">
            <div>
              <dt>Price impact (excluding fee)</dt>
              <dd>{quote.impact}</dd>
            </div>
            <div>
              <dt>Swap fee</dt>
              <dd>
                {displayAmount(quote.fee, input.decimals)} {input.symbol}
              </dd>
            </div>
          </dl>
        )}
        <TextField
          label="Maximum slippage"
          type="number"
          value={slippage}
          onChange={(event) => setSlippage(event.target.value)}
          inputProps={{ min: 0, max: 50, step: 0.1, inputMode: 'decimal' }}
          disabled={Boolean(status)}
          helperText={minimumLabel}
        />
        <div className="field-note">
          If the confirmed output is below your minimum, the swap reverts.
        </div>
        {validation && <Alert severity="error">{validation}</Alert>}
        <Button
          type="submit"
          variant="contained"
          size="large"
          disabled={Boolean(status) || !amount || !market?.supportsSlippage}
          startIcon={<ArrowLeftRight size={17} />}
        >
          Swap tokens
        </Button>
      </Stack>
    </Box>
  );
}

/** Shows proportional deposit limits and supports partial and full LP redemption. */
export function LiquidityPanel({ pool, status, transact }: PanelProps) {
  const [withdraw, setWithdraw] = useState(false);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [shares, setShares] = useState('');
  const [validation, setValidation] = useState('');

  /** Validates the active form and clears inputs after the blockchain confirms. */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation('');
    try {
      if (withdraw) {
        const amount = spend(shares, pool.lp);
        if (
          await transact(
            (market, report) => market.removeLiquidity(amount, report),
            'Withdrawal confirmed.',
          )
        )
          setShares('');
      } else {
        const amountA = spend(a, pool.A);
        const amountB = spend(b, pool.B);
        if (
          await transact(
            (market, report) => market.addLiquidity(amountA, amountB, report),
            'Deposit confirmed.',
          )
        ) {
          setA('');
          setB('');
        }
      }
    } catch (failure) {
      setValidation(errorMessage(failure));
    }
  }

  return (
    <Box component="form" onSubmit={submit}>
      <Stack spacing={2.25}>
        <Stack direction="row" spacing={1} className="form-options">
          <Button
            type="button"
            aria-pressed={!withdraw}
            disabled={Boolean(status)}
            onClick={() => {
              setWithdraw(false);
              setValidation('');
            }}
          >
            Deposit
          </Button>
          <Button
            type="button"
            aria-pressed={withdraw}
            disabled={Boolean(status)}
            onClick={() => {
              setWithdraw(true);
              setValidation('');
            }}
          >
            Withdraw
          </Button>
        </Stack>
        {withdraw ? (
          <>
            <AmountField
              label="LP shares"
              value={shares}
              token={pool.lp}
              update={setShares}
              disabled={Boolean(status)}
            />
            <Button
              type="button"
              disabled={Boolean(status) || !pool.lp.balance}
              onClick={() =>
                setShares(formatUnits(pool.lp.balance, pool.lp.decimals))
              }
            >
              Use all LP shares
            </Button>
          </>
        ) : (
          <>
            <AmountField
              label={`Maximum ${pool.A.symbol}`}
              value={a}
              token={pool.A}
              update={setA}
              disabled={Boolean(status)}
            />
            <AmountField
              label={`Maximum ${pool.B.symbol}`}
              value={b}
              token={pool.B}
              update={setB}
              disabled={Boolean(status)}
            />
            <div className="field-note">
              The pool uses only the amounts needed at its current reserve
              ratio.
            </div>
          </>
        )}
        {validation && <Alert severity="error">{validation}</Alert>}
        <Button
          type="submit"
          variant="contained"
          size="large"
          disabled={Boolean(status) || (withdraw ? !shares : !a || !b)}
        >
          {withdraw ? 'Remove liquidity' : 'Add liquidity'}
        </Button>
      </Stack>
    </Box>
  );
}

/** Lists an owned NFT and shows paged offers with seller cancellation and buyer payment. */
export function MarketplacePanel({
  pool,
  market,
  deployment,
  account,
  status,
  transact,
  revision,
}: PanelProps) {
  const [collection, setCollection] = useState(deployment?.nft.address ?? '');
  const [tokenId, setTokenId] = useState('');
  const [price, setPrice] = useState('');
  const [side, setSide] = useState<TokenSide>('B');
  const [validation, setValidation] = useState('');
  const [listingError, setListingError] = useState('');
  const [cursor, setCursor] = useState<bigint>();
  const [page, setPage] = useState<ListingPage>();
  const [listingForm, setListingForm] = useState(false);

  useEffect(() => {
    if (!market) return;
    let active = true;
    void market.getListings(cursor).then(
      (next) => {
        if (active) {
          setPage(next);
          setListingError('');
        }
      },
      (failure: unknown) => {
        if (active) {
          setPage(undefined);
          setListingError(errorMessage(failure));
        }
      },
    );
    return () => {
      active = false;
    };
  }, [market, cursor, revision]);

  /** Validates the listing terms and resets the offer feed when escrow confirms. */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation('');
    try {
      const nft = address(collection);
      const id = parseTokenId(tokenId);
      const amount = parseAmount(price, pool[side].decimals);
      if (
        await transact(
          (activeMarket, report) =>
            activeMarket.list(nft, id, side, amount, report),
          'NFT listed in escrow.',
        )
      ) {
        setTokenId('');
        setPrice('');
        setCursor(undefined);
        setListingForm(false);
      }
    } catch (failure) {
      setValidation(errorMessage(failure));
    }
  }

  return (
    <Stack spacing={2.25}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography component="h3" variant="subtitle1">
          Active listings
        </Typography>
        <Button
          type="button"
          variant="outlined"
          aria-expanded={listingForm}
          disabled={Boolean(status)}
          onClick={() => setListingForm(!listingForm)}
        >
          {listingForm ? 'Hide listing form' : 'List an NFT'}
        </Button>
      </Stack>
      {listingForm && (
        <Box component="form" onSubmit={submit} className="listing-form">
          <Stack spacing={2}>
            <TextField
              label="Collection address"
              value={collection}
              onChange={(event) => setCollection(event.target.value)}
              disabled={Boolean(status)}
              required
            />
            <TextField
              label="NFT token ID"
              value={tokenId}
              onChange={(event) => setTokenId(event.target.value)}
              disabled={Boolean(status)}
              required
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
            />
            <Stack direction="row" spacing={1}>
              <TextField
                fullWidth
                label="Fixed price"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                disabled={Boolean(status)}
                required
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
              <TextField
                select
                label="Payment"
                value={side}
                onChange={(event) => setSide(event.target.value as TokenSide)}
                disabled={Boolean(status)}
                sx={{ minWidth: 105 }}
              >
                <MenuItem value="A">{pool.A.symbol}</MenuItem>
                <MenuItem value="B">{pool.B.symbol}</MenuItem>
              </TextField>
            </Stack>
            {validation && <Alert severity="error">{validation}</Alert>}
            <Button
              type="submit"
              variant="contained"
              disabled={Boolean(status)}
            >
              List NFT
            </Button>
          </Stack>
        </Box>
      )}
      {listingError && <Alert severity="error">{listingError}</Alert>}
      {!page && !listingError && (
        <div className="field-note" role="status">
          Loading listings…
        </div>
      )}
      {page?.listings.length === 0 && (
        <div className="quote-box">No active listings on this page.</div>
      )}
      {page?.listings.map((listing) => {
        const own = listing.seller === account;
        const token = pool[listing.payment];
        return (
          <div key={listing.id.toString()} className="listing-card">
            <span className="listing-icon">
              <ImageIcon size={22} />
            </span>
            <div className="listing-details">
              <strong>NFT #{listing.tokenId.toString()}</strong>
              <span title={listing.collection}>
                {shortAddress(listing.collection)} · Listing #
                {listing.id.toString()}
              </span>
            </div>
            <div className="listing-actions">
              <strong>
                {displayAmount(listing.price, token.decimals)} {token.symbol}
              </strong>
              <Button
                size="small"
                variant="outlined"
                disabled={
                  Boolean(status) || (!own && token.balance < listing.price)
                }
                onClick={() => {
                  if (own)
                    void transact(
                      (activeMarket, report) =>
                        activeMarket.cancel(listing.id, report),
                      'Listing cancelled. NFT returned.',
                    );
                  else
                    void transact(
                      (activeMarket, report) =>
                        activeMarket.buy(listing, report),
                      'NFT purchase confirmed.',
                    );
                }}
              >
                {own
                  ? 'Cancel listing'
                  : token.balance < listing.price
                    ? 'Insufficient balance'
                    : 'Buy NFT'}
              </Button>
            </div>
          </div>
        );
      })}
      {(cursor !== undefined || page?.next != null) && (
        <Stack direction="row" justifyContent="space-between">
          <Button
            disabled={cursor === undefined}
            onClick={() => {
              setPage(undefined);
              setCursor(undefined);
            }}
            startIcon={<ChevronLeft size={17} />}
          >
            Latest
          </Button>
          <Button
            disabled={page?.next == null}
            onClick={() => {
              if (page?.next != null) {
                setCursor(page.next);
                setPage(undefined);
              }
            }}
            endIcon={<ChevronRight size={17} />}
          >
            Older
          </Button>
        </Stack>
      )}
    </Stack>
  );
}

/** Funds local test gas and claims the two pool tokens. */
export function Faucet({
  pool,
  deployment,
  market,
  status,
  transact,
}: PanelProps) {
  return (
    <Stack spacing={1.5} className="faucet">
      <Stack direction="row" alignItems="center" spacing={1}>
        <CircleDollarSign size={17} />
        <Typography component="h3" variant="subtitle1">
          Test token faucet
        </Typography>
      </Stack>
      {market?.canFundLocally && (
        <Button
          variant="outlined"
          disabled={Boolean(status)}
          onClick={() => {
            void transact(
              (activeMarket, report) => activeMarket.fundLocalWallet(report),
              'Local test ETH received.',
            );
          }}
        >
          Get local test ETH
        </Button>
      )}
      <Stack direction="row" spacing={1}>
        {(['A', 'B'] as const).map((side) => (
          <Button
            key={side}
            variant="outlined"
            fullWidth
            disabled={Boolean(status)}
            onClick={() => {
              void transact(
                (market, report) => market.claim(side, report),
                `${pool[side].symbol} claim confirmed.`,
              );
            }}
          >
            Claim {pool[side].symbol}
          </Button>
        ))}
      </Stack>
      {deployment?.chainId === 11155111 && (
        <Link
          href="https://ethereum.org/developers/docs/networks/#sepolia"
          target="_blank"
          rel="noreferrer"
          variant="body2"
        >
          Get Sepolia ETH for gas
        </Link>
      )}
    </Stack>
  );
}
