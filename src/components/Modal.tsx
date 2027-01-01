import type { ReactNode, RefObject } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ModalBackdrop } from './ModalBackdrop';
import { useModalDialog } from './useModalDialog';
import styles from './Modal.module.css';

/**
 * The centered dialog over the board: the backdrop, the panel, focus and the entrance. The children
 * are the contents, and one of them must be the heading with the id `titleId`.
 */
export function Modal({
  open,
  titleId,
  onDismiss,
  fallbackFocusRef,
  children,
}: {
  open: boolean;
  titleId: string;
  /** Runs on Escape and on a tap outside the panel. Omit it when the player must answer the dialog. */
  onDismiss?: () => void;
  /** Gets focus on close when the element that had it before is gone. See {@link useModalDialog}. */
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const panelRef = useModalDialog({ open, onDismiss, fallbackFocusRef });

  return (
    <AnimatePresence>
      {open && (
        <ModalBackdrop className={styles.backdrop} onDismiss={onDismiss}>
          <motion.div
            className={styles.panel}
            // Only a tap outside the panel dismisses.
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            ref={panelRef}
            initial={{ scale: 0.8, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.8, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 24 }}
          >
            {children}
          </motion.div>
        </ModalBackdrop>
      )}
    </AnimatePresence>
  );
}
