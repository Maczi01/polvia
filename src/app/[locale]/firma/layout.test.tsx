/**
 * @jest-environment node
 */
import { setRequestLocale } from 'next-intl/server';

import ServiceProfileLayout from './layout';

jest.mock('next-intl/server', () => ({ setRequestLocale: jest.fn() }));
jest.mock('@/components/header/header', () => ({ Header: () => null }));
jest.mock('@/components/footer', () => ({ Footer: () => null }));

describe('ServiceProfileLayout', () => {
    beforeEach(() => {
        jest.mocked(setRequestLocale).mockReset();
    });

    it('ustawia locale przed renderem naglowka (bez tego profil z cache daje 500)', async () => {
        await ServiceProfileLayout({ children: null, params: Promise.resolve({ locale: 'uk' }) });

        expect(setRequestLocale).toHaveBeenCalledWith('uk');
    });

    it('nieznane locale zamienia na domyslne', async () => {
        await ServiceProfileLayout({ children: null, params: Promise.resolve({ locale: 'xx' }) });

        expect(setRequestLocale).toHaveBeenCalledWith('pl');
    });
});
