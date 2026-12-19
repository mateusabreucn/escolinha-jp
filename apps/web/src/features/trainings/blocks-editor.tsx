import { blockKindLabels, type BlockKind } from '@escolinha/shared';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DISCIPLINE_LABEL, disciplineName } from './discipline-labels';
import { itemSummary, moveItem, type BlockDraft, type ItemDraft } from './editor-state';
import { ItemSheet } from './item-sheet';
import { useLinkDisciplines } from './use-link-disciplines';

const iconButtonClass = 'min-w-11 px-0';

interface SheetTarget {
  kind: BlockKind;
  /** The item being edited; `null` adds a new one. */
  item: ItemDraft | null;
}

/**
 * The four blocks of a prescribed training, stacked, each with its items in order. Items are
 * added and edited in a sheet and reordered with up and down buttons.
 */
export function BlocksEditor({
  blocks,
  onChange,
}: {
  blocks: BlockDraft[];
  onChange: (blocks: BlockDraft[]) => void;
}) {
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const disciplines = useLinkDisciplines(
    blocks.some((block) => block.items.some((item) => item.recordsResult)),
  );

  function save(item: ItemDraft) {
    if (!sheet) return;
    onChange(
      blocks.map((block) => {
        if (block.kind !== sheet.kind) return block;
        const exists = block.items.some((candidate) => candidate.key === item.key);
        return {
          ...block,
          items: exists
            ? block.items.map((candidate) => (candidate.key === item.key ? item : candidate))
            : [...block.items, item],
        };
      }),
    );
    setSheet(null);
  }

  function remove(kind: BlockKind, key: string) {
    onChange(
      blocks.map((block) =>
        block.kind === kind
          ? { ...block, items: block.items.filter((item) => item.key !== key) }
          : block,
      ),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {blocks.map((block) => {
        const label = blockKindLabels[block.kind];
        return (
          <section
            key={block.kind}
            aria-labelledby={`block-${block.kind}`}
            className="flex flex-col gap-3 rounded-lg border border-border p-3"
          >
            <h3 id={`block-${block.kind}`} className="text-base font-semibold">
              {label}
            </h3>
            {block.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum item em {label}.</p>
            ) : (
              <ul aria-label={`Itens de ${label}`} className="flex flex-col gap-3">
                {block.items.map((item, index) => (
                  <li
                    key={item.key}
                    aria-label={item.exercise}
                    className="flex flex-col gap-2 rounded-md bg-muted p-3"
                  >
                    <div className="flex flex-col gap-1">
                      <span className="break-words font-medium">{item.exercise}</span>
                      {itemSummary(item) !== '' && (
                        <span className="break-words text-sm text-muted-foreground">
                          {itemSummary(item)}
                        </span>
                      )}
                      {item.recordsResult && (
                        <span className="break-words text-sm text-muted-foreground">
                          {DISCIPLINE_LABEL}: {disciplineName(item.disciplineId, disciplines.data)}
                        </span>
                      )}
                      {item.notes.trim() !== '' && (
                        <span className="break-words text-sm text-muted-foreground">
                          {item.notes}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        type="button"
                        variant="secondary"
                        className={iconButtonClass}
                        aria-label={`Subir ${item.exercise}`}
                        disabled={index === 0}
                        onClick={() => onChange(moveItem(blocks, block.kind, index, -1))}
                      >
                        <ArrowUp aria-hidden className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className={iconButtonClass}
                        aria-label={`Descer ${item.exercise}`}
                        disabled={index === block.items.length - 1}
                        onClick={() => onChange(moveItem(blocks, block.kind, index, 1))}
                      >
                        <ArrowDown aria-hidden className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className={iconButtonClass}
                        aria-label={`Editar ${item.exercise}`}
                        onClick={() => setSheet({ kind: block.kind, item })}
                      >
                        <Pencil aria-hidden className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className={`${iconButtonClass} text-danger`}
                        aria-label={`Remover ${item.exercise}`}
                        onClick={() => remove(block.kind, item.key)}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Button
              type="button"
              variant="secondary"
              className="w-full sm:w-auto sm:self-start"
              aria-label={`Adicionar item em ${label}`}
              onClick={() => setSheet({ kind: block.kind, item: null })}
            >
              <Plus aria-hidden className="size-4" />
              Adicionar item
            </Button>
          </section>
        );
      })}
      {sheet && (
        <ItemSheet
          blockLabel={blockKindLabels[sheet.kind]}
          initial={sheet.item}
          onSubmit={save}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}
