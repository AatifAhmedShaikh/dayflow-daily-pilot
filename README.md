# DayFlow

A retention-first personal planner. You give DayFlow your fixed commitments once — college timetable, classes, sleep — and it schedules your tasks, habits and goals around them, rescheduling automatically when the day slips.

**Live:** https://dayflow-daily-pilot.lovable.app — used daily by 5+ users across 500+ visits

![DayFlow landing page](docs/screenshots/landing.jpg)

## What it does

- Daily / weekly / monthly / yearly / timeline views
- Fixed commitments + flexible task scheduling with drag-and-drop rescheduling
- AI timetable import; repeating routines, habits, checklists and deadlines
- "Start Now" task tracking
- Google Calendar and ICS integration, reminders and notifications
- AI assistant for task modifications, with preview and user approval before changes apply

## Stack

React · TypeScript · Supabase (PostgreSQL, Auth, Storage, Edge Functions) · responsive mobile-first design

## Design principle

Most planners fail on retention, not features. DayFlow is built around the structure of a real day — fixed blocks first, flexible work fitted around them — so planning takes seconds and the plan survives contact with reality.

Built by [Aatif Ahmed Shaikh](https://github.com/AatifAhmedShaikh).
## Screenshots

Sample data below is a student timetable with tasks, routines and goals added in guest mode, so the pages show a plan in use rather than empty states.

### Today

![DayFlow Today page](docs/screenshots/today.jpg)

The daily view: fixed classes first, flexible tasks fitted around them, with priorities, carried-over work and a check-in. It proves the core loop — open the app and see what to do next.

### Week

![DayFlow Week page](docs/screenshots/week.jpg)

Seven days at a glance, with load per day and tasks placed around lectures and labs. It shows whether the week is balanced before it starts.

### Month and Timeline

![DayFlow Timeline page](docs/screenshots/timeline.jpg)

The timeline lists what actually happened — tasks, spending, routines — in date order. Month view (docs/screenshots/month.jpg) gives the same data as a calendar grid.

### Start Now

![DayFlow Start Now timer](docs/screenshots/start-now.jpg)

Start Now begins a timed session for a task and warns when it overlaps a fixed block. The screenshot proves tracking and conflict handling in action.

### Routines and checklists

![DayFlow Routines page](docs/screenshots/routines.jpg)

Repeating routines such as a morning routine and study-session checklist, partly ticked for today. Checklists keep small habits visible without cluttering the task list.

### Goals

![DayFlow Goals page](docs/screenshots/goals.jpg)

Weekly goals per life area plus a big goal broken into milestones, with partial progress shown. It connects daily tasks to longer-term outcomes.

### Academics and deadlines

![DayFlow Academics page](docs/screenshots/academics.jpg)

Courses pulled from the timetable with attendance percentages and warnings near the 75% line. Deadlines (docs/screenshots/deadlines.jpg) lists exams and assignments by date.

### Money

![DayFlow Money page](docs/screenshots/money.jpg)

Spending logged by category with a monthly total and saving goals. It is a light tracker, not a full budgeting tool.

### Fixed week and AI timetable import

![DayFlow fixed week settings](docs/screenshots/timetable.jpg)

The recurring timetable that everything else is planned around, with AI import from a photo or PDF. Photo reading needs an account; manual entry works in guest mode.

### Ask DayFlow (AI assistant)

![DayFlow AI assistant](docs/screenshots/ai-assistant.jpg)

The assistant can move flexible tasks and explain the plan, with changes previewed for approval. In device-only guest mode it is switched off and asks for an account.

### Calendars, reminders and year view

![DayFlow calendar settings](docs/screenshots/calendars.jpg)

Google Calendar and ICS links, reminder timing (docs/screenshots/reminders.jpg) and a year calendar with ICS import (docs/screenshots/year-calendar.jpg). Calendar links need an account.


### Insights

![DayFlow Insights page](docs/screenshots/insights.jpg)

Insights summarises patterns across tasks, routines and goals over time, so progress and overloaded periods are easy to spot.
It turns the daily plan into feedback for adjusting the week ahead.
