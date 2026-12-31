import { trackEvent } from '../services/analytics.js';
import { activeFeedbackAccount, FEEDBACK_LESSONS, Feedback, FeedbackError, feedbackPayload,
  normalizedComment, PROMPTS, RATING_LABELS, REASONS, requestFeedback } from '../services/lesson-feedback.js';

export function mountLessonFeedback(): void {
  const match = FEEDBACK_LESSONS.find(l => l.href === location.pathname);
  const host = document.querySelector('[data-lead-capture][data-placement="lesson_end"]') || document.querySelector('.lesson-nav');
  if (!match || !host || document.getElementById('lesson-feedback')) return;
  const lesson = match;
  const node = document.createElement('section');
  node.id = 'lesson-feedback';
  node.className = 'no-print lesson-feedback';
  node.innerHTML = `
    <h2>How helpful was this lesson?</h2>
    <p class="feedback-privacy">Your rating saves when you select a star. Feedback is private to our team.</p>
    <fieldset><legend class="feedback-sr">Choose a rating</legend>
      <div class="feedback-stars">${RATING_LABELS.map((label, i) => `<label><input type="radio" name="lesson-rating" value="${i+1}" aria-label="${i+1} stars – ${label}"><span aria-hidden="true">☆</span></label>`).join('')}</div>
      <div class="feedback-scale"><span>Not helpful</span><span>Very helpful</span></div>
    </fieldset>
    <p id="feedback-selected" hidden></p>
    <button class="feedback-quiet" type="button" data-action="edit">Leave a comment</button>
    <div data-details hidden>
      <fieldset data-reasons hidden><legend>What was difficult? (optional)</legend>
        <div class="feedback-reasons">${Object.entries(REASONS).map(([code, label]) => `<label><input type="checkbox" value="${code}"> ${label}</label>`).join('')}</div>
      </fieldset>
      <label for="lesson-feedback-comment" data-prompt></label>
      <textarea id="lesson-feedback-comment" rows="3" placeholder="Share a short comment"></textarea>
      <div class="feedback-scale"><small>Please don't include personal information.</small><small data-counter>0/300</small></div>
      <button class="button" type="button" data-action="send">Send feedback</button>
    </div>
    <p role="status" aria-live="polite" data-status></p>
    <button class="feedback-quiet" type="button" data-action="retry" hidden>Retry</button>
    <button class="feedback-quiet" type="button" data-action="remove" hidden>Remove feedback</button>`;
  host.before(node);
  const el = <T extends HTMLElement>(selector: string) => node.querySelector<T>(selector)!;
  const stars = Array.from(node.querySelectorAll<HTMLInputElement>('input[type=radio]'));
  const boxes = Array.from(node.querySelectorAll<HTMLInputElement>('input[type=checkbox]'));
  const textarea = el<HTMLTextAreaElement>('textarea');
  const details = el('[data-details]');
  const reasons = el('[data-reasons]');
  const send = el<HTMLButtonElement>('[data-action=send]');
  const retry = el<HTMLButtonElement>('[data-action=retry]');
  const remove = el<HTMLButtonElement>('[data-action=remove]');
  const edit = el<HTMLButtonElement>('[data-action=edit]');
  const status = el('[data-status]');
  const path = '/lessons/' + lesson.slug + '/feedback';
  const suffix = '?version=' + lesson.version;
  let account = activeFeedbackAccount(), generation = 0, loaded = false, busy = false;
  let saved: Feedback | null = null, desired: number | null = null;
  type Action = 'load' | 'rating' | 'send' | 'remove';
  let pending: Action | null = null;
  let failed: Action | null = null;
  let sessionReady = false;
  let detailsOpen = false;
  const selectedReasons = () => boxes.filter(b => b.checked).map(b => b.value).sort();
  const event = (name: string, value?: Feedback) => trackEvent(name, {
    lesson: lesson.number, lesson_id: lesson.slug, lesson_version: lesson.version,
    ...(value ? { ...(value.rating ? { rating: value.rating } : {}), has_comment: !!value.comment, reason_count: value.reasons.length } : {})
  });
  function render(): void {
    const rating = desired ?? 0;
    stars.forEach((star, i) => {
      star.checked = rating === i + 1;
      star.disabled = !loaded;
      star.nextElementSibling!.textContent = i < rating ? '★' : '☆';
    });
    const selected = el('#feedback-selected');
    selected.hidden = !rating;
    selected.textContent = rating ? RATING_LABELS[rating - 1] : '';
    details.hidden = !detailsOpen;
    reasons.hidden = rating < 1 || rating > 3;
    el('[data-prompt]').textContent = PROMPTS[rating] + ' (optional)';
    const comment = normalizedComment(textarea.value);
    const count = Array.from(textarea.value).length;
    el('[data-counter]').textContent = count + '/300';
    textarea.setAttribute('aria-invalid', String(count > 300));
    const changed = comment !== (saved?.comment ?? null) || JSON.stringify(selectedReasons()) !== JSON.stringify(saved?.reasons ?? []);
    send.disabled = !loaded || busy || count > 300 || !changed || (!desired && !comment);
    edit.disabled = !loaded;
    edit.hidden = detailsOpen;
    edit.textContent = saved?.comment || saved?.reasons.length ? 'Edit feedback' : 'Leave a comment';
    retry.hidden = failed === null || busy;
    remove.hidden = !saved || busy;
  }
  function resetDraft(): void {
    desired = saved?.rating ?? null;
    textarea.value = saved?.comment ?? '';
    boxes.forEach(box => box.checked = saved?.reasons.includes(box.value) ?? false);
  }
  function contextValid(g: number): boolean {
    if (activeFeedbackAccount() !== account) { resetIdentity(); return false; }
    return generation === g;
  }
  function resetIdentity(): void {
    ++generation; account = activeFeedbackAccount(); loaded = false; busy = false; saved = null;
    pending = null; failed = null; detailsOpen = false; sessionReady = false; resetDraft();
    status.textContent = 'Loading feedback…'; render(); void load();
  }
  function errorText(err: unknown): string {
    if (err instanceof FeedbackError) {
      if (err.status === 401) return 'Your sign-in changed. Refresh and try again.';
      if (err.status === 409) return 'Feedback or the lesson changed. Reload and review before saving.';
      if (err.status === 428) { sessionReady = false; return 'Enable cookies to save feedback, then retry.'; }
      if (err.status === 429) return 'Too many requests. Try again later.';
      if (err.status === 422) return 'Check your feedback and try again.';
    }
    return navigator.onLine ? 'Could not save feedback. Please retry.' : 'You are offline. Retry when connected.';
  }
  async function load(): Promise<void> {
    const g = generation; busy = true; render();
    try {
      const result = await requestFeedback<{response: Feedback | null}>(path + '/me' + suffix, account);
      if (!contextValid(g)) return;
      saved = result.response; loaded = true; resetDraft(); failed = null;
      status.textContent = saved ? 'Your feedback is saved.' : '';
    } catch (err) {
      if (!contextValid(g)) return;
      failed = 'load'; status.textContent = 'Could not load feedback. ' + errorText(err);
    } finally { if (g === generation) { busy = false; render(); } }
  }
  async function ensureSession(): Promise<void> {
    if (!account && !sessionReady) {
      await requestFeedback('/lessons/feedback/guest-session', null, {method:'POST'});
      sessionReady = true;
    }
  }
  async function flush(): Promise<void> {
    if (busy || !pending || !loaded) return;
    const action = pending; pending = null; failed = null; busy = true;
    const g = generation, old = saved;
    const rating = desired, comment = action === 'send' ? normalizedComment(textarea.value) : saved?.comment ?? null;
    const checked = action === 'send' ? selectedReasons() : saved?.reasons ?? [];
    status.textContent = 'Saving…'; render();
    try {
      if (action === 'remove') {
        await requestFeedback(path + suffix, account, {method:'DELETE', headers:{'If-Match': String(saved?.revision)}});
        if (!contextValid(g)) return;
        saved = null; resetDraft(); detailsOpen = false; status.textContent = 'Feedback removed.';
      } else {
        await ensureSession();
        if (!contextValid(g)) return;
        const payload = feedbackPayload(saved, lesson.version, rating, comment, checked);
        const result = await requestFeedback<{response:Feedback;changed:boolean}>(path, account,
          {method:'PUT',body:JSON.stringify(payload)});
        if (!contextValid(g)) return;
        saved = result.response;
        if (result.changed) {
          if (old?.rating !== saved.rating && saved.rating) event(old?.rating ? 'lesson_rating_updated' : 'lesson_rating_submitted', saved);
          if (action === 'send') event('lesson_feedback_submitted', saved);
        }
        if (action === 'send' && desired === rating && normalizedComment(textarea.value) === comment &&
            JSON.stringify(selectedReasons()) === JSON.stringify(checked)) {
          detailsOpen = false;
          status.textContent = 'Thanks for helping us improve this lesson!';
        } else status.textContent = old?.reasons.length && !saved.reasons.length && rating && rating > 3
          ? 'Rating saved. Previous reasons cleared.' : 'Rating saved.';
      }
    } catch (err) {
      if (!contextValid(g)) return;
      failed = pending ?? action; pending = null;
      status.textContent = (action === 'send' && saved?.rating ? 'Rating saved. Your comment was not confirmed. ' : '') + errorText(err);
    } finally {
      if (g === generation) { busy = false; render(); if (pending) void flush(); }
    }
  }
  stars.forEach(star => star.addEventListener('change', () => {
    if (activeFeedbackAccount() !== account) { resetIdentity(); return; }
    desired = Number(star.value); detailsOpen = true;
    if (desired > 3) boxes.forEach(box => box.checked = false);
    pending = 'rating'; render(); void flush();
  }));
  boxes.forEach(box => box.addEventListener('change', render));
  textarea.addEventListener('input', render);
  edit.addEventListener('click', () => { detailsOpen = true; render(); });
  send.addEventListener('click', () => { pending = 'send'; void flush(); });
  remove.addEventListener('click', () => {
    if (window.confirm('Remove your feedback for this lesson?')) { pending = 'remove'; void flush(); }
  });
  async function retryWrite(): Promise<void> {
    if (!failed || busy) return;
    if (failed === 'load') { void load(); return; }
    const action = failed, g = generation, oldRevision = saved?.revision ?? 0;
    busy = true; status.textContent = 'Checking saved feedback…'; render();
    try {
      const current = await requestFeedback<{response:Feedback|null}>(path + '/me' + suffix, account);
      if (!contextValid(g)) return;
      if (action === 'remove' && !current.response) {
        saved = null; resetDraft(); detailsOpen = false; failed = null;
        status.textContent = 'Feedback removed.';
      } else {
        const expected = feedbackPayload(saved, lesson.version, desired,
          action === 'send' ? normalizedComment(textarea.value) : saved?.comment ?? null,
          action === 'send' ? selectedReasons() : saved?.reasons ?? []);
        const result = current.response;
        const matches = action !== 'remove' && result && result.rating === expected.rating &&
          result.comment === expected.comment && JSON.stringify(result.reasons) === JSON.stringify(expected.reasons);
        saved = result;
        if (matches) {
          failed = null;
          status.textContent = action === 'send' ? 'Thanks for helping us improve this lesson!' : 'Rating saved.';
          if (action === 'send') detailsOpen = false;
        } else if ((result?.revision ?? 0) !== oldRevision) {
          // Leave the draft intact. A second intentional retry is required to replace newer feedback.
          status.textContent = 'Your saved feedback changed. Saved rating: ' + (result?.rating ?? 'none') +
            '. Review your draft, then select Retry to replace it.';
        } else {
          pending = action; failed = null;
        }
      }
    } catch (err) { if (contextValid(g)) status.textContent = errorText(err); }
    finally { if (g === generation) { busy = false; render(); if (pending) void flush(); } }
  }
  retry.addEventListener('click', () => { void retryWrite(); });
  window.addEventListener('storage', () => { if (activeFeedbackAccount() !== account) resetIdentity(); });
  window.addEventListener('pageshow', () => { if (activeFeedbackAccount() !== account) resetIdentity(); });
  if (typeof IntersectionObserver !== 'undefined') {
    let timer: number | undefined;
    const observer = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) timer = window.setTimeout(() => {event('lesson_feedback_view'); observer.disconnect();}, 1000);
      else window.clearTimeout(timer);
    }, {threshold:0.5});
    observer.observe(node.querySelector('h2')!);
  }
  status.textContent = 'Loading feedback…'; render(); void load();
}
