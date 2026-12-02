import { useState } from 'react';
import { Bell, FolderKanban, LayoutGrid, Wallet } from 'lucide-react';
import { AdminFormSectionCard } from '../../../components/admin/admin-form';
import { Button } from '../../../components/ui/button';
import { useAdminPreferencesStore } from '../../../store/admin-preferences-store';
import { PreferenceSwitchRow } from '../../pengaturan/components';

function resolveBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

function formatPermissionStatusLabel(
  permission: NotificationPermission | 'unsupported'
): string {
  if (permission === 'unsupported') return 'Tidak didukung peramban';
  if (permission === 'granted') return 'Izin aktif';
  if (permission === 'denied') return 'Izin diblokir';
  return 'Menunggu aktivasi';
}

export function AdminSettingsSectionNotifikasi() {
  const notifications = useAdminPreferencesStore((state) => state.notifications);
  const setNotificationPreference = useAdminPreferencesStore(
    (state) => state.setNotificationPreference
  );

  const [permissionState, setPermissionState] = useState<
    NotificationPermission | 'unsupported'
  >(() => resolveBrowserNotificationPermission());

  const handleRequestPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const next = await window.Notification.requestPermission();
      setPermissionState(next);
    } catch {
      setPermissionState(resolveBrowserNotificationPermission());
    }
  };

  return (
    <AdminFormSectionCard
      title="Notifikasi Panel Admin"
      headerAction={
        <span className="text-[11px] font-medium px-2 py-0.5 rounded-[var(--radius-sm)] bg-white/15 text-white dark:bg-[#21201E]/15 dark:text-[#21201E]">
          Segera Hadir
        </span>
      }
    >
      <div className="space-y-1">
        <div className="pb-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <Bell className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            <span className="font-medium text-[var(--text)]">Status Perangkat</span>
            <span className="text-[var(--text-muted)]">
              · {formatPermissionStatusLabel(permissionState)}
            </span>
          </div>

          {permissionState === 'default' && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleRequestPermission()}
              data-testid="admin-notif-request-permission"
            >
              Aktifkan Izin
            </Button>
          )}
        </div>

        <div className="divide-y divide-[var(--border)]">
          <PreferenceSwitchRow
            id="admin-notif-proyek"
            icon={FolderKanban}
            title="Proyek & dokumen kerja"
            description="Pengingat proyek masuk, persetujuan penawaran, dan status dokumen workshop."
            statusText="Terjadwal"
            checked={notifications.proyekDanDokumen}
            onChange={(checked) => setNotificationPreference('proyekDanDokumen', checked)}
          />

          <PreferenceSwitchRow
            id="admin-notif-keuangan"
            icon={Wallet}
            title="Transaksi & jatuh tempo termin"
            description="Info pencatatan buku kas dan pengingat termin invoice mendekati jatuh tempo."
            statusText="Terjadwal"
            checked={notifications.keuanganDanJatuhTempo}
            onChange={(checked) =>
              setNotificationPreference('keuanganDanJatuhTempo', checked)
            }
          />

          <PreferenceSwitchRow
            id="admin-notif-katalog"
            icon={LayoutGrid}
            title="Pembaruan katalog & konten"
            description="Pemberitahuan perubahan produk, portofolio, artikel berita, dan material."
            statusText="Terjadwal"
            checked={notifications.katalogDanKonten}
            onChange={(checked) => setNotificationPreference('katalogDanKonten', checked)}
          />
        </div>
      </div>
    </AdminFormSectionCard>
  );
}
