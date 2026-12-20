import { useQuery } from '@tanstack/react-query';
import { DRIVE_TRASH_DAYS } from '@capms/shared';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { driveApi, useDriveRefresh } from './api';
import { ItemName } from './ItemsTable';

export function Trash() {
  const refresh = useDriveRefresh();
  const confirm = useConfirm();
  const query = useQuery({ queryKey: ['drive', 'trash'], queryFn: driveApi.trash });
  const run = async (call) => {
    try {
      toast.success((await call()).message);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const removeForever = (item) =>
    confirm({
      title: `Delete "${item.name}" for good?`,
      description: item.kind === 'folder' ? 'Everything in the folder is deleted too. This cannot be undone.' : 'This cannot be undone.',
      confirmLabel: 'Delete for good',
      destructive: true,
      onConfirm: () => run(() => driveApi.removeForever(item.id)),
    });
  return (
    <QueryState query={query} what="the trash">
      {({ data }) => (
        <>
          <p className="mb-4 text-sm text-muted-foreground">Things here still use storage. They are deleted for good after {DRIVE_TRASH_DAYS} days.</p>
          {data.length === 0 ? (
            <EmptyState icon={Trash2} title="The trash is empty" />
          ) : (
            <DataTable
              rows={data}
              columns={[
                { label: 'Name', className: 'w-full max-w-0', render: (i) => <ItemName item={i} plain /> },
                { label: 'Deleted', from: 'sm', className: 'whitespace-nowrap', render: (i) => formatDate(i.trashedAt) },
                {
                  label: 'Actions',
                  srOnly: true,
                  render: (i) => (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => run(() => driveApi.restore(i.id))} aria-label={`Restore ${i.name}`}>
                        Restore
                      </Button>
                      {i.canPurge && (
                        <Button size="sm" variant="ghost" onClick={() => removeForever(i)} aria-label={`Delete ${i.name} for good`}>
                          <Trash2 className="text-destructive" />
                        </Button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          )}
          {confirm.dialog}
        </>
      )}
    </QueryState>
  );
}
