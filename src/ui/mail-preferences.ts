/**
 * Unchecked mail preferences after sign-in and in account settings.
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
  MAIL_PREFERENCE_OFFER_KEY,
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

function offerSeen(): boolean {
  try {
    return localStorage.getItem(MAIL_PREFERENCE_OFFER_KEY) === '1';
  } catch {
    return false;
  }
}

function markOfferSeen(): void {
  try {
    localStorage.setItem(MAIL_PREFERENCE_OFFER_KEY, '1');
  } catch {
    // Ignore
  }
}

export async function mountMailPreferenceOffer(): Promise<void> {
  document.getElementById('mail-preference-offer')?.remove();
  if (!getAuthState().isAuthenticated || offerSeen()) return;
  const host = document.querySelector('#home-dashboard-screen .mx-auto')
    || document.getElementById('setup-screen')
    || document.body;
  const section = document.createElement('section');
  section.id = 'mail-preference-offer';
  section.className = 'mx-auto mb-4 max-w-2xl rounded-xl border border-white/10 bg-[#161d2b] p-4 text-left';
  const text = copy();
  section.innerHTML = `
    <h2 class="text-lg font-bold text-white">Optional practice email</h2>
    <p class="mt-2 text-sm text-white/70">${text.note}</p>
    <label class="mt-3 flex items-start gap-2 text-sm text-white"><input type="checkbox" id="offer-mail-welcome"> ${text.welcome}</label>
    <label class="mt-2 flex items-start gap-2 text-sm text-white"><input type="checkbox" id="offer-mail-reminder"> ${text.reminder}</label>
    <label class="mt-2 flex items-start gap-2 text-sm text-white"><input type="checkbox" id="offer-mail-recap"> ${text.recap}</label>
    <div class="mt-3 flex gap-3">
      <button type="button" id="mail-preference-offer-save" class="rounded-lg bg-primary px-3 py-2 text-sm text-white">Save choices</button>
      <button type="button" id="mail-preference-offer-dismiss" class="text-sm text-white underline">Not now</button>
    </div>
  `;
  host.prepend(section);
  section.querySelector('#mail-preference-offer-dismiss')?.addEventListener('click', () => {
    markOfferSeen();
    section.remove();
  });
  section.querySelector('#mail-preference-offer-save')?.addEventListener('click', async () => {
    const uid = getAuthState().user?.uid;
    const scopes = readChecks(section, 'offer-mail');
    markOfferSeen();
    if (uid && (scopes.welcome || scopes.reminder || scopes.recap)) {
      try {
        await putMailPreferences({ ...scopes, source: 'google', time_zone: observeTimeZone().timeZone }, uid);
      } catch {
        // Settings can retry later.
      }
    }
    section.remove();
  });
}
