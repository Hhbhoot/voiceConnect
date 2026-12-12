// Text for an error of a request, to show to the user
export const describeError = (error: unknown): string => {
  // fetch() throws this when there is no answer from the server
  if (error instanceof TypeError) {
    return "Could not reach the server. Check your connection and try again.";
  }
  return error instanceof Error && error.message
    ? error.message
    : "Something went wrong. Please try again.";
};
