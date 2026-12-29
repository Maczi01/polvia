import { render } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { NextIntlClientProvider } from 'next-intl';
import type { AnchorHTMLAttributes, JSX } from 'react';

import messages from '../../../messages/pl.json';
import { Header } from './header';

expect.extend(toHaveNoViolations);

type LinkMockProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
    href: string;
    prefetch?: boolean;
};

// Atrybut `data-prefetch` wystawia prop, ktorego prawdziwy Link nie zostawia w DOM.
jest.mock('@/i18n/navigation', () => ({
    Link: ({ href, prefetch, children, ...rest }: LinkMockProps): JSX.Element => (
        <a href={href} data-prefetch={String(prefetch)} {...rest}>
            {children}
        </a>
    ),
    usePathname: () => '/',
    useRouter: () => ({ replace: jest.fn() }),
}));

jest.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
}));

function renderHeader(): HTMLElement {
    return render(
        <NextIntlClientProvider locale="pl" messages={messages}>
            <Header />
        </NextIntlClientProvider>,
    ).container;
}

describe('<Header />', () => {
    // Mapa niesie caly katalog (~100 KB), a naglowek jest na kazdej stronie: prefetch
    // pobieral ja w tle u kazdego odwiedzajacego i wyczerpal limit transferu Vercela.
    it('nie pobiera mapy z wyprzedzeniem', () => {
        const links = [...renderHeader().querySelectorAll<HTMLAnchorElement>('a[href^="/map"]')];

        expect(links.length).toBeGreaterThan(0);
        expect(links.map(link => link.dataset.prefetch)).toEqual(
            links.map(() => 'false'),
        );
    });

    it('nie wymusza pelnego prefetchu zadnej strony', () => {
        expect(renderHeader().querySelectorAll('a[data-prefetch="true"]')).toHaveLength(0);
    });

    it('nie ma naruszen dostepnosci', async () => {
        expect(await axe(renderHeader())).toHaveNoViolations();
    });
});
