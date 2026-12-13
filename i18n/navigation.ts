import {createNavigation} from 'next-intl/navigation';
import {intlLocale} from './intl-locale';
import {routing} from './routing';
 
// Lightweight wrappers around Next.js' navigation
// APIs that consider the routing configuration
export const {Link, redirect, usePathname, useRouter, getPathname} =
  createNavigation({
    locales: routing.locales.map(intlLocale),
    defaultLocale: intlLocale(routing.defaultLocale),
    // Czech is "cs" for next-intl and /cz in the URL
    localePrefix: {mode: 'always', prefixes: {cs: '/cz'}}
  });