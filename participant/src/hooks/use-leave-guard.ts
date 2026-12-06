import { useEffect } from 'react';
import { useBlocker } from 'react-router';

const LEAVE_MESSAGE = 'You have a save in progress. Leave anyway?';

/**
 * Blocks in-app navigation and warns on refresh or tab close while `when` is true.
 * The caller decides what a blocked Back navigation does. Refresh and close only show the browser prompt.
 */
export function useLeaveGuard(when: boolean) {
  const blocker = useBlocker(when);

  useEffect(() => {
    if (!when) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = LEAVE_MESSAGE;
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [when]);

  return blocker;
}
