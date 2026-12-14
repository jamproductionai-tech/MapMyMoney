import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { loadMapEnvConfig } from './config/mapEnv';
import { ExpenseStoreProvider, useExpenseStore } from './context/ExpenseStoreContext';
import { Navbar } from './components/Navbar';
import { ExpensesPage } from './components/ExpensesPage';
import { MapPage } from './components/MapPage';
import { TrackerPage } from './components/TrackerPage';
import { BudgetRecommendationPage } from './components/BudgetRecommendationPage';

function EnvErrorFallback({ message, missingKeys }: { message: string; missingKeys: string[] }) {
  return (
    <main className="env-error-screen" role="alert">
      <div className="env-error-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--danger-fg)', marginBottom: 12 }}>
          <AlertTriangle size={22} aria-hidden="true" />
          <h1 style={{ margin: 0, fontSize: 'var(--text-xl)', fontFamily: 'var(--font-display)' }}>
            Map Environment Not Configured
          </h1>
        </div>
        <p style={{ margin: '0 0 12px', color: 'var(--ink-secondary)', fontSize: 'var(--text-sm)' }}>{message}</p>
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--surface-subtle)',
            border: '1px solid var(--border-hairline)',
            fontSize: 'var(--text-xs)',
          }}
        >
          <strong style={{ display: 'block', marginBottom: 6 }}>Required keys:</strong>
          <ul style={{ margin: 0, paddingLeft: 18 }} className="mono-num">
            {missingKeys.map((key) => (
              <li key={key}>{key}</li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}

function ActivePageRouter({ envConfig }: { envConfig: Extract<ReturnType<typeof loadMapEnvConfig>, { ok: true }>['config'] }) {
  const { activePage } = useExpenseStore();

  return (
    <div className="workspace-shell">
      <Navbar />
      <main className="workspace-main">
        {activePage === 'expenses' && <ExpensesPage />}
        {activePage === 'map' && <MapPage envConfig={envConfig} />}
        {activePage === 'tracker' && <TrackerPage />}
        {activePage === 'recommendations' && <BudgetRecommendationPage envConfig={envConfig} />}
      </main>
    </div>
  );
}

export function App() {
  const envResult = useMemo(() => loadMapEnvConfig(), []);

  if (!envResult.ok) {
    return <EnvErrorFallback message={envResult.message} missingKeys={envResult.missingKeys} />;
  }

  return (
    <ExpenseStoreProvider>
      <ActivePageRouter envConfig={envResult.config} />
    </ExpenseStoreProvider>
  );
}

export default App;
