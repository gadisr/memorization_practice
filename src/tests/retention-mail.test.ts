// Opt-in mail preferences, scoped consent, safe links and the three optional templates

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CONSENT_VERSION as LEAD_CONSENT_VERSION,
  CONSENT_TEXT as LEAD_CONSENT_TEXT
} from '../ui/lead-capture.js';
import {
  MAIL_CONSENT_VERSION,
  MAIL_PREFERENCE_OFFER_KEY,
  defaultMailPreferences,
  isLeadConsentWidened,
  mailPreferenceCopy,
  scopesFromChecks
} from '../services/mail-preferences.js';
import {
  SAFE_ORIGIN,
  isSafeMailLink,
  unsubscribeUrl,
  speffzSheetUrl,
  lessonUrl
} from '../services/mail-links.js';
import {
  renderWelcomeMail,
  renderReminderMail,
  renderRecapMail
} from '../services/mail-templates.js';
import {
  DAYTIME_END_HOUR,
  DAYTIME_START_HOUR,
  RECAP_HOUR,
  REMINDER_MAX_HOURS,
  REMINDER_MIN_HOURS,
  isLocalDaytime,
  isSundayRecapHour,
  reminderWindowOpen
} from '../services/mail-schedule.js';

function checkDefaultsStayOff(): void {
  const prefs = defaultMailPreferences();
  assert.equal(prefs.welcome, false);
  assert.equal(prefs.reminder, false);
  assert.equal(prefs.recap, false);
  assert.equal(prefs.unsubscribed, false);
  assert.equal(prefs.consentVersion, null);
  assert.equal(MAIL_CONSENT_VERSION, 'mail-v1');
  assert.notEqual(MAIL_CONSENT_VERSION, LEAD_CONSENT_VERSION);
  assert.equal(LEAD_CONSENT_VERSION, 'lc1-v1');
  assert.match(LEAD_CONSENT_TEXT, /plan and occasional practice tips/);
  assert.equal(isLeadConsentWidened(LEAD_CONSENT_VERSION, defaultMailPreferences()), false);
  assert.equal(MAIL_PREFERENCE_OFFER_KEY, 'bld_mail_pref_offer_seen');
}

function checkUncheckedRegistrationChoices(): void {
  const none = scopesFromChecks({ welcome: false, reminder: false, recap: false });
  assert.deepEqual(none, { welcome: false, reminder: false, recap: false });
  const some = scopesFromChecks({ welcome: true, reminder: false, recap: true });
  assert.equal(some.welcome, true);
  assert.equal(some.reminder, false);
  assert.equal(some.recap, true);
  const copy = mailPreferenceCopy();
  assert.match(copy.welcome, /welcome/i);
  assert.match(copy.reminder, /reminder/i);
  assert.match(copy.recap, /recap|Sunday/i);
  assert.match(copy.note, /optional|unchecked|unsubscribe/i);
  assert.doesNotMatch(copy.note, /account includes email|automatically subscribed/i);
}

function checkSafeLinks(): void {
  assert.equal(SAFE_ORIGIN, 'https://blindfoldcubing.com');
  const token = 'abc+def/ghi=';
  const unsub = unsubscribeUrl(token);
  assert.equal(unsub.startsWith(`${SAFE_ORIGIN}/unsubscribe.html?token=`), true);
  assert.equal(unsub.includes(encodeURIComponent(token)), true);
  assert.equal(isSafeMailLink(unsub), true);
  assert.equal(isSafeMailLink(speffzSheetUrl()), true);
  assert.equal(isSafeMailLink(lessonUrl(1)), true);
  assert.equal(isSafeMailLink(lessonUrl(9)), true);
  assert.equal(isSafeMailLink('javascript:alert(1)'), false);
  assert.equal(isSafeMailLink('https://evil.example/phish'), false);
  assert.equal(isSafeMailLink('https://blindfoldcubing.com.evil.test/unsubscribe.html'), false);
  assert.equal(isSafeMailLink('http://blindfoldcubing.com/unsubscribe.html?token=x'), false);
  assert.equal(isSafeMailLink('/unsubscribe.html?token=x'), false);
}

function checkTemplatesStayHonest(): void {
  const token = 'tok_safe_1';
  const welcome = renderWelcomeMail({
    unsubscribeToken: token,
    nextLesson: 3,
    importPending: false
  });
  assert.match(welcome.subject, /welcome|Speffz|practice/i);
  assert.ok(welcome.html.includes(speffzSheetUrl()));
  assert.ok(welcome.html.includes(lessonUrl(3)));
  assert.ok(welcome.html.includes(unsubscribeUrl(token)));
  assert.ok(welcome.headers['List-Unsubscribe']);
  assert.equal(welcome.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

  const pending = renderWelcomeMail({
    unsubscribeToken: token,
    nextLesson: 6,
    importPending: true
  });
  assert.ok(pending.html.includes(speffzSheetUrl()));
  assert.equal(pending.html.includes(lessonUrl(6)), false);
  assert.match(pending.html, /Lesson 1|start with/i);

  const generic = renderWelcomeMail({
    unsubscribeToken: token,
    nextLesson: null,
    importPending: false
  });
  assert.match(generic.html, /Lesson 1|start with/i);

  const reminder = renderReminderMail({
    unsubscribeToken: token,
    dueStickerCount: 2,
    dueLabel: 'two edge stickers'
  });
  assert.match(reminder.html, /two edge stickers/);
  assert.doesNotMatch(reminder.html, /you will solve|guaranteed/i);

  const emptyReminder = renderReminderMail({
    unsubscribeToken: token,
    dueStickerCount: 0,
    dueLabel: 'invented stickers'
  });
  assert.equal(emptyReminder.html.includes('invented stickers'), false);
  assert.match(emptyReminder.html, /short practice|when you are ready/i);

  const recap = renderRecapMail({
    unsubscribeToken: token,
    learningDays: 3,
    comparableGain: 'Edge notation accuracy rose from 70% to 85% on comparable sets.'
  });
  assert.match(recap.html, /3 learning days/);
  assert.match(recap.html, /70%/);

  const emptyRecap = renderRecapMail({
    unsubscribeToken: token,
    learningDays: 0,
    comparableGain: 'You improved a lot'
  });
  assert.equal(emptyRecap.html, '');
  assert.equal(emptyRecap.subject, '');
}

function checkDayBoundaries(): void {
  assert.equal(DAYTIME_START_HOUR, 8);
  assert.equal(DAYTIME_END_HOUR, 20);
  assert.equal(RECAP_HOUR, 18);
  assert.equal(REMINDER_MIN_HOURS, 48);
  assert.equal(REMINDER_MAX_HOURS, 72);
  // 2026-06-14 is a Sunday. 18:00 America/New_York is 22:00 UTC.
  assert.equal(isSundayRecapHour('2026-06-14T22:00:00.000Z', 'America/New_York'), true);
  assert.equal(isSundayRecapHour('2026-06-14T21:00:00.000Z', 'America/New_York'), false);
  assert.equal(isSundayRecapHour('2026-06-13T22:00:00.000Z', 'America/New_York'), false);
  // DST: 2026-03-08 spring forward. Sunday 18:00 New York is 22:00 UTC after the change.
  assert.equal(isSundayRecapHour('2026-03-08T22:00:00.000Z', 'America/New_York'), true);
  assert.equal(isLocalDaytime('2026-06-10T16:00:00.000Z', 'America/New_York'), true);
  assert.equal(isLocalDaytime('2026-06-10T03:00:00.000Z', 'America/New_York'), false);
  assert.equal(reminderWindowOpen(47), false);
  assert.equal(reminderWindowOpen(48), true);
  assert.equal(reminderWindowOpen(72), true);
  assert.equal(reminderWindowOpen(73), false);
}

function checkPageMarkup(): void {
  const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  assert.match(home, /id="settings-mail-preferences"/);
  assert.match(home, /id="mail-pref-welcome"/);
  assert.match(home, /id="mail-pref-reminder"/);
  assert.match(home, /id="mail-pref-recap"/);
  assert.doesNotMatch(home, /id="settings-nav-preferences"/);
  const offerUi = readFileSync(new URL('../../src/ui/mail-preferences.ts', import.meta.url), 'utf8');
  assert.match(offerUi, /mail-preference-offer/);
  const register = readFileSync(new URL('../../src/ui/auth-forms.ts', import.meta.url), 'utf8');
  assert.match(register, /register-mail-welcome/);
  assert.match(register, /register-mail-reminder/);
  assert.match(register, /register-mail-recap/);
  const registerMarkup = register.slice(register.indexOf('register-mail-preferences'), register.indexOf('register-error'));
  assert.doesNotMatch(registerMarkup, /\schecked/);
  const unsub = readFileSync(new URL('../../public/unsubscribe.html', import.meta.url), 'utf8');
  assert.match(unsub, /\/leads\/unsubscribe\?token=/);
  const privacy = readFileSync(new URL('../../public/privacy.html', import.meta.url), 'utf8');
  assert.match(privacy, /occasional practice tips/);
  assert.match(privacy, /mail-v1|optional welcome|practice reminder/i);
  const docs = readFileSync(new URL('../../docs/retention-mail.md', import.meta.url), 'utf8');
  assert.match(docs, /MAIL_SEQUENCE_ENABLED/);
  assert.match(docs, /dry-run/);
  assert.match(docs, /hourly/);
  assert.match(docs, /uncertain|ambiguous/i);
}

function run(): void {
  checkDefaultsStayOff();
  checkUncheckedRegistrationChoices();
  checkSafeLinks();
  checkTemplatesStayHonest();
  checkDayBoundaries();
  checkPageMarkup();
  console.log('retention mail tests passed');
}

run();
