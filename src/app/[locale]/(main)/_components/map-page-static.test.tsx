/** @jest-environment node */
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { NextIntlClientProvider } from 'next-intl';
import { renderToString } from 'react-dom/server';

import messages from '../../../../../messages/pl.json';
import { NO_FILTERS, service } from './map-page-client.fixtures';
import { MapPageStatic } from './map-page-static';

jest.mock('react-map-gl/mapbox', () => ({ __esModule: true, default: () => null }));

// Na stronie statycznej `useSearchParams()` wycina tresc z HTML-a, wiec fallback nie moze go wolac.
jest.mock('next/navigation', () => ({
    ...jest.requireActual('next/navigation'),
    useSearchParams: () => {
        throw new Error('useSearchParams w statycznym HTML-u');
    },
}));

const ROUTER_STUB = {
    back: jest.fn(),
    forward: jest.fn(),
    refresh: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    prefetch: jest.fn(),
};

describe('<MapPageStatic />', () => {
    it('renderuje liste firm z linkami do profili bez parametrow adresu', () => {
        const html = renderToString(
            <AppRouterContext.Provider value={ROUTER_STUB}>
                <NextIntlClientProvider locale="pl" messages={messages}>
                    <MapPageStatic
                        services={[service({ name: 'Kancelaria Test', serviceSlug: 'kancelaria-test' })]}
                        initialFilters={NO_FILTERS}
                    />
                </NextIntlClientProvider>
            </AppRouterContext.Provider>,
        );

        expect(html).toContain('Kancelaria Test');
        expect(html).toContain('/firma/kancelaria-test');
    });
});
