-- ENUMS
create type public.user_role as enum ('student','professional');
create type public.block_type as enum ('class','lecture','meeting','office_hours','other');
create type public.activity_category as enum ('study','coding','career','fitness','family','friends','hobbies','rest','personal','meal','commute','other');
create type public.task_status as enum ('planned','done','skipped');
create type public.task_source as enum ('manual','suggestion','exam_plan');
create type public.suggestion_status as enum ('pending','accepted','snoozed','dismissed');
create type public.habit_type as enum ('sleep','water','exercise');
create type public.deadline_type as enum ('exam','assignment','deadline','event');
create type public.notification_status as enum ('scheduled','sent','cancelled');

-- updated_at helper
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- PROFILES
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  role public.user_role not null default 'student',
  wake_time time not null default '07:00',
  sleep_time time not null default '23:00',
  priorities text[] not null default '{}',
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "own profile select" on public.profiles for select to authenticated using (auth.uid() = id);
create policy "own profile insert" on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy "own profile update" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "own profile delete" on public.profiles for delete to authenticated using (auth.uid() = id);
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();

-- USER PREFERENCES
create table public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  quiet_hours_start time not null default '22:30',
  quiet_hours_end time not null default '07:00',
  reminder_settings jsonb not null default '{"classes":true,"tasks":true,"deadlines":true,"focus":true,"wind_down":true,"lead_minutes":10}'::jsonb,
  suggestion_preferences jsonb not null default '{"study":true,"fitness":true,"rest":true,"social":true,"max_per_day":4}'::jsonb,
  wellness_preferences jsonb not null default '{"mood_checkin":true,"water_target_ml":2000,"exercise_target_week":4}'::jsonb,
  theme text not null default 'light',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.user_preferences to authenticated;
grant all on public.user_preferences to service_role;
alter table public.user_preferences enable row level security;
create policy "own prefs all" on public.user_preferences for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create trigger prefs_touch before update on public.user_preferences for each row execute function public.touch_updated_at();

-- new user bootstrap
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  insert into public.user_preferences (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- TIMETABLE BLOCKS (fixed commitments)
create table public.timetable_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  title text not null,
  start_time time not null,
  end_time time not null,
  location text,
  type public.block_type not null default 'class',
  locked boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index timetable_blocks_user_day_idx on public.timetable_blocks (user_id, weekday, start_time);
grant select, insert, update, delete on public.timetable_blocks to authenticated;
grant all on public.timetable_blocks to service_role;
alter table public.timetable_blocks enable row level security;
create policy "own blocks all" on public.timetable_blocks for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create trigger blocks_touch before update on public.timetable_blocks for each row execute function public.touch_updated_at();

-- TASKS
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  date date not null,
  start_time time,
  end_time time,
  category public.activity_category not null default 'personal',
  status public.task_status not null default 'planned',
  source public.task_source not null default 'manual',
  priority smallint not null default 2 check (priority between 1 and 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_user_date_idx on public.tasks (user_id, date, start_time);
grant select, insert, update, delete on public.tasks to authenticated;
grant all on public.tasks to service_role;
alter table public.tasks enable row level security;
create policy "own tasks all" on public.tasks for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create trigger tasks_touch before update on public.tasks for each row execute function public.touch_updated_at();

-- GOALS (weekly targets)
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category public.activity_category not null,
  target_value numeric(6,2) not null check (target_value > 0),
  target_unit text not null default 'hours',
  week_start date not null,
  created_at timestamptz not null default now(),
  unique (user_id, category, week_start)
);
create index goals_user_week_idx on public.goals (user_id, week_start);
grant select, insert, update, delete on public.goals to authenticated;
grant all on public.goals to service_role;
alter table public.goals enable row level security;
create policy "own goals all" on public.goals for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- AI SUGGESTIONS
create table public.ai_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  title text not null,
  description text,
  category public.activity_category not null default 'personal',
  start_time time,
  end_time time,
  reason text not null,
  status public.suggestion_status not null default 'pending',
  rule_key text,
  created_at timestamptz not null default now()
);
create index suggestions_user_date_idx on public.ai_suggestions (user_id, date, status);
create unique index suggestions_rule_unique on public.ai_suggestions (user_id, date, rule_key) where rule_key is not null;
grant select, insert, update, delete on public.ai_suggestions to authenticated;
grant all on public.ai_suggestions to service_role;
alter table public.ai_suggestions enable row level security;
create policy "own suggestions all" on public.ai_suggestions for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- MOOD
create table public.mood_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  score smallint not null check (score between 1 and 5),
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, date)
);
grant select, insert, update, delete on public.mood_entries to authenticated;
grant all on public.mood_entries to service_role;
alter table public.mood_entries enable row level security;
create policy "own mood all" on public.mood_entries for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- HABITS
create table public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  type public.habit_type not null,
  value numeric(6,2) not null check (value >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, date, type)
);
create index habit_user_date_idx on public.habit_logs (user_id, date);
grant select, insert, update, delete on public.habit_logs to authenticated;
grant all on public.habit_logs to service_role;
alter table public.habit_logs enable row level security;
create policy "own habits all" on public.habit_logs for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- EXAMS & DEADLINES
create table public.exams_deadlines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  date date not null,
  type public.deadline_type not null default 'exam',
  priority smallint not null default 2 check (priority between 1 and 3),
  created_at timestamptz not null default now()
);
create index deadlines_user_date_idx on public.exams_deadlines (user_id, date);
grant select, insert, update, delete on public.exams_deadlines to authenticated;
grant all on public.exams_deadlines to service_role;
alter table public.exams_deadlines enable row level security;
create policy "own deadlines all" on public.exams_deadlines for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- NOTIFICATIONS
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text not null,
  message text,
  scheduled_for timestamptz not null,
  status public.notification_status not null default 'scheduled',
  created_at timestamptz not null default now()
);
create index notifications_user_time_idx on public.notifications (user_id, scheduled_for, status);
grant select, insert, update, delete on public.notifications to authenticated;
grant all on public.notifications to service_role;
alter table public.notifications enable row level security;
create policy "own notifications all" on public.notifications for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- FOCUS SESSIONS
create table public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  label text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  created_at timestamptz not null default now()
);
create index focus_user_start_idx on public.focus_sessions (user_id, started_at desc);
grant select, insert, update, delete on public.focus_sessions to authenticated;
grant all on public.focus_sessions to service_role;
alter table public.focus_sessions enable row level security;
create policy "own focus all" on public.focus_sessions for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);