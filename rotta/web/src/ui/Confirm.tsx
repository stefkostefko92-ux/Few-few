import { Button } from './Button';
import { Dialog } from './Dialog';
import { Notice } from './Page';

/** Потвърждение на необратимо действие: текстът казва какво ще стане, бутонът — какво прави. */
export function Confirm({
  open,
  title,
  text,
  action,
  cancel,
  close,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  text: string;
  action: string;
  cancel: string;
  close: string;
  busy?: boolean;
  /** Why the action did not go through; the dialog stays open so it can be tried again. */
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} title={title} onClose={onClose} closeLabel={close}>
      <p className="text-ink-2">{text}</p>
      {error && (
        <div className="mt-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {cancel}
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>
          {action}
        </Button>
      </div>
    </Dialog>
  );
}
