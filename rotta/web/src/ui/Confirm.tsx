import { Button } from './Button';
import { Dialog } from './Dialog';

/** Потвърждение на необратимо действие: текстът казва какво ще стане, бутонът — какво прави. */
export function Confirm({
  open,
  title,
  text,
  action,
  cancel,
  close,
  busy,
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
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} title={title} onClose={onClose} closeLabel={close}>
      <p className="text-ink-2">{text}</p>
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
