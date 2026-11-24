import { PenTool } from 'lucide-react';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import { EmptyState } from '../../components/ui/Status';

type Props = { doc: Y.Doc; awareness: Awareness; readOnly: boolean; selfId: string };

/** Whiteboard pane. The canvas and tools land in Phase 6; the shared shapes map already syncs. */
export default function WhiteboardPane(_props: Props) {
  return (
    <div className="dot-grid flex h-full items-center justify-center p-6">
      <div className="rounded-md border border-separator bg-surface shadow-1">
        <EmptyState icon={<PenTool size={20} strokeWidth={1.5} />} title="Whiteboard">
          The shared drawing canvas opens here.
        </EmptyState>
      </div>
    </div>
  );
}
