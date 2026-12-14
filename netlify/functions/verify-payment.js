/**
 * CBS KITCHENWARE — Netlify Serverless Function: verify-payment.js
 * Endpoint: POST /.netlify/functions/verify-payment
 *
 * Security:
 * 1. Verifies Razorpay HMAC-SHA256 signature using RAZORPAY_KEY_SECRET + timingSafeEqual.
 * 2. Double-checks payment status directly from Razorpay's API so fake/tampered requests
 *    can NEVER unlock the "Send Paid Order" button.
 */

const crypto = require("crypto");

function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    },
    body: JSON.stringify(body)
  };
}

exports.handler = async function (event) {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, body: "" };
  }
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { verified: false, error: "Method Not Allowed. Use POST." });
  }

  const keyId = (process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();

  if (!keyId || !keySecret) {
    return jsonResponse(500, {
      verified: false,
      error: "Razorpay keys are not configured in Netlify Environment Variables."
    });
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch (e) {
    return jsonResponse(400, { verified: false, error: "Invalid JSON payload." });
  }

  const orderId = String(body.razorpay_order_id || "").trim();
  const paymentId = String(body.razorpay_payment_id || "").trim();
  const signature = String(body.razorpay_signature || "").trim();

  if (!orderId || !paymentId || !signature) {
    return jsonResponse(400, { verified: false, error: "Missing Razorpay payment credentials." });
  }

  // Step 1: Cryptographic HMAC-SHA256 Signature Verification
  const expectedSig = crypto
    .createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  const sigBuf = Buffer.from(signature, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return jsonResponse(400, { verified: false, error: "Invalid Razorpay payment signature." });
  }

  // Step 2: Live Verification Against Razorpay Payments API
  const authHeader = "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  try {
    const payRes = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      {
        method: "GET",
        headers: { Authorization: authHeader }
      }
    );

    const payment = await payRes.json().catch(() => ({}));
    if (!payRes.ok || !payment.id) {
      return jsonResponse(502, {
        verified: false,
        error: payment?.error?.description || "Could not verify payment status with Razorpay."
      });
    }

    if (payment.order_id !== orderId) {
      return jsonResponse(400, {
        verified: false,
        error: "Payment does not match the created Razorpay Order ID."
      });
    }

    const validStatuses = ["captured", "authorized"];
    if (!validStatuses.includes(payment.status)) {
      return jsonResponse(400, {
        verified: false,
        error: `Payment not completed (status: ${payment.status || "unknown"}).`
      });
    }

    return jsonResponse(200, {
      verified: true,
      paymentId: payment.id,
      orderId: payment.order_id,
      status: payment.status,
      method: payment.method || "upi",
      amountPaid: Math.round((Number(payment.amount) || 0) / 100),
      currency: payment.currency || "INR",
      verifiedAt: new Date().toISOString()
    });
  } catch (err) {
    console.error("verify-payment error:", err);
    return jsonResponse(500, {
      verified: false,
      error: "Server error while confirming payment with Razorpay."
    });
  }
};
