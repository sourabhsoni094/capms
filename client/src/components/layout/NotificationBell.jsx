import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { cn, formatDateTime } from '@/lib/utils';
import { homePathFor, useAuthStore } from '@/stores/auth';

const fetchAll = () => api.get('/notifications', { params: { limit: 15 } }).then((r) => r.data);

export function NotificationBell() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const role = useAuthStore((s) => s.user?.role);
  const viewingAs = useAuthStore((s) => Boolean(s.impersonator));
  const { data, refetch } = useQuery({ queryKey: ['notifications'], queryFn: fetchAll, refetchInterval: 60_000 });
  const unread = data?.meta.unread || 0;

  // Viewing as someone must not clear their messages.
  const markRead = async (id) => {
    if (viewingAs) return;
    await api.post('/notifications/read', id ? { id } : {}).catch(() => {});
    qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) refetch();
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
          <Bell />
          {unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white">{unread > 9 ? '9+' : unread}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-1rem)]">
        <p className="px-2 py-1.5 text-sm font-semibold">Notifications</p>
        <DropdownMenuSeparator />
        {data?.data.length ? (
          <div className="max-h-96 overflow-y-auto">
            {data.data.map((n) => (
              <DropdownMenuItem
                key={n.id}
                className="items-start gap-2 py-2"
                onSelect={() => {
                  if (!n.read) markRead(n.id);
                  if (n.path) navigate(`${homePathFor(role)}/${n.path}`);
                }}
              >
                <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-primary')} aria-hidden />
                <span className="min-w-0">
                  <span className={cn('block', !n.read && 'font-medium')}>
                    {!n.read && <span className="sr-only">Unread: </span>}
                    {n.title}
                  </span>
                  {n.body && <span className="line-clamp-2 block text-xs text-muted-foreground">{n.body}</span>}
                  <span className="block text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                </span>
              </DropdownMenuItem>
            ))}
          </div>
        ) : (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">Nothing yet</p>
        )}
        {unread > 0 && !viewingAs && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="justify-center text-primary"
              onSelect={(e) => {
                e.preventDefault();
                markRead();
              }}
            >
              Mark all as read
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
