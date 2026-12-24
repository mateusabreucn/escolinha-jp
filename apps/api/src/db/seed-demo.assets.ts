import { fileURLToPath } from 'node:url';
import type { SitePartnerKind } from '@escolinha/shared';
import type { SiteAboutNumber } from './schema/site.js';

/**
 * Single manifest of all demo content and image assets for `db:seed:demo` (M9-D22).
 *
 * The photos are the ones already published on escolinhajp.com.br, stored here and never linked from
 * there: the runner of its first screen, the team, and one picture per race (the 1st and 4th are
 * cut from its photo strip). They are only cropped, never altered. Replace any relative path below
 * (under `apps/api/seed-assets/demo/`) when better originals arrive; the seed re-encodes every file
 * through the M9-2 public image pipeline (`files.public.ts`).
 */

const ASSETS_ROOT = new URL('../../seed-assets/demo/', import.meta.url);

export function resolveDemoAssetPath(relativePath: string): string {
  return fileURLToPath(new URL(relativePath, ASSETS_ROOT));
}

export interface DemoFoundationData {
  name: string;
  address: string;
  phone: string;
  email: string;
}

export const DEMO_FOUNDATION: DemoFoundationData = {
  name: 'Escolinha de Atletismo e Fundação Social JP',
  address: 'Rua 24 esq. c/ Av. 77, nº 636, Bairro Martins, CEP 75904-105, Rio Verde - GO',
  phone: '(64) 99273-7883',
  email: 'escolinhadeatletismojp@gmail.com',
};

export interface DemoSiteSettingsData {
  heroHeadline: string;
  heroSubline: string;
  heroImageAsset: string;
  aboutText: string;
  aboutImageAsset: string;
  aboutNumbers: SiteAboutNumber[];
  instagramUrl: string;
  whatsapp: string;
  openingHours: string;
  directionsNote: string;
  mapUrl: string;
}

/**
 * Real "Quem somos" text from escolinhajp.com.br plus sample preview copy and assets.
 *
 * The numbers hold only what that site proves. Its "17 anos" counts from when the school became a
 * foundation (the school is older), so it stays inside the text and is never shown as a number.
 */
export const DEMO_SITE_SETTINGS: DemoSiteSettingsData = {
  heroHeadline: 'Educando e valorizando o atletismo em Rio Verde',
  heroSubline:
    'Formação de atletas e cidadãos pelo esporte e o Circuito de Corridas de Rua da Escolinha JP.',
  heroImageAsset: 'hero.jpg',
  aboutText: [
    'A Escolinha de Atletismo e Fundação Social JP, situada na cidade de Rio Verde no Sudoeste Goiano, possui 17 anos de atuação desde que se tornou uma Fundação Social e desenvolve trabalhos relacionados ao desenvolvimento esportivo por meio da modalidade atletismo e trabalhos sociais dentro do próprio projeto e comunidade envolvida.',
    'A Escolinha foi criada para auxiliar crianças, jovens e adultos através do esporte, principalmente pessoas em situação de vulnerabilidade social por meio da modalidade atletismo. Ao longo de todos esses anos, nossa Fundação veio de encontro às necessidades de nossa cidade de incentivar e difundir a prática esportiva, buscando formar atletas de alto rendimento e que possam se tornar profissionais, além de poderem contribuir para o desenvolvimento pessoal e profissional e agregar no projeto.',
    'O atletismo de Rio Verde já é uma força, onde muitos atletas já vêm se destacando e mostrando seu potencial para representar nossa cidade, estado e até mesmo em competições no cenário nacional, servindo de incentivo para os outros jovens à prática do esporte.',
    'Atualmente o projeto tem local específico para os treinamentos. Promovemos eventos internos e externos que abrangem toda a comunidade, como grandes eventos de corrida de rua. Temos atletas representando nossa cidade em diversas provas pelo estado e pelo país.',
    'Nosso objetivo é conseguir ajudar mais jovens e adultos e montar uma equipe capaz de auxiliar os atletas e familiares a vislumbrarem um futuro dentro do esporte, seja como atleta, profissional ou cidadão.',
  ].join('\n\n'),
  aboutImageAsset: 'about.jpg',
  aboutNumbers: [{ value: '4', label: 'etapas no Circuito de Corridas de Rua' }],
  instagramUrl: 'https://www.instagram.com/escolinhajp/',
  whatsapp: '5564992737883',
  openingHours: 'Segunda a sexta, das 7h30 às 11h e das 14h às 17h30',
  directionsNote: 'Sede no Bairro Martins, esquina da Rua 24 com a Av. 77.',
  mapUrl: 'https://www.google.com/maps/search/?api=1&query=Rua+24+636+Bairro+Martins+Rio+Verde+GO',
};

export interface DemoRaceEntry {
  circuitYear: number;
  title: string;
  raceDate: string;
  city: string;
  place: string | null;
  imageAsset: string;
  registrationUrl: string | null;
  note: string | null;
  isSample: true;
}

/** Four sample street races for the given circuit year (oldest first; first has a sample link). */
export function demoRacesForYear(year: number): DemoRaceEntry[] {
  return [
    {
      circuitYear: year,
      title: '1ª Etapa',
      raceDate: `${year}-04-04`,
      city: 'Rio Verde',
      place: 'Parque Interlagos',
      imageAsset: 'races/etapa-1.jpg',
      registrationUrl: 'https://www.correagora.com.br/',
      note: 'Percursos e horários na página de inscrição',
      isSample: true,
    },
    {
      circuitYear: year,
      title: '2ª Etapa',
      raceDate: `${year}-06-13`,
      city: 'Rio Verde',
      place: 'Avenida Presidente Vargas',
      imageAsset: 'races/etapa-2.jpg',
      registrationUrl: null,
      note: 'Inscrições abrem perto da data da prova',
      isSample: true,
    },
    {
      circuitYear: year,
      title: '3ª Etapa',
      raceDate: `${year}-08-22`,
      city: 'Jataí',
      place: 'Lago Diacuí',
      imageAsset: 'races/etapa-3.jpg',
      registrationUrl: null,
      note: 'Etapa regional do Sudoeste Goiano',
      isSample: true,
    },
    {
      circuitYear: year,
      title: '4ª Etapa',
      raceDate: `${year}-11-07`,
      city: 'Rio Verde',
      place: 'Estádio Mozart Veloso do Carmo',
      imageAsset: 'races/etapa-4.jpg',
      registrationUrl: null,
      note: 'Encerramento do circuito com premiação geral',
      isSample: true,
    },
  ];
}

export interface DemoPartnerEntry {
  kind: SitePartnerKind;
  name: string;
  logoAsset: string;
  linkUrl: string | null;
  /** False for real partners taken from escolinhajp.com.br; true for invented demo entries. */
  isSample: boolean;
}

/**
 * All six partner groups (M9-D3, M9-D22).
 * Logos for realization, sponsor, supervision, timing and insurance were downloaded once from
 * escolinhajp.com.br, verified by bytes and re-encoded into `apps/api/seed-assets/demo/partners/`.
 * The `partner` group has no logos on the current site, so it uses one marked sample entry.
 */
export const DEMO_PARTNERS: DemoPartnerEntry[] = [
  {
    kind: 'realization',
    name: 'Escolinha JP',
    logoAsset: 'partners/realization-jp.png',
    linkUrl: 'https://www.instagram.com/escolinhajp/',
    isSample: false,
  },
  {
    kind: 'realization',
    name: 'Prefeitura de Rio Verde Esportes',
    logoAsset: 'partners/realization-prefeitura-rv.png',
    linkUrl: null,
    isSample: false,
  },
  {
    kind: 'sponsor',
    name: 'Açaíland',
    logoAsset: 'partners/sponsor-acailand.png',
    linkUrl: null,
    isSample: false,
  },
  {
    kind: 'sponsor',
    name: 'Machado',
    logoAsset: 'partners/sponsor-machado.png',
    linkUrl: null,
    isSample: false,
  },
  {
    kind: 'sponsor',
    name: 'Hotel Bons Tempos',
    logoAsset: 'partners/sponsor-bons-tempos.png',
    linkUrl: null,
    isSample: false,
  },
  {
    kind: 'sponsor',
    name: 'Imdor',
    logoAsset: 'partners/sponsor-imdor.png',
    linkUrl: null,
    isSample: false,
  },
  {
    kind: 'sponsor',
    name: 'Óticas Diniz',
    logoAsset: 'partners/sponsor-diniz.jpg',
    linkUrl: null,
    isSample: false,
  },
  {
    kind: 'sponsor',
    name: 'MedPrev',
    logoAsset: 'partners/sponsor-med.jpg',
    linkUrl: null,
    isSample: false,
  },
  {
    kind: 'partner',
    name: 'Apoio Esportivo Local',
    logoAsset: 'partners/partner-apoio-local.png',
    linkUrl: null,
    isSample: true,
  },
  {
    kind: 'supervision',
    name: 'FGAt',
    logoAsset: 'partners/supervision-fgat.png',
    linkUrl: null,
    isSample: false,
  },
  {
    kind: 'timing',
    name: 'Crono Club',
    logoAsset: 'partners/timing-crono.png',
    linkUrl: null,
    isSample: false,
  },
  {
    kind: 'insurance',
    name: 'Brasil Rio Corretora de Seguros',
    logoAsset: 'partners/insurance-brasil.jpg',
    linkUrl: null,
    isSample: false,
  },
];
