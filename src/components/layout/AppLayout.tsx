import { clsx } from 'clsx';
import { LogOut, Menu, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAppData } from '@/hooks/useAppData';
import { useAuth } from '@/hooks/useAuth';
import { dataStore } from '@/services';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { Avatar } from '@/components/ui/Avatar';
import { ButtonLink } from '@/components/ui/Button';
import { Logo } from '@/components/ui/Logo';
import { NAV_ITEMS } from './navItems';

function NavBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="ml-auto rounded-full bg-lavender-500 px-1.5 py-px text-[11px] font-semibold text-white">{count > 99 ? '99+' : count}</span>
  );
}

function SideNav({ onNavigate }: { onNavigate?(): void }) {
  const { unreadCount } = useAppData();
  return (
    <nav className="flex flex-col gap-1">
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          onClick={onNavigate}
          className={({ isActive }) =>
            clsx(
              'flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] transition',
              isActive ? 'bg-white text-ink-900 shadow-soft ring-1 ring-cream-300/70' : 'text-ink-500 hover:bg-cream-200/60 hover:text-ink-900',
            )
          }
        >
          <Icon size={18} strokeWidth={1.8} />
          {label}
          {to === '/notifications' && <NavBadge count={unreadCount} />}
        </NavLink>
      ))}
    </nav>
  );
}

function UserFooter() {
  const { profile } = useAppData();
  const { signOut } = useAuth();
  if (!profile) return null;
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-cream-200/50 p-3">
      <Avatar name={profile.display_name} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{profile.display_name}</p>
        <p className="truncate text-xs text-ink-500">{profile.timezone}</p>
      </div>
      <button onClick={signOut} className="rounded-lg p-1.5 text-ink-500 hover:bg-white hover:text-ink-900" aria-label="Sign out" title="Sign out">
        <LogOut size={16} />
      </button>
    </div>
  );
}

export function AppLayout() {
  const [drawer, setDrawer] = useState(false);
  const { unreadCount } = useAppData();
  const { pathname } = useLocation();

  // Unread count in the browser tab title: "(2) CircleBack".
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\) /, '');
    document.title = unreadCount ? `(${unreadCount > 99 ? '99+' : unreadCount}) ${base}` : base;
  }, [unreadCount]);

  // Escape closes the mobile menu, like every other overlay.
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col gap-8 border-r border-cream-300/60 bg-cream-50/70 px-4 py-6 lg:flex">
        <div className="flex items-center justify-between pl-2">
          <Link to="/">
            <Logo />
          </Link>
          <NotificationBell align="left" />
        </div>
        <ButtonLink to="/people/new" icon={<Plus size={16} />} className="mx-1">
          Add person
        </ButtonLink>
        <SideNav />
        <div className="mt-auto space-y-3">
          {dataStore.mode === 'local' && (
            <p className="rounded-xl bg-lavender-50 px-3 py-2 text-xs text-lavender-700">
              Demo mode: data is stored in this browser only.
            </p>
          )}
          <UserFooter />
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-cream-300/60 bg-cream-100/85 px-4 py-3 backdrop-blur lg:hidden">
        <Link to="/">
          <Logo />
        </Link>
        <div className="flex items-center gap-1">
          <NotificationBell />
          <button onClick={() => setDrawer(true)} className="rounded-xl p-2 text-ink-700 hover:bg-cream-200" aria-label="Open menu">
            <Menu size={20} />
          </button>
        </div>
      </header>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          {/* Pointer convenience only; keyboard users close it with Escape or the Close button. */}
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
          <div className="absolute inset-0 bg-ink-900/25" aria-hidden="true" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 right-0 flex w-72 flex-col gap-6 bg-cream-50 p-5 shadow-lift">
            <div className="flex items-center justify-between">
              <Logo />
              <button onClick={() => setDrawer(false)} className="rounded-lg p-1.5 hover:bg-cream-200" aria-label="Close menu">
                <X size={18} />
              </button>
            </div>
            <SideNav onNavigate={() => setDrawer(false)} />
            <div className="mt-auto">
              <UserFooter />
            </div>
          </div>
        </div>
      )}

      <main className="px-4 pt-6 pb-28 sm:px-6 lg:ml-64 lg:px-10 lg:pt-10 lg:pb-12">
        <div className="mx-auto max-w-6xl" key={pathname}>
          <Outlet />
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-cream-300/60 bg-cream-50/95 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        {NAV_ITEMS.filter((i) => i.mobile).map(({ to, short, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              clsx('relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium', isActive ? 'text-lavender-600' : 'text-ink-400')
            }
          >
            <Icon size={20} strokeWidth={1.8} />
            {short}
            {to === '/notifications' && unreadCount > 0 && (
              <span className="absolute top-1 right-[calc(50%-16px)] h-2 w-2 rounded-full bg-rose-500" />
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
