import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderKey,
  GitFork,
  Globe,
  Laptop,
  Loader2,
  PlugZap,
  Plus,
  Server,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AuthType,
  ConnectRequest,
  JumpHostInput,
  ProxyConfig,
  ProxyType,
  SessionInput,
  SessionProxyMode,
} from '../../shared/types';
import { useAppStore } from '../store/useAppStore';

const COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4', '#ec4899'];

interface JumpDraft {
  localKey: string;
  id?: string;
  mode: 'manual' | 'session';
  sessionId?: string;
  label: string;
  host: string;
  port: string;
  username: string;
  authType: AuthType;
  password: string;
  privateKeyPath: string;
  passphrase: string;
  saveSecret: boolean;
  hasSavedSecret: boolean;
}

function makeDraftKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const SessionModal: React.FC = () => {
  const modal = useAppStore((s) => s.sessionModal);
  const sessions = useAppStore((s) => s.sessions);
  const globalProxy = useAppStore((s) => s.settings.globalProxy);
  const closeSessionModal = useAppStore((s) => s.closeSessionModal);
  const saveSession = useAppStore((s) => s.saveSession);
  const connectSession = useAppStore((s) => s.connectSession);

  const editing = modal.editing;
  const existingGroups = Array.from(new Set(sessions.map((s) => s.group).filter(Boolean))).sort();
  const selectableJumpSessions = sessions.filter((s) => s.id !== editing?.id);

  const [section, setSection] = useState<'basic' | 'jump' | 'advanced'>('basic');
  const [name, setName] = useState('');
  const [group, setGroup] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [authType, setAuthType] = useState<AuthType>('password');
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [saveSecret, setSaveSecret] = useState(true);
  const [color, setColor] = useState(COLORS[0]);
  const [defaultRemoteDir, setDefaultRemoteDir] = useState('');
  const [keepaliveSec, setKeepaliveSec] = useState('15');
  const [monitorEnabled, setMonitorEnabled] = useState(true);
  const [jumps, setJumps] = useState<JumpDraft[]>([]);
  const [jumpHostsEnabled, setJumpHostsEnabled] = useState(true);
  const [proxyMode, setProxyMode] = useState<SessionProxyMode>('global');
  const [proxyType, setProxyType] = useState<ProxyType>('socks5');
  const [proxyHost, setProxyHost] = useState('127.0.0.1');
  const [proxyPort, setProxyPort] = useState('7890');
  const [proxyUser, setProxyUser] = useState('');
  const [proxyPass, setProxyPass] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testNotice, setTestNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!modal.open) return;
    setError('');
    setSaving(false);
    setTesting(false);
    setTestNotice(null);
    setShowPassword(false);
    setPassword('');
    setPassphrase('');
    setSection(modal.initialSection ?? 'basic');

    if (editing) {
      setName(editing.name);
      setGroup(editing.group);
      setHost(editing.host);
      setPort(String(editing.port));
      setUsername(editing.username);
      setAuthType(editing.authType);
      setPrivateKeyPath(editing.privateKeyPath ?? '');
      setSaveSecret(editing.saveSecret);
      setColor(editing.color ?? COLORS[0]);
      setDefaultRemoteDir(editing.defaultRemoteDir ?? '');
      setKeepaliveSec(String(Math.round((editing.keepaliveInterval || 15000) / 1000)));
      setMonitorEnabled(editing.monitorEnabled ?? true);
      setJumpHostsEnabled(editing.jumpHostsEnabled ?? true);
      setProxyMode(editing.proxyMode ?? 'global');
      setProxyType(editing.proxy?.type && editing.proxy.type !== 'none' ? editing.proxy.type : 'socks5');
      setProxyHost(editing.proxy?.host ?? '127.0.0.1');
      setProxyPort(String(editing.proxy?.port ?? 7890));
      setProxyUser(editing.proxy?.username ?? '');
      setProxyPass('');
      setJumps(
        (editing.jumpHosts ?? []).map((j) => ({
          localKey: j.id || makeDraftKey(),
          id: j.id,
          mode: j.sessionId ? 'session' : 'manual',
          sessionId: j.sessionId,
          label: j.label ?? '',
          host: j.host,
          port: String(j.port || 22),
          username: j.username,
          authType: j.authType,
          password: '',
          privateKeyPath: j.privateKeyPath ?? '',
          passphrase: '',
          saveSecret: j.saveSecret,
          hasSavedSecret: j.hasSavedSecret,
        })),
      );
    } else {
      setName('');
      setGroup(modal.defaultGroup ?? '');
      setHost('');
      setPort('22');
      setUsername('root');
      setAuthType('password');
      setPrivateKeyPath('');
      setSaveSecret(true);
      setColor(COLORS[0]);
      setDefaultRemoteDir('');
      setKeepaliveSec('15');
      setMonitorEnabled(true);
      setJumpHostsEnabled(true);
      setProxyMode('global');
      setProxyType('socks5');
      setProxyHost('127.0.0.1');
      setProxyPort('7890');
      setProxyUser('');
      setProxyPass('');
      setJumps([]);
    }
  }, [modal.open, editing, modal.defaultGroup, modal.initialSection]);

  useEffect(() => {
    if (!modal.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSessionModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal.open, closeSessionModal]);

  if (!modal.open) return null;

  const parseQuickHost = (val: string, setH: (v: string) => void, setU: (v: string) => void, setP: (v: string) => void) => {
    const match = /^([^@\s]+)@([^\s:]+)(?::(\d+))?$/.exec(val.trim());
    if (match) {
      setU(match[1]);
      setH(match[2]);
      if (match[3]) setP(match[3]);
    } else {
      setH(val);
    }
  };

  const pickKey = async (onPicked: (filePath: string) => void) => {
    const picked = await window.nextTerm.pickPrivateKeyFile();
    if (picked) onPicked(picked);
  };

  const addManualJump = () => {
    setJumps((prev) => [
      ...prev,
      {
        localKey: makeDraftKey(),
        mode: 'manual',
        label: '',
        host: '',
        port: '22',
        username: username || 'root',
        authType: 'password',
        password: '',
        privateKeyPath: '',
        passphrase: '',
        saveSecret: true,
        hasSavedSecret: false,
      },
    ]);
  };

  const addSessionJump = (sessionId: string) => {
    if (!sessionId) return;
    const found = selectableJumpSessions.find((s) => s.id === sessionId);
    if (!found) return;
    setJumps((prev) => [
      ...prev,
      {
        localKey: makeDraftKey(),
        mode: 'session',
        sessionId: found.id,
        label: found.name,
        host: found.host,
        port: String(found.port),
        username: found.username,
        authType: found.authType,
        password: '',
        privateKeyPath: found.privateKeyPath ?? '',
        passphrase: '',
        saveSecret: found.saveSecret,
        hasSavedSecret: found.hasSavedSecret,
      },
    ]);
  };

  const updateJump = (localKey: string, patch: Partial<JumpDraft>) => {
    setJumps((prev) => prev.map((j) => (j.localKey === localKey ? { ...j, ...patch } : j)));
  };

  const removeJump = (localKey: string) => {
    setJumps((prev) => prev.filter((j) => j.localKey !== localKey));
  };

  const moveJump = (idx: number, delta: -1 | 1) => {
    setJumps((prev) => {
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = prev.slice();
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const buildValidatedDraft = (): { input: SessionInput; testReq: ConnectRequest } | null => {
    setError('');
    setTestNotice(null);
    const trimmedHost = host.trim();
    const trimmedUser = username.trim();
    const parsedPort = Number(port);
    if (!trimmedHost) {
      setSection('basic');
      setError('请输入目标服务器 IP 或域名');
      return null;
    }
    if (!trimmedUser) {
      setSection('basic');
      setError('请输入登录用户名');
      return null;
    }
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setSection('basic');
      setError('端口号必须为 1 - 65535 之间的整数');
      return null;
    }
    if (authType === 'privateKey' && !privateKeyPath.trim()) {
      setSection('basic');
      setError('请选择目标服务器的 SSH 私钥文件');
      return null;
    }

    const jumpHostInputs: JumpHostInput[] = [];
    for (let i = 0; i < jumps.length; i++) {
      const j = jumps[i];
      if (j.mode === 'session' && j.sessionId) {
        const linked = selectableJumpSessions.find((s) => s.id === j.sessionId);
        if (!linked) {
          setSection('jump');
          setError(`跳板机 ${i + 1} 关联的会话不存在`);
          return null;
        }
        jumpHostInputs.push({
          id: j.id,
          sessionId: linked.id,
          label: linked.name,
          host: linked.host,
          port: linked.port,
          username: linked.username,
          authType: linked.authType,
          saveSecret: linked.saveSecret,
          privateKeyPath: linked.privateKeyPath,
        });
      } else {
        const jHost = j.host.trim();
        const jUser = j.username.trim();
        const jPort = Number(j.port);
        if (!jHost || !jUser) {
          setSection('jump');
          setError(`请填写跳板机 ${i + 1} 的主机地址和用户名`);
          return null;
        }
        if (!Number.isInteger(jPort) || jPort < 1 || jPort > 65535) {
          setSection('jump');
          setError(`跳板机 ${i + 1} 的端口号无效`);
          return null;
        }
        if (j.authType === 'privateKey' && !j.privateKeyPath.trim()) {
          setSection('jump');
          setError(`请选择跳板机 ${i + 1} 的私钥文件`);
          return null;
        }
        jumpHostInputs.push({
          id: j.id,
          label: j.label.trim() || undefined,
          host: jHost,
          port: jPort,
          username: jUser,
          authType: j.authType,
          saveSecret: j.saveSecret,
          privateKeyPath: j.authType === 'privateKey' ? j.privateKeyPath.trim() : undefined,
          password: j.authType === 'password' && j.password ? j.password : undefined,
          passphrase: j.authType === 'privateKey' && j.passphrase ? j.passphrase : undefined,
        });
      }
    }

    const parsedKeepalive = Math.max(0, Math.min(300, Number(keepaliveSec) || 15)) * 1000;

    let customProxy: ProxyConfig | undefined;
    if (proxyMode === 'custom') {
      const pPort = Number(proxyPort);
      if (!proxyHost.trim() || !Number.isInteger(pPort) || pPort < 1 || pPort > 65535) {
        setSection('jump');
        setError('请填写有效的自定义本地代理地址与端口 (1 - 65535)');
        return null;
      }
      customProxy = {
        type: proxyType === 'none' ? 'socks5' : proxyType,
        host: proxyHost.trim(),
        port: pPort,
        username: proxyUser.trim() || undefined,
        password: proxyPass || undefined,
      };
    }

    const input: SessionInput = {
      id: editing?.id,
      name: name.trim() || `${trimmedUser}@${trimmedHost}`,
      group: group.trim(),
      host: trimmedHost,
      port: parsedPort,
      username: trimmedUser,
      authType,
      saveSecret,
      privateKeyPath: authType === 'privateKey' ? privateKeyPath.trim() : undefined,
      password: authType === 'password' && password ? password : undefined,
      passphrase: authType === 'privateKey' && passphrase ? passphrase : undefined,
      jumpHosts: jumpHostInputs,
      jumpHostsEnabled,
      proxyMode,
      proxy: customProxy,
      keepaliveInterval: parsedKeepalive,
      monitorEnabled,
      defaultRemoteDir: defaultRemoteDir.trim() || undefined,
      color,
    };

    const testReq: ConnectRequest = {
      tabId: '__test__',
      sessionId: editing?.id,
      host: trimmedHost,
      port: parsedPort,
      username: trimmedUser,
      authType,
      password: authType === 'password' && password ? password : undefined,
      privateKeyPath: authType === 'privateKey' ? privateKeyPath.trim() : undefined,
      passphrase: authType === 'privateKey' && passphrase ? passphrase : undefined,
      jumpHosts: jumpHostInputs,
      jumpHostsEnabled,
      proxyMode,
      proxy: customProxy,
      cols: 80,
      rows: 24,
    };

    return { input, testReq };
  };

  const handleTestConnection = async () => {
    const built = buildValidatedDraft();
    if (!built) return;
    setTesting(true);
    try {
      const res = await window.nextTerm.sshTestConnection(built.testReq);
      if (res.ok) {
        setTestNotice({
          ok: true,
          text: `连接测试成功（SSH 握手耗时 ${res.latencyMs ?? 1} ms）`,
        });
      } else {
        setTestNotice({
          ok: false,
          text: res.error || '连接失败',
        });
      }
    } catch (err) {
      setTestNotice({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (connectAfter: boolean) => {
    const built = buildValidatedDraft();
    if (!built) return;

    try {
      setSaving(true);
      const saved = await saveSession(built.input);
      closeSessionModal();
      if (connectAfter) {
        await connectSession(saved);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={closeSessionModal}>
      <form
        className="modal modal-lg"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave(false);
        }}
      >
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Server size={15} color="#60a5fa" />
            {editing ? '编辑 SSH 会话' : '新建 SSH 会话'}
          </span>
          <button type="button" className="icon-btn" onClick={closeSessionModal}>
            <X size={15} />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="modal-tabs">
          <button
            type="button"
            className={`modal-tab ${section === 'basic' ? 'active' : ''}`}
            onClick={() => setSection('basic')}
          >
            <Server size={13} />
            基础 SSH 设置
          </button>
          <button
            type="button"
            className={`modal-tab ${section === 'jump' ? 'active' : ''}`}
            onClick={() => setSection('jump')}
          >
            <GitFork size={13} />
            跳板机 / 本地代理
            {jumps.length > 0 && (
              <span className="modal-tab-badge">
                {jumpHostsEnabled ? jumps.length : '已绕过'}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`modal-tab ${section === 'advanced' ? 'active' : ''}`}
            onClick={() => setSection('advanced')}
          >
            <Sliders size={13} />
            高级选项
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <div className="sftp-error" style={{ margin: 0 }}>
              {error}
            </div>
          )}

          {testNotice && (
            <div
              className={testNotice.ok ? 'test-success-banner' : 'sftp-error'}
              style={{ margin: 0 }}
            >
              {testNotice.ok && <CheckCircle2 size={14} />}
              <span>{testNotice.text}</span>
            </div>
          )}

          {/* BASIC TAB */}
          {section === 'basic' && (
            <div className="form-grid">
              <div className="field" style={{ gridColumn: 'span 7' }}>
                <label>会话名称</label>
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：生产-Web01（留空默认 user@host）"
                  autoFocus
                />
              </div>

              <div className="field" style={{ gridColumn: 'span 5' }}>
                <label>分组目录</label>
                <input
                  className="input"
                  list="nextterm-groups"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  placeholder="如：生产环境 / 内网机器"
                />
                <datalist id="nextterm-groups">
                  {existingGroups.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </div>

              <div className="field" style={{ gridColumn: 'span 9' }}>
                <label>远程主机 (Remote Host / IP) *</label>
                <input
                  className="input input-mono"
                  value={host}
                  onChange={(e) => parseQuickHost(e.target.value, setHost, setUsername, setPort)}
                  placeholder="162.128.159.168 或 user@host:port"
                />
              </div>

              <div className="field" style={{ gridColumn: 'span 3' }}>
                <label>端口 *</label>
                <input
                  className="input input-mono"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder="22"
                />
              </div>

              <div className="field" style={{ gridColumn: 'span 6' }}>
                <label>用户名 *</label>
                <input
                  className="input input-mono"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="root"
                />
              </div>

              <div className="field" style={{ gridColumn: 'span 6' }}>
                <label>认证方式</label>
                <select
                  className="select"
                  value={authType}
                  onChange={(e) => setAuthType(e.target.value as AuthType)}
                >
                  <option value="password">密码认证 (Password)</option>
                  <option value="privateKey">私钥文件 (SSH Key)</option>
                </select>
              </div>

              {authType === 'password' ? (
                <div className="field" style={{ gridColumn: 'span 12' }}>
                  <label>
                    密码{' '}
                    {editing?.hasSavedSecret && editing.authType === 'password' && (
                      <span style={{ color: 'var(--text-3)' }}>（已保存加密密码，留空保持不变）</span>
                    )}
                  </label>
                  <div className="input-row">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      className="input"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        editing?.hasSavedSecret && editing.authType === 'password'
                          ? '••••••••（留空不修改）'
                          : '留空则连接时弹窗询问'
                      }
                    />
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setShowPassword((v) => !v)}
                      title={showPassword ? '隐藏密码' : '显示密码'}
                    >
                      {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="field" style={{ gridColumn: 'span 12' }}>
                    <label>私钥文件路径 *</label>
                    <div className="input-row">
                      <input
                        className="input input-mono"
                        value={privateKeyPath}
                        onChange={(e) => setPrivateKeyPath(e.target.value)}
                        placeholder="例如：C:\Users\you\.ssh\id_ed25519"
                      />
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void pickKey(setPrivateKeyPath)}
                      >
                        <FolderKey size={13} />
                        选择文件
                      </button>
                    </div>
                  </div>
                  <div className="field" style={{ gridColumn: 'span 12' }}>
                    <label>
                      私钥密码 (Passphrase，可选){' '}
                      {editing?.hasSavedSecret && editing.authType === 'privateKey' && (
                        <span style={{ color: 'var(--text-3)' }}>（已保存，留空保持不变）</span>
                      )}
                    </label>
                    <input
                      type="password"
                      className="input"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="若私钥无密码可留空"
                    />
                  </div>
                </>
              )}

              <div className="field" style={{ gridColumn: 'span 7', justifyContent: 'center' }}>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={saveSecret}
                    onChange={(e) => setSaveSecret(e.target.checked)}
                  />
                  <span>本地加密记住密码 / Passphrase（取消则每次询问）</span>
                </label>
              </div>

              <div className="field" style={{ gridColumn: 'span 5' }}>
                <label>标签颜色标识</label>
                <div className="color-swatches">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`color-swatch ${color === c ? 'selected' : ''}`}
                      style={{ background: c }}
                      onClick={() => setColor(c)}
                    />
                  ))}
                </div>
              </div>

              {/* Quick shortcut banner to configure Jump Host */}
              <div style={{ gridColumn: 'span 12', marginTop: 2 }}>
                <button
                  type="button"
                  className="jump-shortcut-banner"
                  onClick={() => setSection('jump')}
                >
                  <GitFork size={14} color={jumps.length > 0 ? '#22c55e' : '#60a5fa'} />
                  <span style={{ flex: 1, textAlign: 'left' }}>
                    {jumps.length > 0
                      ? `已配置 ${jumps.length} 级 SSH 跳板机：${jumps.map((j) => j.label || j.host || '未填写').join(' → ')}`
                      : '需要通过跳板机 / 堡垒机 (SSH Gateway / Jump Host) 中转连接？点此配置'}
                  </span>
                  <ArrowRight size={14} color="var(--text-3)" />
                </button>
              </div>
            </div>
          )}

          {/* JUMP HOST (SSH GATEWAY) & LOCAL VPN PROXY TAB */}
          {section === 'jump' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Visual Route Topology */}
              <div className="route-diagram">
                <span className="route-node">
                  <Laptop size={13} color="#94a3b8" />
                  本机
                </span>
                {proxyMode === 'global' && globalProxy.type !== 'none' && (
                  <>
                    <ArrowRight size={13} color="#38bdf8" />
                    <span className="route-node proxy">
                      <Globe size={13} color="#38bdf8" />
                      本地 {globalProxy.type.toUpperCase()} ({globalProxy.host}:{globalProxy.port})
                    </span>
                  </>
                )}
                {proxyMode === 'custom' && (
                  <>
                    <ArrowRight size={13} color="#38bdf8" />
                    <span className="route-node proxy">
                      <Globe size={13} color="#38bdf8" />
                      本地 {proxyType.toUpperCase()} ({proxyHost || '127.0.0.1'}:{proxyPort || '7890'})
                    </span>
                  </>
                )}
                {jumpHostsEnabled &&
                  jumps.map((j, idx) => (
                    <React.Fragment key={j.localKey}>
                      <ArrowRight size={13} color="#60a5fa" />
                      <span className="route-node jump">
                        <GitFork size={13} color="#fbbf24" />
                        {j.label || j.host || `跳板机 ${idx + 1}`}
                      </span>
                    </React.Fragment>
                  ))}
                <ArrowRight size={13} color="#22c55e" />
                <span className="route-node target">
                  <Server size={13} color="#4ade80" />
                  {host.trim() ? `${host.trim()}:${port || '22'}` : '目标服务器'}
                </span>
              </div>

              {/* Local VPN / Proxy Selector */}
              <div className="jump-card" style={{ gap: 8 }}>
                <div className="form-grid" style={{ gap: 9 }}>
                  <div className="field" style={{ gridColumn: 'span 12' }}>
                    <label>本地 VPN / 代理设置</label>
                    <select
                      className="select"
                      value={proxyMode}
                      onChange={(e) => setProxyMode(e.target.value as SessionProxyMode)}
                    >
                      <option value="global">
                        跟随全局代理（当前全局：
                        {globalProxy.type === 'none'
                          ? '关闭 / TUN 自动接管'
                          : `${globalProxy.type.toUpperCase()} ${globalProxy.host}:${globalProxy.port}`}
                        ）
                      </option>
                      <option value="direct">直连（此会话不走全局代理）</option>
                      <option value="custom">为此会话单独指定 SOCKS5 / HTTP 本地代理</option>
                    </select>
                  </div>

                  {proxyMode === 'custom' && (
                    <>
                      <div className="field" style={{ gridColumn: 'span 4' }}>
                        <label>代理协议</label>
                        <select
                          className="select"
                          value={proxyType === 'none' ? 'socks5' : proxyType}
                          onChange={(e) => setProxyType(e.target.value as ProxyType)}
                        >
                          <option value="socks5">SOCKS5</option>
                          <option value="http">HTTP CONNECT</option>
                        </select>
                      </div>
                      <div className="field" style={{ gridColumn: 'span 5' }}>
                        <label>代理地址</label>
                        <input
                          className="input input-mono"
                          value={proxyHost}
                          onChange={(e) => setProxyHost(e.target.value)}
                          placeholder="127.0.0.1"
                        />
                      </div>
                      <div className="field" style={{ gridColumn: 'span 3' }}>
                        <label>端口</label>
                        <input
                          className="input input-mono"
                          value={proxyPort}
                          onChange={(e) => setProxyPort(e.target.value)}
                          placeholder="7890"
                        />
                      </div>
                      <div className="field" style={{ gridColumn: 'span 6' }}>
                        <label>代理用户名（可选）</label>
                        <input
                          className="input input-mono"
                          value={proxyUser}
                          onChange={(e) => setProxyUser(e.target.value)}
                          placeholder="本地 VPN 通常留空"
                        />
                      </div>
                      <div className="field" style={{ gridColumn: 'span 6' }}>
                        <label>代理密码（可选）</label>
                        <input
                          type="password"
                          className="input"
                          value={proxyPass}
                          onChange={(e) => setProxyPass(e.target.value)}
                          placeholder="留空不修改 / 无密码"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>

              {jumps.length > 0 && (
                <label className="checkbox-label" style={{ width: 'fit-content' }}>
                  <input
                    type="checkbox"
                    checked={jumpHostsEnabled}
                    onChange={(e) => setJumpHostsEnabled(e.target.checked)}
                  />
                  <span style={{ color: 'var(--text-1)' }}>
                    启用下方 SSH 跳板机中转（取消勾选可临时绕过跳板机直连 / 仅走本地 VPN，保留原配置）
                  </span>
                </label>
              )}

              {/* Add Jump Controls */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" onClick={addManualJump}>
                  <Plus size={13} />
                  手动添加跳板机
                </button>

                {selectableJumpSessions.length > 0 && (
                  <select
                    className="select"
                    style={{ height: 28, fontSize: 12 }}
                    value=""
                    onChange={(e) => addSessionJump(e.target.value)}
                  >
                    <option value="">+ 从已有会话导入跳板机...</option>
                    {selectableJumpSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.username}@{s.host}:{s.port})
                      </option>
                    ))}
                  </select>
                )}

                <span style={{ fontSize: 11.5, color: 'var(--text-3)', marginLeft: 'auto' }}>
                  终端、SFTP 上传下载、性能监控均自动走跳板隧道
                </span>
              </div>

              {jumps.length === 0 ? (
                <div className="jump-empty-box">
                  <GitFork size={24} opacity={0.45} />
                  <div>当前为直连模式，未启用 SSH 跳板机</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
                    点击上方按钮添加一个或多个跳板机（支持多级中转、复用已有会话或独立密码/私钥）
                  </div>
                </div>
              ) : (
                jumps.map((j, idx) => (
                  <div key={j.localKey} className="jump-card">
                    <div className="jump-card-header">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                        <GitFork size={13} color="#fbbf24" />
                        跳板机 #{idx + 1}
                      </span>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {selectableJumpSessions.length > 0 && (
                          <select
                            className="monitor-select"
                            value={j.mode}
                            onChange={(e) => {
                              const mode = e.target.value as 'manual' | 'session';
                              if (mode === 'session') {
                                const first = selectableJumpSessions[0];
                                updateJump(j.localKey, {
                                  mode: 'session',
                                  sessionId: first.id,
                                  label: first.name,
                                  host: first.host,
                                  port: String(first.port),
                                  username: first.username,
                                  authType: first.authType,
                                  privateKeyPath: first.privateKeyPath ?? '',
                                });
                              } else {
                                updateJump(j.localKey, { mode: 'manual', sessionId: undefined });
                              }
                            }}
                          >
                            <option value="manual">独立配置</option>
                            <option value="session">关联已有会话</option>
                          </select>
                        )}
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 22, height: 22 }}
                          disabled={idx === 0}
                          onClick={() => moveJump(idx, -1)}
                          title="上移跳板顺序"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 22, height: 22 }}
                          disabled={idx === jumps.length - 1}
                          onClick={() => moveJump(idx, 1)}
                          title="下移跳板顺序"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 22, height: 22, color: '#fca5a5' }}
                          onClick={() => removeJump(j.localKey)}
                          title="移除此跳板机"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    {j.mode === 'session' ? (
                      <div className="field">
                        <label>选择复用会话（自动同步该会话的地址、账号与已保存凭据）</label>
                        <select
                          className="select"
                          value={j.sessionId || ''}
                          onChange={(e) => {
                            const picked = selectableJumpSessions.find((s) => s.id === e.target.value);
                            if (picked) {
                              updateJump(j.localKey, {
                                sessionId: picked.id,
                                label: picked.name,
                                host: picked.host,
                                port: String(picked.port),
                                username: picked.username,
                                authType: picked.authType,
                                privateKeyPath: picked.privateKeyPath ?? '',
                              });
                            }
                          }}
                        >
                          {selectableJumpSessions.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.username}@{s.host}:{s.port})
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="form-grid" style={{ gap: 9 }}>
                        <div className="field" style={{ gridColumn: 'span 6' }}>
                          <label>跳板机主机 (Gateway Host) *</label>
                          <input
                            className="input input-mono"
                            value={j.host}
                            onChange={(e) =>
                              parseQuickHost(
                                e.target.value,
                                (v) => updateJump(j.localKey, { host: v }),
                                (v) => updateJump(j.localKey, { username: v }),
                                (v) => updateJump(j.localKey, { port: v }),
                              )
                            }
                            placeholder="bastion.company.com"
                          />
                        </div>
                        <div className="field" style={{ gridColumn: 'span 2' }}>
                          <label>端口 *</label>
                          <input
                            className="input input-mono"
                            value={j.port}
                            onChange={(e) => updateJump(j.localKey, { port: e.target.value })}
                            placeholder="22"
                          />
                        </div>
                        <div className="field" style={{ gridColumn: 'span 4' }}>
                          <label>用户名 *</label>
                          <input
                            className="input input-mono"
                            value={j.username}
                            onChange={(e) => updateJump(j.localKey, { username: e.target.value })}
                            placeholder="root"
                          />
                        </div>

                        <div className="field" style={{ gridColumn: 'span 4' }}>
                          <label>认证方式</label>
                          <select
                            className="select"
                            value={j.authType}
                            onChange={(e) =>
                              updateJump(j.localKey, { authType: e.target.value as AuthType })
                            }
                          >
                            <option value="password">密码认证</option>
                            <option value="privateKey">私钥文件</option>
                          </select>
                        </div>

                        {j.authType === 'password' ? (
                          <div className="field" style={{ gridColumn: 'span 8' }}>
                            <label>
                              跳板机密码{' '}
                              {j.hasSavedSecret && (
                                <span style={{ color: 'var(--text-3)' }}>（已加密保存，留空不变）</span>
                              )}
                            </label>
                            <input
                              type="password"
                              className="input"
                              value={j.password}
                              onChange={(e) => updateJump(j.localKey, { password: e.target.value })}
                              placeholder={j.hasSavedSecret ? '••••••••' : '留空则连接时弹窗输入'}
                            />
                          </div>
                        ) : (
                          <>
                            <div className="field" style={{ gridColumn: 'span 8' }}>
                              <label>跳板机私钥文件 *</label>
                              <div className="input-row">
                                <input
                                  className="input input-mono"
                                  value={j.privateKeyPath}
                                  onChange={(e) =>
                                    updateJump(j.localKey, { privateKeyPath: e.target.value })
                                  }
                                  placeholder="~/.ssh/id_ed25519"
                                />
                                <button
                                  type="button"
                                  className="btn"
                                  onClick={() =>
                                    void pickKey((p) =>
                                      updateJump(j.localKey, { privateKeyPath: p }),
                                    )
                                  }
                                >
                                  选择
                                </button>
                              </div>
                            </div>
                            <div className="field" style={{ gridColumn: 'span 12' }}>
                              <label>跳板机私钥 Passphrase（可选）</label>
                              <input
                                type="password"
                                className="input"
                                value={j.passphrase}
                                onChange={(e) =>
                                  updateJump(j.localKey, { passphrase: e.target.value })
                                }
                                placeholder="无密码可留空"
                              />
                            </div>
                          </>
                        )}

                        <div className="field" style={{ gridColumn: 'span 12' }}>
                          <label className="checkbox-label">
                            <input
                              type="checkbox"
                              checked={j.saveSecret}
                              onChange={(e) =>
                                updateJump(j.localKey, { saveSecret: e.target.checked })
                              }
                            />
                            <span>本地加密保存此跳板机密码 / Passphrase</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* ADVANCED TAB */}
          {section === 'advanced' && (
            <div className="form-grid">
              <div className="field" style={{ gridColumn: 'span 8' }}>
                <label>SFTP 初始远端目录（可选）</label>
                <input
                  className="input input-mono"
                  value={defaultRemoteDir}
                  onChange={(e) => setDefaultRemoteDir(e.target.value)}
                  placeholder="留空默认进入用户主目录 (~)，例如 /var/www/app"
                />
              </div>
              <div className="field" style={{ gridColumn: 'span 4' }}>
                <label>Keepalive 心跳保活 (秒)</label>
                <input
                  className="input input-mono"
                  value={keepaliveSec}
                  onChange={(e) => setKeepaliveSec(e.target.value)}
                  placeholder="15"
                />
              </div>
              <div className="field" style={{ gridColumn: 'span 12' }}>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={monitorEnabled}
                    onChange={(e) => setMonitorEnabled(e.target.checked)}
                  />
                  <span>连接后自动启用底部远程服务器监控（CPU / 内存 / 磁盘 / 网速）</span>
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn"
            style={{ marginRight: 'auto' }}
            disabled={testing || saving}
            onClick={() => void handleTestConnection()}
            title="验证主机可达性、跳板链路与认证凭据"
          >
            {testing ? <Loader2 size={13} className="spin" /> : <PlugZap size={13} color="#38bdf8" />}
            {testing ? '测试中...' : '测试连接'}
          </button>
          <button type="button" className="btn" onClick={closeSessionModal}>
            取消
          </button>
          <button type="submit" className="btn" disabled={saving || testing}>
            仅保存
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || testing}
            onClick={() => void handleSave(true)}
          >
            保存并连接
          </button>
        </div>
      </form>
    </div>
  );
};
