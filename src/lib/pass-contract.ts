import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  custom,
  fallback,
  http,
  isAddress,
  isAddressEqual,
  parseEventLogs,
  TransactionNotFoundError,
  type Address,
  type Chain,
  type EIP1193Provider,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from 'viem';
import { hardhat, mainnet, sepolia } from 'viem/chains';
import type { PassPayment } from './pass-code';
import { PASS_DEPLOYMENT_ID } from './pass-deployment-id';

/** Where the 5chan Pass (a MintPass contract, https://github.com/bitsocialnet/mintpass) is on sale. */
export interface PassDeployment {
  chain: Chain;
  address: Address;
  rpcUrls: readonly string[];
}

export interface PassPlan {
  id: number;
  durationSeconds: number;
  priceUsdCents: number;
  /** What the contract charges right now; it moves with the ETH/USD feed. */
  quoteWei: bigint;
}

export interface PassState {
  plans: PassPlan[];
  /** Unix seconds; undefined when the holder never had a pass. A past value is an expired pass. */
  expiresAt?: number;
}

export type PassPurchaseStep = 'connecting' | 'confirming' | 'mining';

/** Only the parts of MintPass.sol the purchase page calls. */
export const passAbi = [
  {
    type: 'function',
    name: 'plans',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      {
        type: 'tuple[]',
        components: [
          { name: 'duration', type: 'uint64' },
          { name: 'priceUsdCents', type: 'uint128' },
        ],
      },
    ],
  },
  { type: 'function', name: 'quote', stateMutability: 'view', inputs: [{ name: 'planId', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'tokenOf', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'expiresAt', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'purchase',
    stateMutability: 'payable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'planId', type: 'uint256' },
    ],
    outputs: [{ name: 'tokenId', type: 'uint256' }],
  },
  {
    type: 'event',
    name: 'Purchased',
    inputs: [
      { name: 'payer', type: 'address', indexed: true },
      { name: 'to', type: 'address', indexed: true },
      { name: 'tokenId', type: 'uint256', indexed: true },
      { name: 'planId', type: 'uint256' },
      { name: 'paidWei', type: 'uint256' },
      { name: 'expiresAt', type: 'uint256' },
    ],
  },
  {
    type: 'error',
    name: 'InsufficientPayment',
    inputs: [
      { name: 'required', type: 'uint256' },
      { name: 'sent', type: 'uint256' },
    ],
  },
  { type: 'error', name: 'InvalidPrice', inputs: [{ name: 'answer', type: 'int256' }] },
  { type: 'error', name: 'StalePrice', inputs: [{ name: 'updatedAt', type: 'uint256' }] },
  {
    type: 'error',
    name: 'PrepaidLimitExceeded',
    inputs: [
      { name: 'expiresAt', type: 'uint256' },
      { name: 'limit', type: 'uint256' },
    ],
  },
] as const;

const RPC_URLS: Record<number, readonly string[]> = {
  [mainnet.id]: ['https://eth.drpc.org', 'https://mainnet.gateway.tenderly.co', 'https://1rpc.io/eth', 'https://eth-mainnet.public.blastapi.io'],
  [sepolia.id]: ['https://ethereum-sepolia-rpc.publicnode.com', 'https://sepolia.drpc.org', 'https://1rpc.io/sepolia'],
};

const CHAINS: Record<number, Chain> = { [mainnet.id]: mainnet, [sepolia.id]: sepolia, [hardhat.id]: hardhat };

/**
 * Parse `<chainId>:<address>`. A local chain (Hardhat's 31337) has no public RPC, so it also needs
 * `rpcUrl`; anything unusable yields undefined, which leaves the pass off sale rather than
 * pointing buyers at a wrong contract.
 */
export const parsePassDeployment = (value: string | undefined, rpcUrl?: string): PassDeployment | undefined => {
  const [chainId, address, ...rest] = (value ?? '').trim().split(':');
  const chain = CHAINS[Number(chainId)];
  if (!chain || rest.length > 0 || !address || !isAddress(address)) return undefined;
  const rpcUrls = rpcUrl?.trim() ? [rpcUrl.trim()] : RPC_URLS[chain.id];
  return rpcUrls ? { chain, address, rpcUrls } : undefined;
};

export const PASS_DEPLOYMENT: PassDeployment | undefined = parsePassDeployment(PASS_DEPLOYMENT_ID, import.meta.env.VITE_PASS_RPC_URL);

export const isTestnetPassDeployment = (deployment: PassDeployment): boolean => deployment.chain.id !== mainnet.id;

const publicClients = new WeakMap<PassDeployment, PublicClient>();

const getPassPublicClient = (deployment: PassDeployment): PublicClient => {
  let client = publicClients.get(deployment);
  if (!client) {
    client = createPublicClient({
      chain: deployment.chain,
      // One round trip for the page's reads; `multicall3` is not assumed, since a local chain has none.
      batch: { multicall: false },
      transport: fallback(deployment.rpcUrls.map((url) => http(url, { batch: true, retryCount: 0, timeout: 10_000 }))),
    });
    publicClients.set(deployment, client);
  }
  return client;
};

const knownExpiries = new WeakMap<PublicClient, Map<Address, number>>();

/**
 * The latest expiry this client has seen for `holder`, `expiresAt` included. A read can be answered by a node a block
 * behind, with the expiry from before a purchase that is already confirmed.
 */
const getLatestKnownExpiry = (client: PublicClient, holder: Address, expiresAt = 0): number => {
  const expiries = knownExpiries.get(client) ?? new Map<Address, number>();
  const latest = Math.max(expiries.get(holder) ?? 0, expiresAt);
  knownExpiries.set(client, expiries.set(holder, latest));
  return latest;
};

/** The plans on sale with their current price, and the holder's expiry when it has a pass. */
export const readPassState = async (deployment: PassDeployment, holder: Address | undefined, client = getPassPublicClient(deployment)): Promise<PassState> => {
  const contract = { address: deployment.address, abi: passAbi } as const;
  const [plans, tokenId] = await Promise.all([
    client.readContract({ ...contract, functionName: 'plans' }),
    holder ? client.readContract({ ...contract, functionName: 'tokenOf', args: [holder] }) : BigInt(0),
  ]);
  const [quotes, expiresAt] = await Promise.all([
    Promise.all(plans.map((_plan, id) => client.readContract({ ...contract, functionName: 'quote', args: [BigInt(id)] }))),
    // Token ids start at 1; 0 means the holder has no pass.
    tokenId > BigInt(0) ? client.readContract({ ...contract, functionName: 'expiresAt', args: [tokenId] }) : undefined,
  ]);
  return {
    plans: plans.map((plan, id) => ({ id, durationSeconds: Number(plan.duration), priceUsdCents: Number(plan.priceUsdCents), quoteWei: quotes[id] })),
    expiresAt: holder && (getLatestKnownExpiry(client, holder, Number(expiresAt ?? 0)) || undefined),
  };
};

/** When `holder`'s pass expires, in unix seconds; undefined when it never had one. A past value is an expired pass. */
export const readPassExpiry = async (deployment: PassDeployment, holder: Address, client = getPassPublicClient(deployment)): Promise<number | undefined> => {
  const contract = { address: deployment.address, abi: passAbi } as const;
  const tokenId = await client.readContract({ ...contract, functionName: 'tokenOf', args: [holder] });
  // Token ids start at 1; 0 means the holder has no pass.
  const expiresAt = tokenId > BigInt(0) ? Number(await client.readContract({ ...contract, functionName: 'expiresAt', args: [tokenId] })) : undefined;
  return getLatestKnownExpiry(client, holder, expiresAt) || undefined;
};

/**
 * What to send with `purchase`: the quote plus 2%, so a price move between the quote and the
 * block that includes the transaction does not revert it. The contract refunds the excess.
 */
export const getPassPaymentWei = (quoteWei: bigint): bigint => quoteWei + quoteWei / BigInt(50);

export class PassWalletMissingError extends Error {
  constructor() {
    super('No browser wallet found');
    this.name = 'PassWalletMissingError';
  }
}

export class PassPurchaseRevertedError extends Error {
  constructor(hash: Hex) {
    super(`The purchase transaction ${hash} reverted`);
    this.name = 'PassPurchaseRevertedError';
  }
}

/** The transaction that took the payment's place in the wallet (its Cancel button, usually) bought nothing. */
export class PassPurchaseCancelledError extends Error {
  constructor(hash: Hex) {
    super(`The transaction ${hash} was included instead of the payment`);
    this.name = 'PassPurchaseCancelledError';
  }
}

export const getInjectedWallet = (): EIP1193Provider | undefined => (globalThis as { ethereum?: EIP1193Provider }).ethereum;

/** EIP-1193 code 4001, wherever the wallet or viem nests it. */
export const isUserRejection = (error: unknown): boolean => {
  for (let current = error as { code?: unknown; cause?: unknown } | undefined, depth = 0; current && depth < 5; current = current.cause as typeof current, depth++) {
    if (current.code === 4001) return true;
  }
  return false;
};

/** Why the contract refuses a purchase, when it is something the buyer can be told in plain words. */
export const getPassPurchaseProblem = (error: unknown): 'prepaid-limit' | 'price-unavailable' | undefined => {
  const reverted = error instanceof BaseError ? error.walk((cause) => cause instanceof ContractFunctionRevertedError) : undefined;
  const errorName = reverted instanceof ContractFunctionRevertedError ? reverted.data?.errorName : undefined;
  if (errorName === 'PrepaidLimitExceeded') return 'prepaid-limit';
  return errorName === 'StalePrice' || errorName === 'InvalidPrice' ? 'price-unavailable' : undefined;
};

interface PurchasePassOptions {
  deployment: PassDeployment;
  /** Who receives the pass; the paying wallet can be any other address. */
  holder: Address;
  planId: number;
  provider?: EIP1193Provider;
  client?: PublicClient;
  onStep?: (step: PassPurchaseStep) => void;
  /** The wallet has sent the payment: whatever fails after this, it can still be included. */
  onSent?: (payment: PassPayment) => void;
}

type SentPassPurchase = Pick<PurchasePassOptions, 'deployment' | 'client'> & PassPayment;

/** The event of the pass a transaction issued to the holder, if it did. */
const findPurchasedLog = ({ logs }: Pick<TransactionReceipt, 'logs'>, deployment: PassDeployment, holder: Address) =>
  parseEventLogs({ abi: passAbi, eventName: 'Purchased', logs }).find((log) => isAddressEqual(log.address, deployment.address) && isAddressEqual(log.args.to, holder));

/**
 * Whether a sent payment bought the holder's pass. Once it is included, its own receipt says so. When the node does
 * not know it (replaced in the wallet, or dropped), the pass does, whichever transaction paid: it got longer since
 * just before the payment. Throws while the node still has the payment waiting: a longer pass is then the work of
 * another payment, and this one can follow. Throws as well when the node cannot be asked, because the payment may be
 * waiting then too.
 */
export const hasPassPaymentLanded = async ({ deployment, holder, hash, expiryBefore, client = getPassPublicClient(deployment) }: SentPassPurchase): Promise<boolean> => {
  // A node that does not know the payment leaves it to the pass: the wallet may have replaced or dropped it.
  const transaction = await client.getTransaction({ hash }).catch((error: unknown) => {
    if (error instanceof TransactionNotFoundError) return undefined;
    throw error;
  });
  if (transaction?.blockNumber === null) throw new Error(`The payment ${hash} is still pending`);
  if (transaction) {
    // Included: its own receipt says what it bought. The expiry is a separate read, which a node a block behind can answer.
    const receipt = await client.getTransactionReceipt({ hash });
    const purchased = receipt.status === 'success' ? findPurchasedLog(receipt, deployment, holder) : undefined;
    if (purchased) getLatestKnownExpiry(client, holder, Number(purchased.args.expiresAt));
    return Boolean(purchased);
  }
  return ((await readPassExpiry(deployment, holder, client)) ?? 0) > expiryBefore;
};

/**
 * Wait for a payment the wallet has sent. Resolves once `holder` has been issued its pass, with the hash that paid,
 * or without one when only the pass itself shows that the payment landed.
 */
export const confirmPassPurchase = async ({
  deployment,
  holder,
  hash,
  expiryBefore,
  client = getPassPublicClient(deployment),
}: SentPassPurchase): Promise<Hex | undefined> => {
  // A payment sped up in the wallet lands under another hash. The wait finds that one only when it is included during
  // the wait itself, so a check that starts later would never end without a look at the pass.
  const hasLanded = () => hasPassPaymentLanded({ deployment, holder, hash, expiryBefore, client }).catch(() => false);
  let receipt = await client.getTransactionReceipt({ hash }).catch(() => undefined);
  if (!receipt) {
    if (await hasLanded()) return undefined;
    try {
      // The receipt is of the transaction that took this one's place when the wallet sped the payment up or cancelled it.
      receipt = await client.waitForTransactionReceipt({ hash });
    } catch (error) {
      if (await hasLanded()) return undefined;
      throw error;
    }
  }
  if (receipt.status !== 'success') throw new PassPurchaseRevertedError(receipt.transactionHash);
  const purchased = findPurchasedLog(receipt, deployment, holder);
  if (!purchased) throw new PassPurchaseCancelledError(receipt.transactionHash);
  getLatestKnownExpiry(client, holder, Number(purchased.args.expiresAt));
  return receipt.transactionHash;
};

/**
 * Buy or renew a pass for `holder`, paid by the browser wallet. Resolves as confirmPassPurchase does; the wallet is asked to switch to the pass's chain first.
 */
export const purchasePass = async ({
  deployment,
  holder,
  planId,
  provider = getInjectedWallet(),
  client = getPassPublicClient(deployment),
  onStep,
  onSent,
}: PurchasePassOptions): Promise<Hex | undefined> => {
  if (!provider) throw new PassWalletMissingError();
  const wallet = createWalletClient({ chain: deployment.chain, transport: custom(provider) });

  onStep?.('connecting');
  const [payer] = await wallet.requestAddresses();
  if ((await wallet.getChainId()) !== deployment.chain.id) {
    try {
      await wallet.switchChain({ id: deployment.chain.id });
    } catch (error) {
      // 4902: the wallet does not know the chain yet. Mainnet is always known.
      if (isUserRejection(error)) throw error;
      await wallet.addChain({ chain: { ...deployment.chain, rpcUrls: { default: { http: deployment.rpcUrls } } } });
      await wallet.switchChain({ id: deployment.chain.id });
    }
  }

  // Quoted again here: the page's quote can be minutes old by the time the buyer pays.
  const [quoteWei, expiresAt] = await Promise.all([
    client.readContract({ address: deployment.address, abi: passAbi, functionName: 'quote', args: [BigInt(planId)] }),
    readPassExpiry(deployment, holder, client),
  ]);
  const expiryBefore = getLatestKnownExpiry(client, holder, expiresAt);
  const purchase = {
    account: payer,
    address: deployment.address,
    abi: passAbi,
    functionName: 'purchase',
    args: [holder, BigInt(planId)],
    value: getPassPaymentWei(quoteWei),
  } as const;
  // A payment the contract is certain to refuse would still cost its gas, so it never reaches the wallet.
  await client.simulateContract(purchase);
  onStep?.('confirming');
  const hash = await wallet.writeContract(purchase);

  onStep?.('mining');
  const payment: PassPayment = { hash, holder, expiryBefore };
  onSent?.(payment);
  return confirmPassPurchase({ deployment, client, ...payment });
};

export const getPassTransactionUrl = (deployment: PassDeployment, hash: Hex): string | undefined => {
  const explorer = deployment.chain.blockExplorers?.default.url;
  return explorer ? `${explorer}/tx/${hash}` : undefined;
};
