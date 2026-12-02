-- EduNova AI: Student Flashcards & Spaced Repetition Table with Row-Level Security (RLS)
-- Run this SQL inside your Supabase project's SQL Editor to enable persistent
-- multi-device PostgreSQL storage for flashcards and SM-2 scheduling state.

create table if not exists public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  deck_topic text not null check (char_length(deck_topic) between 1 and 200),
  front text not null check (char_length(front) between 1 and 1000),
  back text not null check (char_length(back) between 1 and 2000),
  language text not null default 'en' check (language in ('en', 'hi')),
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  repetitions integer not null default 0 check (repetitions >= 0 and repetitions <= 1000),
  interval_days integer not null default 0 check (interval_days >= 0 and interval_days <= 3650),
  ease_factor numeric(6, 4) not null default 2.5 check (ease_factor >= 1.3 and ease_factor <= 4.0),
  lapsed boolean not null default false,
  mastery_status text not null default 'learning' check (mastery_status in ('learning', 'reviewing', 'mastered')),
  next_review_date timestamptz not null default now(),
  last_reviewed_at timestamptz,
  total_reviews integer not null default 0 check (total_reviews >= 0),
  average_quality numeric(4, 2) not null default 0 check (average_quality >= 0 and average_quality <= 5),
  review_history jsonb not null default '[]'::jsonb,
  source_document_id text,
  provider_used text,
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_flashcards_user_due
  on public.flashcards (user_id, next_review_date asc);

create index if not exists idx_flashcards_user_created
  on public.flashcards (user_id, created_at desc);

alter table public.flashcards enable row level security;

create policy "Students can view their own flashcards"
  on public.flashcards
  for select
  using (auth.uid() = user_id);

create policy "Students can insert their own flashcards"
  on public.flashcards
  for insert
  with check (auth.uid() = user_id);

create policy "Students can update their own flashcards"
  on public.flashcards
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Students can delete their own flashcards"
  on public.flashcards
  for delete
  using (auth.uid() = user_id);
