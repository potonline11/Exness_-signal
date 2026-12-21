import React from 'react';
import {
  Activity,
  ClipboardList,
  Globe,
  Send,
  SlidersHorizontal,
  TrendingUp
} from 'lucide-react';

export type AppTab = 'terminal' | 'luna' | 'dr80' | 'tradelog' | 'settings';

interface NavbarProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  tradeLogCount: number;
  onOpenTelegramModal: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  tradeLogCount,
  onOpenTelegramModal
}) => {
  const navItems: Array<{
    id: AppTab;
    label: string;
    mobileLabel: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'terminal', label: 'ME GOLD 99.99%', mobileLabel: 'ME GOLD', icon: TrendingUp },
    { id: 'luna', label: 'Bitkub LUNA Scanner', mobileLabel: 'LUNA 4H', icon: Activity },
    { id: 'dr80', label: 'DR80 Scanner', mobileLabel: 'DR80', icon: Globe },
    {
      id: 'tradelog',
      label: tradeLogCount > 0 ? `Trade Log (${tradeLogCount})` : 'Trade Log',
      mobileLabel: tradeLogCount > 0 ? `Log (${tradeLogCount})` : 'Trade Log',
      icon: ClipboardList
    },
    { id: 'settings', label: 'ตั้งค่าตัวกรอง', mobileLabel: 'ตั้งค่า', icon: SlidersHorizontal }
  ];

  return (
    <>
      {/* Top Header: compact on mobile (non-sticky so sticky height stays <15%), sticky 3-zone on md+ */}
      <header className="md:sticky md:top-0 z-30 bg-[#0b0f17]/95 backdrop-blur-md border-b border-slate-800/90">
        <div className="max-w-[1440px] mx-auto px-3.5 sm:px-4 lg:px-6 h-14 md:h-16 flex items-center justify-between gap-3 md:gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('terminal')}
            className="text-sm sm:text-base lg:text-lg font-bold tracking-tight text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            ME GOLD 99.99% Macro
          </button>

          {/* Zone 2: Desktop single-line text navigation (hidden on mobile; mobile uses bottom tab bar) */}
          <nav
            className="hidden md:flex items-center gap-6 overflow-x-auto"
            aria-label="Primary Navigation"
          >
            {navItems.map(item => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute left-0 right-0 bottom-0 h-0.5 bg-amber-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={onOpenTelegramModal}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 min-h-[40px] text-xs sm:text-sm font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            >
              <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span className="sm:hidden">Telegram</span>
              <span className="hidden sm:inline">ตั้งค่า Telegram</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Thumb Navigation Bar (5 evenly distributed >= 44px touch targets) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0b0f17]/95 backdrop-blur-md border-t border-slate-800/90"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="grid grid-cols-5 h-16">
          {navItems.map(item => {
            const active = activeTab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 transition-colors cursor-pointer ${
                  active ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <span className="absolute top-0 left-4 right-4 h-0.5 bg-amber-400 rounded-b" />
                )}
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-[11px] font-medium leading-none whitespace-nowrap truncate max-w-full">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
