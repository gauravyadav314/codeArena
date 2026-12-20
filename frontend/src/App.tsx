import { useState, useEffect, useCallback } from 'react';
import { Navbar, type TabType } from './components/Navbar';
import { AuthDialog } from './components/AuthDialog';
import { ArenaBattleView } from './components/ArenaBattleView';
import { ProblemsView } from './components/ProblemsView';
import { LeaderboardView } from './components/LeaderboardView';
import { ProfileView } from './components/ProfileView';
import { TelemetryView } from './components/TelemetryView';
import type { HealthResponse } from './components/HealthProbeCard';
import type { User } from './types';
import { api } from './services/api';
import './App.css';

const COPYRIGHT_YEAR = new Date().getFullYear();

export function App() {
  const [activeTab, setActiveTab] = useState<TabType>('arena');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);

  // Theme state: dark / light
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('codearena_theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('codearena_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Health and connectivity state
  const [healthData, setHealthData] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [latency, setLatency] = useState<number | null>(null);

  const apiUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

  const checkHealth = useCallback(async () => {
    const startTime = performance.now();

    try {
      const response = await fetch(`${apiUrl}/api/health`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
      });

      const elapsed = Math.round(performance.now() - startTime);
      setLatency(elapsed);

      if (!response.ok) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }

      const data = (await response.json()) as HealthResponse;
      setHealthData(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown network error';
      setError(message);
      setHealthData(null);
    } finally {
      setLoading(false);
    }
  }, [apiUrl]);

  const refreshHealth = useCallback(() => {
    setLoading(true);
    setError(null);
    void checkHealth();
  }, [checkHealth]);

  const refreshSession = useCallback(async () => {
    try {
      const session = await api.getSession();
      const profile = await api.getUser(session.data.username);
      if (!profile.success || profile.data.id !== session.data.id) {
        throw new Error('Could not load the signed-in profile.');
      }
      setCurrentUser(profile.data);
      return true;
    } catch {
      setCurrentUser(null);
      return false;
    }
  }, []);

  const handleAuthenticated = useCallback(async () => {
    const authenticated = await refreshSession();
    if (!authenticated) {
      throw new Error('Sign-in completed, but the session could not be loaded. Please try again.');
    }
    setAuthDialogOpen(false);
  }, [refreshSession]);

  const handleSignOut = async () => {
    try {
      await api.logout();
      setCurrentUser(null);
    } catch (err) {
      console.error('Sign-out failed:', err);
    }
  };

  useEffect(() => {
    void checkHealth();
    void refreshSession();
  }, [checkHealth, refreshSession]);

  const handleChallengeUser = async (_targetUsername: string) => {
    if (!currentUser) {
      setAuthDialogOpen(true);
      return;
    }
    try {
      // Create a room for the authenticated user; opponents join using their own session.
      const matchRes = await api.createMatch({ durationSeconds: 900 });
      if (matchRes.success) setActiveTab('arena');
    } catch (err) {
      console.error('Challenge failed:', err);
      setActiveTab('arena');
    }
  };

  const handleChallengeProblem = async (problemId: string) => {
    if (!currentUser) {
      setAuthDialogOpen(true);
      return;
    }
    try {
      await api.createMatch({
        problemId,
        durationSeconds: 900,
      });
      setActiveTab('arena');
    } catch (err) {
      console.error('Problem duel match creation failed:', err);
      setActiveTab('arena');
    }
  };

  const backendStatus: 'healthy' | 'checking' | 'error' = loading
    ? 'checking'
    : error
    ? 'error'
    : 'healthy';

  return (
    <div className="app-container">
      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        currentUser={currentUser}
        onSignIn={() => setAuthDialogOpen(true)}
        onSignOut={handleSignOut}
        backendStatus={backendStatus}
        latency={latency}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <main className="main-content">
        {activeTab === 'arena' && (
          <ArenaBattleView
            currentUser={currentUser}
            onRefreshUsers={refreshSession}
            onRequestAuth={() => setAuthDialogOpen(true)}
          />
        )}

        {activeTab === 'problems' && (
          <ProblemsView
            currentUser={currentUser}
            onChallengeProblem={handleChallengeProblem}
            onRequestAuth={() => setAuthDialogOpen(true)}
          />
        )}

        {activeTab === 'leaderboard' && (
          <LeaderboardView
            currentUser={currentUser}
            onChallengeUser={handleChallengeUser}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            currentUser={currentUser}
            onProfileUpdated={refreshSession}
            onRequestAuth={() => setAuthDialogOpen(true)}
          />
        )}

        {activeTab === 'telemetry' && (
          <TelemetryView
            healthData={healthData}
            loading={loading}
            error={error}
            latency={latency}
            onRefresh={refreshHealth}
            apiUrl={apiUrl}
          />
        )}
      </main>

      <AuthDialog
        open={authDialogOpen}
        onClose={() => setAuthDialogOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <footer className="footer">
        <div className="footer-content">
          <p>© {COPYRIGHT_YEAR} CodeArena. Unified Competitive Coding &amp; Real-Time Arena.</p>
          <div className="footer-links">
            <span className="footer-tag">Frontend: Vite + React 19</span>
            <span className="footer-separator">•</span>
            <span className="footer-tag">Backend: Express + TypeScript</span>
            <span className="footer-separator">•</span>
            <span className="footer-tag">Database: Prisma SQLite</span>
            <span className="footer-separator">•</span>
            <span className="footer-tag">Docker isolation: C++ / Python / Java</span>
            <span className="footer-separator">•</span>
            <span className="footer-tag">JavaScript / TypeScript is not sandboxed</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
