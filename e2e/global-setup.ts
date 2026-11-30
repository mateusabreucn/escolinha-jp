import { request } from '@playwright/test';
import {
  adminEmail,
  adminPassword,
  adminStatePath,
  inviteToken,
  panel,
} from './support/accounts.js';

/**
 * Sets the first admin's password through the invite the seed queued, then logs in once and saves
 * the session. Runs once before every project, so the mobile and desktop runs share one admin and
 * one login: the API allows only ten logins a minute from one address. On a reused database the
 * admin is already active, so the first login simply works.
 */
export default async function globalSetup() {
  const api = await request.newContext({ baseURL: panel, extraHTTPHeaders: { origin: panel } });
  const credentials = { email: adminEmail, password: adminPassword };

  let login = await api.post('/api/auth/login', { data: credentials });
  if (!login.ok()) {
    const token = await inviteToken(adminEmail);
    if (!token) {
      throw new Error(
        `No invite for ${adminEmail}: run the seed with BOOTSTRAP_ADMIN_EMAIL=${adminEmail} first.`,
      );
    }
    const accept = await api.post('/api/auth/invite/accept', {
      data: { token, password: adminPassword },
    });
    if (!accept.ok()) throw new Error(`Accepting the admin invite failed: HTTP ${accept.status()}`);
    login = await api.post('/api/auth/login', { data: credentials });
    if (!login.ok()) throw new Error(`The admin login failed: HTTP ${login.status()}`);
  }
  await api.storageState({ path: adminStatePath });
  await api.dispose();
}
