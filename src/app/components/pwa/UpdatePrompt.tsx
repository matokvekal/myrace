import { Loader2, RefreshCw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import useCategoryStore from '@/stores/categoryStore';
import { useServiceWorkerUpdate } from './useServiceWorkerUpdate';
import styles from './installPrompt.module.css';

/**
 * Non-blocking banner for a new app version. The user updates when it is safe; while a race is being
 * judged or a camera screen is open, the button waits.
 */
export function UpdatePrompt() {
  const { t } = useTranslation();
  const { state, applyUpdate, dismiss } = useServiceWorkerUpdate();
  const { pathname } = useLocation();
  const waveRunning = useCategoryStore((s) => s.categories.some((c) => c.status === 'running' && pathname.startsWith(`/race/${c.raceUuid}`)));
  const busy = waveRunning || /^\/race\/[^/]+\/(heat\/|vision)/.test(pathname);

  if (state === 'idle') return null;

  const title =
    state === 'failed' ? t('update.failed', 'Update failed')
    : state === 'reload' ? t('update.reloadTitle', 'Updated in another tab')
    : t('update.title', 'New version available');
  const sub = busy ? t('update.busy', 'Finish the race or camera session first.')
    : state === 'failed' ? t('update.failedSub', 'Check the connection and try again. Your data is safe.')
    : state === 'updating' ? t('update.updatingSub', 'Keep the app open.')
    : t('update.sub', 'Update to get the latest fixes.');
  const action =
    state === 'updating' ? t('update.updating', 'Updating…')
    : state === 'failed' ? t('update.retry', 'Retry')
    : state === 'reload' ? t('update.reload', 'Reload')
    : t('update.now', 'Update now');

  return (
    <div className={styles.banner} role="dialog" aria-label="Update available">
      <div className={styles.text} role="status">
        <div className={styles.title}>{title}</div>
        <div className={styles.sub}>{sub}</div>
      </div>

      <button className={styles.installBtn} onClick={() => void applyUpdate()} disabled={busy || state === 'updating'}>
        {state === 'updating'
          ? <Loader2 size={16} aria-hidden="true" className={styles.spin} />
          : <RefreshCw size={16} aria-hidden="true" />}
        {action}
      </button>

      {state !== 'updating' && (
        <button className={styles.dismissBtn} onClick={dismiss} aria-label={t('update.later', 'Later')}>
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
