# ActNote — Google Play store listing (v1.0.0)

Paste these into **Play Console › Grow users › Store presence › Main store listing**.
Every claim below is something the app actually does.

## App name (30 characters max)

```
ActNote: Night Brain Dump
```
(25 characters)

## Short description (80 characters max)

```
Empty your head at night. Wake up to a short, honest plan in your own words.
```
(76 characters)

## Full description (4,000 characters max)

```
Your best ideas show up at 11 PM. By morning they're gone.

ActNote is a planner built for that gap. Before bed, say or type everything on your mind: tasks, deadlines, half-ideas, worries. ActNote turns the mess into a short, realistic plan for tomorrow, seals it overnight, and hands it back to you in the morning, in your own words.

HOW IT WORKS
• Night: tap the mic and talk, or type. Messy is fine.
• ActNote's AI sorts it: real tasks become a plan, events land on the right day ("dentist on Thursday" goes to Thursday), deadlines stay as labels ("due Fri"), and worries are set aside with a reason you can actually put them down.
• Morning: open a sealed message from last night's you, with the one thing that matters most, quoted in your own words.
• Day: work through High, Medium and Low. Hold and drag to reorder or change priority. Tick things off.

WHY IT'S DIFFERENT
• It plans to what you really get done. Once you have a few days of history, ActNote compares tomorrow's plan with what you usually finish, and tells you honestly when it's too much.
• Write or dictate in English. ActNote extracts the facts and ranks tasks on your phone.
• Smart Trim suggests shorter sessions without removing tasks. Undo it from Today.
• Days are for doing. An optional daytime lock keeps you from re-planning all morning. You can still add tasks by hand or park a thought for tonight.
• A one-line coach on Progress spots your pattern, like the task you keep pushing, and says what to change tomorrow.

KEEPS YOU GOING
• Streak, this week's progress, and a 12-week heatmap
• Night reminder, morning message and an optional midday nudge
• Unfinished tasks offered back to you the next day

PRIVATE BY DESIGN
• No account, no ads, no analytics.
• Your history is saved locally. Android backup may apply.
• Optional AI sends planning details and voice clips through our server to Groq. Our server keeps no copy of your notes or recordings. You can switch AI off and type to plan locally.
• Export a backup or delete everything at any time.

Say it tonight. Do it tomorrow.
```

## What's new (release notes for 1.0.0, 500 characters max)

```
First release of ActNote: night brain dump by voice or text, AI planning in English, a sealed morning message, High/Medium/Low priorities with drag to reorder, streaks and a progress heatmap.
```

## Graphics

| Asset | File | Size |
|---|---|---|
| App icon | `store/icon-512.png` | 512 × 512 |
| Feature graphic | `store/feature-graphic.png` | 1024 × 500 |
| Phone screenshots (upload in this order) | `store/screenshots/01-…` to `06-…` | 1080 × 2160 |

Suggested captions if Play asks for them, in order:
1. A message from last night's you
2. The one thing that matters, in your words
3. Just talk. Messy is fine.
4. AI turns it into a real plan
5. High, Medium, Low. Drag to change.
6. See your streak and what to change

To regenerate the screenshots after a design change: `npm run dev`, then `npm run store:screenshots`.

## Store settings

- **Category:** Productivity
- **Tags (pick up to 5):** Productivity, To-do list, Planner, Habit tracker, Self-improvement
- **Contact email:** actnote.ai@gmail.com
- **Website:** leave empty (optional)
- **Privacy policy URL:** https://actnote-ai.actnote.workers.dev/privacy
- **Price:** Free · **Contains ads:** No · **In-app purchases:** No

The Data safety, content rating and target audience answers are in `store/data-safety.md`.
