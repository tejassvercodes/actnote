# Research digest: 32 reports (8 topics × 4 tools)

The raw reports are in `Desktop\research.zip`. This file keeps only the consensus and conflicts.

## A. Scoring (4/4 reports agree unless noted)
- **Importance over urgency (mere urgency effect, Zhu 2018).** Raise stakes to about H 5–6 / M 2.5–3 / L 0–0.5.
- **Urgency:**
  - continuous, not steps; hyperbolic or exponential (3/(1+0.5d), 3e^(−d/2.5), 4·2^(−h/24)); overdue = max
  - scaled by stakes (cost of delay): low-stakes urgency damped (×0.5, or M = 3.5/2.25/1.0)
- **Bonus signals:**
  - Waiting: about +1, gated by stakes (+0.5 when stakes are low). One report says +1.5.
  - Stressed: +2 is too much; lower to +0.5–1. A late-night mood is noisy.
  - Pushed ≥2: remove the score bonus (3/4 reports). Pushing signals aversion or vagueness, not value. Use a non-scoring friction flag instead.
  - Area: #1 +1–1.5, #2/#3 +0.5–0.75. Learned ±0.5–0.75. Total cap about −0.5..+2.
  - Regret: keep 1/0.5 (2 reports) or halve it (1 report).
- **High rules:**
  - Gate: stakes ≥ medium OR (waiting AND due ≤ 1 day). Remove the stress-only path.
  - Thresholds rescaled: about 6 / 6–8.5. Max 2 High; 1 if the budget is ≤ 1 h.
- **Medium:** threshold about 2.25–3, and High + Medium ≤ 5 tasks (working-memory bound).
- **Main task:** highest score, not a blind "due today first". Tie band 0.75–1, broken by style; default hardest first.
- **Fixed appointments:** a separate pinned lane that subtracts its time from the budget and doesn't use a High slot (unless stakes are high).
- **Budget:**
  - plan to 80% of flexible time (20% interruption buffer)
  - floor at 0.4–0.6 × stated hours
  - history weight ≤ 50–75%, cap 1.25×
- **Day end:** the 10 PM cap should be adjustable (night owls, IT shifts).
- **Learning:** step ±0.10–0.15, cap ±0.5–0.75, 28-day half-life, and ignore drags on tasks due today or tomorrow (urgent weeks are not preference).
- **Optional tasks:** keep them Low (High only if stakes are high).
- **No WSJF:** don't divide score by duration; duration only matters for fit and ties.

## B. Quiz and preferences
- **Preferences:**
  - Stakes stay dominant: preference total (area + regret + learned) capped at about +1.5..+2.5 in all 4 reports.
  - Area: #1 +1–1.5, #2/#3 +0.5–1.
  - Learned ±0.5–0.75.
- **Regret:** double counts deadlines/people (already scored). Use it as an **omission shield**: +0.5–1 only on tasks with no near deadline (urgency ≤ 1), no stacking, max 0.5–1 total.
- **Stressed:** +1–1.5.
- **Hard floor:** high stakes due ≤ 1 day is never below Medium.
- **Second High threshold:** lower (5.5–6). The first High threshold is about 4–5 on the old scale.
- **Main task:** chosen only from the High set. Non-deferrable due/overdue high stakes, then score, then style.
- **Tie-break options:** drop "nearest deadline" (it double counts urgency). Alternatives: "Biggest thing first / Quick win first / Choose for me", or keep 3 with friendlier wording.
- **Quiz wording (best report):**
  1. "Which 3 areas need your focus this month? Tap in order."
  2. "On a chaotic week, what hurts you most to drop?" (deadline / letting someone down / long-term progress / my health)
  3. "Tomorrow morning, how do you like to start?" (biggest thing first / one quick win first)
  4. "Outside fixed meetings or classes, how many hours of flexible focus time do you have daily?" (1/2/3/5). Appointments are excluded and deducted separately.
  5. Optional: "What kind of month is this?" (Regular / Crunch: exams, launch, tax, wedding / Lighter). Crunch = bigger budget pressure and an earlier urgency ramp (3–5 days) for high-stakes prep. Lighter = smaller budget.
- **Re-ask:** a 30-day "fresh start" one-tap confirm (fresh start effect, strong evidence).
- **Drag learning:** ignore drags on due-today or high-stakes tasks; half-life 21–28 days.
- **Optional tasks:** may reach Medium (values/health) but never High through preference.

## C. Learning from behaviour
- **Drag step:** ±0.15 for one section; ±0.3 for two sections (Low↔High). Down moves smaller (−0.10).
- **Confidence:** the first isolated drag counts 50% until confirmed by another on a different day (2–3 drags on 2+ days for full effect).
- **Ignore or soften:**
  - Halve or ignore drags on tasks due ≤ 1 day.
  - A drag reversed on the same task within 24 h cancels the original.
  - Max 1 update per area per night (daily cap about ±0.35).
- **Cap:** learned −0.5..+0.75; area total never negative for unselected areas (0..+2).
- **Half-life:** 21–28 days (28 is a fine launch default).
- **Completion, skips and time of day:** these must NOT change priority (confounded; 3/4 reports). Use them only for the capacity and duration model and scheduling hints. One report allows +0.05 for an unprompted Low done first.
- **Pushed:**
  - 3/4 reports: no score bonus at ≥ 3 pushes; show a triage prompt instead (Split / Smaller first step / Move to later / Drop).
  - 2 reports allow +1 at 2 pushes if stakes ≥ medium.
- **Fixed appointments:** pinned "Schedule" strip, duration + 15 min buffer reserved first, never in High slots.
- **Capacity:**
  - Blend from history only after 7 active days; up to 70–75% by 14–28 days.
  - Use the median, not the mean.
  - Floor 0.5× stated hours; cap 1.0–1.25×.
- **Transparency:** show what was learned, with a "Just tomorrow?" snackbar on High→Low drags.

## D. Capacity
- **Hours question:** ask for flexible hours, NOT including appointments, classes, work shifts or chores (4/4 reports). Options about 1 / 2 / 3 / 4–5. Appointments are deducted separately.
- **Fixed appointments:** a separate lane, never Low. Reserve duration + 15 min transition (+45 min if in-person travel, 1 report).
- **Duration multipliers (silent, used in the fit check only):** routine < 20 min 1.0–1.15×; standard 20–60 min 1.2×; deep/novel/study > 60 min 1.3–1.6×; errand/waiting 1.3×.
- **Buffer:** pack to 80% of the flexible budget (20% slack, invisible).
- **Floor and ceiling:** floor max(30–45 min, 0.5× stated); ceiling 1.25× (or up to 1.5× / +60 min, min 300 min).
- **History:**
  - Exclude lapsed (zero-interaction) days.
  - Use the median of reliable days.
  - Ramp 5% per reliable day, max 65–80%.
  - Weekday vs weekend split (2 reports).
- **Day end:** default 11 PM, adapting to the user's own usual dump time minus 15 min, clamped 21:30–01:00. 0.75× capacity after 8 PM.
- **Tonight vs tomorrow:** default to Tomorrow within 90 min of day end.
- **Task count cap:** High + Medium ≤ 5–6 (≤ 4 if the budget is < 2 h). Max 1 High if the budget is ≤ 75 min. The 2nd High must fit the budget.
- **Priority vs fit (2 reports):** priority is separate from fit. Medium = score ≥ 2 "Medium but may slip" vs scheduled? (Design: keep fit-based Medium but never drop high-stakes due-soon to Low.)
- **Deep-work ceiling:** 3–4 h of hard work per day; the rest are light tasks.
- **Main task:** due-today wins only if (stakes ≥ medium or waiting) and within 2.5 points of the top score.

## E. Procrastination, pushed tasks and the main task
- **Pushed:**
  - No score bonus (4/4 for 3+ pushes; 3/4 for any). Pushing means friction, not value.
  - The ladder:
    - 2 pushes: keep priority and ask for a first step ("When will you start this for 5 minutes?" / an if-then plan, Gollwitzer d = 0.65).
    - 3–4 pushes: shrink it to a 10-minute starter version (LLM).
    - 5+ pushes: compassionate triage (Shrink / Park in Someday / Let it go), and it can't enter High unless high stakes due ≤ 1 day.
  - Copy: "This one's been moving around. Want to make it smaller? A 10-minute first step counts."
  - Ignore pushes caused by outside blockers.
- **Stressed:** 2 reports give it 0 score and use it only as a friction flag or shrink prompt; others give +1–1.5. Consensus: ≤ +1, and never a High path on its own.
- **Emotional signals:** waiting + stressed + regret capped at about +2.5–3.5.
- **Regret:** use it as a tie-break or omission shield (≤ +0.5), not a big bonus.
- **Main task:**
  - Only from High.
  - Due-today wins only if stakes ≥ medium (or someone waiting).
  - Tie window 1–1.5 points.
  - Default style: hardest first, but quick win for people who choose it (small-wins momentum).
- **Overdue:** urgency 4 (one report); otherwise the same as today.
- **Thresholds:** equal for both High slots (≥ 4–5 + substance); the asymmetric ≥ 7 has no evidence (3 reports). Two reports keep 7.

## F. India context
- **Someone waiting:** matters more in India. Consensus +1.5 (range 1–2). Customer, supplier or tax for shop owners and dependents or elders for caregivers could reach +2 (1 report), but only when someone is really waiting. No generic "family bonus" (heterogeneous values).
- **Hard-penalty items (AI prompt):** tax/GST filings, bill cutoffs, exam forms, medicine refills and fee deadlines → stakes high.
- **Family duties (AI prompt):** rituals, pujas, elder visits and wedding duties are NOT optional.
- **Heavy-day toggle:** "Heavy day tomorrow (commute / festival / guests)" → budget × 0.6 (1 report). Festivals affect capacity and appointments, not the score.
- **Do early:** portal/bank/government tasks get a hint, not a score.
- **Caregiving and domestic work** really consume capacity, so ask for flexible hours (agrees with D).
- **Students:** exam- or coaching-aware capacity, plus an earlier ramp for high-stakes exam prep. No permanent study bonus.
- **No validated Indian coefficients exist:** keep the numbers modest.

## G. Overload and wellbeing
- **Worries vs tasks:** separate them. Worries go to an "Off your mind" card with no score. ActNote already has a "letGo" list; keep it.
- **Overflow:** defer with a specific next day, or deliberately let go. Don't silently dump everything into Low.
- **Self-care:** allow 1 restorative/health task (≤ 30 min) into Medium even if it's optional.
- **Buffer:** plan ≤ 80–85% of the budget; the learned ceiling is 1.0× stated (2 reports) or 1.25×.
- **Max High:** 1 if the planned time is < 90 min.
- **Streaks:** no streak-loss framing and no daily % bars. Prefer "nights offloaded" or "focus tasks done this week". ActNote has streaks, freezes and badges: soften the loss framing.
- **Why chip:** on the main task and High: the top 1–2 reasons, ≤ 5 words each, with one-tap modify or demote (explanations + control reduce algorithm aversion: strong evidence).
- **Labels (1 report):** Focus / Next up / If time / Parked. Optional rename; no change for now.
- **Medium for preference-only tasks (1 report):** a #1-area task with no deadline and low stakes should not reach Medium on preference alone.

## H. Competitors
- **Avoid:**
  - red overdue counters and streak penalties ("Todoist bankruptcy")
  - calendar-Tetris auto-scheduling
  - feature bloat that breaks the 2-minute bedtime habit
  - morning nagging
- **Adopt:**
  - explanations + one-tap override (strong)
  - shrink avoided tasks to a 5–10 min next step instead of raising their score
  - realism over density
  - modest learning from drags

## What engine v3 adopted (src/lib/priority.ts, priorityLearning.ts)
- **Score:**
  - stakes 5 / 2.5 / 0
  - continuous urgency (overdue 3.5, plan day 3, next day 2, 2 days 1.25, 3 days 0.75; 4–5 days 0.4 for high stakes), ×0.6 for low stakes unless someone is waiting
  - waiting 1.5 (0.75 if low stakes); stressed 1 (0.5 if low stakes)
  - pushed adds nothing
- **Preference:** area #1 1.5, #2/#3 0.75, learned −0.5..0.75, plus a regret shield of 0.5 / 0.25 (only when no near deadline), together at most +2.
- **High:**
  - substance = stakes ≥ medium or (waiting and due ≤ 1 day)
  - first ≥ 5, second ≥ 6.5 and must fit
  - max 1 on days ≤ 75 min
  - 5+ pushes are kept out unless high stakes and due ≤ 1 day
- **Medium:**
  - score ≥ 2.5, packed to 80% of flexible time with padding (×1.2 for 20–60 min, ×1.3 over 60 min)
  - ≤ 5 tasks with High (4 under 2 h)
  - high stakes due ≤ 1 day is never Low
  - one ≤ 30-min self-care task can stay
- **Main task:** from High. A substantial task due on the plan day wins within 2 points; close calls within 1 point go by style (biggest first / quick win / soonest due).
- **Nudges for pushed tasks:**
  - 2 pushes: 10-min first step
  - 3–4 pushes: make it smaller
  - 5+ pushes: shrink it or let it go
- **Learning:**
  - +0.15 / −0.10 per section (double for two-section jumps)
  - the first move counts half until confirmed on another day
  - ≤ 0.3 per area per day
  - firm tasks (due ≤ 1 day or high stakes) teach nothing
  - a straight-back move within 24 h undoes the first
  - 28-day half-life
- **Capacity:**
  - the quiz asks for flexible hours (1/2/3/5, excluding appointments, classes, work and chores)
  - history counts only active days, uses the median, starts after 7 days (5% per day, max 70%), stays between 0.5× and 1.25×
  - same-day plans run until 11 PM
- **Quiz wording** updated from research; a monthly fresh-start check-in ("Keep them" / change).
- **AI prompt:** fines, late fees and health risks (tax or bill dates, exam or fee forms, medicine) are high stakes; committed family and social duties are not optional.
- **Not adopted yet (need UI or data):**
  - heavy-day toggle
  - adaptive bedtime
  - weekday/weekend capacity split
  - duration self-calibration
  - softening streak loss framing
  - renaming the sections
