import { useMemo } from 'react';
import { SectionHeading } from '../../../components/ui/section-heading';
import { useDocumentTitle, useJsonLdSchema } from '../../../hooks/use-document-title';
import { buildCustomServiceJsonLd } from '../../../lib/seo-schema';
import { getCanonicalSiteOrigin } from '../../../lib/site-url';
import { useSiteContentStore } from '../../../store/site-content-store';
import { SectionCustomConfigurator } from './section-custom-configurator';

export default function CustomInteriorPage() {
  const businessConfig = useSiteContentStore((state) => state.businessConfig);
  const seoSettings = useSiteContentStore((state) => state.seoSettings);
  const originUrl = getCanonicalSiteOrigin(seoSettings?.urlKanonikalDasar);

  useDocumentTitle(
    `Hitung Estimasi Design & Build Custom | ${businessConfig.namaMerek}`,
    'Hitung estimasi furniture dan interior custom: pilih produk dari katalog, tentukan ukuran (cm), material, finishing, dan warna pilihan Anda.',
    {
      keywords: [
        'kalkulator custom interior',
        'estimasi harga kitchen set purwakarta',
        'design and build furniture 18 mm',
        'harga hpl dan cat duco per meter',
      ],
    }
  );

  const customServiceSchema = useMemo(
    () => buildCustomServiceJsonLd(businessConfig, originUrl),
    [businessConfig, originUrl]
  );
  useJsonLdSchema('shansusdzar-custom-service-schema', customServiceSchema);

  return (
    <div className="space-y-8 sm:space-y-10">
      <SectionHeading
        as="h1"
        align="center"
        eyebrow="Design & Build Custom"
        title="Hitung Estimasi Sendiri"
      />

      <SectionCustomConfigurator />
    </div>
  );
}
