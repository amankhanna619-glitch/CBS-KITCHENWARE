/**
 * CBS KITCHENWARE — Netlify Serverless Function: razorpay-webhook.js
 * Endpoint: POST /.netlify/functions/razorpay-webhook
 *
 * Set this URL in Razorpay Dashboard -> Webhooks -> Add New Webhook:
 *   https://your-site.netlify.app/.netlify/functions/razorpay-webhook
 * Events to enable: payment.captured, order.paid
 * Add RAZORPAY_WEBHOOK_SECRET in Netlify Environment Variables.
 */

const crypto = require("crypto");

exports.handler = async function (event) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
  if (!webhookSecret) {
    console.error("RAZORPAY_WEBHOOK_SECRET is not set.");
    return { statusCode: 500, body: "Webhook secret not configured" };
  }

  const receivedSig =
    event.headers["x-razorpay-signature"] ||
    event.headers["X-Razorpay-Signature"] ||
    "";

  const rawBody = event.body || "";
  const expectedSig = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  const sigBuf = Buffer.from(receivedSig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    console.warn("Invalid Razorpay webhook signature rejected.");
    return { statusCode: 400, body: "Invalid signature" };
  }

  try {
    const payload = JSON.parse(rawBody);
    const eventType = payload.event;
    if (eventType === "payment.captured" || eventType === "order.paid") {
      const payment = payload.payload?.payment?.entity || {};
      console.log(
        JSON.stringify({
          event: eventType,
          paymentId: payment.id,
          orderId: payment.order_id,
          amountINR: (Number(payment.amount) || 0) / 100,
          method: payment.method,
          notes: payment.notes || {},
          capturedAt: new Date().toISOString()
        })
      );
    }
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ received: true })
    };
  } catch (err) {
    console.error("Webhook parse error:", err);
    return { statusCode: 400, body: "Invalid JSON" };
  }
};
