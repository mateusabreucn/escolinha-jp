import type { CurrentUser } from '@escolinha/api-client';
import { ChevronDown, LogOut, UserRound } from 'lucide-react';
import { useRef } from 'react';
import { Link } from 'react-router';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { athletePhotoUrl } from '@/features/athletes/athlete-photo';
import { cn } from '@/lib/utils';

interface AccountMenuProps {
  user: Pick<CurrentUser, 'fullName' | 'derived'> | null;
  /** `useSignOut`: it may ask first, about roll call marks still on the phone. */
  signOut: () => void;
  signingOut: boolean;
  className?: string;
}

/** The header's one account button: who is signed in, "Minha conta" and "Sair do sistema". */
export function AccountMenu({ user, signOut, signingOut, className }: AccountMenuProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const leaving = useRef(false);
  const name = user?.fullName ?? '';
  const firstName = name.trim().split(/\s+/)[0];
  // Only an athlete has a photo the panel can show, and reads their own.
  const athleteId = user?.derived.athleteIds[0];
  const photo = athleteId === undefined ? null : athletePhotoUrl(athleteId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          type="button"
          variant="ghost"
          aria-label={name === '' ? 'Conta' : `Conta de ${name}`}
          className={cn('min-w-11 px-0 md:px-2', className)}
        >
          <Avatar src={photo} name={name} alt="" className="size-8 text-sm md:text-xs" />
          {/* Beside a large text the name of the panel needs the room: the menu has the name. */}
          <span className="hidden max-w-32 truncate md:block large-text:max-lg:hidden">
            {firstName}
          </span>
          <ChevronDown aria-hidden className="hidden md:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-72"
        onCloseAutoFocus={() => {
          if (!leaving.current) return;
          leaving.current = false;
          // Once the menu is gone and the focus is back on the button: the confirmation takes it
          // from there, and gives it back there.
          trigger.current?.focus();
          signOut();
        }}
      >
        <DropdownMenuLabel className="flex items-center gap-3">
          <Avatar src={photo} name={name} alt="" className="size-10 text-sm" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/minha-conta">
            <UserRound aria-hidden />
            Minha conta
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={signingOut}
          onSelect={() => {
            leaving.current = true;
          }}
        >
          <LogOut aria-hidden />
          Sair do sistema
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
