import { setRequestLocale } from 'next-intl/server';
import type { ReactElement, ReactNode } from 'react';

import { Footer } from '@/components/footer';
import { Header } from '@/components/header/header';
import { toLocale } from '@/i18n/config';

type LayoutProps = {
    children: ReactNode;
    params: Promise<{ locale: string }>;
};

/**
 * Profil firmy z naglowkiem i stopka serwisu — ten sam uklad co grupa `(header)`.
 *
 * `setRequestLocale` takze tutaj, nie tylko w `[locale]/layout.tsx`: layouty renderuja sie
 * rownolegle, wiec bez tego `Header` siega po locale do `headers()`, a profil z cache (ISR)
 * konczy sie wtedy bledem 500 (`DYNAMIC_SERVER_USAGE`).
 */
export default async function ServiceProfileLayout({
    children,
    params,
}: LayoutProps): Promise<ReactElement> {
    const { locale } = await params;
    setRequestLocale(toLocale(locale));

    return (
        <div className="flex min-h-screen flex-col">
            <Header />
            <main className="flex-1">{children}</main>
            <Footer />
        </div>
    );
}
