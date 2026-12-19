'use client';

import { createContext, useContext } from 'react';

/**
 * The resolved account id, handed down from the app layout.
 *
 * Client components build browser paths (`/api/accounts/<id>/...`), so they
 * need the id the server resolved. They read it from here instead of carrying
 * one of their own, which is how a screen used to end up pinned to the demo
 * account.
 */
const AccountContext = createContext<string>('');

export function AccountProvider({ accountId, children }: { accountId: string; children: React.ReactNode }) {
  return <AccountContext.Provider value={accountId}>{children}</AccountContext.Provider>;
}

export function useAccountId(): string {
  return useContext(AccountContext);
}
