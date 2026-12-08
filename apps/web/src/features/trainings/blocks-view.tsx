import type { Training, TrainingItem } from '@escolinha/api-client';
import { blockKindLabels } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { draftFromItem, itemSummary } from './editor-state';

/** The blocks of a prescribed training as text, for whoever cannot edit them. */
export function BlocksView({
  blocks,
  itemFooter,
}: {
  blocks: Training['blocks'];
  /** What an editor of a locked training may still do on each item. */
  itemFooter?: (item: TrainingItem) => ReactNode;
}) {
  const filled = [...blocks]
    .sort((a, b) => a.position - b.position)
    .filter((block) => block.items.length > 0);
  if (filled.length === 0) {
    return <p className="text-sm text-muted-foreground">Este treino ainda não tem itens.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      {filled.map((block) => (
        <section
          key={block.id}
          aria-labelledby={`block-${block.id}`}
          className="flex flex-col gap-3 rounded-lg border border-border p-3"
        >
          <h3 id={`block-${block.id}`} className="text-base font-semibold">
            {blockKindLabels[block.kind]}
          </h3>
          <ol
            aria-label={`Itens de ${blockKindLabels[block.kind]}`}
            className="flex flex-col gap-3"
          >
            {[...block.items]
              .sort((a, b) => a.position - b.position)
              .map((item) => {
                const draft = draftFromItem(item);
                const summary = itemSummary(draft);
                return (
                  <li key={item.id} className="flex flex-col gap-1 rounded-md bg-muted p-3">
                    <span className="break-words font-medium">{item.exercise}</span>
                    {summary !== '' && (
                      <span className="break-words text-sm text-muted-foreground">{summary}</span>
                    )}
                    {item.notes && (
                      <span className="break-words text-sm text-muted-foreground">
                        {item.notes}
                      </span>
                    )}
                    {itemFooter?.(item)}
                  </li>
                );
              })}
          </ol>
        </section>
      ))}
    </div>
  );
}
