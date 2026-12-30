/**
 * Scoped mail preferences. Defaults stay off. Lead consent (lc1-v1) is a different record.
 */

export const MAIL_CONSENT_VERSION = 'mail-v1';
export const MAIL_PREFERENCE_OFFER_KEY = 'bld_mail_pref_offer_seen';
export const MAIL_PENDING_PREFS_KEY = 'bld_mail_pending_prefs';

export interface MailScopes {
  welcome: boolean;
  reminder: boolean;
  recap: boolean;
}

export interface MailPreferences extends MailScopes {
  unsubscribed: boolean;
  consentVersion: string | null;
  consentSource: string | null;
  consentAt: string | null;
  email: string | null;
}

export function defaultMailPreferences(): MailPreferences {
  return {
    welcome: false,
    reminder: false,
    recap: false,
    unsubscribed: false,
    consentVersion: null,
    consentSource: null,
    consentAt: null,
    email: null
  };
}

export function scopesFromChecks(checks: MailScopes): MailScopes {
  return {
    welcome: checks.welcome === true,
    reminder: checks.reminder === true,
    recap: checks.recap === true
  };
}

export function isLeadConsentWidened(leadVersion: string | null, prefs: MailPreferences): boolean {
  if (leadVersion !== 'lc1-v1') return false;
  return prefs.welcome || prefs.reminder || prefs.recap;
}

export function mailPreferenceCopy(): { welcome: string; reminder: string; recap: string; note: string } {
  return {
    welcome: 'Send a welcome email with the Speffz sheet and a safe next lesson.',
    reminder: 'Send a practice reminder after a quiet couple of days.',
    recap: 'Send a Sunday recap of learning days.',
    note: 'Optional and unchecked. Creating an account does not subscribe you. Unsubscribe anytime.'
  };
}

export function mailPreferencesFromApi(body: Record<string, unknown> | null): MailPreferences {
  const defaults = defaultMailPreferences();
  if (!body) return defaults;
  return {
    welcome: body.welcome === true,
    reminder: body.reminder === true,
    recap: body.recap === true,
    unsubscribed: body.unsubscribed === true,
    consentVersion: typeof body.consent_version === 'string' ? body.consent_version : null,
    consentSource: typeof body.consent_source === 'string' ? body.consent_source : null,
    consentAt: typeof body.consent_at === 'string' ? body.consent_at : null,
    email: typeof body.email === 'string' ? body.email : null
  };
}
