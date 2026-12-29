// Loaded into the server under test: makes it fail when a test asks for it
process.on("SIGUSR2", () => {
  const error = new Error("E11000 alice@example.com wrote: hello");
  error.code = 11000;
  console.error("Login error:", error);
  console.error("Mail to bob@example.com failed:", "private text");
});
process.on("SIGHUP", () => {
  Promise.reject(new Error("crash with alice@example.com"));
});
