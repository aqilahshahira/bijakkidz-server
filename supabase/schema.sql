begin;

create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    email text not null default '',
    name text not null,
    avatar text not null default '',
    provider text not null default 'email',
    user_type text not null default 'student' check (user_type in ('student','teacher','admin')),
    is_active boolean not null default true,
    onboarded boolean not null default true, -- false only for new sign-ups until they fill in the welcome form (the trigger sets it)
    school_level text check (school_level in ('elementary','middle','high')),
    hearts integer not null default 5 check (hearts between 0 and 5),
    hearts_updated_at timestamptz not null default now(), -- when the next heart started counting down
    coins integer not null default 0 check (coins >= 0),
    xp integer not null default 0 check (xp >= 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint bijakkidz_profile_name check (length(btrim(name)) between 1 and 80)
);

create table if not exists public.quizzes (
    id uuid primary key default gen_random_uuid(),
    code text not null unique,
    title text not null,
    level text not null default 'elementary',
    subject_name text not null,
    year integer not null, -- elementary: Year 1-6, middle school: Grade 7-9, high school: Grade 10-12 (checked with the level below)
    is_public boolean not null default false,
    -- [{ "id": "...", "text": "...", "choices": ["a","b","c","d"], "answerIndex": 0 }, ...]
    questions jsonb not null,
    questions_updated_at timestamptz not null default now(), -- results only count play-throughs of the current questions
    created_by uuid references public.profiles(id) on delete cascade, -- null = BijakKidz team (seed data)
    created_by_name text not null default '',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint bijakkidz_quiz_values check (
        length(btrim(title)) between 1 and 80
        and length(code) = 6
        and jsonb_typeof(questions) = 'array'
        and jsonb_array_length(questions) between 1 and 100
    )
);

create table if not exists public.attempts (
    id uuid primary key default gen_random_uuid(),
    quiz_id uuid not null, -- no foreign key: records survive when a quiz is deleted
    quiz_title text not null,
    subject_name text not null,
    year integer not null,
    user_id uuid not null references public.profiles(id) on delete cascade,
    correct integer not null check (correct >= 0),
    total integer not null check (total >= 1),
    points integer not null check (points >= 0), -- XP earned in this session
    level text not null default 'elementary',
    coins integer not null default 0 check (coins >= 0),
    hearts_lost integer not null default 0 check (hearts_lost >= 0),
    status text not null default 'completed' check (status in ('completed','failed')),
    taken_at timestamptz not null default now(),
    constraint bijakkidz_attempt_values check (correct <= total)
);

-- Upgrade path for databases created by an earlier version of this file (all of this is a no-op on a fresh database).
alter table public.profiles add column if not exists onboarded boolean not null default true; -- existing accounts do not get the welcome form
alter table public.profiles add column if not exists school_level text;
alter table public.profiles drop constraint if exists bijakkidz_profile_school_level;
alter table public.profiles add constraint bijakkidz_profile_school_level check (school_level in ('elementary','middle','high'));
alter table public.profiles add column if not exists hearts integer not null default 5;
alter table public.profiles add column if not exists hearts_updated_at timestamptz not null default now();
alter table public.profiles add column if not exists coins integer not null default 0;
alter table public.profiles add column if not exists xp integer not null default 0;
alter table public.quizzes add column if not exists level text not null default 'elementary';
alter table public.quizzes add column if not exists questions_updated_at timestamptz not null default now();
alter table public.attempts add column if not exists level text not null default 'elementary';
alter table public.attempts add column if not exists coins integer not null default 0;
alter table public.attempts add column if not exists hearts_lost integer not null default 0;
alter table public.attempts add column if not exists status text not null default 'completed';
alter table public.quizzes drop constraint if exists quizzes_subject_name_check;
alter table public.quizzes drop constraint if exists quizzes_year_check;
alter table public.quizzes drop constraint if exists quizzes_level_check;
alter table public.quizzes drop constraint if exists bijakkidz_quiz_level_name;
alter table public.quizzes add constraint bijakkidz_quiz_level_name check (level in ('elementary','middle','high'));
alter table public.quizzes drop constraint if exists bijakkidz_quiz_level_values;
alter table public.quizzes add constraint bijakkidz_quiz_level_values check (
    (level = 'elementary' and year between 1 and 6
        and subject_name in ('Mathematics','Science','English','Social Studies','Art'))
    or (level = 'middle' and year between 7 and 9
        and subject_name in ('Mathematics','Science','English','Social Studies','Art'))
    or (level = 'high' and year between 10 and 12
        and subject_name in ('Mathematics','Physics','Chemistry','Biology','English','History'))
);

-- One row per play-through. The server keeps the answers, so a browser cannot invent its own score or hearts.
create table if not exists public.quiz_sessions (
    id uuid primary key default gen_random_uuid(),
    quiz_id uuid not null references public.quizzes(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    answers jsonb not null default '[]', -- the choice picked for each question so far, in order
    correct integer not null default 0 check (correct >= 0),
    hearts_start integer not null check (hearts_start between 1 and 5),
    hearts_left integer not null check (hearts_left between 0 and 5),
    status text not null default 'active' check (status in ('active','completed','failed','abandoned')),
    version integer not null default 0, -- bumped on every answer, so two answers cannot both count
    created_at timestamptz not null default now(),
    finished_at timestamptz,
    constraint bijakkidz_session_values check (jsonb_typeof(answers) = 'array' and correct <= jsonb_array_length(answers))
);

create index if not exists bijakkidz_quizzes_public on public.quizzes(is_public, year);
create index if not exists bijakkidz_quizzes_owner on public.quizzes(created_by);
create index if not exists bijakkidz_attempts_user on public.attempts(user_id, taken_at desc);
create index if not exists bijakkidz_sessions_user on public.quiz_sessions(user_id, status);
create index if not exists bijakkidz_sessions_quiz on public.quiz_sessions(quiz_id, status);

create or replace function public.bijakkidz_touch_updated_at() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at=now(); return new; end $$;
drop trigger if exists bijakkidz_profiles_updated on public.profiles;
create trigger bijakkidz_profiles_updated before update on public.profiles for each row execute function public.bijakkidz_touch_updated_at();
drop trigger if exists bijakkidz_quizzes_updated on public.quizzes;
create trigger bijakkidz_quizzes_updated before update on public.quizzes for each row execute function public.bijakkidz_touch_updated_at();

-- Every new sign-up (email or Google) gets a student profile and has to fill in the welcome form once
-- (name, student or teacher, school level). Metadata can never grant a higher role; the choice is made through the API
-- (complete_bijakkidz_onboarding below), and only an administrator can make someone an admin.
create or replace function public.bijakkidz_handle_new_user() returns trigger
language plpgsql security definer set search_path='' as $$
begin
    insert into public.profiles(id,email,name,avatar,provider,onboarded)
    values (new.id,coalesce(new.email,''),
        left(coalesce(nullif(btrim(new.raw_user_meta_data->>'name'),''),nullif(btrim(new.raw_user_meta_data->>'full_name'),''),'User'),80),
        coalesce(new.raw_user_meta_data->>'avatar_url',''),coalesce(new.raw_app_meta_data->>'provider','email'),false)
    on conflict(id) do nothing;
    return new;
end $$;
drop trigger if exists bijakkidz_auth_user_created on auth.users;
create trigger bijakkidz_auth_user_created after insert on auth.users for each row execute function public.bijakkidz_handle_new_user();
insert into public.profiles(id,email,name,avatar,provider)
select id,coalesce(email,''),left(coalesce(nullif(btrim(raw_user_meta_data->>'name'),''),nullif(btrim(raw_user_meta_data->>'full_name'),''),'User'),80),
  coalesce(raw_user_meta_data->>'avatar_url',''),coalesce(raw_app_meta_data->>'provider','email')
from auth.users on conflict(id) do nothing;

-- The last active administrator can never be demoted or deactivated.
create or replace function public.set_bijakkidz_user_type(p_user_id uuid,p_user_type text)
returns setof public.profiles language plpgsql security invoker set search_path='' as $$
declare target public.profiles;
begin
  lock table public.profiles in share row exclusive mode;
  if p_user_type not in ('student','teacher','admin') then raise exception 'INVALID_USER_TYPE' using errcode='23514'; end if;
  select * into target from public.profiles where id=p_user_id;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
  if not target.is_active then raise exception 'INACTIVE_USER'; end if;
  if target.user_type='admin' and p_user_type<>'admin' and (select count(*) from public.profiles where user_type='admin' and is_active)<=1 then
    raise exception 'LAST_ADMIN';
  end if;
  return query update public.profiles set user_type=p_user_type where id=p_user_id returning *;
end $$;

-- The welcome form, once per account. Anyone may choose student or teacher here (and never admin);
-- an existing teacher or admin keeps their role.
create or replace function public.complete_bijakkidz_onboarding(p_user_id uuid,p_name text,p_user_type text,p_school_level text)
returns setof public.profiles language plpgsql security invoker set search_path='' as $$
declare target public.profiles;
begin
  if p_user_type not in ('student','teacher') then raise exception 'INVALID_USER_TYPE' using errcode='23514'; end if;
  select * into target from public.profiles where id=p_user_id for update;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
  if not target.is_active then raise exception 'INACTIVE_USER'; end if;
  if target.onboarded then raise exception 'ALREADY_ONBOARDED'; end if;
  return query update public.profiles set
    name=btrim(p_name),
    user_type=case when target.user_type='student' then p_user_type else target.user_type end,
    school_level=p_school_level,
    onboarded=true
  where id=p_user_id returning *;
end $$;

create or replace function public.deactivate_bijakkidz_account(p_user_id uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare target public.profiles;
begin
  lock table public.profiles in share row exclusive mode;
  select * into target from public.profiles where id=p_user_id;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
  if target.is_active and target.user_type='admin' and (select count(*) from public.profiles where user_type='admin' and is_active)<=1 then
    raise exception 'LAST_ADMIN';
  end if;
  update public.profiles set is_active=false where id=p_user_id;
end $$;

-- Hearts, coins and XP change in one locked step, so two requests can never overwrite each other.
-- A heart comes back every 15 minutes (900 seconds) while you are below 5 hearts.
create or replace function public.bijakkidz_apply_game_delta(p_user_id uuid,p_hearts_lost integer,p_coins integer,p_xp integer)
returns setof public.profiles language plpgsql security invoker set search_path='' as $$
declare target public.profiles; h integer; t timestamptz; regen integer;
begin
  if p_hearts_lost<0 or p_hearts_lost>5 or p_coins<0 or p_xp<0 then raise exception 'INVALID_GAME_DELTA' using errcode='23514'; end if;
  select * into target from public.profiles where id=p_user_id for update;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
  h:=target.hearts; t:=target.hearts_updated_at;
  if h<5 then
    regen:=floor(extract(epoch from (now()-t))/900)::integer;
    if regen>0 then
      h:=least(5,h+regen);
      t:=t+make_interval(secs=>regen*900);
    end if;
  end if;
  if p_hearts_lost>0 then
    if h>=5 then t:=now(); end if; -- the countdown starts when you drop below full
    h:=greatest(0,h-p_hearts_lost);
  end if;
  if h>=5 then t:=now(); end if;
  return query update public.profiles set hearts=h,hearts_updated_at=t,coins=coins+p_coins,xp=xp+p_xp where id=p_user_id returning *;
end $$;

alter table public.profiles enable row level security;
alter table public.quizzes enable row level security;
alter table public.attempts enable row level security;
alter table public.quiz_sessions enable row level security;
revoke all on table public.profiles,public.quizzes,public.attempts,public.quiz_sessions from anon,authenticated;
grant usage on schema public to service_role;
grant select,insert,update,delete on table public.profiles,public.quizzes,public.attempts,public.quiz_sessions to service_role;
revoke all on function public.bijakkidz_touch_updated_at(),public.bijakkidz_handle_new_user(),public.set_bijakkidz_user_type(uuid,text),public.deactivate_bijakkidz_account(uuid),public.bijakkidz_apply_game_delta(uuid,integer,integer,integer),public.complete_bijakkidz_onboarding(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.set_bijakkidz_user_type(uuid,text),public.deactivate_bijakkidz_account(uuid),public.bijakkidz_apply_game_delta(uuid,integer,integer,integer),public.complete_bijakkidz_onboarding(uuid,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
