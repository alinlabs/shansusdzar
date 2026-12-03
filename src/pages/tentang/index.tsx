import { useMemo } from 'react';
import {
  useAdaptiveNavConfig,
  type AdaptiveNavConfig,
} from '../../components/layout/adaptive-nav-context';
import { useDocumentTitle, useJsonLdSchema } from '../../hooks/use-document-title';
import { buildTentangPageJsonLd } from '../../lib/seo-schema';
import { getCanonicalSiteOrigin } from '../../lib/site-url';
import { useSiteContentStore } from '../../store/site-content-store';
import { SectionIntro } from './section-intro';
import { SectionLocation } from './section-location';
import { SectionOwner } from './section-owner';
import { SectionTeam } from './section-team';
import { SectionVisionMission } from './section-vision-mission';

const TENTANG_ADAPTIVE_NAV_CONFIG: AdaptiveNavConfig = {
  header: {
    hideSearchIcon: true,
  },
};

export default function TentangPage() {
  useAdaptiveNavConfig(TENTANG_ADAPTIVE_NAV_CONFIG);

  const businessConfig = useSiteContentStore((state) => state.businessConfig);
  const tentang = useSiteContentStore((state) => state.tentang);
  const seoSettings = useSiteContentStore((state) => state.seoSettings);
  const originUrl = getCanonicalSiteOrigin(seoSettings?.urlKanonikalDasar);

  useDocumentTitle(
    `Tentang Kami, Visi Misi & Tim | ${businessConfig.namaMerek}`,
    'Kenali visi, misi, tim perencana dan pengrajin, pendekatan kerja, serta lokasi workshop Shansus Dzar Indonesia (Interior Design & Building) di Purwakarta.',
    {
      ogImage: tentang.gambarWorkshop || '/images/atelier-studio-craft.webp',
      imageAlt: tentang.teksAltWorkshop || `Workshop ${businessConfig.namaMerek}`,
      keywords: [
        'tentang shansus dzar indonesia',
        'workshop interior cibogohilir purwakarta',
        'hilman aziz napis',
        'desain interior purwakarta',
      ],
    }
  );

  const tentangSchema = useMemo(
    () => buildTentangPageJsonLd(tentang, businessConfig, originUrl),
    [tentang, businessConfig, originUrl]
  );
  useJsonLdSchema('shansusdzar-tentang-schema', tentangSchema);

  return (
    <div className="space-y-9 sm:space-y-16">
      <SectionIntro />
      <SectionVisionMission />
      <SectionOwner />
      <SectionTeam />
      <SectionLocation />
    </div>
  );
}
