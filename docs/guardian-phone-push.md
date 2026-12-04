# Guardian phone notifications

The PWA uses standard Web Push and the phone's normal notification sound. The user must explicitly enable notifications in Parent Home. iOS requires a Home Screen installation. Sound, lock-screen display and delivery timing remain subject to OS permissions, silent mode and battery/network restrictions.

The new `send-guardian-phone-push` function consumes `guardian_phone_push_queue` once a minute. It replaces neither the retired attendance outbox nor historical events. Only new guardian-audience app notifications are queued, and the worker rechecks active school, student/guardian access and subscription ownership. Preferences control attendance, learning, messages, sound and detail visibility across the guardian's devices. Records saved for today's Algeria date generate absence / not-memorized / not-reviewed notifications. Re-saving the same outcome is deduplicated. An unsent alert whose outcome was corrected is suppressed. A phone notification already shown cannot be retracted by this pipeline.

Server configuration:
- Apply the two `20261204*_guardian_phone_push*.sql` migrations after migration 099.
- Deploy `supabase/functions/send-guardian-phone-push/index.ts`, gateway JWT verification off: the function authenticates a random independent cron secret before any queue claim.
- Set a Vault secret named `guardian_phone_push_url` to the project's HTTPS function URL. The migration generates `guardian_phone_push_cron` inside Vault; never print its value.
- Invoke `run_guardian_phone_push()` as the database owner once. The worker generates a stable VAPID key pair in a table closed to browser roles. The client RPC returns only the public key, avoiding any need to place a private key in Vercel.
- Verify `net._http_response` contains HTTP 200 and scheduled runs succeed. Provider acceptance is not proof of display on a physical phone.

Verification: `guardian-phone-push-worker.test.mjs` covers muted/default notifications and route/text limits. The transaction-only SQL assertions require an active guardian/student fixture and an otherwise empty outbox; all changes roll back. They check enqueue, duplicate claims, privacy masking, mute, category cancellation and browser privilege isolation. The device button tests local display only. Confirm actual end-to-end delivery with an opted-in test guardian phone and a deliberately saved test attendance record.
