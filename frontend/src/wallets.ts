import { useEffect, useState } from 'react';
import type { Wallet } from './market';

export type WalletOption = {
  id: string;
  name: string;
  provider: Wallet;
};

type LegacyProvider = Wallet & {
  isMetaMask?: boolean;
  isTrust?: boolean;
  isTrustWallet?: boolean;
  isCoinbaseWallet?: boolean;
  isRabby?: boolean;
  providers?: unknown[];
};

type WalletWindow = Window & {
  ethereum?: LegacyProvider;
  trustwallet?: LegacyProvider & { ethereum?: unknown };
};

const uuidV4 =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

/** Checks the minimum EIP-1193 shape before forwarding requests to an injected object. */
function isProvider(value: unknown): value is LegacyProvider {
  return (
    typeof value === 'object' &&
    value !== null &&
    'request' in value &&
    typeof value.request === 'function'
  );
}

/** Reads an EIP-6963 announcement. Names are displayed as text and wallet-supplied icons are ignored. */
function announcedWallet(event: Event): WalletOption | null {
  const detail = (
    event as CustomEvent<
      | { info?: { uuid?: unknown; name?: unknown }; provider?: unknown }
      | undefined
    >
  ).detail;
  const { uuid, name } = detail?.info ?? {};
  if (
    !isProvider(detail?.provider) ||
    typeof uuid !== 'string' ||
    !uuidV4.test(uuid) ||
    typeof name !== 'string' ||
    !name.trim()
  ) {
    return null;
  }
  return {
    id: uuid.toLowerCase(),
    name: /^trust(?: wallet)?$/i.test(name.trim())
      ? 'Trust Wallet'
      : name.trim().slice(0, 80),
    provider: detail.provider,
  };
}

/** Picks a display label for an older injection. Capability flags are hints for display only. */
function legacyName(provider: LegacyProvider, trustProvider: unknown) {
  if (provider === trustProvider || provider.isTrust || provider.isTrustWallet)
    return 'Trust Wallet';
  if (provider.isRabby) return 'Rabby Wallet';
  if (provider.isCoinbaseWallet) return 'Coinbase Wallet';
  if (provider.isMetaMask) return 'MetaMask';
  return 'Browser wallet';
}

/** Collects older EIP-1193 injections without offering the same object more than once. */
function legacyWallets(browser: WalletWindow): WalletOption[] {
  const trustProvider = browser.trustwallet?.ethereum ?? browser.trustwallet;
  const ethereum = browser.ethereum;
  const injected = Array.isArray(ethereum?.providers)
    ? ethereum.providers.filter(isProvider)
    : [];
  // The main injection can itself be a wallet omitted from its provider list.
  if (isProvider(ethereum) && !injected.includes(ethereum)) {
    const name = legacyName(ethereum, trustProvider);
    if (
      !injected.length ||
      (name !== 'Browser wallet' &&
        !injected.some(
          (provider) => legacyName(provider, trustProvider) === name,
        ))
    ) {
      injected.push(ethereum);
    }
  }
  return [...new Set([trustProvider, ...injected].filter(isProvider))].map(
    (provider, index) => ({
      id: `legacy:${index}`,
      name: legacyName(provider, trustProvider),
      provider,
    }),
  );
}

/** Discovers browser wallets on demand without prompting any of them to share an account. */
export function useWalletOptions() {
  const [discovered, setDiscovered] = useState<WalletOption[]>([]);
  const [legacy, setLegacy] = useState<WalletOption[]>([]);

  /** Refreshes older injections and asks extensions to replay their standard announcements. */
  function discover() {
    setLegacy(legacyWallets(window));
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  }

  useEffect(() => {
    /** Accepts each announced UUID and provider reference at most once in this page. */
    function addWallet(event: Event) {
      const option = announcedWallet(event);
      if (!option) return;
      setDiscovered((known) =>
        known.some(
          ({ id, provider }) =>
            id === option.id || provider === option.provider,
        )
          ? known
          : [...known, option],
      );
    }

    /** Rereads older providers that inject after page initialization. */
    function refreshLegacy() {
      setLegacy(legacyWallets(window));
    }

    window.addEventListener('eip6963:announceProvider', addWallet);
    window.addEventListener('ethereum#initialized', refreshLegacy);
    return () => {
      window.removeEventListener('eip6963:announceProvider', addWallet);
      window.removeEventListener('ethereum#initialized', refreshLegacy);
    };
  }, []);

  // Some extensions expose a distinct EIP-1193 wrapper for the same wallet.
  const options = [
    ...discovered,
    ...legacy.filter(
      ({ provider, name }) =>
        !discovered.some(
          (option) =>
            option.provider === provider ||
            (name !== 'Browser wallet' &&
              option.name.toLowerCase() === name.toLowerCase()),
        ),
    ),
  ];
  return { options, discover };
}
