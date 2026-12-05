import React, { useState } from 'react';
import {
  Activity,
  Compass,
  Globe,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Plug,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { AuthSessionState } from '../firebase/auth';

export type NavSection =
  | 'dashboard'
  | 'chat'
  | 'opportunities'
  | 'research'
  | 'prospects'
  | 'outreach'
  | 'integrations'
  | 'settings';

export const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'chat', label: 'AI Chat', icon: MessageSquare },
  { id: 'opportunities', label: 'Opportunity Discovery', icon: Compass },
  { id: 'research', label: 'Web Research', icon: Globe },
  { id: 'prospects', label: 'Prospects', icon: Users },
  { id: 'outreach', label: 'Outreach', icon: Mail },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_TAB_ITEMS: Array<{
  id: NavSection;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'chat', shortLabel: 'AI Chat', icon: MessageSquare },
  { id: 'opportunities', shortLabel: 'Discover', icon: Compass },
  { id: 'outreach', shortLabel: 'Outreach', icon: Mail },
  { id: 'prospects', shortLabel: 'Prospects', icon: Users },
];

interface LayoutProps {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  session: AuthSessionState;
  onLogout: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeNav,
  onSelectNav,
  session,
  onLogout,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const currentTitle = NAV_ITEMS.find((i) => i.id === activeNav)?.label ?? 'Dashboard';

  const handleNavClick = (id: NavSection) => {
    onSelectNav(id);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-white text-black">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r border-neutral-200 bg-white">
        <div className="h-16 px-6 flex items-center justify-between border-b border-neutral-200">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-orange-600 inline-block shrink-0" aria-hidden="true" />
            <span className="font-display text-lg font-bold tracking-tight text-black whitespace-nowrap">
              AURA
            </span>
          </div>
          <span className="text-xs font-medium text-orange-600 whitespace-nowrap">
            {session.mode === 'sandbox' ? 'Sandbox' : 'Workspace'}
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-orange-600 text-white'
                    : 'text-black hover:bg-orange-50 hover:text-orange-700'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-orange-600'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-neutral-200">
          <div className="mb-3 min-w-0">
            <p className="text-xs font-semibold text-black truncate">
              {session.displayName || 'Account'}
            </p>
            <p className="text-xs text-neutral-600 truncate">
              {session.email || 'Signed in'}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-black hover:border-orange-600 hover:bg-orange-50 hover:text-orange-700 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white border-r border-neutral-200 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-neutral-200">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-orange-600 inline-block" aria-hidden="true" />
                <span className="font-display text-base font-bold text-black">AURA</span>
                <span className="text-xs font-medium text-orange-600">
                  {session.mode === 'sandbox' ? 'Sandbox' : 'Workspace'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-black hover:bg-orange-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Mobile Navigation">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-orange-600 text-white'
                        : 'text-black hover:bg-orange-50 hover:text-orange-700'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-orange-600'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-neutral-200 space-y-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-black truncate">
                  {session.displayName || 'Account'}
                </p>
                <p className="text-xs text-neutral-600 truncate">
                  {session.email || 'Signed in'}
                </p>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-neutral-300 text-xs font-medium text-black hover:bg-orange-50 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 bg-neutral-50">
        {/* Clean 3-Zone Top Bar */}
        <header className="h-14 lg:h-16 px-3 sm:px-4 lg:px-8 border-b border-neutral-200 bg-white flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-neutral-300 text-black hover:bg-orange-50 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-orange-600 font-medium hidden sm:inline">AURA</span>
              <span className="text-neutral-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-black truncate text-sm sm:text-base">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleNavClick('chat')}
              className="min-h-[40px] px-3 sm:px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span>Ask AURA</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-5 lg:p-8 max-w-[1320px] w-full mx-auto min-w-0">
          {children}
        </main>

        <footer className="border-t border-neutral-200 bg-white px-4 lg:px-8 py-4 pb-20 lg:pb-4">
          <div className="max-w-[1320px] w-full mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-neutral-600 text-center sm:text-left">
            <p className="font-medium text-black">
              AURA — Autonomous Unified Research &amp; Action Agent
            </p>
            <p>
              Developed by <span className="font-semibold text-orange-600">Sangamesh MK</span> · Powered by Google Gemini, Crustdata &amp; Olostep
            </p>
          </div>
        </footer>

        {/* Mobile Bottom Tab Bar */}
        <nav
          aria-label="Mobile Quick Navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-neutral-200 bg-white pb-safe"
        >
          <div className="grid grid-cols-5 h-14">
            {MOBILE_TAB_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                    active ? 'text-orange-600' : 'text-neutral-600 hover:text-black'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-orange-600' : 'text-neutral-500'}`} />
                  <span className="truncate max-w-full px-1">{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
};
