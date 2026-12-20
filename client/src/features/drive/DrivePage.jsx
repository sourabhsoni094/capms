import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DRIVE_MAX_MB, DRIVE_TYPES } from '@capms/shared';
import { ChevronRight, FolderOpen, FolderPlus, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { SearchInput } from '@/components/ui/list-controls';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { UsageBar } from '@/components/ui/usage-bar';
import { useDebounced } from '@/lib/useDebounced';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { driveApi, useDriveRefresh } from './api';
import { FolderDialog, MoveDialog, RenameDialog, ShareDialog } from './dialogs';
import { ItemsTable } from './ItemsTable';
import { Trash } from './Trash';
import { useUpload } from './useUpload';

const Crumbs = ({ crumbs, folder }) => (
  <nav aria-label="Folders" className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
    {folder ? (
      <>
        <Link to="?" className="text-muted-foreground hover:text-foreground hover:underline">
          Drive
        </Link>
        {crumbs.map((c) => (
          <span key={c.id} className="flex items-center gap-1">
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            <Link to={`?folder=${c.id}`} className="text-muted-foreground hover:text-foreground hover:underline">
              {c.name}
            </Link>
          </span>
        ))}
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        <span className="font-medium" aria-current="page">
          {folder.name}
        </span>
      </>
    ) : (
      <span className="font-medium">Drive</span>
    )}
  </nav>
);

function Browser({ folderId }) {
  const refresh = useDriveRefresh();
  const input = useRef(null);
  const [text, setText] = useState('');
  const [over, setOver] = useState(false);
  const [dialog, setDialog] = useState(null); // { name, item }
  const search = useDebounced(text.trim(), 300);
  const query = useQuery({ queryKey: ['drive', 'list', folderId], queryFn: () => driveApi.list(folderId) });
  const found = useQuery({ queryKey: ['drive', 'search', search], queryFn: () => driveApi.search(search), enabled: Boolean(search) });
  const { now, upload } = useUpload(folderId);
  const close = () => setDialog(null);

  async function onAction(name, item) {
    if (name !== 'trash') return setDialog({ name, item });
    try {
      await driveApi.remove(item.id);
      refresh();
      toast.success(`"${item.name}" is in the trash`, { action: { label: 'Undo', onClick: () => driveApi.restore(item.id).then(refresh, (err) => toast.error(errorMessage(err))) } });
    } catch (err) {
      toast.error(errorMessage(err));
    }
    return undefined;
  }

  return (
    <QueryState query={query} what="the drive">
      {({ data: { folder, crumbs, items, usage, canAdd } }) => {
        const drop = canAdd && !search;
        return (
          <div
            className={cn('relative space-y-4 rounded-lg', over && 'outline-dashed outline-2 outline-offset-8 outline-primary')}
            onDragOver={(e) => {
              if (!drop || !e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
            onDrop={(e) => {
              setOver(false);
              if (!drop) return;
              e.preventDefault();
              upload(e.dataTransfer.files);
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Crumbs crumbs={crumbs} folder={folder} />
              {canAdd && (
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setDialog({ name: 'folder' })}>
                    <FolderPlus /> New folder
                  </Button>
                  <input
                    ref={input}
                    type="file"
                    multiple
                    hidden
                    aria-label="Files to upload"
                    accept={DRIVE_TYPES.map((t) => `.${t}`).join(',')}
                    onChange={(e) => {
                      upload(e.target.files);
                      e.target.value = ''; // so picking the same file again still fires
                    }}
                  />
                  <Button onClick={() => input.current.click()} loading={Boolean(now)}>
                    <Upload /> Upload
                  </Button>
                </div>
              )}
            </div>
            <div className="grid items-center gap-4 sm:grid-cols-[1fr_16rem]">
              <SearchInput value={text} onChange={setText} label="Search files and folders" placeholder="Search the whole drive" />
              <UsageBar label="Storage" used={Number((usage.bytes / 1024 ** 3).toFixed(2))} limit={usage.limitGb} unit=" GB" />
            </div>
            {now && (
              <p role="status" className="text-sm text-muted-foreground">
                Uploading {now.name} {now.of > 1 && `(${now.at} of ${now.of})`} {now.percent}%
              </p>
            )}
            {search ? (
              <QueryState query={found} what="the results">
                {({ data }) => (data.length ? <ItemsTable items={data} onAction={onAction} /> : <EmptyState title="Nothing matches" description="Only names are searched, not what is in the files." />)}
              </QueryState>
            ) : items.length ? (
              <ItemsTable items={items} onAction={onAction} />
            ) : (
              <EmptyState
                icon={FolderOpen}
                title={folder ? 'This folder is empty' : 'Nothing here yet'}
                description={canAdd ? `Drop files here or use Upload. PDF, Office, text, zip and image files, up to ${DRIVE_MAX_MB} MB each.` : 'Files and folders shared with you show up here.'}
              />
            )}
            {dialog?.name === 'folder' && <FolderDialog parentId={folderId} onClose={close} />}
            {dialog?.name === 'rename' && <RenameDialog item={dialog.item} onClose={close} />}
            {dialog?.name === 'move' && <MoveDialog item={dialog.item} parentId={search ? dialog.item.folder?.id : folderId} onClose={close} />}
            {dialog?.name === 'share' && <ShareDialog item={dialog.item} onClose={close} />}
          </div>
        );
      }}
    </QueryState>
  );
}

export default function DrivePage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState('files');
  const { canAny } = usePermission();
  const owner = useAuthStore((s) => s.user.isOwner);
  const team = owner || canAny(['drive.create', 'drive.edit']);
  const folder = params.get('folder');
  return (
    <>
      <PageHeader title={team ? 'My Drive' : 'Shared Drive'} description={team ? 'The firm’s files. Others see only what is shared with them.' : 'Files and folders shared with you.'} />
      <Tabs idBase="drive" value={tab} onChange={setTab} className="mb-6" tabs={[{ value: 'files', label: 'Files' }, { value: 'trash', label: 'Trash' }]} />
      <TabPanel idBase="drive" value="files" current={tab}>
        <Browser key={folder} folderId={folder} />
      </TabPanel>
      <TabPanel idBase="drive" value="trash" current={tab}>
        <Trash />
      </TabPanel>
    </>
  );
}
