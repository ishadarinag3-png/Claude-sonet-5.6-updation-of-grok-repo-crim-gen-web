import type { MetadataRoute } from 'next';
import { buildRobots } from '@/lib/seo';

/** Disallow-all until owner-approved indexing (lib/seo.ts). Not access control. */
export default function robots(): MetadataRoute.Robots {
  return buildRobots(process.env);
}
