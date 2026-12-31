// Kept apart from pass-contract.ts, which pulls in a wallet library: code that runs on every board (the post form's
// pass line) reads this to know whether there is a pass to look up at all before loading anything.

// The 5chan Pass on Ethereum mainnet, as `<chainId>:<address>`. The address is the one in
// deployments/5chan-pass-mainnet.json in bitsocialnet/mintpass.
export const DEFAULT_PASS_DEPLOYMENT_ID = '1:0x4BA3284235410C21cb61132f60d3c1d617355eeF';

/** `<chainId>:<address>` of the 5chan Pass contract. `VITE_PASS_DEPLOYMENT` points a dev build at a local or test contract. */
export const PASS_DEPLOYMENT_ID: string | undefined = import.meta.env.VITE_PASS_DEPLOYMENT ?? DEFAULT_PASS_DEPLOYMENT_ID;

/** The Safe the mainnet contract forwards every payment to; Bitsocial's core developers control it. */
export const PASS_PAYOUT_ADDRESS = '0x442A54b2AFEe1db441Df5aA825059d663c96AA6E';
