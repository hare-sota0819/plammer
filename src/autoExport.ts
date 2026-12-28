import { useEffect, useMemo } from 'react';
import type { Snapshot } from './types';
import { exportFiles, exportSignature } from './statistics';

/** Keeps the auto-export folder current: it is rewritten shortly after anything in the files changes. */
export function useAutoExport(data: Snapshot | null) {
  const dir = data?.settings.autoExportDir || '';
  // Worked out once for each snapshot, not each time the clock on screen moves.
  const signature = useMemo(
    () => (data && dir ? `${dir}|${exportSignature(data, data.settings)}` : ''),
    [data, dir],
  );
  useEffect(() => {
    if (!data || !signature) return;
    const timeout = setTimeout(() => {
      void window.focusdesk
        .command('export:auto', { files: exportFiles(data, data.settings, Date.now()) })
        .catch(() => {});
    }, 2000);
    return () => clearTimeout(timeout);
  }, [signature]);
}
