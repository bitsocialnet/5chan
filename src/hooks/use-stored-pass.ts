import { useSyncExternalStore } from 'react';
import {
  parsePassPayment,
  parseStoredPassCode,
  readPassPayment,
  readStoredPassCode,
  readUnpaidPassCode,
  subscribeToPassStorage,
  type PassCode,
  type PassPayment,
} from '../lib/pass-code';
import type { PassDeployment } from '../lib/pass-contract';

/**
 * The Token and PIN this device is authorized with, as they change. A component must not call getStoredPassCode
 * while it renders: the React Compiler keeps the first answer until the account changes.
 */
export const useStoredPassCode = (accountId: string | undefined): PassCode | undefined =>
  parseStoredPassCode(useSyncExternalStore(subscribeToPassStorage, () => readStoredPassCode(accountId)));

/** The Token and PIN made for a first payment that is not confirmed yet. */
export const useUnpaidPassCode = (accountId: string | undefined): PassCode | undefined =>
  parseStoredPassCode(useSyncExternalStore(subscribeToPassStorage, () => readUnpaidPassCode(accountId)));

/** The payment this account has sent and not seen confirmed, which a reload does not lose. */
export const useStoredPassPayment = (deployment: PassDeployment | undefined, accountId: string | undefined): PassPayment | undefined =>
  parsePassPayment(useSyncExternalStore(subscribeToPassStorage, () => readPassPayment(deployment, accountId)));
