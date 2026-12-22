import { can, type Actor } from '@escolinha/shared';
import {
  CalendarDays,
  ChartColumn,
  ClipboardList,
  Dumbbell,
  FileCheck,
  Globe,
  House,
  Medal,
  Megaphone,
  Package,
  ScrollText,
  Settings,
  Trophy,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { FREQUENCY_NAV_LABEL } from '@/features/attendance/report-labels';
import { canOpenFrequency } from '@/features/attendance/use-pending-justifications';
import { canListAthletes } from '@/features/athletes/access';
import { canSeeEvents } from '@/features/events/access';
import { EVENTS_TITLE } from '@/features/events/labels';
import { MURAL_TITLE } from '@/features/feed/labels';
import { GROUPS_NAV_LABEL } from '@/features/groups/labels';
import { INVENTORY_TITLE } from '@/features/inventory/labels';
import { SITE_TITLE } from '@/features/site/labels';
import { WEEK_NAV_LABEL } from '@/features/trainings/assignment-labels';

export type NavBadge =
  | 'unreadComments'
  | 'pendingJustifications'
  | 'authorizationsToReview'
  | 'unreadPosts'
  | 'lowStock';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** One line on what the area is for, shown on its home tile. Every entry but "Início". */
  description?: string;
  /**
   * The count shown next to the entry: unread comments (M5-D22), justifications to decide or
   * travel authorizations to review (M7-D12).
   */
  badge?: NavBadge;
  /** Hides the item when it returns false. Hiding is UI only: the API checks every request. */
  visible?: (actor: Actor | null) => boolean;
}

export const navItems: NavItem[] = [
  { label: 'Início', to: '/', icon: House },
  {
    label: 'Inscrições',
    to: '/inscricoes',
    description: 'Pedidos de inscrição para analisar.',
    icon: ClipboardList,
    visible: (actor) => can(actor, 'enrollments.list'),
  },
  {
    label: 'Atletas',
    to: '/atletas',
    description: 'Fichas e dados dos atletas.',
    icon: Medal,
    visible: canListAthletes,
  },
  {
    label: 'Documentos',
    to: '/documentos',
    description: 'Documentos enviados para revisão.',
    icon: FileCheck,
    visible: (actor) => can(actor, 'documents.review'),
  },
  {
    label: 'Treinos',
    to: '/treinos',
    description: 'Treinos criados e agendados.',
    icon: Dumbbell,
    visible: (actor) => can(actor, 'trainings.list'),
  },
  // The coach's bottom bar holds four items and "Mais": "Minha semana" (the roll call, the
  // comments) stays in it, so it comes before "Grupos" and "Frequência".
  {
    label: WEEK_NAV_LABEL,
    to: '/semana',
    description: 'Treinos agendados na semana.',
    icon: CalendarDays,
    badge: 'unreadComments',
    visible: (actor) => can(actor, 'assignments.readWeek'),
  },
  {
    label: GROUPS_NAV_LABEL,
    to: '/grupos',
    description: 'Grupos de atletas e treinadores.',
    icon: UsersRound,
    visible: (actor) => can(actor, 'groups.list'),
  },
  {
    label: FREQUENCY_NAV_LABEL,
    to: '/frequencia',
    description: 'Presenças, faltas e justificativas.',
    icon: ChartColumn,
    badge: 'pendingJustifications',
    visible: canOpenFrequency,
  },
  // After "Frequência", so a coach finds it under "Mais" (spec M7 §4.2).
  {
    label: EVENTS_TITLE,
    to: '/eventos',
    description: 'Competições, convocações e eventos.',
    icon: Trophy,
    badge: 'authorizationsToReview',
    visible: canSeeEvents,
  },
  // Visible to every signed-in user; stays directly in a family's bottom bar and behind "Mais"
  // for coaches and management so their first four items stay unchanged (spec M8 §4.2, §10).
  {
    label: MURAL_TITLE,
    to: '/mural',
    description: 'Avisos, notícias e enquetes.',
    icon: Megaphone,
    badge: 'unreadPosts',
  },
  {
    label: INVENTORY_TITLE,
    to: '/estoque',
    description: 'Uniformes, materiais e empréstimos.',
    icon: Package,
    badge: 'lowStock',
    visible: (actor) => can(actor, 'inventoryItems.list'),
  },
  {
    label: SITE_TITLE,
    to: '/site',
    description: 'Conteúdo da página pública.',
    icon: Globe,
    visible: (actor) => can(actor, 'site.manage'),
  },
  {
    label: 'Usuários',
    to: '/usuarios',
    description: 'Contas de quem acessa o sistema.',
    icon: Users,
    visible: (actor) => can(actor, 'users.list'),
  },
  {
    label: 'Auditoria',
    to: '/auditoria',
    description: 'Histórico de alterações no sistema.',
    icon: ScrollText,
    visible: (actor) => can(actor, 'audit-logs.read'),
  },
  {
    label: 'Configurações',
    to: '/configuracoes',
    description: 'Cadastros e regras da fundação.',
    icon: Settings,
    visible: (actor) => can(actor, 'catalogs.manage'),
  },
];

export function visibleNavItems(actor: Actor | null): NavItem[] {
  return navItems.filter((item) => item.visible?.(actor) ?? true);
}
