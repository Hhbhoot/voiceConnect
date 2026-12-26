import { Share } from "lucide-react";

// For iPhone and iPad, where only the browser's own menu can install the app
const InstallInstructions = () => (
  <>
    Tap Share <Share className="inline h-4 w-4 align-text-bottom" aria-hidden />{" "}
    in your browser, then Add to Home Screen. If you don't see Share, open the
    browser's ••• menu first.
  </>
);

export default InstallInstructions;
