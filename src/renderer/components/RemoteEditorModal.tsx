import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileCode2, Loader2, Save, X } from 'lucide-react';
import { formatBytes } from '../../shared/format';
import { useAppStore } from '../store/useAppStore';

export const RemoteEditorModal: React.FC = () => {
  const editor = useAppStore((s) => s.remoteEditor);
  const closeRemoteEditor = useAppStore((s) => s.closeRemoteEditor);
  const sftpRefresh = useAppStore((s) => s.sftpRefresh);
  const addToast = useAppStore((s) => s.addToast);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [originalContent, setOriginalContent] = useState('');
  const [content, setContent] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const isDirty = content !== originalContent;

  useEffect(() => {
    if (!editor.open || !editor.tabId || !editor.remotePath) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setOriginalContent('');
    setContent('');

    void window.nextTerm.sftpReadText(editor.tabId, editor.remotePath).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) {
        setError(res.error || '无法读取远端文件');
        return;
      }
      const text = res.content ?? '';
      setOriginalContent(text);
      setContent(text);
      setFileSize(res.size ?? text.length);
      requestAnimationFrame(() => textareaRef.current?.focus());
    });

    return () => {
      cancelled = true;
    };
  }, [editor.open, editor.tabId, editor.remotePath]);

  const handleSave = async () => {
    if (!editor.tabId || !editor.remotePath || saving || loading) return;
    setSaving(true);
    setError('');
    const res = await window.nextTerm.sftpWriteText(editor.tabId, editor.remotePath, content);
    setSaving(false);
    if (!res.ok) {
      setError(res.error || '保存失败');
      return;
    }
    setOriginalContent(content);
    setFileSize(new TextEncoder().encode(content).length);
    addToast('success', `已保存远端文件: ${editor.fileName}`);
    void sftpRefresh(editor.tabId);
  };

  const requestClose = () => {
    if (isDirty) {
      if (!window.confirm('当前文件有未保存的修改，确定要放弃修改并关闭吗？')) return;
    }
    closeRemoteEditor();
  };

  useEffect(() => {
    if (!editor.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const lineCount = useMemo(() => content.split('\n').length, [content]);

  if (!editor.open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={requestClose}>
      <div className="modal modal-editor" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <FileCode2 size={15} color="#38bdf8" style={{ flexShrink: 0 }} />
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={editor.remotePath}
            >
              {editor.fileName}
            </span>
            <span className="editor-path-badge" title={editor.remotePath}>
              {editor.remotePath}
            </span>
            {isDirty && <span className="editor-dirty-dot">未保存</span>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={loading || saving || !isDirty || Boolean(error)}
              onClick={() => void handleSave()}
              title="保存修改回远端服务器 (Ctrl+S)"
            >
              {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
              保存 (Ctrl+S)
            </button>
            <button type="button" className="icon-btn" onClick={requestClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="editor-body">
          {loading ? (
            <div className="sftp-empty" style={{ margin: 'auto' }}>
              <Loader2 size={24} className="spin" color="#60a5fa" />
              <div>正在从远端服务器加载文件内容...</div>
            </div>
          ) : error ? (
            <div className="sftp-error" style={{ margin: 16 }}>
              {error}
            </div>
          ) : (
            <div className="editor-surface">
              <div ref={gutterRef} className="editor-gutter" aria-hidden="true">
                {Array.from({ length: lineCount }, (_, i) => (
                  <div key={i}>{i + 1}</div>
                ))}
              </div>
              <textarea
                ref={textareaRef}
                className="editor-textarea"
                value={content}
                spellCheck={false}
                onChange={(e) => setContent(e.target.value)}
                onScroll={(e) => {
                  if (gutterRef.current) {
                    gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const next = `${content.slice(0, start)}  ${content.slice(end)}`;
                    setContent(next);
                    requestAnimationFrame(() => {
                      el.selectionStart = el.selectionEnd = start + 2;
                    });
                  }
                }}
              />
            </div>
          )}
        </div>

        <div className="editor-statusbar">
          <span>UTF-8</span>
          <span>{lineCount} 行</span>
          <span>{formatBytes(fileSize)}</span>
          <span style={{ marginLeft: 'auto' }}>Ctrl+S 保存 · Tab 缩进 · Esc 关闭</span>
        </div>
      </div>
    </div>
  );
};
