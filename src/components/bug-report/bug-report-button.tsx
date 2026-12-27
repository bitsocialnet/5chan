import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type BugReportModal from './bug-report-modal';

const BugReportButton = ({ className }: { className?: string }) => {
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
    <>
      <button type='button' className={className} aria-haspopup='dialog' onClick={open}>
        {t('report_a_bug')}
      </button>
      {Modal && <Modal onClose={() => setModal(undefined)} />}
    </>
  );
};

export default BugReportButton;
