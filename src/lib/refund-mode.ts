/**
 * Who sends a refund after an admin has approved it. No refund is ever sent without that approval.
 * true: HUNGRY Z sends it through Razorpay's API at once. If Razorpay does not allow this account to refund through the API
 * (it answers 403), the refund stays approved and the admin makes it in the Razorpay Dashboard, as with false.
 * false: an admin always refunds the payment in the Razorpay Dashboard, and Razorpay's webhooks update HUNGRY Z.
 */
export const AUTOMATIC_REFUNDS: boolean = true;

/** Saved on an approved refund that Razorpay did not let us send. */
export const BY_HAND = "Razorpay does not allow refunds from HUNGRY Z for this account yet. Refund this payment in the Razorpay Dashboard.";
