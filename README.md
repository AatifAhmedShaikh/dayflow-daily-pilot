# Your Day Architect

DAYFLOW — FULL-STACK WEB APP

Build DayFlow, a production-quality responsive web application that acts as a personal daily planner and lifestyle coach for students and early-career professionals.

DayFlow should not feel like a generic to-do list, calendar, or SaaS dashboard.

Its core idea is:

The user gives DayFlow their fixed college/office timetable once. DayFlow understands the structure of their day and intelligently plans the free time around study/work, fitness, social life, rest and personal goals.

The product should feel like a personal operating system for the user’s day.

⸻

1. TECHNOLOGY & ARCHITECTURE

Build this as a real full-stack web application.

Use:

* React

* TypeScript

* Modern component architecture

* Supabase for PostgreSQL database

* Supabase Authentication

* Supabase Storage where required

* Supabase Edge Functions for secure server-side operations

* Responsive mobile-first design

* GitHub-compatible project structure

Do not create a static mockup.

All major interactions should actually work.

Data must persist after refreshing the page or logging back in.

⸻

2. AUTHENTICATION

Implement:

* Email/password authentication

* Google authentication

* Sign up

* Login

* Logout

* Password recovery

* Persistent sessions

Every user’s personal data must be isolated using Supabase Row Level Security.

A user must never be able to access another user’s:

* timetable

* tasks

* goals

* mood

* habits

* suggestions

* notifications

* preferences

⸻

3. ONBOARDING

After registration, guide the user through a short onboarding process.

Collect:

Basic information

* Name

* Student / Working Professional

* Typical wake time

* Typical sleep time

Schedule

Allow the user to:

Option A — Upload timetable

Upload:

* timetable photo

* screenshot

* image

Use OCR/AI parsing where possible to identify:

* weekday

* subject/meeting

* start time

* end time

Show the extracted timetable to the user before saving.

The user must be able to correct OCR mistakes.

Option B — Manual timetable

Allow users to manually enter recurring:

* classes

* lectures

* meetings

* office hours

* other fixed commitments

Personal priorities

Ask the user to select or enter their top priorities.

Examples:

* Study

* Coding

* Career

* Fitness

* Family

* Friends

* Hobbies

* Rest

* Personal projects

Allow custom priorities.

⸻

4. DATABASE

Create a clean PostgreSQL schema using Supabase.

At minimum include:

profiles

* id

* name

* role

* wake_time

* sleep_time

* created_at

* updated_at

timetable_blocks

* id

* user_id

* weekday

* title

* start_time

* end_time

* location

* type

* locked

* created_at

* updated_at

tasks

* id

* user_id

* title

* description

* date

* start_time

* end_time

* category

* status

* source

* priority

* created_at

* updated_at

goals

* id

* user_id

* category

* target_value

* target_unit

* week_start

* created_at

ai_suggestions

* id

* user_id

* date

* title

* description

* category

* start_time

* end_time

* reason

* status

* created_at

mood_entries

* id

* user_id

* date

* score

* note

* created_at

habit_logs

* id

* user_id

* date

* type

* value

* created_at

notifications

* id

* user_id

* type

* title

* message

* scheduled_for

* status

* created_at

exams_deadlines

* id

* user_id

* title

* date

* type

* priority

* created_at

user_preferences

* id

* user_id

* quiet_hours_start

* quiet_hours_end

* reminder_settings

* suggestion_preferences

* created_at

* updated_at

Add appropriate:

* foreign keys

* indexes

* constraints

* timestamps

* enums

* Row Level Security policies

Do not create unnecessary tables.

⸻

5. FIXED VS FLEXIBLE SCHEDULE

This is a critical part of the architecture.

FIXED

Examples:

* College lectures

* Office meetings

* Classes

* Recurring commitments

These are locked.

The AI must NEVER automatically move or delete them.

FLEXIBLE

Examples:

* Study

* Coding

* Workout

* Walking

* Meals

* Social activities

* Rest

* Personal tasks

These can be suggested and rearranged.

⸻

6. HOME / TODAY

The main screen should answer one question:

“What should I do with my day?”

Do not make the home screen a generic analytics dashboard.

Show:

Greeting

Example:

Good morning, Aatif

Date

Tuesday, September 15

Current / next activity

Example:

Next

Computer Networks

10:00 – 11:30

College

Today’s timeline

Show the user’s entire day from wake time to sleep time.

Example:

09:00

Computer Networks

Fixed

10:30

Break / commute

Suggested

11:00

Database Systems

Fixed

13:00

Lunch + reset

Suggested

14:00

Project work

Suggested

16:00

Gym

Personal

etc.

The timeline should be the visual centerpiece of DayFlow.

⸻

7. DAY VIEW

Create a highly usable vertical timeline.

Display:

* Fixed timetable blocks

* Flexible tasks

* AI suggestions

* Completed activities

* Current time indicator

* Free time

Users should be able to:

* add task

* edit task

* delete task

* move task

* resize task

* mark complete

* snooze

* dismiss suggestions

Use drag-and-drop where appropriate.

Do not sacrifice usability for visual effects.

⸻

8. WEEK VIEW

Create a weekly schedule.

Show:

Monday → Sunday

with:

* fixed classes

* tasks

* workouts

* personal activities

* important deadlines

Allow users to click a day to open its detailed timeline.

⸻

9. MONTH VIEW

Provide a lightweight month calendar.

Use it primarily for:

* exams

* deadlines

* important events

* workload overview

Do not turn the month view into an unnecessarily complicated calendar.

⸻

10. AI SUGGESTION ENGINE

Create an initial rule-based suggestion engine.

Analyze:

* fixed timetable

* available free time

* user priorities

* weekly goals

* existing tasks

* completed tasks

* workload

* mood

* sleep

* exercise

* upcoming exams/deadlines

Generate contextual suggestions.

Example:

You have 90 minutes free after class and an exam in 5 days.

Suggestion: 60-minute revision block

Another:

You’ve had three classes back-to-back.

Suggestion: Take 30 minutes to reset before your next task.

Another:

You’ve spent most of this week studying but haven’t logged any exercise.

Suggestion: 30-minute workout this evening?

Every suggestion should include a short:

Why?

Do not make the AI sound robotic or judgmental.

Allow:

* Accept

* Snooze

* Dismiss

Accepted suggestions become normal tasks.

⸻

11. BALANCE ENGINE

Allow users to define weekly targets.

Examples:

* Study: 15 hours

* Exercise: 4 sessions

* Social: 5 hours

* Personal projects: 6 hours

* Rest: 10 hours

Create a simple visual representation of the balance.

Do not make this look like a corporate analytics dashboard.

If one area is consistently neglected, DayFlow should gently suggest a correction.

Example:

You’ve spent 18 hours studying this week but almost no time on yourself.

Want to keep Saturday evening free?

⸻

12. MOOD & WELLNESS

Add an optional daily check-in.

Example:

How are you feeling today?

😄 Great

🙂 Good

😐 Okay

😕 Low

😞 Very low

Allow an optional note.

Display a simple weekly trend.

If the user repeatedly reports low mood or high workload:

Give supportive suggestions such as:

* take a walk

* reduce workload

* take a break

* journal

* spend time with someone

* sleep/rest

Never diagnose the user.

Never claim to provide medical treatment.

Include a clear note that DayFlow is not a replacement for professional mental-health support.

⸻

13. HEALTHY LIFESTYLE

Keep this intentionally simple.

Track:

* sleep duration

* water intake

* exercise sessions

Do NOT add:

* calorie tracking

* diet plans

* medical diagnoses

Use the schedule to make practical suggestions.

Example:

You have 30 minutes free before your next class.

Good time for a short walk.

⸻

14. EXAM / DEADLINE MODE

Implement an exam/deadline feature.

User enters:

Database Systems Exam

September 25

DayFlow calculates available time before the exam and creates a revision plan around the fixed timetable.

Do not overwrite fixed commitments.

Prioritize revision as the exam approaches.

⸻

15. FOCUS TIMER

Add a simple focus timer that can be attached to:

* study tasks

* coding tasks

* work tasks

Allow:

* Start

* Pause

* Resume

* Complete

Store completed sessions.

Do not force a specific Pomodoro method.

⸻

16. WEEKLY REFLECTION

At the end of the week generate a simple summary.

Example:

You had a productive week.

You completed 82% of your planned study sessions.

You exercised 3 times.

Your busiest day was Wednesday.

You had less downtime than usual.

Next week, consider keeping Friday evening lighter.

Keep this human and concise.

⸻

17. NOTIFICATIONS

Create notification preferences for:

* upcoming classes

* upcoming tasks

* accepted AI suggestions

* deadlines

* focus sessions

* wind-down reminders

Allow:

* quiet hours

* notification toggles

* reminder timing

Respect quiet hours.

⸻

18. SETTINGS

Create settings for:

* Profile

* Wake/sleep times

* Timetable

* Weekly goals

* Notification preferences

* Quiet hours

* AI suggestion preferences

* Wellness preferences

* Theme

* Account

⸻

19. DESIGN SYSTEM — CRITICAL

DO NOT CREATE A GENERIC AI-GENERATED WEBSITE

This is one of the highest-priority requirements.

DayFlow must NOT look like a generic AI-generated SaaS application.

Avoid:

* purple/blue gradients

* glowing backgrounds

* glassmorphism

* excessive blur

* excessive shadows

* giant rounded cards

* excessive pill buttons

* excessive border radius

* gradient text

* random decorative blobs

* 3D illustrations

* excessive animations

* AI sparkle icons

* generic SaaS dashboard layouts

* generic “AI-powered” visual language

* repetitive icon + card layouts

* unnecessary statistic cards

* generic marketing sections

Do not use visual effects simply because they are popular in AI-generated interfaces.

⸻

20. DAYFLOW’S VISUAL IDENTITY

DayFlow should feel like:

a calm personal operating system for someone’s day.

Not:

a productivity SaaS dashboard.

The design should communicate:

* calm

* clarity

* focus

* personal

* intelligent

* human

* lightweight

* trustworthy

The timeline should be the hero of the application.

Information hierarchy should come primarily from:

* typography

* spacing

* positioning

* subtle borders

* restrained color

* meaningful grouping

not gradients and shadows.

⸻

21. COLOR

Use a restrained palette.

Avoid the standard AI purple/blue gradient aesthetic.

Use one distinctive primary accent and a neutral foundation.

Colors should communicate meaning.

For example:

* Fixed schedule → visually stable

* AI suggestion → subtly distinctive

* Completed → quiet

* Current time → clear

* Warning → only when genuinely necessary

Do not use bright colors everywhere.

⸻

22. CARDS

Do NOT put everything inside cards.

Cards should only exist when they improve grouping or interaction.

Use:

* timelines

* lists

* dividers

* sections

* typography

* inline information

* tables

* calendar structures

where appropriate.

⸻

23. TYPOGRAPHY

Typography is a major part of the visual identity.

Use a modern but distinctive font combination.

Create strong hierarchy between:

* page title

* date

* event title

* event metadata

* supporting text

* actions

Avoid oversized headings simply for visual impact.

⸻

24. MICROCOPY

Do not use generic AI copy.

Avoid:

“Unlock your productivity.”

“Supercharge your day.”

“Powerful AI-powered planning.”

Instead use natural language.

Examples:

“You’ve got 45 minutes free.”

“You have an exam in 6 days.”

“You’ve had a packed morning. Want to keep the next hour lighter?”

“Nothing scheduled here. Want a suggestion?”

DayFlow should sound like a thoughtful personal assistant, not a marketing website.

⸻

25. EMPTY STATES

Empty states should be useful and contextual.

Instead of:

No data found.

Use:

Your afternoon is open.

Want to plan it?

With relevant actions.

⸻

26. MOBILE-FIRST DESIGN

Most users will use DayFlow on their phone.

Prioritize:

* thumb-friendly controls

* readable timeline

* bottom navigation where appropriate

* simple interactions

* fast loading

* responsive layouts

Desktop should still look excellent.

Do not simply shrink the desktop UI for mobile.

Design mobile and desktop intentionally.

⸻

27. ACCESSIBILITY

Implement:

* keyboard navigation

* sufficient contrast

* semantic HTML

* accessible labels

* focus states

* screen-reader-friendly controls

* reduced-motion support

⸻

28. PERFORMANCE

Prioritize:

* fast initial load

* efficient database queries

* lazy loading where appropriate

* optimized images

* minimal unnecessary dependencies

* efficient React rendering

Do not add libraries unless they provide real value.

⸻

29. SECURITY

Security is mandatory.

Implement:

* Supabase Row Level Security

* secure authentication

* protected routes

* validated inputs

* server-side handling of secrets

* no API keys exposed in frontend code

* appropriate authorization checks

Never trust client-side user IDs for authorization.

⸻

30. DEVELOPMENT APPROACH

Do not build the entire application as one giant mockup.

Build the product in logical stages while keeping the architecture extensible.

Recommended order:

Stage 1

Supabase + database + authentication

Stage 2

Onboarding + profile

Stage 3

Timetable creation/import

Stage 4

Day timeline

Stage 5

Week/month views

Stage 6

Tasks and scheduling

Stage 7

AI suggestion engine

Stage 8

Goals and balance

Stage 9

Mood + wellness

Stage 10

Exam/deadline mode

Stage 11

Focus timer

Stage 12

Notifications

Stage 13

Weekly reflection

Stage 14

Testing + responsive polish + accessibility + performance

⸻

31. IMPORTANT DEVELOPMENT RULE

Do not generate fake functionality just to make the UI appear complete.

If a feature is not connected to a real backend yet, clearly structure it so it can be implemented properly.

Do not create buttons that do nothing.

Do not create fake charts with meaningless data.

Do not pretend AI is working if it is not connected.

Use realistic seeded/demo data only where necessary for development.

⸻

32. AI ARCHITECTURE

The initial version may use deterministic/rule-based scheduling logic.

Keep the architecture modular so an LLM can later be added.

Separate:

Schedule calculation

from:

Natural-language AI response generation

The core scheduler should remain deterministic and predictable.

The LLM should enhance:

* explanations

* personalization

* weekly reflections

* natural-language interaction

rather than being responsible for basic time-conflict logic.

⸻

33. QUALITY CONTROL

Before considering the application complete, test:

* authentication

* database CRUD

* RLS

* timetable creation

* timetable editing

* timetable locking

* task creation

* task movement

* task completion

* AI suggestion acceptance

* AI suggestion dismissal

* goal tracking

* mood logging

* habit logging

* exam scheduling

* notification preferences

* mobile responsiveness

* empty states

* error states

* loading states

Fix errors rather than hiding them.

⸻

FINAL DESIGN TEST

Before finalizing any screen, ask:

“Does this look like a generic AI-generated SaaS template?”

If YES → redesign it.

Ask:

“Could this exact UI be used for 1,000 other unrelated SaaS products?”

If YES → redesign it.

Ask:

“Does this component exist because DayFlow needs it, or because AI commonly generates it?”

If the latter → remove it.

The final product should look like:

a serious startup product designed by an experienced product team.

It should NOT look like:

“AI made me an app in 30 seconds.”

The priority order is:

Usability → clarity → product identity → functionality → aesthetics → visual effects

Build DayFlow accordingly.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://dayflow-daily-pilot.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/b5862dcc-ebc2-44e8-b34a-ed7d65cd57df).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
