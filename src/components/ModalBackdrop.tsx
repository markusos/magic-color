import type { MouseEvent, ReactNode } from 'react';
import { motion, useIsPresent } from 'framer-motion';

/** Stop a click before it reaches a control in the exiting overlay. */
const swallowClick = (event: MouseEvent) => event.stopPropagation();

/** Keep a press from moving focus back into the exiting overlay. The browser would drop that focus. */
const refuseFocus = (event: MouseEvent) => event.preventDefault();

/**
 * The fading backdrop around a modal panel. Render it as a direct child of `AnimatePresence`.
 *
 * `AnimatePresence` keeps the closed overlay on screen for its exit animation, with live buttons. A
 * double tap on "Next Level" then activated the button again and skipped a level. While the overlay
 * exits, this backdrop stops each click in the capture phase. Keyboard and screen-reader activation
 * also arrive as clicks. The backdrop still covers the board, so the second tap does not hit a tube.
 */
export function ModalBackdrop({
  className,
  onDismiss,
  children,
}: {
  className: string | undefined;
  /** Runs on a tap outside the panel. Omit it when the player must answer the dialog. */
  onDismiss?: () => void;
  children: ReactNode;
}) {
  const isPresent = useIsPresent();

  return (
    <motion.div
      className={className}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onMouseDownCapture={isPresent ? undefined : refuseFocus}
      onClickCapture={isPresent ? undefined : swallowClick}
      onClick={onDismiss}
    >
      {children}
    </motion.div>
  );
}
