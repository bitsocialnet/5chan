// Kept apart from pass-contract.ts, which pulls in a wallet library: code that runs on every board (the post form's
// pass line) reads this to know whether there is a pass to look up at all before loading anything.

// The 5chan Pass on Ethereum mainnet, as `<chainId>:<address>`. The zero address is a placeholder until the contract is
// deployed: the address goes here from deployments/5chan-pass-mainnet.json in bitsocialnet/mintpass, and
// __tests__/pass-deployment-id.test.ts fails until then.
export const DEFAULT_PASS_DEPLOYMENT_ID = '1:0x0000000000000000000000000000000000000000';

/** `<chainId>:<address>` of the 5chan Pass contract. `VITE_PASS_DEPLOYMENT` points a dev build at a local or test contract. */
export const PASS_DEPLOYMENT_ID: string | undefined = import.meta.env.VITE_PASS_DEPLOYMENT ?? DEFAULT_PASS_DEPLOYMENT_ID;

/** The Safe the mainnet contract forwards every payment to; Bitsocial's core developers control it. */
export const PASS_PAYOUT_ADDRESS = '0x442A54b2AFEe1db441Df5aA825059d663c96AA6E';
