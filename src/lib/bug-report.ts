import i18next from 'i18next';
import { currentAppVersion as version } from './app-version';

// Enable only on builds that ship the first-party reporter alongside the app.
export const bugReportingEnabled = import.meta.env.VITE_BUG_REPORTS === '1';

let loading = false;
export async function openBugReport() {
  if (!bugReportingEnabled || loading) return;
  loading = true;
  try {
    const script = new URL(import.meta.env.BASE_URL + 'bug-report.js', document.baseURI);
    if (script.origin !== window.location.origin) throw new Error();
    const reporter = await import(/* @vite-ignore */ script.href);
    reporter.openReport({ client: '5chan', version, build: import.meta.env.VITE_COMMIT_REF });
  } catch {
    window.alert(i18next.t('report_bug_load_error'));
  } finally {
    loading = false;
  }
}
