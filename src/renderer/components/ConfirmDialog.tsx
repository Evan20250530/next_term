import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  inputLabel?: string;
  initialInput?: string;
  inputPlaceholder?: string;
  onConfirm: (inputValue?: string) => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = '确定',
  danger = false,
  inputLabel,
  initialInput = '',
  inputPlaceholder,
  onConfirm,
  onCancel,
}) => {
  const [val, setVal] = useState(initialInput);

  useEffect(() => {
    if (open) setVal(initialInput);
  }, [open, initialInput]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputLabel && !val.trim()) return;
    onConfirm(inputLabel ? val.trim() : undefined);
  };

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <form
        className="modal modal-sm"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div className="modal-header">
          <span>{title}</span>
          <button type="button" className="icon-btn" onClick={onCancel}>
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <div style={{ color: 'var(--text-2)', fontSize: 13 }}>{message}</div>
          {inputLabel && (
            <div className="field">
              <label>{inputLabel}</label>
              <input
                className="input input-mono"
                autoFocus
                value={val}
                placeholder={inputPlaceholder}
                onChange={(e) => setVal(e.target.value)}
              />
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" autoFocus={!inputLabel} onClick={onCancel}>
            取消
          </button>
          <button
            type="submit"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={Boolean(inputLabel && !val.trim())}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
