/**
 * LC-1: email capture for the Speffz sheet and 7-day plan.
 * Confirmation always includes the plan so delivery does not depend on email.
 */

import { submitLead } from '../services/leads-api.js';
import { trackEvent } from '../services/analytics.js';
import { firstTouchEventParams, readGuestAttribution, sanitizePath } from '../services/attribution.js';

export const CONSENT_TEXT =
  'Email me the plan and occasional practice tips. Unsubscribe anytime.';
export const CONSENT_VERSION = 'lc1-v1';
export const SPEFFZ_SHEET_HREF = '/guides/speffz-notation.html';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length <= 254 && EMAIL_PATTERN.test(trimmed);
}

export function sevenDayPlanHtml(): string {
  return `
    <ol class="lead-capture-plan" data-seven-day-plan>
      <li><strong>Day 1.</strong> Read <a href="/intro.html">Lesson 1</a> and print the <a href="${SPEFFZ_SHEET_HREF}">Speffz sheet</a>.</li>
      <li><strong>Day 2.</strong> Learn letters in <a href="/lettering-system.html">Lesson 2</a>, then five edge letters in the <a href="/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5">Edge Notation drill</a>.</li>
      <li><strong>Day 3.</strong> Trace edges in <a href="/guides/tracing-edges.html">Lesson 3</a> and the <a href="/practice/edge-tracing.html">edge tracing practice page</a>.</li>
      <li><strong>Day 4.</strong> Trace corners in <a href="/guides/tracing-corners.html">Lesson 4</a>.</li>
      <li><strong>Day 5.</strong> Build letter-pair pictures in <a href="/guides/improve-visualization-memory.html">Lesson 5</a> and <a href="/practice/letter-pairs.html">letter pair practice</a>.</li>
      <li><strong>Day 6.</strong> Execute edges, corners, and parity in Lessons <a href="/guides/solving-edges.html">6</a>–<a href="/guides/parity.html">8</a> with your eyes open.</li>
      <li><strong>Day 7.</strong> Attempt <a href="/guides/first-blind-solve.html">your first blind solve (Lesson 9)</a>. Keep <a href="/guides/practice-and-troubleshooting.html">Lesson 10</a> nearby for mistakes.</li>
    </ol>
  `;
}

export function confirmationHtml(emailSent: boolean): string {
  const mailLine = emailSent
    ? '<p>We also emailed this plan. Check your inbox (and spam) for the Speffz sheet link.</p>'
    : '<p>Use the plan below now. If email is set up later, you can still unsubscribe anytime from a message we send.</p>';
  return `
    <div class="lead-capture-confirm" data-lead-confirmation>
      <h3>You are on the path to a first blind solve</h3>
      ${mailLine}
      <p><a href="${SPEFFZ_SHEET_HREF}" data-speffz-sheet-link>Printable Speffz sheet</a> (print from that page).</p>
      <h4>7-day path to a first blind solve</h4>
      ${sevenDayPlanHtml()}
    </div>
  `;
}

function attributionFields(): {
  first_utm_source?: string;
  first_utm_medium?: string;
  first_utm_campaign?: string;
  first_landing_path: string;
} {
  const record = readGuestAttribution();
  const first = firstTouchEventParams();
  return {
    first_utm_source: first.first_utm_source ?? record?.utms.utm_source,
    first_utm_medium: record?.utms.utm_medium,
    first_utm_campaign: first.first_utm_campaign ?? record?.utms.utm_campaign,
    first_landing_path: record?.first_landing_path || sanitizePath(window.location.pathname)
  };
}

export function leadFormHtml(placement: string): string {
  const sourcePage = sanitizePath(typeof window !== 'undefined' ? window.location.pathname : '/');
  const attr = typeof window !== 'undefined'
    ? attributionFields()
    : { first_landing_path: '/' };
  return `
    <form class="lead-capture-form" data-lead-form data-placement="${placement}" novalidate>
      <h3>Get the printable Speffz sheet + 7-day path to your first blind solve</h3>
      <p>The plan is shown as soon as you submit, even if email is not set up yet.</p>
      <label>
        <span>Email</span>
        <input type="email" name="email" autocomplete="email" required maxlength="254">
      </label>
      <p class="lead-capture-error" data-error-email hidden></p>
      <label>
        <span>Experience (optional)</span>
        <select name="experience_level">
          <option value="">Choose one</option>
          <option value="beginner">New to blindfold solving</option>
          <option value="some_bld">I have tried a bit of BLD</option>
          <option value="experienced">I already solve blind</option>
        </select>
      </label>
      <input type="hidden" name="source_page" value="${sourcePage}">
      <input type="hidden" name="first_utm_source" value="${attr.first_utm_source ?? ''}">
      <input type="hidden" name="first_utm_medium" value="${attr.first_utm_medium ?? ''}">
      <input type="hidden" name="first_utm_campaign" value="${attr.first_utm_campaign ?? ''}">
      <input type="hidden" name="first_landing_path" value="${attr.first_landing_path}">
      <label class="lead-capture-consent">
        <input type="checkbox" name="consent" value="yes">
        <span>${CONSENT_TEXT}</span>
      </label>
      <p class="lead-capture-error" data-error-consent hidden></p>
      <button type="submit">Send me the plan</button>
    </form>
  `;
}

function showError(form: HTMLFormElement, which: 'email' | 'consent', message: string): void {
  const node = form.querySelector<HTMLElement>(`[data-error-${which}]`);
  if (!node) return;
  node.hidden = false;
  node.textContent = message;
}

function clearErrors(form: HTMLFormElement): void {
  form.querySelectorAll<HTMLElement>('.lead-capture-error').forEach(node => {
    node.hidden = true;
    node.textContent = '';
  });
}

async function handleSubmit(event: Event): Promise<void> {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  clearErrors(form);
  const data = new FormData(form);
  const email = String(data.get('email') || '').trim();
  const consent = form.querySelector<HTMLInputElement>('input[name="consent"]')?.checked === true;
  let hasError = false;
  if (!isValidEmail(email)) {
    showError(form, 'email', 'Enter a valid email address.');
    hasError = true;
  }
  if (!consent) {
    showError(form, 'consent', 'Check the box to receive the plan and occasional practice tips. You can unsubscribe anytime.');
    hasError = true;
  }
  if (hasError) return;

  const placement = form.dataset.placement || 'unknown';
  const sourcePage = String(data.get('source_page') || sanitizePath(window.location.pathname));
  const first = {
    first_utm_source: String(data.get('first_utm_source') || '') || undefined,
    first_utm_medium: String(data.get('first_utm_medium') || '') || undefined,
    first_utm_campaign: String(data.get('first_utm_campaign') || '') || undefined,
    first_landing_path: String(data.get('first_landing_path') || sourcePage)
  };

  let result: { ok: boolean; email_sent: boolean; error?: string };
  try {
    result = await submitLead({
      email,
      consent: true,
      experience_level: String(data.get('experience_level') || '') || undefined,
      source_page: sourcePage,
      consent_version: CONSENT_VERSION,
      ...first
    });
  } catch {
    result = { ok: false, email_sent: false, error: 'network' };
  }

  const host = form.closest('[data-lead-capture]') || form.parentElement;
  if (!host) return;
  host.innerHTML = confirmationHtml(Boolean(result.ok && result.email_sent));

  if (result.ok) {
    trackEvent('lead_submit', {
      placement,
      source_page: sourcePage,
      first_utm_source: first.first_utm_source || '',
      first_utm_campaign: first.first_utm_campaign || ''
    });
  }
}

export function mountLeadCapture(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-lead-capture]').forEach(host => {
    if (host.querySelector('[data-lead-form], [data-lead-confirmation]')) return;
    const placement = host.dataset.placement || 'unknown';
    host.innerHTML = leadFormHtml(placement);
    const form = host.querySelector<HTMLFormElement>('[data-lead-form]');
    form?.addEventListener('submit', event => {
      void handleSubmit(event);
    });
  });
}
