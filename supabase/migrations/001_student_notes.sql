-- EduNova AI: Student Notes Table with Row-Level Security (RLS)
-- Run this SQL inside your Supabase project's SQL Editor to enable persistent
-- multi-device PostgreSQL storage for student study guides.

create table if not exists public.student_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  topic text not null check (char_length(topic) between 1 and 200),
  source_material text default '',
  style text not null check (
    style in (
      'Structured Outline',
      'Cornell Notes',
      'Formula Sheet',
      'Quick Revision Brief'
    )
  ),
  language text not null check (language in ('en', 'hi')),
  detail_level text not null check (detail_level in ('short', 'detailed')),
  content text not null check (char_length(content) between 1 and 50000),
  provider_used text,
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_student_notes_user_created
  on public.student_notes (user_id, created_at desc);

alter table public.student_notes enable row level security;

create policy "Students can view their own saved notes"
  on public.student_notes
  for select
  using (auth.uid() = user_id);

create policy "Students can insert their own saved notes"
  on public.student_notes
  for insert
  with check (auth.uid() = user_id);

create policy "Students can delete their own saved notes"
  on public.student_notes
  for delete
  using (auth.uid() = user_id);
