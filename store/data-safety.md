# Google Play — Data safety answers for ActNote 1.0.0

Review these proposed answers against production provider contracts and settings before submitting. [Play Data safety guidance](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en).

## Data transmitted

Optional AI features send user-generated text, unordered focus areas, calendar context, task names and estimates, streaks and completion totals over HTTPS. Whisper sends optional voice clips. The Worker forwards this content to Groq. Our server stores no note text, task content, audio or transcripts. Operational logs include status, model and timing. Review [Groq’s data policy](https://console.groq.com/docs/your-data) and Cloudflare logging before declaring any processing ephemeral.

| Data type | Collected | Purpose | User control |
|---|---|---|---|
| App activity › Other user-generated content | Yes | App functionality and personalisation | Disable AI |
| Audio › Voice or sound recordings | Yes | Speech transcription | Type or use phone speech recognition |
| Device or other IDs | Yes | Rate limiting, security and abuse prevention | Disable online AI features |

The random install ID is persistent per installation and sent with AI and transcription requests. Network addresses also support rate limiting. Include these data flows even when the server keeps no content. Confirm whether any additional disclosure is required for provider logs and operational metadata. Do not mark processing ephemeral without evidence for all processors. Treat service-provider transfers as exempt from sharing only after confirming their contractual role.

Phone speech recognition may contact the device provider. Reports open the user's email app with no task text attached. Evaluate support messages separately. Settings deletes local data. Exported files, Android backups and support mail are separate. No account is required.

## Play Console review

- **Privacy policy URL:** the value of `VITE_PRIVACY_URL` (the AI server serves it at `/privacy`).
- **Ads:** No.
- **App access:** All functionality is available without special access (no login).
- **Content rating** is determined by the IARC questionnaire. No user-to-user communication, no user-generated content shared with others, no location sharing, no purchases.
- **Target audience:** 13 and over (keeps the app out of the Families / children's programme).
- **News app / health app / financial features / government app:** No.
- **Permissions declared:**
  - `RECORD_AUDIO` — voice capture of the user's own notes, only between their tap to start and tap to stop.
  - Verify final merged permissions, including boot, vibration and wake lock for scheduled reminders.
  - `POST_NOTIFICATIONS` — the night reminder, morning mission and midday nudge the user switches on.
  - No exact alarms (`SCHEDULE_EXACT_ALARM` is removed from the manifest).
