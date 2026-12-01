require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const path = require('path'); // ADDED THIS

const app = express();
app.use(express.json());
app.use(cors());

// ADDED THIS: Serve the frontend folder
app.use(express.static(path.join(__dirname, '../frontend')));

// Health check
app.get('/', (req, res) => {
  res.json({ status: "ok", service: "Mapishi Yetu M-Pesa Backend" });
});

// 1. Get Production Access Token
const getAccessToken = async () => {
  console.log("🔑 Requesting Production Access Token...");
  const url = "https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials";
  const auth = Buffer.from(
    `${process.env.CONSUMER_KEY}:${process.env.CONSUMER_SECRET}`
  ).toString("base64");

  try {
    const response = await axios.get(url, {
      headers: { Authorization: `Basic ${auth}` }
    });
    console.log("✅ Access Token Received!");
    return response.data.access_token;
  } catch (error) {
    console.error("❌ Failed to get Access Token:",
      error.response ? error.response.data : error.message);
    throw error;
  }
};

// 2. STK Push (Buy Goods / Till)
app.post('/api/stkpush', async (req, res) => {
  try {
    const { phone, amount } = req.body;

    if (!phone || !amount) {
      return res.status(400).json({ error: "phone and amount are required" });
    }
    if (!/^254(7|1)\d{8}$/.test(phone)) {
      return res.status(400).json({ error: "Phone must be 2547XXXXXXXX or 2541XXXXXXXX" });
    }

    console.log(`\n📱 New Order → Phone: ${phone}, Amount: KSh ${amount}`);

    const token = await getAccessToken();
    const url = "https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest";

    const timestamp = new Date()
      .toISOString()
      .replace(/[-:T.Z]/g, '')
      .slice(0, 14);

    const password = Buffer.from(
      `${process.env.BUSINESS_SHORTCODE}${process.env.PASSKEY}${timestamp}`
    ).toString("base64");

    const requestBody = {
      BusinessShortCode: process.env.BUSINESS_SHORTCODE, // STORE NUMBER
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerBuyGoodsOnline", // Till = Buy Goods
      Amount: Math.round(amount),                // integer only
      PartyA: phone,
      PartyB: process.env.TILL_NUMBER,           // TILL NUMBER
      PhoneNumber: phone,
      CallBackURL: process.env.CALLBACK_URL,
      AccountReference: "MapishiYetu",
      TransactionDesc: "Food Order"
    };

    console.log("🚀 Sending STK Push...");
    const response = await axios.post(url, requestBody, {
      headers: { Authorization: `Bearer ${token}` }
    });

    console.log("\n✅ Safaricom Response:", response.data);
    res.json(response.data);

  } catch (error) {
    const err = error.response ? error.response.data : error.message;
    console.error("\n❌ STK Push Error:", err);
    res.status(500).json({ error: "Payment failed to initiate", details: err });
  }
});

// 3. Callback
app.post('/api/callback', (req, res) => {
  console.log("\n🔔 CALLBACK RECEIVED!");
  console.log(JSON.stringify(req.body, null, 2));

  const cb = req.body?.Body?.stkCallback;
  if (cb && cb.ResultCode === 0) {
    const items = cb.CallbackMetadata?.Item || [];
    const meta = Object.fromEntries(items.map(i => [i.Name, i.Value]));
    console.log("💰 Payment Successful!");
    console.log("   Receipt:", meta.MpesaReceiptNumber);
    console.log("   Amount :", meta.Amount);
    console.log("   Phone  :", meta.PhoneNumber);
  } else {
    console.log("⚠️ Payment failed or cancelled:", cb?.ResultDesc);
  }

  res.json({ ResultCode: 0, ResultDesc: "Success" });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`\n🚀 Server running on port ${PORT}\n`));
