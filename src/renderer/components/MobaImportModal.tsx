import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  FileUp,
  Folder,
  GitFork,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Server,
  Square,
  X,
} from 'lucide-react';
import type { MobaParsedSession } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';

function sessionKey(s: { name: string; host: string; port: number; username: string }): string {
  return `${s.name.trim().toLowerCase()}|${s.host.trim().toLowerCase()}|${s.port || 22}|${s.username.trim().toLowerCase()}`;
}

function basenameLoose(p?: string): string {
  if (!p) return '';
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

export const MobaImportModal: React.FC = () => {
  const open = useAppStore((s) => s.mobaImportModalOpen);
  const setOpen = useAppStore((s) => s.setMobaImportModalOpen);
  const existingSessions = useAppStore((s) => s.sessions);
  const refreshSessions = useAppStore((s) => s.refreshSessions);
  const addToast = useAppStore((s) => s.addToast);

  const [detectedPath, setDetectedPath] = useState<string | null>(null);
  const [sourcePath, setSourcePath] = useState<string>('');
  const [parsedList, setParsedList] = useState<MobaParsedSession[]>([]);
  const [skippedNonSsh, setSkippedNonSsh] = useState(0);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [groupPrefix, setGroupPrefix] = useState('');
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const existingKeys = useMemo(
    () => new Set(existingSessions.map((s) => sessionKey(s))),
    [existingSessions],
  );

  const applyParseResult = useCallback(
    (
      sessions: MobaParsedSession[],
      srcPath: string,
      nonSshCount: number,
      currentExistingKeys: Set<string>,
    ) => {
      setSourcePath(srcPath);
      setParsedList(sessions);
      setSkippedNonSsh(nonSshCount);
      const nextSelected = new Set<number>();
      sessions.forEach((s, idx) => {
        if (!currentExistingKeys.has(sessionKey(s))) {
          nextSelected.add(idx);
        }
      });
      // If everything already exists, still leave selection empty unless user picks manually
      setSelectedIndices(nextSelected);
    },
    [],
  );

  const loadFromPath = useCallback(
    async (filePath?: string) => {
      setLoading(true);
      setError('');
      try {
        const res = await window.nextTerm.previewMobaXtermConfig(filePath);
        if (res.cancelled) {
          setLoading(false);
          return;
        }
        if (!res.ok) {
          setError(res.error || '无法解析 MobaXterm 配置文件');
          setLoading(false);
          return;
        }
        applyParseResult(res.sessions, res.sourcePath ?? '', res.skippedNonSsh, existingKeys);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [applyParseResult, existingKeys],
  );

  useEffect(() => {
    if (!open) return;
    setError('');
    setQuery('');
    setGroupPrefix('');
    setSkipDuplicates(true);
    setParsedList([]);
    setSourcePath('');
    setSkippedNonSsh(0);
    setSelectedIndices(new Set());

    let cancelled = false;
    setLoading(true);
    void window.nextTerm.detectMobaXtermConfig().then(async (det) => {
      if (cancelled) return;
      if (det.found && det.path) {
        setDetectedPath(det.path);
        const res = await window.nextTerm.previewMobaXtermConfig(det.path);
        if (cancelled) return;
        if (res.ok) {
          applyParseResult(res.sessions, res.sourcePath ?? det.path, res.skippedNonSsh, existingKeys);
        } else {
          setError(res.error || '读取本机 MobaXterm.ini 失败');
        }
      } else {
        setDetectedPath(null);
      }
      setLoading(false);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, setOpen, applyParseResult, existingKeys]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return parsedList
      .map((item, idx) => ({ item, idx, isDup: existingKeys.has(sessionKey(item)) }))
      .filter(({ item }) => {
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          item.host.toLowerCase().includes(q) ||
          item.username.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q) ||
          (item.jumpHosts ?? []).some((j) => j.host.toLowerCase().includes(q))
        );
      });
  }, [parsedList, query, existingKeys]);

  if (!open) return null;

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const allVisibleSelected =
    filteredItems.length > 0 && filteredItems.every(({ idx }) => selectedIndices.has(idx));

  const toggleAllVisible = () => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const { idx } of filteredItems) next.delete(idx);
      } else {
        for (const { idx } of filteredItems) next.add(idx);
      }
      return next;
    });
  };

  const handleImport = async () => {
    const chosen = parsedList.filter((_, idx) => selectedIndices.has(idx));
    if (chosen.length === 0) return;
    setImporting(true);
    setError('');
    try {
      const payload = chosen.map(({ warnings: _warnings, ...sessionInput }) => sessionInput);
      const res = await window.nextTerm.importMobaXtermSessions(payload, {
        skipDuplicates,
        groupPrefix: groupPrefix.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error || '导入失败');
        setImporting(false);
        return;
      }
      await refreshSessions();
      setOpen(false);
      if (res.imported > 0) {
        addToast(
          'success',
          `已成功从 MobaXterm 导入 ${res.imported} 个 SSH 会话${res.skipped > 0 ? `（跳过 ${res.skipped} 个重复项）` : ''}`,
        );
      } else {
        addToast('info', `所选 ${res.skipped} 个会话均已存在，未重复导入`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={() => setOpen(false)}>
      <div className="modal modal-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileUp size={15} color="#38bdf8" />
            导入 MobaXterm 会话配置 (.mxtsessions / MobaXterm.ini)
          </span>
          <button type="button" className="icon-btn" onClick={() => setOpen(false)}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 10 }}>
          {/* Source picker bar */}
          <div className="moba-source-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading}
                onClick={() => void loadFromPath()}
              >
                <FileUp size={13} />
                选择 .mxtsessions / MobaXterm.ini 文件
              </button>
              {detectedPath && (
                <button
                  type="button"
                  className="btn"
                  disabled={loading}
                  onClick={() => void loadFromPath(detectedPath)}
                  title={detectedPath}
                >
                  <RefreshCw size={13} className={loading ? 'spin' : ''} />
                  读取本机 MobaXterm.ini
                </button>
              )}
            </div>
            {sourcePath ? (
              <div className="moba-source-path" title={sourcePath}>
                当前来源：<code>{sourcePath}</code>
              </div>
            ) : (
              <div className="moba-source-path">
                支持直接读取本机 <code>MobaXterm.ini</code>，或在 MobaXterm 左侧右键 User sessions 导出的 <code>.mxtsessions</code> 文件
              </div>
            )}
          </div>

          {error && (
            <div className="sftp-error" style={{ margin: 0 }}>
              {error}
            </div>
          )}

          {/* Filter + Options */}
          {parsedList.length > 0 && (
            <div className="moba-controls-row">
              <button
                type="button"
                className="btn"
                style={{ height: 28 }}
                onClick={toggleAllVisible}
              >
                {allVisibleSelected ? <CheckSquare size={13} color="#60a5fa" /> : <Square size={13} />}
                {allVisibleSelected ? '取消全选' : '全选'}
              </button>

              <div className="search-box" style={{ maxWidth: 240 }}>
                <Search size={12} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="过滤会话名 / IP / 分组 / 跳板机..."
                />
                {query && (
                  <button type="button" className="tab-close" onClick={() => setQuery('')}>
                    <X size={11} />
                  </button>
                )}
              </div>

              <input
                className="input"
                style={{ height: 28, width: 170, fontSize: 12 }}
                value={groupPrefix}
                onChange={(e) => setGroupPrefix(e.target.value)}
                placeholder="可选：统一分组前缀"
                title="留空则按 MobaXterm 原目录结构导入；填写后会在原目录前加上该分组前缀"
              />

              <label className="checkbox-label" style={{ marginLeft: 'auto' }}>
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                />
                <span>跳过重复项</span>
              </label>
            </div>
          )}

          {/* Parsed Sessions Preview List */}
          <div className="moba-preview-list">
            {loading ? (
              <div className="sftp-empty" style={{ padding: '42px 16px' }}>
                <Loader2 size={24} className="spin" color="#60a5fa" />
                <div>正在解析 MobaXterm 会话配置...</div>
              </div>
            ) : parsedList.length === 0 ? (
              <div className="sftp-empty" style={{ padding: '38px 16px' }}>
                <Server size={28} opacity={0.4} />
                <div>
                  {sourcePath
                    ? '该配置文件中未发现可导入的 SSH 会话'
                    : '未检测到默认 MobaXterm.ini，请点击上方按钮选择文件'}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
                  自动保留文件夹分组、端口、用户名、私钥文件路径及多级 SSH 跳板机配置
                </div>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="sftp-empty" style={{ padding: '30px 16px' }}>
                没有匹配“{query}”的会话
              </div>
            ) : (
              filteredItems.map(({ item, idx, isDup }) => {
                const checked = selectedIndices.has(idx);
                const jumpCount = item.jumpHosts?.length ?? 0;
                const jumpLabel = (item.jumpHosts ?? []).map((j) => j.host).join(' → ');
                return (
                  <div
                    key={`${idx}-${item.name}-${item.host}`}
                    className={`moba-row ${checked ? 'checked' : ''}`}
                    onClick={() => toggleIndex(idx)}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleIndex(idx)}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <div className="moba-row-main">
                      <div className="moba-row-top">
                        <span
                          className="session-dot"
                          style={{ background: item.color || '#3b82f6' }}
                        />
                        <span className="moba-row-name">{item.name}</span>
                        {item.group && (
                          <span className="moba-group-pill" title={`分组: ${item.group}`}>
                            <Folder size={10} />
                            {item.group}
                          </span>
                        )}
                        {item.authType === 'privateKey' && (
                          <span
                            className="moba-key-pill"
                            title={`私钥: ${item.privateKeyPath}`}
                          >
                            <KeyRound size={10} />
                            {basenameLoose(item.privateKeyPath)}
                          </span>
                        )}
                        {jumpCount > 0 && (
                          <span
                            className="jump-pill"
                            title={`跳板机链路: ${jumpLabel} → ${item.host}:${item.port}`}
                          >
                            <GitFork size={10} />
                            {jumpCount > 1 ? `${jumpCount}跳` : `经由 ${jumpLabel}`}
                          </span>
                        )}
                        {isDup && <span className="moba-dup-pill">已存在</span>}
                        {item.warnings && item.warnings.length > 0 && (
                          <span
                            className="moba-warn-icon"
                            title={item.warnings.join('\n')}
                          >
                            <AlertTriangle size={12} color="#f59e0b" />
                          </span>
                        )}
                      </div>
                      <div className="moba-row-sub">
                        {item.username}@{item.host}:{item.port}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="moba-hint-bar">
            <span>
              共解析到 <strong>{parsedList.length}</strong> 个 SSH 会话
              {skippedNonSsh > 0 ? `（已自动忽略 ${skippedNonSsh} 个非 SSH 会话）` : ''}
              ，已勾选 <strong>{selectedIndices.size}</strong> 个。
            </span>
            <span style={{ color: 'var(--text-3)' }}>
              提示：私钥路径与跳板机会完整导入；密码登录会话首次连接时弹窗输入后可加密保存。
            </span>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={() => setOpen(false)}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={importing || loading || selectedIndices.size === 0}
            onClick={() => void handleImport()}
          >
            {importing ? <Loader2 size={13} className="spin" /> : <FileUp size={13} />}
            确认导入 ({selectedIndices.size})
          </button>
        </div>
      </div>
    </div>
  );
};
