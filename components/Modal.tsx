'use client';

import type { ReactNode } from 'react';

type ModalProps = {
  eyebrow?: string;
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
};

export function Modal({ eyebrow = 'DATA LIVE · SUPABASE', title, onClose, wide = false, children }: ModalProps) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className={`modal-card ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h2>{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup dialog">
            ×
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
