import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { Interface, getCreateAddress, parseEther, toBeHex } from 'ethers';
import type { Wallet } from '../src/market';
import { Session, WaitingForRpc, sf2, steps } from './deployment';
import { Deployer } from './Deployer';
import contracts from './contracts.json';

const owner = '0x0000000000000000000000000000000000000001';
const lp = '0x0000000000000000000000000000000000000002';
const [tokenB, nft, amm, faucet] = [0, 1, 2, 3].map((nonce) =>
  getCreateAddress({ from: owner, nonce }),
);
const abis = new Map([
  [sf2, new Interface(contracts.tokenA.abi)],
  [tokenB, new Interface(contracts.tokenB.abi)],
  [amm, new Interface(contracts.amm.abi)],
  [nft, new Interface(contracts.nft.abi)],
  [lp, new Interface(contracts.lp.abi)],
  [faucet, new Interface(contracts.sf2Faucet.abi)],
]);

/** Emulate wallet responses with real ABI encoding, changeable network, receipts and balances. */
function fixture() {
  const state = {
    chain: '0xaa36a7',
    account: owner,
    balance: parseEther('110000'),
    gas: parseEther('1'),
    pending: false,
    fail: false,
    reject: 0,
    reserve: 0n,
  };
  const sent: {
    data: string;
    to?: string;
    from: string;
    value: string;
    chainId: string;
  }[] = [];
  const wallet: Wallet & { isMetaMask: boolean } = {
    isMetaMask: true,
    request: async ({ method, params }) => {
      const [arg] = (params as unknown[]) ?? [];
      if (method === 'eth_accounts' || method === 'eth_requestAccounts')
        return [state.account];
      if (method === 'eth_chainId') return state.chain;
      if (method === 'eth_getBalance') return toBeHex(state.gas);
      if (method === 'eth_estimateGas') return '0x5208';
      if (method === 'eth_gasPrice') return '0x2';
      if (method === 'eth_call') {
        const { to, data } = arg as { to: string; data: string };
        const abi = abis.get(to)!;
        const name = abi.parseTransaction({ data })!.name;
        const values: Record<string, unknown[]> = {
          getOwner: [owner],
          balanceOf: [state.balance],
          reserveA: [state.reserve],
          lpToken: [lp],
          tokenA: [sf2],
          tokenB: [tokenB],
          AMM: [amm],
          token: [sf2],
          listings: [owner, nft, 0n, parseEther('25'), tokenB, true],
        };
        return abi.encodeFunctionResult(name, values[name]);
      }
      if (method === 'eth_sendTransaction') {
        if (state.reject)
          throw Object.assign(new Error('Rejected'), { code: state.reject });
        sent.push(arg as (typeof sent)[number]);
        return toBeHex(sent.length, 32);
      }
      const i = Number(BigInt(String(arg))) - 1;
      if (!sent[i]) return null;
      if (method === 'eth_getTransactionReceipt')
        return state.pending
          ? null
          : {
              transactionHash: arg,
              blockHash: '0xab',
              status: state.fail ? '0x0' : '0x1',
              contractAddress: state.fail
                ? null
                : ([tokenB, nft, amm, faucet][i] ?? null),
            };
      if (method === 'eth_getTransactionByHash')
        return {
          ...sent[i],
          hash: arg,
          input: sent[i].data,
          nonce: toBeHex(i),
          blockHash: '0xab',
        };
      throw Error(method);
    },
  };
  return { state, sent, wallet, session: new Session(wallet, owner) };
}

/** Expose a controlled wallet and grant an exclusive test lock in jsdom. */
function inject(wallet: Wallet) {
  vi.stubGlobal('ethereum', wallet);
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: async (
        _: string,
        _opts: object,
        handler: (lock: object) => Promise<void>,
      ) => handler({}),
    },
  });
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
  vi.restoreAllMocks();
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('binds to Sepolia and its owner, rejecting account changes and insufficient funding before any send', async () => {
  const { session, state, sent, wallet } = fixture();
  state.chain = '0x1';
  await expect(session.send(0)).rejects.toThrow('Sepolia');
  state.chain = '0xaa36a7';
  state.account = lp;
  await expect(session.send(0)).rejects.toThrow('same SF2 owner');
  await expect(new Session(wallet, lp).refresh()).rejects.toThrow(
    'owner account',
  );
  state.account = owner;
  state.balance = 1n;
  await expect(session.send(0)).rejects.toThrow('110,000');
  state.balance = parseEther('110000');
  state.gas = 0n;
  await expect(session.send(0)).rejects.toThrow('needs Sepolia ETH');
  state.gas = 1n;
  await expect(session.send(0)).rejects.toThrow('estimated gas');
  expect(sent).toHaveLength(0);
});

it('keeps the previous AMM deployment separate when resuming protected swaps', async () => {
  const { session, wallet } = fixture();
  const legacyKey = 'tokenzswap:sepolia:v1:' + owner;
  const legacy = JSON.stringify([toBeHex(42, 32)]);
  localStorage.setItem(legacyKey, legacy);
  await session.refresh();
  expect(session.confirmed).toHaveLength(0);
  await session.send(0);
  const resumed = new Session(wallet, owner);
  await resumed.refresh();
  expect(resumed.confirmed).toHaveLength(1);
  expect(localStorage.getItem(legacyKey)).toBe(legacy);
});

it('blocks replay and validates the original transaction when restoring progress', async () => {
  const { wallet, state, session, sent } = fixture();
  await session.send(0);
  state.pending = true;
  const restored = new Session(wallet, owner);
  await expect(restored.send(0)).rejects.toThrow('progress');
  await expect(restored.recover('')).rejects.toThrow('cannot be cleared');
  state.pending = false;
  sent[0].data = '0x1234';
  await expect(restored.refresh()).rejects.toThrow('does not match');
  expect(sent).toHaveLength(1);
});

it('distinguishes rejection, ambiguous wallet failures, recovery and a failed creation', async () => {
  const { session, state, wallet } = fixture();
  state.reject = 4001;
  await expect(session.send(0)).rejects.toThrow();
  expect(session.pending).toBeUndefined();
  state.reject = -32603;
  await expect(session.send(0)).rejects.toThrow();
  expect(session.pending).toBe('signing');
  await expect(session.recover('bad')).rejects.toThrow('hash');
  await expect(session.recover(toBeHex(99, 32))).rejects.toThrow(
    'not available',
  );
  await session.recover('');
  state.reject = 0;
  await session.send(0);
  const hash = session.pending!;
  localStorage.setItem(session.key, '["signing"]');
  const restored = new Session(wallet, owner);
  await restored.refresh();
  await restored.recover(hash);
  state.fail = true;
  await expect(restored.refresh()).rejects.toThrow('reverted');
  expect(restored.confirmed).toHaveLength(0);
  expect(restored.pending).toBeUndefined();
});

it('follows all eleven steps, checks spending limits and exports only the confirmed deployment', async () => {
  const { session, state, sent, wallet } = fixture();
  for (let i = 0; i < steps.length; i++) {
    if (i === 5) {
      state.balance = 1n;
      await expect(session.send(i)).rejects.toThrow('10,000');
      state.balance = parseEther('10000');
    }
    if (i === 7) {
      state.reserve = 1n;
      await expect(session.send(i)).rejects.toThrow('already seeded');
      state.reserve = 0n;
    }
    if (i === 8) state.balance = 0n;
    await session.send(i);
    expect(session.deployment).toBeUndefined();
    await session.refresh();
  }
  expect(sent).toHaveLength(11);
  expect(
    sent.every(
      (t) => t.value === '0x0' && t.chainId === '0xaa36a7' && t.from === owner,
    ),
  ).toBe(true);
  expect(sent.map((t) => t.to)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    sf2,
    sf2,
    tokenB,
    amm,
    nft,
    nft,
    amm,
  ]);
  expect(sent[4].data).toEqual(
    abis
      .get(sf2)!
      .encodeFunctionData('transfer', [faucet, parseEther('100000')]),
  );
  expect(sent[5].data).toEqual(
    abis.get(sf2)!.encodeFunctionData('approve', [amm, parseEther('10000')]),
  );
  expect(session.deployment).toMatchObject({
    chainId: 11155111,
    lp: { address: lp },
    amm: { address: amm },
    sf2Faucet: { address: faucet },
    tokenA: { address: sf2 },
  });
  await expect(session.send(11)).rejects.toThrow('progress');
  const restored = new Session(wallet, owner);
  await restored.refresh();
  expect(restored.deployment).toEqual(session.deployment);
  localStorage.clear();
  await expect(restored.refresh()).rejects.toThrow('Inconsistent');
});

it('connects without sending and advances only on a confirmed MetaMask receipt', async () => {
  const { wallet, sent } = fixture();
  inject(wallet);
  const user = userEvent.setup();
  render(<Deployer />);
  await user.click(screen.getByText('Connect wallet'));
  await user.click(await screen.findByRole('button', { name: 'MetaMask' }));
  const first = await screen.findByText('Review step 1 in MetaMask');
  expect(sent).toHaveLength(0);
  await user.click(first);
  expect(await screen.findByText(/Waiting for confirmation/)).toBeVisible();
  await user.click(screen.getByText('Refresh status'));
  expect(await screen.findByText('Review step 2 in MetaMask')).toBeVisible();
  expect(sent).toHaveLength(1);
});

it('requires Sepolia before connecting and verifies a recovered transaction from the wallet', async () => {
  const { wallet, state, session, sent } = fixture();
  await session.send(0);
  localStorage.setItem(session.key, '["signing"]');
  inject(wallet);
  const user = userEvent.setup();
  render(<Deployer />);
  state.chain = '0x1';
  await user.click(screen.getByText('Connect wallet'));
  await user.click(await screen.findByRole('button', { name: 'MetaMask' }));
  expect(await screen.findByText(/Select Ethereum Sepolia/)).toBeVisible();
  state.chain = '0xaa36a7';
  await user.click(screen.getByText('Connect wallet'));
  await user.click(await screen.findByRole('button', { name: 'MetaMask' }));
  await user.click(await screen.findByText(/Recover a confirmed/));
  await user.type(
    screen.getByLabelText('Confirmed transaction hash'),
    toBeHex(1, 32),
  );
  await user.click(screen.getByText('Verify receipt'));
  expect(await screen.findByText('Review step 2 in MetaMask')).toBeVisible();
  expect(sent).toHaveLength(1);
});

it('recovers a successful SF2 transfer wrapped by a MetaMask batch', async () => {
  const { wallet, session } = fixture();
  for (let i = 0; i < 4; i++) {
    await session.send(i);
    await session.refresh();
  }
  await session.send(4);
  const hash = session.pending!;
  const request = wallet.request;
  const transfer = abis
    .get(sf2)!
    .encodeEventLog(abis.get(sf2)!.getEvent('Transfer')!, [
      owner,
      faucet,
      parseEther('100000'),
    ]);
  wallet.request = async (args) => {
    const result = await request(args);
    if (args.method === 'eth_getTransactionByHash' && result)
      return {
        ...(result as object),
        to: '0x00000000000000000000000000000000000000db',
        input: '0x1234',
      };
    if (args.method === 'eth_getTransactionReceipt' && result)
      return { ...(result as object), logs: [{ address: sf2, ...transfer }] };
    return result;
  };
  await session.refresh();
  expect(session.confirmed).toHaveLength(5);
  expect(session.pending).toBeUndefined();
  expect(hash).toMatch(/^0x/);
});

it.each([6, 7])(
  'recovers a wallet deposit with %i confirmed steps and keeps later receipts',
  async (index) => {
    const { wallet, state, session } = fixture();
    for (let i = 0; i < index; i++) {
      await session.send(i);
      await session.refresh();
    }
    await session.send(index);
    const depositHash = session.pending;
    state.reserve = parseEther('10000');
    const request = wallet.request;
    const transferA = abis
      .get(sf2)!
      .encodeEventLog(abis.get(sf2)!.getEvent('Transfer')!, [
        owner,
        amm,
        parseEther('10000'),
      ]);
    const transferB = abis
      .get(tokenB)!
      .encodeEventLog(abis.get(tokenB)!.getEvent('Transfer')!, [
        owner,
        amm,
        parseEther('10000'),
      ]);
    const mint = abis
      .get(lp)!
      .encodeEventLog(abis.get(lp)!.getEvent('Transfer')!, [
        '0x0000000000000000000000000000000000000000',
        owner,
        parseEther('10000'),
      ]);
    const liquidity = abis
      .get(amm)!
      .encodeEventLog(abis.get(amm)!.getEvent('LiquidityAdded')!, [
        owner,
        parseEther('10000'),
        parseEther('10000'),
        parseEther('10000'),
      ]);
    wallet.request = async (args) => {
      const result = await request(args);
      if ((args.params as unknown[] | undefined)?.[0] !== depositHash)
        return result;
      if (args.method === 'eth_getTransactionByHash' && result)
        return {
          ...(result as object),
          to: '0x00000000000000000000000000000000000000db',
          input: '0x1234',
        };
      if (args.method === 'eth_getTransactionReceipt' && result)
        return {
          ...(result as object),
          logs: [
            { address: sf2, ...transferA },
            { address: tokenB, ...transferB },
            { address: lp, ...mint },
            { address: amm, ...liquidity },
          ],
        };
      return result;
    };
    await session.refresh();
    expect(session.confirmed).toHaveLength(8);
    expect(session.confirmed[7]).toMatch(/^0x/);
    expect(JSON.parse(localStorage.getItem(session.key)!)).toHaveLength(8);
    await session.send(8);
    const mintHash = session.pending;
    const restored = new Session(wallet, owner);
    await restored.refresh();
    expect(restored.confirmed[8]).toBe(mintHash);
    expect(JSON.parse(localStorage.getItem(session.key)!)[8]).toBe(mintHash);
  },
);

it('recovers a MetaMask batch that escrowed and listed NFT zero', async () => {
  const { wallet, session } = fixture();
  for (let i = 0; i < 10; i++) {
    await session.send(i);
    await session.refresh();
  }
  await session.send(10);
  const request = wallet.request;
  const escrow = abis
    .get(nft)!
    .encodeEventLog(abis.get(nft)!.getEvent('Transfer')!, [owner, amm, 0n]);
  const listed = abis
    .get(amm)!
    .encodeEventLog(abis.get(amm)!.getEvent('NFTListed')!, [
      0n,
      owner,
      nft,
      0n,
      tokenB,
      parseEther('25'),
    ]);
  wallet.request = async (args) => {
    const result = await request(args);
    if (args.method === 'eth_getTransactionByHash' && result)
      return {
        ...(result as object),
        to: '0x00000000000000000000000000000000000000db',
        input: '0x1234',
      };
    if (args.method === 'eth_getTransactionReceipt' && result)
      return {
        ...(result as object),
        logs: [
          { address: nft, ...escrow },
          { address: amm, ...listed },
        ],
      };
    return result;
  };
  await session.refresh();
  expect(session.confirmed).toHaveLength(11);
  expect(session.pending).toBeUndefined();
});

it('keeps the session visible when a saved transaction needs recovery', async () => {
  const { wallet, state, session } = fixture();
  await session.send(0);
  localStorage.setItem(session.key, JSON.stringify([toBeHex(1, 32)]));
  const request = wallet.request;
  wallet.request = async (args) => {
    const result = await request(args);
    if (args.method === 'eth_getTransactionByHash' && result)
      return { ...(result as object), input: '0x1234' };
    return result;
  };
  inject(wallet);
  const user = userEvent.setup();
  render(<Deployer />);
  await user.click(screen.getByText('Connect wallet'));
  await user.click(await screen.findByRole('button', { name: 'MetaMask' }));
  expect(await screen.findByText(/Transaction does not match/)).toBeVisible();
  await user.click(await screen.findByText(/Recover a confirmed/));
  expect(screen.getByLabelText('Confirmed transaction hash')).toBeVisible();
  expect(state.account).toBe(owner);
});

it('clears only an explicitly dismissed signature with no hash', async () => {
  const { wallet, session, sent } = fixture();
  inject(wallet);
  localStorage.setItem(session.key, '["signing"]');
  vi.spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  const user = userEvent.setup();
  render(<Deployer />);
  await user.click(screen.getByText('Connect wallet'));
  await user.click(await screen.findByRole('button', { name: 'MetaMask' }));
  await user.click(await screen.findByText(/Recover a confirmed/));
  await user.click(screen.getByText('No transaction was sent'));
  expect(localStorage.getItem(session.key)).toContain('signing');
  await user.click(screen.getByText('No transaction was sent'));
  expect(await screen.findByText('Review step 1 in MetaMask')).toBeVisible();
  expect(sent).toHaveLength(0);
});

it('resumes a wrapped NFT mint and approval after reload without another signature', async () => {
  const { wallet, session, sent } = fixture();
  for (let i = 0; i < 8; i++) {
    await session.send(i);
    await session.refresh();
  }
  await session.send(8);
  const abi = abis.get(nft)!;
  const uri = abi.decodeFunctionData('safeMint', sent[8].data)[1];
  const zero = toBeHex(0, 20);
  const request = wallet.request;
  let collection = nft;
  let metadata = uri;
  let recipient = owner;
  let id = 0n;
  let spender = amm;
  wallet.request = async (args) => {
    const [arg] = (args.params as unknown[]) ?? [];
    if (args.method === 'eth_call' && (arg as { to: string }).to === nft)
      return abi.encodeFunctionResult('tokenURI', [metadata]);
    const result = await request(args);
    const mint = arg === toBeHex(9, 32);
    if (!mint && arg !== toBeHex(10, 32)) return result;
    if (args.method === 'eth_getTransactionByHash')
      return {
        ...(result as object),
        to: toBeHex(219, 20),
        input: '0xcef6d209',
      };
    if (args.method === 'eth_getTransactionReceipt') {
      const log = mint
        ? abi.encodeEventLog(abi.getEvent('Transfer')!, [zero, recipient, id])
        : abi.encodeEventLog(abi.getEvent('Approval')!, [owner, spender, id]);
      return { ...(result as object), logs: [{ address: collection, ...log }] };
    }
    return result;
  };
  collection = tokenB;
  await expect(session.refresh()).rejects.toThrow('step 9');
  collection = nft;
  recipient = amm;
  await expect(session.refresh()).rejects.toThrow('step 9');
  recipient = owner;
  id = 1n;
  await expect(session.refresh()).rejects.toThrow('step 9');
  id = 0n;
  metadata = 'wrong';
  await expect(session.refresh()).rejects.toThrow('step 9');
  metadata = uri;
  const resumed = new Session(wallet, owner);
  await resumed.refresh();
  expect(resumed.confirmed).toHaveLength(9);
  expect(sent).toHaveLength(9);
  await resumed.send(9);
  spender = tokenB;
  await expect(resumed.refresh()).rejects.toThrow('step 10');
  spender = amm;
  await resumed.refresh();
  expect(resumed.confirmed).toHaveLength(10);
  await resumed.send(10);
  await resumed.refresh();
  expect(resumed.deployment?.nft.address).toBe(nft);
  expect(sent).toHaveLength(11);
});

it('separates a transfer from an approval and checks both batched ERC-20 permissions', async () => {
  const { session, wallet, sent } = fixture();
  for (let i = 0; i < 4; i++) {
    await session.send(i);
    await session.refresh();
  }
  const request = wallet.request;
  let wrongEvent = true;
  wallet.request = async (args) => {
    const result = await request(args);
    const [arg] = (args.params as unknown[]) ?? [];
    if (
      !['eth_getTransactionReceipt', 'eth_getTransactionByHash'].includes(
        args.method,
      )
    )
      return result;
    const step = Number(BigInt(String(arg)));
    if (step < 5 || step > 7) return result;
    if (args.method === 'eth_getTransactionByHash')
      return {
        ...(result as object),
        to: toBeHex(219, 20),
        input: '0xcef6d209',
      };
    const asset = step === 7 ? tokenB : sf2;
    const abi = abis.get(asset)!;
    const transfer = step === 5;
    const event = transfer !== wrongEvent ? 'Transfer' : 'Approval';
    const log = abi.encodeEventLog(abi.getEvent(event)!, [
      owner,
      transfer ? faucet : amm,
      parseEther(transfer ? '100000' : '10000'),
    ]);
    return { ...(result as object), logs: [{ address: asset, ...log }] };
  };
  for (let i = 4; i < 7; i++) {
    await session.send(i);
    wrongEvent = true;
    await expect(session.refresh()).rejects.toThrow('does not match');
    wrongEvent = false;
    await session.refresh();
  }
  const restored = new Session(wallet, owner);
  await restored.refresh();
  expect(restored.confirmed).toHaveLength(7);
  expect(sent).toHaveLength(7);
});

it('waits through RPC lag and restores a receipt without sending twice', async () => {
  const { wallet, session, sent } = fixture();
  await session.send(0);
  const request = wallet.request;
  let phase = 0;
  wallet.request = async (args) => {
    if (args.method === 'eth_getTransactionByHash') {
      const result = await request(args);
      if (phase === 0) return null;
      if (phase === 1) return { ...result, blockHash: null };
      if (phase === 2) throw new Error('Failed to fetch');
      if (phase === 3) return { ...result, blockHash: '0xdead' };
    }
    return request(args);
  };
  for (phase = 0; phase < 3; phase++) {
    await expect(session.refresh()).rejects.toBeInstanceOf(WaitingForRpc);
    expect(session.confirmed).toHaveLength(0);
    expect(session.pending).toBe(toBeHex(1, 32));
  }
  await expect(session.refresh()).rejects.toThrow('does not match');
  phase++;
  await session.refresh();
  expect(session.confirmed).toHaveLength(1);
  expect(sent).toHaveLength(1);
});

it.each([8, 9, 10])(
  'finds a missing NFT receipt after %i steps and verifies it before saving',
  async (index) => {
    const { session, wallet, sent } = fixture();
    for (let i = 0; i < index; i++) {
      await session.send(i);
      await session.refresh();
    }
    await session.send(index);
    const actual = session.pending!;
    const missing = index === 9 ? 'signing' : toBeHex(55, 32);
    localStorage.setItem(
      session.key,
      JSON.stringify([...session.confirmed, missing]),
    );
    const nftAbi = abis.get(nft)!;
    const poolAbi = abis.get(amm)!;
    const transfer = {
      address: nft,
      ...nftAbi.encodeEventLog(
        nftAbi.getEvent('Transfer')!,
        index === 8 ? [toBeHex(0, 20), owner, 0n] : [owner, amm, 0n],
      ),
    };
    const approval = {
      address: nft,
      ...nftAbi.encodeEventLog(nftAbi.getEvent('Approval')!, [owner, amm, 0n]),
    };
    const listing = {
      address: amm,
      ...poolAbi.encodeEventLog(poolAbi.getEvent('NFTListed')!, [
        0n,
        owner,
        nft,
        0n,
        tokenB,
        parseEther('25'),
      ]),
    };
    const logs =
      index === 8 ? [transfer] : index === 9 ? [approval] : [listing, transfer];
    const request = wallet.request;
    let count = 0;
    let valid = false;
    wallet.request = async (args) => {
      const [arg] = (args.params as unknown[]) ?? [];
      if (args.method === 'eth_blockNumber') return '0x100';
      if (args.method === 'eth_getLogs') {
        expect(arg).toEqual({
          address: logs[0].address,
          topics: logs[0].topics,
          fromBlock: '0x81',
          toBlock: '0x100',
        });
        return [
          { transactionHash: actual, removed: true },
          ...Array(count).fill({ transactionHash: actual }),
        ];
      }
      if (args.method === 'eth_call' && (arg as { to: string }).to === nft)
        return nftAbi.encodeFunctionResult('tokenURI', [
          nftAbi.decodeFunctionData('safeMint', sent[8].data)[1],
        ]);
      const result = await request(args);
      if (args.method === 'eth_getTransactionReceipt' && arg === actual)
        return { ...result, logs: valid ? logs : [] };
      return result;
    };
    for (count of [0, 2, 1]) {
      await session.refresh();
      expect(session.pending).toBe(missing);
    }
    valid = true;
    await session.refresh();
    expect(session.confirmed[index]).toBe(actual);
    expect(JSON.parse(localStorage.getItem(session.key)!)[index]).toBe(actual);
    expect(sent).toHaveLength(index + 1);
  },
);

it('polls through three minutes of missing transaction data without another send', async () => {
  const { wallet, sent } = fixture();
  const request = wallet.request;
  let indexed = false;
  wallet.request = async (args) =>
    args.method === 'eth_getTransactionByHash' && !indexed
      ? null
      : request(args);
  inject(wallet);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const user = userEvent.setup();
    render(<Deployer />);
    await user.click(screen.getByText('Connect wallet'));
    await user.click(await screen.findByRole('button', { name: 'MetaMask' }));
    await user.click(await screen.findByText('Review step 1 in MetaMask'));
    await user.click(await screen.findByText('Refresh status'));
    expect(await screen.findByText(/Sepolia data is delayed/)).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180000);
    });
    expect(screen.getByText(/Sepolia data is delayed/)).toBeVisible();
    expect(screen.queryByText(/does not match/)).not.toBeInTheDocument();
    indexed = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
    expect(screen.getByText('Review step 2 in MetaMask')).toBeVisible();
    expect(sent).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});
