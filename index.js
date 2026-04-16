require('dotenv').config();
const express = require('express');
const axios = require('axios');
const path = require('path'); 

const app = express();
app.use(express.json());

// ── 1. Get an OAuth access token ──────────────────────────────────
async function getAccessToken() {
  const credentials = Buffer.from(
    `${process.env.CONSUMER_KEY}:${process.env.CONSUMER_SECRET}`
  ).toString('base64');

  const { data } = await axios.get(
    'https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials',
    { headers: { Authorization: `Basic ${credentials}` } }
  );

  return data.access_token;
}
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── 2. Trigger STK Push (prompts the customer's phone) ───────────
app.post('/pay', async (req, res) => {
  const { phone, amount } = req.body; // e.g. "2547XXXXXXXX", 1

  try {
    const token = await getAccessToken();

    // Timestamp format: YYYYMMDDHHmmss
    const timestamp = new Date()
      .toISOString()
      .replace(/[-T:.Z]/g, '')
      .slice(0, 14);

    // Password = Base64(Shortcode + Passkey + Timestamp)
    const password = Buffer.from(
      `${process.env.SHORTCODE}${process.env.PASSKEY}${timestamp}`
    ).toString('base64');

    console.log('CALLBACK_URL being sent:', process.env.CALLBACK_URL);

    const { data } = await axios.post(
      'https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest',
      {
        BusinessShortCode: process.env.SHORTCODE,
        Password: password,
        Timestamp: timestamp,
        TransactionType: 'CustomerPayBillOnline',
        Amount: amount,
        PartyA: phone,          // customer phone
        PartyB: process.env.SHORTCODE,
        PhoneNumber: phone,
        CallBackURL: process.env.CALLBACK_URL,
        AccountReference: 'TestPayment',
        TransactionDesc: 'Payment for goods',
      },
      { headers: { Authorization: `Bearer ${token}` } }
    );

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ error: err.response?.data || err.message });
  }
});

// ── 3. Receive the result from Safaricom ─────────────────────────
app.post('/callback', (req, res) => {
  const body = req.body?.Body?.stkCallback;

  if (!body) return res.sendStatus(400);

  const { ResultCode, ResultDesc, CallbackMetadata } = body;

  if (ResultCode === 0) {
    // Payment succeeded — extract key details
    const items = CallbackMetadata.Item;
    const get = (name) => items.find((i) => i.Name === name)?.Value;

    console.log('✅ Payment successful!');
    console.log('  Amount:  ', get('Amount'));
    console.log('  Receipt: ', get('MpesaReceiptNumber'));
    console.log('  Phone:   ', get('PhoneNumber'));
    console.log('  Date:    ', get('TransactionDate'));

    // TODO: save to your database here
  } else {
    console.log('❌ Payment failed:', ResultDesc);
  }

  // Always respond 200 so Safaricom knows you got it
  res.sendStatus(200);
});

app.listen(process.env.PORT, () => {
  console.log(`Server running on http://localhost:${process.env.PORT}`);
});