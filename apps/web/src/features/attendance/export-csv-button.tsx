import { getApiAttendanceReportCsv } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { readApiError } from '@/features/auth/api-error';
import { FormError } from '@/features/groups/ui-parts';
import { EXPORT_CSV, EXPORT_DENIED, exportError } from './report-labels';
import { reportQuery } from './report-query';

interface Filters {
  month: string;
  groupId: string | undefined;
}

/** The file name the API suggests, when it is a plain one; otherwise the usual one. */
function fileNameOf(disposition: string | null, month: string): string {
  const suggested = /filename="?([\w.-]+)"?/.exec(disposition ?? '')?.[1];
  return suggested ?? `frequencia-${month}.csv`;
}

/**
 * Asks for the file with the screen's own filters and reads it as bytes (the BOM that makes Excel
 * read the accents stays). Only a real CSV is saved: a refusal, a failure or a page that is not
 * the file ends in a message, never in a download of JSON or HTML.
 */
async function fetchCsv({ month, groupId }: Filters) {
  const { data, response } = await getApiAttendanceReportCsv({
    query: reportQuery(month, groupId),
    parseAs: 'blob',
    throwOnError: true,
  });
  if (!response.headers.get('content-type')?.startsWith('text/csv')) {
    throw new Error('The answer is not a CSV file.');
  }
  return {
    blob: data as unknown as Blob,
    filename: fileNameOf(response.headers.get('content-disposition'), month),
  };
}

/** Hands the bytes to the browser as a download, through a link that is never on the page. */
function save({ blob, filename }: { blob: Blob; filename: string }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** "Exportar CSV" (M6-D20): the report of the month and group on screen, for Excel. */
export function ExportCsvButton({ month, groupId }: Filters) {
  // On the mutation itself: the file is saved even if the screen was left while it came.
  const download = useMutation({ mutationFn: fetchCsv, onSuccess: save });
  const failed = download.isError && !download.isPending;

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="secondary"
        className="w-full sm:w-auto"
        disabled={download.isPending}
        onClick={() => download.mutate({ month, groupId })}
      >
        <Download aria-hidden className="size-4" />
        {download.isPending ? 'Exportando…' : EXPORT_CSV}
      </Button>
      {failed && (
        <FormError>
          {readApiError(download.error)?.code === 'forbidden'
            ? EXPORT_DENIED
            : exportError(download.variables.month)}
        </FormError>
      )}
    </div>
  );
}
