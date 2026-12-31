# Optional practice mail

The three sequence messages stay **off** unless someone later sets `MAIL_SEQUENCE_ENABLED=true`. This campaign does not send mail, install a timer, or load provider credentials. Dry-run uses synthetic recipients and a fake provider.

Lead capture (`lc1-v1`, “plan and occasional practice tips”) is a separate record. An account, a login, a guest import or an address change never grants sequence permission and never reverses an unsubscribe. Old lead tokens still work on `/unsubscribe.html`. Creating a lead still triggers the existing one-off Speffz welcome when a provider is configured.

## Preferences

One row in `mail_subscriptions` is the subscription and suppression record for a normalized address. Scopes are `welcome`, `reminder` and `recap`. Each opt-in stores `mail-v1`, the time and the source (`registration`, `settings`, `google` or `offer`). Checkboxes start unchecked at registration and in Settings until the learner opts in. Signing in does not show an email prompt on the homepage.

Personalized reminder and recap mail also require a verified address that currently belongs to exactly one account. An unverified address, a changed address or an ambiguous shared address withholds personal content. Welcome mail, when opted in, stays generic in those cases except that an unverified or unmatched address is not sent sequence mail at all.

## Enablement

Leave `MAIL_SEQUENCE_ENABLED` unset or `false` in every environment until a separate release decision. Provider keys (`RESEND_API_KEY`, `BREVO_API_KEY`) still power only the existing one-off lead welcome. Turning a key on does not start the sequence.

A later operator can enable the flag, keep a fake or real provider behind the mailer interface, and run the hourly job below. Until then, preference APIs and unsubscribe links still work.

## Disablement

Set `MAIL_SEQUENCE_ENABLED=false` or unset it. The hourly runner must no-op. Preference rows and delivery logs stay. Learners can still unsubscribe. Coaching, drills and lead fulfillment keep working.

## Dry run

From `backend/`:

```sh
python -m scripts.retention_mail --dry-run --as-of 2026-06-14T22:00:00Z --synthetic
```

The command prints JSON for three synthetic `example.test` recipients. It refuses to read real addresses. `--dry-run` never calls Resend or Brevo and does not need a database.

## Delivery log and ambiguous results

Each send takes an atomic claim unique on subscription, message kind and eligibility window. Status values are `pending`, `sent`, `failed`, `uncertain` and `cancelled`. Preferences are read again after the claim and immediately before the provider call.

A timeout or other unknown provider result is stored as `uncertain`. Do not retry that row and do not treat the log as proof of exactly-once delivery. Reconcile first: if the provider later shows the message was accepted, mark `sent`; if it shows a rejection or no accept, mark `failed`. Only a `failed` row may be claimed again for the same window, and only after that reconciliation. Provider idempotency keys are sent when the adapter supports them; they do not replace the claim.

## Proposed hourly schedule

No job is installed. A later hourly timer could:

1. Exit immediately when `MAIL_SEQUENCE_ENABLED` is not true.
2. Load addresses with at least one scope on and no unsubscribe.
3. Evaluate local daytime (08:00–20:00), the 48–72 hour reminder window, and Sunday 18:00 recap in the stored IANA zone.
4. Apply the rolling cap of two sequence messages in seven days, priority welcome, then recap, then reminder.
5. Claim, recheck, then hand at most one message per address to the mailer.
6. Record `uncertain` on ambiguous errors and stop.

The timer should use injected UTC time, skip addresses inactive for 30 days, and never run against production from this repository’s campaign checkout.
