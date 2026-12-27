import { SettingsLazy } from '@/components/settings/SettingsLazy';

// perf10: the settings body moved verbatim to SettingsClient behind
// this tiny lazy wrapper (198 kB First Load at 61a4194); SSR stays
// on and no page metadata is added, exactly as before.
export default function SettingsPage() {
  return <SettingsLazy />;
}
