import { BarChart3, Map as MapIcon, Receipt, Sparkles, Wallet } from 'lucide-react';
import { useExpenseStore } from '../context/ExpenseStoreContext';
import type { AppPage } from '../types/expense';

const NAV_ITEMS: { id: AppPage; label: string; mobileLabel: string; icon: typeof Receipt }[] = [
  { id: 'expenses', label: 'Expenses', mobileLabel: 'Expenses', icon: Receipt },
  { id: 'map', label: 'Map', mobileLabel: 'Map', icon: MapIcon },
  { id: 'tracker', label: 'Tracker', mobileLabel: 'Tracker', icon: BarChart3 },
  {
    id: 'recommendations',
    label: 'Budget Recommendation',
    mobileLabel: 'AI Picks',
    icon: Sparkles,
  },
];

export function Navbar() {
  const { activePage, setActivePage, expenses } = useExpenseStore();

  return (
    <header className="global-nav-shell" role="banner">
      <div className="global-nav-brand">
        <div className="brand-mark" aria-hidden="true">
          <Wallet size={17} />
        </div>
        <span className="global-nav-title">Map My Money</span>
      </div>

      <nav className="global-nav-list" aria-label="Primary navigation">
        {NAV_ITEMS.map(({ id, label, mobileLabel, icon: Icon }) => {
          const isActive = activePage === id;
          return (
            <button
              key={id}
              type="button"
              className={`global-nav-item ${isActive ? 'global-nav-item--active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActivePage(id)}
            >
              <Icon size={18} aria-hidden="true" />
              <span className="nav-label-desktop">{label}</span>
              <span className="nav-label-mobile">{mobileLabel}</span>
              {id === 'expenses' && (
                <span className="nav-count-badge tabular-nums">{expenses.length}</span>
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
