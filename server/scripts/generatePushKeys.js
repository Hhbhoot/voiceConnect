// Prints new keys for push notifications. Run once: npm run push:keys
import { generateVAPIDKeys } from "web-push";

const { publicKey, privateKey } = generateVAPIDKeys();

console.log(`Add these to your server's environment variables.
Keep the private key secret, and keep both: after changing them, people only
get notifications again once they have reopened the app.

VAPID_PUBLIC_KEY=${publicKey}
VAPID_PRIVATE_KEY=${privateKey}
VAPID_SUBJECT=mailto:your-email@example.com`);
