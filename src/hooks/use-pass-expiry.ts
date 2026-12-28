import { useEffect, useState } from 'react';
import { isAddress } from 'viem';
import { readPassExpiry, type PassDeployment } from '../lib/pass-contract';

export type PassExpiry =
  /** No deployment or no address to ask about, or the read failed: nothing to say. */
  { status: 'unknown' } | { status: 'loading' } | { status: 'none' } | { status: 'valid' | 'expired'; expiresAt: number };

/** Whether `address` holds a 5chan Pass, read from the pass contract once per address, and again when `reloadCount` changes. */
export const usePassExpiry = (deployment: PassDeployment | undefined, address: string | undefined, reloadCount: number): PassExpiry => {
  const [loaded, setLoaded] = useState<{ address: string; expiresAt?: number; failed?: boolean }>();

  // Contract state is outside the Bitsocial protocol, so no bitsocial-react-hooks hook supplies it.
  useEffect(() => {
    if (!deployment || !address || !isAddress(address)) return;
    let cancelled = false;
    readPassExpiry(deployment, address).then(
      (expiresAt) => !cancelled && setLoaded({ address, expiresAt }),
      (error) => {
        console.warn('Failed to read the 5chan Pass of', address, error);
        if (!cancelled) setLoaded({ address, failed: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [deployment, address, reloadCount]);

  if (!deployment || !address || !isAddress(address)) return { status: 'unknown' };
  if (loaded?.address !== address) return { status: 'loading' };
  if (loaded.failed) return { status: 'unknown' };
  if (loaded.expiresAt === undefined) return { status: 'none' };
  return { status: loaded.expiresAt > Math.floor(Date.now() / 1000) ? 'valid' : 'expired', expiresAt: loaded.expiresAt };
};
