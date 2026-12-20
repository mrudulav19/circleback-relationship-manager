import { clsx } from 'clsx';
import { ChevronDown, LogOut, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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

/** The signed-in person's avatar in the top bar: the only way to open the menu. */
function ProfileButton({ open, onClick, buttonRef }: { open: boolean; onClick(): void; buttonRef: React.RefObject<HTMLButtonElement | null> }) {
  const { profile } = useAppData();
  const name = profile?.display_name ?? '';
  return (
    <button
      ref={buttonRef}
      onClick={onClick}
      aria-label="Open menu"
      aria-haspopup="dialog"
      aria-expanded={open}
      title="Menu"
      className="flex items-center gap-2 rounded-full p-1 pr-2 text-ink-700 transition hover:bg-cream-200/80 lg:pr-3"
    >
      <Avatar name={name || '?'} size="sm" />
      <span className="hidden max-w-40 truncate text-sm font-medium lg:inline">{name}</span>
      <ChevronDown size={16} className="hidden text-ink-400 lg:inline" aria-hidden />
    </button>
  );
}

export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { unreadCount } = useAppData();
  const { pathname } = useLocation();
  const profileButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  // Unread count in the browser tab title: "(2) CircleBack".
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\) /, '');
    document.title = unreadCount ? `(${unreadCount > 99 ? '99+' : unreadCount}) ${base}` : base;
  }, [unreadCount]);

  // While the menu is open: focus starts on Close, Escape closes it, and focus returns to the profile button.
  useEffect(() => {
    if (!menuOpen) return;
    closeButton.current?.focus();
    const button = profileButton.current;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      button?.focus();
    };
  }, [menuOpen]);

  const close = () => setMenuOpen(false);

  return (
    <div className="min-h-dvh">
      {/* Top bar. The menu stays hidden until the person clicks their profile. */}
      <header className="sticky top-0 z-30 border-b border-cream-300/60 bg-cream-100/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6 lg:px-10">
          <Link to="/">
            <Logo />
          </Link>
          <div className="flex items-center gap-1 sm:gap-2">
            <NotificationBell />
            <ProfileButton open={menuOpen} onClick={() => setMenuOpen(true)} buttonRef={profileButton} />
          </div>
        </div>
      </header>

      {menuOpen && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
          {/* Pointer convenience only; keyboard users close it with Escape or the Close button. */}
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
          <div className="absolute inset-0 bg-ink-900/25" aria-hidden="true" onClick={close} />
          <div className="absolute inset-y-0 right-0 flex w-72 flex-col gap-6 overflow-y-auto bg-cream-50 p-5 shadow-lift">
            <div className="flex items-center justify-between">
              <Logo />
              <button ref={closeButton} onClick={close} className="rounded-lg p-1.5 hover:bg-cream-200" aria-label="Close menu">
                <X size={18} />
              </button>
            </div>
            <ButtonLink to="/people/new" icon={<Plus size={16} />} onClick={close}>
              Add person
            </ButtonLink>
            <SideNav onNavigate={close} />
            <div className="mt-auto space-y-3">
              {dataStore.mode === 'local' && (
                <p className="rounded-xl bg-lavender-50 px-3 py-2 text-xs text-lavender-700">
                  Demo mode: data is stored in this browser only.
                </p>
              )}
              <UserFooter />
            </div>
          </div>
        </div>
      )}

      <main className="px-4 pt-6 pb-28 sm:px-6 lg:px-10 lg:pt-10 lg:pb-12">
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
