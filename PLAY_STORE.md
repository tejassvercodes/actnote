# Publishing NightNote on Google Play

Everything in the project is ready for a release build. These are the steps that only you can do, in order.

## 1. Before anything else: rotate the Groq keys

Earlier versions of this project had three Groq API keys written directly in `src/config/aiConfig.ts`. They have been removed from the code, but they must be treated as leaked (the project was imported from GitHub).

1. Go to <https://console.groq.com/keys> and **delete all old keys**.
2. Create one new key. Use it only in the two places below — never in source code.

## 2. Give the app AI without shipping your key

Anything compiled into an APK can be extracted, so the app never contains a key. Pick one:

- **Recommended — your own proxy.** Deploy `server/ai-proxy-worker.js` (instructions are at the top of that file; Cloudflare's free tier is enough). Then create `.env.production`:

  ```
  VITE_AI_URL=https://nightnote-ai.<your-subdomain>.workers.dev
  ```

  Every user gets AI planning out of the box and your key stays on the server.

- **No backend.** Ship as-is. NightNote plans on the device with its built-in planner, and users who want AI can paste their own Groq key in Settings › AI planner.

For local development only, put the new key in `.env.local` as `VITE_GROQ_API_KEY=...`. That value is ignored in production builds.

## 3. Create your upload key (once)

```bash
keytool -genkeypair -v -keystore nightnote-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias nightnote
```

Move `nightnote-upload.jks` into the `android/` folder and create `android/keystore.properties`:

```
storeFile=nightnote-upload.jks
storePassword=YOUR_PASSWORD
keyAlias=nightnote
keyPassword=YOUR_PASSWORD
```

Back up both files somewhere safe. They are already in `.gitignore`. If you lose them you cannot update the app.

## 4. Build the release bundle

Requires JDK 21 (installed at `C:\Program Files\Java\jdk-21.0.11`) and the Android SDK.

```bash
npm run release
```

The file to upload is `android/app/build/outputs/bundle/release/app-release.aab`.

For every later update, raise `versionCode` (1 → 2 → 3…) and `versionName` in `android/app/build.gradle` first.

To try a build on your phone without signing: `npm run android:apk`, then install `android/app/build/outputs/apk/debug/app-debug.apk`.

## 5. Host the privacy policy

Google Play requires a public URL. The policy lives in `legal/privacy-policy.html`; the contact email is filled in from `VITE_CONTACT_EMAIL` at build time. Host it (the AI server serves it at /privacy), put that address in `VITE_PRIVACY_URL`, and paste it into the Play Console.

## 6. Play Console

1. Create a developer account at <https://play.google.com/console> (one-time US$25). New personal accounts must run a **closed test with 12 testers for 14 days** before they can publish to production.
2. Create app → name **NightNote**, type App, Free.
3. **Store listing**
   - Icon: `assets/play-store-icon-512.png`
   - Feature graphic: 1024 × 500 (you need to make this)
   - Phone screenshots: at least 2 (take them from the app — the sealed envelope, the opened message, Night and Progress are the strongest)
   - Short description (80 chars max), e.g. *Empty your head at night. Wake up to a clear plan for tomorrow.*
4. **App content**
   - Privacy policy URL (step 5)
   - Ads: No
   - Target audience: 13+ (avoid the children's categories)
   - **Data safety** — answer honestly:
     - Data collected: *none stored by the developer.*
     - Data shared: if AI is enabled, "App activity › Other user-generated content" (the brain-dump text) is sent to a third party (Groq) for app functionality, encrypted in transit, not used for advertising.
     - Users can delete their data: yes (Settings › Delete all data).
   - **Permissions** you will be asked about:
     - `RECORD_AUDIO` — voice capture of the user's notes, only while they are recording.
     - `POST_NOTIFICATIONS` — reminders the user sets.
5. Upload the `.aab` to a closed-testing track, add testers, then promote to production when the test period is done.

## 7. Test on a real phone before you submit

These can't be verified in a browser and need a real device:

- [ ] Voice capture: tap the mic, speak two sentences with a pause, confirm both appear in the text box.
- [ ] Notifications: allow them in onboarding, set the night reminder a few minutes ahead, lock the phone, confirm it arrives and opens the Night screen.
- [ ] Morning notification after a night dump says you told yourself something important, without revealing the task, and opens the sealed envelope.
- [ ] Android back button closes sheets, then returns to Today, then exits.
- [ ] Layout isn't hidden behind the status bar or gesture bar.
