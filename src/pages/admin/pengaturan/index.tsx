import { useState } from 'react';
import { AdminFeedbackBanner, useAdminFeedbackState } from '../../../components/admin/admin-feedback';
import {
  AdminMobileTabBar,
  AdminMobileViewModeToggle,
  useMobileFormViewMode,
  type MobileFormTabItem,
} from '../../../components/admin/mobile-form-tabs';
import { FormFieldStyleProvider } from '../../../components/ui/form-controls';
import { useDocumentTitle } from '../../../hooks/use-document-title';
import { useIsMobileViewport } from '../../../hooks/use-mobile-viewport';
import { useAdminAuthStore } from '../../../store/admin-auth-store';
import { useSiteContentStore } from '../../../store/site-content-store';
import { AdminPageHeader, useAdminScrollControl } from '../admin-shell';
import { AdminSettingsSectionAkun } from './section-akun';
import { AdminSettingsSectionNotifikasi } from './section-notifikasi';
import { AdminSettingsSectionPenyimpanan } from './section-penyimpanan';

type AdminSettingsTabId = 'akun' | 'notifikasi' | 'penyimpanan';

const ADMIN_SETTINGS_TABS: readonly MobileFormTabItem[] = [
  { id: 'akun', label: 'Akun' },
  { id: 'notifikasi', label: 'Notifikasi' },
  { id: 'penyimpanan', label: 'Penyimpanan' },
] as const;

export default function AdminPengaturanPage() {
  const shortBrandName = useSiteContentStore((state) => state.businessConfig.namaMerek);
  const users = useAdminAuthStore((state) => state.users);
  const sessionUserId = useAdminAuthStore((state) => state.sessionUserId);
  const currentUser = users.find((u) => u.id === sessionUserId) ?? null;

  useDocumentTitle(`Pengaturan | Admin ${shortBrandName}`);

  const isMobile = useIsMobileViewport();
  const { mode: viewMode, toggleMode: toggleViewMode } = useMobileFormViewMode();
  const { scrollMainToTop } = useAdminScrollControl();
  const isMobileTabMode = isMobile && viewMode === 'tab';
  const [activeTabId, setActiveTabId] = useState<AdminSettingsTabId>('akun');
  const [feedback, setFeedback] = useAdminFeedbackState();

  if (!currentUser) {
    return null;
  }

  const isOwner = Boolean(currentUser.isOwner);
  const showAkun = !isMobileTabMode || activeTabId === 'akun';
  const showNotifikasi = !isMobileTabMode || activeTabId === 'notifikasi';
  const showPenyimpanan = !isMobileTabMode || activeTabId === 'penyimpanan';

  return (
    <FormFieldStyleProvider labelTone="default">
      <div className="space-y-5 sm:space-y-6 pb-8">
        <AdminPageHeader
          title="Pengaturan"
          description="Kelola akun & kata sandi Anda, preferensi notifikasi, serta penyimpanan cache aplikasi."
          actions={
            <AdminMobileViewModeToggle mode={viewMode} onToggle={toggleViewMode} />
          }
        />

        {isMobileTabMode && (
          <AdminMobileTabBar
            tabs={ADMIN_SETTINGS_TABS}
            activeTabId={activeTabId}
            tabIdPrefix="admin-settings-tab"
            panelIdPrefix="admin-settings-panel"
            onSelectTab={(tabId) => {
              setActiveTabId(tabId as AdminSettingsTabId);
              scrollMainToTop();
            }}
          />
        )}

        <AdminFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

        {showAkun && (
          <div
            id="admin-settings-panel-akun"
            role={isMobileTabMode ? 'tabpanel' : undefined}
            aria-labelledby={isMobileTabMode ? 'admin-settings-tab-akun' : undefined}
          >
            <AdminSettingsSectionAkun
              currentUser={currentUser}
              onFeedback={setFeedback}
            />
          </div>
        )}

        {showNotifikasi && (
          <div
            id="admin-settings-panel-notifikasi"
            role={isMobileTabMode ? 'tabpanel' : undefined}
            aria-labelledby={
              isMobileTabMode ? 'admin-settings-tab-notifikasi' : undefined
            }
          >
            <AdminSettingsSectionNotifikasi />
          </div>
        )}

        {showPenyimpanan && (
          <div
            id="admin-settings-panel-penyimpanan"
            role={isMobileTabMode ? 'tabpanel' : undefined}
            aria-labelledby={
              isMobileTabMode ? 'admin-settings-tab-penyimpanan' : undefined
            }
          >
            <AdminSettingsSectionPenyimpanan
              isOwner={isOwner}
              onFeedback={setFeedback}
            />
          </div>
        )}
      </div>
    </FormFieldStyleProvider>
  );
}
