# Publishing ActNote on Google Play

Before submission, review the Worker and privacy changes, deploy them separately when authorised, then run `npm run test:live` against production. Require 20 genuine AI passes. Verify the public privacy page matches the release, confirm provider retention, and test the APK on a phone. Build a fresh signed bundle only after approval. Verify versionCode against every previous upload.

## What's ready

| Item | Where |
|---|---|
| Signed release bundle | `android/app/build/outputs/bundle/release/app-release.aab` (build it again with `npm run release`) |
| App icon 512 × 512 | `store/icon-512.png` |
| Feature graphic 1024 × 500 | `store/feature-graphic.png` |
| 6 phone screenshots 1080 × 2160 | `store/screenshots/` |
| Name, descriptions, release notes, category | `store/listing.md` |
| Data safety, content rating, audience answers | `store/data-safety.md` |
| Privacy policy URL | https://actnote-ai.actnote.workers.dev/privacy |
| Contact email | actnote.ai@gmail.com |
| AI server | https://actnote-ai.actnote.workers.dev (see `server/README.md`) |

## Keep these safe (you can't publish updates without them)

- `android/actnote-upload.jks` and `android/keystore.properties`: keep encrypted backups with restricted access. The properties file contains credentials.
- The upload key password: in your password manager.
- Upload key SHA-256 (printed by `npm run release`): `CD:34:A6:52:A7:D8:F5:56:EA:A9:3D:CB:81:80:AE:01:81:C7:B0:86:D6:86:91:96:C5:83:15:FF:E2:74:93:16`

## 1. Developer account (once)

1. Go to <https://play.google.com/console>, sign in with the Google account that should own ActNote, pay the one-time US$25 and finish identity verification (can take a few days).
2. New **personal** accounts must run a **closed test with at least 12 testers for 14 days** before they can publish to production.

## 2. Create the app

**Create app** → App name `ActNote` → Default language English → App → Free → accept the declarations.

## 3. App content (left menu: Policy › App content)

Answer each section from `store/data-safety.md`:
- Privacy policy → `https://actnote-ai.actnote.workers.dev/privacy`
- Ads → No
- App access → All functionality available without special access
- Content rating → fill the questionnaire (no violence, no user-to-user chat, no purchases) → use the assigned IARC rating
- Target audience → 13 and over
- Data safety → exactly as in `store/data-safety.md`
- Government / financial / health / news → No

## 4. Store listing

**Grow users › Store presence › Main store listing**: paste the texts from `store/listing.md`, upload the icon, feature graphic and the six screenshots in order (01 → 06). Category Productivity, contact email actnote.ai@gmail.com.

## 5. Closed test (required first for new personal accounts)

1. **Test and release › Testing › Closed testing → Create track** (or use "Alpha").
2. Add testers: an email list of 12+ people (friends, classmates). Each one must accept the opt-in link Play gives you and keep the app installed.
3. **Create new release** → Play App Signing: accept "Use Google-generated key" (recommended) → upload `app-release.aab` → release notes from `store/listing.md` → Review → **Start rollout**.
4. Wait 14 days with 12+ testers opted in, then **Apply for production** from the Dashboard and answer Google's questions about the test.

## 6. Production

**Production → Create new release** → select the tested bundle. First publication has no percentage rollout. Check [Google’s staged rollout guidance](https://support.google.com/googleplay/android-developer/answer/6346149?hl=en) for updates.

## Every later update

1. Raise `"version"` in `package.json` (1.0.0 → 1.0.1). Android's versionCode follows automatically.
2. `npm run release` — it stops with a clear list if anything is wrong (key, server, privacy page, version).
3. Upload the new `app-release.aab` to the track you want.

Prompt-only fixes don't need a store update: change `src/ai/prompts.ts`, then `npm run server:deploy`.

## Test on a real phone first

Still to check by hand (not yet done on a device):
- [ ] Voice: speak two English sentences with a pause. Check the transcript, offline fallback and retry.
- [ ] Night reminder: set it 2–3 minutes ahead, lock the phone, check it arrives and opens ActNote.
- [ ] Morning: after a night dump with the lock on, the morning notification says you told yourself something important, without revealing the task.

- [ ] Check Android document export, cancellation, restore and deletion after restart.
- [ ] Check all private reminder channels after an upgrade, including notification taps and reboot.
- [ ] Check large text, TalkBack, smaller phones, tablet resizing and midnight rollover.
- [ ] Check that reporting opens an empty email with only the support recipient.

Prior build only, checked on a real phone (OPPO, Android 17): AI planning through the server, drag between priorities (handle and long-press), tick, back button, mic permission prompt, notifications permission prompt, data surviving an app update, dialogs readable.
