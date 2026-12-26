/**
 * Public lead capture API. Kept separate from api-client so static pages
 * do not load Firebase.
 */

export interface LeadSubmitPayload {
  email: string;
  consent: boolean;
  experience_level?: string;
  source_page?: string;
  first_utm_source?: string;
  first_utm_medium?: string;
  first_utm_campaign?: string;
  first_landing_path?: string;
  consent_version?: string;
}

export interface LeadSubmitResult {
  ok: boolean;
  email_sent: boolean;
  error?: string;
}

function apiBase(): string {
  if (typeof window === 'undefined') return 'http://localhost:8000/api/v1';
  if ((window as any).API_BASE_URL) return (window as any).API_BASE_URL as string;
  const isProd = window.location.hostname === 'blindfoldcubing.com'
    || window.location.hostname === 'www.blindfoldcubing.com';
  if (isProd) return 'https://blindfoldcubing.com/api/v1';
  return 'http://localhost:8000/api/v1';
}

export async function submitLead(payload: LeadSubmitPayload): Promise<LeadSubmitResult> {
  const response = await fetch(`${apiBase()}/leads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    let detail = 'Could not save your email.';
    try {
      const body = await response.json();
      if (typeof body?.detail === 'string') detail = body.detail;
    } catch {
      // keep default
    }
    return { ok: false, email_sent: false, error: detail };
  }
  const body = await response.json();
  return { ok: true, email_sent: Boolean(body.email_sent) };
}
