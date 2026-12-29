import { CATEGORIES } from '@/lib/categories';
import { groupServicesByCompany } from '@/lib/group-services-by-company';
import { SERVICE_LANGUAGES, type ServiceLanguage } from '@/lib/languages';
import { type CoverageFilters, splitServicesByCoverage } from '@/lib/service-coverage';
import type { PartialService } from '@/types';

/**
 * Liczby wynikow pokazywane przy filtrach.
 *
 * Liczymy KARTY, nie lokalizacje: firma z osmioma punktami to na liscie jedna
 * zwinieta karta, wiec licznik "(8)" klamalby o tym, co uzytkownik zobaczy.
 * Definicja karty pochodzi z `groupServicesByCompany` — tej samej funkcji, ktora
 * buduje liste w `map-list-rows.ts`.
 */

/** Liczba kart, jaka lista pokaze dla juz przefiltrowanej sekcji. */
export function countListCards(services: PartialService[]): number {
    return groupServicesByCompany(services).length;
}

/**
 * Liczba kart, jaka lista pokaze przy AKTUALNYCH filtrach — razem z kategoria.
 *
 * Inaczej niz `countCardsByCategory`, ktore podmienia kategorie na liczona:
 * tu nic nie podmieniamy, bo to suma dla stanu, w ktorym uzytkownik juz jest.
 * Uzywane przez przycisk "pokaz wyniki" w mobilnym arkuszu filtrow.
 */
export function countVisibleCards(
    services: PartialService[],
    filters: CoverageFilters,
): number {
    const { localResults, onlineResults } = splitServicesByCoverage(services, filters);
    return countListCards(localResults) + countListCards(onlineResults);
}

/**
 * Liczba kart dla kazdej kategorii przy POZOSTALYCH aktywnych filtrach.
 *
 * Aktywna kategoria jest podmieniana na liczona, reszta filtrow (miasto,
 * wojewodztwo, tekst, "Online") zostaje. Sekcje lokalna i online sa liczone
 * osobno, bo lista grupuje je osobno. Wyniki semantyczne nie wchodza — to
 * podpowiedzi doładowywane po wpisaniu tekstu, nie efekt filtra.
 */
export function countCardsByCategory(
    services: PartialService[],
    filters: CoverageFilters,
): Record<string, number> {
    return Object.fromEntries(
        CATEGORIES.map(({ key }) => {
            const { localResults, onlineResults } = splitServicesByCoverage(services, {
                ...filters,
                category: key,
            });
            return [key, countListCards(localResults) + countListCards(onlineResults)];
        }),
    );
}

/**
 * Liczba kart dla kazdego jezyka obslugi przy POZOSTALYCH aktywnych filtrach (R5).
 *
 * Lustro `countCardsByCategory`: aktywny jezyk jest podmieniany na liczony, a karty
 * liczone ta sama definicja. Rekord ma wszystkie jezyki — jezyk bez wynikow dostaje
 * zero, nie znika z filtra. Wyniki semantyczne nie wchodza — jak w `countCardsByCategory`,
 * to podpowiedzi doladowywane po wpisaniu tekstu, nie efekt filtra.
 */
export function countCardsByLanguage(
    services: PartialService[],
    filters: CoverageFilters,
): Record<ServiceLanguage, number> {
    const counts: Record<ServiceLanguage, number> = {
        pl: 0,
        uk: 0,
        ru: 0,
        en: 0,
        be: 0,
        lt: 0,
        ka: 0,
    };
    for (const language of SERVICE_LANGUAGES) {
        counts[language] = countVisibleCards(services, { ...filters, language });
    }
    return counts;
}
