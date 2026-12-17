import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  address,
  createMarket,
  displayAmount,
  errorMessage,
  loadDeployment,
  parseAmount,
  parseTokenId,
  parseSlippageBps,
  minimumOutput,
  quoteSwap,
  previewSwap,
  renewWalletAccess,
  switchNetwork,
  walletState,
} from './market';
import type { Deployment, Pool, Wallet } from './market';

const asset = {
  address: '0x0000000000000000000000000000000000000001',
  abi: ['function totalSupply() view returns (uint256)'],
};
const deployment: Deployment = {
  chainId: 31337,
  rpcUrl: 'http://127.0.0.1:8545',
  amm: asset,
  tokenA: asset,
  sf2Faucet: asset,
  tokenB: asset,
  lp: asset,
  nft: asset,
};
const token = { balance: 2000n, decimals: 0, symbol: 'TEST', reserve: 1000n };
const pool: Pool = {
  A: token,
  B: { ...token, reserve: 2000n },
  lp: token,
  fee: 3n,
  feeDenominator: 100n,
};

afterEach(() => vi.unstubAllGlobals());

describe('exact token and listing amounts', () => {
  it('parses slippage and computes minimum output with integer arithmetic', () => {
    expect(parseSlippageBps('1')).toBe(100n);
    expect(parseSlippageBps('0.25')).toBe(25n);
    expect(minimumOutput(99_000n, 100n)).toBe(98_010n);
    expect(() => parseSlippageBps('-1')).toThrow('slippage');
    expect(() => parseSlippageBps('50.01')).toThrow('50%');
    expect(() => parseSlippageBps('0.001')).toThrow('slippage');
  });

  it('handles large precise token amounts, token identifiers and tiny balances', () => {
    expect(parseAmount('9007199254740993.000000000000000001', 18)).toBe(
      9007199254740993000000000000000001n,
    );
    expect(parseAmount(' 3.14 ', 6)).toBe(3140000n);
    expect(parseTokenId('0')).toBe(0n);
    expect(parseTokenId('9007199254740993')).toBe(9007199254740993n);
    expect(displayAmount(1n, 18)).toBe('<0.000001');
    expect(displayAmount(1n, 255)).toBe('<0.000001');
    expect(displayAmount(-123n, 2)).toBe('-1.23');
    expect(displayAmount(12345600000n, 6)).toBe('12,345.6');
    expect(displayAmount(0n, 0)).toBe('0');
  });

  it('rejects invalid addresses, negative amounts, overprecision and uint256 overflow', () => {
    expect(() => address('0x0000000000000000000000000000000000000000')).toThrow(
      'non-zero',
    );
    expect(() => parseAmount('-1', 18)).toThrow('positive');
    expect(() => parseAmount('1e3', 18)).toThrow('positive');
    expect(() => parseAmount('0.0001', 3)).toThrow('decimal places');
    expect(() => parseAmount('0', 18)).toThrow('positive');
    expect(() => parseTokenId('2.3')).toThrow('whole number');
    expect(() => parseTokenId((1n << 256n).toString())).toThrow('too large');
  });

  it('isolates curve impact from fees and output rounding in either direction', () => {
    expect(previewSwap(100n, 'A', pool)).toEqual({
      received: 176n,
      fee: 3n,
      impact: '8.84%',
    });
    expect(previewSwap(100n, 'B', pool)?.impact).toBe('4.63%');
    expect(previewSwap(1n, 'A', pool)).toBeUndefined();
    const deep = {
      ...pool,
      A: { ...token, reserve: 10n ** 24n },
      B: { ...token, reserve: 10n ** 24n },
    };
    expect(previewSwap(100n, 'B', deep)?.impact).toBe('<0.01%');
    expect(previewSwap(10n ** 40n, 'A', deep)?.impact).toBe('>99.99%');
    expect(previewSwap(10n ** 22n, 'A', deep)?.impact).toBe('0.96%');
  });

  it('matches on-chain rounding and reserve order in both swap directions', () => {
    expect(quoteSwap(100n, 'A', pool)).toBe(176n);
    expect(quoteSwap(100n, 'B', pool)).toBe(46n);
    expect(quoteSwap(1n, 'A', pool)).toBe(0n);
    expect(quoteSwap(10n, 'A', { ...pool, A: { ...token, reserve: 0n } })).toBe(
      0n,
    );
  });
});

describe('deployment and injected wallet', () => {
  it('rereads the Anvil balance immediately after a confirmed top-up', async () => {
    let balance = '0x0';
    const wallet: Wallet = {
      async request({ method }) {
        if (method === 'eth_chainId') return '0x7a69';
        if (method === 'eth_getBalance') return balance;
        throw new Error('Unexpected request');
      },
    };
    const market = createMarket(wallet, deployment, asset.address);
    expect(await market.getNativeBalance()).toBe(0n);
    balance = '0xde0b6b3a7640000';
    expect(await market.getNativeBalance()).toBe(10n ** 18n);
  });

  it('explains how to restore a depleted SF2 faucet', () => {
    expect(errorMessage({ reason: 'SF2 faucet empty' })).toMatch(/refill/);
  });

  it('requires a supported deployment with valid address and ABI data', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => deployment })
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...deployment, chainId: 1 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...deployment, sf2Faucet: undefined }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...deployment, amm: undefined }),
      });
    vi.stubGlobal('fetch', request);
    await expect(loadDeployment()).resolves.toEqual(deployment);
    await expect(loadDeployment()).rejects.toThrow('No deployment');
    await expect(loadDeployment()).rejects.toThrow('Anvil or Ethereum Sepolia');
    await expect(loadDeployment()).rejects.toThrow('contract ABI');
    await expect(loadDeployment()).rejects.toThrow('contract ABI');
    expect(request).toHaveBeenCalledWith('/deployment.json', {
      cache: 'no-store',
    });
  });

  it('silently checks account status and adds a missing local network on explicit switch', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce('0x7a69')
      .mockResolvedValueOnce([asset.address])
      .mockResolvedValueOnce('0x7a69')
      .mockRejectedValueOnce({ code: 4902 })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    const wallet: Wallet = { request };
    await expect(walletState(wallet)).resolves.toEqual({
      account: null,
      chainId: 31337,
    });
    await expect(walletState(wallet, true)).resolves.toEqual({
      account: asset.address,
      chainId: 31337,
    });
    await switchNetwork(wallet, deployment);
    expect(request.mock.calls.map(([call]) => call.method)).toEqual([
      'eth_accounts',
      'eth_chainId',
      'eth_requestAccounts',
      'eth_chainId',
      'wallet_switchEthereumChain',
      'wallet_addEthereumChain',
      'wallet_switchEthereumChain',
    ]);
    expect(request.mock.calls[5][0].params[0].rpcUrls).toEqual([
      deployment.rpcUrl,
    ]);
    request.mockRejectedValueOnce({ code: 4001 });
    await expect(switchNetwork(wallet, deployment)).rejects.toEqual({
      code: 4001,
    });
  });

  it('turns known failures into useful messages', () => {
    expect(errorMessage({ code: 4001 })).toMatch(/rejected/);
    expect(errorMessage({ code: 'INSUFFICIENT_FUNDS' })).toMatch(/test ETH/);
    expect(
      errorMessage({ code: 'CALL_EXCEPTION', reason: 'Faucet cooldown' }),
    ).toMatch(/Wait three minutes/);
    expect(errorMessage({ code: 'CALL_EXCEPTION' })).toMatch(
      /contract rejected/,
    );
    expect(errorMessage(null)).toMatch(/request failed/);
    expect(
      errorMessage({ code: 'UNKNOWN_ERROR', info: { error: { code: 4100 } } }),
    ).toMatch(/Renew wallet access/);
    expect(
      errorMessage({
        code: 'UNKNOWN_ERROR',
        info: { error: { data: { message: 'insufficient funds for gas' } } },
      }),
    ).toMatch(/more test ETH/);
  });

  it('renews supported account permissions and falls back only for unsupported methods', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([asset.address])
      .mockResolvedValueOnce('0x7a69');
    const wallet: Wallet = { request };
    await expect(renewWalletAccess(wallet)).resolves.toEqual({
      account: asset.address,
      chainId: 31337,
    });
    expect(request).toHaveBeenNthCalledWith(1, {
      method: 'wallet_requestPermissions',
      params: [{ eth_accounts: {} }],
    });
    request
      .mockRejectedValueOnce({ code: 4200 })
      .mockResolvedValueOnce([asset.address])
      .mockResolvedValueOnce('0x7a69');
    await expect(renewWalletAccess(wallet)).resolves.toEqual({
      account: asset.address,
      chainId: 31337,
    });
    expect(request).toHaveBeenNthCalledWith(5, {
      method: 'eth_requestAccounts',
    });
    request.mockRejectedValueOnce({ code: 4001 });
    await expect(renewWalletAccess(wallet)).rejects.toEqual({ code: 4001 });
    expect(request).toHaveBeenCalledTimes(7);
  });

  it('adds a missing Sepolia network with its public RPC and explorer', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce({ data: { originalError: { code: 4902 } } })
      .mockResolvedValue(null);
    const rpcUrl = 'https://ethereum-sepolia-rpc.publicnode.com';
    await switchNetwork(
      { request },
      { ...deployment, chainId: 11155111, rpcUrl },
    );
    expect(request).toHaveBeenNthCalledWith(2, {
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: '0xaa36a7',
          chainName: 'Ethereum Sepolia',
          rpcUrls: [rpcUrl],
          nativeCurrency: {
            name: 'Sepolia Ether',
            symbol: 'ETH',
            decimals: 18,
          },
          blockExplorerUrls: ['https://sepolia.etherscan.io'],
        },
      ],
    });
  });
});
