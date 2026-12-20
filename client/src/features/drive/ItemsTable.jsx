import { Link } from 'react-router-dom';
import { Download, EllipsisVertical, File, FileSpreadsheet, FileText, Folder, FolderInput, Image, Pencil, Share2, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { openLink } from '@/lib/openLink';
import { formatDate, formatSize } from '@/lib/utils';
import { driveApi } from './api';

const iconOf = ({ kind, type }) => {
  if (kind === 'folder') return Folder;
  if (type.startsWith('image/')) return Image;
  if (/sheet|excel|csv/.test(type)) return FileSpreadsheet;
  return /pdf|word|text/.test(type) ? FileText : File;
};

export function ItemName({ item, plain }) {
  const Icon = iconOf(item);
  const cls = 'block max-w-full truncate text-left font-medium hover:text-primary hover:underline';
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Icon className={`size-5 shrink-0 ${item.kind === 'folder' ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden />
      <div className="min-w-0">
        {plain ? (
          <p className="truncate font-medium">{item.name}</p>
        ) : item.kind === 'folder' ? (
          <Link to={`?folder=${item.id}`} className={cls}>
            {item.name}
          </Link>
        ) : (
          <button type="button" className={cls} onClick={() => openLink(() => driveApi.url(item.id))}>
            {item.name}
          </button>
        )}
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          {item.shared && <Users className="size-3 shrink-0" aria-label="Shared" />}
          <span className="truncate">{[item.client?.name, item.folder && `in ${item.folder.name}`, item.owner].filter(Boolean).join(' · ')}</span>
        </p>
      </div>
    </div>
  );
}

function Actions({ item, onAction }) {
  const act = (name) => () => onAction(name, item);
  if (item.kind === 'folder' && item.access !== 'edit') return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${item.name}`}>
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {item.kind === 'file' && (
          <DropdownMenuItem onSelect={() => openLink(() => driveApi.url(item.id, true))}>
            <Download /> Download
          </DropdownMenuItem>
        )}
        {item.canShare && (
          <DropdownMenuItem onSelect={act('share')}>
            <Share2 /> Share
          </DropdownMenuItem>
        )}
        {item.access === 'edit' && (
          <>
            <DropdownMenuItem onSelect={act('rename')}>
              <Pencil /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={act('move')}>
              <FolderInput /> Move
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={act('trash')} className="text-destructive">
              <Trash2 /> Move to trash
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const ItemsTable = ({ items, onAction }) => (
  <DataTable
    caption="Files and folders"
    rows={items}
    columns={[
      { label: 'Name', className: 'w-full max-w-0', render: (i) => <ItemName item={i} /> },
      { label: 'Size', right: true, from: 'sm', className: 'whitespace-nowrap', render: (i) => (i.kind === 'file' ? formatSize(i.size) : '') },
      { label: 'Changed', from: 'md', className: 'whitespace-nowrap', render: (i) => formatDate(i.updatedAt) },
      { label: 'Actions', srOnly: true, className: 'w-12 py-1', render: (i) => <Actions item={i} onAction={onAction} /> },
    ]}
  />
);
