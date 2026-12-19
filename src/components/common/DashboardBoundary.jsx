import { Component, Suspense, lazy } from 'react';
import { AlertTriangle, Blocks, RefreshCw } from 'lucide-react';
import LoadingScreen from './LoadingScreen';
import '../../styles/loading.css';

// Discover teammate dashboard modules dynamically when merged, without creating
// placeholder files at those paths that could cause Git add/add conflicts.
const dashboardModules = import.meta.glob('../../pages/*Dashboard.jsx');
const lazyDashboards = Object.fromEntries(
  Object.entries(dashboardModules).map(([path, loader]) => [path, lazy(loader)])
);

class DashboardErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred while rendering this dashboard.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="shared-state-page" role="alert">
          <div className="shared-state-card">
            <div className="shared-state-icon" aria-hidden="true">
              <AlertTriangle size={28} />
            </div>
            <h1 className="shared-state-title">Dashboard Error</h1>
            <p className="shared-state-message">{this.state.errorMessage}</p>
            <div className="shared-state-actions">
              <button
                type="button"
                className="shared-btn-primary"
                onClick={() => window.location.reload()}
              >
                <RefreshCw size={16} aria-hidden="true" />
                <span>Reload Page</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

function DashboardUnavailable({ label }) {
  return (
    <div className="shared-state-page">
      <div className="shared-state-card">
        <div className="shared-state-icon shared-state-icon-info" aria-hidden="true">
          <Blocks size={28} />
        </div>
        <h1 className="shared-state-title">{label}</h1>
        <p className="shared-state-message">
          This dashboard module is currently being integrated from another team branch.
          Once merged, it will appear here automatically.
        </p>
      </div>
    </div>
  );
}

export default function DashboardBoundary({ modulePath, fallbackLabel }) {
  const LazyDashboard = lazyDashboards[modulePath] || null;

  if (!LazyDashboard) {
    return <DashboardUnavailable label={fallbackLabel} />;
  }

  return (
    <DashboardErrorBoundary>
      <Suspense fallback={<LoadingScreen message={`Loading ${fallbackLabel}...`} />}>
        <LazyDashboard />
      </Suspense>
    </DashboardErrorBoundary>
  );
}
