import { Geist, Geist_Mono, Newsreader } from 'next/font/google';

// Three faces, each one variable file per subset: Geist for the interface, Newsreader (with its optical-size axis) for
// titles, Geist Mono for numbers and key caps. `latin-ext` carries the Turkish letters (ğ, ş, ı, İ). theme.css reads
// these three variables. Newsreader stands in for the reference's serif, which is not free to use (D-045).
export const geist = Geist({ subsets: ['latin', 'latin-ext'], variable: '--font-geist', display: 'swap' });
export const newsreader = Newsreader({ subsets: ['latin', 'latin-ext'], axes: ['opsz'], variable: '--font-newsreader', display: 'swap' });
// Key caps and table figures can wait a moment for their face; titles and body text cannot.
export const geistMono = Geist_Mono({ subsets: ['latin', 'latin-ext'], variable: '--font-geist-mono', display: 'swap', preload: false });
