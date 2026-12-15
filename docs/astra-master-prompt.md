# Master prompt for Astra 6.3 — ActNote prioritisation

Copy everything below the line into Astra 6.3. It describes how ActNote works today, with
the exact numbers from the code, and asks for a complete plan to make prioritisation as
personal and accurate as possible, built on the starting quiz.

---

You are a senior product engineer and behavioural-design expert joining the ActNote project.
Read this whole brief before answering. Everything here describes the real, shipping code.
Where you propose a change, name the file and say exactly what changes.

## 1. What ActNote is

ActNote is an Android planning app for people who think best at night and forget by morning,
many of whom procrastinate. The core loop:

1. **Night:** the user empties their head by voice or text (a "brain dump"): tasks, deadlines,
   half-ideas and worries, in English or Hinglish (Hindi in Roman letters mixed with English).
2. **AI plan:** an AI turns the dump into a short, honest plan for the next day: tasks with a
   priority (High, Medium, Low), minutes, a time label, a one-line tip, the single "one thing"
   that matters most, and gentle "let go" lines for worries.
3. **Sealed message:** with the daytime lock on, the plan is sealed overnight and opened in the
   morning as a message from last night's self, quoting their own words about the one thing.
4. **Day:** the Today screen shows tasks in High / Medium / Low sections. The user ticks tasks
   off and can drag tasks between sections to change priority.
5. **Return:** streaks, a weekly view, a 12-week heatmap and a one-line AI coach on Progress
   bring them back each night.

Principles that must survive any change:
- **Local-first and private:** no accounts, no analytics. All data lives on the phone. Only the
  brain dump (plus the quiz answers and the plan context below) is sent to the AI, only when the
  user presses Generate, and nothing is stored server-side.
- **It must work offline:** if AI is off or fails, an on-device planner produces the plan.
- **Honest, not motivational:** short plans, real numbers, no invented details, the user's own words.
- **Few decisions for the user:** everything is tap-based, and one screen shows one decision.

## 2. Tech and architecture

- **App:** React 19 + TypeScript + Vite + Tailwind v4, wrapped as an Android app with Capacitor 8
  (app ID `com.actnote.app`). Plugins: speech recognition (Android's on-device recogniser),
  local notifications, haptics, app, preferences.
- **Storage:** one JSON state object saved to Capacitor Preferences (Android SharedPreferences),
  mirrored in WebView localStorage. Key `nightnote.v2` (historic name), schema version 2 with a
  migration hook.
- **AI server:** a Cloudflare Worker (`server/worker.ts`) at `actnote-ai.actnote.workers.dev`.
  It holds the Groq key, the prompts and the model list:
  - **Endpoints:** `POST /v1/plan`, `/v1/trim`, `/v1/coach`; `GET /health`, `/privacy`.
  - **Rate limits:** 10 requests/min per install ID, 40/min per IP.
  - **Logging:** no request bodies, only task, status, model and duration.
- **Shared AI core** (bundled by both the app and the server):
  - `src/ai/prompts.ts`: prompts, message builders, input validation.
  - `src/ai/groq.ts`: the Groq client with model fallback and cooldowns.
  - `src/ai/types.ts`: shared types.
  - Changing a prompt is a server redeploy, not a Play Store update.
- **Models (Groq):** `openai/gpt-oss-120b`, then `qwen/qwen3.8-27b`, then `openai/gpt-oss-20b`.
  JSON mode, temperature 0.15. The plan call has 4000 max tokens and "medium" reasoning effort.
- **Config:** zero hardcoded values. `src/config/env.ts` reads `.env*` files, and
  `scripts/check-release.cjs` blocks a release with an embedded key or missing settings.

Key files:
| File | Role |
|---|---|
| `src/services/groqService.ts` | Calls the AI, reads its answer, applies all code-side guards, on-device planner, capacity check |
| `src/lib/priority.ts` | The prioritisation engine (scores → sections → order) |
| `src/lib/profile.ts` | The starting quiz: questions, answer types, labels |
| `src/components/PriorityQuiz.tsx` | The quiz UI (one question per screen, tap to answer) |
| `src/services/planContext.ts` | Builds what the planner knows: calendar, existing and pending tasks, capacity, person |
| `src/ai/prompts.ts` | PLANNER_PROMPT, TRIM_PROMPT, COACH_PROMPT and the context text |
| `src/lib/store.ts` | State, actions (setMission, arrange, toggle…), Task / DayRecord / Settings types |
| `src/screens/Today.tsx` | High/Medium/Low sections with drag between them |
| `src/lib/insights.ts` | Streaks, weekly numbers, heatmap |

## 3. Data the planner works with

```ts
Task { id, text, priority: 'high'|'medium'|'low', minutes, done, doneAt?, source: 'ai'|'manual',
       carried /* times pushed to a later day */, note?, when? /* "5 PM", "due Fri" */ }

PlanContext {
  targetDate, isToday, nowLabel,
  calendar: string[14]                      // "0: Wednesday, 16 Dec", …
  existing: string[]                        // unfinished tasks already on the plan day
  pending: { text, timesPushed }[]          // unfinished tasks from the last 3 days
  capacity: { days, tasksPlanned, tasksDone, minutesDone, completionRate } | null  // needs ≥ 3 days of history
  person: { role, focus[], hurts, dayStyle, dailyHours } | null                     // the quiz answers
}
```

## 4. The starting quiz (as built)

Five questions, one per screen, tap only. They appear in onboarding, once for existing users
(with a "Later" option), and in Settings › Your priorities.

| # | Question | Answers (stored value) |
|---|---|---|
| 1 | What fills most of your days? | Studying (student), Working a job (working), Studying and working (both), Running my own thing (own), Something else (other) |
| 2 | What matters most to you right now? Pick up to 3, most important first | Studies (study), Career (work), Business (business), Health (health), Family (family), Friends (social), Money (money), Learning (learning), Creative (creative), Home (home) |
| 3 | What would bother you most to drop? | Missing a deadline (deadlines), Letting someone down (people), Falling behind on my goals (goals), Skipping self-care (health) |
| 4 | How do you like to start your day? | Hardest, most important thing first (hardest), A few quick wins first (quick), Whatever is due soonest (due) |
| 5 | How much focused time do you usually have in a day? | About 2 hours (2), About 4 hours (4), 6 hours or more (6) |

It is saved as `settings.profile = { role, focus: LifeArea[1..3], hurts, dayStyle, dailyHours, updatedAt }`.

## 5. How prioritisation works today

**Division of labour:** the AI reports *facts*, and code decides *priority*. That keeps it
consistent and explainable.

**Step 1, the AI answers per task:** `text`, `area` (one of the 10 life areas), `stakes`
(high/medium/low, meaning what skipping it costs *this* person, judged against their quiz answers),
`dueDay` (weekday name of the deadline, or ""), `others` (someone waiting), `stressed` (the user
emphasised it), `fixedTime` (an appointment at a set time), `optional` (a "maybe"), `priority`
(its own guess, used only as a fallback), `minutes`, `when`, `note`, `day`/`dayOffset` (for
tasks that belong on another day). It also returns `inventory` (every item mentioned, to prevent
silent drops), `oneThing`, `quote`, `headline` and `letGo`.

**Step 2, code turns facts into signals** (`signalsFromModel`, falling back to keyword guesses in
`signalsFromText`):
- `dueIn` = days from the plan day to `dueDay`, computed in code because models miscount days.
- `pushed` = `timesPushed`, if the task matches unfinished work from earlier days.

**Step 3, score** (`scoreOf` in `src/lib/priority.ts`):
```
optional task         → score = stressed ? 1 : 0
otherwise score =
    stakes              high 4 · medium 2 · low 0
  + urgency             due on plan day 3 · next day 2 · within 3 days 1   (not for fixed-time items)
  + someone waiting     1
  + user stressed it    2
  + pushed ≥ 2 times    1
  + personal (only if the quiz was answered):
      area is their #1 focus 2 · #2 or #3 focus 1
      hurts = deadlines → +1 if due today or tomorrow
      hurts = people    → +1 more if someone is waiting
      hurts = goals     → +1 more if the area is one of their focus areas
      hurts = health    → +1 if the area is health
```

**Step 4, sections** (`prioritise`):
- Sort by score; ties go to the sooner deadline, then the order the user said things in.
- **One thing** = the top non-optional task. The AI's own pick wins only if it ties for the top score.
- **High:** the one thing if its score is 4 or more, plus at most one more task with score ≥ 7
  (never a fixed-time item). A day of small things has **no** High.
- **Medium:** score ≥ 2, or any fixed-time appointment.
- **Low:** everything else, and every optional task.
- **Order inside each section** follows `dayStyle`: hardest → score high→low; quick → minutes
  short→long; due → nearest deadline first. The one thing always leads its section.

**Step 5, capacity** (`fitToCapacity`):
- **Budget** = their real average minutes done per day × 1.4 once there are ≥ 3 days of history;
  before that, quiz `dailyHours` × 60 × 1.1; never under 60 minutes.
- **Packing:** High tasks and appointments always stay. Medium tasks are packed most pressing
  first, and any that do not fit drop to Low, without dragging the smaller ones after them down.
- **Reality check:** a sentence with the real numbers tells the user what moved.

**Tasks on later days** (events like "dentist Thursday") get a standalone priority:
High if score ≥ 6, Medium if score ≥ 2 or fixed-time, Low otherwise.

**Other code guards:**
- Old unfinished tasks the user did not mention tonight are removed, matched by key words because
  the model rewords them.
- Missing deadline labels are added ("due Fri").
- A headline that names something not on the plan is dropped.
- Junk time labels ("for") are removed.
- A quote is kept only if it is really the user's words.

**User overrides:** dragging a task between sections sets its priority directly, and that is
final for the day.

## 6. What is known to be weak

1. **One quiz, no learning:** the answers are static. The app already records what the user
   actually completes, skips, pushes and drags, but none of it feeds back into the weights.
2. **`hurts` and `dayStyle` are single choices:** real people mix them.
3. **Fixed weights:** the area boost (+2/+1) is the same for everyone, and focus areas can go stale.
4. **Drags are ignored as signals:** when a user drags "Gym" up to High every day, the app does not learn.
5. **Area tagging is shallow:** the model or keywords decide `area`, there is no confidence, and
   tasks spanning two areas get one.
6. **Role is unused in scoring:** it only feeds the AI prompt.
7. **The one thing:** for someone with `dayStyle = quick` it is still the highest-stakes task,
   which may conflict with how they start the day.
8. **Capacity:** it ignores the time of day (planning at 11 PM for a day that starts with a 9 AM
   class) and the hours already committed to fixed-time items.
9. **No explanation:** the user cannot see *why* a task is High.
10. **Groq free tier:** it rate-limits bursts. The design must degrade gracefully to the
    on-device planner, and the offline planner should prioritise as similarly as possible.

## 7. Your task

Design the best possible personal prioritisation for ActNote, built on the starting quiz, and
write a plan an engineer can implement directly in this codebase.

Cover all of the following:

1. **Critique the current quiz and scoring:** what each question really predicts, what is missing,
   and what is redundant. Keep the quiz **3–5 questions, tap-only, under 30 seconds**, with no free
   text. You may change questions, answers or wording; justify every change by what it lets the
   app decide better.
2. **A personal priority model:**
   - The exact formula or algorithm, with numbers, as a drop-in replacement for or extension of
     `scoreOf`, `prioritise` and `fitToCapacity`.
   - It must stay **deterministic, explainable in one sentence per task, and testable**.
   - It must work offline with `signalsFromText`.
   - It must keep the existing hard rules unless you argue against them: at most 2 High, no High
     on a day of small things, appointments never demoted, the user's drag is final.
3. **Learning from behaviour:** how weights adapt over time from completions, skips, pushes and
   drags.
   - Make it simple and bounded: small steps, caps, decay. No black-box ML.
   - It must live on the phone, inside the existing state, with a migration if the schema changes.
   - It must be resettable, and the quiz stays the starting point.
4. **How the AI should use the profile:** exact changes to `PLANNER_PROMPT` and `describeContext`.
   Say which judgements stay with the model (stakes, area, one thing) and which stay in code.
   Keep JSON output small, and keep the server validation in `parseInput` in step.
5. **Explaining priorities to the user:** a one-line "why" per High task, generated in code from
   the signals (for example "Due today · Studies is your #1"). Say where it appears and how short it is.
6. **The one thing:** how it should be chosen per day style and profile, and how it relates to
   the sealed morning message.
7. **Capacity:** better daily budget logic using quiz hours, real history, fixed-time
   commitments and the time the plan is made.
8. **Evaluation plan:**
   - At least 8 test personas, each with a quiz profile, and 6 realistic brain dumps (English and
     Hinglish), including deadlines, appointments, worries only, overload, and a task pushed 3 times.
   - The expected High / Medium / Low and one thing for each persona × dump.
   - Metrics to watch after launch, computed locally from existing data: completion rate of
     High tasks, how often users drag tasks to a different section, and how many tasks get pushed.
9. **Implementation steps** in order, each naming the files, the change, the tests, and whether
   it needs a server redeploy (`npm run server:deploy`), an app update (`npm run release`), or
   both. Include migration of existing saved profiles.
10. **Risks and edge cases:**
    - users who skip the quiz
    - users whose answers contradict their behaviour
    - all tasks in one area
    - Hinglish area detection
    - privacy (the quiz answers are sent to the AI and are described in the privacy policy and
      the Play Data safety form)

Format your answer as:
- **A. Summary:** five bullets.
- **B. Quiz v2:** a table of questions and answers.
- **C. Priority model:** the formula, thresholds, and pseudocode.
- **D. Learning loop.**
- **E. AI prompt changes:** exact text.
- **F. "Why" lines.**
- **G. Capacity.**
- **H. Evaluation:** personas, dumps, expected results.
- **I. Step-by-step implementation plan.**
- **J. Risks.**

Be concrete, use the real names from this brief, and do not invent features the app does not have
unless you clearly mark them as new.
