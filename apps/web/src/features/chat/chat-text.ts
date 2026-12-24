import type { ChatAnswerSentItem, ChatItem } from '@escolinha/api-client';
import { addDays, longDay } from '@/features/trainings/assignment-labels';
import { formatDateTime } from '@/lib/format-date-time';
import { formatDay, todayInBrazil } from '@/lib/format-day';

/** "Conversa" is the glossary's term for the chat of one athlete (provisional). */
export const CHAT_TITLE = 'Conversas';
export const AUDIENCE = 'Treinadores, responsáveis e gestão veem esta conversa.';
export const NOTHING_YET = 'Nenhuma mensagem ainda';
export const DELETED_MESSAGE = 'Mensagem apagada';
/** The API's own sentence for `chat_read_only`, said before anyone tries. */
export const READ_ONLY =
  'Como o(a) atleta já tem acesso ao painel, só ele(a) escreve. Você pode acompanhar a conversa.';

/** `1 não lida`, `12 não lidas`, `mais de 99 não lidas`: what the badge's "99+" means. */
export function unreadLabel(count: number): string {
  if (count > 99) return 'mais de 99 não lidas';
  return count === 1 ? '1 não lida' : `${count} não lidas`;
}

const firstName = (name: string) => name.split(' ')[0] ?? name;

/** `Feito · Esforço: 7 de 10`. */
export function answerLabel({
  completed,
  effort,
}: Pick<ChatAnswerSentItem, 'completed' | 'effort'>) {
  const done = completed ? 'Feito' : 'Não feito';
  return effort === null ? done : `${done} · Esforço: ${effort} de 10`;
}

/** The last item of a conversation in one line, for the list. */
export function previewOf(item: ChatItem, userId: string): string {
  if (item.type === 'training_assigned') return `Treino agendado: ${item.assignment.title}`;
  if (item.type === 'answer_sent') return `Resposta: ${answerLabel(item)}`;
  if (item.body === null) return DELETED_MESSAGE;
  const mine = item.author.userId === userId;
  if (item.type === 'training_comment') {
    return `${mine ? 'Você comentou' : `${firstName(item.author.name)} comentou`}: ${item.body}`;
  }
  return `${mine ? 'Você' : firstName(item.author.name)}: ${item.body}`;
}

/** The calendar day of an instant in Rio Verde. */
export const dayOf = (at: string) => todayInBrazil(new Date(at));
export const timeOf = (at: string) => formatDateTime(at).slice(11);

/** `Hoje`, `Ontem` or `quarta-feira, 02/12/2026`. */
export function daySeparator(day: string, today: string): string {
  if (day === today) return 'Hoje';
  return day === addDays(today, -1) ? 'Ontem' : longDay(day);
}

/** When the last item came, as short as it can be: `14:32`, `Ontem`, `02/12` or `02/12/2025`. */
export function shortWhen(at: string, today: string): string {
  const day = dayOf(at);
  if (day === today) return timeOf(at);
  if (day === addDays(today, -1)) return 'Ontem';
  return day.slice(0, 4) === today.slice(0, 4) ? formatDay(day).slice(0, 5) : formatDay(day);
}

/** What a screen reader hears when something arrives while the conversation is open. */
export function announcementOf(items: ChatItem[]): string {
  if (items.length > 1) return `${items.length} mensagens novas`;
  const [item] = items;
  if (item?.type === 'message') {
    return `Nova mensagem de ${item.author.name}: ${item.body ?? DELETED_MESSAGE}`;
  }
  if (item?.type === 'training_comment') {
    return `Novo comentário de ${item.author.name}: ${item.body ?? DELETED_MESSAGE}`;
  }
  return '';
}
