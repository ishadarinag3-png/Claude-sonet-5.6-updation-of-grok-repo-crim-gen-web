'use client';

import { useState } from 'react';

export function useLazy<T>(loader: () => Promise<T>) {
  const [value, setValue] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () => {
    if (value) return;
    setFailed(false);
    loader().then(setValue, () => setFailed(true));
  };

  return { value, failed, load };
}
