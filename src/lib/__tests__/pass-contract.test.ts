import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  decodeFunctionData,
  encodeAbiParameters,
  encodeErrorResult,
  encodeEventTopics,
  parseAbi,
  TransactionNotFoundError,
  type EIP1193Provider,
  type PublicClient,
} from 'viem';
import { hardhat, mainnet, sepolia } from 'viem/chains';
import { describe, expect, it, vi } from 'vitest';
import {
  confirmPassPurchase,
  getPassPaymentWei,
  getPassPurchaseProblem,
  getPassTransactionUrl,
  hasPassPaymentLanded,
  isTestnetPassDeployment,
  isUserRejection,
  parsePassDeployment,
  passAbi,
  PassPurchaseCancelledError,
  PassPurchaseRevertedError,
  PassWalletMissingError,
  purchasePass,
  readPassExpiry,
  readPassState,
  type PassDeployment,
} from '../pass-contract';

const PASS = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512';
const HOLDER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const PAYER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const HASH = `0x${'ab'.repeat(32)}` as const;
const REPLACEMENT_HASH = `0x${'cd'.repeat(32)}` as const;
const YEAR = 365 * 24 * 60 * 60;

const deployment: PassDeployment = { chain: sepolia, address: PASS, rpcUrls: ['http://rpc.invalid'] };

// As MintPass.sol declares it.
const purchasedAbi = parseAbi([
  'event Purchased(address indexed payer, address indexed to, uint256 indexed tokenId, uint256 planId, uint256 paidWei, uint256 expiresAt)',
]);
const purchasedLog = ({ address = PASS, to = HOLDER }: { address?: string; to?: `0x${string}` } = {}) => ({
  address,
  topics: encodeEventTopics({ abi: purchasedAbi, eventName: 'Purchased', args: { payer: PAYER, to, tokenId: BigInt(1) } }),
  data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }], [BigInt(0), BigInt(1000), BigInt(1_900_000_000)]),
});

// What viem throws for a read or a simulation the contract reverts, with the error as MintPass.sol declares it.
const errorsAbi = parseAbi([
  'error InsufficientPayment(uint256 required, uint256 sent)',
  'error InvalidPrice(int256 answer)',
  'error StalePrice(uint256 updatedAt)',
  'error PrepaidLimitExceeded(uint256 expiresAt, uint256 limit)',
]);
const contractError = (errorName: 'InsufficientPayment' | 'InvalidPrice' | 'StalePrice' | 'PrepaidLimitExceeded', args: readonly bigint[]) =>
  new ContractFunctionExecutionError(
    new ContractFunctionRevertedError({ abi: passAbi, functionName: 'purchase', data: encodeErrorResult({ abi: errorsAbi, errorName, args } as never) }),
    { abi: passAbi, args: [HOLDER, BigInt(0)], functionName: 'purchase' },
  );

const createClient = ({ tokenId = BigInt(0), expiresAt = BigInt(0), receipt = {} }: { tokenId?: bigint; expiresAt?: bigint; receipt?: object } = {}) => {
  const readContract = vi.fn(async ({ functionName, args }: { functionName: string; args?: readonly bigint[] }) => {
    if (functionName === 'plans')
      return [
        { duration: BigInt(YEAR), priceUsdCents: BigInt(3000) },
        { duration: BigInt(3 * YEAR), priceUsdCents: BigInt(6000) },
      ];
    if (functionName === 'quote') return BigInt(1000) * (args![0] + BigInt(1));
    if (functionName === 'tokenOf') return tokenId;
    if (functionName === 'expiresAt') return expiresAt;
    throw new Error(`unexpected read ${functionName}`);
  });
  const waitForTransactionReceipt = vi.fn(async () => ({ status: 'success', transactionHash: HASH, logs: [purchasedLog()], ...receipt }));
  // Not included yet when the payment has just been sent, unless a test says otherwise.
  const getTransactionReceipt = vi.fn(async () => {
    throw new Error('The transaction receipt could not be found');
  });
  // Nor does the node know it: before a payment is settled by the pass, the node is asked whether it is still pending.
  // This is viem's own error for that answer. Any other error is a lookup that failed, which says nothing about the payment.
  const getTransaction = vi.fn(async (): Promise<{ blockNumber: bigint | null }> => {
    throw new TransactionNotFoundError({ hash: HASH });
  });
  const simulateContract = vi.fn(async (_call: object) => ({}));
  return {
    client: { readContract, simulateContract, getTransaction, getTransactionReceipt, waitForTransactionReceipt } as unknown as PublicClient,
    getTransaction,
    getTransactionReceipt,
    readContract,
    simulateContract,
    waitForTransactionReceipt,
  };
};

const createProvider = ({ chainId = sepolia.id, switchError, sendError }: { chainId?: number; switchError?: unknown; sendError?: unknown } = {}) => {
  let currentChainId = chainId;
  let switchFailed = false;
  const calls: { method: string; params?: unknown }[] = [];
  const request = vi.fn(async ({ method, params }: { method: string; params?: unknown }) => {
    calls.push({ method, params });
    if (method === 'eth_requestAccounts') return [PAYER];
    if (method === 'eth_chainId') return `0x${currentChainId.toString(16)}`;
    if (method === 'wallet_switchEthereumChain') {
      if (switchError && !switchFailed) {
        switchFailed = true;
        throw switchError;
      }
      currentChainId = Number((params as [{ chainId: string }])[0].chainId);
      return null;
    }
    if (method === 'wallet_addEthereumChain') return null;
    if (method === 'eth_sendTransaction') {
      if (sendError) throw sendError;
      return HASH;
    }
    throw new Error(`unexpected wallet call ${method}`);
  });
  return { provider: { request } as unknown as EIP1193Provider, calls };
};

describe('parsePassDeployment', () => {
  it('reads a chain id and address, with public RPCs for known chains', () => {
    expect(parsePassDeployment(`1:${PASS}`)).toMatchObject({ chain: mainnet, address: PASS });
    expect(parsePassDeployment(` 11155111:${PASS} `)?.rpcUrls.length).toBeGreaterThan(0);
  });

  it('needs an RPC URL for a local chain', () => {
    expect(parsePassDeployment(`31337:${PASS}`)).toBeUndefined();
    expect(parsePassDeployment(`31337:${PASS}`, 'http://127.0.0.1:8545')).toEqual({ chain: hardhat, address: PASS, rpcUrls: ['http://127.0.0.1:8545'] });
  });

  it('leaves the pass off sale for anything unusable', () => {
    for (const value of [undefined, '', PASS, `1:${PASS}:extra`, '1:0x1234', `8453:${PASS}`, `x:${PASS}`]) {
      expect(parsePassDeployment(value)).toBeUndefined();
    }
  });
});

describe('readPassState', () => {
  it('returns the plans with their quotes and no expiry for a holder without a pass', async () => {
    const { client, readContract } = createClient();
    expect(await readPassState(deployment, HOLDER, client)).toEqual({
      plans: [
        { id: 0, durationSeconds: YEAR, priceUsdCents: 3000, quoteWei: BigInt(1000) },
        { id: 1, durationSeconds: 3 * YEAR, priceUsdCents: 6000, quoteWei: BigInt(2000) },
      ],
      expiresAt: undefined,
    });
    expect(readContract.mock.calls.some(([call]) => call.functionName === 'expiresAt')).toBe(false);
  });

  it("returns the holder's expiry, and skips holder reads without an account", async () => {
    const withPass = createClient({ tokenId: BigInt(7), expiresAt: BigInt(1_900_000_000) });
    expect((await readPassState(deployment, HOLDER, withPass.client)).expiresAt).toBe(1_900_000_000);

    const noHolder = createClient({ tokenId: BigInt(7) });
    expect((await readPassState(deployment, undefined, noHolder.client)).expiresAt).toBeUndefined();
    expect(noHolder.readContract.mock.calls.some(([call]) => call.functionName === 'tokenOf')).toBe(false);
  });
});

describe('purchasePass', () => {
  it('pays a fresh quote plus 2% for the holder from the connected wallet', async () => {
    const { client, waitForTransactionReceipt } = createClient();
    const { provider, calls } = createProvider();
    const steps: string[] = [];

    expect(await purchasePass({ deployment, holder: HOLDER, planId: 1, provider, client, onStep: (step) => steps.push(step) })).toBe(HASH);

    const [transaction] = calls.find((call) => call.method === 'eth_sendTransaction')!.params as [{ from: string; to: string; value: string; data: `0x${string}` }];
    expect(transaction.from.toLowerCase()).toBe(PAYER.toLowerCase());
    expect(transaction.to.toLowerCase()).toBe(PASS.toLowerCase());
    expect(BigInt(transaction.value)).toBe(BigInt(2040));
    expect(decodeFunctionData({ abi: passAbi, data: transaction.data })).toEqual({ functionName: 'purchase', args: [HOLDER, BigInt(1)] });
    expect(waitForTransactionReceipt).toHaveBeenCalledWith({ hash: HASH });
    expect(steps).toEqual(['connecting', 'confirming', 'mining']);
    expect(calls.some((call) => call.method === 'wallet_switchEthereumChain')).toBe(false);
  });

  it('switches the wallet to the pass chain, adding it when the wallet does not know it', async () => {
    const known = createProvider({ chainId: mainnet.id });
    await purchasePass({ deployment, holder: HOLDER, planId: 0, provider: known.provider, client: createClient().client });
    expect(known.calls.map((call) => call.method)).toContain('wallet_switchEthereumChain');
    expect(known.calls.map((call) => call.method)).not.toContain('wallet_addEthereumChain');

    const unknown = createProvider({ chainId: mainnet.id, switchError: Object.assign(new Error('Unrecognized chain'), { code: 4902 }) });
    await purchasePass({ deployment, holder: HOLDER, planId: 0, provider: unknown.provider, client: createClient().client });
    const methods = unknown.calls.map((call) => call.method);
    expect(methods.indexOf('wallet_addEthereumChain')).toBeGreaterThan(methods.indexOf('wallet_switchEthereumChain'));
    expect(methods).toContain('eth_sendTransaction');
  });

  it('adds the chain with the RPC URLs of the deployment', async () => {
    const local = parsePassDeployment(`31337:${PASS}`, 'http://127.0.0.1:9545')!;
    const { provider, calls } = createProvider({ chainId: mainnet.id, switchError: Object.assign(new Error('Unrecognized chain'), { code: 4902 }) });
    await purchasePass({ deployment: local, holder: HOLDER, planId: 0, provider, client: createClient().client });
    const [chain] = calls.find((call) => call.method === 'wallet_addEthereumChain')!.params as [{ chainId: string; rpcUrls: string[] }];
    expect(chain).toMatchObject({ chainId: '0x7a69', rpcUrls: ['http://127.0.0.1:9545'] });
  });

  it('does not add the chain or pay when the switch is declined', async () => {
    const { provider, calls } = createProvider({ chainId: mainnet.id, switchError: Object.assign(new Error('User rejected'), { code: 4001 }) });
    const error = await purchasePass({ deployment, holder: HOLDER, planId: 0, provider, client: createClient().client }).catch((caught) => caught);
    expect(isUserRejection(error)).toBe(true);
    expect(calls.map((call) => call.method)).not.toContain('wallet_addEthereumChain');
    expect(calls.map((call) => call.method)).not.toContain('eth_sendTransaction');
  });

  it('reports a declined payment as a user rejection', async () => {
    const { provider } = createProvider({ sendError: Object.assign(new Error('User rejected the request'), { code: 4001 }) });
    const error = await purchasePass({ deployment, holder: HOLDER, planId: 0, provider, client: createClient().client }).catch((caught) => caught);
    expect(isUserRejection(error)).toBe(true);
  });

  it('fails without a wallet and when the transaction reverts', async () => {
    await expect(purchasePass({ deployment, holder: HOLDER, planId: 0, provider: undefined, client: createClient().client })).rejects.toBeInstanceOf(
      PassWalletMissingError,
    );
    await expect(
      purchasePass({
        deployment,
        holder: HOLDER,
        planId: 0,
        provider: createProvider().provider,
        client: createClient({ receipt: { status: 'reverted', logs: [] } }).client,
      }),
    ).rejects.toBeInstanceOf(PassPurchaseRevertedError);
  });

  it('tries the payment out first, and does not ask the wallet for one that is certain to revert', async () => {
    const { client, simulateContract } = createClient();
    const { provider, calls } = createProvider();
    const reverted = contractError('PrepaidLimitExceeded', [BigInt(2), BigInt(1)]);
    simulateContract.mockRejectedValueOnce(reverted);
    await expect(purchasePass({ deployment, holder: HOLDER, planId: 1, provider, client })).rejects.toBe(reverted);
    expect(calls.map((call) => call.method)).not.toContain('eth_sendTransaction');
    expect(simulateContract).toHaveBeenCalledWith(expect.objectContaining({ account: PAYER, functionName: 'purchase', args: [HOLDER, BigInt(1)], value: BigInt(2040) }));
  });

  it('hands over the transaction hash as soon as the wallet has sent it, so it survives a wait that fails', async () => {
    const { client, waitForTransactionReceipt } = createClient();
    waitForTransactionReceipt.mockRejectedValueOnce(new Error('Timed out while waiting for transaction'));
    const onSent = vi.fn();
    await expect(purchasePass({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client, onSent })).rejects.toThrow('Timed out');
    const payment = { hash: HASH, holder: HOLDER, expiryBefore: 0 } as const;
    expect(onSent).toHaveBeenCalledWith(payment);

    expect(await confirmPassPurchase({ deployment, client, ...payment })).toBe(HASH);
  });

  it("records the expiry of the holder's pass from before a renewal", async () => {
    const onSent = vi.fn();
    const { client } = createClient({ tokenId: BigInt(7), expiresAt: BigInt(1_900_000_000) });
    await purchasePass({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client, onSent });
    expect(onSent).toHaveBeenCalledWith({ hash: HASH, holder: HOLDER, expiryBefore: 1_900_000_000 });
  });

  // viem finds a replacement only when it is included during the wait, so the hash alone times out on every check.
  it('confirms a payment whose replacement was included before the check started', async () => {
    const { client, waitForTransactionReceipt } = createClient({ tokenId: BigInt(1), expiresAt: BigInt(1_900_000_000) });
    waitForTransactionReceipt.mockRejectedValue(new Error('Timed out while waiting for transaction'));
    for (const expiryBefore of [0, 1_800_000_000]) {
      expect(await confirmPassPurchase({ deployment, holder: HOLDER, hash: HASH, expiryBefore, client })).toBeUndefined();
    }
    expect(waitForTransactionReceipt).not.toHaveBeenCalled();
    // The pass the holder already had is no sign of a payment.
    await expect(confirmPassPurchase({ deployment, holder: HOLDER, hash: HASH, expiryBefore: 1_900_000_000, client })).rejects.toThrow('Timed out');
  });

  it('confirms a payment whose replacement the wait missed', async () => {
    const { client, readContract, waitForTransactionReceipt } = createClient();
    waitForTransactionReceipt.mockImplementationOnce(async () => {
      readContract.mockResolvedValue(BigInt(1_900_000_000));
      throw new Error('Timed out while waiting for transaction');
    });
    expect(await confirmPassPurchase({ deployment, holder: HOLDER, hash: HASH, expiryBefore: 0, client })).toBeUndefined();
  });

  it('does not settle a payment that is still pending by an expiry that another payment raised', async () => {
    const { client, getTransaction, waitForTransactionReceipt } = createClient({ tokenId: BigInt(1), expiresAt: BigInt(1_900_000_000) });
    getTransaction.mockResolvedValue({ blockNumber: null });
    waitForTransactionReceipt.mockRejectedValue(new Error('Timed out while waiting for transaction'));
    const payment = { deployment, holder: HOLDER, hash: HASH, expiryBefore: 1_800_000_000, client } as const;
    await expect(confirmPassPurchase(payment)).rejects.toThrow('Timed out');
    // Nor can it be given up on: an answer of "not landed" would allow that.
    await expect(hasPassPaymentLanded(payment)).rejects.toThrow('still pending');

    // No longer known because the wallet replaced it: the pass decides again. This test used to expect the same of an
    // included payment, which was wrong: another payment's expiry would settle it. The next test covers that case.
    getTransaction.mockRejectedValue(new TransactionNotFoundError({ hash: HASH }));
    expect(await hasPassPaymentLanded(payment)).toBe(true);
    expect(await confirmPassPurchase(payment)).toBeUndefined();
  });

  // The expiry is a separate read of the latest block, which a node that is a block behind can answer.
  it("goes by an included payment's own receipt, whatever expiry is read", async () => {
    const stale = createClient({ tokenId: BigInt(1), expiresAt: BigInt(1_800_000_000) });
    stale.getTransaction.mockResolvedValue({ blockNumber: BigInt(5) });
    stale.getTransactionReceipt.mockResolvedValue({ status: 'success', transactionHash: HASH, logs: [purchasedLog()] } as never);
    const payment = { deployment, holder: HOLDER, hash: HASH, expiryBefore: 1_800_000_000 } as const;
    expect(await hasPassPaymentLanded({ ...payment, client: stale.client })).toBe(true);

    // A reverted payment bought nothing, also when another payment has raised the expiry since.
    const other = createClient({ tokenId: BigInt(1), expiresAt: BigInt(1_900_000_000) });
    other.getTransaction.mockResolvedValue({ blockNumber: BigInt(5) });
    other.getTransactionReceipt.mockResolvedValue({ status: 'reverted', transactionHash: HASH, logs: [] } as never);
    expect(await hasPassPaymentLanded({ ...payment, client: other.client })).toBe(false);

    // Included, but the receipt cannot be read: nothing says that it is unpaid.
    other.getTransactionReceipt.mockRejectedValue(new Error('429 Too Many Requests'));
    await expect(hasPassPaymentLanded({ ...payment, client: other.client })).rejects.toThrow('429 Too Many Requests');
  });

  it.each([
    ['has not moved', 1_900_000_000],
    ['is later', 1_800_000_000],
  ])('does not say whether a payment landed when its lookup fails and the expiry %s', async (_name, expiryBefore) => {
    const { client, getTransaction } = createClient({ tokenId: BigInt(1), expiresAt: BigInt(1_900_000_000) });
    const payment = { deployment, holder: HOLDER, hash: HASH, expiryBefore, client } as const;
    getTransaction.mockRejectedValueOnce(new Error('429 Too Many Requests'));
    await expect(hasPassPaymentLanded(payment)).rejects.toThrow('429 Too Many Requests');

    // Once the lookup works and the node does not know the payment, the pass decides.
    expect(await hasPassPaymentLanded(payment)).toBe(expiryBefore < 1_900_000_000);
  });

  // A node a block behind still answers with the expiry from before the last payment.
  it.each([
    ['its receipt', async (client: PublicClient) => purchasePass({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client })],
    ['a check of the pass', async (client: PublicClient) => confirmPassPurchase({ deployment, holder: HOLDER, hash: HASH, expiryBefore: 0, client })],
    ["the page's read", async (client: PublicClient) => readPassState(deployment, HOLDER, client)],
  ])('does not take an expiry already known from %s for a renewal that then reverts', async (source, learnExpiry) => {
    const pass = { tokenId: BigInt(1), expiresAt: BigInt(1_900_000_000) };
    const { client, readContract, waitForTransactionReceipt } = createClient(source === 'its receipt' ? {} : pass);
    const upToDate = createClient(pass).readContract.getMockImplementation()!;
    await learnExpiry(client);

    readContract.mockImplementation(createClient().readContract.getMockImplementation()!);
    waitForTransactionReceipt.mockResolvedValue({ status: 'reverted', transactionHash: HASH, logs: [] });
    const onSent = vi.fn(() => void readContract.mockImplementation(upToDate));
    await expect(purchasePass({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client, onSent })).rejects.toBeInstanceOf(
      PassPurchaseRevertedError,
    );
    expect(onSent).toHaveBeenCalledWith({ hash: HASH, holder: HOLDER, expiryBefore: 1_900_000_000 });
  });

  it('reports the expiry of a confirmed purchase although the node that is read is a block behind', async () => {
    // Its reads never see a pass; only the receipt does.
    const { client } = createClient();
    await purchasePass({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client });
    expect((await readPassState(deployment, HOLDER, client)).expiresAt).toBe(1_900_000_000);
    expect(await readPassExpiry(deployment, HOLDER, client)).toBe(1_900_000_000);

    expect((await readPassState(deployment, PAYER, client)).expiresAt).toBeUndefined();
    expect(await readPassExpiry(deployment, PAYER, client)).toBeUndefined();
  });

  // viem resolves with the receipt of whatever transaction took the payment's place in the wallet's queue.
  it('returns the transaction that paid when the wallet sped the payment up', async () => {
    const { client } = createClient({ receipt: { transactionHash: REPLACEMENT_HASH } });
    expect(await purchasePass({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client })).toBe(REPLACEMENT_HASH);
  });

  it('does not take a payment cancelled in the wallet, or replaced by another transaction, for a purchase', async () => {
    for (const logs of [[], [purchasedLog({ to: PAYER })], [purchasedLog({ address: PAYER })]]) {
      const { client } = createClient({ receipt: { transactionHash: REPLACEMENT_HASH, logs } });
      await expect(purchasePass({ deployment, holder: HOLDER, planId: 0, provider: createProvider().provider, client })).rejects.toBeInstanceOf(
        PassPurchaseCancelledError,
      );
    }
  });
});

describe('helpers', () => {
  it("names the contract's reasons a buyer can act on, and leaves the rest to the error's own words", () => {
    expect(getPassPurchaseProblem(contractError('PrepaidLimitExceeded', [BigInt(2), BigInt(1)]))).toBe('prepaid-limit');
    expect(getPassPurchaseProblem(contractError('StalePrice', [BigInt(1)]))).toBe('price-unavailable');
    expect(getPassPurchaseProblem(contractError('InvalidPrice', [BigInt(0)]))).toBe('price-unavailable');
    expect(getPassPurchaseProblem(contractError('InsufficientPayment', [BigInt(2), BigInt(1)]))).toBeUndefined();
    expect(getPassPurchaseProblem(new Error('insufficient funds'))).toBeUndefined();
  });

  it('adds a 2% buffer to the quote', () => {
    expect(getPassPaymentWei(BigInt(10_000))).toBe(BigInt(10_200));
  });

  it('finds a user rejection nested in causes only', () => {
    expect(isUserRejection({ cause: { cause: { code: 4001 } } })).toBe(true);
    expect(isUserRejection(new Error('boom'))).toBe(false);
    expect(isUserRejection(undefined)).toBe(false);
  });

  it('treats every chain but mainnet as a testnet and links transactions where an explorer exists', () => {
    expect(isTestnetPassDeployment(deployment)).toBe(true);
    expect(isTestnetPassDeployment({ ...deployment, chain: mainnet })).toBe(false);
    expect(getPassTransactionUrl(deployment, HASH)).toBe(`https://sepolia.etherscan.io/tx/${HASH}`);
    expect(getPassTransactionUrl({ ...deployment, chain: hardhat }, HASH)).toBeUndefined();
  });
});
