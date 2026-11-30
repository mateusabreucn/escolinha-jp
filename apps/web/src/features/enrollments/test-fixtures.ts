import type {
  ApprovalPreview,
  CatalogModality,
  CurrentUser,
  EnrollmentDetail,
  EnrollmentSummary,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw-server';

export const managementUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Mara Gestora',
  email: 'mara@example.com',
  roles: ['management'],
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
};

export const MODALITY = {
  running: '3f2b8c1e-5a4d-4b6e-9c7f-1a2b3c4d5e6f',
  m100: '4a1c9d2f-6b5e-4c7f-8d80-2b3c4d5e6f70',
  jump: '6c3ebf41-8d70-4e91-8fa2-4d5e6f708192',
};

export const catalogModalities: CatalogModality[] = [
  { id: MODALITY.running, name: 'Corridas', parentId: null, active: true },
  { id: MODALITY.m100, name: '100 m', parentId: MODALITY.running, active: true },
  { id: MODALITY.jump, name: 'Salto em distância', parentId: null, active: true },
];

export function mockModalities(rows: CatalogModality[] = catalogModalities) {
  server.use(http.get('*/api/catalogs/modalities', () => HttpResponse.json(rows)));
}

export function summary(overrides: Partial<EnrollmentSummary> = {}): EnrollmentSummary {
  return {
    id: 'enr-1',
    protocol: 'INS-2026-0001',
    athleteName: 'Maria Souza',
    modalityIds: [],
    status: 'pending',
    possibleDuplicate: false,
    submittedAt: '2026-11-20T15:30:00.000Z',
    ...overrides,
  };
}

export function detail(overrides: Partial<EnrollmentDetail> = {}): EnrollmentDetail {
  return {
    id: 'enr-1',
    protocol: 'INS-2026-0001',
    status: 'pending',
    possibleDuplicate: false,
    submittedAt: '2026-11-20T15:30:00.000Z',
    rejectionReason: null,
    athleteId: null,
    reviewedAt: null,
    reviewedBy: null,
    files: [
      {
        id: 'file-1',
        documentTypeId: 'type-1',
        documentTypeName: 'Documento de identidade do atleta',
        originalName: 'rg-maria.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 250_000,
      },
    ],
    formData: {
      athlete: {
        fullName: 'Maria Souza',
        cpf: '52998224725',
        rg: '1234567',
        birthDate: '2000-05-10',
        sex: 'female',
        phone: '64999990000',
        email: 'maria@example.com',
      },
      address: {
        zip: '75901000',
        street: 'Rua das Flores',
        number: '123',
        district: 'Centro',
        city: 'Rio Verde',
        state: 'GO',
      },
      school: { name: 'Escola Municipal', grade: '9º ano' },
      health: { bloodType: 'O+', allergies: 'Poeira' },
      emergencyContact: { name: 'Joana Souza', phone: '64988887777' },
      guardians: [
        {
          fullName: 'Joana Souza',
          cpf: '11144477735',
          relationship: 'mother',
          phone: '64988887777',
          email: 'joana@example.com',
        },
      ],
      sizes: { shirt: 'M', shorts: 'M', shoe: 38 },
      modalityIds: [MODALITY.m100, MODALITY.jump],
      socioeconomic: { familyIncomeRange: 'Até 2 salários', socialProgram: true },
      imageConsent: true,
      dataConsent: true,
    },
    ...overrides,
  };
}

export function mockDetail(value: EnrollmentDetail = detail()) {
  server.use(http.get('*/api/enrollments/:id', () => HttpResponse.json(value)));
}

export function preview(overrides: Partial<ApprovalPreview> = {}): ApprovalPreview {
  return {
    enrollmentId: 'enr-1',
    athlete: {
      fullName: 'Maria Souza',
      match: 'new',
      personId: null,
      minor: false,
      differences: [],
      login: { outcome: 'will_invite', email: 'maria@example.com' },
    },
    guardians: [
      {
        fullName: 'Joana Souza',
        match: 'new',
        personId: null,
        isPrimary: true,
        relationship: 'mother',
        differences: [],
        login: { outcome: 'will_invite', email: 'joana@example.com' },
      },
    ],
    blockingProblems: [],
    modalities: [{ id: MODALITY.m100, name: '100 m' }],
    documents: [
      {
        documentTypeId: 'type-1',
        documentTypeName: 'Documento de identidade do atleta',
        fileId: 'file-1',
        version: 1,
      },
    ],
    ...overrides,
  };
}

export function mockPreview(value: ApprovalPreview = preview()) {
  server.use(http.get('*/api/enrollments/:id/approval-preview', () => HttpResponse.json(value)));
}
