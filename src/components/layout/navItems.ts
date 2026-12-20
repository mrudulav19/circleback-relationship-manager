import { Bell, CakeSlice, Gift, Home, MessagesSquare, Settings, Users } from 'lucide-react';

export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: Home },
  { to: '/people', label: 'People', icon: Users },
  { to: '/interactions', label: 'Interactions', icon: MessagesSquare },
  { to: '/birthdays', label: 'Birthdays', icon: CakeSlice },
  { to: '/gifts', label: 'Gift planner', icon: Gift },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;
