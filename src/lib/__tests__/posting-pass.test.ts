import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authorizePaidPass, readPostingPass } from '../posting-pass';

const BUILT_IN_ADDRESS = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
const LOGIN_ADDRESS = '0x5050A4F4b3f9338C3472dcC01A87C76A144b3c9c';

const hookMocks = vi.hoisted(() => ({
  getAccountEthWallet: vi.fn(),
  isAccountEthWallet: vi.fn(),
  setAccount: vi.fn(),
  validateEthWallet: vi.fn(),
}));
vi.mock('@bitsocial/bitsocial-react-hooks', () => hookMocks);
const contractMocks = vi.hoisted(() => ({ PASS_DEPLOYMENT: { address: '0xpass' }, readPassExpiry: vi.fn() }));
vi.mock('../pass-contract', () => contractMocks);
const accountsState = vi.hoisted(() => ({ accounts: {} as Record<string, unknown> }));
vi.mock('../bitsocial-internals/stores', () => ({ accountsStore: { getState: () => accountsState } }));

const accountWithWallet = (address: string) => ({ id: 'device', signer: { privateKey: 'key' }, author: { wallets: { eth: { address } } } });

describe('readPostingPass', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Whether author.wallets.eth is the account's own wallet is bitsocial-react-hooks' answer, and it is asynchronous.
    hookMocks.isAccountEthWallet.mockImplementation(async (account) => account.author.wallets.eth.address === BUILT_IN_ADDRESS);
    contractMocks.readPassExpiry.mockResolvedValue(Math.floor(Date.now() / 1000) + 3600);
  });

  it("does not call the account's own wallet a login, so its pass offers no logout", async () => {
    expect(await readPostingPass(accountWithWallet(BUILT_IN_ADDRESS))).toEqual({ isValid: true, isLoginWallet: false });
  });

  it('calls a wallet that a login put on the account a login wallet', async () => {
    expect(await readPostingPass(accountWithWallet(LOGIN_ADDRESS))).toEqual({ isValid: true, isLoginWallet: true });
  });

  it('reports no valid pass for a wallet that was never issued one or whose pass expired', async () => {
    contractMocks.readPassExpiry.mockResolvedValue(undefined);
    expect((await readPostingPass(accountWithWallet('0x00000000000000000000000000000000000000A1'))).isValid).toBe(false);
    contractMocks.readPassExpiry.mockResolvedValue(Math.floor(Date.now() / 1000) - 1);
    expect((await readPostingPass(accountWithWallet('0x00000000000000000000000000000000000000A2'))).isValid).toBe(false);
  });

  it('finds an expired pass valid as soon as its renewal is paid', async () => {
    const holder = '0x00000000000000000000000000000000000000A3';
    accountsState.accounts.device = accountWithWallet(holder);
    contractMocks.readPassExpiry.mockResolvedValueOnce(Math.floor(Date.now() / 1000) - 1);
    expect((await readPostingPass(accountsState.accounts.device)).isValid).toBe(false);

    await authorizePaidPass('device', holder);
    expect((await readPostingPass(accountsState.accounts.device)).isValid).toBe(true);
  });
});
