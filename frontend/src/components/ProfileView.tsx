import React, { useState, useEffect, useCallback } from 'react';
import {
  Trophy,
  Flame,
  Swords,
  RefreshCw,
  Code2,
  CheckCircle2,
  XCircle,
  Clock,
  Shield,
} from 'lucide-react';
import type { User, Submission } from '../types';
import { api } from '../services/api';

const RATING_TIER_THRESHOLDS = [
  { name: 'Apprentice', rating: 1200 },
  { name: 'Specialist', rating: 1400 },
  { name: 'Expert', rating: 1600 },
  { name: 'Master', rating: 1900 },
  { name: 'Grandmaster', rating: 2100 },
];

interface ProfileViewProps {
  currentUser: User | null;
  onProfileUpdated: () => void;
  onRequestAuth: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  onProfileUpdated,
  onRequestAuth,
}) => {
  const [profileUser, setProfileUser] = useState<User | null>(null);
  const [showSyncModal, setShowSyncModal] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);

  // Form states for sync
  const [lcUsername, setLcUsername] = useState<string>('');
  const [lcRating, setLcRating] = useState<number>(0);
  const [lcSolved, setLcSolved] = useState<number>(0);
  const [cfHandle, setCfHandle] = useState<string>('');
  const [cfRating, setCfRating] = useState<number>(0);
  const [ccHandle, setCcHandle] = useState<string>('');
  const [ccRating, setCcRating] = useState<number>(0);

  const populateProfileForm = useCallback((user: User) => {
    setProfileUser(user);
    const p = user.profile;
    setLcUsername(p?.leetcodeUsername || '');
    setLcRating(p?.leetcodeRating ?? 0);
    setLcSolved(p?.leetcodeSolved ?? 0);
    setCfHandle(p?.codeforcesHandle || '');
    setCfRating(p?.codeforcesRating ?? 0);
    setCcHandle(p?.codechefHandle || '');
    setCcRating(p?.codechefRating ?? 0);
  }, []);

  const fetchFullProfile = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await api.getUser(currentUser.username);
      populateProfileForm(res.success ? res.data : currentUser);
    } catch (err) {
      console.error('Failed to load profile:', err);
      populateProfileForm(currentUser);
    }
  }, [currentUser, populateProfileForm]);

  useEffect(() => {
    void fetchFullProfile();
  }, [fetchFullProfile]);

  const handleSyncSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequestAuth();
      return;
    }
    if (!profileUser || profileUser.id !== currentUser.id) return;
    setSyncing(true);
    try {
      const res = await api.syncProfile({
        leetcodeUsername: lcUsername,
        leetcodeRating: Number(lcRating),
        leetcodeSolved: Number(lcSolved),
        codeforcesHandle: cfHandle,
        codeforcesRating: Number(cfRating),
        codechefHandle: ccHandle,
        codechefRating: Number(ccRating),
      });

      if (res.success) {
        setShowSyncModal(false);
        await fetchFullProfile();
        onProfileUpdated();
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Platform rating update failed');
    } finally {
      setSyncing(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="empty-state">
        <p>Sign in to view your rating profile and update your platform stats.</p>
        <button className="btn-sync-platforms" onClick={onRequestAuth}>Sign in</button>
      </div>
    );
  }

  const profileReady = profileUser?.id === currentUser.id;
  const u = profileReady ? profileUser : currentUser;

  const p = u.profile;
  const totalMatches = u.wins + u.losses + u.draws;
  const winRate = totalMatches > 0 ? Math.round((u.wins / totalMatches) * 100) : 0;
  const solvedTotal = p?.leetcodeSolved ?? 0;
  const solvedShare = (count: number) => solvedTotal > 0
    ? Math.min(100, Math.round((count / solvedTotal) * 100))
    : 0;
  let currentTierFloor = 0;
  for (const tier of RATING_TIER_THRESHOLDS) {
    if (u.arenaRating < tier.rating) break;
    currentTierFloor = tier.rating;
  }
  const nextTier = RATING_TIER_THRESHOLDS.find((tier) => u.arenaRating < tier.rating);
  const tierProgress = nextTier
    ? Math.min(100, Math.max(0, Math.round(((u.arenaRating - currentTierFloor) / (nextTier.rating - currentTierFloor)) * 100)))
    : 100;

  return (
    <div className="profile-page-container">
      {/* Top Banner & Header Card */}
      <div className="profile-hero-card">
        <div className="profile-avatar-wrap">
          {u.avatarUrl ? (
            <img src={u.avatarUrl} alt={u.username} className="profile-avatar-large" />
          ) : (
            <div className="profile-avatar-fallback">{u.username[0]?.toUpperCase()}</div>
          )}
          <div className="avatar-rank-halo" />
        </div>

        <div className="profile-primary-details">
          <div className="profile-name-row">
            <h1 className="profile-name">{u.name || u.username}</h1>
            <span className={`tier-badge ${u.ratingTier.toLowerCase().replace(/\s+/g, '-')}`}>
              {u.ratingTier}
            </span>
          </div>
          <span className="profile-handle">
            @{u.username} • Joined {new Date(u.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
          </span>
          <p className="profile-bio">
            {u.bio || 'Full-Stack Developer & Algorithmic Duelist on CodeArena.'}
          </p>

          <div className="profile-metrics-row">
            <div className="metric-badge">
              <Trophy size={16} className="text-amber" />
              <span>{u.arenaRating} Arena ELO</span>
            </div>
            <div className="metric-badge">
              <Swords size={16} className="text-rose" />
              <span>{u.wins}W - {u.losses}L ({winRate}% Win Rate)</span>
            </div>
            <div className="metric-badge">
              <Flame size={16} className="text-amber" />
              <span>{u.streak} Win Streak</span>
            </div>
          </div>
        </div>

        <div className="profile-hero-action">
          <button
            className="btn-sync-platforms"
            onClick={() => profileReady && setShowSyncModal(true)}
            disabled={!profileReady}
          >
            <RefreshCw size={16} />
            <span>{profileReady ? 'Edit Platform Ratings' : 'Loading profile…'}</span>
          </button>
        </div>
      </div>

      {/* Multi-Platform Aggregated Matrix */}
      <div className="profile-platform-matrix">
        {/* LeetCode Card */}
        <div className="platform-card leetcode-card">
          <div className="card-top">
            <div className="platform-brand">
              <span className="brand-dot lc-dot" />
              <span className="brand-title">LeetCode</span>
            </div>
            <span className="handle-tag">@{p?.leetcodeUsername || 'not_connected'}</span>
          </div>

          <div className="card-rating-section">
            <span className="platform-rating-val">{p?.leetcodeRating || 0}</span>
            <span className="platform-rating-lbl">Contest Rating</span>
          </div>

          <div className="solved-progress-section">
            <div className="solved-total-row">
              <span>Solved Problems</span>
              <span className="solved-num">{p?.leetcodeSolved || 0}</span>
            </div>

            <div className="breakdown-bars">
              <div className="bar-item">
                <div className="bar-labels">
                  <span className="easy-lbl">Easy</span>
                  <span>{p?.leetcodeEasy ?? 0}</span>
                </div>
                <div className="progress-bg">
                  <div className="progress-fill easy" style={{ width: `${solvedShare(p?.leetcodeEasy ?? 0)}%` }} />
                </div>
              </div>

              <div className="bar-item">
                <div className="bar-labels">
                  <span className="med-lbl">Medium</span>
                  <span>{p?.leetcodeMedium ?? 0}</span>
                </div>
                <div className="progress-bg">
                  <div className="progress-fill medium" style={{ width: `${solvedShare(p?.leetcodeMedium ?? 0)}%` }} />
                </div>
              </div>

              <div className="bar-item">
                <div className="bar-labels">
                  <span className="hard-lbl">Hard</span>
                  <span>{p?.leetcodeHard ?? 0}</span>
                </div>
                <div className="progress-bg">
                  <div className="progress-fill hard" style={{ width: `${solvedShare(p?.leetcodeHard ?? 0)}%` }} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Codeforces Card */}
        <div className="platform-card codeforces-card">
          <div className="card-top">
            <div className="platform-brand">
              <span className="brand-dot cf-dot" />
              <span className="brand-title">Codeforces</span>
            </div>
            <span className="handle-tag">@{p?.codeforcesHandle || 'not_connected'}</span>
          </div>

          <div className="card-rating-section">
            <span className="platform-rating-val text-cyan">{p?.codeforcesRating || 0}</span>
            <span className="platform-rating-lbl">Division Rating</span>
          </div>

          <div className="cf-stats-box">
            <div className="cf-stat-row">
              <span className="cf-stat-name">Official Rank</span>
              <span className="cf-stat-val">{p?.codeforcesRank || 'Unranked'}</span>
            </div>
            <div className="cf-stat-row">
              <span className="cf-stat-name">Peak Rating</span>
              <span className="cf-stat-val">{p?.codeforcesMaxRating || p?.codeforcesRating || 0}</span>
            </div>
            <div className="cf-stat-row">
              <span className="cf-stat-name">Data source</span>
              <span className="cf-stat-val">{p?.codeforcesHandle ? 'User-entered' : 'No profile data'}</span>
            </div>
          </div>
        </div>

        {/* CodeChef Card */}
        <div className="platform-card codechef-card">
          <div className="card-top">
            <div className="platform-brand">
              <span className="brand-dot cc-dot" />
              <span className="brand-title">CodeChef</span>
            </div>
            <span className="handle-tag">@{p?.codechefHandle || 'not_connected'}</span>
          </div>

          <div className="card-rating-section">
            <span className="platform-rating-val text-amber">{p?.codechefRating || 0}</span>
            <span className="platform-rating-lbl">Contest Rating</span>
          </div>

          <div className="cf-stats-box">
            <div className="cf-stat-row">
              <span className="cf-stat-name">Stars Tier</span>
              <span className="cf-stat-val text-amber font-bold">{p?.codechefStars || 'Unrated'}</span>
            </div>
            <div className="cf-stat-row">
              <span className="cf-stat-name">Handle status</span>
              <span className="cf-stat-val">{p?.codechefHandle ? 'Added' : 'Not added'}</span>
            </div>
            <div className="cf-stat-row">
              <span className="cf-stat-name">Data source</span>
              <span className="cf-stat-val">{p?.codechefHandle ? 'User-entered' : 'No profile data'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Unified Composite Rating Explainer Box */}
      <div className="composite-explainer-card">
        <div className="explainer-left">
          <div className="explainer-icon-circle">
            <Shield size={24} className="text-cyan" />
          </div>
          <div>
            <h3>Unified Platform Composite Score: {p?.compositeScore ?? u.arenaRating}</h3>
            <p>
              Weighted average of non-zero manually entered ratings; no ratings use the 1200 baseline:
              <code> LeetCode × 0.35 + Codeforces × 0.45 + CodeChef × 0.20</code>
            </p>
          </div>
        </div>

        <div className="tier-progress-preview">
          <div className="tier-label-row">
            <span>Current Tier: <strong>{u.ratingTier}</strong></span>
              <span>
                {nextTier
                  ? <>Next: <strong>{nextTier.name} ({nextTier.rating})</strong></>
                  : <strong>Top tier reached</strong>}
              </span>
          </div>
          <div className="progress-bg">
            <div
              className="progress-fill composite"
              style={{ width: `${tierProgress}%` }}
            />
          </div>
        </div>
      </div>

      {/* Recent Submissions History */}
      <div className="submissions-history-section">
        <div className="section-header-row">
          <div>
            <h2>Recent Submissions</h2>
            <p>Latest public practice attempts and submissions from completed matches</p>
          </div>
        </div>

        {u.submissions && u.submissions.length > 0 ? (
          <div className="submissions-table-wrap">
            <table className="submissions-table">
              <thead>
                <tr>
                  <th>Problem</th>
                  <th>Language</th>
                  <th>Status</th>
                  <th>Tests Passed</th>
                  <th>Runtime</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {u.submissions.map((sub: Submission) => (
                  <tr key={sub.id}>
                    <td className="sub-problem-title">
                      {sub.problem?.title || 'Competitive Problem'}
                    </td>
                    <td>
                      <span className="lang-chip">{sub.language}</span>
                    </td>
                    <td>
                      <span className={`sub-status-pill ${sub.status.toLowerCase()}`}>
                        {sub.status === 'ACCEPTED' ? (
                          <CheckCircle2 size={13} className="text-emerald" />
                        ) : (
                          <XCircle size={13} className="text-rose" />
                        )}
                        <span>{sub.status}</span>
                      </span>
                    </td>
                    <td>
                      {sub.passedCount} / {sub.totalCount}
                    </td>
                    <td>
                      <span className="runtime-tag">
                        <Clock size={12} /> {sub.runtimeMs}ms
                      </span>
                    </td>
                    <td className="sub-time">
                      {new Date(sub.submittedAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-submissions-card">
            <Code2 size={36} className="text-dim" />
            <p>No recent submissions yet. Jump into an arena match to start competing!</p>
          </div>
        )}
      </div>

      {/* Modal: Sync Platforms */}
      {showSyncModal && (
        <div className="modal-backdrop">
          <div className="modal-content">
            <div className="modal-header">
              <h3>Edit Platform Handles &amp; Ratings</h3>
              <button className="btn-close-modal" onClick={() => setShowSyncModal(false)}>
                ✕
              </button>
            </div>

            <p className="profile-edit-note">
              Enter your current stats manually. CodeArena does not fetch or verify ratings from these platforms.
            </p>
            <form onSubmit={handleSyncSubmit}>
              <div className="form-section-header">LeetCode Profile</div>
              <div className="form-row-2">
                <div className="form-group">
                  <label>Username</label>
                  <input
                    type="text"
                    className="input-field"
                    value={lcUsername}
                    onChange={(e) => setLcUsername(e.target.value)}
                    placeholder="e.g. gaurav_algo"
                  />
                </div>
                <div className="form-group">
                  <label>Contest Rating</label>
                  <input
                    type="number"
                    className="input-field"
                    value={lcRating}
                    onChange={(e) => setLcRating(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="form-section-header">Codeforces Profile</div>
              <div className="form-row-2">
                <div className="form-group">
                  <label>Handle</label>
                  <input
                    type="text"
                    className="input-field"
                    value={cfHandle}
                    onChange={(e) => setCfHandle(e.target.value)}
                    placeholder="e.g. gaurav_cf"
                  />
                </div>
                <div className="form-group">
                  <label>Rating</label>
                  <input
                    type="number"
                    className="input-field"
                    value={cfRating}
                    onChange={(e) => setCfRating(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="form-section-header">CodeChef Profile</div>
              <div className="form-row-2">
                <div className="form-group">
                  <label>Handle</label>
                  <input
                    type="text"
                    className="input-field"
                    value={ccHandle}
                    onChange={(e) => setCcHandle(e.target.value)}
                    placeholder="e.g. gaurav_cc"
                  />
                </div>
                <div className="form-group">
                  <label>Rating</label>
                  <input
                    type="number"
                    className="input-field"
                    value={ccRating}
                    onChange={(e) => setCcRating(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-cancel"
                  onClick={() => setShowSyncModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-create-submit" disabled={syncing}>
                  {syncing ? 'Recalculating Ratings...' : 'Save & Recalculate Composite ELO'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
