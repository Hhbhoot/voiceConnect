// Last in line: requests that Express or a route could not handle
export const handleErrors = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status ?? error.statusCode;
  // The request itself was wrong, such as broken JSON
  if (status >= 400 && status < 500) {
    return res.status(status).json({ error: "Invalid request" });
  }
  console.error("Request error:", error);
  res.status(500).json({ error: "Something went wrong" });
};
