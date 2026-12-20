import React from 'react';
import { Database, Code2, Globe, Cpu, Check, AlertTriangle } from 'lucide-react';

type StackItem = {
  title: string;
  badge: string;
  icon: React.ReactNode;
  desc: string;
  detail: string;
  status: string;
  configured: boolean;
};

interface StackMatrixProps {
  prototypeMode?: boolean;
}

export const StackMatrix: React.FC<StackMatrixProps> = ({ prototypeMode = false }) => {
  const stackItems: StackItem[] = [
    {
      title: 'Frontend Client',
      badge: 'React 19 + Vite + TypeScript',
      icon: <Globe className="stack-icon text-cyan" size={20} />,
      desc: 'Same-origin /api requests are proxied by Vite during development. Account sessions use httpOnly cookies.',
      detail: 'Port 5173',
      status: 'Configured',
      configured: true,
    },
    {
      title: 'Backend API & Auth',
      badge: 'Node.js + Express + JWT',
      icon: <Cpu className="stack-icon text-indigo" size={20} />,
      desc: 'Validated API routes use verified cookie identity for protected match, profile, and judge actions.',
      detail: 'Port 5001',
      status: 'Configured',
      configured: true,
    },
    {
      title: 'Data Store',
      badge: prototypeMode ? 'In-memory prototype' : 'Prisma + SQLite',
      icon: <Database className="stack-icon text-emerald" size={20} />,
      desc: prototypeMode
        ? 'Seeded users, rooms, profile ratings, and submissions are held in API process memory and reset when it restarts.'
        : 'SQLite schema and migrations are checked in. Generate the Prisma client and apply migrations before running locally.',
      detail: prototypeMode ? 'Process memory (temporary)' : 'Local SQLite database',
      status: prototypeMode ? 'Prototype active' : 'Setup required',
      configured: prototypeMode,
    },
    {
      title: 'Judge Runners',
      badge: 'Docker: C++ / Python / Java',
      icon: <Code2 className="stack-icon text-amber" size={20} />,
      desc: 'Docker-backed runners use network and resource limits. JavaScript/TypeScript run in host child processes and are not sandboxed.',
      detail: 'Judge images required',
      status: 'Runtime dependency',
      configured: false,
    },
  ];

  return (
    <div className="card matrix-card">
      <div className="card-header">
        <div>
          <h2 className="card-title">CodeArena Architecture</h2>
          <p className="card-subtitle">Current implementation and the setup needed to run it</p>
        </div>
      </div>

      <div className="stack-grid">
        {stackItems.map((item) => (
          <div key={item.title} className={`stack-box ${item.configured ? 'verified' : 'planned'}`}>
            <div className="stack-box-top">
              <div className="stack-icon-wrapper">{item.icon}</div>
              <span className={`status-tag ${item.configured ? 'tag-green' : 'tag-amber'}`}>
                {item.configured ? <Check size={12} /> : <AlertTriangle size={12} />}
                {item.status}
              </span>
            </div>

            <h3 className="stack-item-title">{item.title}</h3>
            <span className="stack-item-badge">{item.badge}</span>
            <p className="stack-item-desc">{item.desc}</p>

            <div className="stack-box-footer">
              <span className="port-indicator">{item.detail}</span>
              {item.configured && <span className="verified-dot" title="Configured in this repository" />}
            </div>
          </div>
        ))}
      </div>

      <div className="next-steps-banner">
        <div className="banner-content">
          <span className="banner-badge">Security & Runtime Notes</span>
          <p>
            Use the Docker runners for untrusted C++, Python, and Java submissions. The JavaScript/TypeScript runner has host filesystem and network access. Match updates currently use polling; the judge queue is process-local.
          </p>
        </div>
      </div>
    </div>
  );
};
