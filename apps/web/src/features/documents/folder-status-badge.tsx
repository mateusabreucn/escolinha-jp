import { documentFolderStatusLabels, type DocumentFolderStatus } from '@escolinha/shared';
import { cn } from '@/lib/utils';

const badgeClass: Record<DocumentFolderStatus, string> = {
  missing: 'border-border text-muted-foreground',
  pending: 'border-primary text-primary',
  approved: 'border-success text-success',
  expired: 'border-danger text-danger',
  resubmit_requested: 'border-accent bg-accent text-accent-foreground',
};

/** The folder status in words (never colour alone). */
export function FolderStatusBadge({ status }: { status: DocumentFolderStatus }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
        badgeClass[status],
      )}
    >
      {documentFolderStatusLabels[status]}
    </span>
  );
}
