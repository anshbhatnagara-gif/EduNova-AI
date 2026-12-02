import {
  Bookmark,
  BrainCircuit,
  CalendarDays,
  Code2,
  FileText,
  Layers,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  NotebookPen,
  Settings,
  User,
} from 'lucide-react';
import type { QuickAccessFeature, SidebarNavGroup } from '../types/dashboard';

export const DASHBOARD_SIDEBAR_GROUPS: SidebarNavGroup[] = [
  {
    heading: 'MAIN MENU',
    items: [
      {
        label: 'Dashboard',
        to: '/dashboard',
        icon: LayoutDashboard,
        end: true,
      },
      {
        label: 'AI Chatbot',
        to: '/dashboard/chat',
        icon: MessageSquare,
      },
      {
        label: 'PDF Assistant',
        to: '/dashboard/pdf',
        icon: FileText,
      },
      {
        label: 'Notes Generator',
        to: '/dashboard/notes',
        icon: NotebookPen,
      },
      {
        label: 'Quiz Generator',
        to: '/dashboard/quiz',
        icon: BrainCircuit,
      },
    ],
  },
  {
    heading: 'STUDY TOOLS',
    items: [
      {
        label: 'Coding Assistant',
        to: '/dashboard/coding',
        icon: Code2,
      },
      {
        label: 'Study Planner',
        to: '/dashboard/planner',
        icon: CalendarDays,
      },
      {
        label: 'Flashcards',
        to: '/dashboard/flashcards',
        icon: Layers,
      },
    ],
  },
  {
    heading: 'PERSONAL',
    items: [
      {
        label: 'Saved Resources',
        to: '/dashboard/saved',
        icon: Bookmark,
      },
      {
        label: 'My Profile',
        to: '/dashboard/profile',
        icon: User,
      },
      {
        label: 'Settings',
        to: '/dashboard/settings',
        icon: Settings,
      },
      {
        label: 'Logout',
        to: '/login',
        icon: LogOut,
      },
    ],
  },
];

export const QUICK_ACCESS_FEATURES: QuickAccessFeature[] = [
  {
    title: 'AI Chatbot',
    description: 'Guided step-by-step concept tutoring workspace.',
    to: '/dashboard/chat',
    badge: 'Core Tool',
    icon: MessageSquare,
    accent: 'violet',
  },
  {
    title: 'PDF Assistant',
    description: 'Analyze lecture slides, papers, and textbooks.',
    to: '/dashboard/pdf',
    badge: 'Documents',
    icon: FileText,
    accent: 'cyan',
  },
  {
    title: 'Notes Generator',
    description: 'Structure outlines into clean revision guides.',
    to: '/dashboard/notes',
    badge: 'Synthesis',
    icon: NotebookPen,
    accent: 'indigo',
  },
  {
    title: 'Quiz Generator',
    description: 'Prepare active-recall quizzes and concept checks.',
    to: '/dashboard/quiz',
    badge: 'Practice',
    icon: BrainCircuit,
    accent: 'fuchsia',
  },
  {
    title: 'Coding Assistant',
    description: 'Inspect algorithms, syntax, and debugging logic.',
    to: '/dashboard/coding',
    badge: 'Study Tool',
    icon: Code2,
    accent: 'cyan',
  },
  {
    title: 'Study Planner',
    description: 'Organize weekly goals and exam milestones.',
    to: '/dashboard/planner',
    badge: 'Planning',
    icon: CalendarDays,
    accent: 'violet',
  },
  {
    title: 'Flashcards',
    description: 'Review spaced-repetition terms and definitions.',
    to: '/dashboard/flashcards',
    badge: 'Memory',
    icon: Layers,
    accent: 'indigo',
  },
];
