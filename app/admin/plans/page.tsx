import { AdminPlansLazy } from '@/components/admin/AdminPlansLazy';

// perf10: the plan-preview body moved verbatim to AdminPlansClient
// behind this tiny lazy wrapper (192 kB First Load at 61a4194);
// SSR stays on, the owner gate is unchanged, and no page metadata
// is added, exactly as before.
export default function AdminPlansPreviewPage() {
  return <AdminPlansLazy />;
}
