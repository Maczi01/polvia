import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { cache, type ComponentType, type ReactElement } from 'react';

import { type Locale, toLocale } from '@/i18n/config';
import { getCategoryMessageKey } from '@/lib/categories';
import { serviceNameFromCapitalLetter } from '@/lib/consts';
import { toServiceLanguages } from '@/lib/languages';
import type { PremiumPurchase } from '@/lib/premium-checkout-fields';
import type { PremiumTemplate } from '@/lib/premium-templates';
import { buildBreadcrumbJsonLd, buildProfileBreadcrumbs } from '@/lib/service-profile-breadcrumbs';
import { buildLanguageMetaTexts } from '@/lib/service-profile-languages';
import {
    buildProfileCanonicalUrl,
    buildProfileJsonLd,
    buildProfileMetadata,
    selectFallbackDescriptionKey,
    serializeJsonLd,
    toAbsoluteUrl,
} from '@/lib/service-profile-metadata';
import { toPremiumContent } from '@/lib/service-profile-premium';
import {
    getServiceProfile,
    getSimilarServices,
    type ServiceProfile,
} from '@/lib/service-profile-queries';
import { isStripeConfigured } from '@/lib/stripe';

import { env } from '../../../../../env';
import { startPremiumCheckout } from './_actions';
import { getHeaderCity, getMainLocation, toSameAs } from './_components/profile-helpers';
import { ProfileFree } from './_components/profile-free/profile-free';
import { getLocationSummary } from './_components/profile-location-groups';
import {
    type ProfileViewKind,
    selectOgCoverPath,
    selectProfileView,
    shouldLoadSimilarServices,
    toPremiumProfileView,
} from './_components/select-profile-view';
import type { PremiumProfileView, ServiceProfileView } from './_components/service-profile-types';
import { TemplateClassic } from './_components/template-classic/template-classic';
import { TemplateGallery } from './_components/template-gallery/template-gallery';
import { TemplateProfessional } from './_components/template-professional/template-professional';
import { toProfileView, toServiceImagePath } from './_components/to-profile-view';

/**
 * ISR raz na dobe: profil idzie z cache CDN zamiast renderowac sie przy kazdym wejsciu.
 * Nowy deployment zaczyna z pustym cache, wiec zmiany w `data/services/` widac po wdrozeniu.
 *
 * Decyzja widoku premium zalezy od czasu i stanu subskrypcji. Zmiane ze Stripe pokazuje od razu
 * webhook (`revalidatePath`), a premium reczne (`db:premium`, koniec `activeUntil`) dopiero
 * nastepne odswiezenie strony — do doby opoznienia, chyba ze wczesniej bedzie deployment.
 */
export const revalidate = 86_400;

/** Pusta lista: profile powstaja przy pierwszym wejsciu, a nie w trakcie builda. */
export function generateStaticParams(): Array<{ slug: string }> {
    return [];
}

type PageProps = {
    params: Promise<{ locale: string; slug: string }>;
};

/** Jedno zapytanie na zadanie: `generateMetadata` i strona dziela wynik. */
const getCachedServiceProfile = cache(getServiceProfile);

/**
 * Jedna chwila na render: na granicy karencji `generateMetadata` i strona musza podjac
 * te sama decyzje widoku, inaczej cover premium trafilby do OG strony free (albo odwrotnie).
 */
const getRequestNow = cache((): Date => new Date());

/**
 * Ta sama decyzja widoku dla strony i `generateMetadata`. `cache` po obiekcie profilu
 * (wspolnym dzieki `getCachedServiceProfile`): tresc premium parsowana raz na zadanie,
 * a przy widoku free wcale.
 */
const resolveProfileView = cache(
    (profile: ServiceProfile, locale: Locale): ProfileViewKind =>
        selectProfileView({
            loadPremiumContent: () =>
                toPremiumContent(profile.premium, {
                    serviceId: profile.id,
                    slug: profile.slug,
                    locale,
                    name: profile.name,
                }),
            subscription: profile.subscription,
            manualPremiumUntil: profile.manualPremiumUntil,
            now: getRequestNow(),
        }),
);

/**
 * Sprzedaz premium z profilu: Stripe Checkout albo — bez konfiguracji Stripe — link do
 * formularza kontaktowego (premium reczne). Decyzja na serwerze; klient nie czyta env.
 */
const PREMIUM_PURCHASE: PremiumPurchase = isStripeConfigured
    ? { kind: 'checkout', action: startPremiumCheckout }
    : { kind: 'contact' };

const PREMIUM_TEMPLATE_COMPONENTS: Record<
    PremiumTemplate,
    ComponentType<{ profile: PremiumProfileView }>
> = {
    gallery: TemplateGallery,
    professional: TemplateProfessional,
    classic: TemplateClassic,
};

function ProfileView({
    view,
    viewKind,
}: {
    view: ServiceProfileView;
    viewKind: ProfileViewKind;
}): ReactElement {
    if (viewKind.kind === 'free') {
        return <ProfileFree profile={view} purchase={PREMIUM_PURCHASE} />;
    }

    const Template = PREMIUM_TEMPLATE_COMPONENTS[viewKind.template];
    return <Template profile={toPremiumProfileView(view)} />;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale: rawLocale, slug } = await params;
    const locale = toLocale(rawLocale);
    setRequestLocale(locale);

    const profile = await getCachedServiceProfile(slug, locale);
    if (!profile) return buildProfileMetadata(null);

    const t = await getTranslations({ locale, namespace: 'ServiceProfile.meta' });
    const tCategories = await getTranslations({ locale, namespace: 'MapPage.Categories' });

    const city = getHeaderCity(profile);
    const { cities } = getLocationSummary(profile);
    // Kilka miast: „Poznań i 4 inne miasta” w tytule (gdy sie miesci); opis i okruszki — miasto glowne.
    const cityWithOthers =
        cities.length > 1
            ? t('titleCityWithOthers', { city: cities[0], count: cities.length - 1 })
            : null;
    const viewKind = resolveProfileView(profile, locale);
    const categoryLabel = tCategories(getCategoryMessageKey(profile.category));
    const languageTexts = buildLanguageMetaTexts(
        t,
        locale,
        toServiceLanguages(profile.languages),
        profile.category,
    );
    // Klucz z zasiegu: wpis `local` bez adresu nie moze dostac opisu „obsluga online”.
    const fallbackDescription = t(
        selectFallbackDescriptionKey(profile.coverage, city, languageTexts.hasDescribedLanguages),
        {
            name: profile.name,
            category: categoryLabel,
            city: city ?? '',
            ...languageTexts.descriptionValues,
        },
    );

    return buildProfileMetadata({
        baseUrl: env.NEXT_PUBLIC_SITE_URL,
        locale,
        slug,
        name: profile.name,
        categoryLabel,
        titlePhrase: languageTexts.titlePhrase,
        city,
        cityWithOthers,
        siteName: serviceNameFromCapitalLetter,
        description: profile.description,
        fallbackDescription,
        imagePath: toServiceImagePath(profile.image),
        coverImagePath: selectOgCoverPath(viewKind),
    });
}

/**
 * Profil firmy: darmowy albo szablon premium (`selectProfileView`). Bez `<Suspense>` wokol tresci: istnienie slugu sprawdza
 * middleware (prawdziwe 404), a `notFound()` to siatka bezpieczenstwa na wypadek,
 * gdy lookup w middleware zawiodl (fail-open).
 */
export default async function ServiceProfilePage({ params }: PageProps): Promise<ReactElement> {
    const { locale: rawLocale, slug } = await params;
    const locale = toLocale(rawLocale);
    setRequestLocale(locale);

    const profile = await getCachedServiceProfile(slug, locale);
    if (!profile) notFound();

    const viewKind = resolveProfileView(profile, locale);
    // Lokalizacje przychodza glowna pierwsza — to miasto glowne, jak `mainCity` w zapytaniu.
    const similarServices = shouldLoadSimilarServices(viewKind)
        ? await getSimilarServices(
              {
                  serviceId: profile.id,
                  category: profile.category,
                  city: profile.locations[0]?.city ?? null,
              },
              locale,
          )
        : [];
    const tCategories = await getTranslations({ locale, namespace: 'MapPage.Categories' });
    const breadcrumbs = buildProfileBreadcrumbs({
        locale,
        siteName: serviceNameFromCapitalLetter,
        category: profile.category,
        categoryLabel: tCategories(getCategoryMessageKey(profile.category)),
        city: getHeaderCity(profile),
        name: profile.name,
        slug: profile.slug,
    });
    const view = toProfileView(profile, similarServices, locale, viewKind, breadcrumbs);
    const mainLocation = getMainLocation(view.locations);
    const baseUrl = env.NEXT_PUBLIC_SITE_URL;

    // Bez `aggregateRating` z `premium.ratings`: zasady Google dla danych strukturalnych
    // recenzji wykluczaja oceny zebrane w innych serwisach i wybrane przez sama firme
    // (self-serving reviews) — taki znacznik grozi reczna kara w Search Console.
    const jsonLd = buildProfileJsonLd({
        name: view.name,
        description: view.description,
        url: buildProfileCanonicalUrl(baseUrl, locale, slug),
        imageUrl: toAbsoluteUrl(baseUrl, view.logo),
        coverage: view.coverage,
        location: mainLocation,
        sameAs: toSameAs(mainLocation?.socials ?? null),
        category: view.category,
        languages: view.languages,
    });

    return (
        <>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
            />
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: serializeJsonLd(buildBreadcrumbJsonLd(view.breadcrumbs, baseUrl)),
                }}
            />
            <ProfileView view={view} viewKind={viewKind} />
        </>
    );
}
