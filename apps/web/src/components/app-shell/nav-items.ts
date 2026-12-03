import { can, type Actor } from '@escolinha/shared';
import {
  CalendarDays,
  ClipboardList,
  Dumbbell,
  FileCheck,
  House,
  Medal,
  ScrollText,
  Settings,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { canListAthletes } from '@/features/athletes/access';
import { GROUPS_NAV_LABEL } from '@/features/groups/labels';
import { WEEK_NAV_LABEL } from '@/features/trainings/assignment-labels';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Carries the count of unread comments in this week's scheduled trainings (M5-D22). */
  showsUnreadComments?: boolean;
  /** Hides the item when it returns false. Hiding is UI only: the API checks every request. */
  visible?: (actor: Actor | null) => boolean;
}

export const navItems: NavItem[] = [
  { label: 'Início', to: '/', icon: House },
  {
    label: 'Inscrições',
    to: '/inscricoes',
    icon: ClipboardList,
    visible: (actor) => can(actor, 'enrollments.list'),
  },
  {
    label: 'Atletas',
    to: '/atletas',
    icon: Medal,
    visible: canListAthletes,
  },
  {
    label: 'Documentos',
    to: '/documentos',
    icon: FileCheck,
    visible: (actor) => can(actor, 'documents.review'),
  },
  {
    label: 'Treinos',
    to: '/treinos',
    icon: Dumbbell,
    visible: (actor) => can(actor, 'trainings.list'),
  },
  // After "Treinos", so on a phone no item that was in the bottom bar moves behind "Mais".
  {
    label: GROUPS_NAV_LABEL,
    to: '/grupos',
    icon: UsersRound,
    visible: (actor) => can(actor, 'groups.list'),
  },
  // After "Grupos": the fifth place of a coach's bar; elsewhere it only joins "Mais".
  {
    label: WEEK_NAV_LABEL,
    to: '/semana',
    icon: CalendarDays,
    showsUnreadComments: true,
    visible: (actor) => can(actor, 'assignments.readWeek'),
  },
  { label: 'Usuários', to: '/usuarios', icon: Users, visible: (actor) => can(actor, 'users.list') },
  {
    label: 'Auditoria',
    to: '/auditoria',
    icon: ScrollText,
    visible: (actor) => can(actor, 'audit-logs.read'),
  },
  {
    label: 'Configurações',
    to: '/configuracoes',
    icon: Settings,
    visible: (actor) => can(actor, 'catalogs.manage'),
  },
];

export function visibleNavItems(actor: Actor | null): NavItem[] {
  return navItems.filter((item) => item.visible?.(actor) ?? true);
}
