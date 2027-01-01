import type { Metadata } from 'next';
import { Fraunces, IBM_Plex_Mono, Public_Sans } from 'next/font/google';
import './globals.css';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-fraunces',
  display: 'swap',
});

const publicSans = Public_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-public-sans',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

let metadataBaseUrl = 'http://localhost:3000';
try {
  const rawUrl = process.env.NEXT_PUBLIC_APP_URL ?? process.env.APP_URL;
  if (rawUrl && rawUrl.startsWith('http')) {
    metadataBaseUrl = rawUrl;
  }
} catch {
  // fallback to localhost
}

export const metadata: Metadata = {
  metadataBase: new URL(metadataBaseUrl),
  title: {
    default: 'NEWSLEE — Real-Time Breaking News Wire',
    template: '%s · NEWSLEE',
  },
  description:
    'Live multi-source breaking news aggregation with ephemeral 30-minute caching, hardened ingestion, public API, and signed webhook delivery.',
  openGraph: {
    title: 'NEWSLEE — Real-Time Breaking News Wire',
    description:
      'Live multi-source breaking news aggregation with ephemeral 30-minute caching, hardened ingestion, public API, and signed webhook delivery.',
    type: 'website',
    siteName: 'NEWSLEE',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'NEWSLEE — Real-Time Breaking News Wire',
    description:
      'Live multi-source breaking news aggregation with ephemeral 30-minute caching, hardened ingestion, public API, and signed webhook delivery.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${fraunces.variable} ${publicSans.variable} ${ibmPlexMono.variable}`}
    >
      <body
        className="min-h-screen bg-[#fbf9f5] font-sans text-[#1c1917] antialiased selection:bg-[#1e3a8a]/15 selection:text-[#1c1917]"
        suppressHydrationWarning
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-[#1c1917] focus:px-4 focus:py-2 focus:text-sm focus:text-[#fbf9f5]"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
