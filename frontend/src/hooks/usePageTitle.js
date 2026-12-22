import { useEffect } from 'react';

const APP_NAME = 'Second Helpings';

// Names the browser tab after the screen, so tabs and history can be told
// apart. Pass null while the name isn't known yet to leave the title alone.
export function usePageTitle(title) {
  useEffect(() => {
    if (title === null || title === undefined) return;
    document.title = title ? `${title} – ${APP_NAME}` : APP_NAME;
  }, [title]);
  useEffect(() => () => { document.title = APP_NAME; }, []);
}
