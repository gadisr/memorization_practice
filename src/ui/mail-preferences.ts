/**
 * Optional mail preferences from registration and account settings.
 * Defaults stay off. Practice never requires an account or email.
 */

import { getAuthState } from '../services/auth-service.js';
import {
  getMailPreferences,
  putMailPreferences,
  unsubscribeMailPreferences
} from '../services/api-client.js';
import {
  MAIL_PENDING_PREFS_KEY,
  defaultMailPreferences,
  mailPreferenceCopy,
  mailPreferencesFromApi,
  scopesFromChecks,
  type MailPreferences,
  type MailScopes
} from '../services/mail-preferences.js';
import { observeTimeZone } from '../utils/local-date.js';

function copy() {
  return mailPreferenceCopy();
}

function readChecks(root: ParentNode, prefix: string): MailScopes {
  return scopesFromChecks({
    welcome: root.querySelector<HTMLInputElement>(`#${prefix}-welcome`)?.checked === true,
    reminder: root.querySelector<HTMLInputElement>(`#${prefix}-reminder`)?.checked === true,
    recap: root.querySelector<HTMLInputElement>(`#${prefix}-recap`)?.checked === true
  });
}

function writeChecks(root: ParentNode, prefix: string, prefs: MailPreferences): void {
  const welcome = root.querySelector<HTMLInputElement>(`#${prefix}-welcome`);
  const reminder = root.querySelector<HTMLInputElement>(`#${prefix}-reminder`);
  const recap = root.querySelector<HTMLInputElement>(`#${prefix}-recap`);
  if (welcome) welcome.checked = prefs.welcome && !prefs.unsubscribed;
  if (reminder) reminder.checked = prefs.reminder && !prefs.unsubscribed;
  if (recap) recap.checked = prefs.recap && !prefs.unsubscribed;
}

export function rememberPendingRegistrationPrefs(scopes: MailScopes, source: string): void {
  try {
    localStorage.setItem(MAIL_PENDING_PREFS_KEY, JSON.stringify({ ...scopes, source }));
  } catch {
    // The account still works without mail.
  }
}

async function flushPendingPrefs(): Promise<void> {
  const uid = getAuthState().user?.uid;
  if (!uid) return;
  let pending: (MailScopes & { source?: string }) | null = null;
  try {
    pending = JSON.parse(localStorage.getItem(MAIL_PENDING_PREFS_KEY) || 'null');
  } catch {
    pending = null;
  }
  if (!pending) return;
  try {
    localStorage.removeItem(MAIL_PENDING_PREFS_KEY);
  } catch {
    // Ignore
  }
  if (!pending.welcome && !pending.reminder && !pending.recap) return;
  await putMailPreferences({
    ...scopesFromChecks(pending),
    source: pending.source || 'registration',
    time_zone: observeTimeZone().timeZone
  }, uid);
}

export async function renderSettingsMailPreferences(): Promise<void> {
  const section = document.getElementById('settings-mail-preferences');
  if (!section) return;
  const uid = getAuthState().user?.uid;
  if (!uid) {
    section.classList.add('hidden');
    return;
  }
  section.classList.remove('hidden');
  await flushPendingPrefs();
  let prefs = defaultMailPreferences();
  try {
    prefs = mailPreferencesFromApi(await getMailPreferences(uid));
  } catch {
    prefs = defaultMailPreferences();
  }
  writeChecks(section, 'mail-pref', prefs);
  const status = document.getElementById('settings-mail-status');
  if (status) {
    status.textContent = prefs.unsubscribed
      ? 'You are unsubscribed from optional practice email.'
      : 'Optional practice email stays off until you choose a box and save.';
  }
}

export function bindSettingsMailPreferences(): void {
  document.getElementById('mail-pref-save')?.addEventListener('click', async () => {
    const section = document.getElementById('settings-mail-preferences');
    const uid = getAuthState().user?.uid;
    if (!section || !uid) return;
    const scopes = readChecks(section, 'mail-pref');
    try {
      const saved = mailPreferencesFromApi(await putMailPreferences({
        ...scopes,
        source: 'settings',
        time_zone: observeTimeZone().timeZone
      }, uid));
      writeChecks(section, 'mail-pref', saved);
      const status = document.getElementById('settings-mail-status');
      if (status) status.textContent = 'Mail preferences saved.';
    } catch {
      const status = document.getElementById('settings-mail-status');
      if (status) status.textContent = 'Could not save mail preferences. Practice still works.';
    }
  });
  document.getElementById('mail-pref-unsubscribe')?.addEventListener('click', async () => {
    const uid = getAuthState().user?.uid;
    if (!uid) return;
    try {
      const saved = mailPreferencesFromApi(await unsubscribeMailPreferences(uid));
      const section = document.getElementById('settings-mail-preferences');
      if (section) writeChecks(section, 'mail-pref', saved);
      const status = document.getElementById('settings-mail-status');
      if (status) status.textContent = 'You are unsubscribed from optional practice email.';
    } catch {
      const status = document.getElementById('settings-mail-status');
      if (status) status.textContent = 'Could not unsubscribe just now. Use the link in any message.';
    }
  });
}
