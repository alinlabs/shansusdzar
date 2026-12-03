import type { ReactNode } from 'react';
import { useMediaSurfaceInteractions } from '../../lib/media-interaction-handlers';
import type { MediaContextPayload } from '../../lib/media-viewer';
import { useMediaInteractionStore } from '../../store/media-interaction-store';

export interface ProtectedMediaButtonProps {
  payload: MediaContextPayload | null;
  enabled?: boolean;
  label: string;
  className?: string;
  stopPropagation?: boolean;
  testId?: string;
  children: ReactNode;
}

/**
 * Interactive protected media surface that opens the centralized Full View Viewer
 * on click and the Contextual Interaction Menu on right-click / long-press.
 * Falls back to a non-interactive container when there is no previewable media source.
 */
export function ProtectedMediaButton({
  payload,
  enabled = true,
  label,
  className = '',
  stopPropagation = false,
  testId,
  children,
}: ProtectedMediaButtonProps) {
  const openViewer = useMediaInteractionStore((state) => state.openViewer);
  const hasMediaSource = Boolean(payload?.items.some((item) => Boolean(item.src)));
  const isInteractive = enabled && hasMediaSource;

  const { handlers, wasRecentlyLongPressed } = useMediaSurfaceInteractions({
    getPayload: () => payload,
    enabled: isInteractive,
  });

  if (!isInteractive) {
    return (
      <div data-testid={testId} className={className}>
        {children}
      </div>
    );
  }

  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      {...handlers}
      onClick={(event) => {
        if (stopPropagation) {
          event.stopPropagation();
        }
        if (wasRecentlyLongPressed() || !payload) return;
        openViewer(payload);
      }}
      className={[
        'protected-media block text-left cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </button>
  );
}
