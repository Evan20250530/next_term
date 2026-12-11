import React, { useMemo, useState } from 'react';
import {
  CornerDownLeft,
  Edit3,
  Play,
  Plus,
  Radio,
  Search,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { SnippetItem } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { ConfirmDialog } from './ConfirmDialog';

export const SnippetsPanel: React.FC = () => {
  const snippets = useAppStore((s) => s.snippets);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const saveSnippet = useAppStore((s) => s.saveSnippet);
  const deleteSnippet = useAppStore((s) => s.deleteSnippet);
  const sendCommandToTerminal = useAppStore((s) => s.sendCommandToTerminal);

  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SnippetItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SnippetItem | null>(null);

  // Editor form state
  const [name, setName] = useState('');
  const [category, setCategory] = useState('系统监控');
  const [command, setCommand] = useState('');
  const [autoExecute, setAutoExecute] = useState(true);
  const [error, setError] = useState('');

  const connectedCount = tabs.filter((t) => t.status === 'connected').length;
  const activeConnected = tabs.some((t) => t.id === activeTabId && t.status === 'connected');

  const categories = useMemo(
    () => Array.from(new Set(snippets.map((s) => s.category).filter(Boolean))).sort(),
    [snippets],
  );

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? snippets.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.command.toLowerCase().includes(q) ||
            s.category.toLowerCase().includes(q),
        )
      : snippets;
    const map = new Map<string, SnippetItem[]>();
    for (const item of list) {
      const cat = item.category || '常用命令';
      const arr = map.get(cat) ?? [];
      arr.push(item);
      map.set(cat, arr);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [snippets, query]);

  const openEditor = (item?: SnippetItem) => {
    setError('');
    if (item) {
      setEditing(item);
      setName(item.name);
      setCategory(item.category);
      setCommand(item.command);
      setAutoExecute(item.autoExecute);
    } else {
      setEditing(null);
      setName('');
      setCategory('常用命令');
      setCommand('');
      setAutoExecute(true);
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('请输入命令名称');
      return;
    }
    if (!command.trim()) {
      setError('请输入要发送的 Shell 命令');
      return;
    }
    try {
      await saveSnippet({
        id: editing?.id,
        name: name.trim(),
        category: category.trim() || '常用命令',
        command: command.trim(),
        autoExecute,
      });
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="panel-body">
      <div className="panel-toolbar">
        <div className="search-box">
          <Search size={13} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索快捷命令..."
          />
          {query && (
            <button type="button" className="tab-close" onClick={() => setQuery('')}>
              <X size={11} />
            </button>
          )}
        </div>
        <button className="icon-btn" title="新建快捷命令" onClick={() => openEditor()}>
          <Plus size={15} />
        </button>
      </div>

      <div className="session-tree">
        {grouped.length === 0 ? (
          <div className="sftp-empty">
            <Zap size={26} opacity={0.45} />
            <div>{snippets.length === 0 ? '暂无保存的快捷命令' : '没有匹配的快捷命令'}</div>
            <button className="btn btn-primary" onClick={() => openEditor()}>
              <Plus size={13} />
              添加常用命令
            </button>
          </div>
        ) : (
          grouped.map(([cat, items]) => (
            <div key={cat} style={{ marginBottom: 8 }}>
              <div className="snippet-cat-header">
                <span>{cat}</span>
                <span className="group-count">{items.length}</span>
              </div>
              {items.map((sn) => (
                <div
                  key={sn.id}
                  className="snippet-card"
                  onDoubleClick={() => sendCommandToTerminal(sn.command, sn.autoExecute)}
                  title={
                    sn.autoExecute
                      ? '双击立即在当前终端执行'
                      : '双击填充到当前终端命令行（不自动回车）'
                  }
                >
                  <div className="snippet-card-top">
                    <span className="snippet-name">{sn.name}</span>
                    <div className="snippet-actions">
                      <button
                        className="icon-btn"
                        style={{ width: 22, height: 22 }}
                        disabled={!activeConnected}
                        title={sn.autoExecute ? '立即执行' : '填充到命令行'}
                        onClick={(e) => {
                          e.stopPropagation();
                          sendCommandToTerminal(sn.command, sn.autoExecute);
                        }}
                      >
                        {sn.autoExecute ? <Play size={11} color="#4ade80" /> : <CornerDownLeft size={11} color="#60a5fa" />}
                      </button>
                      {connectedCount > 1 && (
                        <button
                          className="icon-btn"
                          style={{ width: 22, height: 22 }}
                          title={`广播发送到全部 ${connectedCount} 台已连接服务器`}
                          onClick={(e) => {
                            e.stopPropagation();
                            sendCommandToTerminal(sn.command, sn.autoExecute, true);
                          }}
                        >
                          <Radio size={11} color="#fbbf24" />
                        </button>
                      )}
                      <button
                        className="icon-btn"
                        style={{ width: 22, height: 22 }}
                        title="编辑"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditor(sn);
                        }}
                      >
                        <Edit3 size={11} />
                      </button>
                      <button
                        className="icon-btn"
                        style={{ width: 22, height: 22, color: '#fca5a5' }}
                        title="删除"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(sn);
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                  <div className="snippet-cmd">{sn.command}</div>
                </div>
              ))}
            </div>
          ))
        )}
      </div>

      {modalOpen && (
        <div className="modal-backdrop" onMouseDown={() => setModalOpen(false)}>
          <form
            className="modal"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleSave(e)}
          >
            <div className="modal-header">
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Zap size={15} color="#a78bfa" />
                {editing ? '编辑快捷命令' : '新建快捷命令'}
              </span>
              <button type="button" className="icon-btn" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="modal-body">
              {error && (
                <div className="sftp-error" style={{ margin: 0 }}>
                  {error}
                </div>
              )}
              <div className="form-grid">
                <div className="field" style={{ gridColumn: 'span 7' }}>
                  <label>命令名称 *</label>
                  <input
                    className="input"
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：重启 Nginx 服务"
                  />
                </div>
                <div className="field" style={{ gridColumn: 'span 5' }}>
                  <label>分类</label>
                  <input
                    className="input"
                    list="nextterm-snippet-cats"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="系统监控 / 容器运维"
                  />
                  <datalist id="nextterm-snippet-cats">
                    {categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div className="field" style={{ gridColumn: 'span 12' }}>
                  <label>Shell 命令内容 *</label>
                  <textarea
                    className="textarea input-mono"
                    rows={4}
                    value={command}
                    onChange={(e) => setCommand(e.target.value)}
                    placeholder="sudo systemctl reload nginx"
                  />
                </div>
                <div className="field" style={{ gridColumn: 'span 12' }}>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={autoExecute}
                      onChange={(e) => setAutoExecute(e.target.checked)}
                    />
                    <span>点击运行时自动附带回车立即执行（危险命令建议取消勾选，仅填充）</span>
                  </label>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                取消
              </button>
              <button type="submit" className="btn btn-primary">
                保存命令
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除快捷命令"
        message={`确定要删除快捷命令 "${deleteTarget?.name}" 吗？`}
        confirmLabel="删除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) void deleteSnippet(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
