import createMiddleware from 'next-intl/middleware';
import { routing } from '@/i18n/routing';
import { NextRequest, NextResponse } from 'next/server';
import {
    DASHBOARD_AUTH_CHALLENGE,
    isAuthorizedDashboardRequest,
    isDashboardPathname,
    resolveDashboardCredentials,
} from '@/lib/dashboard-auth';
import { parseMapSlug } from '@/lib/map-slug-parser';
import { legacyMapRedirectPath } from '@/lib/legacy-map-redirect';
import { mapPathnameLocale, parseMapPathname } from '@/lib/map-pathname';
import { localizedMapBasePath } from '@/lib/map-url-builder';
import {
    isPremiumThanksPathname,
    isValidServiceSlug,
    parseRootAliasPathname,
    parseServiceProfilePathname,
    rootAliasRedirectPath,
    SERVICE_PROFILE_NOT_FOUND_PATH,
} from '@/lib/service-profile-path';
import { lookupServiceSlug } from '@/lib/service-slug-lookup';
import { resolveStripeConfig } from '@/lib/stripe-config';

import { env } from '../env';

const intlMiddleware = createMiddleware({
    ...routing,
    localeDetection: false
});

/**
 * Bez konfiguracji Stripe nie ma platnosci, ktora moglaby wrocic na `premium/dziekujemy`.
 * Strona sama konczy sie `notFound()`, ale streamuje (`[locale]/loading.tsx`), wiec
 * dalaby soft-404 (200) — prawdziwe 404 da sie zwrocic tylko tutaj. Modul `stripe-config`
 * jest czysty (bez SDK Stripe), wiec dziala na edge.
 */
const isStripeEnabled = resolveStripeConfig(env) !== null;

/** `null` = panel wylaczony (brak `DASHBOARD_USER`/`DASHBOARD_PASSWORD`) — 404 dla `/dashboard/**`. */
const dashboardCredentials = resolveDashboardCredentials(env);

function notFoundRewrite(request: NextRequest): NextResponse {
    return NextResponse.rewrite(new URL(SERVICE_PROFILE_NOT_FOUND_PATH, request.url));
}

/**
 * Panel `/dashboard/**` (wszystkie locale): HTTP Basic Auth. `null` = sciezka spoza panelu
 * albo poprawne dane — zadanie idzie dalej. Bez konfiguracji panel nie istnieje (404).
 * To pierwsza linia; akcje i layout panelu sprawdzaja dostep same (`dashboard-access.ts`).
 */
function handleDashboard(request: NextRequest): NextResponse | null {
    if (!isDashboardPathname(request.nextUrl.pathname)) return null;
    if (!dashboardCredentials) return notFoundRewrite(request);

    const authorization = request.headers.get('authorization');
    if (isAuthorizedDashboardRequest(authorization, dashboardCredentials)) return null;

    return new NextResponse('Authentication required', {
        status: 401,
        headers: {
            'WWW-Authenticate': DASHBOARD_AUTH_CHALLENGE,
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
        },
    });
}

/**
 * Profil firmy `/firma/<slug>` (i `/{locale}/firma/<slug>`): prawdziwe 404 dla slugu,
 * pod ktorym nie ma aktywnego wpisu. `null` = sciezka nie jest profilem albo profil
 * istnieje / lookup zawiodl — zadanie idzie dalej normalna droga.
 *
 * Powod jak przy mapie: `[locale]/loading.tsx` sprawia, ze strona streamuje, wiec
 * `notFound()` w `page.tsx` daje soft-404 (status 200). Middleware na edge nie ma bazy,
 * wiec pyta `GET /api/service-slug/<slug>` (Node). Matcher wyklucza `/api`, wiec ten
 * `fetch` nie wraca do middleware. Sekret w naglowku zwalnia lookup z limitu po IP:
 * na Vercelu kazdy fetch z middleware ma ten sam adres wychodzacy (wspolny kubelek).
 *
 * Origin z `request.nextUrl` (naglowek `Host`), nie z `env.NEXT_PUBLIC_SITE_URL`: ta
 * zmienna to adres produkcji, wiec dev i preview pytalyby kodu i bazy produkcji, a nie
 * swojego deploymentu. Sekret nie wycieka do obcego hosta, bo na Vercelu zadanie trafia
 * do deploymentu tylko przez domeny do niego przypisane — `Host` jest zawsze nasz.
 *
 * 404 to rewrite na sciezke, ktorej nie dopasuje zadna trasa: router Next ustawia 404
 * i renderuje globalne not-found przed jakimkolwiek streamowaniem layoutu `[locale]`.
 */
async function handleServiceProfile(request: NextRequest): Promise<NextResponse | null> {
    const profilePath = parseServiceProfilePathname(request.nextUrl.pathname);
    if (!profilePath) return null;

    if (!isValidServiceSlug(profilePath.slug)) return notFoundRewrite(request);

    const result = await lookupServiceSlug({
        origin: request.nextUrl.origin,
        slug: profilePath.slug,
        secret: env.SERVICE_SLUG_LOOKUP_SECRET,
        purpose: 'profile',
    });

    // `unknown` (timeout, 5xx, 429) = fail-open: profil renderuje sie albo konczy
    // `notFound()` strony — swiadomie akceptowany soft-404 w wyjatku.
    return result === 'missing' ? notFoundRewrite(request) : null;
}

/**
 * Krotki adres `polvia.pl/<slug>` dla firmy z aktywnym premium: 307 na profil `pl`.
 * `null` = sciezka nie jest kandydatem albo firma nie ma premium / lookup zawiodl —
 * zadanie idzie dalej bez zmian i konczy sie 404 next-intl, jak przed aliasem.
 *
 * Kandydatem jest tylko jednosegmentowa sciezka bez locale spelniajaca `isAliasableServiceSlug`
 * (format slugu, poza segmentami zarezerwowanymi i sciezkami skanerow), wiec lookup (ten sam handler co profil,
 * wspolny cache CDN) dostaja wylacznie adresy, ktore inaczej dalyby 404. Query string
 * (np. `utm_*`) przechodzi na profil.
 *
 * 307, NIE 308 — z tego samego powodu co przy mapie: przekierowanie trwale zostaje
 * w cache przegladarek i Google, a premium moze wygasnac. Zmiana na 308 to decyzja
 * operatora po obserwacji na produkcji.
 */
async function handleRootAlias(request: NextRequest): Promise<NextResponse | null> {
    const slug = parseRootAliasPathname(request.nextUrl.pathname);
    if (!slug) return null;

    const result = await lookupServiceSlug({
        origin: request.nextUrl.origin,
        slug,
        secret: env.SERVICE_SLUG_LOOKUP_SECRET,
        purpose: 'alias',
    });

    const target = rootAliasRedirectPath(slug, result);
    if (!target) return null;

    const url = request.nextUrl.clone();
    url.pathname = target;
    return NextResponse.redirect(url, 307);
}

/**
 * Stare adresy mapy z filtrami w query (`/mapa?category=law`) → adres ze slugami. Tutaj, a nie
 * w `page.tsx`: odczyt `searchParams` na stronie wylacza jej cache w CDN.
 */
function handleLegacyMapQuery(request: NextRequest): NextResponse | null {
    const locale = mapPathnameLocale(request.nextUrl.pathname);
    if (!locale) return null;

    const searchParams = Object.fromEntries(
        [...request.nextUrl.searchParams.keys()].map(key => [
            key,
            request.nextUrl.searchParams.getAll(key),
        ]),
    );
    const target = legacyMapRedirectPath(searchParams, locale);
    return target ? NextResponse.redirect(new URL(target, request.url), 307) : null;
}

/**
 * Kolejnosc galezi:
 * 0. bramka panelu `/dashboard/**` (401 bez poprawnych danych, 404 bez konfiguracji),
 * 1. walidacja slugu mapy (307 na baze mapy), potem stare filtry `?category=` (307 na slugi),
 * 2. profil `/firma/<slug>` (404 dla nieistniejacego; bez Stripe 404 takze dla
 *    `/firma/<slug>/premium/dziekujemy`),
 * 3. krotki adres `/<slug>` (307 na profil dla aktywnego premium),
 * 4. rewrite `/mapa/**` i redirect `/map/**`,
 * 5. next-intl.
 * Galezie walidacji i alias ida przed rewrite'ami, bo musza widziec adres z przegladarki.
 * Galezie 1, 2 i 3 sie nie nakladaja (`/mapa` i `/firma` sa zarezerwowane dla aliasu),
 * wiec kolejnosc miedzy nimi nie zmienia wyniku — tylko unika zbednych lookupow.
 */
export default async function middleware(request: NextRequest): Promise<NextResponse> {
    const { pathname } = request.nextUrl;

    const dashboardResponse = handleDashboard(request);
    if (dashboardResponse) return dashboardResponse;

    // Walidacja slugu mapy MUSI byc tutaj, nie w page.tsx.
    //
    // Strona mapy to opcjonalny catch-all, wiec dopasowuje KAZDY slug i renderuje
    // shell przez <Suspense>. Kiedy `notFound()` odpala sie w trakcie streamowania,
    // naglowki sa juz wyslane ze statusem 200 — Next dokleja tresc strony 404, ale
    // statusu nie zmieni. Efekt: soft-404, czyli indeksowalne smieci dla Google.
    // Middleware wykonuje sie przed jakimkolwiek renderem, wiec to jedyne miejsce,
    // gdzie da sie zwrocic prawdziwy status.
    const mapPath = parseMapPathname(pathname);
    if (mapPath) {
        const parsed = parseMapSlug(mapPath.slug, mapPath.locale);
        if (!parsed.success) {
            const url = request.nextUrl.clone();
            url.pathname = localizedMapBasePath(mapPath.locale);
            url.search = '';
            // 307 (tymczasowe), NIE 308. Przekierowania trwale sa agresywnie
            // cache'owane przez przegladarki i Google — gdyby parser kiedykolwiek
            // zaklasyfikowal POPRAWNY URL jako bledny, uzytkownik dostalby
            // zapamietane przekierowanie, ktorego nie da sie odwolac bez
            // cache-bustingu. Efekt SEO jest ten sam (soft-404 znika), a blad
            // jest odwracalny. Na 308 mozna przejsc po okresie obserwacji.
            return NextResponse.redirect(url, 307);
        }
    }

    const legacyMapResponse = handleLegacyMapQuery(request);
    if (legacyMapResponse) return legacyMapResponse;

    if (!isStripeEnabled && isPremiumThanksPathname(pathname)) return notFoundRewrite(request);

    const profileResponse = await handleServiceProfile(request);
    if (profileResponse) return profileResponse;

    const aliasResponse = await handleRootAlias(request);
    if (aliasResponse) return aliasResponse;

    // Handle localized /mapa/{slug...} URLs for PL locale.
    // next-intl only maps the exact /mapa → /map pathname;
    // sub-paths like /mapa/zdrowie need a manual rewrite to the
    // internal filesystem route /pl/map/zdrowie.
    if (/^\/mapa\/.+/.test(pathname)) {
        const slugPart = pathname.slice('/mapa'.length); // e.g. /zdrowie or /zdrowie/tyrone
        const url = request.nextUrl.clone();
        url.pathname = `/pl/map${slugPart}`;
        return NextResponse.rewrite(url);
    }

    // Redirect old /map/{slug...} to /mapa/{slug...} (PL is default locale).
    // Unprefixed /map/... is always PL context; EN uses /en/map/... via next-intl.
    if (/^\/map\/.+/.test(pathname)) {
        const slugPart = pathname.slice('/map'.length);
        const url = request.nextUrl.clone();
        url.pathname = `/mapa${slugPart}`;
        return NextResponse.redirect(url, 301);
    }

    return intlMiddleware(request);
}

/**
 * `api/`, nie `api`: sam prefiks `api` wykluczalby kazda sciezke zaczynajaca sie od tych liter
 * (`/apiary`), a firma o takim slugu nie dostalaby krotkiego adresu `/<slug>`. Trasy API
 * zyja wylacznie pod `/api/**`; samo `/api` przechodzi przez middleware i konczy sie 404
 * next-intl (segment `api` jest zarezerwowany dla aliasu).
 */
export const config = {
    matcher: ['/((?!api/|_next|_vercel|.*\\..*).*)'],
};
