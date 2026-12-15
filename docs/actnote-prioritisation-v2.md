# ActNote personal prioritisation • implementation proposal

## A. Summary

- Ask four tap-only questions. Use the answers once, in code. Today the model raises stakes for a favourite area and scoreOf rewards the same preference again.
- Give online and offline extraction one shared ranking and capacity pass over the whole day. Keep the two-High limit for automatic choices and respect explicit edits.
- Let start style decide close calls within the strongest section. Bind the sealed quote to the final task ID.
- Learn primarily from deliberate corrections. Keep completion and deferral effects small, reversible and on the device.
- Ship against 48 reproducible cases and compare local outcomes over two matched windows. These are proposed starting weights and acceptance targets. They have yet to be validated with users.

## B. Quiz v2

Change QUESTIONS (the question definitions) and QUESTION_ORDER in `src/lib/profile.ts` and the answer state in `src/components/PriorityQuiz.tsx`. Keep the onboarding, Later and Settings entrances. All changes below are proposed.

| Screen | Exact copy | Answers, in stored order where relevant | What it decides |
|---|---|---|---|
| 1 | What matters most this month? Pick up to 3, most important first. | Studies, Career, Business, Health, Family, Friends, Money, Learning, Creative, Home. Keep LIFE_AREAS IDs. | Rank predicts which equally consequential task to protect. “This month” makes a temporary focus easy to revise. |
| 2 | What would you most regret missing? Pick 1 or 2, biggest first. | A deadline (deadlines), A promise (people), Progress on a goal (goals), Self-care (health) | Two ranked losses capture mixed preferences. Only the strongest applicable one earns credit. A promise needs evidence of reliance. |
| 3 | When two tasks matter about as much, which comes first? | Bigger impact (hardest), Shorter task (quick), Earlier deadline (due) | Effort and impact differ. Keep the old ID for impact. A single tie-break preference plus a common deadline safeguard handles mixed mornings without another ranking exercise. |
| 4 | How much time can you usually plan, including appointments? | About 1, 2, 4 or 6+ hours (1, 2, 4, 6) | Establish a total allowance before history exists. One hour covers constrained days. The old question measured focused time, so migrate its meaning explicitly. |

Number selections, tap again to remove and close ranks, enable Continue after one selection, auto-advance at the maximum and on single-choice screens. Back preserves answers. Skip stores no partial profile. Target 6–7 taps on the normal path, p90 under 30 seconds in timed offline usability tests including Hinglish readers. No timer or forced answer.

Remove role. Occupation gives weak context for ambiguous words like “project” and duplicates explicit focus. A student with a shop deserves the same business boost as any other owner with that focus. Missing information includes actual consequences, other people's reliance, changing availability and whether a delay reflects friction. Get these from the dump, schedule and corrections. Never infer them from occupation. After 30 days show “Still right for you?” beside the existing Settings summary, with Keep (refresh updatedAt) and Edit. No interruption or silent expiry.

## C. Priority model

### Normalise first

In `src/lib/priority.ts` extend Signals with an optional secondary area, confidence per area, source index, and a local absolute due date when resolved. Use `src/services/groqService.ts` to align each task to a source clause before calling signalsFromModel or signalsFromText. Preserve the raw clause for emphasis and dates even when task.text has been rewritten. Split independent actions, keep “!!” until after parsing, separate worries, skip known duplicates, and keep the existing inventory, pending, label and headline checks. Remove the offline slice(0, 7). Put excess work in Low through packing. If inventory reconciliation fails, use the complete local parse.

- Lowercase, Unicode-normalise, collapse whitespace, match whole tokens and phrases. Extend AREA_WORDS with padhai/padhna/pariksha, daftar/naukri, dukaan/dhandha, sehat/kasrat, mummy/papa/bhai, dost, kiraya/kisht, seekhna, gaana and safai. Match all areas. Rank by longest specific phrase, then number of distinct hits, first occurrence, then LIFE_AREAS order. Exclude generic “deadline”, “write” and “email” as sole evidence. Prefer the object over the recipient in “pay Mummy's bill” (money, family).
- Confidence c = 1 for a direct specific match, 0.5 for a model-only valid area or ambiguous match, 0 for unknown. Take the first two distinct supported areas, filling empty slots with valid model labels. Never infer a match from focus alone. Secondary multiplier 0.5, primary 1. Use the largest contribution across areas. Example, a secondary #1 match contributes at most one base focus point. If no area matches, people and deadline preferences still apply.
- Parse dates relative to capturedOn using the app's logical day and calendar in `src/lib/dates.ts`. “Due/by/tak/last date” plus an explicit date means deadline. “On/ko” with an event means schedule. A bare clock or “tomorrow/kal” alone gives no urgency. For future intent kal = capture +1, parso = +2, aaj = capture. Ignore past-tense “kal tha” without a current action. Resolve explicit dates before weekdays, use the first matching future weekday unless “next week” specifies week two. Compute dueIn = diffDays(taskDate, dueDate), including negative overdue values. An ambiguous date stays null. A confirmed appointment beats a conflicting optional flag. “Maybe see a dentist at 5” is tentative and stays optional.
- In signalsFromText use high for explicit serious consequences, graded submissions, rent owed, binding client deliverables and exams. Default medium for actionable work, routine appointments, calls, exercise and practice. Use low for cosmetic sorting, tidying and browsing. “Due” alone adds urgency only. Require “waiting”, “depends on”, “promised”, “intezaar” or equivalent evidence for others. Match must, urgent, zaroor, pakka or !! for stressed, excluding negated phrases and acronyms like EMI. Match maybe, if time, shayad, time mila toh for optional. In signalsFromModel use valid factual fields with the same explicit source cues taking precedence, then text defaults. Remove guess-based stakes and the false defaults that suppress local emphasis and optionality.
- Match pushed work by stable lineage on a move, otherwise exact normalised source text, otherwise a unique best token-set Jaccard ≥0.8 with ≥2 shared meaningful tokens after removing fillers and timing. Reject conflicting names or numbers and ambiguous matches. Use this in pushedFor before rewriting. Preserve carried on a re-mention and the original action. After two pushes suggest a 10-minute start in note for divisible work only. Keep the full estimate unless the user specified a first step.

### Replace scoreOf and prioritise

All points use full precision. For optional return stressed ? 1 : 0 immediately and force Low. For the rest:

```text
B = high 4 | medium 2 | low 0
U = 0 if fixedTime or dueIn == null, else 3 if <=0, 2 if 1, 1 if 2..3, else 0
q[a] = confidence[a] × (primary ? 1 : 0.5)
F[a] = 2 for focus[0], 1 for focus[1..2], else 0
A = max over tagged areas of q[a] × clamp(F[a] + learned[a], -1, 3)
    (0 if untagged)
matches = deadlines: U>=2, people: others, goals: max q over focused tags,
          health: q[health]                       (absent = 0, true = 1)
H = max(matches[hurts[0]], 0.5 × matches[hurts[1]])
score = B + U + 1×others + 2×stressed + 1×(pushed>=2) + A + H
eligible = !optional AND (B>=2 OR U>=2 OR stressed OR others)
base order = score descending, non-fixed deadline ascending (null last), source index ascending
```

With no quiz set F and H to zero. The eligibility test prevents a favourite low-cost chore, even one repeatedly pushed, from creating a High by itself. A due-today non-fixed task has a Medium floor even with negative learning, subject to capacity. Retain the existing thresholds to isolate the effect of personalisation.

```text
finalizeDay(existing, incoming, localContext):
  merge by ID then exact normalised text, preserving existing IDs and completed rows
  reserve user-set sections and completed High slots
  sort unlocked open rows by base order
  if no reserved High: first eligible score >=4 becomes High (fixed allowed)
  if exactly one High: first remaining eligible non-fixed score >=7 becomes High
  remaining confirmed fixed -> Medium, optional -> Low
  other rows -> Medium if score >=2 or U==3, else Low
  fitToCapacity over the combined list (G)
  choose one from final open sections (below)
  return sections, oneThingId, scores, reason codes, realityCheck
```

User choices take precedence if they manually create three Highs or put an appointment in Low. Add no automatic High beyond two total. A confirmed appointment always reserves time. Never lower an existing fixed High automatically. For later dates replace standalonePriority's isolated ≥6 rule with the same pass on that date's combined list, so three separate additions cannot create three automatic Highs. Recompute on explicit plan changes, not on screen render. Keep the user's manual order within sections after arrange. Store source order separately.

### One thing and seal

After packing choose the first nonempty open section in High → Medium → Low, excluding tentative ideas. If only optional items or worries remain, return undefined. Within that section restrict to overdue/due-today non-fixed tasks if any. Keep candidates within 1 point of the best remaining score. For hardest use base order, quick uses shortest minutes then base, due uses nearest deadline then base. Use the same style sort inside sections without the one-point filter, putting the winner first unless manually reordered. Example, two Highs scoring 8 (60 min) and 7 (10 min), neither due today, give quick the 10-minute task. A due-today 60-minute High wins for all three. Style cannot promote a Low over a High.

Remove the model tie-break in prioritise. In `src/lib/store.ts` replace setMission's unconditional retention of an open lead with the merged result before sealing. Store {oneThingId, quote} atomically. In `src/services/groqService.ts`, accept only a verbatim source span belonging to the winner, ≤140 characters, using the inventory link in E. Keep a previous quote only for the unchanged ID and unchanged text. Otherwise omit it. In `src/components/Overlays.tsx` and `src/screens/Night.tsx` show the title plainly without quotation marks if missing. Remove fallback to an unrelated thought or first optional task. Opening the seal never re-ranks. After opening retain the historical message, mark oneThingDone on completion, and clear stale active references on move/delete. Never attach a historical quote to a replacement task.

## D. Learning loop

New `src/lib/priorityLearning.ts` exports recordDecision, closeThrough, learnedFor and resetLearning. All run inside store updates. Keep `nightnote.v2` in both stores. Schema 3 adds:

- Task.rankMeta with lineageId, sourceIndex, normalised signals, dueDate, initialSection, lockedDate, reason codes and optional moved-from linkage. No duplicate dump or saved token sets. DayRecord has a small observation per presented lineage and date (initial suggestion, current section, primary area/confidence, flags for crossed, done, pushed, deleted, eligible, estimated minutes and fixed). Snapshot before removal because moveTask removes the source and resolveCarry creates a new ID.
- AppState.learning = {asOf, resetOn, areas}, keyed by the ten allowed IDs, each {correction, followThrough}. Default zero. Daily observations expire after 28 closed days. Retain daily totals only for the comparison window. Sanitize on load and import. Exclude learning and observation data from cloud requests and default JSON exports, including nested metadata, and initialise missing fields safely on restore. Preserve locks and task facts in backups.

**One update per closed logical date.** In arrange compare the dragged ID's old and new sections, never index changes of neighbours. Lock changes immediately, including priority edits in updateTask. A down/up reversal to baseline gives zero net learning. Within-section reorders only save order. Toggle and undo update final status. moveTask and resolveCarry mark a push once per lineage per source day and clear the destination lock. Do not count auto-packing, Trim, deletion, import, a duplicate or an untouched future day as feedback.

Close past dates after carry resolution or, if unresolved, after one extra logical day. Before the next generation and on foreground, advance asOf chronologically through eligible closed dates, once, including inactive days for decay. Do not replay older imports or backfill unobserved days. Late changes after closure update metrics only. Use only confirmed primary labels (c=1), generated non-optional, non-fixed work. A skipped task means uncompleted on a day with a task interaction, in the suggested High/Medium plan and never pushed. No negative evidence for Low overflow, an unopened seal or an inactive day.

```text
for each area each elapsed date:
  correction = clamp(correction * 2^(-1/28) + 0.25 * sign(sum(netDirections)), -1, 1)
  followThrough = clamp(followThrough * 2^(-1/14) + mean(outcomes or [0]), -0.25, 0.25)
  learned = clamp(correction + followThrough, -1, 1)
```

netDirections = +1 promotion, −1 demotion, 0 unchanged, measured from the suggestion before the first edit. For rows with no manual correction and originally High/Medium use one outcome in precedence order pushed −0.02, done +0.03, skipped −0.01. Ignore all other rows. Pushes signal difficulty, so the separate +1 rescue at two pushes exceeds the entire negative completion adjustment. No learning on deadline, optional or fixed flags. Four consecutive days promoting Gym yield about +0.96 before other effects. One busy day cannot erase it.

Settings → Your priorities adds **Reset learned priorities**. Clear both channels, pending observations for learning and set resetOn to now. Only new suggestions after that boundary qualify. Keep quiz, metrics, plans and locks. Editing the quiz does the same reset so the explicit new intent leads. Skipping starts neutral and still allows corrections. A separate Clear answers action resets both. No background job or per-user server model.

## E. AI prompt changes

Use a versioned **plan input** so an older installed app keeps its present response. In `src/ai/types.ts` add optional ctx.rankingVersion = 2 and a v2 PersonContext branch containing only {focus: LifeArea[]}. Use this field only to resolve genuinely ambiguous vocabulary. Keep hurts, style, hours, old role, weights and corrections local. In `src/services/planContext.ts` project the request explicitly. Pass a separate local ranking context to generateMission, readMission and planLocally. Never spread that object into callAI. Keep existing calendar, pending, existing and aggregate capacity bounds. Local packing uses the complete day.

In `src/ai/prompts.ts` retain the existing prompt as PLANNER_PROMPT_V1 and select via buildMessages for legacy clients. For v2 use PLANNER_PROMPT with these literal replacements. Replace the FACTS FOR PRIORITY block through priority inclusive:

```text
- Report evidence from the dump. The app chooses sections and the first task.
- src: zero-based index of the matching inventory item. Copy a distinct exact phrase in "said" for each action. Keep tasks in speech order.
- area: the best supported ID from study, work, business, health, family, social, money, learning, creative, home. Use "" if unclear. Add area2 only for a distinct second area directly supported by the words. Use CONTEXT AREAS only to disambiguate a term. Never assume an area just because it appears there.
- stakes: cost of skipping the action, independent of preferences, timing, emphasis and past pushes. "high" for a concrete serious consequence such as losing marks, income or an opportunity, "medium" for ordinary commitments, maintenance or goal progress, "low" for cosmetic or easily postponed work. Default to "medium" for an unclear action. Never invent a consequence.
- dueDay: English weekday from CALENDAR only for a deadline. Use "" if absent. A scheduled time alone is not a deadline. Preserve explicit dates and "next week" in "said".
- others: true only when a person is waiting, depends on this action or was promised it. A name alone is insufficient.
- stressed: true for explicit emphasis such as must, urgent, zaroor or !!. Ignore acronyms and negated urgency.
- fixedTime: true only for a confirmed commitment at a set time. A by-time deadline is not an appointment.
- optional: true for tentative wishes such as maybe, shayad or time mila toh. A tentative event is optional and not fixed.
```

Replace the STEP 2 opening paragraph, STILL PENDING bullet, CAPACITY bullet and ALSO block respectively:

```text
Map every task, event and idea to tasks. Map worries to letGo. Omit known items. Merge duplicates. Add nothing outside the inventory.

- Include STILL PENDING work only if mentioned again. Keep its identity and full estimate. For divisible work pushed twice or more, suggest a ten-minute start in note without changing the task.

- Estimate each action independently. Never shorten, drop or reassign work to fit capacity.

ALSO
- "headline": 3 to 6 words naming day-0 tasks only. Avoid ordering claims. Use "" when there are no day-0 tasks.
```

Keep language, inventory, faithful wording, day placement, minutes, note and worry rules. Replace the “JSON keys” bullet with “Keep JSON keys, kind, area IDs, weekdays and stakes in English.” Replace the weekday check with “Nonempty day and dueDay must be English weekdays in CALENDAR.” Remove the example inferring Friday from buying tickets for Saturday and replace “5 PM” for unqualified “5 baje” with “5 baje”. Replace the final schema line with:

```text
{"inventory":[{"said":string,"kind":"task"|"event"|"idea"|"worry"|"known"}],"headline":string,"tasks":[{"src":number,"text":string,"area":string,"area2"?:string,"stakes":"high"|"medium"|"low","dueDay":string,"others":boolean,"stressed":boolean,"fixedTime":boolean,"optional":boolean,"minutes":number,"when":string,"note":string,"day":string,"dayOffset":number}],"letGo":[string]}
```

In describeContext replace the describePerson line for v2 with exactly:

```ts
ctx.person?.focus.length
  ? `CONTEXT AREAS (vocabulary only): ${[...ctx.person.focus].sort().map(a => AREA_NAMES[a]).join(', ')}`
  : 'CONTEXT AREAS: unknown'
```

Sort before sending too, removing rank from the wire. Keep the legacy describePerson path for v1. In parseInput accept absent version for v1, literal numeric 2 for v2, reject other versions. For v2 accept null or an object with 1–3 distinct own AREA_NAMES keys as string values in focus. On invalid focus discard the person only. Rebuild the object from allowlisted fields, never echo extras. Keep legacy parsePerson for scalar hurts. Validate finite bounded capacity values, calendar, text, pending and date as before. parseInput handles requests. Validate responses in readMission, including integer src within inventory, direct verbatim match, appropriate kind and unique task association. Ambiguity means no quote. If a legacy server returns oneThing, ignore its ranking and keep quote only when the original mapped ID equals the winner and the source matches. No extra model call.

## F. “Why” lines

In `src/lib/priority.ts` return structured reason codes with the score. In `src/screens/Today.tsx` place a single muted line below the High title in TaskRow, distinct from note. Use the same formatter in the task detail and sealed lead. Up to two fragments, ≤48 characters including “ · ”. Drop the second whole fragment on overflow. Allow the accessible label and detail to expose the full reason.

Pick the first factual cue in this order: overdue, due today, due tomorrow, due weekday, fixed clock, waiting, explicit emphasis, repeated push, high stakes. Then take the largest positive personal contribution, tie order focus, regret, learned. Use only supported facts. Show “You often move Health up” only if correction ≥0.5. Otherwise use a second factual cue or “Top remaining priority” when needed. Freeze the explanation at generation, rendering relative dates against the plan day. On drag replace it with “You moved this to High”, on manual entry “You chose High”. Never explain an old manual High using a newly inferred reason.

Examples: “Due today · Studies is your #1”, “Mummy is waiting · A promise matters” (only with explicit evidence), “Moved 3 times · Career is your #1”. Use “Someone is waiting” when no reliable recipient is available.

## G. Capacity

Replace fitToCapacity in `src/services/groqService.ts` with a pure pass shared by readMission and planLocally. Build local inputs in `src/services/planContext.ts`. Minutes represent planned estimates for completed tasks, never measured time.

```text
Q = 60 × dailyHours, default 120 when skipped
history = last 14 logical days strictly before capturedOn with presented work
D = completed estimated minutes per history day, including appointments and zeroes
n = count(history)
w = 0 if n<3 else min(0.75, n/14)
usual = round((1-w)*Q + w*clamp(1.15*median(D), 0, 1.25*Q))
remaining = max(0, max(30,usual) - completedMinutesOnTarget)
window = minutes from max(now,target 08:00) to target 22:00, floored at zero
fixed = union minutes of open confirmed intervals, plus unplaced fixed estimates
free = max(0, min(remaining - fixed, window - fixedInsideWindow - unplaced))
left = free - sum(open nonfixed High and locked Medium minutes, each once)
```

08:00–22:00 is a provisional planning window for flexible work only. Keep it in one configurable policy object. Use local calendar timestamps, never parse nowLabel. When planning tomorrow at 23:00 the window is the full next day. Today at 21:40 only 20 minutes remain. Respect fixed events outside the window. Count only remaining time for in-progress appointments. For elapsed unfinished events keep them visible, flag for review and reserve zero future minutes. Merge overlaps before subtraction and report a clash. For unknown start times count their duration once against each independent limit. For old profiles marked focus-only use Q + fixed commitments including completed ones for that date until reconfirmed, so existing focused hours keep their original meaning.

Pack unlocked flexible Mediums by base order, continuing after each miss. If left is negative keep protected tasks and report the excess. Where start and deadline clocks are known, use free gaps around fixed blocks. Place protected work earliest-deadline first, then Mediums in the first contiguous gap that fits before their cutoff. Flag an impossible protected deadline even if the total fits. Never fabricate a start time in the UI. Re-sort after demotion and select the lead. Protect locked Low from promotion. Existing tasks, including manually added commitments, enter the pass exactly once.

Example with Q=120, no history, a 30-minute dentist visit, 60-minute High and Mediums of 45 and 15 minutes: 30 minutes remain after protected work. Skip 45, fit 15. “150 min planned · 120 available. Moved one 45-min task to Low.” With three prior days of 60, 90, 120, Q=120 gives round(116.46)=116 minutes. If protected work alone totals 145 against 120 say “Fixed plans and High tasks are 25 min over.” Zero history uses Q, zero remaining time stays zero.

## H. Evaluation

Run `node docs/priority-fixtures.mjs` to regenerate the table. This companion calculator covers the cold-start ranking subset only. Freeze the matrix for regression tests. Independently test raw language extraction and production ranking against the fixtures. No generated app behaviour or user outcomes are claimed here.

| ID | Persona | Focus, ranked | Regret, ranked | Style | Hours |
|---|---|---|---|---|---|
| A | Exam student | study, learning | deadlines, goals | hardest | 2 |
| B | Office team lead | work, family | people, deadlines | quick | 4 |
| C | Student returning to exercise | health, study | health, goals | quick | 2 |
| D | Shop owner | business, money | deadlines | due | 6 |
| E | Family caregiver | family, health | people, health | hardest | 2 |
| F | Freelance illustrator | creative, work | goals | quick | 4 |
| G | Household budget keeper | money, home | deadlines, people | due | 2 |
| H | Working learner | learning, study, work | goals, deadlines | hardest | 6 |

Capture Tuesday 15 Dec 2026 at 23:00 local for Wednesday 16 Dec. Empty target day, no learned offsets or throughput history. D5 alone has a matching pending task carried three times. All labels below are direct, single-area matches. Minutes after each ID are frozen estimates. H/M/L here denote **stakes**. No unlisted flags.

1. **Deadlines.** “Submit my graded assignment by Wednesday, 60 min. Pay rent by Thursday, 10 min. Tidy my room, 15 min.” A60 study H due 0, R10 money H due 1, T15 home L.
2. **Appointment and promise.** “Kal subah 9 baje dentist appointment 30 min. Mummy ko call karna 10 min, woh intezaar kar rahi hain. Gym 30 min. Shayad sketch banana 15 min.” D30 health M fixed 09:00, M10 family M waiting, G30 health M, B15 creative L optional.
3. **Worries only.** “I'm worried about my results. Pata nahi kya hoga, bahut tension hai.” No tasks, one distinct worry, no empty mission or seal.
4. **Overload.** “Finish the binding shop tender by Wednesday or lose the order, 90 min. Revise notes 90 min. Draft office slides 90 min. Practise coding 60 min. Paint 60 min. Yoga 15 min.” P90 business H due 0, S90 study M, W90 work M, L60 learning M, C60 creative M, Y15 health M. Total 405 minutes.
5. **Three pushes.** “Resume update karna 10 min. Papa ko call karna 15 min, woh wait kar rahe hain. Walk zaroor karna 30 min.” V10 work M pushed 3, F15 family M waiting, E30 health M stressed.
6. **Small things.** “Tidy my room 10 min. Sort my study notes by colour 15 min. Maybe browse sketch ideas 15 min.” K10 home L, N15 study L, J15 creative L optional.

Use these as parser test cases too. Join a trailing duration or dependent clause to its action before splitting commas. Recognise explicit minute durations, “subah”, “wait kar rahe”, “sketch”, “tender”, “by colour” and “pata nahi” in the offline rules. Keep “revise notes” separate from cosmetic sorting. A standalone name or “call” does not imply waiting.

**Each cell is High / Medium / Low / one thing**, in display order. A dash means empty. IDs are scoped to the dump. In B × 4, P takes 90 minutes. W fits, S does not fit after W, L takes the remaining 60. Quick displays L before W. The display order never changes which work fits.

| Profile | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| A | AR/-/T/A | -/MDG/B/M | -/-/-/- | P/Y/SLWC/P | E/VF/-/E | -/N/KJ/N |
| B | A/R/T/A | M/DG/B/M | -/-/-/- | P/LW/YCS/P | V/FE/-/V | -/-/KNJ/K |
| C | A/R/T/A | D/MG/B/D | -/-/-/- | P/Y/LCSW/P | E/VF/-/E | -/-/NKJ/N |
| D | AR/-/T/A | -/MDG/B/M | -/-/-/- | P/SWLY/C/P | E/VF/-/E | -/-/KNJ/K |
| E | A/R/T/A | M/DG/B/M | -/-/-/- | P/Y/SWLC/P | F/EV/-/F | -/-/KNJ/K |
| F | A/R/T/A | -/MDG/B/M | -/-/-/- | P/CW/YLS/P | V/FE/-/V | -/-/KNJ/K |
| G | AR/-/T/A | -/MDG/B/M | -/-/-/- | P/Y/SWLC/P | E/FV/-/E | -/-/KNJ/K |
| H | A/R/T/A | -/MDG/B/M | -/-/-/- | P/LSWY/C/P | V/EF/-/V | -/N/KJ/N |

Additional tests: C × 2 has two health tasks scoring 5. The dentist wins the source-order tie, Gym misses the second threshold. A × 1 gives A=10 and R=7. G × 1 gives A=8 and R=9, but A leads because it is due today. Add paired style tests at scores 8/7 and 8/6.99, optional-only, skipped quiz, all one area, reversed drag, third manual High, later-date merge, overlapping events, 01:00 capture, 21:40 today, legacy import, mixed-language negation, malformed JSON, timeout and 429. Require all 48 exact ordered results for identical facts, both extraction paths tested against the stated facts, zero lost actions and zero false quotes. For variable model outputs use recorded synthetic responses and document extraction differences separately. No live user dumps in tests.

### Post-launch checks, local only

In `src/lib/insights.ts` add a pure 14-day summary used in a small local section of `src/screens/Progress.tsx`. Compare the last 14 closed logical dates to the preceding 14, show numerator and denominator, suppress percentages below 10 observations. Deduplicate by lineage × source date.

| Metric | Calculation | Interpretation |
|---|---|---|
| Suggested High completion | Originally suggested Highs done by close on their scheduled date / originally suggested Highs presented. Keep later demotions and pushes in the denominator. | Look for higher completion without fewer important tasks being recommended. Show final-section completion separately. |
| Section correction | Distinct presented automatic suggestions ever dragged across sections / presented automatic suggestions. Exclude same-section sorting. | Fewer corrections are useful only if completion and due-date outcomes hold. |
| Pushes | Count unique source task-days moved later via moveTask or resolveCarry. Also show per 100 presented task-days and count reaching carried ≥3. | Watch repeated deferral and plan overload. |

Existing tasks support a retrospective final-High completion estimate and counts of surviving tasks with carried >0. They cannot recover drag events or removed source rows. Begin exact comparison only after recording starts. Capture the initial suggestion when shown, freeze before the first edit, record moves before removal, and distinguish edits from drags. Keep deleted suggestions flagged and report a sensitivity check excluding them. Track due-today misses, High volume, zero-High share and fallback frequency locally as guardrails. Review a ≥10 percentage-point fall in completion, ≥10-point rise in corrections or ≥5 additional pushes per 100 across two sufficiently sampled windows. These are investigation triggers. No causal claims, analytics endpoint or aggregate dashboard.

## I. Step-by-step implementation plan

App means `npm run release` for the Android bundle. Worker means `npm run server:deploy`. Batch app steps into one release after validation. Run `npm run typecheck` for both TypeScript projects. No production commands are part of this design task.

| Order | Files and exact change | Verification | Delivery |
|---|---|---|---|
| 1 | `package.json`, new `tests/priority.test.ts` and `tests/fixtures/priority.ts`. Add Vitest as a dev dependency and test script, commit updated lockfile. Freeze H and legacy prompt samples before changes. | Record baseline differences, compare IDs by source index, run fixture calculator. | Neither |
| 2 | `src/ai/types.ts`, `src/ai/prompts.ts`, `server/worker.ts`. Add discriminated context, dual prompt builders and bounded parsing in E. Keep existing route, rate limits and body-free logs. Update `legal/privacy-policy.html` for both client generations. | Legacy and v2 request snapshots, invalid enums, unknown version, prototype keys, omitted person, response size and /privacy smoke test. Deploy backward-compatible Worker first. | Worker, shared client types in app |
| 3 | `src/lib/store.ts`, `src/lib/profile.ts`, `src/components/PriorityQuiz.tsx`, `src/components/Overlays.tsx`, `src/screens/Settings.tsx`. Add schema and migration below, four-screen flow, editing, Later, reset and stale-focus reminder. | V1, V2, V3, corrupted import, dual-storage restart, tap timing, Back, Skip and edit. | App |
| 4 | `src/lib/priority.ts`, `src/services/groqService.ts`, `src/services/planContext.ts`, new `src/lib/planDay.ts`. Implement source alignment, date and area parsing, shared finalizeDay, scoring, reason codes, packing and one thing. Replace rankingOf(ctx) with local inputs. Send only the v2 projection. | Matrix, raw dumps, clock boundaries, combined days, 429, network off, malformed inventory and untrusted quote. | App after Worker |
| 5 | `src/lib/store.ts`, new `src/lib/priorityLearning.ts`, `src/App.tsx`. Wire arrange, updateTask, toggleTask, moveTask, resolveCarry, deleteTask, setMission, import/export, close on foreground and before generation. Reconcile by live ID on save to preserve concurrent edits. | Double foreground, midnight, undo, edit reversal, carry ID change, decay caps, reset, duplicate generation, trim and stale responses. | App |
| 6 | `src/screens/Night.tsx`, `src/screens/Today.tsx`, `src/components/Overlays.tsx`. Use merged result for preview and seal. Pass dragged ID, show why lines and reality check. Keep setNothing for worry-only. | Android drag, narrow row, large font, no wrong quote, lock on/off, reopened plan, optional-only. | App |
| 7 | `src/lib/insights.ts`, `src/screens/Progress.tsx`, `src/services/groqService.ts`, `src/screens/Settings.tsx`, `store/data-safety.md`, `PLAY_STORE.md`. Add local metrics, implement the privacy choice in J, reconcile disclosures and verify current payloads. | Inspect synthetic requests for Generate, Trim, Progress, AI off, export and reset. Confirm release bundle checks, offline cold launch and upgrade on device. | App and Play Console. Worker if published policy changes again |
| 8 | `src/lib/planDay.ts`, `src/services/planContext.ts`. Keep a build-time switch to zero learned offsets for rollback while retaining schema 3 readers and explicit locks. | Run test suite, typecheck and release checks. Test rollback with v3 saves and legacy Worker compatibility before staged rollout. | App. Keep dual Worker until old clients retire |

**Migration details.** Change AppState.version and SCHEMA_VERSION to 3. Add MIGRATIONS[3] before sanitizeState, retain the old key, migrateV1 path and import path. For a valid old profile map scalar hurts → [hurts], deduplicate focus in original order, keep up to three, preserve dayStyle, dailyHours, updatedAt and profileAsked. Mark hoursBasis = 'focus' until Q4 is answered again, then 'total'. Retire role from scoring and transport, retain as optional legacyRole locally for round trips. No forced retake. Validate new hurts as one or two unique allowed IDs, hours as 1/2/4/6 and focus as one to three known IDs. Invalid or missing profile becomes undefined without touching tasks. Initialise learning at zero, no historical drift. Update the task and day/state sanitizers so new fields survive reload. Give existing rows lineageId = id, preserve legacy sections as locked for their saved date because old drag provenance is unknown. Preserve sealed IDs and quotes without regenerating. Do not display legacy quotes with unverifiable association. Keep migration idempotent.

## J. Risks

- **Privacy mismatch in the brief.** Today smartTrim sends open tasks and Progress calls coachLine automatically. The existing policy describes these paths. To satisfy the requested Generate-only boundary, the proposed new app uses trimLocally and the existing local coach summary exclusively. This removes remote coach prose and AI Trim for new clients, a product trade-off. Keep legacy endpoints for installed versions. Protect locked, fixed and High rows from shortening or grouping in trimLocally. Preserve IDs for everything else, replacing destructive Low bundling with a display-only group. If remote Trim and coach must remain, the Generate-only promise would need revision.
- **Disclosures.** State that Generate sends the dump, unordered selected focus areas if supplied, plan calendar and time, unfinished task context including push counts, and aggregate capacity through the Worker to Groq. Distinguish the install ID used for rate limits from model input. Keep local signals, corrections, metrics and other quiz answers out of the request. Update in-app copy, the Worker-served policy and Play Data safety answers together. Verify actual provider retention and infrastructure logging before promising zero server storage. Body-free app logs alone cannot establish provider retention. Test with synthetic data.
- **Behaviour conflicts.** Completing easy tasks reflects availability. Bounded follow-through, stronger explicit corrections and quiz reset limit this bias. If every task shares a single area, the boost is common. Use deadlines, cost and reliance to distinguish them, keep the eligibility gate and never fill High by quota.
- **Ambiguity.** “Kal” may mean yesterday. “Bhai” can be a casual address. Avoid family credit for “bhai, report bhejna”. For weak or conflicting interpretation keep unknown fields neutral. Repeatedly postponed high-cost work retains its consequence. A worry about an exam alone never becomes a study task.
- **Rate limits and offline operation.** Keep existing model cooldowns and timeout handling in `src/ai/groq.ts`. In `src/services/groqService.ts` on Worker 429 or failed extraction immediately run planLocally, respect Retry-After when present, otherwise use 60 seconds of local fallback for subsequent Generate taps after 429. No background replay. Show the existing fallback notice. Equal facts must yield equal sections. Language extraction can still differ.
- **Capacity uncertainty.** Appointments may overlap or lack end times. Fixed estimates and planning windows are approximations. Report conflicts and overload honestly. A late-night capture alone gives no evidence of tomorrow’s wake time or actual sleep.
