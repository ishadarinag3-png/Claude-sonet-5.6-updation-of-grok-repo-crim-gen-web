import { AdminLazy } from '@/components/admin/AdminLazy';

// perf13: the owner-admin body moved verbatim to AdminClient behind
// this tiny lazy wrapper (414 kB First Load at c8b1e0b); SSR stays
// on and no page metadata is added, exactly as before.
export default function OwnerAdminPage() {
  return <AdminLazy />;
}
