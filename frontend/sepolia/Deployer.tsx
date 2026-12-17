import { useEffect, useRef, useState } from 'react';

import {
  Alert,
  Button,
  LinearProgress,
  Stack,
  TextField,
  createTheme,
} from '@mui/material';
import { WalletPicker } from '../src/WalletPicker';
import { useWalletOptions } from '../src/wallets';
import { displayAmount, errorMessage, walletState } from '../src/market';
import { Session, WaitingForRpc, steps, sf2, order } from './deployment';
import './style.css';

export const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#c3fa77' },
    background: { default: '#101513' },
  },
  typography: {
    fontFamily: 'system-ui, sans-serif',
    button: { textTransform: 'none', fontWeight: 700 },
  },
});

/** Link public transaction hashes to the correct testnet explorer. */
function Receipt({ hash }: { hash: string }) {
  return (
    <a
      target="_blank"
      rel="noreferrer"
      href={'https://sepolia.etherscan.io/tx/' + hash}
    >
      {hash.slice(0, 10)}…{hash.slice(-6)} ↗
    </a>
  );
}

/** One operator click per wallet prompt. Polling only reads a previously submitted hash. */
export function Deployer() {
  const { options, discover } = useWalletOptions();
  const [picker, setPicker] = useState(false);
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState('');
  const [retryRead, setRetryRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState('');
  const running = useRef(false);
  const n = session?.confirmed.length ?? 0;
  const pending = session?.pending;
  const complete = session?.deployment;
  const next =
    session && !pending && n < steps.length
      ? order(n, session.owner, session.known)
      : undefined;

  /** Serialize local actions and show wallet errors without losing a saved hash. */
  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
      setRetryRead(false);
    } catch (e) {
      setRetryRead(e instanceof WaitingForRpc);
      if (!(e instanceof WaitingForRpc)) setError(errorMessage(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!session || error) return;
    if (!retryRead && (!pending || (pending === 'signing' && n < 8))) return;
    const timer = window.setInterval(
      () => void run(() => session.refresh()),
      retryRead ? 8000 : 4000,
    );
    return () => window.clearInterval(timer);
  }, [session, pending, error, retryRead, n]);

  /** A competing tab cannot prompt for this owner's step at the same time. */
  async function exclusive(action: () => Promise<void>) {
    if (!session) return;
    await navigator.locks.request(
      session.key,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) throw new Error('Another deployment tab is active.');
        await action();
      },
    );
  }

  return (
    <main>
      <header>
        <strong>TokenZswap</strong>
        <span>Ethereum Sepolia · 11155111</span>
      </header>
      <h1>Deploy the SF2 / TKB exchange</h1>
      <p>
        Review each transaction in MetaMask. All 11 requests send 0 ETH. Sepolia
        gas fees apply. Keep this browser profile and URL to resume.
      </p>
      <section>
        <Stack spacing={2}>
          <div>
            Existing SF2 contract<code>{sf2}</code>
          </div>
          {!session ? (
            <>
              <p>
                Use the SF2 owner account with 110,000 SF2 and Sepolia ETH.
                Connecting only reads your account and the network.
              </p>
              <Button
                variant="contained"
                disabled={busy}
                onClick={() => {
                  discover();
                  setPicker(true);
                }}
              >
                Connect wallet
              </Button>
            </>
          ) : (
            <>
              <div>
                Deployer<code>{session.owner}</code>
              </div>
              <strong>
                {displayAmount(session.balance, 18)} SF2 ·{' '}
                {displayAmount(session.gas, 18)} ETH
              </strong>
              <LinearProgress
                variant="determinate"
                value={(100 * n) / steps.length}
              />
              <div>
                {n} of {steps.length} transactions confirmed
              </div>
              {next && (
                <>
                  <h2>
                    {n + 1}. {steps[n]}
                  </h2>
                  <div>
                    {next.to ? 'Contract' : 'New contract creation'}
                    <code>{next.to}</code>
                  </div>
                  {n === 4 && (
                    <div>
                      SF2 recipient<code>{session.known.sf2Faucet}</code>
                    </div>
                  )}
                  {[5, 6, 9].includes(n) && (
                    <div>
                      Approved spender<code>{session.known.amm}</code>
                    </div>
                  )}
                  {session.fundingError && (
                    <Alert severity="warning">{session.fundingError}</Alert>
                  )}
                  <Button
                    variant="contained"
                    disabled={
                      busy || retryRead || !!session.fundingError || !!error
                    }
                    onClick={() =>
                      void run(() => exclusive(() => session.send(n)))
                    }
                  >
                    Review step {n + 1} in MetaMask
                  </Button>
                </>
              )}
              {pending && (
                <>
                  {pending === 'signing' ? (
                    <Alert severity="warning">
                      Check MetaMask activity before retrying. A request was
                      interrupted before its hash was saved.
                    </Alert>
                  ) : (
                    <div>
                      Waiting for confirmation · <Receipt hash={pending} />
                    </div>
                  )}
                  <details>
                    <summary>
                      Recover a confirmed or replaced transaction
                    </summary>
                    <Stack spacing={1}>
                      <TextField
                        label="Confirmed transaction hash"
                        value={hash}
                        onChange={(event) => setHash(event.target.value.trim())}
                      />
                      <Button
                        disabled={busy || !hash}
                        onClick={() =>
                          void run(() =>
                            exclusive(async () => {
                              await session.recover(hash);
                              setHash('');
                              await session.refresh();
                            }),
                          )
                        }
                      >
                        Verify receipt
                      </Button>
                      {pending === 'signing' && (
                        <Button
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                'Only clear this request if MetaMask shows no pending or sent transaction for this step. Continue?',
                              )
                            )
                              void run(() =>
                                exclusive(() => session.recover('')),
                              );
                          }}
                        >
                          No transaction was sent
                        </Button>
                      )}
                    </Stack>
                  </details>
                </>
              )}
              {complete && (
                <>
                  <Alert severity="success">
                    Deployment verified. Save deployment.json for the exchange.
                  </Alert>
                  <Button
                    variant="contained"
                    download="deployment.json"
                    href={
                      'data:application/json;charset=utf-8,' +
                      encodeURIComponent(JSON.stringify(complete))
                    }
                  >
                    Download deployment.json
                  </Button>
                </>
              )}
              {!complete && (
                <Button
                  disabled={busy}
                  onClick={() => void run(() => session.refresh())}
                >
                  Refresh status
                </Button>
              )}
            </>
          )}
          {busy && (
            <div role="status">Checking Sepolia or waiting for the wallet…</div>
          )}
          {retryRead && (
            <Alert severity="info">
              Waiting for confirmation. Sepolia data is delayed. Retrying
              read-only checks automatically. Do not resend.
            </Alert>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </section>
      {session && (
        <section>
          <h2>Contract addresses</h2>
          {Object.entries(session.known).map(([name, value]) => (
            <p key={name}>
              {name}
              <code>{value}</code>
            </p>
          ))}
        </section>
      )}
      <section>
        <h2>Deployment plan</h2>
        <ol>
          {steps.map((label, i) => (
            <li key={label}>
              {label}{' '}
              {session?.confirmed[i] && <Receipt hash={session.confirmed[i]} />}
            </li>
          ))}
        </ol>
      </section>
      <WalletPicker
        open={picker}
        options={options}
        onClose={() => setPicker(false)}
        onRefresh={discover}
        onSelect={(option) => {
          setPicker(false);
          void run(async () => {
            const { account, chainId } = await walletState(
              option.provider,
              true,
            );
            if (!account || chainId !== 11155111)
              throw new Error(
                'Select Ethereum Sepolia and connect the SF2 owner account.',
              );
            const current = new Session(option.provider, account);
            setSession(current);
            await current.refresh();
          });
        }}
      />
    </main>
  );
}
