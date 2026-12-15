import { getApiUsersOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';

/** The API caps a search at this many users; a longer match list asks for a narrower search. */
const PAGE_SIZE = 20;
/** Fewer letters than this match too many users to be worth a request. */
const MIN_LENGTH = 2;
const DEBOUNCE_MS = 300;

interface Author {
  id: string;
  fullName: string;
}

/** `value`, but only once it has stayed the same for `delayMs`. */
function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function Note({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <p
      role={alert ? 'alert' : 'status'}
      className="px-3 py-2 text-sm text-muted-foreground [overflow-wrap:anywhere]"
    >
      {children}
    </p>
  );
}

/**
 * The audit "Autor" filter: a combobox that searches users by name or email as the admin types,
 * so any author can be reached however many users exist. `value` is the chosen user's id (empty
 * for everyone); the name stays on screen in a chip while the search text changes.
 */
export function AuthorFilter({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (userId: string) => void;
}) {
  const listId = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [chosen, setChosen] = useState<Author | null>(null);
  // The chip is shown only while it matches what the filter holds (the parent may reset it).
  const author = value !== '' && chosen?.id === value ? chosen : null;

  const typed = text.trim();
  const term = useDebounced(typed, DEBOUNCE_MS);
  const waiting = typed !== term;
  const users = useQuery({
    ...getApiUsersOptions({ query: { search: term, pageSize: PAGE_SIZE } }),
    enabled: term.length >= MIN_LENGTH,
    retry: false,
  });
  const found = users.data?.users ?? [];

  let panel: ReactNode = null;
  let listed = false;
  if (open && typed !== '') {
    if (typed.length < MIN_LENGTH) {
      panel = <Note>Digite ao menos {MIN_LENGTH} letras para buscar.</Note>;
    } else if (waiting || users.isPending) {
      panel = <Note>Buscando usuários…</Note>;
    } else if (users.isError) {
      panel = (
        <div className="flex flex-col items-start gap-1 px-3 py-2">
          <Note alert>Não foi possível buscar os usuários.</Note>
          <button
            type="button"
            className="min-h-11 rounded-md px-3 text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onClick={() => void users.refetch()}
          >
            Tentar novamente
          </button>
        </div>
      );
    } else if (found.length === 0) {
      panel = <Note>Nenhum usuário encontrado</Note>;
    } else {
      listed = true;
      panel = (
        <>
          <ul id={listId} role="listbox" aria-label="Usuários encontrados">
            {found.map((user, index) => (
              <li
                key={user.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className="flex min-h-11 cursor-pointer flex-col justify-center px-3 py-1 aria-selected:bg-muted"
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(user)}
              >
                <span className="font-medium [overflow-wrap:anywhere]">{user.fullName}</span>
                <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {user.email}
                </span>
              </li>
            ))}
          </ul>
          {(users.data?.total ?? 0) > found.length && (
            <Note>Há mais usuários. Digite mais letras para refinar.</Note>
          )}
        </>
      );
    }
  }

  function choose(user: Author) {
    setChosen({ id: user.id, fullName: user.fullName });
    onChange(user.id);
    setText('');
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const last = found.length - 1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!listed) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(
        active === -1 && step === -1 ? last : (active + step + found.length) % found.length,
      );
    } else if (event.key === 'Enter') {
      // Never submit the form around the filters.
      event.preventDefault();
      const user = listed ? found[active] : undefined;
      if (user) choose(user);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Input
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          maxLength={120}
          placeholder="Buscar por nome ou e-mail"
          aria-expanded={listed}
          aria-controls={listed ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={listed && active >= 0 ? `${listId}-${active}` : undefined}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
        {panel && (
          // Keeps the focus in the input, so a tap on an option or on "Tentar novamente" lands.
          <div
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-border bg-background shadow-md lg:w-80 lg:right-auto"
            onMouseDown={(event) => event.preventDefault()}
          >
            {panel}
          </div>
        )}
      </div>
      {author && (
        <div
          role="group"
          aria-label="Autor selecionado"
          className="flex min-h-11 items-center justify-between gap-2 rounded-md bg-muted pl-3"
        >
          <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{author.fullName}</span>
          <button
            type="button"
            aria-label={`Limpar autor: ${author.fullName}`}
            className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onClick={() => {
              setChosen(null);
              onChange('');
            }}
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
