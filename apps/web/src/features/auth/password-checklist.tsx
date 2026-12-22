import { passwordRequirements, type PasswordRequirements } from '@escolinha/shared';
import { Check, Circle } from 'lucide-react';

/** The requirements in display order. `sentence` completes "A senha precisa ter …". */
const REQUIREMENT_TEXTS: { key: keyof PasswordRequirements; label: string; sentence: string }[] = [
  { key: 'length', label: 'De 8 a 128 caracteres', sentence: 'de 8 a 128 caracteres' },
  { key: 'uppercase', label: 'Uma letra maiúscula', sentence: 'uma letra maiúscula' },
  { key: 'lowercase', label: 'Uma letra minúscula', sentence: 'uma letra minúscula' },
  { key: 'digit', label: 'Um número', sentence: 'um número' },
  {
    key: 'special',
    label: 'Um caractere especial (como ! @ # ?)',
    sentence: 'um caractere especial',
  },
];

/** A password among the last five the user had (the API's 422 `password_reused`). */
export const REUSED_PASSWORD_MESSAGE = 'Use uma senha diferente das últimas cinco.';

/** pt-BR sentence for the first unmet requirement, or null when the password passes them all. */
export function firstMissingRequirement(password: string): string | null {
  const met = passwordRequirements(password);
  const missing = REQUIREMENT_TEXTS.find(({ key }) => !met[key]);
  return missing ? `A senha precisa ter ${missing.sentence}.` : null;
}

/**
 * Live list of the password requirements, from the rule shared with the API. State is told by icon
 * and by text (read out as "atendido" / "pendente"), never by colour alone. The email rule is
 * left to the API: the page doesn't know the email.
 */
export function PasswordChecklist({ id, password }: { id: string; password: string }) {
  const met = passwordRequirements(password);
  return (
    <ul
      id={id}
      aria-label="Requisitos da senha"
      aria-live="polite"
      className="flex flex-col gap-1 text-sm"
    >
      {REQUIREMENT_TEXTS.map(({ key, label }) => (
        <li
          key={key}
          className={`flex items-start gap-2 ${met[key] ? 'font-medium text-success' : 'text-muted-foreground'}`}
        >
          {met[key] ? (
            <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          ) : (
            <Circle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          )}
          <span>{label}</span>
          <span className="sr-only">{met[key] ? ', atendido' : ', pendente'}</span>
        </li>
      ))}
    </ul>
  );
}
