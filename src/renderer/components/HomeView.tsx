import React, { useMemo, useState } from 'react';
import { Clock, Edit3, FileCode2, FileUp, FolderKey, GitFork, Keyboard, Plus, Server, Trash2, Zap } from 'lucide-react';
import { formatDateTime } from '../../shared/format';
import type { AuthType, JumpHostInput } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';

export const HomeView: React.FC = () => {
  const sessions = useAppStore((s) => s.sessions);
  const quickConnect = useAppStore((s) => s.quickConnect);
  const connectSession = useAppStore((s) => s.connectSession);
  const openSessionModal = useAppStore((s) => s.openSessionModal);
  const importSshConfig = useAppStore((s) => s.importSshConfig);
  const setMobaImportModalOpen = useAppStore((s) => s.setMobaImportModalOpen);
  const setClearSessionsConfirmOpen = useAppStore((s) => s.setClearSessionsConfirmOpen);

  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [authType, setAuthType] = useState<AuthType>('password');
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [saveAsSession, setSaveAsSession] = useState(true);
  const [saveSecret, setSaveSecret] = useState(true);
  const [sessionName, setSessionName] = useState('');

  // Quick Jump Host toggle
  const [useJump, setUseJump] = useState(false);
  const [jumpSessionId, setJumpSessionId] = useState('');
  const [jumpHost, setJumpHost] = useState('');
  const [jumpPort, setJumpPort] = useState('22');
  const [jumpUser, setJumpUser] = useState('root');
  const [jumpAuthType, setJumpAuthType] = useState<AuthType>('password');
  const [jumpPassword, setJumpPassword] = useState('');
  const [jumpKeyPath, setJumpKeyPath] = useState('');

  const [error, setError] = useState('');

  const recentSessions = useMemo(() => {
    return sessions
      .slice()
      .sort((a, b) => (b.lastConnectedAt ?? 0) - (a.lastConnectedAt ?? 0) || a.name.localeCompare(b.name));
  }, [sessions]);

  const handleHostChange = (val: string) => {
    const match = /^([^@\s]+)@([^\s:]+)(?::(\d+))?$/.exec(val.trim());
    if (match) {
      setUsername(match[1]);
      setHost(match[2]);
      if (match[3]) setPort(match[3]);
    } else {
      setHost(val);
    }
  };

  const handleJumpHostChange = (val: string) => {
    const match = /^([^@\s]+)@([^\s:]+)(?::(\d+))?$/.exec(val.trim());
    if (match) {
      setJumpUser(match[1]);
      setJumpHost(match[2]);
      if (match[3]) setJumpPort(match[3]);
    } else {
      setJumpHost(val);
    }
  };

  const pickKey = async (setter: (p: string) => void) => {
    const picked = await window.nextTerm.pickPrivateKeyFile();
    if (picked) setter(picked);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const h = host.trim();
    const u = username.trim();
    const p = Number(port);
    if (!h) {
      setError('请输入主机地址 (IP 或域名)');
      return;
    }
    if (!u) {
      setError('请输入用户名');
      return;
    }
    if (!Number.isInteger(p) || p < 1 || p > 65535) {
      setError('端口范围应为 1 - 65535');
      return;
    }
    if (authType === 'privateKey' && !privateKeyPath.trim()) {
      setError('请选择 SSH 私钥文件');
      return;
    }

    let jumpHosts: JumpHostInput[] | undefined;
    if (useJump) {
      if (jumpSessionId) {
        const picked = sessions.find((s) => s.id === jumpSessionId);
        if (!picked) {
          setError('所选跳板机会话不存在');
          return;
        }
        jumpHosts = [
          {
            sessionId: picked.id,
            label: picked.name,
            host: picked.host,
            port: picked.port,
            username: picked.username,
            authType: picked.authType,
            saveSecret: picked.saveSecret,
            privateKeyPath: picked.privateKeyPath,
          },
        ];
      } else {
        const jh = jumpHost.trim();
        const ju = jumpUser.trim();
        const jp = Number(jumpPort);
        if (!jh || !ju) {
          setError('请填写跳板机主机地址和用户名');
          return;
        }
        if (!Number.isInteger(jp) || jp < 1 || jp > 65535) {
          setError('跳板机端口号无效');
          return;
        }
        if (jumpAuthType === 'privateKey' && !jumpKeyPath.trim()) {
          setError('请选择跳板机私钥文件');
          return;
        }
        jumpHosts = [
          {
            host: jh,
            port: jp,
            username: ju,
            authType: jumpAuthType,
            saveSecret: Boolean(saveSecret),
            password: jumpAuthType === 'password' ? jumpPassword || undefined : undefined,
            privateKeyPath: jumpAuthType === 'privateKey' ? jumpKeyPath.trim() : undefined,
          },
        ];
      }
    }

    await quickConnect({
      host: h,
      port: p,
      username: u,
      authType,
      password: authType === 'password' ? password || undefined : undefined,
      privateKeyPath: authType === 'privateKey' ? privateKeyPath.trim() : undefined,
      passphrase: authType === 'privateKey' ? passphrase || undefined : undefined,
      jumpHosts,
      saveAsSession,
      saveSecret,
      sessionName: sessionName.trim() || undefined,
    });
  };

  return (
    <div className="home-view">
      <div className="home-container">
        <div className="home-hero">
          <div>
            <h1>欢迎使用 NextTerm</h1>
            <p>轻量级 SSH 终端 · 多标签与跳板机管理 · 实时服务器监控 · SFTP 在线编辑与传输</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="btn"
              onClick={() => setMobaImportModalOpen(true)}
              title="直接读取本机 MobaXterm.ini 或选择导出的 .mxtsessions 文件批量导入"
            >
              <FileUp size={14} color="#4ade80" />
              导入 MobaXterm
            </button>
            <button
              className="btn"
              onClick={() => void importSshConfig()}
              title="自动解析并导入本机 ~/.ssh/config 中配置的服务器与跳板机"
            >
              <FileCode2 size={14} color="#38bdf8" />
              导入 ~/.ssh/config
            </button>
            <button className="btn btn-primary" onClick={() => openSessionModal()}>
              <Plus size={14} />
              新建保存会话
            </button>
          </div>
        </div>

        <form className="card" onSubmit={(e) => void handleSubmit(e)}>
          <h2 className="card-title">
            <Zap size={15} color="#60a5fa" />
            快速连接 SSH 服务器
          </h2>

          {error && (
            <div className="sftp-error" style={{ margin: '0 0 12px' }}>
              {error}
            </div>
          )}

          <div className="form-grid">
            <div className="field" style={{ gridColumn: 'span 6' }}>
              <label>主机地址（支持直接粘贴 user@host:port）</label>
              <input
                className="input input-mono"
                value={host}
                onChange={(e) => handleHostChange(e.target.value)}
                placeholder="192.168.1.100 或 root@192.168.1.100:22"
              />
            </div>

            <div className="field" style={{ gridColumn: 'span 2' }}>
              <label>端口</label>
              <input
                className="input input-mono"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="22"
              />
            </div>

            <div className="field" style={{ gridColumn: 'span 4' }}>
              <label>用户名</label>
              <input
                className="input input-mono"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="root"
              />
            </div>

            <div className="field" style={{ gridColumn: 'span 4' }}>
              <label>认证方式</label>
              <select
                className="select"
                value={authType}
                onChange={(e) => setAuthType(e.target.value as AuthType)}
              >
                <option value="password">密码认证</option>
                <option value="privateKey">私钥认证</option>
              </select>
            </div>

            {authType === 'password' ? (
              <div className="field" style={{ gridColumn: 'span 8' }}>
                <label>登录密码（留空则连接时弹窗输入）</label>
                <input
                  type="password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入 SSH 密码"
                />
              </div>
            ) : (
              <>
                <div className="field" style={{ gridColumn: 'span 5' }}>
                  <label>私钥文件</label>
                  <div className="input-row">
                    <input
                      className="input input-mono"
                      value={privateKeyPath}
                      onChange={(e) => setPrivateKeyPath(e.target.value)}
                      placeholder="~/.ssh/id_ed25519"
                    />
                    <button type="button" className="btn" onClick={() => void pickKey(setPrivateKeyPath)}>
                      <FolderKey size={13} />
                      选择
                    </button>
                  </div>
                </div>
                <div className="field" style={{ gridColumn: 'span 3' }}>
                  <label>私钥密码（可选）</label>
                  <input
                    type="password"
                    className="input"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Passphrase"
                  />
                </div>
              </>
            )}

            {/* Jump Host Quick Panel */}
            <div className="field" style={{ gridColumn: 'span 12' }}>
              <label className="checkbox-label" style={{ width: 'fit-content' }}>
                <input
                  type="checkbox"
                  checked={useJump}
                  onChange={(e) => setUseJump(e.target.checked)}
                />
                <GitFork size={13} color={useJump ? '#fbbf24' : 'currentColor'} />
                <span style={{ color: useJump ? 'var(--text-1)' : undefined }}>
                  通过 SSH 跳板机 (Jump Host / Gateway) 连接
                </span>
              </label>

              {useJump && (
                <div className="jump-card" style={{ marginTop: 8 }}>
                  {sessions.length > 0 && (
                    <div className="field" style={{ marginBottom: 8 }}>
                      <label>复用已有会话作为跳板机（或留空手动填写）</label>
                      <select
                        className="select"
                        value={jumpSessionId}
                        onChange={(e) => setJumpSessionId(e.target.value)}
                      >
                        <option value="">手动填写跳板机信息</option>
                        {sessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.username}@{s.host}:{s.port})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {!jumpSessionId && (
                    <div className="form-grid" style={{ gap: 9 }}>
                      <div className="field" style={{ gridColumn: 'span 5' }}>
                        <label>跳板机主机</label>
                        <input
                          className="input input-mono"
                          value={jumpHost}
                          onChange={(e) => handleJumpHostChange(e.target.value)}
                          placeholder="bastion.example.com"
                        />
                      </div>
                      <div className="field" style={{ gridColumn: 'span 2' }}>
                        <label>端口</label>
                        <input
                          className="input input-mono"
                          value={jumpPort}
                          onChange={(e) => setJumpPort(e.target.value)}
                          placeholder="22"
                        />
                      </div>
                      <div className="field" style={{ gridColumn: 'span 2' }}>
                        <label>用户名</label>
                        <input
                          className="input input-mono"
                          value={jumpUser}
                          onChange={(e) => setJumpUser(e.target.value)}
                          placeholder="root"
                        />
                      </div>
                      <div className="field" style={{ gridColumn: 'span 3' }}>
                        <label>认证方式</label>
                        <select
                          className="select"
                          value={jumpAuthType}
                          onChange={(e) => setJumpAuthType(e.target.value as AuthType)}
                        >
                          <option value="password">密码</option>
                          <option value="privateKey">私钥</option>
                        </select>
                      </div>
                      {jumpAuthType === 'password' ? (
                        <div className="field" style={{ gridColumn: 'span 12' }}>
                          <label>跳板机密码（留空则连接时询问）</label>
                          <input
                            type="password"
                            className="input"
                            value={jumpPassword}
                            onChange={(e) => setJumpPassword(e.target.value)}
                            placeholder="跳板机登录密码"
                          />
                        </div>
                      ) : (
                        <div className="field" style={{ gridColumn: 'span 12' }}>
                          <label>跳板机私钥文件</label>
                          <div className="input-row">
                            <input
                              className="input input-mono"
                              value={jumpKeyPath}
                              onChange={(e) => setJumpKeyPath(e.target.value)}
                              placeholder="~/.ssh/id_ed25519"
                            />
                            <button
                              type="button"
                              className="btn"
                              onClick={() => void pickKey(setJumpKeyPath)}
                            >
                              选择
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div
              className="field"
              style={{
                gridColumn: 'span 12',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
                paddingTop: 4,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={saveAsSession}
                    onChange={(e) => setSaveAsSession(e.target.checked)}
                  />
                  <span>保存为会话</span>
                </label>

                {saveAsSession && (
                  <>
                    <input
                      className="input"
                      style={{ height: 28, width: 170 }}
                      value={sessionName}
                      onChange={(e) => setSessionName(e.target.value)}
                      placeholder="会话备注名（可选）"
                    />
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={saveSecret}
                        onChange={(e) => setSaveSecret(e.target.checked)}
                      />
                      <span>加密记住密码</span>
                    </label>
                  </>
                )}
              </div>

              <button type="submit" className="btn btn-primary" style={{ height: 32, padding: '0 18px' }}>
                立即连接
              </button>
            </div>
          </div>
        </form>

        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 10 }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              <Server size={15} color="#34d399" />
              已保存会话 ({sessions.length})
            </h2>
            {sessions.length > 0 && (
              <button
                type="button"
                className="btn btn-danger"
                style={{ height: 24, padding: '0 8px', fontSize: 11.5 }}
                onClick={() => setClearSessionsConfirmOpen(true)}
                title="一键删除全部已保存的会话"
              >
                <Trash2 size={12} />
                清空全部
              </button>
            )}
          </div>

          {recentSessions.length === 0 ? (
            <div style={{ color: 'var(--text-3)', fontSize: 12.5, padding: '8px 0' }}>
              还没有保存的服务器会话。使用上方“快速连接”并勾选“保存为会话”，或点击左上角“新建会话”。
            </div>
          ) : (
            <div className="session-cards-grid">
              {recentSessions.map((s) => (
                <div
                  key={s.id}
                  className="session-card"
                  onClick={() => void connectSession(s)}
                  title="点击建立 SSH 连接"
                >
                  <div className="session-card-top">
                    <span className="session-dot" style={{ background: s.color || '#3b82f6' }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {s.name}
                    </span>
                    {s.jumpHosts.length > 0 && s.jumpHostsEnabled && (
                      <span
                        className="jump-pill"
                        title={`经由跳板机: ${s.jumpHosts.map((j) => j.label || j.host).join(' → ')}`}
                      >
                        <GitFork size={10} />
                        {s.jumpHosts.length}跳
                      </span>
                    )}
                    <button
                      type="button"
                      className="icon-btn session-card-edit"
                      style={{ width: 22, height: 22 }}
                      title="编辑会话配置"
                      onClick={(e) => {
                        e.stopPropagation();
                        openSessionModal(s);
                      }}
                    >
                      <Edit3 size={12} />
                    </button>
                  </div>
                  <div className="session-card-host">
                    {s.username}@{s.host}:{s.port}
                  </div>
                  <div className="session-card-footer">
                    <span>{s.group || '默认分组'}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={11} />
                      {s.lastConnectedAt ? formatDateTime(s.lastConnectedAt) : '未连接过'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Helpful Keyboard Shortcuts Strip */}
        <div className="shortcuts-strip">
          <span className="shortcuts-strip-title">
            <Keyboard size={13} color="#60a5fa" />
            常用快捷键
          </span>
          <div className="shortcuts-items">
            <span><kbd className="kbd-chip">Ctrl+K</kbd> 命令面板</span>
            <span><kbd className="kbd-chip">Ctrl+,</kbd> 主题与设置</span>
            <span><kbd className="kbd-chip">Ctrl+Shift+F</kbd> 终端查找</span>
            <span><kbd className="kbd-chip">Ctrl+Tab</kbd> 切换标签</span>
            <span><kbd className="kbd-chip">Ctrl+滚轮</kbd> 调整终端字号</span>
            <span><kbd className="kbd-chip">Ctrl+= / - / 0</kbd> 界面缩放</span>
          </div>
        </div>
      </div>
    </div>
  );
};
