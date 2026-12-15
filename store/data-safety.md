# Google Play — Data safety answers for ActNote 1.0.0

Copy these into **Play Console › App content › Data safety**. They describe what the
app actually does (checked against the code on 15 Dec 2026). If the app changes how
it handles data, update this file and the form together.

## How ActNote handles data, in one paragraph

Tasks, typed notes, streaks and settings are stored only on the phone. There are no
accounts, no analytics and no ads. When AI planning is on, the brain-dump text and unordered focus areas, calendar and time, unfinished tasks and recent planning totals (and the
task list for Smart Trim, and a daily summary of pushed task names, counts, estimated minutes and streak for the Progress
coach line) is sent over HTTPS to the developer's AI server, which forwards it to Groq to
generate the plan and returns the answer. Neither the server nor the developer stores it;
the server logs only the kind of request, its status, the model and how long it took.
Users can switch AI off in Settings, to stop requests to the AI server. The device speech service may use a network under its own terms.

Voice capture is push-to-talk: the user taps the mic, speaks (at most two minutes) and taps
again. Raw dictated drafts are held in memory. Generated plans may include dictated details and are saved locally. With Whisper voice recognition (the default) the clip is sent over HTTPS to the same
server, which forwards it to Groq's Whisper model and returns the text. The audio and the
text are not stored or logged; the server logs only the clip length, the status and how
long it took. Offline, with AI off, or with On-device chosen in Settings, the phone's own
speech service is used and the app sends no audio.

## Form answers

**Does your app collect or share any of the required user data types?** Yes

**Is all of the user data collected by your app encrypted in transit?** Yes (HTTPS only)

**Do you provide a way for users to request that their data is deleted?** Yes
- Data lives on the device; Settings › Delete all data removes it, and so does uninstalling.
- The AI server keeps nothing to delete.

### Data types

| Category › type | Collected | Shared | Processed ephemerally | Required or optional | Purpose |
|---|---|---|---|---|---|
| App activity › Other user-generated content | Yes | No | **Yes** | Optional (AI can be turned off in Settings) | App functionality |
| Audio › Voice or sound recordings | Yes | No | **Yes** | Optional (voice capture is optional; On-device can be chosen in Settings, and AI can be turned off) | App functionality |

Only unordered focus areas from the quiz travel with the brain dump as user-generated content,
processed ephemerally, optional (the questions can be skipped, and AI can be turned off).

The server also uses a random install ID and network address for rate limiting. Confirm identifier and provider retention disclosures against the deployed configuration before Play submission.
- **Audio › Music files, Other audio files** — not collected. Only the voice clips in the table above are sent, and only to be turned into text.
- **Personal info, location, contacts, photos, files, health, financial info** — not collected.
- **Device or other IDs** — not collected. The random install ID sent to the AI server is used only to limit how often one phone can call it, isn't linked to the person, and isn't stored.
- **App info and performance (crash logs, diagnostics)** — not collected by the app. (Play Console's own Android vitals don't count.)

### Why "Shared: No"

Groq processes the text and voice clips as the developer's service provider, to produce the plan and
nothing else. Google's form treats a transfer to a service provider acting on your behalf
as collection, not sharing. If Google's reviewer asks, the in-app consent line (onboarding)
and the privacy policy both name Groq.

## Other App content answers

- **Privacy policy URL:** the value of `VITE_PRIVACY_URL` (the AI server serves it at `/privacy`).
- **Ads:** No.
- **App access:** All functionality is available without special access (no login).
- **Content rating:** Everyone. No user-to-user communication, no user-generated content shared with others, no location sharing, no purchases.
- **Target audience:** 13 and over (keeps the app out of the Families / children's programme).
- **News app / health app / financial features / government app:** No.
- **Permissions declared:**
  - `RECORD_AUDIO` — voice capture of the user's own notes, only between their tap to start and tap to stop.
  - `MODIFY_AUDIO_SETTINGS` — needed by the in-app recorder (normal permission, no prompt).
  - `POST_NOTIFICATIONS` — the night reminder, morning mission and midday nudge the user switches on.
  - No exact alarms (`SCHEDULE_EXACT_ALARM` is removed from the manifest).
