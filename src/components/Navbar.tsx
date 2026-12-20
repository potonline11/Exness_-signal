import React from 'react';
import { Send } from 'lucide-react';

export type AppTab = 'terminal' | 'tradelog' | 'settings';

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
  const navItems: Array<{ id: AppTab; label: string }> = [
    { id: 'terminal', label: 'Trading Terminal' },
    {
      id: 'tradelog',
      label: tradeLogCount > 0 ? `Trade Log (${tradeLogCount})` : 'Trade Log'
    },
    { id: 'settings', label: 'ตั้งค่าตัวกรอง' }
  ];

  return (
    <header className="sticky top-0 z-30 bg-[#0b0f17]/95 backdrop-blur-md border-b border-slate-800/90">
      <div className="max-w-[1440px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('terminal')}
          className="text-base sm:text-lg font-bold tracking-tight text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          ME GOLD 96.5% Scanner
        </button>

        {/* Zone 2: Clean single-line text navigation */}
        <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary Navigation">
          {navItems.map(item => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-white'
                    : 'text-slate-400 hover:text-slate-200'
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
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          >
            <Send className="w-4 h-4" />
            <span>ตั้งค่า Telegram</span>
          </button>
        </div>
      </div>
    </header>
  );
};
