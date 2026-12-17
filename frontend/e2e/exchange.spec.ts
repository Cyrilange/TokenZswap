import { randomBytes } from 'node:crypto';
import { Contract, JsonRpcProvider, getAddress } from 'ethers';
import type { Deployment } from '../src/market';
import type { Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const rpc = process.env.ANVIL_RPC_URL ?? 'http://127.0.0.1:8545';

/** Forwards EIP-1193 calls to disposable Anvil wallet accounts. */
async function rpcRequest(method: string, params: unknown[] = []) {
  const response = await fetch(rpc, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return response.json();
}

/** Injects a controlled wallet that forwards Ethereum reads and writes to the isolated node. */
async function injectWallet(page: Page, account: string) {
  await page.exposeFunction('testAnvilRequest', rpcRequest);
  await page.addInitScript((account) => {
    let connected = false;
    type ToolWindow = Window & {
      testAnvilRequest?: (
        method: string,
        params?: unknown[],
      ) => Promise<{
        result?: unknown;
        error?: { code: number; message: string };
      }>;
    };
    Object.defineProperty(window, 'ethereum', {
      value: {
        /** Emulates MetaMask account approval and then submits transactions to Anvil. */
        async request({
          method,
          params = [],
        }: {
          method: string;
          params?: unknown[];
        }) {
          if (method === 'eth_requestAccounts') connected = true;
          if (method === 'eth_accounts' || method === 'eth_requestAccounts')
            return connected ? [account] : [];
          const response = await (window as ToolWindow).testAnvilRequest!(
            method,
            params,
          );
          if (response.error)
            throw Object.assign(
              new Error(response.error.message),
              response.error,
            );
          return response.result;
        },
      },
    });
  }, account);
}

/** Lists the demo NFT for 12 SF2 and waits for confirmed escrow. */
async function listDemoForSF2(page: Page) {
  await page.getByRole('button', { name: 'List an NFT' }).click();
  await page
    .getByRole('spinbutton', { name: 'NFT token ID' })
    .or(page.getByRole('textbox', { name: 'NFT token ID' }))
    .fill('0');
  await page.getByRole('textbox', { name: 'Fixed price' }).fill('12');
  await page.getByRole('combobox', { name: 'Payment' }).click();
  await page.getByRole('option', { name: 'SF2' }).click();
  await page.getByRole('button', { name: 'List NFT', exact: true }).click();
  await expect(page.getByText('NFT listed in escrow.')).toBeVisible();
  await expect(page.getByText('12 SF2')).toBeVisible();
}

/** Exercises all mandatory browser workflows using an injected provider backed by real Anvil. */
test('wallet swaps, deposits, withdraws, buys, lists, and cancels', async ({
  page,
}) => {
  const accounts = (await rpcRequest('eth_accounts')).result as string[];
  expect(accounts.length).toBeGreaterThan(4);
  const buyer = accounts[1];
  await injectWallet(page, buyer);

  await page.goto('/');
  await page
    .getByRole('banner')
    .getByRole('button', { name: 'Connect wallet' })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Browser wallet' })
    .click();
  await expect(page.getByTestId('reserve-a')).toHaveText('10,000');
  await page.getByRole('button', { name: 'Claim SF2' }).click();
  await expect(page.getByText('SF2 claim confirmed.')).toBeVisible();
  await page.getByRole('button', { name: 'Claim TKB' }).click();
  await expect(page.getByText('TKB claim confirmed.')).toBeVisible();
  await expect(page.getByText('Available 1,000 SF2')).toBeVisible();

  await page.getByRole('tab', { name: 'Wallet', exact: true }).click();
  const assets = page.getByLabel('Wallet assets');
  await expect(assets.getByText('1,000 SF2')).toBeVisible();
  await expect(assets.getByText('1,000 TKB')).toBeVisible();
  await expect(assets.getByText(/ ETH$/)).toBeVisible();
  await expect(assets.getByText('0 TZLP')).toBeVisible();
  await page.getByRole('tab', { name: 'Swap', exact: true }).click();

  await page.getByRole('textbox', { name: 'You pay' }).fill('100');
  await expect(page.getByRole('button', { name: 'Swap tokens' })).toBeEnabled();
  await expect(page.getByText('Minimum received 95.107457 TKB')).toBeVisible();
  await expect(page.getByLabel('Maximum slippage')).toHaveValue('1');
  await page.getByRole('heading', { name: 'Swap tokens' }).click();
  await expect(page.getByText('0.96%', { exact: true })).toBeVisible();
  await expect(page.getByText('3 SF2', { exact: true })).toBeVisible();
  const screenshotDir = process.env.SCREENSHOT_DIR;
  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({
      path: resolve(screenshotDir, 'swap.png'),
      animations: 'disabled',
    });
  }
  await page.getByRole('button', { name: 'Swap tokens' }).click();
  await expect(page.getByText('Swap confirmed.')).toBeVisible();
  await expect(page.getByTestId('reserve-a')).toHaveText('10,100');

  await page.getByRole('button', { name: 'Reverse swap direction' }).click();
  await page.getByRole('textbox', { name: 'You pay' }).fill('10');
  await page.getByRole('button', { name: 'Swap tokens' }).click();
  await expect(page.getByTestId('reserve-a')).not.toHaveText('10,100');
  await expect(page.getByText('Swap confirmed.')).toBeVisible();

  await page.getByRole('tab', { name: 'Liquidity' }).click();
  await page.getByRole('textbox', { name: 'Maximum SF2' }).fill('10');
  await page.getByRole('textbox', { name: 'Maximum TKB' }).fill('10');
  await page.getByRole('button', { name: 'Add liquidity' }).click();
  await expect(page.getByText('Deposit confirmed.')).toBeVisible();
  await expect(page.getByTestId('lp-balance')).not.toHaveText('0');
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  const shares = page.getByTestId('lp-balance');
  const beforeWithdrawal = await shares.innerText();
  await page.getByRole('textbox', { name: 'LP shares' }).fill('1');
  await page.getByRole('button', { name: 'Remove liquidity' }).click();
  await expect(page.getByText('Withdrawal confirmed.')).toBeVisible();
  await expect(shares).not.toHaveText(beforeWithdrawal);
  await expect(shares).not.toHaveText('0');
  await page.getByRole('button', { name: 'Use all LP shares' }).click();
  await page.getByRole('button', { name: 'Remove liquidity' }).click();
  await expect(page.getByText('Withdrawal confirmed.')).toBeVisible();
  await expect(page.getByTestId('lp-balance')).toHaveText('0');

  await page.getByRole('tab', { name: 'NFT market' }).click();
  await expect(page.getByText('25 TKB')).toBeVisible();
  if (screenshotDir)
    await page.screenshot({
      path: resolve(screenshotDir, 'marketplace.png'),
      animations: 'disabled',
    });
  await page.getByRole('button', { name: 'Buy NFT' }).click();
  await expect(page.getByText('NFT purchase confirmed.')).toBeVisible();
  await expect(
    page.getByText('No active listings on this page.'),
  ).toBeVisible();
  await listDemoForSF2(page);
  await page.getByRole('button', { name: 'Cancel listing' }).click();
  await expect(
    page.getByText('Listing cancelled. NFT returned.'),
  ).toBeVisible();
  await expect(
    page.getByText('No active listings on this page.'),
  ).toBeVisible();
  // Relist the returned NFT and settle the second sale from a different wallet.
  await listDemoForSF2(page);
  const secondBuyer = accounts[4];
  const config: Deployment = await (
    await page.request.get('/deployment.json')
  ).json();
  const provider = new JsonRpcProvider(rpc);
  const sf2 = new Contract(config.tokenA.address, config.tokenA.abi, provider);
  const nft = new Contract(config.nft.address, config.nft.abi, provider);
  const amm = new Contract(config.amm.address, config.amm.abi, provider);
  const other = await page.context().newPage();
  try {
    expect(await nft.ownerOf(0n)).toBe(getAddress(config.amm.address));
    const sellerBefore: bigint = await sf2.balanceOf(buyer);
    const reserves = await Promise.all([amm.reserveA(), amm.reserveB()]);
    await injectWallet(other, secondBuyer);
    await other.goto('/');
    await other
      .getByRole('banner')
      .getByRole('button', { name: 'Connect wallet' })
      .click();
    await other
      .getByRole('dialog')
      .getByRole('button', { name: 'Browser wallet' })
      .click();
    await other.getByRole('button', { name: 'Claim SF2' }).click();
    await expect(other.getByText('SF2 claim confirmed.')).toBeVisible();
    await other.getByRole('tab', { name: 'NFT market' }).click();
    await other.getByRole('button', { name: 'Buy NFT' }).click();
    await expect(other.getByText('NFT purchase confirmed.')).toBeVisible();
    expect(await nft.ownerOf(0n)).toBe(getAddress(secondBuyer));
    expect(await sf2.balanceOf(secondBuyer)).toBe(988n * 10n ** 18n);
    expect(await sf2.balanceOf(buyer)).toBe(sellerBefore + 12n * 10n ** 18n);
    expect(await Promise.all([amm.reserveA(), amm.reserveB()])).toEqual(
      reserves,
    );
  } finally {
    provider.destroy();
    await other.close();
  }
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(
    page.getByRole('img', { name: /Spot price by block/ }),
  ).toBeVisible();
  await expect(page.getByText('NFT sold', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'SF2 reserve' }).click();
  await expect(
    page.getByRole('img', { name: /SF2 reserve by block/ }),
  ).toBeVisible();
  await page.getByRole('slider').press('Home');
  await expect(page.getByText('Block 0', { exact: true })).toBeVisible();
  await page.getByRole('slider').press('End');
  await page.getByLabel('My wallet').check();
  await page.getByLabel('Filter transactions').selectOption('Swap');
  await expect(page.locator('.event-list li')).toHaveCount(2);
  await expect(page.locator('.event-list')).toContainText(
    '100 SF2 → 96.068139 TKB',
  );
  if (screenshotDir) {
    await page.getByRole('button', { name: 'Spot price' }).click();
    await page.screenshot({
      path: resolve(screenshotDir, 'history.png'),
      animations: 'disabled',
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator('.event-list summary').first().click();
  if (screenshotDir) {
    await page.screenshot({
      path: resolve(screenshotDir, 'history-mobile.png'),
      fullPage: true,
      animations: 'disabled',
    });
  }
  expect(
    await page.locator('body').evaluate((body) => body.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.getByRole('button', { name: 'Disconnect wallet' }).click();
  await expect(
    page.getByText('Connect your wallet to get started'),
  ).toBeVisible();
});

/** Checks the wallet entry point at narrow phone width without a wallet extension. */
test('mobile layout keeps wallet and exchange navigation visible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await expect(
    page.getByRole('banner').getByRole('button', { name: 'Connect wallet' }),
  ).toBeVisible();
  await expect(page.getByRole('tab', { name: 'NFT market' })).toBeVisible();
  expect(
    await page.locator('body').evaluate((body) => body.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

/** Exercises provider coexistence and signing on Anvil with two separately controlled wallets. */
test('MetaMask and Trust Wallet route transactions to their own Anvil accounts', async ({
  page,
}) => {
  const accounts = (await rpcRequest('eth_accounts')).result as string[];
  expect(accounts.length).toBeGreaterThan(3);
  const wallets = [
    {
      name: 'MetaMask',
      uuid: '97c44b81-2fd7-4658-9049-37a2d4d9d046',
      account: accounts[2],
      chain: '0x1',
    },
    {
      name: 'Trust Wallet',
      uuid: '0b285dba-74ef-4bb6-8463-13b1fa51f995',
      account: accounts[3],
      chain: '0x7a69',
    },
  ];
  const requests: { name: string; method: string; params: unknown[] }[] = [];
  let metaMaskAuthorizedToSend = false;
  await page.exposeFunction(
    'testWalletRpc',
    async (name: string, method: string, params: unknown[]) => {
      requests.push({ name, method, params });
      if (name === 'MetaMask' && method === 'wallet_requestPermissions') {
        metaMaskAuthorizedToSend = true;
        return { result: [] };
      }
      if (
        name === 'MetaMask' &&
        method === 'eth_sendTransaction' &&
        !metaMaskAuthorizedToSend
      ) {
        return {
          error: {
            code: 4100,
            message:
              'The requested account and/or method has not been authorized by the user.',
          },
        };
      }
      if (
        [
          'eth_requestAccounts',
          'eth_accounts',
          'eth_chainId',
          'wallet_switchEthereumChain',
        ].includes(method)
      )
        return {};
      return rpcRequest(method, params);
    },
  );
  await page.addInitScript((wallets) => {
    type ToolWindow = Window & {
      testWalletRpc?: (
        name: string,
        method: string,
        params: unknown[],
      ) => Promise<{
        result?: unknown;
        error?: { code: number; message: string };
      }>;
    };
    const providers = wallets.map(({ name, uuid, account, chain }) => {
      let connected = false;
      return {
        info: {
          name,
          uuid,
          rdns: `test.${name.toLowerCase().replaceAll(' ', '')}`,
        },
        provider: {
          /** Keeps account approval and network selection private to this provider. */
          async request({
            method,
            params = [],
          }: {
            method: string;
            params?: unknown[];
          }) {
            const response = await (window as ToolWindow).testWalletRpc!(
              name,
              method,
              params,
            );
            if (method === 'eth_requestAccounts') connected = true;
            if (method === 'eth_requestAccounts' || method === 'eth_accounts')
              return connected ? [account] : [];
            if (method === 'eth_chainId') return chain;
            if (method === 'wallet_switchEthereumChain') {
              chain = (params[0] as { chainId: string }).chainId;
              return null;
            }
            if (response.error)
              throw Object.assign(
                new Error(response.error.message),
                response.error,
              );
            return response.result;
          },
        },
      };
    });
    Object.defineProperty(window, 'ethereum', { value: providers[0].provider });
    window.addEventListener('eip6963:requestProvider', () => {
      for (const detail of providers)
        window.dispatchEvent(
          new CustomEvent('eip6963:announceProvider', { detail }),
        );
    });
  }, wallets);

  await page.goto('/');
  await page
    .getByRole('banner')
    .getByRole('button', { name: 'Connect wallet' })
    .click();
  const chooser = page.getByRole('dialog', { name: 'Choose a wallet' });
  await expect(chooser.getByRole('button', { name: 'MetaMask' })).toBeVisible();
  await expect(
    chooser.getByRole('button', { name: 'Trust Wallet' }),
  ).toBeVisible();
  expect(requests).toEqual([]);
  await chooser.getByRole('button', { name: 'Trust Wallet' }).click();
  await page.getByRole('button', { name: 'Claim TKB' }).click();
  await expect(page.getByText('TKB claim confirmed.')).toBeVisible();
  expect(requests.every(({ name }) => name === 'Trust Wallet')).toBe(true);

  await page
    .getByRole('button', { name: 'Change wallet (Trust Wallet)' })
    .click();
  await chooser.getByRole('button', { name: 'MetaMask' }).click();
  await page.getByRole('button', { name: 'Switch to Anvil Local' }).click();
  await page.getByRole('button', { name: 'Claim SF2' }).click();
  await expect(page.getByText(/has not authorized this account/)).toBeVisible();
  await page.getByRole('button', { name: 'Renew wallet access' }).click();
  await expect(
    page.getByRole('button', { name: 'Renew wallet access' }),
  ).toHaveCount(0);
  expect(
    requests.filter(({ method }) => method === 'eth_sendTransaction'),
  ).toHaveLength(2);
  await page.getByRole('button', { name: 'Claim SF2' }).click();
  await expect(page.getByText('SF2 claim confirmed.')).toBeVisible();

  const signatures = requests.filter(
    ({ method }) => method === 'eth_sendTransaction',
  );
  expect(
    signatures.map(({ name, params }) => [
      name,
      (params[0] as { from: string }).from.toLowerCase(),
    ]),
  ).toEqual([
    ['Trust Wallet', wallets[1].account.toLowerCase()],
    ['MetaMask', wallets[0].account.toLowerCase()],
    ['MetaMask', wallets[0].account.toLowerCase()],
  ]);
});

/** Proves a fresh account can get local ETH and sign a normal token claim afterward. */
test('funds a fresh local wallet before claiming SF2', async ({ page }) => {
  expect((await rpcRequest('web3_clientVersion')).result).toMatch(/^anvil\//i);
  expect((await rpcRequest('eth_chainId')).result).toBe('0x7a69');
  const account = `0x${randomBytes(20).toString('hex')}`;
  await rpcRequest('anvil_impersonateAccount', [account]);
  try {
    await page.route('**/deployment.json', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        json: { ...(await response.json()), rpcUrl: rpc },
      });
    });
    await injectWallet(page, account);
    await page.goto('/');
    await page
      .getByRole('banner')
      .getByRole('button', { name: 'Connect wallet' })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Browser wallet' })
      .click();
    await page.getByRole('button', { name: 'Claim SF2' }).click();
    await expect(
      page.getByText(/Your wallet has no test ETH for gas/),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Get local test ETH' }).click();
    await expect(page.getByText('Local test ETH received.')).toBeVisible({
      timeout: 20000,
    });
    expect(
      BigInt((await rpcRequest('eth_getBalance', [account, 'latest'])).result),
    ).toBe(10n ** 18n);
    await page.getByRole('button', { name: 'Claim SF2' }).click();
    await expect(page.getByText('SF2 claim confirmed.')).toBeVisible();
  } finally {
    await rpcRequest('anvil_stopImpersonatingAccount', [account]);
  }
});
