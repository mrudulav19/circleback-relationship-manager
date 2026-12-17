import { Bell, CakeSlice, Gift, Home, MessagesSquare, Settings, Users } from 'lucide-react';

export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', short: 'Home', icon: Home, mobile: true },
  { to: '/people', label: 'People', short: 'People', icon: Users, mobile: true },
  { to: '/interactions', label: 'Interactions', short: 'History', icon: MessagesSquare, mobile: false },
  { to: '/birthdays', label: 'Birthdays', short: 'Birthdays', icon: CakeSlice, mobile: true },
  { to: '/gifts', label: 'Gift planner', short: 'Gifts', icon: Gift, mobile: true },
  { to: '/notifications', label: 'Notifications', short: 'Alerts', icon: Bell, mobile: true },
  { to: '/settings', label: 'Settings', short: 'Settings', icon: Settings, mobile: false },
] as const;
