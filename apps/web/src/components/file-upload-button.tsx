import type { ReactNode } from 'react';

/**
 * A file picker that looks like a 44 px button (on a phone it offers the camera too): the input is
 * visually hidden inside its own label. The input is emptied after each choice, so choosing the
 * same file again (after a refusal) still fires `change`; the caller keeps the file.
 */
export function FileUploadButton({
  id,
  accept,
  describedBy,
  invalid,
  disabled,
  onChoose,
  children,
}: {
  id: string;
  accept: string;
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  disabled?: boolean | undefined;
  /** `undefined` when the picker was closed with nothing chosen. */
  onChoose: (file: File | undefined) => void;
  children: ReactNode;
}) {
  return (
    <label
      htmlFor={id}
      className="inline-flex min-h-11 cursor-pointer items-center self-start rounded-md border border-border bg-background px-4 text-sm font-medium hover:bg-muted focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
    >
      <input
        id={id}
        type="file"
        accept={accept}
        className="sr-only"
        aria-describedby={describedBy}
        aria-invalid={invalid}
        disabled={disabled}
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          input.value = '';
          onChoose(file);
        }}
      />
      {children}
    </label>
  );
}
