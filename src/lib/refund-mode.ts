/**
 * Who sends an approved refund.
 * false: an admin refunds the payment in the Razorpay Dashboard, and Razorpay's webhooks update HUNGRY Z.
 * true: HUNGRY Z sends it through Razorpay's API as soon as an admin approves. This needs Razorpay to allow refunds
 * through the API for the live account (until then it answers 403 "Access is forbidden").
 */
export const AUTOMATIC_REFUNDS: boolean = false;
