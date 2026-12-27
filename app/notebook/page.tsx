import { NotebookLazy } from '@/components/notebook/NotebookLazy';

// perf13: the notebook body moved verbatim to NotebookClient behind
// this tiny lazy wrapper (208 kB First Load at c8b1e0b); SSR stays
// on and no page metadata is added, exactly as before.
export default function NotebookPage() {
  return <NotebookLazy />;
}
