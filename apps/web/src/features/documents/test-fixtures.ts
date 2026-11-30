import type {
  DocumentFolder,
  DocumentFolderEntry,
  DocumentVersion,
  ReviewQueue,
  ReviewQueueItem,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw-server';

export const ATHLETE_ID = '7d1f0c52-3b8e-4f1a-9a64-0e5c2b7d9a10';

export const TYPE = {
  identity: 'a0000000-0000-4000-8000-000000000001',
  residence: 'a0000000-0000-4000-8000-000000000002',
  medical: 'a0000000-0000-4000-8000-000000000003',
  guardianId: 'a0000000-0000-4000-8000-000000000004',
  photo: 'a0000000-0000-4000-8000-000000000005',
};

export function version(overrides: Partial<DocumentVersion> = {}): DocumentVersion {
  return {
    id: 'd0000000-0000-4000-8000-000000000001',
    documentTypeId: TYPE.identity,
    version: 1,
    status: 'pending',
    originalName: 'rg-maria.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 250000,
    uploadedAt: '2026-11-20T15:00:00.000Z',
    reviewedAt: null,
    reviewNote: null,
    expiresAt: null,
    fromEnrollment: false,
    ...overrides,
  };
}

export function entry(
  type: { id: string; name: string; requirement?: 'enrollment' | 'competition' | 'optional' },
  status: DocumentFolderEntry['status'],
  current: DocumentVersion | null,
  previousVersions: DocumentVersion[] = [],
): DocumentFolderEntry {
  return {
    status,
    current,
    previousVersions,
    documentType: {
      id: type.id,
      name: type.name,
      requirement: type.requirement ?? 'enrollment',
      minorsOnly: false,
      validityMonths: null,
    },
  };
}

export function folder(types: DocumentFolderEntry[]): DocumentFolder {
  return { athleteId: ATHLETE_ID, minor: true, types };
}

/** The folder route answers with the value `current()` returns at each request. */
export function mockFolder(current: () => DocumentFolder) {
  server.use(http.get('*/api/athletes/:id/documents', () => HttpResponse.json(current())));
}

export function queueItem(overrides: Partial<ReviewQueueItem> = {}): ReviewQueueItem {
  return {
    id: 'e0000000-0000-4000-8000-000000000001',
    documentTypeId: TYPE.identity,
    documentType: { id: TYPE.identity, name: 'Documento de identidade do atleta' },
    athlete: { id: ATHLETE_ID, fullName: 'Maria Souza', registrationNumber: 1 },
    version: 1,
    status: 'pending',
    originalName: 'rg-maria.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 250000,
    uploadedAt: '2026-11-20T15:00:00.000Z',
    reviewedAt: null,
    reviewNote: null,
    expiresAt: null,
    fromEnrollment: false,
    ...overrides,
  };
}

export function queue(
  documents: ReviewQueueItem[],
  overrides: Partial<ReviewQueue> = {},
): ReviewQueue {
  return { documents, page: 1, pageSize: 25, total: documents.length, ...overrides };
}
