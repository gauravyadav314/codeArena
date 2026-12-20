import React from 'react';
import { Swords, Code2, Trophy, UserCircle, Activity, Sun, Moon, LogIn, LogOut } from 'lucide-react';
import type { User } from '../types';

export type TabType = 'arena' | 'problems' | 'leaderboard' | 'profile' | 'telemetry';

interface NavbarProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  currentUser: User | null;
  onSignIn: () => void;
  onSignOut: () => void;
  backendStatus: 'healthy' | 'checking' | 'error';
  latency: number | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  matchCount?: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onTabChange,
  currentUser,
  onSignIn,
  onSignOut,
  backendStatus,
  latency,
  theme,
  onToggleTheme,
}) => {
  return (
    <header className="navbar">
      <div className="navbar-container">
        {/* Brand Logo */}
        <div className="logo-group" onClick={() => onTabChange('arena')} style={{ cursor: 'pointer' }}>
          <div className="logo-icon-wrap">
            <Swords className="logo-icon" size={22} />
          </div>
          <div className="logo-text">
            <span className="brand-name">Code<span className="brand-name-highlight">Arena</span></span>
            <span className="brand-badge">PRO DUELS</span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="nav-tabs">
          <button
            className={`nav-tab-btn ${activeTab === 'arena' ? 'active' : ''}`}
            onClick={() => onTabChange('arena')}
          >
            <Swords size={16} />
            <span>1v1 Arena</span>
            <span className="nav-live-dot" />
          </button>

          <button
            className={`nav-tab-btn ${activeTab === 'problems' ? 'active' : ''}`}
            onClick={() => onTabChange('problems')}
          >
            <Code2 size={16} />
            <span>Problems</span>
          </button>

          <button
            className={`nav-tab-btn ${activeTab === 'leaderboard' ? 'active' : ''}`}
            onClick={() => onTabChange('leaderboard')}
          >
            <Trophy size={16} />
            <span>Leaderboard</span>
          </button>

          <button
            className={`nav-tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => onTabChange('profile')}
          >
            <UserCircle size={16} />
            <span>Rating Profile</span>
          </button>

          <button
            className={`nav-tab-btn ${activeTab === 'telemetry' ? 'active' : ''}`}
            onClick={() => onTabChange('telemetry')}
          >
            <Activity size={16} />
            <span>Telemetry</span>
          </button>
        </nav>

        {/* Authenticated identity & API status */}
        <div className="nav-meta">
          {currentUser ? (
            <div className="auth-user-summary">
              {currentUser.avatarUrl ? (
                <img src={currentUser.avatarUrl} alt="" className="user-avatar-mini" />
              ) : (
                <div className="user-avatar-fallback">{currentUser.username[0]?.toUpperCase()}</div>
              )}
              <span className="auth-user-name">@{currentUser.username}</span>
              <button className="auth-nav-button" onClick={onSignOut} title="Sign out">
                <LogOut size={15} />
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <button className="auth-nav-button" onClick={onSignIn}>
              <LogIn size={15} />
              <span>Sign in</span>
            </button>
          )}

          {/* Dark / Light Mode Toggle Button */}
          <button
            className="theme-toggle-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle theme mode"
          >
            {theme === 'dark' ? (
              <Sun size={17} className="theme-icon sun" />
            ) : (
              <Moon size={17} className="theme-icon moon" />
            )}
            <span className="theme-toggle-text">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          {/* Backend Status indicator */}
          <div className={`status-pill ${backendStatus}`} id="navbar-status-indicator" title={latency ? `Latency: ${latency}ms` : undefined}>
            <span className="status-dot"></span>
            <span className="status-text">
              {backendStatus === 'healthy'
                ? latency ? `${latency}ms` : 'API Online'
                : backendStatus === 'checking'
                ? 'Connecting...'
                : 'Offline'}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};
