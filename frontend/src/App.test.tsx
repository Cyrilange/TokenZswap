import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { createMarket, loadDeployment } from './market';
import type { Deployment, Market, Pool, ReportStatus, Wallet } from './market';

vi.mock('./market', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./market')>()),
  createMarket: vi.fn(),
  loadDeployment: vi.fn(),
}));

const owner = '0x0000000000000000000000000000000000000001';
const second = '0x0000000000000000000000000000000000000002';
const asset = {
  address: owner,
  abi: ['function totalSupply() view returns (uint256)'],
};
const deployment: Deployment = {
  chainId: 31337,
  amm: asset,
  tokenA: asset,
  sf2Faucet: asset,
  tokenB: asset,
  lp: asset,
  nft: asset,
};
const token = { balance: 2000n, decimals: 0, symbol: 'SF2', reserve: 1000n };
const pool: Pool = {
  A: token,
  B: { ...token, symbol: 'TKB' },
  lp: { ...token, symbol: 'TZLP', balance: 20n },
  fee: 3n,
  feeDenominator: 100n,
};
const listing = {
  id: 0n,
  seller: second,
  collection: owner,
  tokenId: 5n,
  price: 12n,
  payment: 'A' as const,
};

/** Returns an injected provider that can change its accounts and chain in a component test. */
function fakeWallet(initialChain = '0x7a69', connected = true) {
  const subscriptions = new Map<string, () => void>();
  const state = { chain: initialChain, accounts: connected ? [owner] : [] };
  const wallet: Wallet = {
    request: vi.fn(async ({ method }) => {
      if (method === 'eth_accounts') return state.accounts;
      if (method === 'eth_requestAccounts') return (state.accounts = [owner]);
      if (method === 'eth_chainId') return state.chain;
      if (method === 'wallet_switchEthereumChain') state.chain = '0x7a69';
      return null;
    }),
    on: (event, listener) => {
      subscriptions.set(event, listener);
    },
    removeListener: (event) => {
      subscriptions.delete(event);
    },
  };
  return {
    wallet,
    state,
    emit: (event: string) => subscriptions.get(event)?.(),
  };
}

/** Creates controllable read and write results while keeping React wallet and form logic real. */
function fakeMarket() {
  const market = {
    canFundLocally: false,
    supportsSlippage: true,
    getHistory: vi.fn<Market['getHistory']>(),
    fundLocalWallet: vi
      .fn<Market['fundLocalWallet']>()
      .mockResolvedValue(undefined),
    getPool: vi.fn<Market['getPool']>().mockResolvedValue(pool),
    getNativeBalance: vi
      .fn<Market['getNativeBalance']>()
      .mockResolvedValue(2_000_000_000_000_000_000n),
    getTokenBalance: vi
      .fn<Market['getTokenBalance']>()
      .mockResolvedValue({ balance: 42n, symbol: 'DEMO', decimals: 0 }),
    getListings: vi
      .fn<Market['getListings']>()
      .mockResolvedValue({ listings: [listing], next: null }),
    claim: vi.fn<Market['claim']>().mockResolvedValue(undefined),
    swap: vi.fn<Market['swap']>().mockResolvedValue(undefined),
    addLiquidity: vi.fn<Market['addLiquidity']>().mockResolvedValue(undefined),
    removeLiquidity: vi
      .fn<Market['removeLiquidity']>()
      .mockResolvedValue(undefined),
    list: vi.fn<Market['list']>().mockResolvedValue(undefined),
    buy: vi.fn<Market['buy']>().mockResolvedValue(undefined),
    cancel: vi.fn<Market['cancel']>().mockResolvedValue(undefined),
  };
  vi.mocked(createMarket).mockReturnValue(market);
  return market;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadDeployment).mockResolvedValue(deployment);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Renders the app with one older browser injection and explicitly chooses it. */
async function connectBrowserWallet(
  user: ReturnType<typeof userEvent.setup>,
  wallet: Wallet,
) {
  vi.stubGlobal('ethereum', wallet);
  render(<App />);
  await user.click(
    screen.getAllByRole('button', { name: 'Connect wallet' })[0],
  );
  await user.click(
    await screen.findByRole('button', { name: 'Browser wallet' }),
  );
}

it('guides users when there is no injected wallet or configured deployment', async () => {
  vi.mocked(loadDeployment).mockRejectedValue(
    new Error('No deployment configured.'),
  );
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByText('No deployment configured.')).toBeVisible();
  await user.click(
    screen.getAllByRole('button', { name: 'Connect wallet' })[0],
  );
  expect(await screen.findByText(/No Ethereum wallet detected/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Install MetaMask' })).toBeVisible();
});

it('uses explicit authorization, switches the wrong network and reacts to a wallet change', async () => {
  fakeMarket();
  const { wallet, state, emit } = fakeWallet('0x1', false);
  const user = userEvent.setup();
  await connectBrowserWallet(user, wallet);
  await screen.findByText(/This deployment is on Anvil/);
  await user.click(
    await screen.findByRole('button', { name: 'Switch to Anvil Local' }),
  );
  await screen.findByRole('textbox', { name: 'You pay' });
  state.accounts = [second];
  emit('accountsChanged');
  await waitFor(() =>
    expect(createMarket).toHaveBeenLastCalledWith(wallet, deployment, second),
  );
  emit('disconnect');
  expect(
    await screen.findByText('Connect your wallet to get started'),
  ).toBeVisible();
});

it('disables swaps when the deployed AMM lacks minimum-output protection', async () => {
  fakeMarket().supportsSlippage = false;
  const user = userEvent.setup();
  await connectBrowserWallet(user, fakeWallet().wallet);
  await screen.findByRole('textbox', { name: 'You pay' });
  expect(
    screen.getByText(/does not support minimum-output protection yet/i),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Swap tokens' })).toBeDisabled();
});

it('validates input, shows wallet and mining states, refreshes the pool and handles rejection', async () => {
  const market = fakeMarket();
  const user = userEvent.setup();
  let reportStatus: ReportStatus | undefined;
  let confirm: (() => void) | undefined;
  market.swap.mockImplementationOnce((_side, _amount, _minimum, report) => {
    reportStatus = report;
    return new Promise<void>((resolve) => {
      confirm = resolve;
    });
  });
  await connectBrowserWallet(user, fakeWallet().wallet);
  const amount = await screen.findByRole('textbox', { name: 'You pay' });
  await user.type(amount, '2001');
  await user.click(screen.getByRole('button', { name: 'Swap tokens' }));
  expect(await screen.findByText('Insufficient SF2 balance.')).toBeVisible();
  await user.clear(amount);
  await user.type(amount, '100');
  await user.click(
    screen.getByRole('button', { name: 'Reverse swap direction' }),
  );
  await user.click(screen.getByRole('button', { name: 'Swap tokens' }));
  expect(market.swap).toHaveBeenCalledWith(
    'B',
    100n,
    87n,
    expect.any(Function),
  );
  expect(await screen.findByText(/Preparing transaction/)).toBeVisible();
  reportStatus?.({ label: 'Swap tokens', phase: 'wallet' });
  expect(await screen.findByText(/Confirm in your wallet/)).toBeVisible();
  reportStatus?.({
    label: 'Swap tokens',
    phase: 'pending',
    hash: '0x1112223344',
  });
  expect(await screen.findByText(/Pending confirmation/)).toBeVisible();
  confirm?.();
  expect(await screen.findByText('Swap confirmed.')).toBeVisible();
  await waitFor(() => expect(market.getPool).toHaveBeenCalledTimes(2));
  market.claim.mockRejectedValueOnce({ code: 4001 });
  await user.click(screen.getByRole('button', { name: 'Claim SF2' }));
  expect(
    await screen.findByText('You rejected the wallet request.'),
  ).toBeVisible();
});

it('submits the two deposit limits and lets the user redeem the full LP balance', async () => {
  const market = fakeMarket();
  const user = userEvent.setup();
  await connectBrowserWallet(user, fakeWallet().wallet);
  await screen.findByRole('textbox', { name: 'You pay' });
  await user.click(screen.getByRole('tab', { name: 'Liquidity' }));
  await user.type(screen.getByRole('textbox', { name: 'Maximum SF2' }), '7');
  await user.type(screen.getByRole('textbox', { name: 'Maximum TKB' }), '8');
  await user.click(screen.getByRole('button', { name: 'Add liquidity' }));
  expect(market.addLiquidity).toHaveBeenCalledWith(
    7n,
    8n,
    expect.any(Function),
  );
  await screen.findByText('Deposit confirmed.');
  await user.click(screen.getByRole('button', { name: 'Withdraw' }));
  await user.click(screen.getByRole('button', { name: 'Use all LP shares' }));
  await user.click(screen.getByRole('button', { name: 'Remove liquidity' }));
  expect(market.removeLiquidity).toHaveBeenCalledWith(
    20n,
    expect.any(Function),
  );
  await screen.findByText('Withdrawal confirmed.');
});

it('pages listings, shows buyer and seller actions, and sends validated listing terms', async () => {
  const market = fakeMarket();
  market.getListings.mockImplementation(async (before) =>
    before === 1n
      ? { listings: [{ ...listing, id: 1n, seller: owner }], next: null }
      : { listings: [listing], next: 1n },
  );
  const user = userEvent.setup();
  await connectBrowserWallet(user, fakeWallet().wallet);
  await screen.findByRole('textbox', { name: 'You pay' });
  await user.click(screen.getByRole('tab', { name: 'NFT market' }));
  await user.click(await screen.findByRole('button', { name: 'Buy NFT' }));
  expect(market.buy).toHaveBeenCalledWith(listing, expect.any(Function));
  await screen.findByText('NFT purchase confirmed.');
  await user.click(screen.getByRole('button', { name: 'Older' }));
  await user.click(
    await screen.findByRole('button', { name: 'Cancel listing' }),
  );
  expect(market.cancel).toHaveBeenCalledWith(1n, expect.any(Function));
  await screen.findByText('Listing cancelled. NFT returned.');
  await user.click(screen.getByRole('button', { name: 'Latest' }));
  await screen.findByRole('button', { name: 'Buy NFT' });
  await user.click(screen.getByRole('button', { name: 'List an NFT' }));
  await user.type(screen.getByRole('textbox', { name: /NFT token ID/ }), '5');
  await user.type(screen.getByRole('textbox', { name: /Fixed price/ }), '12');
  await user.click(screen.getByRole('button', { name: 'List NFT' }));
  expect(market.list).toHaveBeenCalledWith(
    owner,
    5n,
    'B',
    12n,
    expect.any(Function),
  );
  await screen.findByText('NFT listed in escrow.');
  await user.click(screen.getByRole('button', { name: 'Disconnect wallet' }));
  expect(screen.getByText('Connect your wallet to get started')).toBeVisible();
});

it('retries a failed pool read and surfaces a listing read failure separately', async () => {
  const market = fakeMarket();
  market.getPool.mockRejectedValueOnce(
    new Error('Node temporarily unavailable.'),
  );
  market.getListings.mockRejectedValueOnce(new Error('Listing read failed.'));
  const user = userEvent.setup();
  await connectBrowserWallet(user, fakeWallet().wallet);
  expect(
    await screen.findByText('Node temporarily unavailable.'),
  ).toBeVisible();
  await user.click(
    await screen.findByRole('button', { name: 'Retry pool read' }),
  );
  await screen.findByRole('textbox', { name: 'You pay' });
  await user.click(screen.getByRole('tab', { name: 'NFT market' }));
  expect(await screen.findByText('Listing read failed.')).toBeVisible();
});

it('discovers MetaMask and Trust Wallet together, and sends requests only to the selected wallet', async () => {
  fakeMarket();
  const user = userEvent.setup();
  const metaMask = fakeWallet();
  const trust = fakeWallet();
  const trustLegacy = fakeWallet();
  const metaMaskAddressRequest = vi.spyOn(metaMask.wallet, 'request');
  const trustAddressRequest = vi.spyOn(trust.wallet, 'request');
  trustAddressRequest.mockResolvedValueOnce([second]);
  trust.state.accounts = [second];
  vi.stubGlobal('ethereum', metaMask.wallet);
  vi.stubGlobal('trustwallet', { ethereum: trustLegacy.wallet });

  /** Replays browser announcements, including one duplicate and a malformed entry. */
  function announce() {
    for (const [uuid, name, provider] of [
      ['896ccbc0-73da-4887-b409-cd2b564d0eb4', 'MetaMask', metaMask.wallet],
      ['896ccbc0-73da-4887-b409-cd2b564d0eb5', 'Trust', trust.wallet],
      ['896ccbc0-73da-4887-b409-cd2b564d0eb5', 'Duplicate', trust.wallet],
      ['invalid', 'Invalid announcement', {}],
    ]) {
      window.dispatchEvent(
        new CustomEvent('eip6963:announceProvider', {
          detail: { info: { uuid, name }, provider },
        }),
      );
    }
  }

  const listener = vi.spyOn(window, 'removeEventListener');
  window.addEventListener('eip6963:requestProvider', announce);
  try {
    const { unmount } = render(<App />);
    expect(metaMaskAddressRequest).not.toHaveBeenCalled();
    expect(trustAddressRequest).not.toHaveBeenCalled();
    await user.click(
      screen.getAllByRole('button', { name: 'Connect wallet' })[0],
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Choose a wallet',
    });
    expect(dialog).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'MetaMask' })).toHaveLength(1);
    expect(
      screen.getAllByRole('button', { name: 'Trust Wallet' }),
    ).toHaveLength(1);
    expect(
      screen.queryByRole('button', { name: 'Duplicate' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Invalid announcement' }),
    ).not.toBeInTheDocument();
    await user.click(
      await screen.findByRole('button', { name: 'Trust Wallet' }),
    );
    await waitFor(() =>
      expect(createMarket).toHaveBeenLastCalledWith(
        trust.wallet,
        deployment,
        second,
      ),
    );
    expect(metaMaskAddressRequest).not.toHaveBeenCalled();
    expect(trustLegacy.wallet.request).not.toHaveBeenCalled();
    await user.click(
      await screen.findByRole('button', {
        name: 'Change wallet (Trust Wallet)',
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'MetaMask' }));
    await waitFor(() =>
      expect(createMarket).toHaveBeenLastCalledWith(
        metaMask.wallet,
        deployment,
        owner,
      ),
    );
    const requestCount = trustAddressRequest.mock.calls.length;
    trust.emit('accountsChanged');
    expect(trustAddressRequest).toHaveBeenCalledTimes(requestCount);
    unmount();
    expect(listener).toHaveBeenCalledWith(
      'eip6963:announceProvider',
      expect.any(Function),
    );
  } finally {
    window.removeEventListener('eip6963:requestProvider', announce);
    listener.mockRestore();
  }
});

it('reports a rejected wallet connection and still allows selection of another wallet', async () => {
  fakeMarket();
  const user = userEvent.setup();
  const denied = fakeWallet();
  vi.spyOn(denied.wallet, 'request').mockRejectedValueOnce({ code: 4001 });
  const trust = fakeWallet();
  vi.stubGlobal('ethereum', {
    providers: [
      Object.assign(denied.wallet, { isMetaMask: true }),
      trust.wallet,
    ],
  });
  vi.stubGlobal('trustwallet', { ethereum: trust.wallet });
  render(<App />);
  await user.click(
    screen.getAllByRole('button', { name: 'Connect wallet' })[0],
  );
  await user.click(await screen.findByRole('button', { name: 'MetaMask' }));
  expect(
    await screen.findByText('You rejected the wallet request.'),
  ).toBeVisible();
  expect(createMarket).not.toHaveBeenCalled();
  await user.click(
    (await screen.findAllByRole('button', { name: 'Connect wallet' }))[0],
  );
  expect(screen.getAllByRole('button', { name: 'Trust Wallet' })).toHaveLength(
    1,
  );
  await user.click(await screen.findByRole('button', { name: 'Trust Wallet' }));
  expect(
    await screen.findByRole('button', { name: 'Change wallet (Trust Wallet)' }),
  ).toBeVisible();
});

it('guides MetaMask setup when only Trust Wallet is detected and finds a late primary provider', async () => {
  fakeMarket();
  const user = userEvent.setup();
  const trust = Object.assign(fakeWallet().wallet, { isTrustWallet: true });
  vi.stubGlobal('ethereum', trust);
  render(<App />);
  await user.click(
    screen.getAllByRole('button', { name: 'Connect wallet' })[0],
  );
  expect(
    await screen.findByRole('button', { name: 'Trust Wallet' }),
  ).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Install MetaMask' }),
  ).toHaveAttribute('href', 'https://metamask.io/download/');
  expect(
    screen.queryByRole('button', { name: 'MetaMask' }),
  ).not.toBeInTheDocument();

  const metaMask = Object.assign(fakeWallet().wallet, {
    isMetaMask: true,
    providers: [trust],
  });
  vi.stubGlobal('ethereum', metaMask);
  await user.click(screen.getByRole('button', { name: 'Check again' }));
  expect(
    screen.queryByRole('link', { name: 'Install MetaMask' }),
  ).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Trust Wallet' })).toHaveLength(
    1,
  );
  expect(metaMask.request).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'MetaMask' }));
  await waitFor(() =>
    expect(createMarket).toHaveBeenLastCalledWith(metaMask, deployment, owner),
  );
  expect(trust.request).not.toHaveBeenCalled();
});

it('shows wallet balances, tracks a token, and refreshes the portfolio when the account changes', async () => {
  const market = fakeMarket();
  const user = userEvent.setup();
  const { wallet, state, emit } = fakeWallet();
  await connectBrowserWallet(user, wallet);
  await user.click(await screen.findByRole('tab', { name: 'Wallet' }));
  expect(await screen.findByText('2 ETH')).toBeVisible();
  expect(await screen.findByText('2,000 SF2')).toBeVisible();
  expect(screen.getByText('2,000 TKB')).toBeVisible();
  expect(screen.getByText('20 TZLP')).toBeVisible();

  const contractField = screen.getByRole('textbox', {
    name: 'ERC-20 contract address',
  });
  const track = screen.getByRole('button', { name: 'Track token' });
  await user.type(contractField, 'invalid');
  await user.click(track);
  expect(
    screen.getByText('Enter a valid ERC-20 contract address.'),
  ).toBeVisible();
  await user.clear(contractField);
  await user.type(contractField, owner);
  await user.click(track);
  expect(screen.getByText('This token is already listed.')).toBeVisible();
  await user.clear(contractField);
  await user.type(contractField, second);
  await user.click(track);
  expect(await screen.findByText('42 DEMO')).toBeVisible();
  expect(market.getTokenBalance).toHaveBeenLastCalledWith(second);

  market.getNativeBalance.mockResolvedValueOnce(5_000_000_000_000_000_000n);
  await user.click(screen.getByRole('button', { name: 'Refresh balances' }));
  expect(await screen.findByText('5 ETH')).toBeVisible();
  market.getNativeBalance.mockRejectedValueOnce(new Error('RPC unavailable'));
  market.getTokenBalance.mockResolvedValueOnce({
    balance: 1n,
    symbol: 'DEMO',
    decimals: 0,
  });
  state.accounts = [second];
  emit('accountsChanged');
  expect(await screen.findByText('1 DEMO')).toBeVisible();
  expect(await screen.findByText('Unavailable')).toBeVisible();
  await user.click(screen.getByRole('button', { name: /Remove token/ }));
  expect(screen.queryByText('1 DEMO')).not.toBeInTheDocument();
});

it('renews wallet access after an unauthorized faucet request and leaves the retry to the user', async () => {
  const market = fakeMarket();
  const { wallet } = fakeWallet();
  const user = userEvent.setup();
  market.claim.mockRejectedValueOnce({
    code: 'UNKNOWN_ERROR',
    info: { error: { code: 4100 } },
  });
  await connectBrowserWallet(user, wallet);
  await user.click(await screen.findByRole('button', { name: 'Claim SF2' }));
  expect(
    await screen.findByText(/has not authorized this account/),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Renew wallet access' }));
  await waitFor(() =>
    expect(wallet.request).toHaveBeenCalledWith({
      method: 'wallet_requestPermissions',
      params: [{ eth_accounts: {} }],
    }),
  );
  expect(market.claim).toHaveBeenCalledTimes(1);
  await user.click(await screen.findByRole('button', { name: 'Claim SF2' }));
  expect(await screen.findByText('SF2 claim confirmed.')).toBeVisible();
});

it('offers local test ETH before claiming from the token faucet', async () => {
  const market = fakeMarket();
  market.canFundLocally = true;
  const user = userEvent.setup();
  await connectBrowserWallet(user, fakeWallet().wallet);
  await user.click(
    await screen.findByRole('button', { name: 'Get local test ETH' }),
  );
  expect(market.fundLocalWallet).toHaveBeenCalledWith(expect.any(Function));
  expect(await screen.findByText('Local test ETH received.')).toBeVisible();
});

it('opens history on demand, explores prices and filters purchases by seller', async () => {
  const market = fakeMarket();
  const base = {
    actor: second,
    hash: '0x123456789abc',
    index: 0,
    block: 2010,
    deltaA: 0n,
    deltaB: 0n,
  };
  market.getHistory.mockResolvedValue({
    from: 11,
    to: 2010,
    latest: true,
    events: [
      {
        ...base,
        kind: 'NFT purchased',
        seller: owner,
        price: 25n,
        payment: 'B',
        id: 5n,
      },
      {
        ...base,
        index: 1,
        kind: 'NFT listed',
        seller: second,
        price: 18n,
        payment: 'A',
        id: 6n,
      },
      { ...base, index: 2, kind: 'NFT cancelled', id: 6n },
      {
        ...base,
        index: 3,
        kind: 'Deposit',
        shares: 5n,
        deltaA: 3n,
        deltaB: 4n,
      },
      {
        ...base,
        index: 4,
        kind: 'Swap',
        amountIn: 10n,
        amountOut: 9n,
        input: 'B',
      },
      ...Array.from({ length: 5 }, (_, i) => ({
        ...base,
        kind: 'Withdrawal' as const,
        index: i + 5,
        shares: 1n,
      })),
    ],
    points: [
      { block: 11, A: 0n, B: 0n },
      { block: 12, A: 5n, B: 10n },
      { block: 2010, A: 10n, B: 12n },
    ],
  });
  const user = userEvent.setup();
  await connectBrowserWallet(user, fakeWallet().wallet);
  await screen.findByRole('textbox', { name: 'You pay' });
  expect(market.getHistory).not.toHaveBeenCalled();
  await user.click(screen.getByRole('tab', { name: 'History' }));
  await screen.findByText('1.2 TKB per SF2');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('9–10 of 10')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Previous' }));
  await user.click(screen.getByRole('checkbox', { name: 'My wallet' }));
  expect(screen.getByText('NFT sold')).toBeVisible();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  await user.selectOptions(
    screen.getByLabelText('Filter transactions'),
    'Swap',
  );
  expect(screen.getByText(/No matching AMM/)).toBeVisible();
  fireEvent.change(screen.getByRole('slider'), { target: { value: '22' } });
  expect(screen.getByText('2 TKB per SF2')).toBeVisible();
  fireEvent.change(screen.getByRole('slider'), { target: { value: '11' } });
  expect(screen.getByText('No liquidity')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'TKB reserve' }));
  expect(screen.getByText('0 TKB')).toBeVisible();
  market.getHistory.mockResolvedValueOnce({
    from: 0,
    to: 10,
    latest: false,
    events: [],
  });
  await user.click(screen.getByRole('button', { name: 'Older blocks' }));
  await screen.findByText(/Chart unavailable/);
  expect(market.getHistory).toHaveBeenLastCalledWith(11);
  market.getHistory.mockRejectedValueOnce(new Error('Offline'));
  await user.click(screen.getByRole('button', { name: 'Newer blocks' }));
  await screen.findByText(/History unavailable/);
  await user.click(screen.getByRole('button', { name: 'Latest' }));
  await screen.findByText('1.2 TKB per SF2');
});
