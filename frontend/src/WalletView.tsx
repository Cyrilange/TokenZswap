import { useEffect, useState } from 'react';
import type { Dispatch, FormEvent, SetStateAction } from 'react';
import { Button, IconButton, Stack, TextField } from '@mui/material';
import { Plus, RefreshCw, X } from 'lucide-react';
import { address, displayAmount } from './market';
import type { Deployment, Market, Pool, TokenBalance } from './market';
import { shortAddress } from './Panels';

type WalletViewProps = {
  market: Market;
  account: string;
  deployment: Deployment;
  network: string;
  pool?: Pool;
  poolReadFailed: boolean;
  revision: number;
  refresh: () => void;
  tracked: string[];
  setTracked: Dispatch<SetStateAction<string[]>>;
};

/** Shows an exact on-chain balance rounded only for display, or its read status. */
function WalletBalance({ balance }: { balance?: TokenBalance | null }) {
  if (balance === undefined) return 'Loading…';
  if (balance === null) return 'Unavailable';
  return `${displayAmount(balance.balance, balance.decimals)} ${balance.symbol}`;
}

/** Lists assets for the active account and reads any additional ERC-20s the user tracks. */
export function WalletView({
  market,
  account,
  deployment,
  network,
  pool,
  poolReadFailed,
  revision,
  refresh,
  tracked,
  setTracked,
}: WalletViewProps) {
  const [native, setNative] = useState<TokenBalance | null>();
  const [balances, setBalances] = useState<Record<string, TokenBalance | null>>(
    {},
  );
  const [contractInput, setContractInput] = useState('');
  const [validation, setValidation] = useState('');
  const pendingPoolBalance = poolReadFailed ? null : undefined;

  useEffect(() => {
    let active = true;
    void market.getNativeBalance().then(
      (balance) => {
        if (active) setNative({ balance, symbol: 'ETH', decimals: 18 });
      },
      () => {
        if (active) setNative(null);
      },
    );
    return () => {
      active = false;
    };
  }, [market, revision]);

  useEffect(() => {
    let active = true;
    for (const token of tracked) {
      void market.getTokenBalance(token).then(
        (balance) => {
          if (active)
            setBalances((previous) => ({ ...previous, [token]: balance }));
        },
        () => {
          if (active)
            setBalances((previous) => ({ ...previous, [token]: null }));
        },
      );
    }
    return () => {
      active = false;
    };
  }, [market, revision, tracked]);

  /** Tracks a checksummed contract address once, excluding assets that are already built in. */
  function addToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let contract: string;
    try {
      contract = address(contractInput);
    } catch {
      setValidation('Enter a valid ERC-20 contract address.');
      return;
    }
    const builtIn = [
      deployment.tokenA.address,
      deployment.tokenB.address,
      deployment.lp.address,
    ];
    if (
      [...builtIn, ...tracked].some(
        (token) => token.toLowerCase() === contract.toLowerCase(),
      )
    ) {
      setValidation('This token is already listed.');
      return;
    }
    setTracked((previous) => [...previous, contract]);
    setValidation('');
    setContractInput('');
  }

  return (
    <Stack spacing={2.2}>
      <div className="wallet-overview">
        <div>
          <span className="field-note">{network}</span>
          <div className="wallet-address">{account}</div>
        </div>
        <Button
          size="small"
          onClick={refresh}
          startIcon={<RefreshCw size={15} />}
        >
          Refresh balances
        </Button>
      </div>
      <dl className="wallet-assets" aria-label="Wallet assets">
        <div>
          <dt>Ether</dt>
          <dd>
            <WalletBalance balance={native} />
          </dd>
        </div>
        <div>
          <dt>Token A</dt>
          <dd>
            <WalletBalance balance={pool?.A ?? pendingPoolBalance} />
          </dd>
        </div>
        <div>
          <dt>Token B</dt>
          <dd>
            <WalletBalance balance={pool?.B ?? pendingPoolBalance} />
          </dd>
        </div>
        <div>
          <dt>Pool shares</dt>
          <dd>
            <WalletBalance balance={pool?.lp ?? pendingPoolBalance} />
          </dd>
        </div>
        {tracked.map((token) => (
          <div key={token}>
            <dt>
              <span title={token}>{shortAddress(token)}</span>
            </dt>
            <dd>
              <WalletBalance balance={balances[token]} />
              <IconButton
                aria-label={`Remove token ${shortAddress(token)}`}
                size="small"
                onClick={() =>
                  setTracked((previous) =>
                    previous.filter((entry) => entry !== token),
                  )
                }
              >
                <X size={15} />
              </IconButton>
            </dd>
          </div>
        ))}
      </dl>
      <form className="wallet-token-form" onSubmit={addToken}>
        <TextField
          fullWidth
          label="ERC-20 contract address"
          value={contractInput}
          onChange={(event) => {
            setContractInput(event.target.value);
            setValidation('');
          }}
          error={Boolean(validation)}
          helperText={validation}
          slotProps={{ htmlInput: { autoComplete: 'off', spellCheck: false } }}
        />
        <Button
          type="submit"
          variant="outlined"
          startIcon={<Plus size={16} />}
          disabled={!contractInput.trim()}
        >
          Track token
        </Button>
      </form>
    </Stack>
  );
}
