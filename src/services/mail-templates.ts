/**
 * The three optional sequence templates. Empty recaps stay empty. Links stay on the allowlist.
 */

import { isSafeMailLink, lessonUrl, speffzSheetUrl, unsubscribeUrl } from './mail-links.js';

export interface RenderedMail {
  subject: string;
  html: string;
  headers: Record<string, string>;
}

function headersFor(token: string): Record<string, string> {
  const url = unsubscribeUrl(token);
  return {
    'List-Unsubscribe': `<${url}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
  };
}

function footer(token: string): string {
  const url = unsubscribeUrl(token);
  return `<p><a href="${url}">Unsubscribe</a></p>`;
}

function assertSafe(html: string): string {
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
  if (hrefs.some(href => !isSafeMailLink(href))) return '';
  return html;
}

export function renderWelcomeMail(input: {
  unsubscribeToken: string;
  nextLesson: number | null;
  importPending: boolean;
}): RenderedMail {
  const lesson = !input.importPending && input.nextLesson ? input.nextLesson : 1;
  const lessonLine = lesson === 1 && (input.importPending || !input.nextLesson)
    ? `<p>Start with <a href="${lessonUrl(1)}">Lesson 1</a> when you are ready.</p>`
    : `<p>Continue with <a href="${lessonUrl(lesson)}">Lesson ${lesson}</a>.</p>`;
  const html = assertSafe(
    `<p>Here is your printable Speffz sheet and a short next step.</p>`
    + `<p><a href="${speffzSheetUrl()}">Print the Speffz sheet</a></p>`
    + lessonLine
    + footer(input.unsubscribeToken)
  );
  return { subject: 'Welcome: Speffz sheet and a next practice step', html, headers: headersFor(input.unsubscribeToken) };
}

export function renderReminderMail(input: {
  unsubscribeToken: string;
  dueStickerCount: number;
  dueLabel: string;
}): RenderedMail {
  const due = input.dueStickerCount > 0 && input.dueLabel
    ? `<p>Due work: ${input.dueLabel}.</p>`
    : `<p>A short practice set is ready when you are ready.</p>`;
  const html = assertSafe(
    `<p>It has been a couple of days since your last graded practice.</p>`
    + due
    + `<p><a href="${lessonUrl(1)}">Open the trainer</a></p>`
    + footer(input.unsubscribeToken)
  );
  return { subject: 'A short practice reminder', html, headers: headersFor(input.unsubscribeToken) };
}

export function renderRecapMail(input: {
  unsubscribeToken: string;
  learningDays: number;
  comparableGain: string | null;
}): RenderedMail {
  if (input.learningDays <= 0) return { subject: '', html: '', headers: headersFor(input.unsubscribeToken) };
  const gain = input.comparableGain
    ? `<p>${input.comparableGain}</p>`
    : '';
  const html = assertSafe(
    `<p>This week you had ${input.learningDays} learning days.</p>`
    + gain
    + footer(input.unsubscribeToken)
  );
  return { subject: 'Your weekly practice recap', html, headers: headersFor(input.unsubscribeToken) };
}
