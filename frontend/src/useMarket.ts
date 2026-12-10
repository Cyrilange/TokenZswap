import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createMarket,
  errorMessage,
  isWalletUnauthorized,
  loadDeployment,
  renewWalletAccess,
  switchNetwork,
  walletState,
} from './market';
import type {
  Deployment,
  Market,
  Pool,
  ReportStatus,
  TransactionStatus,
} from './market';
import type { WalletOption } from './wallets';

/** Manages the wallet session, confirmed transaction feedback, and refreshed on-chain balances. */
export function useMarket() {
  const [deployment, setDeployment] = useState<Deployment>();
  const [session, setSession] = useState<{
    option: WalletOption;
    account: string | null;
    chainId: number;
  }>();
  const [connecting, setConnecting] = useState(false);
  const [permissionWallet, setPermissionWallet] = useState<WalletOption>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState<TransactionStatus>();
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{ market: Market; pool: Pool }>();
  const [failedRead, setFailedRead] = useState<Market>();
  const running = useRef(false);
  const connectingRef = useRef(false);
  const option = session?.option;
  const wallet = option?.provider;
  const account = session?.account;
  const wrongChain = Boolean(
    account && deployment && session?.chainId !== deployment.chainId,
  );
  const market = useMemo(() => {
    if (!wallet || !deployment || !account || wrongChain) return undefined;
    return createMarket(wallet, deployment, account);
  }, [wallet, deployment, account, wrongChain]);
  const pool =
    market && snapshot?.market === market ? snapshot.pool : undefined;

  useEffect(() => {
    let active = true;
    void loadDeployment().then(
      (result) => {
        if (active) setDeployment(result);
      },
      (failure: unknown) => {
        if (active) setError(errorMessage(failure));
      },
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!wallet || !option) return;
    const activeWallet = wallet;
    const activeOption = option;
    let active = true;
    let request = 0;
    /** Rereads account and chain together, discarding out-of-order wallet responses. */
    function sync() {
      const current = ++request;
      void walletState(activeWallet).then(
        (next) => {
          if (active && current === request) {
            setSession((selected) =>
              selected?.option === activeOption
                ? { option: activeOption, ...next }
                : selected,
            );
          }
        },
        (failure: unknown) => {
          if (active && current === request) {
            setError(errorMessage(failure));
            if (isWalletUnauthorized(failure))
              setPermissionWallet(activeOption);
          }
        },
      );
    }
    /** Immediately clears the active session if the provider disconnects. */
    function reset() {
      ++request;
      setSession((selected) =>
        selected?.option === activeOption ? undefined : selected,
      );
    }
    sync();
    wallet.on?.('accountsChanged', sync);
    wallet.on?.('chainChanged', sync);
    wallet.on?.('disconnect', reset);
    return () => {
      active = false;
      wallet.removeListener?.('accountsChanged', sync);
      wallet.removeListener?.('chainChanged', sync);
      wallet.removeListener?.('disconnect', reset);
    };
  }, [wallet, option]);

  useEffect(() => {
    if (!market) return;
    let active = true;
    void market.getPool().then(
      (next) => {
        if (active) {
          setSnapshot({ market, pool: next });
          setFailedRead(undefined);
        }
      },
      (failure: unknown) => {
        if (active) {
          setSnapshot(undefined);
          setFailedRead(market);
          setError(errorMessage(failure));
          if (option && isWalletUnauthorized(failure))
            setPermissionWallet(option);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [market, option, revision]);

  /** Requests account access only from the wallet explicitly selected by the user. */
  async function connect(selected: WalletOption, renew = false) {
    if (connectingRef.current || running.current) return;
    connectingRef.current = true;
    setError('');
    setNotice('');
    setConnecting(true);
    try {
      const next = renew
        ? await renewWalletAccess(selected.provider)
        : await walletState(selected.provider, true);
      if (!next.account)
        throw new Error('Your wallet did not share an account.');
      setSession({ option: selected, ...next });
      setPermissionWallet(undefined);
      setRevision((value) => value + 1);
    } catch (failure) {
      setError(errorMessage(failure));
      setPermissionWallet(
        renew || isWalletUnauthorized(failure) ? selected : undefined,
      );
    } finally {
      connectingRef.current = false;
      setConnecting(false);
    }
  }

  /** Reopens the permission prompt for the wallet that denied access. */
  async function restorePermission() {
    if (permissionWallet) await connect(permissionWallet, true);
  }

  /** Switches only the connected wallet to the deployment chain and refreshes its account. */
  async function switchChain() {
    if (
      !wallet ||
      !option ||
      !deployment ||
      connectingRef.current ||
      running.current
    )
      return;
    connectingRef.current = true;
    setError('');
    setConnecting(true);
    try {
      await switchNetwork(wallet, deployment);
      const next = await walletState(wallet);
      setSession((selected) =>
        selected?.option === option ? { option, ...next } : selected,
      );
    } catch (failure) {
      setError(errorMessage(failure));
      if (isWalletUnauthorized(failure)) setPermissionWallet(option);
    } finally {
      connectingRef.current = false;
      setConnecting(false);
    }
  }

  /** Removes the current account from the app without requesting further wallet permissions. */
  function disconnect() {
    setSession(undefined);
    setPermissionWallet(undefined);
    setError('');
    setNotice('');
  }

  /** Manually refreshes pool and listing reads after activity outside this app. */
  function refresh() {
    setError('');
    setRevision((value) => value + 1);
  }

  /** Executes a form action once, surfaces approval and transaction status, then refreshes reads. */
  async function transact(
    action: (activeMarket: Market, report: ReportStatus) => Promise<void>,
    success: string,
  ) {
    if (!market || running.current || connectingRef.current) return false;
    running.current = true;
    setError('');
    setNotice('');
    setStatus({ phase: 'preparing', label: 'Checking transaction' });
    try {
      await action(market, setStatus);
      setNotice(success);
      setPermissionWallet(undefined);
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      if (option && isWalletUnauthorized(failure)) setPermissionWallet(option);
      return false;
    } finally {
      running.current = false;
      setStatus(undefined);
      setRevision((value) => value + 1);
    }
  }

  return {
    account,
    walletName: option?.name,
    deployment,
    wrongChain,
    connecting,
    market,
    pool,
    status,
    error,
    notice,
    revision,
    readFailed: Boolean(market && failedRead === market),
    connect,
    restorePermission: permissionWallet ? restorePermission : undefined,
    switchChain,
    disconnect,
    refresh,
    transact,
  };
}

export type MarketSession = ReturnType<typeof useMarket>;
