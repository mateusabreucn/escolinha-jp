import type { ColorOption } from '@escolinha/design-tokens/panel-colors';
import {
  Accessibility,
  CircleAlert,
  CircleCheck,
  Info,
  Maximize,
  Minimize,
  Minus,
  MonitorSmartphone,
  Moon,
  Plus,
  RotateCcw,
  Sun,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  DEFAULT_PREFERENCES,
  TEXT_SIZES,
  setPreferences,
  usePreferences,
  type ThemeChoice,
} from './preferences';
import { useFullscreen } from './use-fullscreen';

const LABEL = 'Acessibilidade';

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Usar o do aparelho', icon: MonitorSmartphone },
];

const COLORS: { value: ColorOption; label: string; detail?: string }[] = [
  { value: 'standard', label: 'Padrão' },
  { value: 'red-green', label: 'Vermelho e verde', detail: '(protanopia e deuteranopia)' },
  { value: 'blue-yellow', label: 'Azul e amarelo', detail: '(tritanopia)' },
];

/**
 * A step button that keeps the focus when it reaches its end: `disabled` would drop it on the page,
 * and the next Tab would start from the top.
 */
function StepButton({
  off,
  onClick,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, 'variant'> & { off: boolean; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      aria-disabled={off || undefined}
      onClick={off ? undefined : onClick}
      className={cn('aria-disabled:opacity-40 aria-disabled:hover:bg-transparent', className)}
      {...props}
    />
  );
}

function TextSize() {
  const { textSize } = usePreferences();
  const labelId = useId();
  const index = TEXT_SIZES.indexOf(textSize);
  const step = (by: number) => {
    const next = TEXT_SIZES[index + by];
    if (next !== undefined) setPreferences({ textSize: next });
  };
  return (
    <div role="group" aria-labelledby={labelId}>
      {/* First and at the right edge, the corner the menu grows from: "+" stays under the pointer. */}
      <div className="flex items-start justify-between gap-2">
        <span id={labelId} className="min-w-0 self-center pl-2 text-sm font-semibold">
          Tamanho do texto
        </span>
        <span className="flex shrink-0 items-center">
          <StepButton
            aria-label="Diminuir o texto"
            off={index === 0}
            onClick={() => step(-1)}
            className="min-w-11 px-0 md:min-w-control"
          >
            <Minus aria-hidden />
          </StepButton>
          <output className="min-w-12 text-center text-sm font-semibold tabular-nums">
            {textSize}%
          </output>
          <StepButton
            aria-label="Aumentar o texto"
            off={index === TEXT_SIZES.length - 1}
            onClick={() => step(1)}
            className="min-w-11 px-0 md:min-w-control"
          >
            <Plus aria-hidden />
          </StepButton>
        </span>
      </div>
      <StepButton
        off={textSize === DEFAULT_PREFERENCES.textSize}
        onClick={() => setPreferences({ textSize: DEFAULT_PREFERENCES.textSize })}
        className="w-full justify-start gap-3 px-2 text-left font-normal"
      >
        <RotateCcw aria-hidden />
        Voltar ao tamanho padrão
      </StepButton>
    </div>
  );
}

/** One choice of a group: a radio with its mark at the left and a picture of it at the right. */
function Choice({
  name,
  checked,
  onChoose,
  picture,
  children,
}: {
  name: string;
  checked: boolean;
  onChoose: () => void;
  picture: ReactNode;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        'flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 py-1 text-base hover:bg-muted md:min-h-control md:text-sm',
        'has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-ring',
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChoose}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className="size-4 shrink-0 rounded-full border border-muted-foreground peer-checked:border-5 peer-checked:border-link"
      />
      <span className="min-w-0 flex-1">{children}</span>
      {picture}
    </label>
  );
}

function ChoiceGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 border-t border-border pt-3">
      <legend className="float-left mb-1 w-full px-2 text-sm font-semibold">{title}</legend>
      <div className="clear-both">{children}</div>
    </fieldset>
  );
}

/** What the statuses look like in an option, whatever the option in use. */
function StatusColors({ option }: { option: ColorOption }) {
  return (
    <span aria-hidden data-colors={option} className="flex shrink-0 gap-1.5">
      <CircleCheck className="size-4 text-success" />
      <CircleAlert className="size-4 text-danger" />
      <Info className="size-4 text-info" />
    </span>
  );
}

function MenuBody() {
  const { theme, colors } = usePreferences();
  const { supported, active, toggle } = useFullscreen();
  const name = useId();
  return (
    <>
      <TextSize />
      <ChoiceGroup title="Tema">
        {THEMES.map(({ value, label, icon: Icon }) => (
          <Choice
            key={value}
            name={`${name}-theme`}
            checked={theme === value}
            onChoose={() => setPreferences({ theme: value })}
            picture={<Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
          >
            {label}
          </Choice>
        ))}
      </ChoiceGroup>
      <ChoiceGroup title="Cores">
        {COLORS.map(({ value, label, detail }) => (
          <Choice
            key={value}
            name={`${name}-colors`}
            checked={colors === value}
            onChoose={() => setPreferences({ colors: value })}
            picture={<StatusColors option={value} />}
          >
            {label}
            {detail && (
              <>
                {' '}
                <span className="block text-sm font-normal text-muted-foreground md:text-xs">
                  {detail}
                </span>
              </>
            )}
          </Choice>
        ))}
      </ChoiceGroup>
      {supported && (
        <div className="border-t border-border pt-2">
          <Button
            type="button"
            variant="ghost"
            onClick={toggle}
            className="w-full justify-start gap-3 px-2"
          >
            {active ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
            {active ? 'Sair da tela cheia' : 'Tela cheia'}
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * The header's "Acessibilidade" menu: text size, theme, colours and full screen. Each choice is
 * applied at once and the menu stays open, so the person sees it on the screen they are on.
 */
export function AccessibilityMenu({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // The menu hangs from where its button was when it opened. The header grows with the text, and a
  // menu that went along would take "+" away from the pointer between two presses.
  const opened = useRef(new DOMRect());
  const anchor = useRef({ getBoundingClientRect: () => opened.current });
  const measure = () => {
    if (trigger.current) opened.current = trigger.current.getBoundingClientRect();
  };
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) measure();
        setOpen(next);
      }}
    >
      <PopoverAnchor virtualRef={anchor} />
      <Tooltip label={open ? null : LABEL} side="bottom" align="end">
        <PopoverTrigger asChild>
          <Button
            ref={trigger}
            type="button"
            variant="ghost"
            aria-label={LABEL}
            className={cn('min-w-11 px-2 md:min-w-control', className)}
          >
            <Accessibility aria-hidden className="size-5 md:size-4.5" />
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        aria-label={LABEL}
        align="end"
        className={cn(
          // On a phone it is as wide as it can get from the start, so its right edge never moves.
          'flex w-[calc(100vw-1rem)] flex-col gap-3 p-2 pt-3 sm:w-80',
          // It fades in and is gone at once: a transition, so opening it again midway never jumps.
          'origin-(--radix-popover-content-transform-origin) transition-[opacity,scale] duration-150 ease-out',
          'starting:scale-97 starting:opacity-0 motion-reduce:transition-none',
        )}
      >
        <MenuBody />
      </PopoverContent>
    </Popover>
  );
}
