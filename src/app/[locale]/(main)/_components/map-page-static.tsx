'use client';

import { unstable_createAdapterProvider as createAdapterProvider } from 'nuqs/adapters/custom';
import type { ReactElement } from 'react';

import { MapPageClient, type MapPageClientProps } from './map-page-client';
import { ServicesLoadingSkeleton } from './services-loading-skeleton';

const NO_SEARCH_PARAMS = new URLSearchParams();

/** Adapter nuqs bez parametrow adresu — nie siega po `useSearchParams()`. */
const EmptyQueryAdapter = createAdapterProvider(() => ({
    searchParams: NO_SEARCH_PARAMS,
    updateUrl: () => {},
}));

/**
 * Fallback mapy, ktory trafia do statycznego HTML-a.
 *
 * Wlasciwy `<MapPageClient />` czyta `?query`, `?lang`, `?place`, wiec na stronie statycznej
 * renderuje sie dopiero w przegladarce. Sam szkielet w HTML-u zabralby robotom liste firm
 * i linki do profili — dlatego na serwerze stoi tu ten sam widok bez parametrow.
 * W przegladarce wystarczy szkielet: druga zywa instancja mapy pisalaby do tej samej
 * kolejki parametrow nuqs.
 */
export function MapPageStatic(props: MapPageClientProps): ReactElement {
    if (typeof window !== 'undefined') return <ServicesLoadingSkeleton />;

    return (
        <EmptyQueryAdapter>
            <MapPageClient {...props} />
        </EmptyQueryAdapter>
    );
}
