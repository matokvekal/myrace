import { useSyncExternalStore } from 'react';

const KEY = 'commissaire.jokerEnabled';

const listeners = new Set<() => void>();
const read = () => localStorage.getItem(KEY) === 'true';
const write = (v: boolean) => {
  localStorage.setItem(KEY, String(v));
  listeners.forEach((l) => l());
};
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/**
 * Side-menu opt-in for the "Joker" button on the live wave screen — lets a
 * commissaire stamp a tap's time+arrival slot before they've identified the
 * rider, then resolve it to a bib afterward. Off by default so it can't
 * change behavior for anyone who hasn't turned it on.
 * One shared value: switching it in the LIVE menu shows the button at once.
 */
export function useJokerMode() {
  const jokerEnabled = useSyncExternalStore(subscribe, read);
  const setJokerEnabled = (v: boolean) => write(v);
  const toggleJokerEnabled = () => write(!read());

  return { jokerEnabled, setJokerEnabled, toggleJokerEnabled };
}
