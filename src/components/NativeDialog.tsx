import { useEffect, useRef, type ReactNode } from 'react';

interface NativeDialogProps {
  open: boolean;
  onClose?: () => void;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  ariaLabel?: string;
  /** Allow dismissing via Esc / mobile back gesture (default true) */
  dismissible?: boolean;
  /** Allow clicking outside the dialog to dismiss (default true when dismissible) */
  lightDismiss?: boolean;
  /** Full-viewport dialog mode (e.g. PDF viewer or projector QR) */
  fullscreen?: boolean;
  className?: string;
  onContextMenu?: React.MouseEventHandler<HTMLDialogElement>;
  onDragStart?: React.DragEventHandler<HTMLDialogElement>;
  children: ReactNode;
}

export function NativeDialog({
  open,
  onClose,
  ariaLabelledBy,
  ariaDescribedBy,
  ariaLabel,
  dismissible = true,
  lightDismiss = true,
  fullscreen = false,
  className = '',
  onContextMenu,
  onDragStart,
  children,
}: NativeDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);

  // Sync React `open` state with native top-layer showModal() / close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  const canLightDismiss = dismissible && lightDismiss && !fullscreen;
  const closedByValue = !dismissible
    ? 'none'
    : canLightDismiss
      ? 'any'
      : 'closerequest';

  const isOutsideDialog = (e: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement) => {
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (!canLightDismiss) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;
    pressedOutsideRef.current = isOutsideDialog(e, e.currentTarget);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (!canLightDismiss) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;
    if (pressedOutsideRef.current && isOutsideDialog(e, e.currentTarget)) {
      onClose?.();
    }
    pressedOutsideRef.current = false;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      aria-label={ariaLabel}
      {...({ closedby: closedByValue } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) {
          onClose?.();
        }
      }}
      onClose={() => {
        if (open && dismissible) {
          onClose?.();
        }
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onContextMenu={onContextMenu}
      onDragStart={onDragStart}
      className={`app-dialog ${fullscreen ? 'app-dialog--fullscreen' : ''} ${className}`.trim()}
    >
      {children}
    </dialog>
  );
}
