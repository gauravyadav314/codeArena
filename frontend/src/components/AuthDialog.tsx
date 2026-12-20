import { useState, type FormEvent, type MouseEvent } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { api } from '../services/api';

type AuthMode = 'login' | 'register';

interface AuthDialogProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => Promise<void>;
}

export function AuthDialog({ open, onClose, onAuthenticated }: AuthDialogProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const closeIfBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (!busy && event.target === event.currentTarget) onClose();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        await api.login({ identifier: identifier.trim(), password });
      } else {
        await api.register({ username: username.trim(), email: email.trim(), password });
      }
      await onAuthenticated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Authentication failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const changeMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
  };

  return (
    <div className="modal-backdrop auth-backdrop" onMouseDown={closeIfBackdrop}>
      <section
        className="modal-content auth-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-dialog-title"
      >
        <div className="modal-header">
          <div>
            <div className="auth-dialog-kicker">
              <ShieldCheck size={15} />
              <span>Secure account access</span>
            </div>
            <h3 id="auth-dialog-title">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h3>
          </div>
          <button
            type="button"
            className="btn-close-modal"
            onClick={onClose}
            disabled={busy}
            aria-label="Close sign-in dialog"
          >
            <X size={20} />
          </button>
        </div>

        <p className="auth-dialog-description">
          {mode === 'login'
            ? 'Sign in to create rooms, join duels, and submit solutions.'
            : 'Create an account to compete and track your CodeArena progress.'}
        </p>

        <form onSubmit={submit}>
          {mode === 'login' ? (
            <div className="form-group">
              <label htmlFor="auth-identifier">Username or email</label>
              <input
                id="auth-identifier"
                className="input-field"
                autoComplete="username"
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                maxLength={254}
                required
                autoFocus
              />
            </div>
          ) : (
            <>
              <div className="form-group">
                <label htmlFor="auth-username">Username</label>
                <input
                  id="auth-username"
                  className="input-field"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  minLength={3}
                  maxLength={30}
                  pattern="[A-Za-z0-9_]+"
                  title="Use 3–30 letters, numbers, or underscores."
                  required
                  autoFocus
                />
              </div>
              <div className="form-group">
                <label htmlFor="auth-email">Email</label>
                <input
                  id="auth-email"
                  className="input-field"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  maxLength={254}
                  required
                />
              </div>
            </>
          )}

          <div className="form-group">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              className="input-field"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={mode === 'register' ? 8 : 1}
              maxLength={128}
              required
            />
          </div>

          {error && <p className="auth-error-message" role="alert">{error}</p>}

          <button className="auth-submit-button" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <p className="auth-mode-switch">
          {mode === 'login' ? 'New to CodeArena?' : 'Already have an account?'}{' '}
          <button
            type="button"
            onClick={() => changeMode(mode === 'login' ? 'register' : 'login')}
            disabled={busy}
          >
            {mode === 'login' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
      </section>
    </div>
  );
}
