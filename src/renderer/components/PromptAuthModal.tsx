import React, { useEffect, useState } from 'react';
import { GitFork, KeyRound, Server, ShieldAlert, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const PromptAuthModal: React.FC = () => {
  const authPrompt = useAppStore((s) => s.authPrompt);
  const hostKeyPrompt = useAppStore((s) => s.hostKeyPrompt);
  const closeAuthPrompt = useAppStore((s) => s.closeAuthPrompt);
  const closeHostKeyPrompt = useAppStore((s) => s.closeHostKeyPrompt);
  const runConnect = useAppStore((s) => s.runConnect);

  const [secret, setSecret] = useState('');

  useEffect(() => {
    if (authPrompt) setSecret('');
  }, [authPrompt]);

  useEffect(() => {
    if (!authPrompt && !hostKeyPrompt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (authPrompt) closeAuthPrompt();
        if (hostKeyPrompt) closeHostKeyPrompt();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authPrompt, hostKeyPrompt, closeAuthPrompt, closeHostKeyPrompt]);

  if (authPrompt) {
    const { target } = authPrompt;
    const isPassphrase = target.authType === 'privateKey';

    const submit = (e: React.FormEvent) => {
      e.preventDefault();
      if (!secret) return;

      const req = { ...authPrompt.request };
      if (target.isJumpHost && req.jumpHosts && req.jumpHosts[target.hopIndex]) {
        const updatedJumps = req.jumpHosts.map((j, idx) =>
          idx === target.hopIndex
            ? { ...j, ...(isPassphrase ? { passphrase: secret } : { password: secret }) }
            : j,
        );
        req.jumpHosts = updatedJumps;
      } else if (isPassphrase) {
        req.passphrase = secret;
      } else {
        req.password = secret;
      }

      closeAuthPrompt();
      void runConnect(req);
    };

    return (
      <div className="modal-backdrop" onMouseDown={closeAuthPrompt}>
        <form
          className="modal modal-sm"
          onMouseDown={(e) => e.stopPropagation()}
          onSubmit={submit}
        >
          <div className="modal-header">
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <KeyRound size={15} color="#60a5fa" />
              {isPassphrase ? '输入私钥密码 (Passphrase)' : '输入 SSH 登录密码'}
            </span>
            <button type="button" className="icon-btn" onClick={closeAuthPrompt}>
              <X size={15} />
            </button>
          </div>
          <div className="modal-body">
            <div className="hop-target-pill">
              {target.isJumpHost ? (
                <GitFork size={14} color="#f59e0b" />
              ) : (
                <Server size={14} color="#60a5fa" />
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>
                  {target.label}
                  {!target.isJumpHost && authPrompt.title ? ` · ${authPrompt.title}` : ''}
                </div>
                <div style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)', color: 'var(--text-2)' }}>
                  {target.username}@{target.host}:{target.port}
                </div>
              </div>
            </div>

            {authPrompt.error && (
              <div className="sftp-error" style={{ margin: 0 }}>
                {authPrompt.error}
              </div>
            )}

            <div className="field">
              <label>{isPassphrase ? '私钥解锁密码 (Passphrase)' : '登录密码'}</label>
              <input
                type="password"
                className="input"
                autoFocus
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder={isPassphrase ? '请输入私钥 Passphrase' : '请输入登录密码'}
              />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn" onClick={closeAuthPrompt}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={!secret}>
              继续连接
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (hostKeyPrompt) {
    const { info, request } = hostKeyPrompt;
    return (
      <div className="modal-backdrop" onMouseDown={closeHostKeyPrompt}>
        <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fbbf24' }}>
              <ShieldAlert size={16} />
              服务器主机指纹已变更
            </span>
            <button type="button" className="icon-btn" onClick={closeHostKeyPrompt}>
              <X size={15} />
            </button>
          </div>
          <div className="modal-body">
            <div style={{ color: 'var(--text-2)', fontSize: 12.5 }}>
              {info.hopLabel ? <strong>{info.hopLabel} </strong> : null}
              主机 <code style={{ color: 'var(--text-1)' }}>{info.hostKeyId}</code> 的 SSH 主机指纹与上次记录不一致。如果服务器刚刚重装系统或更换密钥，你可以选择信任新指纹继续连接。
            </div>
            <div className="monitor-card" style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
              <div>
                <span style={{ color: 'var(--text-3)' }}>原指纹：</span>
                <span>{info.expectedFingerprint}</span>
              </div>
              <div>
                <span style={{ color: 'var(--amber)' }}>新指纹：</span>
                <span>{info.actualFingerprint}</span>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn" onClick={closeHostKeyPrompt}>
              取消连接
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                closeHostKeyPrompt();
                const prevAccepted = request.acceptChangedHostKeyHosts ?? [];
                void runConnect({
                  ...request,
                  acceptChangedHostKeyHosts: Array.from(new Set([...prevAccepted, info.hostKeyId])),
                });
              }}
            >
              信任新指纹并继续
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
