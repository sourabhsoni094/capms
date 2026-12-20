import { Button } from './button';
import { EmptyState } from './empty-state';
import { Skeleton } from './skeleton';

/** Shows a query's loading and error states, and `children(response)` once it has loaded. */
export function QueryState({ query, what, className = 'h-64', children }) {
  if (query.isPending) return <Skeleton className={className} />;
  if (query.isError) return <EmptyState title={`Could not load ${what}`} action={<Button variant="outline" onClick={() => query.refetch()}>Try again</Button>} />;
  return children(query.data);
}
