import type { MetadataRoute } from 'next';
import { buildSitemapEntries } from '@/lib/seo';

/** Empty until owner-approved indexing + per-route approval (lib/seo.ts). */
export default function sitemap(): MetadataRoute.Sitemap {
  return buildSitemapEntries(process.env);
}
