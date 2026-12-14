// Kept apart from pass-contract.ts, which pulls in a wallet library: code that runs on every board (the post form's
// pass line) reads this to know whether there is a pass to look up at all before loading anything.

// Not deployed yet: see docs/LAUNCH.md in bitsocialnet/mintpass. Set this to the Sepolia rehearsal,
// then the mainnet address, as `<chainId>:<address>`.
const DEFAULT_PASS_DEPLOYMENT_ID: string | undefined = undefined;

/** `<chainId>:<address>` of the 5chan Pass contract. `VITE_PASS_DEPLOYMENT` points a dev build at a local or test contract. */
export const PASS_DEPLOYMENT_ID: string | undefined = import.meta.env.VITE_PASS_DEPLOYMENT ?? DEFAULT_PASS_DEPLOYMENT_ID;
