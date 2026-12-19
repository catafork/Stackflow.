import { useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Clock,
  Copy,
  Download,
  Loader2,
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import QRCode from 'qrcode';
import { usePreferences } from '../../context/PreferencesContext';
import {
  fetchShareCredentialsForList,
  generateShareCredentialsForList,
  revokeShareCredentialsForList,
} from '../../services/pharmacistListService';
import { SHARE_EXPIRY_OPTIONS } from '../../utils/pharmacistListValidation';
import { AlertBanner } from '../common/AlertBanner';
import { Modal } from '../common/Modal';

function formatCodeSpaced(code = '') {
  const digits = String(code || '').replace(/\D/g, '');
  if (digits.length === 6) {
    return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  }
  return digits;
}

function formatExpiryDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ShareCodeModal({
  open,
  list,
  initialShare = null,
  onClose,
  onShareChanged,
}) {
  const { t } = usePreferences();
  const [share, setShare] = useState(initialShare);
  const [shareStatus, setShareStatus] = useState(initialShare?.status || list?.shareStatus || 'unshared');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [expiryHours, setExpiryHours] = useState(168);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open || !list?.listId) return;
    setError('');
    setNotice('');
    setCopiedCode(false);
    setCopiedLink(false);

    if (initialShare?.code && initialShare?.qrUrl) {
      setShare(initialShare);
      setShareStatus('active');
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetchShareCredentialsForList(list.listId)
      .then((res) => {
        if (cancelled) return;
        setShare(res.share || null);
        setShareStatus(res.shareStatus || res.share?.status || 'unshared');
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Could not load sharing details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, list?.listId, initialShare]);

  // Render crisp QR code image whenever share.qrUrl changes
  useEffect(() => {
    if (!share?.qrUrl || shareStatus !== 'active') {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(share.qrUrl, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [share?.qrUrl, shareStatus]);

  const handleCopyCode = async () => {
    if (!share?.code) return;
    try {
      await navigator.clipboard.writeText(share.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setError('Could not copy automatically. Please highlight and copy the 6-digit code.');
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `medi-reminder-list-${share?.code || 'qr'}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleShareLink = async () => {
    if (!share?.qrUrl) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: list?.title || 'Medi Reminder Medicine List',
          text: `Import your Medi Reminder medicine list using 6-digit code ${share.code} or open this secure link:`,
          url: share.qrUrl,
        });
        return;
      } catch {
        // Fall back to clipboard copy if user dismissed share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(share.qrUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setError('Could not copy share link.');
    }
  };

  const handleGenerate = async () => {
    if (!list?.listId) return;
    setBusyAction('generate');
    setError('');
    setNotice('');
    try {
      const res = await generateShareCredentialsForList(list.listId, { expiryHours });
      setShare(res.share);
      setShareStatus('active');
      setNotice(t('pharmacist.codeGeneratedNotice'));
      onShareChanged?.();
    } catch (err) {
      setError(err.message || 'Could not generate sharing credentials.');
    } finally {
      setBusyAction('');
    }
  };

  const handleRevoke = async () => {
    if (!list?.listId) return;
    setBusyAction('revoke');
    setError('');
    setNotice('');
    try {
      await revokeShareCredentialsForList(list.listId);
      setShare((prev) => (prev ? { ...prev, status: 'revoked' } : null));
      setShareStatus('revoked');
      setQrDataUrl('');
      setNotice(t('pharmacist.codeRevokedNotice'));
      onShareChanged?.();
    } catch (err) {
      setError(err.message || 'Could not revoke sharing credentials.');
    } finally {
      setBusyAction('');
    }
  };

  const isActive = shareStatus === 'active' && Boolean(share?.code);

  return (
    <Modal
      open={open}
      title={t('pharmacist.shareModalTitle', { title: list?.title || '' })}
      onClose={onClose}
    >
      <div className="form-stack">
        {error && <AlertBanner type="danger">{error}</AlertBanner>}
        {notice && <AlertBanner type="success">{notice}</AlertBanner>}

        {loading ? (
          <div className="location-modal-loading" style={{ padding: '2rem 0' }}>
            <Loader2 size={26} className="spin" />
            <span>{t('common.loading')}</span>
          </div>
        ) : isActive ? (
          <>
            <div className="share-qr-hero">
              <div className="share-qr-frame">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR code for ${list?.title || 'medicine list'}`}
                    className="share-qr-img"
                  />
                ) : (
                  <div className="share-qr-placeholder">
                    <QrCode size={48} />
                  </div>
                )}
              </div>

              <div className="share-code-display-block">
                <span className="text-xs text-muted" style={{ fontWeight: 700, letterSpacing: '0.04em' }}>
                  {t('pharmacist.sixDigitCodeLabel')}
                </span>
                <div className="share-six-digit-code" data-testid="generated-six-digit-code">
                  {formatCodeSpaced(share.code)}
                </div>
                <div className="share-expiry-line">
                  <Clock size={14} />
                  <span>
                    {t('pharmacist.expiresOn')}: <strong>{formatExpiryDate(share.expiresAt)}</strong>
                  </span>
                </div>

                <div className="share-action-buttons">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleCopyCode}
                  >
                    {copiedCode ? <Check size={15} /> : <Copy size={15} />}
                    <span>{copiedCode ? t('emergency.copied') : t('pharmacist.copyCode')}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleDownloadQr}
                    disabled={!qrDataUrl}
                  >
                    <Download size={15} />
                    <span>{t('pharmacist.downloadQr')}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleShareLink}
                  >
                    {copiedLink ? <Check size={15} /> : <Share2 size={15} />}
                    <span>{copiedLink ? t('pharmacist.linkCopied') : t('pharmacist.shareLink')}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="share-security-note">
              <ShieldCheck size={16} />
              <span>{t('pharmacist.sharePrivacyHint')}</span>
            </div>

            <div className="share-controls-footer">
              <div className="flex-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                <select
                  className="select"
                  style={{ width: 'auto', minWidth: '150px' }}
                  aria-label={t('pharmacist.expiryLabel')}
                  value={expiryHours}
                  onChange={(e) => setExpiryHours(Number(e.target.value))}
                  disabled={Boolean(busyAction)}
                >
                  {SHARE_EXPIRY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleGenerate}
                  disabled={Boolean(busyAction)}
                >
                  <RefreshCw size={15} />
                  <span>
                    {busyAction === 'generate'
                      ? t('pharmacist.generating')
                      : t('pharmacist.regenerate')}
                  </span>
                </button>
              </div>

              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                onClick={handleRevoke}
                disabled={Boolean(busyAction)}
              >
                <Ban size={15} />
                <span>
                  {busyAction === 'revoke' ? t('common.saving') : t('pharmacist.revokeAccess')}
                </span>
              </button>
            </div>
          </>
        ) : (
          <div className="share-inactive-box">
            <QrCode size={36} color="var(--text-muted)" />
            <h3 style={{ margin: '0.25rem 0' }}>
              {shareStatus === 'revoked'
                ? t('pharmacist.statusRevoked')
                : shareStatus === 'expired'
                  ? t('pharmacist.statusExpired')
                  : t('pharmacist.statusUnshared')}
            </h3>
            <p className="text-muted text-sm" style={{ margin: '0 0 1rem' }}>
              {t('pharmacist.generateFreshHint')}
            </p>

            <div className="flex-row" style={{ justifyContent: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <select
                className="select"
                style={{ width: 'auto', minWidth: '165px' }}
                aria-label={t('pharmacist.expiryLabel')}
                value={expiryHours}
                onChange={(e) => setExpiryHours(Number(e.target.value))}
              >
                {SHARE_EXPIRY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="btn btn-primary"
                onClick={handleGenerate}
                disabled={busyAction === 'generate'}
              >
                <QrCode size={16} />
                <span>
                  {busyAction === 'generate'
                    ? t('pharmacist.generating')
                    : t('pharmacist.generateCodeBtn')}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
