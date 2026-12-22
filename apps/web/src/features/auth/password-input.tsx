import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Input, type InputProps } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * A password field with a button that shows what was typed. While shown it is a text field, so
 * spell checking and auto-correction are off: neither may see or change a password.
 */
export function PasswordInput({ className, ...props }: Omit<InputProps, 'type' | 'onClear'>) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="relative w-full">
      <Input
        {...props}
        type={visible ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={cn('pr-11 md:pr-9', className)}
      />
      <button
        type="button"
        aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
        aria-pressed={visible}
        aria-controls={props.id}
        onClick={() => setVisible((shown) => !shown)}
        className={cn(
          'absolute top-1/2 right-0 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md md:size-control',
          'text-muted-foreground hover:bg-muted',
          'focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring',
        )}
      >
        <Icon aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
