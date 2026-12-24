import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { setPreferences, useTheme } from './preferences';

/**
 * The header's light and dark button. The icon and the name are what the click does, not the theme
 * in use. Until the first click the panel follows the device (`Preferences.theme`).
 */
export function ThemeToggle({ className }: { className?: string }) {
  const next = useTheme() === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? 'Usar tema escuro' : 'Usar tema claro';
  const Icon = next === 'dark' ? Moon : Sun;
  return (
    <Tooltip label={label} side="bottom" align="end">
      <Button
        type="button"
        variant="ghost"
        aria-label={label}
        onClick={() => setPreferences({ theme: next })}
        className={cn('min-w-11 px-2', className)}
      >
        <Icon aria-hidden className="size-5 md:size-4.5" />
      </Button>
    </Tooltip>
  );
}
