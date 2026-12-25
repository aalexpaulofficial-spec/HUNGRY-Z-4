import nodemailer from "nodemailer";

const host = (process.env.SMTP_HOST ?? "").trim().toLowerCase();
const user = (process.env.SMTP_USER ?? "").trim();
const pass = (process.env.SMTP_PASS ?? "").trim();
const from = (process.env.SMTP_FROM ?? "").trim();

if (host !== "smtp.resend.com" || user !== "resend" || !pass || !from.toLowerCase().includes("no-reply@hungryz.in")) {
  console.error("Resend SMTP settings are missing or invalid. Check .env.local; the API key is never printed.");
  process.exit(1);
}

const recipient = (process.argv[2] ?? "").trim().toLowerCase();
if (!recipient.includes("@")) {
  console.error("Give the address that should receive the test email: node scripts/resend-smtp-test.mjs you@example.com");
  process.exit(1);
}
const redact = (value) => {
  let message = String(value ?? "");
  for (const secret of [pass, user].filter(Boolean)) message = message.replaceAll(secret, "[REDACTED]");
  return message.replace(/re_[A-Za-z0-9_-]+/g, "[REDACTED]");
};

function showError(label, error) {
  console.error(`${label} failed: ${JSON.stringify({
    message: redact(error?.message),
    code: error?.code,
    syscall: error?.syscall,
    address: error?.address,
    port: error?.port,
    command: redact(error?.command),
    responseCode: error?.responseCode,
    response: redact(error?.response),
  })}`);
}

async function verifyPort(port) {
  const secure = port === 465;
  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: port === 587,
    auth: { user, pass },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 20000,
  });
  try {
    await transport.verify();
    console.log(`Port ${port} (${secure ? "implicit TLS" : "STARTTLS required"}) connectivity/authentication: successful.`);
    return true;
  } catch (error) {
    showError(`Port ${port} (${secure ? "implicit TLS" : "STARTTLS"})`, error);
    return false;
  } finally {
    transport.close();
  }
}

try {
  const smtp465 = await verifyPort(465);
  const smtp587 = await verifyPort(587);
  if (process.argv.includes("--verify-only")) {
    if (!smtp465 || !smtp587) process.exitCode = 1;
  } else if (!smtp465 && !smtp587) {
    console.error("Neither Resend SMTP port could authenticate; no test email was sent.");
    process.exitCode = 1;
  } else {
    const requestedPort = process.argv.includes("--port=587") ? 587 : process.argv.includes("--port=465") ? 465 : undefined;
    if ((requestedPort === 465 && !smtp465) || (requestedPort === 587 && !smtp587)) {
      console.error(`Requested SMTP port ${requestedPort} did not authenticate; no test email was sent.`);
      process.exitCode = 1;
    } else {
      const port = requestedPort ?? (smtp465 ? 465 : 587);
      const secure = port === 465;
      const transport = nodemailer.createTransport({
        host,
        port,
        secure,
        requireTLS: port === 587,
        auth: { user, pass },
        connectionTimeout: 12000,
        greetingTimeout: 12000,
        socketTimeout: 20000,
      });
      console.log(`Sending one test over port ${port} (${secure ? "implicit TLS" : "STARTTLS"}).`);
      try {
        const result = await transport.sendMail({
          from,
          to: recipient,
          subject: "HUNGRY Z Resend SMTP test",
          text: "This is a test email to confirm HUNGRY Z email delivery through Resend.",
        });
        const accepted = result.accepted.some((address) => String(address).toLowerCase() === recipient);
        console.log(accepted ? `Resend accepted the test email for ${recipient}. Check the Resend dashboard and inbox.` : "Resend did not accept the test recipient.");
        if (!accepted) process.exitCode = 1;
      } finally {
        transport.close();
      }
    }
  }
} catch (error) {
  showError("Test email send", error);
  process.exitCode = 1;
}
