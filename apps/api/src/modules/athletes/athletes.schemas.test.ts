import { describe, expect, it } from 'vitest';
import {
  athleteListResponseSchema,
  athleteProfileResponseSchema,
  guardianListResponseSchema,
} from './athletes.schemas.js';

/**
 * The coach projections (M5-D1) are their own schemas, picked by `view`: whatever a service hands
 * the serializer under `view: coach` is stripped to the coach fields, so a full row passed by
 * mistake never carries CPF, RG or an email to a coach.
 */

const ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const ref = { id: ID, name: 'Sub-16' };

const fullProfile = {
  id: ID,
  registrationNumber: 7,
  status: 'active',
  enrolledAt: '2026-02-01',
  leftAt: null,
  fullName: 'Maria Souza',
  cpf: '52998224725',
  rg: '1234567',
  birthDate: '2012-05-10',
  sex: 'female',
  phone: '64988881111',
  contactEmail: 'maria@example.org',
  addressZip: '75900000',
  addressStreet: 'Rua A',
  addressNumber: '10',
  addressComplement: null,
  addressDistrict: 'Centro',
  addressCity: 'Rio Verde',
  addressState: 'GO',
  schoolName: 'Escola',
  schoolGrade: '8º ano',
  shirtSize: 'M',
  shortsSize: 'M',
  shoeSize: 37,
  emergencyContactName: 'Ana',
  emergencyContactPhone: '64977776666',
  imageConsent: true,
  hasPhoto: false,
  category: ref,
  technicalLevel: ref,
  modalities: [{ id: ID, name: 'Velocidade', parentId: null, startedAt: '2026-02-01' }],
};

describe('coach response schemas', () => {
  it('strips a full profile tagged coach down to the coach profile', () => {
    const encoded = athleteProfileResponseSchema.encode({ ...fullProfile, view: 'coach' } as never);
    expect(Object.keys(encoded).sort()).toEqual([
      'birthDate',
      'category',
      'fullName',
      'hasPhoto',
      'id',
      'modalities',
      'phone',
      'sex',
      'status',
      'technicalLevel',
      'view',
    ]);
  });

  it('strips full guardians tagged coach down to name, relationship and phone', () => {
    const encoded = guardianListResponseSchema.encode({
      view: 'coach',
      guardians: [
        {
          personId: PERSON_ID,
          fullName: 'Ana Souza',
          relationship: 'mother',
          isPrimary: true,
          phone: '64999990000',
          contactEmail: 'ana@example.org',
          loginStatus: 'active',
          cpf: '52998224725',
        },
      ],
    } as never);
    expect(encoded).toEqual({
      view: 'coach',
      guardians: [
        {
          personId: PERSON_ID,
          fullName: 'Ana Souza',
          relationship: 'mother',
          phone: '64999990000',
        },
      ],
    });
  });

  it('strips full list rows tagged coach down to the coach row', () => {
    const encoded = athleteListResponseSchema.encode({
      view: 'coach',
      athletes: [{ ...fullProfile, modalities: [{ id: ID, name: 'Velocidade' }] }],
      page: 1,
      pageSize: 25,
      total: 1,
    } as never);
    expect(Object.keys(encoded.athletes[0]!).sort()).toEqual([
      'category',
      'fullName',
      'hasPhoto',
      'id',
      'modalities',
      'status',
      'technicalLevel',
    ]);
  });

  it('refuses a body with no view at all', () => {
    expect(() => athleteProfileResponseSchema.encode(fullProfile as never)).toThrow();
  });
});
