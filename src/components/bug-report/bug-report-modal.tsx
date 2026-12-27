import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useActiveAccountField } from '../../hooks/use-active-account-field';
import { getRuntimeProviders } from '../../lib/media-hosting/providers';
import { getMediaHostingRuntime } from '../../lib/media-hosting/show-upload-controls';
import useBugReportDraftStore from '../../stores/use-bug-report-draft-store';
import ModalFrame from '../modal-frame';
import { getDetails, inbox, makeReport } from './report';
import { publishReport, spamOrigin, type Check, type Receipt } from './publish';
import { screenshotTypes, uploadScreenshots, validScreenshots } from './screenshots';
import styles from './bug-report-modal.module.css';

type Challenge = { check: Check; answer: (value: string) => void };
type State = { kind: 'edit'; error?: string } | { kind: 'sending' } | { kind: 'check'; challenge: Challenge } | { kind: 'done'; receipt: Receipt };

const CommunityCheck = ({ check, answer }: Challenge) => {
  const { t } = useTranslation();
  const [consent, setConsent] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (check.kind !== 'spam' || !consent) return;
    const receive = (event: MessageEvent) => {
      if (event.origin !== spamOrigin || !event.source || event.source !== frame.current?.contentWindow) return;
      const data = event.data;
      if (data?.type !== 'challengeAnswer' || data.sessionId !== check.session) return;
      if (Array.isArray(data.challengeAnswers) && data.challengeAnswers.length === 1 && data.challengeAnswers[0] === '') answer('');
    };
    frame.current?.focus();
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [answer, check, consent]);

  if (check.kind === 'text')
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          answer(String(new FormData(event.currentTarget).get('answer')));
        }}
      >
        <label>
          {check.question} <input name='answer' autoComplete='off' required maxLength={4096} />
        </label>{' '}
        <button type='submit'>{t('submit')}</button>
      </form>
    );
  if (!consent)
    return (
      <>
        <p>{t('bug_privacy')}</p>
        <button type='button' onClick={() => setConsent(true)}>
          {t('open_challenge')}
        </button>
      </>
    );
  // Only the pinned, cross-origin SpamBlocker endpoint is allowed here.
  // Its own origin is required for origin-checked challenge messages.
  return (
    <iframe ref={frame} title='Bitsocial SpamBlocker' src={check.url} sandbox='allow-scripts allow-same-origin allow-forms allow-popups' referrerPolicy='no-referrer' />
  );
};

const Screenshot = ({ file, remove }: { file: File; remove: () => void }) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div>
      <img ref={ref} alt={file.name} />
      <button type='button' onClick={remove} aria-label={t('remove') + ' ' + file.name}>
        {t('remove')}
      </button>
    </div>
  );
};

const BugReportModal = ({ onClose }: { onClose: () => void }) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const pkc = useActiveAccountField((account) => account?.pkc);
  const { message, setMessage, screenshots, addScreenshots, removeScreenshot, clearDraft } = useBugReportDraftStore();
  const files = screenshots.map((item) => item.file);
  const [state, setState] = useState<State>(() => ({ kind: 'edit', error: useBugReportDraftStore.getState().unconfirmed ? 'bug_unconfirmed' : undefined }));
  const [details] = useState(() => getDetails(pathname));
  const canAttach = getRuntimeProviders(getMediaHostingRuntime()).some((provider) => provider.id === 'forge');
  const fileInput = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // A removed thumbnail or a new phase can take the focused button away.
  // Keep Escape and Tab inside ModalFrame, including above Settings.
  useLayoutEffect(() => {
    if (document.activeElement === document.body) body.current?.closest('dialog')?.focus();
  }, [screenshots, state.kind]);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const close = () => {
    request.current?.abort();
    onClose();
  };

  const send = async () => {
    if (request.current || !pkc || !message.trim()) return;
    if (!makeReport(message, details)) {
      setState({ kind: 'edit', error: 'bug_invalid' });
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setState({ kind: 'sending' });
    useBugReportDraftStore.setState({ unconfirmed: false });
    let uploading = files.length > 0;
    let awaitingReceipt = false;
    const deliveryError = () => (awaitingReceipt ? 'bug_unconfirmed' : 'post_publish_failed');
    // Give each network phase its own deadline. Reading consent and
    // answering the community challenge should not consume that time.
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const startDeadline = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        controller.abort();
        setState({ kind: 'edit', error: deliveryError() });
        request.current = null;
      }, 210000);
    };
    // Once delivery starts, closing the dialog cannot retract the report.
    const onAbort = () => {
      clearTimeout(timeout);
      if (awaitingReceipt) useBugReportDraftStore.setState({ unconfirmed: true });
    };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const urls = await uploadScreenshots(files, signal);
      signal.throwIfAborted();
      const report = makeReport(message, details, urls);
      if (!report) throw new Error('upload');
      uploading = false;
      startDeadline();
      const receipt = await publishReport(
        pkc,
        report,
        signal,
        (check, answer) => {
          if (signal.aborted) return;
          clearTimeout(timeout);
          setState({
            kind: 'check',
            challenge: {
              check,
              answer(value) {
                if (signal.aborted) return;
                startDeadline();
                setState({ kind: 'sending' });
                answer(value);
              },
            },
          });
        },
        (waiting) => {
          awaitingReceipt = waiting;
        },
      );
      if (!signal.aborted) {
        clearDraft();
        setState({ kind: 'done', receipt });
      }
    } catch (error) {
      if (signal.aborted) return;
      const key = uploading ? 'upload_failed' : error instanceof Error && error.message === 'declined' ? 'bug_declined' : deliveryError();
      useBugReportDraftStore.setState({ unconfirmed: key === 'bug_unconfirmed' });
      setState({ kind: 'edit', error: key });
    } finally {
      signal.removeEventListener('abort', onAbort);
      clearTimeout(timeout);
      controller.abort();
      if (request.current === controller) request.current = null;
    }
  };

  return (
    <ModalFrame
      title={t('report_a_bug')}
      titleId='bug-report-title'
      closeLabel={t('close')}
      onClose={close}
      backdropClassName={styles.backdrop}
      closeOnBackdropClick={false}
    >
      <div ref={body} className={styles.body}>
        {state.kind === 'edit' ? (
          <form
            aria-labelledby='bug-report-title'
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <textarea
              name='description'
              rows={6}
              required
              maxLength={3000}
              aria-label={t('bug_description')}
              placeholder={t('bug_description')}
              value={message}
              onChange={(event) => {
                setMessage(event.target.value);
                if (state.error) setState({ kind: 'edit' });
              }}
            />
            <p>{t('bug_public')}</p>
            {canAttach ? (
              <>
                <input
                  ref={fileInput}
                  hidden
                  type='file'
                  accept={screenshotTypes.join(',')}
                  multiple
                  onChange={(event) => {
                    const added = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = '';
                    if (!validScreenshots([...files, ...added])) return setState({ kind: 'edit', error: 'bug_attachments' });
                    setState({ kind: 'edit' });
                    addScreenshots(added);
                  }}
                />
                <div>
                  <button type='button' disabled={files.length >= 4} onClick={() => fileInput.current?.click()}>
                    {t('bug_attach')}
                  </button>{' '}
                  ({t('optional')})
                </div>
              </>
            ) : (
              <p>{t('media_hosting_unavailable_on_site')}</p>
            )}
            {files.length > 0 && (
              <>
                <div className={styles.images}>
                  {screenshots.map(({ file, id }) => (
                    <Screenshot key={id} file={file} remove={() => removeScreenshot(id)} />
                  ))}
                </div>
                <p>{t('bug_attachments')}</p>
              </>
            )}
            <details>
              <summary>{t('bug_details')}</summary>
              <dl dir='ltr'>
                {Object.entries(details).map(([name, value]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </details>
            {state.error && (
              <p role='alert'>
                {t(state.error)}{' '}
                {state.error === 'bug_unconfirmed' && (
                  <Link to={'/' + inbox} onClick={close}>
                    Bitsocial Bug Reports
                  </Link>
                )}
              </p>
            )}
            <div className={styles.footer}>
              <span>
                <Trans i18nKey='bug_discuss' components={{ 1: <Link to='/q' onClick={close} /> }} />
              </span>
              <div className={styles.actions}>
                <button type='button' onClick={close}>
                  {t('bug_cancel')}
                </button>
                <button type='submit' disabled={!pkc || !message.trim()}>
                  {t('bug_send')}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <>
            {state.kind === 'sending' && <p role='status'>{t('bug_sending')}</p>}
            {state.kind === 'check' && <CommunityCheck {...state.challenge} />}
            {state.kind === 'done' && (
              <p role='status'>
                {state.receipt.status === 'pending' ? (
                  t('bug_pending')
                ) : (
                  <Link to={'/' + inbox + '/thread/' + state.receipt.cid} onClick={close}>
                    {t('bug_sent')}
                  </Link>
                )}
              </p>
            )}
            <div className={styles.actions}>
              <button type='button' onClick={close}>
                {t(state.kind === 'done' ? 'close' : 'bug_cancel')}
              </button>
            </div>
          </>
        )}
      </div>
    </ModalFrame>
  );
};

export default BugReportModal;
