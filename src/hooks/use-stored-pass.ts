import { useSyncExternalStore } from 'react';
import { parseStoredPassCode, readStoredPassCode, readUnpaidPassCode, subscribeToPassStorage, type PassCode } from '../lib/pass-code';

/**
 * The Token and PIN this device is authorized with, as they change. A component must not call getStoredPassCode
 * while it renders: the React Compiler keeps the first answer until the account changes.
 */
export const useStoredPassCode = (accountId: string | undefined): PassCode | undefined =>
  parseStoredPassCode(useSyncExternalStore(subscribeToPassStorage, () => readStoredPassCode(accountId)));

/** The Token and PIN made for a first payment that is not confirmed yet. */
export const useUnpaidPassCode = (accountId: string | undefined): PassCode | undefined =>
  parseStoredPassCode(useSyncExternalStore(subscribeToPassStorage, () => readUnpaidPassCode(accountId)));
