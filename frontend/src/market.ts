import { readHistory } from './history';
import {
  BrowserProvider,
  Contract,
  JsonRpcProvider,
  getAddress,
  parseUnits,
  toQuantity,
} from 'ethers';
import type {
  ContractTransactionResponse,
  Eip1193Provider,
  InterfaceAbi,
} from 'ethers';

export type Wallet = Eip1193Provider & {
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (
    event: string,
    listener: (...args: unknown[]) => void,
  ) => void;
};

type Asset = { address: string; abi: InterfaceAbi };
export type Deployment = {
  chainId: 31337 | 11155111;
  rpcUrl?: string;
  amm: Asset;
  tokenA: Asset;
  sf2Faucet: Asset;
  tokenB: Asset;
  lp: Asset;
  nft: Asset;
};
export type TokenSide = 'A' | 'B';
export type TokenBalance = {
  symbol: string;
  decimals: number;
  balance: bigint;
};
export type Token = TokenBalance & { reserve: bigint };
export type Pool = {
  A: Token;
  B: Token;
  lp: Token;
  fee: bigint;
  feeDenominator: bigint;
};
export type Listing = {
  id: bigint;
  seller: string;
  collection: string;
  tokenId: bigint;
  price: bigint;
  payment: TokenSide;
};
export type ListingPage = { listings: Listing[]; next: bigint | null };
export type TransactionStatus = {
  label: string;
  phase: 'preparing' | 'wallet' | 'pending';
  hash?: string;
};
export type ReportStatus = (status: TransactionStatus) => void;

/** Returns a checksum address or throws for a missing or invalid Ethereum address. */
export function address(value: string): string {
  const normalized = getAddress(value.trim());
  if (normalized === '0x0000000000000000000000000000000000000000') {
    throw new Error('Enter a non-zero Ethereum address.');
  }
  return normalized;
}

/** Loads the public deployment generated after Forge broadcasts successfully. */
export async function loadDeployment(): Promise<Deployment> {
  const response = await fetch('/deployment.json', { cache: 'no-store' });
  if (!response.ok)
    throw new Error(
      'No deployment is configured. Deploy the contracts and reload this page.',
    );
  const deployment = (await response.json()) as Deployment;
  if (deployment.chainId !== 31337 && deployment.chainId !== 11155111) {
    throw new Error('The deployment must use Anvil or Ethereum Sepolia.');
  }
  for (const asset of [
    deployment.amm,
    deployment.tokenA,
    deployment.sf2Faucet,
    deployment.tokenB,
    deployment.lp,
    deployment.nft,
  ]) {
    if (!asset || !Array.isArray(asset.abi) || asset.abi.length === 0) {
      throw new Error('The deployment is missing a contract ABI.');
    }
    address(asset.address);
  }
  return deployment;
}

/** Converts positive decimal text to exact ERC-20 base units or throws a form error. */
export function parseAmount(value: string, decimals: number): bigint {
  const text = value.trim();
  if (!/^\d+(\.\d+)?$/.test(text))
    throw new Error('Enter a positive token amount.');
  if ((text.split('.')[1]?.length ?? 0) > decimals) {
    throw new Error(`Use at most ${decimals} decimal places.`);
  }
  const amount = parseUnits(text, decimals);
  if (amount <= 0n || amount >= 1n << 256n)
    throw new Error('Enter a valid positive token amount.');
  return amount;
}

/** Parses a non-negative ERC-721 token identifier within the Solidity uint256 range. */
export function parseTokenId(value: string): bigint {
  if (!/^\d+$/.test(value.trim()))
    throw new Error('Enter a non-negative whole number for the token ID.');
  const id = BigInt(value.trim());
  if (id >= 1n << 256n) throw new Error('The token ID is too large.');
  return id;
}

/** Formats base units for display without converting amounts to JavaScript Number. */
export function displayAmount(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value)
    .toString()
    .padStart(decimals + 1, '0');
  const split = digits.length - decimals;
  const whole = digits.slice(0, split);
  const visible = digits.slice(split, split + 6).replace(/0+$/, '');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (value > 0n && whole === '0' && !visible) return '<0.000001';
  return `${negative ? '-' : ''}${visible ? `${grouped}.${visible}` : grouped}`;
}

/** Quotes in base units. Curve impact compares the average price after fees with spot,
 * before output rounding. Invalid or untradeable amounts have no actionable preview.
 */
export function previewSwap(amount: bigint, side: TokenSide, pool: Pool) {
  const input = pool[side].reserve;
  const output = pool[side === 'A' ? 'B' : 'A'].reserve;
  if (!input || !output || amount <= 0n) return;
  const effective =
    (amount * (pool.feeDenominator - pool.fee)) / pool.feeDenominator;
  const denominator = input + effective;
  const received = (effective * output) / denominator;
  if (!received) return;
  const bps = (effective * 10_000n + denominator / 2n) / denominator;
  const impact =
    bps === 0n
      ? '<0.01%'
      : bps === 10_000n
        ? '>99.99%'
        : `${bps / 100n}.${(bps % 100n).toString().padStart(2, '0')}%`;
  return { received, fee: amount - effective, impact };
}

/** Returns the exact expected output for validation, or zero for an empty quote. */
export function quoteSwap(amount: bigint, side: TokenSide, pool: Pool): bigint {
  return previewSwap(amount, side, pool)?.received ?? 0n;
}

/** Parse a user-entered percentage to basis points without floating-point arithmetic. */
export function parseSlippageBps(value: string): bigint {
  const text = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text))
    throw new Error(
      'Enter slippage from 0 to 50% with at most two decimal places.',
    );
  const [whole, fraction = ''] = text.split('.');
  const bps = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (bps > 5_000n) throw new Error('Slippage cannot exceed 50%.');
  return bps;
}

/** Calculate the minimum received amount using integer basis points. */
export function minimumOutput(
  quotedOutput: bigint,
  slippageBps: bigint,
): bigint {
  if (quotedOutput <= 0n || slippageBps < 0n || slippageBps > 5_000n)
    throw new Error('Invalid quote or slippage tolerance.');
  return (quotedOutput * (10_000n - slippageBps)) / 10_000n;
}

type ProviderFailure = {
  code?: string | number;
  reason?: string;
  shortMessage?: string;
  message?: string;
};

/** Reads wallet and RPC error wrappers without including transaction payloads. */
function providerFailures(error: unknown, depth = 0): ProviderFailure[] {
  if (typeof error !== 'object' || error === null || depth > 4) return [];
  const failure = error as ProviderFailure & {
    info?: { error?: unknown };
    error?: unknown;
    data?: unknown;
    originalError?: unknown;
    cause?: unknown;
  };
  return [
    failure,
    ...[
      failure.info?.error,
      failure.error,
      failure.data,
      failure.originalError,
      failure.cause,
    ].flatMap((nested) => providerFailures(nested, depth + 1)),
  ];
}

/** Detects denials of account or method access from EIP-1193 wallets and RPC wrappers. */
export function isWalletUnauthorized(error: unknown): boolean {
  return providerFailures(error).some(({ code }) => code === 4100);
}

/** Converts provider failures to actionable text without showing raw request data. */
export function errorMessage(error: unknown): string {
  const failures = providerFailures(error);
  const codes = failures.map(({ code }) => code);
  const messages = failures
    .flatMap(({ reason, shortMessage, message }) => [
      reason,
      shortMessage,
      message,
    ])
    .filter((value): value is string => typeof value === 'string');
  if (codes.includes(4001) || codes.includes('ACTION_REJECTED'))
    return 'You rejected the wallet request.';
  if (codes.includes(4100))
    return 'Your wallet has not authorized this account for TokenZswap. Renew wallet access and try again.';
  if (messages.some((message) => /SF2 faucet empty/i.test(message)))
    return 'The SF2 faucet needs a refill. Contact the deployment operator.';
  if (messages.some((message) => /faucet cooldown/i.test(message)))
    return 'Wait three minutes between claims of the same test token.';
  if (
    codes.includes('INSUFFICIENT_FUNDS') ||
    messages.some((message) =>
      /insufficient funds|insufficient (?:eth|balance) for (?:gas|transaction)/i.test(
        message,
      ),
    )
  )
    return 'Your wallet needs more test ETH to pay the network fee.';
  const reason = failures.find((failure) => failure.reason)?.reason;
  if (reason) return reason;
  if (codes.includes('CALL_EXCEPTION'))
    return 'The contract rejected this transaction. Refresh balances or listing status and retry.';
  if (
    codes.includes('UNKNOWN_ERROR') ||
    messages.some((message) => /could not coalesce error/i.test(message))
  ) {
    const detail = failures
      .slice(1)
      .reverse()
      .map(({ message }) => message?.trim())
      .find(
        (message) =>
          message &&
          /^[^\n\r{}[\]]{1,160}$/.test(message) &&
          !/0x[\da-f]{20,}|coalesce error|^internal json-rpc error\.?$|^internal error\.?$/i.test(
            message,
          ),
      );
    if (detail) return `The wallet reported an error. ${detail}`;
    return 'The wallet rejected the request. Check the selected network and its ETH balance, then retry.';
  }
  return messages[0] ?? 'The request failed. Please try again.';
}

/** Returns the authorized wallet account and current network without prompting the user. */
export async function walletState(wallet: Wallet, requestAccess = false) {
  const accounts = (await wallet.request({
    method: requestAccess ? 'eth_requestAccounts' : 'eth_accounts',
  })) as string[];
  const chain = (await wallet.request({ method: 'eth_chainId' })) as string;
  return {
    account: accounts[0] ? address(accounts[0]) : null,
    chainId: Number(BigInt(chain)),
  };
}

/** Prompts the selected wallet to review account permissions without submitting a transaction. */
export async function renewWalletAccess(wallet: Wallet) {
  try {
    await wallet.request({
      method: 'wallet_requestPermissions',
      params: [{ eth_accounts: {} }],
    });
  } catch (error) {
    const unsupported = providerFailures(error).some(
      ({ code }) => code === 4200 || code === -32601,
    );
    if (!unsupported) throw error;
    return walletState(wallet, true);
  }
  return walletState(wallet);
}

/** Requests the target network, adding the configured Anvil RPC to wallets that do not know it yet. */
export async function switchNetwork(wallet: Wallet, deployment: Deployment) {
  const chainId = `0x${deployment.chainId.toString(16)}`;
  try {
    await wallet.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId }],
    });
  } catch (error) {
    if (
      !deployment.rpcUrl ||
      !providerFailures(error).some(({ code }) => code === 4902)
    )
      throw error;
    const sepolia = deployment.chainId === 11155111;
    await wallet.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId,
          chainName: sepolia ? 'Ethereum Sepolia' : 'Anvil Local',
          rpcUrls: [deployment.rpcUrl],
          nativeCurrency: {
            name: sepolia ? 'Sepolia Ether' : 'Test Ether',
            symbol: 'ETH',
            decimals: 18,
          },
          ...(sepolia
            ? { blockExplorerUrls: ['https://sepolia.etherscan.io'] }
            : {}),
        },
      ],
    });
    await wallet.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId }],
    });
  }
}

/** Limits the development top-up to a configured loopback Anvil RPC. */
function localFundingUrl(deployment: Deployment): string | undefined {
  if (deployment.chainId !== 31337 || !deployment.rpcUrl) return;
  try {
    const rpc = new URL(deployment.rpcUrl);
    if (
      (rpc.protocol === 'http:' || rpc.protocol === 'https:') &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(rpc.hostname)
    )
      return rpc.href;
  } catch {
    return undefined;
  }
}

/** Binds reads and writes to one deployment, wallet account, and chain. */
export function createMarket(
  wallet: Wallet,
  deployment: Deployment,
  account: string,
) {
  // Anvil can mine between two reads within ethers' default 250 ms cache window.
  const provider = new BrowserProvider(
    wallet,
    'any',
    deployment.chainId === 31337 ? { cacheTimeout: -1 } : undefined,
  );
  const sf2Faucet = new Contract(
    deployment.sf2Faucet.address,
    deployment.sf2Faucet.abi,
    provider,
  );
  const amm = new Contract(
    deployment.amm.address,
    deployment.amm.abi,
    provider,
  );
  const tokens = {
    A: new Contract(deployment.tokenA.address, deployment.tokenA.abi, provider),
    B: new Contract(deployment.tokenB.address, deployment.tokenB.abi, provider),
  };
  const lp = new Contract(deployment.lp.address, deployment.lp.abi, provider);
  const fundingUrl = localFundingUrl(deployment);

  /** Checks the connected account and chain before any transaction is submitted. */
  async function checkWallet() {
    const current = await walletState(wallet);
    if (current.account !== account || current.chainId !== deployment.chainId) {
      throw new Error(
        'The connected account or network changed. Restart the transaction.',
      );
    }
  }

  /** Confirms the user is still on the same wallet and marks each signature and confirmation separately. */
  async function submit(
    label: string,
    report: ReportStatus,
    send: (
      signer: Awaited<ReturnType<typeof provider.getSigner>>,
    ) => Promise<ContractTransactionResponse>,
  ) {
    await checkWallet();
    const signer = await provider.getSigner(account);
    report({ label, phase: 'wallet' });
    const tx = await send(signer);
    report({ label, phase: 'pending', hash: tx.hash });
    try {
      const receipt = await tx.wait();
      if (receipt?.status !== 1)
        throw new Error('The transaction did not confirm.');
    } catch (error) {
      const replacement = error as {
        code?: string;
        cancelled?: boolean;
        receipt?: { status: number };
      };
      if (
        replacement.code !== 'TRANSACTION_REPLACED' ||
        replacement.cancelled ||
        replacement.receipt?.status !== 1
      ) {
        throw error;
      }
    }
  }

  /** Grants only the required amount when an existing allowance does not cover it. */
  async function approve(
    side: TokenSide,
    amount: bigint,
    report: ReportStatus,
  ) {
    const token = tokens[side];
    const allowance: bigint = await token.allowance(
      account,
      deployment.amm.address,
    );
    if (allowance < amount) {
      const symbol: string = await token.symbol();
      await submit(`Approve ${symbol}`, report, (signer) =>
        token.connect(signer).getFunction('approve')(
          deployment.amm.address,
          amount,
        ),
      );
    }
  }

  /** Reads the symbol, units and held balance for an ERC-20, without requesting a signature. */
  async function readTokenBalance(asset: Contract): Promise<TokenBalance> {
    const [symbol, decimals, balance] = await Promise.all([
      asset.symbol(),
      asset.decimals(),
      asset.balanceOf(account),
    ]);
    return { symbol, decimals: Number(decimals), balance };
  }

  return {
    canFundLocally: Boolean(fundingUrl),
    /** True when this deployed AMM exposes minimum-output arguments on both swaps. */
    supportsSlippage: ['swapAForB', 'swapBForA'].every(
      (name) => (amm.interface?.getFunction(name)?.inputs.length ?? 0) === 2,
    ),
    /** Fetch a read-only AMM history page after checking the active account and chain. */
    async getHistory(before?: number) {
      await checkWallet();
      return readHistory(provider, amm, deployment, before);
    },
    /** Funds the active account with dev ETH from the first unlocked local Anvil account. */
    async fundLocalWallet(report: ReportStatus): Promise<void> {
      if (!fundingUrl)
        throw new Error(
          'The automatic ETH top-up is available on Anvil Local.',
        );
      await checkWallet();
      const local = new JsonRpcProvider(fundingUrl, 31337, {
        batchMaxCount: 1,
      });
      try {
        const [chain, client] = await Promise.all([
          local.send('eth_chainId', []),
          local.send('web3_clientVersion', []),
        ]);
        if (
          chain !== '0x7a69' ||
          typeof client !== 'string' ||
          !/^anvil\//i.test(client)
        ) {
          throw new Error(
            'The configured RPC is not the Anvil development node.',
          );
        }
        if ((await local.getBalance(account)) >= parseUnits('0.01', 18)) {
          throw new Error(
            'This account already has enough local test ETH for gas.',
          );
        }
        const [funder] = await local.send('eth_accounts', []);
        if (!funder || address(funder) === account)
          throw new Error(
            'No unlocked Anvil account is available for funding.',
          );
        await checkWallet();
        const hash = await local.send('eth_sendTransaction', [
          { from: funder, to: account, value: toQuantity(parseUnits('1', 18)) },
        ]);
        report({ phase: 'pending', label: 'Local test ETH', hash });
        const receipt = await local.waitForTransaction(hash, 1, 15000);
        if (receipt?.status !== 1)
          throw new Error('The local ETH transfer did not confirm.');
      } finally {
        local.destroy();
      }
    },
    /** Reads the connected account's native ETH balance in wei. */
    async getNativeBalance(): Promise<bigint> {
      return provider.getBalance(account);
    },
    /** Reads an explicitly supplied ERC-20 contract on the connected deployment network. */
    async getTokenBalance(contractAddress: string): Promise<TokenBalance> {
      const contract = new Contract(
        address(contractAddress),
        [
          'function symbol() view returns (string)',
          'function decimals() view returns (uint8)',
          'function balanceOf(address) view returns (uint256)',
        ],
        provider,
      );
      return readTokenBalance(contract);
    },
    /** Reads pool reserves, wallet balances and the current on-chain fee. */
    async getPool(): Promise<Pool> {
      const [reserveA, reserveB, fee, feeDenominator] = await Promise.all([
        amm.reserveA(),
        amm.reserveB(),
        amm.FEE_PERCENT(),
        amm.FEE_DENOMINATOR(),
      ]);
      const [A, B, liquidityToken] = await Promise.all([
        readTokenBalance(tokens.A),
        readTokenBalance(tokens.B),
        readTokenBalance(lp),
      ]);
      return {
        A: { ...A, reserve: reserveA },
        B: { ...B, reserve: reserveB },
        lp: { ...liquidityToken, reserve: 0n },
        fee,
        feeDenominator,
      };
    },
    /** Reads at most 12 listing IDs per page, newest first, and returns only active listings. */
    async getListings(before?: bigint): Promise<ListingPage> {
      const end: bigint = before ?? (await amm.nextListingId());
      const start = end > 12n ? end - 12n : 0n;
      const ids = Array.from(
        { length: Number(end - start) },
        (_, index) => end - 1n - BigInt(index),
      );
      const records = await Promise.all(
        ids.map(async (id) => {
          const row = await amm.listings(id);
          if (!row.active) return null;
          return {
            id,
            seller: address(row.seller),
            collection: address(row.nftContract),
            tokenId: row.tokenId,
            price: row.price,
            payment:
              address(row.paymentToken) === address(deployment.tokenA.address)
                ? 'A'
                : 'B',
          } satisfies Listing;
        }),
      );
      return {
        listings: records.filter((row) => row !== null),
        next: start > 0n ? start : null,
      };
    },
    /** Claims the test ERC-20 faucet on the selected asset. */
    async claim(side: TokenSide, report: ReportStatus) {
      if ((await provider.getBalance(account)) === 0n) {
        throw new Error(
          deployment.chainId === 11155111
            ? 'Get Sepolia ETH for gas before claiming SF2 or TKB.'
            : fundingUrl
              ? 'Your wallet has no test ETH for gas. Select Get local test ETH, then claim your tokens.'
              : 'Fund this account with Anvil test ETH before claiming SF2 or TKB.',
        );
      }
      await submit('Claim test tokens', report, (signer) =>
        (side === 'A' ? sf2Faucet : tokens.B)
          .connect(signer)
          .getFunction('faucet')(),
      );
    },
    /** Approves the input and sends the selected direction's AMM swap. */
    async swap(
      side: TokenSide,
      amount: bigint,
      minOutput: bigint,
      report: ReportStatus,
    ) {
      if (
        (amm.interface?.getFunction(side === 'A' ? 'swapAForB' : 'swapBForA')
          ?.inputs.length ?? 0) !== 2
      )
        throw new Error(
          'This AMM deployment does not support minimum-output protection. The owner must deploy the updated AMM before swaps are available.',
        );
      await approve(side, amount, report);
      await submit('Swap tokens', report, (signer) =>
        amm
          .connect(signer)
          .getFunction(side === 'A' ? 'swapAForB' : 'swapBForA')(
          amount,
          minOutput,
        ),
      );
    },
    /** Approves both maximum inputs and submits a proportional liquidity deposit. */
    async addLiquidity(a: bigint, b: bigint, report: ReportStatus) {
      await approve('A', a, report);
      await approve('B', b, report);
      await submit('Add liquidity', report, (signer) =>
        amm.connect(signer).getFunction('addLiquidityBalanced')(a, b, 0n),
      );
    },
    /** Burns LP units held by this account and receives its proportional reserve share. */
    async removeLiquidity(amount: bigint, report: ReportStatus) {
      await submit('Remove liquidity', report, (signer) =>
        amm.connect(signer).getFunction('removeLiquidity')(amount),
      );
    },
    /** Approves the individual NFT unless escrow already has permission, then creates the listing. */
    async list(
      collection: string,
      id: bigint,
      side: TokenSide,
      price: bigint,
      report: ReportStatus,
    ) {
      const nft = new Contract(collection, deployment.nft.abi, provider);
      if (address(await nft.ownerOf(id)) !== account)
        throw new Error('The connected wallet does not own this NFT.');
      const [approved, approvedForAll] = await Promise.all([
        nft.getApproved(id),
        nft.isApprovedForAll(account, deployment.amm.address),
      ]);
      if (
        !approvedForAll &&
        approved.toLowerCase() !== deployment.amm.address.toLowerCase()
      ) {
        await submit('Approve NFT escrow', report, (signer) =>
          nft.connect(signer).getFunction('approve')(
            deployment.amm.address,
            id,
          ),
        );
      }
      const payment =
        side === 'A' ? deployment.tokenA.address : deployment.tokenB.address;
      await submit('List NFT', report, (signer) =>
        amm.connect(signer).getFunction('listNFT')(
          collection,
          id,
          payment,
          price,
        ),
      );
    },
    /** Approves payment and buys an immutable listing by its unique ID. */
    async buy(listing: Listing, report: ReportStatus) {
      await approve(listing.payment, listing.price, report);
      await submit('Buy NFT', report, (signer) =>
        amm.connect(signer).getFunction('buyNFT')(listing.id),
      );
    },
    /** Requests seller-only cancellation, returning the NFT from escrow on confirmation. */
    async cancel(id: bigint, report: ReportStatus) {
      await submit('Cancel listing', report, (signer) =>
        amm.connect(signer).getFunction('cancelListing')(id),
      );
    },
  };
}

export type Market = ReturnType<typeof createMarket>;
