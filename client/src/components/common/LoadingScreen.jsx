export function LoadingScreen({ message = 'Checking your secure Medi Reminder session...' }) {
  return (
    <div className="page-center" role="status" aria-live="polite">
      <div className="card" style={{ maxWidth: 380, textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
          <div className="spinner" style={{ width: 38, height: 38 }} />
        </div>
        <h2 style={{ margin: '0 0 0.4rem', fontSize: '1.15rem' }}>Please wait</h2>
        <p className="text-muted" style={{ margin: 0 }}>{message}</p>
      </div>
    </div>
  );
}
