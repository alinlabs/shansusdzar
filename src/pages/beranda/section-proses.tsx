import { useState } from 'react';
import { ImageFallback } from '../../components/ui/image-fallback';
import { Modal } from '../../components/ui/modal';
import { SectionHeading } from '../../components/ui/section-heading';
import { useSiteContentStore } from '../../store/site-content-store';
import type { ProcessStepData } from '../../types/cms';
import { MobileCardCarousel } from './mobile-card-carousel';

function ProcessCard({
  step,
  isHiddenClone,
  onSelect,
}: {
  step: ProcessStepData;
  isHiddenClone?: boolean;
  onSelect: (step: ProcessStepData) => void;
}) {
  return (
    <button
      type="button"
      tabIndex={isHiddenClone ? -1 : undefined}
      onClick={() => onSelect(step)}
      className="group relative w-full overflow-hidden border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] rounded-[var(--radius-lg)] shadow-[var(--shadow-sm)] flex items-stretch text-left transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-2"
    >
      <div className="relative z-10 flex-1 min-w-0 p-4 pr-2 sm:p-5 sm:pr-3 lg:p-6 lg:pr-4 flex flex-col justify-center gap-2 text-left">
        <h3 className="text-sm sm:text-base font-semibold text-[var(--text)] leading-snug line-clamp-2">
          {step.judul}
        </h3>
        <p className="text-xs sm:text-[13px] lg:text-sm text-[var(--text-muted)] leading-relaxed line-clamp-3">
          {step.deskripsi}
        </p>
      </div>

      <div
        data-testid="process-card-media"
        className="relative w-36 sm:w-40 lg:w-44 xl:w-48 aspect-square shrink-0 overflow-hidden bg-[var(--surface-muted)]"
      >
        <ImageFallback
          src={step.gambar}
          alt={step.teksAltGambar || step.judul}
          aspectRatio="1/1"
          fallbackLabel={step.judul}
          className="size-full rounded-none border-0"
          imgClassName="group-hover:scale-[1.03] transition-transform duration-300"
        />
        <span
          aria-hidden="true"
          data-testid="process-card-number"
          className="pointer-events-none absolute top-2 right-2 sm:top-2.5 sm:right-2.5 z-10 inline-flex items-center justify-center min-w-6 h-5 px-1.5 rounded-[var(--radius-sm)] border border-[var(--border)]/80 bg-[var(--surface)]/85 backdrop-blur-xs text-[11px] font-normal tracking-tight text-[var(--text-muted)] tabular-nums"
        >
          {step.nomor}
        </span>
        <div
          aria-hidden="true"
          className="process-card-image-fade pointer-events-none absolute inset-0"
        />
      </div>
    </button>
  );
}

export function SectionProses() {
  const beranda = useSiteContentStore((state) => state.beranda);
  const [selectedStep, setSelectedStep] = useState<ProcessStepData | null>(null);

  return (
    <section aria-labelledby="proses-heading" className="space-y-6 sm:space-y-8">
      <SectionHeading
        id="proses-heading"
        align="center"
        eyebrow={beranda.labelProses}
        title={beranda.judulProses}
      />

      <MobileCardCarousel
        items={beranda.tahapanProses}
        ariaLabel="Slide alur konsultasi dan kerja"
        tablistLabel="Pilih slide alur konsultasi"
        getItemLabel={(step, idx) => `Tahap ${idx + 1}: ${step.judul}`}
        renderCard={(step, isHiddenClone) => (
          <ProcessCard
            step={step}
            isHiddenClone={isHiddenClone}
            onSelect={setSelectedStep}
          />
        )}
      />

      <ol className="hidden md:grid md:grid-cols-2 gap-6">
        {beranda.tahapanProses.map((step) => (
          <li key={step.id} className="flex">
            <ProcessCard step={step} onSelect={setSelectedStep} />
          </li>
        ))}
      </ol>

      <Modal
        isOpen={Boolean(selectedStep)}
        onClose={() => setSelectedStep(null)}
        title={selectedStep?.judul ?? ''}
        description={selectedStep ? `Tahap ${selectedStep.nomor}` : undefined}
        size="sm"
        headerTone="brand"
        closeLabel={selectedStep ? `Tutup informasi ${selectedStep.judul}` : 'Tutup dialog'}
        headerLeading={
          selectedStep ? (
            <span className="size-10 rounded-[var(--radius-sm)] border border-white/20 bg-white/10 inline-flex items-center justify-center text-sm font-semibold text-white tabular-nums dark:border-[var(--border)] dark:bg-[var(--surface-muted)] dark:text-[var(--text)]">
              {selectedStep.nomor}
            </span>
          ) : undefined
        }
      >
        {selectedStep && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--text)] leading-relaxed">{selectedStep.deskripsi}</p>
            {selectedStep.detail && (
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                {selectedStep.detail}
              </p>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
