import { createContext, useContext, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type BugReportModal from './bug-report-modal';

const OpenReport = createContext<(() => void) | undefined>(undefined);

// Desktop and mobile footers replace each other on resize. Keep the form and
// any pending challenge mounted independently of the button that opened them.
export const BugReportProvider = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  const [Modal, setModal] = useState<typeof BugReportModal>();
  const open = async () => {
    try {
      const { default: Report } = await import('./bug-report-modal');
      setModal(() => Report);
    } catch {
      window.alert(t('report_bug_load_error'));
    }
  };
  return (
    <OpenReport.Provider value={open}>
      {children}
      {Modal && <Modal onClose={() => setModal(undefined)} />}
    </OpenReport.Provider>
  );
};

const BugReportButton = ({ className }: { className?: string }) => {
  const { t } = useTranslation();
  const open = useContext(OpenReport);
  return (
    <button type='button' className={className} aria-haspopup='dialog' onClick={open}>
      {t('report_a_bug')}
    </button>
  );
};

export default BugReportButton;
