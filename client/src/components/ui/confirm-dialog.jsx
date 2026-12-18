import { useCallback, useState } from 'react';
import { Button } from './button';
import { Dialog } from './dialog';

/**
 * const confirm = useConfirm();
 * confirm({ title, description, confirmLabel, destructive, onConfirm: async () => ... })
 * Optional onCancel runs when it is dismissed. Render {confirm.dialog} once in the page.
 */
export function useConfirm() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => {
    if (busy) return;
    state?.onCancel?.();
    setState(null);
  }, [busy, state]);

  const confirm = useCallback((opts) => setState(opts), []);
  confirm.dialog = (
    <Dialog
      open={Boolean(state)}
      onClose={close}
      title={state?.title}
      description={state?.description}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={state?.destructive ? 'destructive' : 'default'}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await state.onConfirm?.();
                setState(null);
              } finally {
                setBusy(false);
              }
            }}
          >
            {state?.confirmLabel || 'Confirm'}
          </Button>
        </>
      }
    >
      {state?.body}
    </Dialog>
  );
  return confirm;
}
