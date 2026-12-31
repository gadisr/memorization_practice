import { FEEDBACK_LESSONS, REASONS, requestFeedback, feedbackApiBase, FeedbackError } from '../services/lesson-feedback.js';
import { getAuthToken, subscribeToAuthState, waitForAuthInit } from '../services/auth-service.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('review-filters');
const status = $('review-status'), content = $('review-content'), login = $('review-login');
const summary = $('review-summary'), rows = $('review-rows'), more = $<HTMLButtonElement>('review-more');
const download = $<HTMLButtonElement>('review-export');
let uid: string | null = null, generation = 0, cursor: string | null = null, activeQuery = '', busy = false;
const reasonLabel = (code: string) => REASONS[code as keyof typeof REASONS] || code;
for (const lesson of FEEDBACK_LESSONS) (form.elements.namedItem('lesson') as HTMLSelectElement).add(new Option(lesson.title, lesson.slug));
for (const [code, label] of Object.entries(REASONS)) (form.elements.namedItem('reason') as HTMLSelectElement).add(new Option(label, code));
function query(): string {
  const values = new FormData(form);
  const p = new URLSearchParams();
  values.forEach((v, k) => {
    if (!v || k === 'specific_version') return;
    p.set(k, String(v) + (k.endsWith('_date') ? 'T00:00:00Z' : ''));
  });
  if (values.get('specific_version')) p.set('version', String(values.get('specific_version')));
  return p.toString();
}
function appendRow(host: HTMLElement, values: (string | number)[]) {
  const tr = document.createElement('tr');
  for (const v of values) {
    const td = document.createElement('td'); td.textContent = String(v); tr.append(td);
  }
  host.append(tr);
}
interface Summary { title: string; total: number; rating_count: number; average: number|null; low_rating_share: number|null; comments: number; ratings: number[]; reasons: Record<string,number> }
interface Row {lesson_title:string; version:number; rating:number|null; comment:string|null; reasons:string[]; created_at:string; updated_at:string}
function setBusy(value: boolean) { busy = value; more.disabled = value; download.disabled = value; }
function clear() { summary.replaceChildren(); rows.replaceChildren(); more.hidden = true; content.hidden = true; cursor = null; }
function report(err: unknown) {
  if (err instanceof FeedbackError && [401,403].includes(err.status)) {clear(); status.textContent = 'Reviewer access required.'; login.hidden = false;}
  else status.textContent = 'Could not load feedback. Check your filters and retry.';
}
async function load(append = false) {
  if (!uid || append && (!cursor || busy)) return;
  const g = ++generation; setBusy(true);
  const account = uid;
  if (!append) { activeQuery = query(); cursor = null; more.hidden = true; }
  status.textContent = 'Loading feedback…';
  const q = activeQuery;
  try {
    const parts = new URLSearchParams(q);
    if (append && cursor) parts.set('cursor', cursor);
    const base = '/admin/lesson-feedback';
    const result = await requestFeedback<{rows:Row[];next_cursor:string|null}>(base + '?' + parts, account);
    const totals = append ? null : await requestFeedback<{lessons:Summary[]}>(base + '/summary?' + q, account);
    if (generation !== g || uid !== account) return;
    if (!append) {
      rows.replaceChildren(); summary.replaceChildren();
      for (const s of totals!.lessons) appendRow(summary, [
        s.title,s.total,s.rating_count,s.average?.toFixed(2) ?? '—', s.low_rating_share == null ? '—' : (100*s.low_rating_share).toFixed(0)+'%',
        s.comments,s.ratings.join(' / '), Object.entries(s.reasons).map(([k,v])=>reasonLabel(k)+' ('+v+')').join(', ') || '—']);
    }
    result.rows.forEach(r=>appendRow(rows,[r.lesson_title+' / '+r.version,r.rating ?? '—',r.comment ?? '—',r.reasons.map(reasonLabel).join(', '),new Date(r.created_at).toISOString(),new Date(r.updated_at).toISOString()]));
    cursor = result.next_cursor; more.hidden = !cursor; content.hidden = false; login.hidden = true;
    status.textContent = rows.childElementCount ? 'Showing '+rows.childElementCount+' responses.' : 'No matching responses.';
  } catch(err) { if (generation === g) report(err); }
  finally {if (generation === g) setBusy(false);}
}
form.addEventListener('submit', e=>{e.preventDefault();void load();});
form.addEventListener('reset', ()=>window.setTimeout(()=>void load(),0));
more.addEventListener('click',()=>void load(true));
download.addEventListener('click', async()=>{
  if (!uid || busy) return;
  const g = generation, account = uid;
  try {
    setBusy(true);
    const token=await getAuthToken(account);
    if (!token) throw new FeedbackError(401);
    const res=await fetch(feedbackApiBase()+'/admin/lesson-feedback/export.csv?'+activeQuery,{headers:{Authorization:'Bearer '+token},cache:'no-store'});
    if (!res.ok) throw new FeedbackError(res.status);
    const blob=await res.blob(); if (generation !== g || uid !== account) return;
    const url=URL.createObjectURL(blob), a=document.createElement('a');a.href=url;a.download='lesson-feedback-'+new Date().toISOString().slice(0,10)+'.csv';a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  } catch(err) {if (generation===g) report(err);}
  finally {if (generation===g) setBusy(false);}
});
function authChanged(next: string|null) {
  if (uid === next && generation) return;
  ++generation; uid=next; clear(); setBusy(false);
  login.hidden=!!next;
  if (next) void load(); else status.textContent='Sign in with an authorized reviewer account.';
}
void waitForAuthInit().then(state=>{authChanged(state.user?.uid ?? null);subscribeToAuthState(s=>{if(!s.isLoading) authChanged(s.user?.uid ?? null);});});
