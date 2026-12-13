import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { AbiCoder, getAddress, id, ZeroAddress } from 'ethers';
import build from '../../deployment/verification.json' with { type: 'json' };

export const sf2 = '0x88198937B1eC5338dAae2dFDb30E5B45Bd525c82';
const chainId = 11155111;
const root = new URL('../../', import.meta.url);

/** Read only the CLI credential. Never load the root file into Vite or a shell. */
export function apiKey(env = process.env, read = readFileSync) {
  let key = env.ETHERSCAN_API_KEY;
  if (!key) {
    try {
      key = parseEnv(read(new URL('.env', root), 'utf8')).ETHERSCAN_API_KEY;
    } catch (error) {
      if (error.code !== 'ENOENT')
        throw new Error('Cannot read the root .env file.');
    }
  }
  if (!key?.trim())
    throw new Error('Set ETHERSCAN_API_KEY in the root .env file.');
  return key.trim();
}

/** Recreate standard JSON from the pinned Solidity sources, including Windows checkouts. */
export function compilerInput(read = readFileSync) {
  const sources = {};
  for (const [path, hash] of Object.entries(build.sources)) {
    if (
      !/^(src|lib\/openzeppelin-contracts\/contracts)\/[\w./-]+\.sol$/.test(
        path,
      ) ||
      path.includes('..')
    )
      throw new Error('Invalid Solidity source path.');
    const content = read(new URL('code/' + path, root), 'utf8').replaceAll(
      '\r\n',
      '\n',
    );
    if (id(content) !== hash)
      throw new Error('Source differs from the wallet build: ' + path);
    sources[path] = { content };
  }
  return {
    language: 'Solidity',
    settings: {
      ...build.settings,
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
    },
    sources,
  };
}

/** Validate every address before submitting anything. The AMM creates its own LP token. */
export function plan(manifest) {
  if (manifest?.chainId !== chainId)
    throw new Error('Expected an Ethereum Sepolia manifest (11155111).');
  const addresses = {};
  for (const key of ['tokenA', ...Object.keys(build.targets)]) {
    try {
      addresses[key] = getAddress(manifest[key].address);
    } catch {
      throw new Error('Invalid or missing address for ' + key);
    }
  }
  const values = Object.values(addresses);
  if (
    addresses.tokenA !== sf2 ||
    values.includes(ZeroAddress) ||
    new Set(values).size !== values.length
  )
    throw new Error('Check SF2 and all deployment addresses.');
  const abi = AbiCoder.defaultAbiCoder();
  const args = {
    tokenB: abi.encode(['uint256'], [1000000n * 10n ** 18n]),
    nft: '0x',
    amm: abi.encode(['address', 'address'], [sf2, addresses.tokenB]),
    lp: abi.encode(['address'], [addresses.amm]),
    sf2Faucet: abi.encode(['address'], [sf2]),
  };
  return Object.entries(args).map(([key, data]) => {
    const [[file, name]] = Object.entries(build.targets[key]);
    return {
      contractaddress: addresses[key],
      contractname: file + ':' + name,
      constructorArguments: data.slice(2),
    };
  });
}

/** Only contact Etherscan V2 on Sepolia. Never relay URLs or raw error bodies. */
export function client(key, request = fetch) {
  return async (action, fields) => {
    const url = new URL('https://api.etherscan.io/v2/api');
    const post = action === 'verifysourcecode';
    url.search = new URLSearchParams({
      chainid: String(chainId),
      module: 'contract',
      action,
      apikey: key,
      ...(post ? {} : fields),
    });
    try {
      const response = await request(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        method: post ? 'POST' : 'GET',
        body: post ? new URLSearchParams(fields) : undefined,
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!['0', '1'].includes(data?.status)) throw new Error();
      return data;
    } catch {
      throw new Error(
        'Etherscan request failed. Check connectivity and retry.',
      );
    }
  };
}

/** A read-only API call checks the key before any source publication. */
export async function check(call) {
  const { status, result } = await call('getsourcecode', { address: sf2 });
  if (
    status !== '1' ||
    !Array.isArray(result) ||
    typeof result[0]?.SourceCode !== 'string'
  )
    throw new Error(
      'Etherscan rejected the Sepolia lookup. Check the API key and quota.',
    );
}

/** Poll a single verification job with a bounded wait. Existing listings are safe to skip. */
export async function verify(call, contract, input, wait = sleep) {
  const submission = await call('verifysourcecode', {
    ...contract,
    sourceCode: JSON.stringify(input),
    codeformat: 'solidity-standard-json-input',
    compilerversion: 'v' + build.compiler,
    optimizationUsed: build.settings.optimizer.enabled ? '1' : '0',
    runs: String(build.settings.optimizer.runs),
    evmVersion: build.settings.evmVersion,
    licenseType: '3',
  });
  const already = (result) => /already verified/i.test(result);
  if (already(submission.result)) return 'Already verified on Etherscan';
  if (
    submission.status !== '1' ||
    !/^[a-z0-9]+$/i.test(submission.result || '')
  )
    throw new Error(
      'Submission rejected. Check contract indexing, compiler settings and API quota.',
    );
  for (let attempt = 0; attempt < 30; attempt++) {
    await wait(4000);
    const { status, result } = await call('checkverifystatus', {
      guid: submission.result,
    });
    if (status === '1' && result === 'Pass - Verified') return 'Verified';
    if (already(result)) return 'Already verified on Etherscan';
    if (result !== 'Pending in queue')
      throw new Error(
        'Verification failed. Check the deployment addresses and source revision.',
      );
  }
  throw new Error('Verification still pending. Retry later.');
}

/** Check locally first and publish only when the explicit verify command is selected. */
export async function main(mode) {
  if (!['check', 'verify'].includes(mode))
    throw new Error('Choose check or verify.');
  const input = compilerInput();
  const call = client(apiKey());
  let contracts = [];
  if (mode === 'verify') {
    let manifest;
    try {
      manifest = JSON.parse(
        readFileSync(new URL('frontend/public/deployment.json', root), 'utf8'),
      );
    } catch {
      throw new Error(
        'Copy the Sepolia deployment.json to frontend/public/ first.',
      );
    }
    contracts = plan(manifest);
  }
  await check(call);
  console.log('Sepolia API access and local source hashes checked.');
  for (const contract of contracts) {
    console.log(
      contract.contractname +
        ' https://sepolia.etherscan.io/address/' +
        contract.contractaddress +
        '#code',
    );
    await sleep(600);
    console.log(await verify(call, contract, input));
  }
}
