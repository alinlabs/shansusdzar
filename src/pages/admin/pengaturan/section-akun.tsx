import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Save, ShieldCheck, UserCheck } from 'lucide-react';
import { AdminActionButton } from '../../../components/admin/admin-action-buttons';
import { AdminFormSectionCard } from '../../../components/admin/admin-form';
import { FormField, Input } from '../../../components/ui/form-controls';
import {
  validateOwnPasswordChange,
  validateOwnProfileInput,
} from '../../../lib/admin-storage-audit';
import { resolveDataApiConfig } from '../../../lib/data-repository';
import { getUserActorLabel } from '../../../lib/rbac';
import { useAdminAuthStore } from '../../../store/admin-auth-store';
import type { AdminUserAccount } from '../../../types/cms';

interface AdminSettingsAkunProps {
  currentUser: AdminUserAccount;
  onFeedback: (feedback: { type: 'ok' | 'err'; text: string }) => void;
}

export function AdminSettingsSectionAkun({
  currentUser,
  onFeedback,
}: AdminSettingsAkunProps) {
  const users = useAdminAuthStore((state) => state.users);
  const updateOwnProfile = useAdminAuthStore((state) => state.updateOwnProfile);
  const changeOwnPassword = useAdminAuthStore((state) => state.changeOwnPassword);
  const changeOwnPasswordRemote = useAdminAuthStore((state) => state.changeOwnPasswordRemote);
  const isRemoteMode = resolveDataApiConfig().mode === 'remote';

  const [nama, setNama] = useState(currentUser.nama);
  const [email, setEmail] = useState(currentUser.email);
  const [divisi, setDivisi] = useState(currentUser.divisi);
  const [profileErrors, setProfileErrors] = useState<
    Partial<Record<'nama' | 'email' | 'divisi', string>>
  >({});

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [passwordErrors, setPasswordErrors] = useState<
    Partial<Record<'currentPassword' | 'newPassword' | 'confirmPassword', string>>
  >({});

  useEffect(() => {
    setNama(currentUser.nama);
    setEmail(currentUser.email);
    setDivisi(currentUser.divisi);
  }, [currentUser.id, currentUser.nama, currentUser.email, currentUser.divisi]);

  const handleSaveProfile = (event: FormEvent) => {
    event.preventDefault();
    const validation = validateOwnProfileInput(
      { nama, email, divisi },
      currentUser.id,
      users
    );
    if (!validation.valid) {
      setProfileErrors(validation.fieldErrors);
      onFeedback({
        type: 'err',
        text: validation.formError ?? 'Periksa data akun Anda.',
      });
      return;
    }

    const res = updateOwnProfile(validation.normalized);
    if (!res.ok) {
      onFeedback({
        type: 'err',
        text: res.message ?? 'Gagal memperbarui profil akun.',
      });
      return;
    }

    setProfileErrors({});
    onFeedback({
      type: 'ok',
      text: 'Profil akun pengelola berhasil diperbarui.',
    });
  };

  const handleChangePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (isSavingPassword) return;
    const validation = validateOwnPasswordChange(
      { currentPassword, newPassword, confirmPassword },
      currentUser.kataSandi,
      { isRemoteSession: isRemoteMode }
    );
    if (!validation.valid) {
      setPasswordErrors(validation.fieldErrors);
      onFeedback({
        type: 'err',
        text: validation.formError ?? 'Periksa kolom kata sandi.',
      });
      return;
    }

    if (isRemoteMode) {
      setIsSavingPassword(true);
      const res = await changeOwnPasswordRemote({
        currentPassword,
        newPassword,
      });
      setIsSavingPassword(false);
      if (!res.ok) {
        onFeedback({
          type: 'err',
          text: res.message ?? 'Gagal mengganti kata sandi.',
        });
        return;
      }
    } else {
      const res = changeOwnPassword({
        currentPassword,
        newPassword,
      });
      if (!res.ok) {
        onFeedback({
          type: 'err',
          text: res.message ?? 'Gagal mengganti kata sandi.',
        });
        return;
      }
    }

    setPasswordErrors({});
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    onFeedback({
      type: 'ok',
      text: 'Kata sandi akun berhasil diperbarui.',
    });
  };

  const roleLabel = currentUser.isOwner
    ? 'Owner · Akses Penuh'
    : getUserActorLabel(currentUser);

  return (
    <div className="space-y-5">
      <AdminFormSectionCard
        title="Profil Akun Pengelola"
        headerAction={
          <AdminActionButton
            type="submit"
            form="admin-settings-profile-form"
            variant="primary"
            icon={<Save className="size-3.5" />}
            label="Simpan Profil"
            data-testid="admin-settings-save-profile"
          />
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg)]/60">
          <div className="flex items-center gap-3 min-w-0">
            <span className="size-9 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] flex items-center justify-center text-[var(--text)] shrink-0">
              {currentUser.isOwner ? (
                <ShieldCheck className="size-4" aria-hidden="true" />
              ) : (
                <UserCheck className="size-4" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--text)] truncate">
                {currentUser.nama}
              </p>
              <p className="text-xs text-[var(--text-muted)] truncate">
                {roleLabel} · {currentUser.email}
              </p>
            </div>
          </div>
          {currentUser.loginTerakhir && (
            <span className="text-[11px] text-[var(--text-subtle)] tabular-nums">
              Login terakhir:{' '}
              {new Date(currentUser.loginTerakhir).toLocaleDateString('id-ID', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </span>
          )}
        </div>

        <form
          id="admin-settings-profile-form"
          onSubmit={handleSaveProfile}
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <FormField
            id="admin-own-nama"
            label="Nama Lengkap"
            required
            error={profileErrors.nama}
          >
            <Input
              id="admin-own-nama"
              type="text"
              value={nama}
              onChange={(e) => {
                setNama(e.target.value);
                if (profileErrors.nama) {
                  setProfileErrors((prev) => ({ ...prev, nama: undefined }));
                }
              }}
              aria-invalid={Boolean(profileErrors.nama)}
            />
          </FormField>

          <FormField
            id="admin-own-email"
            label="Email Login"
            required
            error={profileErrors.email}
          >
            <Input
              id="admin-own-email"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (profileErrors.email) {
                  setProfileErrors((prev) => ({ ...prev, email: undefined }));
                }
              }}
              aria-invalid={Boolean(profileErrors.email)}
            />
          </FormField>

          <FormField
            id="admin-own-divisi"
            label="Divisi / Keterangan"
            error={profileErrors.divisi}
          >
            <Input
              id="admin-own-divisi"
              type="text"
              value={divisi}
              placeholder="Contoh: Pimpinan Studio, Produksi"
              onChange={(e) => {
                setDivisi(e.target.value);
                if (profileErrors.divisi) {
                  setProfileErrors((prev) => ({ ...prev, divisi: undefined }));
                }
              }}
              aria-invalid={Boolean(profileErrors.divisi)}
            />
          </FormField>
        </form>
      </AdminFormSectionCard>

      <AdminFormSectionCard
        title="Keamanan & Ganti Kata Sandi"
        headerAction={
          <AdminActionButton
            type="submit"
            form="admin-settings-password-form"
            variant="primary"
            icon={<KeyRound className="size-3.5" />}
            label={isSavingPassword ? 'Menyimpan...' : 'Perbarui Kata Sandi'}
            disabled={isSavingPassword}
            data-testid="admin-settings-save-password"
          />
        }
      >
        <form
          id="admin-settings-password-form"
          onSubmit={handleChangePassword}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <FormField
              id="admin-pw-current"
              label="Kata Sandi Saat Ini"
              required
              error={passwordErrors.currentPassword}
            >
              <div className="relative">
                <Input
                  id="admin-pw-current"
                  type={showCurrentPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (passwordErrors.currentPassword) {
                      setPasswordErrors((prev) => ({ ...prev, currentPassword: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(passwordErrors.currentPassword)}
                  className="pr-10"
                />
                <button
                  type="button"
                  aria-label={
                    showCurrentPw
                      ? 'Sembunyikan kata sandi saat ini'
                      : 'Lihat kata sandi saat ini'
                  }
                  onClick={() => setShowCurrentPw((prev) => !prev)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center size-8 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  {showCurrentPw ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </FormField>

            <FormField
              id="admin-pw-new"
              label="Kata Sandi Baru"
              required
              error={passwordErrors.newPassword}
            >
              <div className="relative">
                <Input
                  id="admin-pw-new"
                  type={showNewPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (passwordErrors.newPassword) {
                      setPasswordErrors((prev) => ({ ...prev, newPassword: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(passwordErrors.newPassword)}
                  className="pr-10"
                />
                <button
                  type="button"
                  aria-label={
                    showNewPw ? 'Sembunyikan kata sandi baru' : 'Lihat kata sandi baru'
                  }
                  onClick={() => setShowNewPw((prev) => !prev)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center size-8 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  {showNewPw ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </FormField>

            <FormField
              id="admin-pw-confirm"
              label="Konfirmasi Kata Sandi Baru"
              required
              error={passwordErrors.confirmPassword}
            >
              <div className="relative">
                <Input
                  id="admin-pw-confirm"
                  type={showConfirmPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (passwordErrors.confirmPassword) {
                      setPasswordErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(passwordErrors.confirmPassword)}
                  className="pr-10"
                />
                <button
                  type="button"
                  aria-label={
                    showConfirmPw
                      ? 'Sembunyikan konfirmasi kata sandi'
                      : 'Lihat konfirmasi kata sandi'
                  }
                  onClick={() => setShowConfirmPw((prev) => !prev)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center size-8 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  {showConfirmPw ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </FormField>
          </div>

          <p className="text-xs text-[var(--text-muted)] pt-1">
            Perubahan kata sandi langsung berlaku untuk sesi dan login berikutnya.
          </p>
        </form>
      </AdminFormSectionCard>
    </div>
  );
}
