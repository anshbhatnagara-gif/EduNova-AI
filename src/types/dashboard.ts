import type { LucideIcon } from 'lucide-react';

export interface SidebarNavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  end?: boolean;
}

export interface SidebarNavGroup {
  heading: string;
  items: SidebarNavItem[];
}

export interface QuickAccessFeature {
  title: string;
  description: string;
  to: string;
  badge: string;
  icon: LucideIcon;
  accent: 'violet' | 'cyan' | 'indigo' | 'fuchsia';
}
