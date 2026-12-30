import { useEffect, useMemo } from 'react';
import type { Snapshot } from './types';
import { exportFiles, exportSignature } from './statistics';
import { withSubjects } from './subjects';

/** Keeps the auto-export folder current: it is rewritten shortly after anything in the files changes. */
export function useAutoExport(state: Snapshot | null) {
  const data = useMemo(() => state && withSubjects(state), [state]),
    dir = data?.settings.autoExportDir || '';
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
