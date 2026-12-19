import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';

const ICON_MAP = {
  success: CheckCircle2,
  warning: TriangleAlert,
  danger: AlertCircle,
  info: Info,
};

export function AlertBanner({ type = 'info', children }) {
  if (!children) return null;
  const Icon = ICON_MAP[type] || Info;

  return (
    <div className={`alert alert-${type}`} role={type === 'danger' ? 'alert' : 'status'}>
      <Icon size={19} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
      <div style={{ flex: 1 }}>{children}</div>
    </div>
  );
}
