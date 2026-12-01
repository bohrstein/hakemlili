'use client';

/**
 * The product's icons: one family (Phosphor), named here once. Import an icon from `@hakemli/ui`, never from the icon
 * package: an app then cannot drift into a second family, and adding a glyph is one line in this file.
 * Size an icon with a class (`size-4`), weight it with the `weight` prop. Prefer a word or a key cap to an icon.
 *
 * A client module: the icon package reads a React context as it loads, which a server component cannot do, so a
 * server component that imports from here gets the icons as client components.
 */
export type { Icon } from '@phosphor-icons/react';
export { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';
export { ArrowsLeftRightIcon } from '@phosphor-icons/react/dist/csr/ArrowsLeftRight';
export { ArrowsOutIcon } from '@phosphor-icons/react/dist/csr/ArrowsOut';
export { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
export { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
export { ChartBarIcon } from '@phosphor-icons/react/dist/csr/ChartBar';
export { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
export { ClipboardTextIcon } from '@phosphor-icons/react/dist/csr/ClipboardText';
export { DatabaseIcon } from '@phosphor-icons/react/dist/csr/Database';
export { DownloadSimpleIcon } from '@phosphor-icons/react/dist/csr/DownloadSimple';
export { GearIcon } from '@phosphor-icons/react/dist/csr/Gear';
export { InfoIcon } from '@phosphor-icons/react/dist/csr/Info';
export { ListChecksIcon } from '@phosphor-icons/react/dist/csr/ListChecks';
export { ListIcon } from '@phosphor-icons/react/dist/csr/List';
export { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
export { PauseIcon } from '@phosphor-icons/react/dist/csr/Pause';
export { PlayIcon } from '@phosphor-icons/react/dist/csr/Play';
export { SidebarSimpleIcon } from '@phosphor-icons/react/dist/csr/SidebarSimple';
export { SpeakerHighIcon } from '@phosphor-icons/react/dist/csr/SpeakerHigh';
export { UserCircleIcon } from '@phosphor-icons/react/dist/csr/UserCircle';
export { UsersThreeIcon } from '@phosphor-icons/react/dist/csr/UsersThree';
export { WalletIcon } from '@phosphor-icons/react/dist/csr/Wallet';
export { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
export { XIcon } from '@phosphor-icons/react/dist/csr/X';
