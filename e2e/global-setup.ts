import { adminEmail, adminPassword, inviteToken, panel } from './support/accounts.js';

/**
 * Sets the first admin's password through the invite the seed queued. Runs once before every
 * project, so the mobile and desktop runs share one admin. On a reused database the admin is
 * already active: logging in tells us so, and nothing else happens.
 */
export default async function globalSetup() {
  const headers = { 'content-type': 'application/json', origin: panel };
  const login = await fetch(`${panel}/api/auth/login`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  if (login.ok) return;

  const token = await inviteToken(adminEmail);
  if (!token) {
    throw new Error(
      `No invite for ${adminEmail}: run the seed with BOOTSTRAP_ADMIN_EMAIL=${adminEmail} first.`,
    );
  }
  const accept = await fetch(`${panel}/api/auth/invite/accept`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ token, password: adminPassword }),
  });
  if (!accept.ok) throw new Error(`Accepting the admin invite failed: HTTP ${accept.status}`);
}
