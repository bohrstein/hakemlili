import { Bricolage_Grotesque, Geist, Geist_Mono } from 'next/font/google';

// Three faces, each one variable file per subset: Geist for the interface, Bricolage Grotesque (with its width and
// optical-size axes) for titles and large figures, Geist Mono for numbers and key caps. `latin-ext` carries the
// Turkish letters (ğ, ş, ı, İ). theme.css reads these three variables.
export const geist = Geist({ subsets: ['latin', 'latin-ext'], variable: '--font-geist', display: 'swap' });
export const bricolage = Bricolage_Grotesque({ subsets: ['latin', 'latin-ext'], axes: ['opsz', 'wdth'], variable: '--font-bricolage', display: 'swap' });
// Key caps and table figures can wait a moment for their face; titles and body text cannot.
export const geistMono = Geist_Mono({ subsets: ['latin', 'latin-ext'], variable: '--font-geist-mono', display: 'swap', preload: false });
