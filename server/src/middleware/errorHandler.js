export function errorHandler(err, _req, res, _next) {
  const status = err.statusCode || 500;
  const payload = {
    error: err.message || 'An unexpected server error occurred.',
    code: err.code || 'INTERNAL_SERVER_ERROR',
  };

  if (process.env.NODE_ENV === 'development' && err.stack) {
    payload.stack = err.stack;
  }

  res.status(status).json(payload);
}

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: `Route ${req.method} ${req.originalUrl} was not found.`,
    code: 'ROUTE_NOT_FOUND',
  });
}
