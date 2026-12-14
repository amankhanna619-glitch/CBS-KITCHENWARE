/**
 * CBS KITCHENWARE — Netlify Serverless Function: create-order.js
 * Endpoint: POST /.netlify/functions/create-order
 *
 * Security:
 * - Keeps RAZORPAY_KEY_SECRET strictly on the server (Netlify Environment Variables).
 * - If FIREBASE_PROJECT_ID is set in Netlify Environment Variables, fetches LIVE product
 *   prices & LIVE coupons directly from your Firebase Firestore database so even newly
 *   added admin products & price changes are 100% server-verified against tampering!
 * - Falls back smoothly to default catalog if FIREBASE_PROJECT_ID is not yet set.
 */

const FREE_SHIPPING_THRESHOLD = 999;
const DELIVERY_CHARGE = 199;

const FALLBACK_CATALOG = {
  "cbs-thali-jr": {
    basePrice: 699,
    variants: {
      'Small (10")||Laser Etched': 699,
      'Small (10")||Mirror Finish': 749,
      'Medium (11")||Laser Etched': 799,
      'Medium (11")||Mirror Finish': 849
    }
  },
  "cbs-thali-med": {
    basePrice: 899,
    variants: {
      'Medium (12")||Mirror Finish': 899,
      'Medium (12")||Laser Etched': 949,
      'Large (13")||Mirror Finish': 999,
      'Large (13")||Laser Etched': 1049
    }
  },
  "cbs-thali-adult": {
    basePrice: 999,
    variants: {
      'Medium (12")||Laser Etched': 999,
      'Large (14")||Laser Etched': 1099,
      'Large (14")||Mirror Finish': 1149,
      'Large (14")||Matte Satin Finish': 1199
    }
  },
  "cbs-family-combo": {
    basePrice: 2999,
    variants: {
      'Pack of 4 (1 Jr + 1 Med + 2 Large)||Laser Etched': 2999,
      'Pack of 4 (1 Jr + 1 Med + 2 Large)||Mirror Finish': 3199,
      'Pack of 6 (2 Jr + 2 Med + 2 Large)||Laser Etched': 4299,
      'Pack of 6 (2 Jr + 2 Med + 2 Large)||Mirror Finish': 4499
    }
  },
  "cbs-dinner-set": {
    basePrice: 2499,
    variants: {
      '32 Pcs (Serves 6)||Mirror Finish': 2499,
      '32 Pcs (Serves 6)||Laser Floral Design': 2699,
      '50 Pcs (Serves 8)||Mirror Finish': 3699,
      '50 Pcs (Serves 8)||Laser Floral Design': 3899
    }
  },
  "cbs-triply-kadhai": {
    basePrice: 1499,
    variants: {
      'Small (22 cm / 2.2 L)||Mirror Finish': 1499,
      'Medium (24 cm / 2.8 L)||Mirror Finish': 1699,
      'Medium (24 cm / 2.8 L)||Laser Matte Outer': 1799,
      'Large (26 cm / 3.2 L)||Mirror Finish': 1899,
      'Large (26 cm / 3.2 L)||Laser Matte Outer': 1999
    }
  }
};

const FALLBACK_COUPONS = {
  CBS10: { type: "percent", value: 10, minSubtotal: 0, active: true },
  NEW100: { type: "flat", value: 100, minSubtotal: 499, active: true }
};

function parseFirestoreValue(val) {
  if (!val || typeof val !== "object") return null;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) {
    return (val.arrayValue.values || []).map(parseFirestoreValue);
  }
  if ("mapValue" in val) {
    const out = {};
    const fields = val.mapValue.fields || {};
    for (const k of Object.keys(fields)) out[k] = parseFirestoreValue(fields[k]);
    return out;
  }
  return null;
}

async function fetchFirestoreDoc(projectId, collection, docId) {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || !json.fields) return null;
    const out = {};
    for (const k of Object.keys(json.fields)) out[k] = parseFirestoreValue(json.fields[k]);
    return out;
  } catch (e) {
    return null;
  }
}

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
    return jsonResponse(405, { error: "Method Not Allowed. Use POST." });
  }

  const keyId = (process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  const fbProjectId = (process.env.FIREBASE_PROJECT_ID || "").trim();

  if (!keyId || !keySecret) {
    return jsonResponse(500, {
      error: "Razorpay API keys are not configured in Netlify Environment Variables."
    });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || "{}");
  } catch (e) {
    return jsonResponse(400, { error: "Invalid JSON request body." });
  }

  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0 || items.length > 50) {
    return jsonResponse(400, { error: "Cart is empty or invalid." });
  }

  let subtotal = 0;
  const itemSummaryParts = [];

  for (const item of items) {
    const id = String(item.id || "").trim();
    const variantKey = String(item.variantKey || "").trim();
    const qty = Math.floor(Number(item.qty));

    if (!id || !Number.isFinite(qty) || qty < 1 || qty > 99) {
      return jsonResponse(400, { error: "Invalid item or quantity in cart." });
    }

    let unitPrice = 0;

    // 1. Prefer live Firestore price if FIREBASE_PROJECT_ID is configured
    if (fbProjectId) {
      const liveDoc = await fetchFirestoreDoc(fbProjectId, "cbs_products", id);
      if (liveDoc) {
        const variants = Array.isArray(liveDoc.variants) ? liveDoc.variants : [];
        const matched = variantKey
          ? variants.find(v => v && `${String(v.size || "").trim()}||${String(v.design || "").trim()}` === variantKey)
          : null;
        unitPrice = matched && Number(matched.price) > 0 ? Number(matched.price) : Number(liveDoc.price);
      }
    }

    // 2. Fallback to built-in server catalog
    if (!unitPrice && FALLBACK_CATALOG[id]) {
      const catEntry = FALLBACK_CATALOG[id];
      unitPrice = (variantKey && catEntry.variants[variantKey]) ? catEntry.variants[variantKey] : catEntry.basePrice;
    }

    // 3. Fallback for custom local items only when FIREBASE_PROJECT_ID is not configured
    if (!unitPrice) {
      if (fbProjectId) {
        return jsonResponse(400, { error: `Product not found in live catalog: ${id}` });
      }
      const clientUnit = Math.round(Number(item.unitPrice));
      if (!Number.isFinite(clientUnit) || clientUnit < 1 || clientUnit > 500000) {
        return jsonResponse(400, { error: `Invalid price for custom product: ${id}` });
      }
      unitPrice = clientUnit;
    }

    subtotal += unitPrice * qty;
    const label = String(item.name || id).slice(0, 40);
    itemSummaryParts.push(`${label} x${qty}`);
  }

  if (subtotal <= 0) {
    return jsonResponse(400, { error: "Invalid order subtotal." });
  }

  // Authoritative Coupon Lookup (live Firestore first, then fallback)
  let discount = 0;
  const rawCode = String(payload.couponCode || "").trim().toUpperCase();
  if (rawCode) {
    let couponObj = null;
    if (fbProjectId) {
      const metaDoc = await fetchFirestoreDoc(fbProjectId, "cbs_meta", "store_config");
      if (metaDoc && Array.isArray(metaDoc.coupons)) {
        couponObj = metaDoc.coupons.find(c => c && c.active !== false && String(c.code || "").toUpperCase() === rawCode) || null;
      }
    }
    if (!couponObj && !fbProjectId) {
      couponObj = FALLBACK_COUPONS[rawCode] || null;
    }
    if (couponObj && couponObj.active !== false && subtotal >= Number(couponObj.minSubtotal || 0)) {
      discount =
        couponObj.type === "percent"
          ? Math.round((subtotal * Number(couponObj.value)) / 100)
          : Math.min(Number(couponObj.value), subtotal);
    }
  }

  const shipping = subtotal < FREE_SHIPPING_THRESHOLD ? DELIVERY_CHARGE : 0;
  const grandTotal = Math.max(1, subtotal - discount + shipping);
  const amountInPaise = Math.round(grandTotal * 100);

  const safeOrderRef = String(payload.orderRef || `CBS-${Date.now()}`)
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 40);

  const customer = payload.customer && typeof payload.customer === "object" ? payload.customer : {};
  const authHeader = "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");

  try {
    const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        amount: amountInPaise,
        currency: "INR",
        receipt: safeOrderRef,
        notes: {
          orderRef: safeOrderRef,
          customerName: String(customer.name || "").slice(0, 80),
          customerPhone: String(customer.phone || "").replace(/\D/g, "").slice(0, 15),
          customerAddress: String(customer.address || "").slice(0, 200),
          couponCode: rawCode || "NONE",
          items: itemSummaryParts.join(", ").slice(0, 240)
        }
      })
    });

    const rzpData = await rzpRes.json().catch(() => ({}));
    if (!rzpRes.ok || !rzpData.id) {
      const errMsg = rzpData?.error?.description || "Razorpay order creation failed.";
      return jsonResponse(502, { error: errMsg });
    }

    return jsonResponse(200, {
      orderId: rzpData.id,
      amount: rzpData.amount,
      currency: rzpData.currency || "INR",
      keyId,
      serverTotal: grandTotal,
      subtotal,
      discount,
      shipping,
      orderRef: safeOrderRef
    });
  } catch (err) {
    console.error("create-order error:", err);
    return jsonResponse(500, { error: "Failed to connect to Razorpay API." });
  }
};
