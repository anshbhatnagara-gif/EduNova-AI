-- EduNova AI: Student Quiz History Table with Row-Level Security (RLS)
-- Run this SQL inside your Supabase project's SQL Editor to persist
-- quiz attempts and question-wise evaluations in cloud PostgreSQL.

create table if not exists public.quiz_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  quiz_id text not null,
  topic text not null check (char_length(topic) between 1 and 200),
  question_format text not null check (
    question_format in ('Multiple Choice (MCQ)', 'Short Concept', 'Mixed')
  ),
  difficulty text not null check (
    difficulty in ('Foundational', 'Intermediate', 'Exam Challenge')
  ),
  language text not null check (language in ('en', 'hi')),
  total_questions integer not null check (total_questions between 1 and 50),
  correct_count integer not null check (correct_count >= 0),
  incorrect_count integer not null check (incorrect_count >= 0),
  unanswered_count integer not null check (unanswered_count >= 0),
  score_percentage integer not null check (score_percentage between 0 and 100),
  duration_seconds integer not null check (duration_seconds >= 0),
  performance_summary text not null default '',
  reviews jsonb not null default '[]'::jsonb,
  provider_used text,
  model text,
  created_at timestamptz not null default now()
);

create index if not exists idx_quiz_history_user_created
  on public.quiz_history (user_id, created_at desc);

alter table public.quiz_history enable row level security;

create policy "Students can view their own quiz history"
  on public.quiz_history
  for select
  using (auth.uid() = user_id);

create policy "Students can insert their own quiz history"
  on public.quiz_history
  for insert
  with check (auth.uid() = user_id);
