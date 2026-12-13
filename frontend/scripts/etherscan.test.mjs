import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Interface } from 'ethers';
import contracts from '../sepolia/contracts.json' with { type: 'json' };
import {
  apiKey,
  check,
  client,
  compilerInput,
  main,
  plan,
  sf2,
  verify,
} from './etherscan.mjs';

const manifest = { chainId: 11155111, tokenA: { address: sf2 } };
for (const [index, key] of [
  'tokenB',
  'nft',
  'amm',
  'lp',
  'sf2Faucet',
].entries())
  manifest[key] = { address: '0x' + String(index + 1).repeat(40) };
const skip = async () => {};
const success = (result) => ({ status: '1', result });
const failure = (result) => ({ status: '0', result });

test('read only the Etherscan key, prefer the environment and reject missing credentials', () => {
  assert.equal(apiKey({ ETHERSCAN_API_KEY: 'env' }), 'env');
  assert.equal(
    apiKey({}, () => 'ETHERSCAN_API_KEY="file"\nOTHER=ignored'),
    'file',
  );
  assert.throws(() => apiKey({}, () => ''), /ETHERSCAN_API_KEY/);
  assert.throws(
    () =>
      apiKey({}, () => {
        throw Object.assign(new Error(), { code: 'ENOENT' });
      }),
    /ETHERSCAN_API_KEY/,
  );
  assert.throws(
    () =>
      apiKey({}, () => {
        throw new Error('secret');
      }),
    /^Error: Cannot read the root .env file\.$/,
  );
});
test('standard JSON pins source hashes, accepts CRLF and excludes unrelated files', () => {
  const input = compilerInput((path) =>
    readFileSync(path, 'utf8').replaceAll('\n', '\r\n'),
  );
  assert.ok(input.sources['src/LPToken.sol']);
  assert.ok(Object.keys(input.sources).every((path) => path.endsWith('.sol')));
  assert.equal(input.settings.evmVersion, 'osaka');
  assert.throws(() => compilerInput(() => 'changed'), /Source differs/);
});
test('five constructor arguments match the shipped ABI including the internal LP token', () => {
  const args = [
    [10n ** 24n],
    [],
    [sf2, manifest.tokenB.address],
    [manifest.amm.address],
    [sf2],
  ];
  const jobs = plan(manifest);
  assert.equal(jobs.length, 5);
  ['tokenB', 'nft', 'amm', 'lp', 'sf2Faucet'].forEach((key, i) => {
    assert.equal(jobs[i].contractaddress, manifest[key].address);
    assert.equal(
      jobs[i].constructorArguments,
      new Interface(contracts[key].abi).encodeDeploy(args[i]).slice(2),
    );
  });
});
test('reject other networks, substituted SF2 and bad addresses before publication', () => {
  for (const patch of [
    { chainId: 1 },
    { chainId: 31337 },
    { tokenA: { address: '0x' + '9'.repeat(40) } },
    { lp: undefined },
    { amm: manifest.nft },
    { nft: { address: '0x' + '0'.repeat(40) } },
  ])
    assert.throws(() => plan({ ...manifest, ...patch }));
});
test('preflight reads SF2 only and rejects invalid API responses', async () => {
  const requests = [];
  const call = client('fake', async (url, options) => {
    requests.push([url, options]);
    return Response.json(success([{ SourceCode: '' }]));
  });
  await check(call);
  assert.equal(requests.length, 1);
  const [[url, options]] = requests;
  assert.equal(url.origin + url.pathname, 'https://api.etherscan.io/v2/api');
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'error');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    chainid: '11155111',
    module: 'contract',
    action: 'getsourcecode',
    address: sf2,
    apikey: 'fake',
  });
  await assert.rejects(
    check(async () => failure('invalid key')),
    /rejected/,
  );
  await assert.rejects(
    check(async () => success([])),
    /rejected/,
  );
  await assert.rejects(main('invalid'), /Choose/);
});
test('network and HTTP errors never echo the request URL or key', async () => {
  for (const request of [
    async (url) => {
      throw new Error(String(url));
    },
    async () => new Response('secret', { status: 429 }),
    async () => Response.json({}),
  ]) {
    await assert.rejects(
      check(client('secret', request)),
      /^Error: Etherscan request failed. Check connectivity and retry\.$/,
    );
  }
});
test('submit source as POST then poll the returned GUID until verified', async () => {
  const requests = [];
  const responses = [
    success('abc'),
    failure('Pending in queue'),
    success('Pass - Verified'),
  ];
  const call = client('fake', async (url, options) => {
    requests.push([url, options]);
    return Response.json(responses.shift());
  });
  const input = compilerInput();
  assert.equal(await verify(call, plan(manifest)[2], input, skip), 'Verified');
  assert.equal(requests.length, 3);
  const [[url, { method, body }], [poll]] = requests;
  assert.equal(method, 'POST');
  assert.equal(url.searchParams.get('action'), 'verifysourcecode');
  assert.equal(body.get('contractname'), 'src/AMM.sol:AMM');
  assert.equal(body.get('compilerversion'), 'v0.8.35+commit.47b9dedd');
  assert.deepEqual(JSON.parse(body.get('sourceCode')), input);
  assert.equal(poll.searchParams.get('guid'), 'abc');
  assert.equal(poll.searchParams.get('action'), 'checkverifystatus');
});
test('handle prior verification, rejection, failed compilation and timeouts', async () => {
  const run = (first, second) =>
    verify(
      async (action) => (action === 'verifysourcecode' ? first : second),
      {},
      compilerInput(),
      skip,
    );
  const existing = failure('Contract source code already verified');
  assert.match(await run(existing), /Already/);
  assert.match(await run(success('abc'), existing), /Already/);
  await assert.rejects(run(failure('bad')), /Submission/);
  await assert.rejects(run(success('abc'), failure('Fail')), /failed/);
  await assert.rejects(
    run(success('abc'), failure('Pending in queue')),
    /pending/,
  );
});
