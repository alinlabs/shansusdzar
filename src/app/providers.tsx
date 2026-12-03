import type { ReactNode } from 'react';
import { BrowserRouter } from 'react-router';
import { FloatingScrollbarOverlay } from '../components/layout/floating-scrollbar';
import { ThemeProvider } from '../components/layout/theme-provider';
import { MediaContextMenu } from '../components/ui/media-context-menu';
import { MediaViewerModal } from '../components/ui/media-viewer-modal';

interface AppProvidersProps {
  children: ReactNode;
}

export function AppProviders({ children }: AppProvidersProps) {
  return (
    <ThemeProvider>
      <BrowserRouter>
        {children}
        <FloatingScrollbarOverlay />
        <MediaViewerModal />
        <MediaContextMenu />
      </BrowserRouter>
    </ThemeProvider>
  );
}
