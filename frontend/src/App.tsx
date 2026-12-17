import { useState } from 'react';
import {
  Alert,
  Button,
  IconButton,
  LinearProgress,
  Stack,
  Tab,
  Tabs,
} from '@mui/material';
import {
  ArrowLeftRight,
  ChartLine,
  Box,
  ChevronDown,
  Droplets,
  ImageIcon,
  Layers3,
  LogOut,
  RefreshCw,
  WalletCards,
} from 'lucide-react';
import {
  Faucet,
  LiquidityPanel,
  MarketplacePanel,
  shortAddress,
  SwapPanel,
} from './Panels';
import { displayAmount } from './market';
import type { Pool } from './market';
import { useMarket } from './useMarket';
import { WalletPicker } from './WalletPicker';
import { HistoryPanel } from './HistoryPanel';
import { WalletView } from './WalletView';
import { useWalletOptions } from './wallets';

const viewDetails = [
  {
    name: 'Swap',
    heading: 'Swap tokens',
    description: 'Trade directly against the liquidity pool.',
    icon: ArrowLeftRight,
  },
  {
    name: 'Liquidity',
    heading: 'Manage liquidity',
    description: 'Supply both tokens or redeem your pool shares.',
    icon: Droplets,
  },
  {
    name: 'NFT market',
    heading: 'NFT marketplace',
    description: 'Trade escrowed NFTs at a fixed price in either pool token.',
    icon: ImageIcon,
  },
  {
    name: 'Wallet',
    heading: 'Wallet balances',
    description: 'View the assets held by your connected account.',
    icon: WalletCards,
  },
  {
    name: 'History',
    heading: 'Pool history',
    description: 'Pool-wide charts and AMM transactions, newest events first.',
    icon: ChartLine,
  },
];

/** Renders the connected wallet's balances alongside the actual on-chain pool inventory. */
function PoolSummary({
  pool,
  refresh,
  refreshing,
}: {
  pool?: Pool;
  refresh: () => void;
  refreshing: boolean;
}) {
  return (
    <section className="surface pool-surface" aria-labelledby="pool-heading">
      <div className="section-title">
        <div className="section-icon">
          <Layers3 size={20} />
        </div>
        <h2 id="pool-heading">Pool overview</h2>
        <IconButton
          title="Refresh pool"
          aria-label="Refresh pool"
          disabled={refreshing}
          onClick={refresh}
          sx={{ ml: 'auto' }}
        >
          <RefreshCw size={17} />
        </IconButton>
      </div>
      <div className="pair">
        <div className="pair-symbols" aria-hidden="true">
          <span>A</span>
          <span>B</span>
        </div>
        <div>
          <strong>
            {pool ? `${pool.A.symbol} / ${pool.B.symbol}` : 'Token A / Token B'}
          </strong>
          <div className="field-note">
            {pool
              ? `${pool.fee.toString()}% swap fee`
              : 'Constant-product pool'}
          </div>
        </div>
      </div>
      <dl className="stats">
        <div>
          <dt>{pool?.A.symbol ?? 'Token A'} reserve</dt>
          <dd data-testid="reserve-a">
            {pool ? displayAmount(pool.A.reserve, pool.A.decimals) : '—'}
          </dd>
        </div>
        <div>
          <dt>{pool?.B.symbol ?? 'Token B'} reserve</dt>
          <dd data-testid="reserve-b">
            {pool ? displayAmount(pool.B.reserve, pool.B.decimals) : '—'}
          </dd>
        </div>
        <div>
          <dt>Your LP shares</dt>
          <dd data-testid="lp-balance">
            {pool ? displayAmount(pool.lp.balance, pool.lp.decimals) : '—'}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/** Composes the three contract workflows, wallet controls and transaction feedback. */
export function App() {
  const [view, setView] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [trackedTokens, setTrackedTokens] = useState<string[]>([]);
  const { options, discover } = useWalletOptions();
  const session = useMarket();
  const {
    account,
    walletName,
    deployment,
    wrongChain,
    connecting,
    market,
    pool,
    status,
    error,
    notice,
    readFailed,
    connect,
    restorePermission,
    switchChain,
    disconnect,
    refresh,
  } = session;
  const selected = viewDetails[view];
  const network =
    deployment?.chainId === 11155111
      ? 'Ethereum Sepolia'
      : deployment
        ? 'Anvil Local'
        : 'Testnet';
  const busy = connecting || Boolean(status);
  const connectLabel = wrongChain ? `Switch to ${network}` : 'Connect wallet';

  /** Refreshes wallet discovery before displaying the chooser. */
  function chooseWallet() {
    discover();
    setPickerOpen(true);
  }

  return (
    <>
      <WalletPicker
        open={pickerOpen}
        options={options}
        onClose={() => setPickerOpen(false)}
        onRefresh={discover}
        onSelect={(option) => {
          setPickerOpen(false);
          void connect(option);
        }}
      />
      <header className="site-header">
        <div className="header-content">
          <a href="/" className="brand">
            <span className="brand-icon">
              <ArrowLeftRight size={21} strokeWidth={2.6} />
            </span>
            TokenZswap
          </a>
          <div className="header-actions">
            <span className="network">
              <span className="network-dot" />
              {network}
            </span>
            {account ? (
              <div className="wallet-connected">
                <Button
                  className="wallet-selector"
                  aria-label={`Change wallet (${walletName})`}
                  disabled={busy}
                  onClick={chooseWallet}
                  startIcon={<WalletCards size={16} />}
                  endIcon={<ChevronDown size={14} />}
                >
                  <span className="wallet-name">{walletName}</span>
                  <span title={account}>{shortAddress(account)}</span>
                </Button>
                <IconButton
                  aria-label="Disconnect wallet"
                  onClick={disconnect}
                  disabled={busy}
                  size="small"
                >
                  <LogOut size={15} />
                </IconButton>
              </div>
            ) : (
              <Button
                variant="contained"
                onClick={chooseWallet}
                disabled={busy}
                startIcon={<WalletCards size={17} />}
              >
                Connect wallet
              </Button>
            )}
          </div>
        </div>
      </header>
      <main className="main-shell">
        <div className="page-title">
          <h1>TokenZswap Exchange</h1>
          <p>
            Swap tokens, provide liquidity, and trade NFTs on a test network.
          </p>
        </div>
        <div className="workbench">
          <section
            className="surface trade-surface"
            aria-labelledby="trade-heading"
          >
            <Tabs
              variant="fullWidth"
              aria-label="Exchange views"
              value={view}
              onChange={(_, index: number) => setView(index)}
            >
              {viewDetails.map(({ name, icon: Icon }, index) => (
                <Tab
                  key={name}
                  id={`view-tab-${index}`}
                  aria-controls="workbench-panel"
                  label={name}
                  icon={<Icon size={17} />}
                  iconPosition="start"
                />
              ))}
            </Tabs>
            <div
              className="tab-content"
              id="workbench-panel"
              role="tabpanel"
              aria-labelledby={`view-tab-${view}`}
            >
              <h2 id="trade-heading">{selected.heading}</h2>
              <p className="panel-description">{selected.description}</p>
              <Stack spacing={1.5} className="alerts">
                {error && (
                  <Alert
                    severity="error"
                    action={
                      restorePermission && (
                        <Button
                          color="inherit"
                          size="small"
                          disabled={busy}
                          onClick={() => void restorePermission()}
                        >
                          Renew wallet access
                        </Button>
                      )
                    }
                  >
                    {error}
                  </Alert>
                )}
                {wrongChain && (
                  <Alert severity="warning">
                    This deployment is on {network}. Switch networks to
                    continue.
                  </Alert>
                )}
                {status && (
                  <Alert severity="info" role="status">
                    {status.phase === 'wallet'
                      ? 'Confirm in your wallet'
                      : status.phase === 'pending'
                        ? 'Pending confirmation'
                        : 'Preparing transaction'}{' '}
                    · {status.label}
                    {status.hash && (
                      <span title={status.hash}>
                        {' '}
                        · {shortAddress(status.hash)}
                      </span>
                    )}
                  </Alert>
                )}
                {notice && (
                  <Alert severity="success" role="status">
                    {notice}
                  </Alert>
                )}
              </Stack>
              {!account || wrongChain ? (
                <div className="connect-state">
                  <div className="connect-icon">
                    <WalletCards size={29} />
                  </div>
                  <strong>
                    {wrongChain
                      ? 'Switch networks to continue'
                      : 'Connect your wallet to get started'}
                  </strong>
                  <Button
                    variant="contained"
                    size="large"
                    onClick={
                      wrongChain ? () => void switchChain() : chooseWallet
                    }
                    disabled={busy}
                  >
                    {connectLabel}
                  </Button>
                </div>
              ) : view === 3 && market && deployment ? (
                <WalletView
                  key={account}
                  market={market}
                  account={account}
                  deployment={deployment}
                  network={network}
                  pool={pool}
                  poolReadFailed={readFailed}
                  revision={session.revision}
                  refresh={refresh}
                  tracked={trackedTokens}
                  setTracked={setTrackedTokens}
                />
              ) : !pool ? (
                <div className="connect-state" role="status">
                  {market && !readFailed ? (
                    <>
                      <LinearProgress sx={{ width: '100%' }} />
                      <span>Loading balances and reserves…</span>
                    </>
                  ) : (
                    <>
                      <Box size={25} />
                      <span>Pool data is unavailable.</span>
                      {market && (
                        <Button onClick={refresh}>Retry pool read</Button>
                      )}
                    </>
                  )}
                </div>
              ) : view === 4 && market && deployment ? (
                <HistoryPanel
                  key={`${account}-${session.revision}`}
                  market={market}
                  pool={pool}
                  account={account}
                  sepolia={deployment.chainId === 11155111}
                />
              ) : view === 0 ? (
                <SwapPanel {...session} pool={pool} />
              ) : view === 1 ? (
                <LiquidityPanel {...session} pool={pool} />
              ) : (
                <MarketplacePanel {...session} pool={pool} />
              )}
            </div>
          </section>
          <aside className="side-column" aria-label="Pool and test tokens">
            <PoolSummary
              pool={pool}
              refresh={refresh}
              refreshing={!market || busy}
            />
            {pool && (
              <section className="surface faucet-surface">
                <Faucet {...session} pool={pool} />
              </section>
            )}
          </aside>
        </div>
      </main>
    </>
  );
}
