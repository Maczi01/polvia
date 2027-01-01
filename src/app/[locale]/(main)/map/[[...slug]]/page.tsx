import { Suspense } from 'react';
import { MapPageClient } from '@/app/[locale]/(main)/_components/map-page-client';
import { MapPageStatic } from '@/app/[locale]/(main)/_components/map-page-static';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { env } from '../../../../../../env';
import { Metadata } from 'next';
import { serviceNameFromCapitalLetter } from '@/lib/consts';
import { buildMapMetadataPath, buildMapTitleSuffix } from '@/lib/map-metadata';
import { type MapFilters, parseMapSlug } from '@/lib/map-slug-parser';
import {
    buildMapUrl,
    localizedMapBasePath,
    localizeMapPath,
    stringifyMapUrl,
} from '@/lib/map-url-builder';
import { getServices } from '@/lib/queries';
import type { PartialService } from '@/types';
import { redirect, notFound } from 'next/navigation';
import { locales, type Locale } from '@/i18n/config';

type PageProps = {
    params: Promise<{ locale: string; slug?: string[] }>;
};

/**
 * Mapa niesie caly katalog, wiec idzie z cache CDN (ISR), a nie z funkcji przy kazdym wejsciu.
 * Firma dodana przez `db:add` pojawia sie najpozniej po godzinie. Nie czytaj tu `searchParams`
 * — to wylacza cache; stare adresy `?category=` przekierowuje middleware.
 */
export const revalidate = 3600;

/** Z builda tylko mapa bez filtrow; adresy z filtrami generuja sie przy pierwszym wejsciu. */
export function generateStaticParams(): { locale: Locale; slug: string[] }[] {
    return locales.map(locale => ({ locale, slug: [] }));
}

/**
 * Bez `clicks` i `priority`: sluza tylko do sortowania w zapytaniu, a zmieniajac sie codziennie
 * wymuszalyby ponowny zapis kazdej strony mapy w cache ISR.
 */
async function getMapServices(locale: string): Promise<PartialService[]> {
    const services = await getServices(locale);
    return services.map(({ clicks: _clicks, priority: _priority, ...service }) => service);
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale, slug } = await params;
    setRequestLocale(locale);

    const t = await getTranslations('MapPage');
    const tCategories = await getTranslations('MapPage.Categories');
    const tCounties = await getTranslations('MapPage.counties');
    const baseUrl = env.NEXT_PUBLIC_SITE_URL;

    const parseResult = parseMapSlug(slug, locale as Locale, localizedMapBasePath(locale as Locale));
    const filters: MapFilters = parseResult.success
        ? parseResult.filters
        : { category: null, county: null, city: null, onlineOnly: false };

    const canonicalUrl = `${baseUrl}${buildMapMetadataPath(filters, locale as Locale)}`;
    const titleSuffix = buildMapTitleSuffix(filters, {
        category: key => tCategories(key),
        online: tCategories('Online'),
        location: key => tCounties(key),
    });

    // Build language alternates with proper slug translations
    const languageUrls: Record<string, string> = {};
    for (const loc of locales) {
        languageUrls[loc] = `${baseUrl}${buildMapMetadataPath(filters, loc)}`;
    }

    return {
        title: `${t('title')}${titleSuffix}`,
        description: t('description'),
        alternates: {
            canonical: canonicalUrl,
            languages: languageUrls,
        },
        openGraph: {
            title: `${t('title')}${titleSuffix}`,
            description: t('description'),
            url: canonicalUrl,
            type: 'website',
            locale,
            alternateLocale: locales.filter(l => l !== locale),
            siteName: serviceNameFromCapitalLetter,
        },
        robots: {
            index: true,
            follow: true,
            googleBot: {
                index: true,
                follow: true,
            },
        },
    };
}

export default async function MapPage(props: PageProps) {
    const params = await props.params;
    const { locale, slug } = params;
    setRequestLocale(locale);

    const mapPath = locale === 'pl' ? 'mapa' : 'map';
    const localePrefix = locale === 'pl' ? '' : `/${locale}`;
    const basePath = `${localePrefix}/${mapPath}`;

    // Handle legacy /_/ URLs → redirect to clean canonical URLs (301)
    // e.g. /map/_/tyrone → /map/tyrone, /mapa/_/down → /mapa/down
    if (slug && slug.length >= 2 && slug[0] === '_') {
        const countySlug = slug[1];
        const newUrl = buildMapUrl({ county: countySlug }, locale as Locale);
        const localizedUrl = localizeMapPath(stringifyMapUrl(newUrl), locale as Locale);
        redirect(`${localePrefix}${localizedUrl}`);
    }

    // Parse slug-based route
    const parseResult = parseMapSlug(slug, locale as Locale, basePath);

    // If parsing failed, return 404
    if (!parseResult.success) {
        notFound();
    }

    const services = await getMapServices(locale);

    return (
        <div className="relative flex size-full flex-col">
            <Suspense
                fallback={<MapPageStatic services={services} initialFilters={parseResult.filters} />}
            >
                <MapPageClient services={services} initialFilters={parseResult.filters} />
            </Suspense>
        </div>
    );
}
