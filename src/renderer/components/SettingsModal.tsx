import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  GitFork,
  Globe,
  Loader2,
  Monitor,
  Palette,
  PlugZap,
  Search,
  Shield,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  FONT_FAMILY_PRESETS,
  TERMINAL_THEMES,
  UI_SCALE_OPTIONS,
} from '../../shared/themes';
import type { CursorStyle, KnownHostEntry, ProxyType } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';

const PROXY_PRESETS = [
  { label: 'Clash 7890', type: 'socks5' as ProxyType, port: 7890 },
  { label: 'Mihomo / Verge 7897', type: 'socks5' as ProxyType, port: 7897 },
  { label: 'v2rayN SOCKS 10808', type: 'socks5' as ProxyType, port: 10808 },
  { label: 'v2rayN HTTP 10809', type: 'http' as ProxyType, port: 10809 },
  { label: 'SS 1080', type: 'socks5' as ProxyType, port: 1080 },
];

export const SettingsModal: React.FC = () => {
  const open = useAppStore((s) => s.settingsModalOpen);
  const initialTab = useAppStore((s) => s.settingsModalTab);
  const close = useAppStore((s) => s.setSettingsModalOpen);
  const settings = useAppStore((s) => s.settings);
  const sessions = useAppStore((s) => s.sessions);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const setAllJumpHostsEnabled = useAppStore((s) => s.setAllJumpHostsEnabled);
  const addToast = useAppStore((s) => s.addToast);

  const [tab, setTab] = useState<'appearance' | 'network' | 'behavior' | 'security'>('appearance');
  const [knownHosts, setKnownHosts] = useState<KnownHostEntry[]>([]);
  const [hostQuery, setHostQuery] = useState('');
  const [proxyHost, setProxyHost] = useState('127.0.0.1');
  const [proxyPort, setProxyPort] = useState('7890');
  const [proxyUser, setProxyUser] = useState('');
  const [proxyPass, setProxyPass] = useState('');
  const [testingProxy, setTestingProxy] = useState(false);
  const [proxyTestMsg, setProxyTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setProxyHost(settings.globalProxy?.host || '127.0.0.1');
    setProxyPort(String(settings.globalProxy?.port || 7890));
    setProxyUser(settings.globalProxy?.username || '');
    setProxyPass(settings.globalProxy?.password || '');
    setProxyTestMsg(null);
    void window.nextTerm.listKnownHosts().then(setKnownHosts);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, initialTab, close]);

  if (!open) return null;

  const jumpSessionsCount = sessions.filter((s) => s.jumpHosts.length > 0).length;
  const enabledJumpSessionsCount = sessions.filter(
    (s) => s.jumpHosts.length > 0 && s.jumpHostsEnabled,
  ).length;

  const commitProxy = (patch?: Partial<{ type: ProxyType; host: string; port: number; username: string; password: string }>) => {
    const nextType = patch?.type ?? settings.globalProxy.type;
    const nextHost = (patch?.host ?? proxyHost).trim() || '127.0.0.1';
    const nextPortRaw = patch?.port ?? Number(proxyPort);
    const nextPort =
      Number.isInteger(nextPortRaw) && nextPortRaw >= 1 && nextPortRaw <= 65535
        ? nextPortRaw
        : 7890;
    const nextUser = (patch?.username ?? proxyUser).trim() || undefined;
    const nextPass = (patch?.password ?? proxyPass) || undefined;
    setProxyTestMsg(null);
    void updateSettings({
      globalProxy: {
        type: nextType,
        host: nextHost,
        port: nextPort,
        username: nextUser,
        password: nextPass,
      },
    });
  };

  const handleTestProxy = async () => {
    setTestingProxy(true);
    setProxyTestMsg(null);
    const portNum = Number(proxyPort);
    const res = await window.nextTerm.testProxy({
      type: settings.globalProxy.type,
      host: proxyHost.trim() || '127.0.0.1',
      port: Number.isInteger(portNum) ? portNum : 7890,
      username: proxyUser.trim() || undefined,
      password: proxyPass || undefined,
    });
    setTestingProxy(false);
    if (res.ok) {
      setProxyTestMsg({ ok: true, text: `本地 ${settings.globalProxy.type.toUpperCase()} 代理连通正常 (${res.latencyMs ?? 1} ms)` });
    } else {
      setProxyTestMsg({ ok: false, text: res.error || '代理端口不可达' });
    }
  };

  const filteredHosts = knownHosts.filter((h) => {
    const q = hostQuery.trim().toLowerCase();
    if (!q) return true;
    return h.hostKeyId.toLowerCase().includes(q) || h.fingerprint.toLowerCase().includes(q);
  });

  const handleRemoveHost = async (hostKeyId: string) => {
    const removed = await window.nextTerm.removeKnownHost(hostKeyId);
    if (removed) {
      setKnownHosts((prev) => prev.filter((h) => h.hostKeyId !== hostKeyId));
      addToast('info', `已移除主机指纹 ${hostKeyId}`);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={() => close(false)}>
      <div className="modal modal-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sliders size={15} color="#60a5fa" />
            偏好设置 (Preferences)
          </span>
          <button type="button" className="icon-btn" onClick={() => close(false)}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-tabs">
          <button
            type="button"
            className={`modal-tab ${tab === 'appearance' ? 'active' : ''}`}
            onClick={() => setTab('appearance')}
          >
            <Palette size={13} />
            主题与字体
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'network' ? 'active' : ''}`}
            onClick={() => setTab('network')}
          >
            <Globe size={13} color={settings.globalProxy.type !== 'none' ? '#4ade80' : undefined} />
            本地 VPN / 代理
            {settings.globalProxy.type !== 'none' && <span className="modal-tab-badge">已开启</span>}
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'behavior' ? 'active' : ''}`}
            onClick={() => setTab('behavior')}
          >
            <Monitor size={13} />
            交互与缩放
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'security' ? 'active' : ''}`}
            onClick={() => setTab('security')}
          >
            <Shield size={13} />
            主机指纹 ({knownHosts.length})
          </button>
        </div>

        <div className="modal-body" style={{ minHeight: 380 }}>
          {tab === 'appearance' && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: 'var(--bg-0)',
                  border: '1px solid var(--border)',
                }}
              >
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
                  习惯 MobaXterm / PuTTY 稳重手感？（深炭黑背景 · 实心方块光标 · 紧凑行距 1.12 · 选中复制 + 右键粘贴）
                </span>
                <button
                  type="button"
                  className="btn"
                  style={{ height: 26, fontSize: 11.5 }}
                  onClick={() => {
                    void updateSettings({
                      terminalTheme: 'mobaxterm-classic',
                      terminalLineHeight: 1.12,
                      cursorStyle: 'block',
                      cursorBlink: false,
                      copyOnSelect: true,
                      rightClickPaste: true,
                    });
                    addToast('success', '已应用 MobaXterm 稳重手感预设');
                  }}
                >
                  一键应用 Moba 预设
                </button>
              </div>

              <div className="field">
                <label>终端配色主题（实时生效于所有已打开终端）</label>
                <div className="theme-grid">
                  {TERMINAL_THEMES.map((theme) => {
                    const selected = settings.terminalTheme === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        className={`theme-card ${selected ? 'selected' : ''}`}
                        onClick={() => void updateSettings({ terminalTheme: theme.id })}
                      >
                        <div
                          className="theme-preview"
                          style={{
                            background: theme.colors.background,
                            color: theme.colors.foreground,
                          }}
                        >
                          <div className="theme-preview-line">
                            <span style={{ color: theme.colors.green }}>ops@prod</span>
                            <span style={{ color: theme.colors.blue }}>:~/app</span>
                            <span>$ ls</span>
                          </div>
                          <div className="theme-swatches">
                            {[
                              theme.colors.red,
                              theme.colors.green,
                              theme.colors.yellow,
                              theme.colors.blue,
                              theme.colors.magenta,
                              theme.colors.cyan,
                            ].map((c, idx) => (
                              <span
                                key={idx}
                                className="theme-swatch-dot"
                                style={{ background: c }}
                              />
                            ))}
                          </div>
                        </div>
                        <div className="theme-card-meta">
                          <span className="theme-card-name">{theme.name}</span>
                          {selected && <Check size={13} color="#60a5fa" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="form-grid" style={{ marginTop: 4 }}>
                <div className="field" style={{ gridColumn: 'span 6' }}>
                  <label>终端等宽字体</label>
                  <select
                    className="select"
                    value={settings.terminalFontFamily}
                    onChange={(e) => void updateSettings({ terminalFontFamily: e.target.value })}
                  >
                    {FONT_FAMILY_PRESETS.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field" style={{ gridColumn: 'span 3' }}>
                  <label>字体大小 ({settings.terminalFontSize}px)</label>
                  <input
                    type="range"
                    min={10}
                    max={26}
                    step={1}
                    value={settings.terminalFontSize}
                    onChange={(e) =>
                      void updateSettings({ terminalFontSize: Number(e.target.value) })
                    }
                    className="range-input"
                  />
                </div>

                <div className="field" style={{ gridColumn: 'span 3' }}>
                  <label>行高 ({settings.terminalLineHeight.toFixed(2)})</label>
                  <input
                    type="range"
                    min={1.0}
                    max={1.5}
                    step={0.02}
                    value={settings.terminalLineHeight}
                    onChange={(e) =>
                      void updateSettings({ terminalLineHeight: Number(e.target.value) })
                    }
                    className="range-input"
                  />
                </div>

                <div className="field" style={{ gridColumn: 'span 4' }}>
                  <label>光标样式</label>
                  <select
                    className="select"
                    value={settings.cursorStyle}
                    onChange={(e) =>
                      void updateSettings({ cursorStyle: e.target.value as CursorStyle })
                    }
                  >
                    <option value="bar">竖线 (Bar)</option>
                    <option value="block">方块 (Block)</option>
                    <option value="underline">下划线 (Underline)</option>
                  </select>
                </div>

                <div className="field" style={{ gridColumn: 'span 4' }}>
                  <label>历史回滚行数 (Scrollback)</label>
                  <select
                    className="select"
                    value={settings.scrollback}
                    onChange={(e) => void updateSettings({ scrollback: Number(e.target.value) })}
                  >
                    <option value={5000}>5,000 行</option>
                    <option value={10000}>10,000 行（默认）</option>
                    <option value={25000}>25,000 行</option>
                    <option value={50000}>50,000 行</option>
                  </select>
                </div>

                <div className="field" style={{ gridColumn: 'span 4', justifyContent: 'flex-end' }}>
                  <label className="checkbox-label" style={{ height: 32 }}>
                    <input
                      type="checkbox"
                      checked={settings.cursorBlink}
                      onChange={(e) => void updateSettings({ cursorBlink: e.target.checked })}
                    />
                    <span>终端光标闪烁</span>
                  </label>
                </div>
              </div>
            </>
          )}

          {tab === 'network' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="jump-card" style={{ gap: 10 }}>
                <div className="jump-card-header">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                    <Globe size={14} color="#38bdf8" />
                    全局本地 VPN / 代理设置 (SOCKS5 / HTTP)
                  </span>
                </div>

                <div className="form-grid" style={{ gap: 10 }}>
                  <div className="field" style={{ gridColumn: 'span 12' }}>
                    <label>本地代理协议</label>
                    <select
                      className="select"
                      value={settings.globalProxy.type}
                      onChange={(e) => commitProxy({ type: e.target.value as ProxyType })}
                    >
                      <option value="none">关闭（直连，或由本地 VPN 的 TUN 虚拟网卡模式自动接管）</option>
                      <option value="socks5">SOCKS5 本地代理（推荐：Clash / Mihomo / v2rayN / SS）</option>
                      <option value="http">HTTP CONNECT 本地代理</option>
                    </select>
                  </div>

                  {settings.globalProxy.type !== 'none' && (
                    <>
                      <div className="field" style={{ gridColumn: 'span 12' }}>
                        <label>常用客户端端口快捷填入</label>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {PROXY_PRESETS.map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              className="btn"
                              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                              onClick={() => {
                                setProxyHost('127.0.0.1');
                                setProxyPort(String(p.port));
                                commitProxy({ type: p.type, host: '127.0.0.1', port: p.port });
                              }}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="field" style={{ gridColumn: 'span 7' }}>
                        <label>代理地址</label>
                        <input
                          className="input input-mono"
                          value={proxyHost}
                          onChange={(e) => setProxyHost(e.target.value)}
                          onBlur={() => commitProxy()}
                          placeholder="127.0.0.1"
                        />
                      </div>

                      <div className="field" style={{ gridColumn: 'span 3' }}>
                        <label>端口</label>
                        <input
                          className="input input-mono"
                          value={proxyPort}
                          onChange={(e) => setProxyPort(e.target.value)}
                          onBlur={() => commitProxy()}
                          placeholder="7890"
                        />
                      </div>

                      <div className="field" style={{ gridColumn: 'span 2', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ height: 32 }}
                          disabled={testingProxy}
                          onClick={() => void handleTestProxy()}
                        >
                          {testingProxy ? <Loader2 size={12} className="spin" /> : <PlugZap size={12} color="#38bdf8" />}
                          测试
                        </button>
                      </div>

                      <div className="field" style={{ gridColumn: 'span 6' }}>
                        <label>代理用户名（本地 VPN 通常留空）</label>
                        <input
                          className="input input-mono"
                          value={proxyUser}
                          onChange={(e) => setProxyUser(e.target.value)}
                          onBlur={() => commitProxy()}
                          placeholder="可选"
                        />
                      </div>

                      <div className="field" style={{ gridColumn: 'span 6' }}>
                        <label>代理密码（可选）</label>
                        <input
                          type="password"
                          className="input"
                          value={proxyPass}
                          onChange={(e) => setProxyPass(e.target.value)}
                          onBlur={() => commitProxy()}
                          placeholder="可选"
                        />
                      </div>
                    </>
                  )}
                </div>

                {proxyTestMsg && (
                  <div
                    className={proxyTestMsg.ok ? 'test-success-banner' : 'sftp-error'}
                    style={{ margin: 0 }}
                  >
                    {proxyTestMsg.ok && <CheckCircle2 size={14} />}
                    <span>{proxyTestMsg.text}</span>
                  </div>
                )}
              </div>

              {/* Non-destructive Batch Jump Host Switch */}
              <div className="jump-card" style={{ gap: 10 }}>
                <div className="jump-card-header">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                    <GitFork size={14} color="#fbbf24" />
                    跳板机一键无损开关（与本地 VPN 配合）
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                    {jumpSessionsCount > 0
                      ? `已启用 ${enabledJumpSessionsCount} / ${jumpSessionsCount} 个跳板会话`
                      : '暂无配置跳板机的会话'}
                  </span>
                </div>

                <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.55 }}>
                  <div>
                    • <strong>目标机无 IP 白名单时</strong>：可点击下方「绕过全部跳板机」+ 开启本地 VPN/代理直连目标机，省去跳板机一层 SSH 封装，延迟通常更低。
                  </div>
                  <div>
                    • <strong>目标机仅放行香港跳板机 IP 时</strong>：保持跳板机启用 + 开启本地 VPN/代理，链路变为 <code>本机 → 本地VPN → 香港跳板机 → 目标机</code>，既保留白名单又优化至香港线路。
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn"
                    disabled={jumpSessionsCount === 0 || enabledJumpSessionsCount === 0}
                    onClick={() => void setAllJumpHostsEnabled(false)}
                  >
                    一键绕过全部跳板机（保留配置）
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={jumpSessionsCount === 0 || enabledJumpSessionsCount === jumpSessionsCount}
                    onClick={() => void setAllJumpHostsEnabled(true)}
                  >
                    一键恢复全部跳板机
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'behavior' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-grid">
                <div className="field" style={{ gridColumn: 'span 6' }}>
                  <label>界面无损缩放比例 (Ctrl+= / Ctrl+- / Ctrl+0)</label>
                  <select
                    className="select"
                    value={String(settings.uiScale)}
                    onChange={(e) => void updateSettings({ uiScale: Number(e.target.value) })}
                  >
                    {UI_SCALE_OPTIONS.map((v) => (
                      <option key={v} value={String(v)}>
                        {Math.round(v * 100)}%{v === 1 ? '（默认标准）' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ gridColumn: 'span 6' }}>
                  <label>服务器性能监控刷新频率</label>
                  <select
                    className="select"
                    value={settings.monitorIntervalMs}
                    onChange={(e) =>
                      void updateSettings({ monitorIntervalMs: Number(e.target.value) })
                    }
                  >
                    <option value={1000}>每秒刷新 (1s)</option>
                    <option value={2000}>标准频率 (2s)</option>
                    <option value={5000}>低占用模式 (5s)</option>
                  </select>
                </div>
              </div>

              <div className="settings-toggle-list">
                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">选中文本即自动复制</div>
                    <div className="settings-toggle-desc">
                      类似 PuTTY / MobaXterm，鼠标在终端拖选文本后自动写入剪贴板
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.copyOnSelect}
                    onChange={(e) => void updateSettings({ copyOnSelect: e.target.checked })}
                  />
                </label>

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">右键直接粘贴模式</div>
                    <div className="settings-toggle-desc">
                      开启后右键无选区直接粘贴剪贴板内容；关闭时右键弹出功能菜单
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.rightClickPaste}
                    onChange={(e) => void updateSettings({ rightClickPaste: e.target.checked })}
                  />
                </label>

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">SFTP 跟随终端当前目录</div>
                    <div className="settings-toggle-desc">
                      在终端执行 cd 切换目录后，左侧 SFTP 面板自动同步跳转到相同路径
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.followTerminalDir}
                    onChange={(e) => void updateSettings({ followTerminalDir: e.target.checked })}
                  />
                </label>

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">SFTP 默认显示隐藏文件 (.dotfiles)</div>
                    <div className="settings-toggle-desc">
                      显示以点号开头的配置文件，如 .env、.bashrc、.ssh
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.showHiddenFiles}
                    onChange={(e) => void updateSettings({ showHiddenFiles: e.target.checked })}
                  />
                </label>

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">左侧会话列表紧凑单行模式</div>
                    <div className="settings-toggle-desc">
                      类似 MobaXterm 紧凑排版，一屏可完整展示 25~30+ 个会话，悬停查看 IP 与跳板机详情
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.compactSessionList}
                    onChange={(e) => void updateSettings({ compactSessionList: e.target.checked })}
                  />
                </label>

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">网络短暂断开时自动重连</div>
                    <div className="settings-toggle-desc">
                      VPN 切换节点或网络闪断时自动退避重试（最长持续约 1 分钟），网络恢复即刻重连；正常输入 exit 退出不会触发
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoReconnect}
                    onChange={(e) => void updateSettings({ autoReconnect: e.target.checked })}
                  />
                </label>

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">关闭窗口或活跃标签前弹出确认提示</div>
                    <div className="settings-toggle-desc">
                      点击右上角关闭窗口按钮、关闭活跃 SSH 标签或批量关闭标签时弹出二次确认框，防止误触断开任务
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.confirmBeforeClose}
                    onChange={(e) => void updateSettings({ confirmBeforeClose: e.target.checked })}
                  />
                </label>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
                NextTerm 使用首次信任 (TOFU) 机制记录连接过的 SSH 服务器主机指纹。当服务器重装系统或更换主机密钥后，可在此移除旧记录。
              </div>

              <div className="search-box">
                <Search size={13} />
                <input
                  value={hostQuery}
                  onChange={(e) => setHostQuery(e.target.value)}
                  placeholder="搜索主机地址或 SHA256 指纹..."
                />
              </div>

              <div className="known-hosts-list">
                {filteredHosts.length === 0 ? (
                  <div className="sftp-empty" style={{ padding: '24px 12px' }}>
                    {knownHosts.length === 0 ? '暂未记录任何已知主机指纹' : '没有匹配的主机记录'}
                  </div>
                ) : (
                  filteredHosts.map((h) => (
                    <div key={h.hostKeyId} className="known-host-row">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="known-host-id">{h.hostKeyId}</div>
                        <div className="known-host-fp" title={h.fingerprint}>
                          {h.fingerprint}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ color: '#fca5a5' }}
                        title="移除此主机指纹"
                        onClick={() => void handleRemoveHost(h.hostKeyId)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--text-3)', marginRight: 'auto' }}>
            所有偏好设置自动保存并即时生效
          </span>
          <button type="button" className="btn btn-primary" onClick={() => close(false)}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
