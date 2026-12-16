# Deep research prompts for ActNote

Run each prompt as its own deep research report. Save each result in this folder as `01-prioritisation.md`, `02-capacity.md` and so on (PDF or DOCX is fine too).

Paste this **context block** at the top of every prompt:

> Context: ActNote is an Android to-do planner, mostly for users in India (students, working professionals, small business owners). At night the user speaks or types a messy brain dump. AI extracts tasks and the app plans tomorrow as High / Medium / Low, with one "main thing". Users set priorities in a 4-question quiz: life areas (up to 3), what they'd regret missing, which task to do first in a close call, and hours they can plan per day. The app learns when users drag tasks between sections. I need evidence-based, concrete rules with numbers that can be turned into code. Cite studies, books, and real apps. Flag weak evidence.

---

## 1. Prioritisation methods

Compare Eisenhower matrix, MoSCoW, Ivy Lee method, Eat the Frog, 1-3-5 rule, ABCDE, weighted scoring (RICE/WSJF adapted to personal tasks), and "cost of delay". What does research say actually improves completion and wellbeing? How should urgency (deadline distance) and importance (cost of skipping) be weighted against each other? What are the best tie-breakers? Give a scoring formula with suggested weights and thresholds for High / Medium / Low, and the typical number of tasks per section.

## 2. Realistic daily capacity and the planning fallacy

How much focused work can people really do per day: students, desk workers, business owners? How badly do people underestimate task duration, and by what factor? How should a planner size a day: buffer %, max tasks, max deep-work hours, handling appointments and commute? How should estimates blend stated hours with the user's real completion history over time? Give numbers.

## 3. Estimating task duration from text

How accurate are people and AI at estimating how long everyday tasks take (calls, assignments, gym, bills, errands, chores)? Give a table of typical durations for common Indian daily tasks. When should estimates be rounded or padded? How should a split task ("finish chapter 3 and 4") be handled?

## 4. Personal values, goals and onboarding questions

How do personal values and current goals change what should be prioritised? Which short onboarding questions (max 4–5 taps) best predict a person's real priorities? Cover values-based frameworks (e.g. ACT values, Self-Determination Theory, goal-setting theory) and what real apps (Sunsama, Motion, Todoist, Akiflow, Structured, TickTick) ask. How should answers be turned into ranking weights without overpowering deadlines?

## 5. Procrastination and repeatedly pushed tasks

Why do people keep postponing the same task? What evidence-based interventions work: breaking down, implementation intentions, time-boxing, smallest next step, deleting the task? What should an app do automatically when a task is moved 2, 3 or 5+ times? How to avoid guilt and shame? Give concrete rules and copy examples.

## 6. The "one main thing" and morning motivation

Does picking a single most important task (MIT) improve outcomes? How should it be chosen: hardest first, nearest deadline, quick win for momentum? Do these differ by personality or chronotype? What morning message or quote style motivates without nagging?

## 7. Learning from user behaviour without overfitting

When users drag tasks between priority sections, how should a planner adapt future rankings? Cover recommender and implicit-feedback research, decay/half-life, step sizes, caps, cold start, and detecting one-off moves versus real preference change. How do real apps do it? Give recommended parameters.

## 8. Users in India: context and differences

How do Indian students, IT/office workers, small shop or business owners, and homemakers plan their days? Cover family obligations, festivals, exams, commute, power cuts, UPI/bill payments, mixed Hindi-English (Hinglish) phrasing, and "kal" (tomorrow/yesterday) ambiguity. What should a planner treat differently for these groups?

## 9. Overload, stress and wellbeing

How should a planner respond when the brain dump is far more than one day can hold? What helps: deferring, dropping, "let go" lists, worry versus task separation, rest and self-care tasks? How do you avoid making users feel like failures? Is there evidence for daily completion rates, streaks, and their downsides?

## 10. Competitor teardown

Analyse how Todoist, TickTick, Motion, Sunsama, Reclaim, Akiflow, Structured, Things, Google Tasks and Microsoft To Do prioritise and plan a day (auto-scheduling, priority levels, AI features). What do users praise and complain about in reviews? Which gaps could a voice-first, night-planning app fill? End with the 10 features or rules most worth copying or avoiding.

---

## Final synthesis (run last, attaching all reports)

> Using the attached research reports, write one prioritised list of changes for ActNote's planning logic. For each change, give: the rule in plain words, the exact numbers (weights, thresholds, limits), the evidence strength (strong / medium / weak), expected impact, and one test scenario (a dump, a user profile, and the expected High / Medium / Low and main thing). Mark conflicts between reports and recommend a resolution.
