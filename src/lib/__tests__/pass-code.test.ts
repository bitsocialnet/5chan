import { privateKeyToAccount } from 'viem/accounts';
import { beforeEach, describe, expect, it } from 'vitest';
import { getAccountVoteSigner } from '../directory-vote-signer';
import { generatePassCode, getPassCodePrivateKey, getStoredPassCode, parsePassCode, removeStoredPassCode, storePassCode } from '../pass-code';

const PASS_CODE = { token: '0123456789ABCDEFGHJK', pin: '482913' };
// 31 zero bytes then 0x01: the secp256k1 private key `1`.
const account = { id: 'device', signer: { privateKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=' } };

describe('pass code', () => {
  beforeEach(() => localStorage.clear());

  it('generates a 20-character Token without look-alike letters and a 6-digit PIN, different each time', () => {
    const first = generatePassCode();
    expect(first.token).toMatch(/^[0-9A-HJKMNP-TV-Z]{20}$/);
    expect(first.pin).toMatch(/^[0-9]{6}$/);
    expect(parsePassCode(first.token, first.pin)).toEqual(first);
    expect(generatePassCode().token).not.toBe(first.token);
  });

  it('reads a Token typed in lower case with spaces or dashes, and refuses anything else', () => {
    expect(parsePassCode(' 0123-4567 89ab-cdef-ghjk ', '482 913')).toEqual(PASS_CODE);
    expect(parsePassCode('0123456789ABCDEFGHJ', '482913')).toBeUndefined();
    // U is not in the alphabet and stands for no character of it.
    expect(parsePassCode('0123456789ABCDEFGHJU', '482913')).toBeUndefined();
    expect(parsePassCode(PASS_CODE.token, '48291')).toBeUndefined();
    expect(parsePassCode(PASS_CODE.token, '48291a')).toBeUndefined();
  });

  // The alphabet leaves out I, L and O because they look like 1 and 0, so a Token copied by hand can come back with
  // them. The test above used to expect such a Token to be refused. That expectation was wrong: it kept a buyer
  // out of a pass they had paid for.
  it('reads the look-alike letters of a hand-copied Token as the digits they stand for', () => {
    expect(parsePassCode('O123456789ABCDEFGHJK', '482913')).toEqual(PASS_CODE);
    expect(parsePassCode('0I23456789ABCDEFGHJK', '482913')).toEqual(PASS_CODE);
    expect(parsePassCode('0L23456789ABCDEFGHJK', '482913')).toEqual(PASS_CODE);
    expect(parsePassCode('ol23-4567 89ab-cdef-ghjk', '482913')).toEqual(PASS_CODE);
    expect(parsePassCode('oi23456789abcdefghjk', '482913')).toEqual(PASS_CODE);
  });

  // Every pass sold is held by the wallet of this derivation: a change here orphans them all.
  it('derives the same wallet from the same Token and PIN, forever', () => {
    expect(getPassCodePrivateKey(PASS_CODE)).toBe(getPassCodePrivateKey({ ...PASS_CODE }));
    expect(privateKeyToAccount(getPassCodePrivateKey(PASS_CODE)).address).toBe('0xB352221b330316c35618eD390d9EaA76c31FCc21');
    expect(getPassCodePrivateKey({ ...PASS_CODE, pin: '482914' })).not.toBe(getPassCodePrivateKey(PASS_CODE));
  });

  it('keeps a Token and PIN per account', () => {
    expect(getStoredPassCode('device')).toBeUndefined();
    storePassCode('device', PASS_CODE);
    expect(getStoredPassCode('device')).toEqual(PASS_CODE);
    expect(getStoredPassCode('other')).toBeUndefined();
    expect(getStoredPassCode(undefined)).toBeUndefined();
    removeStoredPassCode('device');
    expect(getStoredPassCode('device')).toBeUndefined();
  });

  // Rewritten for the rebase onto master, where this test was wrong in two ways. It expected the raw-key address
  // (0x7E5F...) for the built-in wallet, which bitsocial-react-hooks 0.8.0 keeps only for a migrated legacy
  // account: an account without a wallet generation, like this one, gets the derived wallet
  // (directory-vote-signer.test.ts covers both). And it read the built-in signer through an export the merged
  // signer no longer has. The built-in wallet is now checked the way the app reaches it, through
  // getAccountVoteSigner, before the Token and PIN are stored and after they are removed.
  it('votes with the wallet of the stored Token and PIN, and with the built-in wallet without one', () => {
    const builtIn = getAccountVoteSigner(account)!;
    expect(builtIn.address).toBe('0xdBfdca8C361C5C77B654feb98faa3F52Ec6732Ac');

    storePassCode('device', PASS_CODE);
    const passSigner = getAccountVoteSigner(account)!;
    expect(passSigner.address).toBe(privateKeyToAccount(getPassCodePrivateKey(PASS_CODE)).address);
    // Stable across renders, and the built-in wallet is still what a logout goes back to.
    expect(getAccountVoteSigner(account)).toBe(passSigner);
    removeStoredPassCode('device');
    expect(getAccountVoteSigner(account)).toBe(builtIn);
  });
});
