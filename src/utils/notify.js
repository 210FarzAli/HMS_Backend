const { Resend } = require("resend");

let resendClient = null;
function getResendClient() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return null;
  }
  if (!resendClient) {
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

const HOSPITAL_INFO = {
  name: "City Care Health System",
  address: "Main Campus, Healthcare Avenue, Blue Area",
  phone: "+92 51 8899000",
  emergency: "1122",
  website: "http://localhost:5173",
};

let testEmailHook = null;
function setTestEmailHook(hook) {
  testEmailHook = hook;
}

function maskEmail(email) {
  if (!email || typeof email !== "string") return "not_provided";
  const trimmed = email.trim();
  const parts = trimmed.split("@");
  if (parts.length !== 2) return "****";
  const [user, domain] = parts;
  const maskedUser =
    user.length <= 2
      ? user[0] + "****"
      : user[0] + "****" + user[user.length - 1];
  return `${maskedUser}@${domain}`;
}

/**
 * Robust email dispatcher via Resend:
 * 1. Dispatches transactional email directly to the customer's actual supplied email.
 * 2. If INTERNAL_HOSPITAL_EMAIL is configured, dispatches a separate staff notification.
 * 3. Returns normalized status: 'sent', 'failed', or 'not_sent'.
 */
async function dispatchEmail({ to, subject, html, internalSubject, internalHtml }) {
  const customerEmail = String(to || "").trim();
  const maskedTo = maskEmail(customerEmail);
  const fromAddress = process.env.EMAIL_FROM || "City Care Hospital <onboarding@resend.dev>";
  const isFromConfigured = Boolean(process.env.EMAIL_FROM && process.env.EMAIL_FROM.trim());
  const isKeyConfigured = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim());

  console.log(`[EMAIL] Provider: Resend`);
  console.log(`[EMAIL] From configured: ${isFromConfigured}`);
  console.log(`[EMAIL] Recipient configured: ${Boolean(customerEmail)} (${maskedTo})`);
  console.log(`[EMAIL] API Key configured: ${isKeyConfigured}`);

  if (testEmailHook) {
    try {
      testEmailHook({ to: customerEmail, subject, html });
    } catch (hookErr) {
      console.error("[EMAIL HOOK ERROR]:", hookErr.message);
    }
  }

  if (!customerEmail) {
    console.log(`[EMAIL] Resend result: FAILED`);
    console.log(`[EMAIL] Error: No recipient address provided.`);
    return { status: "not_sent", reason: "no_recipient_email" };
  }

  if (!isKeyConfigured) {
    console.log(`[EMAIL] Resend result: FAILED (missing_resend_api_key)`);
    console.log(`[EMAIL] Error: RESEND_API_KEY environment variable is not configured or empty in backend/.env.`);
    return { status: "not_sent", reason: "missing_resend_api_key", recipient: customerEmail };
  }

  console.log(`[EMAIL] Sending "${subject}" to ${maskedTo} via Resend...`);
  let customerDelivery = { status: "sent", recipient: customerEmail };

  try {
    const resend = getResendClient();
    const { data, error } = await resend.emails.send({
      from: fromAddress,
      to: [customerEmail],
      subject: subject,
      html: html,
    });

    if (error) {
      console.log(`[EMAIL] Resend result: FAILED`);
      console.log(`[EMAIL] Error: ${error.message || JSON.stringify(error)}`);
      customerDelivery.status = "failed";
      customerDelivery.error = error.message || String(error);
    } else {
      console.log(`[EMAIL] Resend result: SUCCESS`);
      console.log(`[EMAIL] Message ID: ${data?.id}`);
      customerDelivery.messageId = data?.id;
    }
  } catch (err) {
    console.log(`[EMAIL] Resend result: FAILED`);
    console.log(`[EMAIL] Error: ${err.message}`);
    customerDelivery.status = "failed";
    customerDelivery.error = err.message;
  }

  // Internal Hospital Staff Notification (if configured and different from customer)
  const internalEmail = String(process.env.INTERNAL_HOSPITAL_EMAIL || process.env.HOSPITAL_STAFF_EMAIL || "").trim();
  if (internalEmail && internalEmail.toLowerCase() !== customerEmail.toLowerCase()) {
    try {
      console.log(`[INTERNAL NOTIFICATION] Dispatching hospital staff alert to: "${internalEmail}"`);
      const resend = getResendClient();
      if (resend) {
        await resend.emails.send({
          from: fromAddress,
          to: [internalEmail],
          subject: internalSubject || `[Internal Hospital Alert] ${subject}`,
          html: internalHtml || `<p>Internal hospital alert for transaction: <b>${subject}</b></p><p>Customer: ${customerEmail}</p>${html}`,
        });
        console.log(`[INTERNAL NOTIFICATION SUCCESS] Delivered to hospital staff "${internalEmail}"`);
      }
    } catch (intErr) {
      console.error(`[INTERNAL NOTIFICATION ERROR] Staff notification failed: ${intErr.message}`);
    }
  }

  return customerDelivery;
}

// ============================================================
// 1. DOCTOR APPOINTMENT CONFIRMATION
// ============================================================
async function sendAppointmentEmail(payload = {}) {
  const {
    patient,
    doctor,
    department,
    appointment,
    to,
    patientName,
    appointmentCode,
    doctorName,
    date,
    time,
    fee,
  } = payload;

  const customerEmail = String(
    patient?.email ||
    patient?.patient_email ||
    patient?.patientEmail ||
    payload.email ||
    payload.patient_email ||
    payload.patientEmail ||
    to ||
    ""
  ).trim();
  if (!customerEmail) {
    return { status: "not_sent", reason: "no_customer_email" };
  }

  const rawDocName = doctor?.full_name || doctorName || "Specialist Physician";
  const cleanDocName = rawDocName.replace(/^(dr\.?\s*)+/i, "").trim();
  const displayDocName = `Dr. ${cleanDocName}`;

  const displayName = patient?.full_name || patientName || "Valued Patient";
  const displayCode = appointment?.appointment_code || appointmentCode || "PENDING";
  const displayDept = department?.name || (typeof department === "string" ? department : null) || doctor?.specialization || "General Medicine";
  const displayDate = appointment?.appointment_date || date || "Scheduled Date";
  const displayTime = appointment?.shift_label || appointment?.appointment_time || time || "OPD Shift";
  const status = appointment?.status || "confirmed";
  const displayFee = Number(doctor?.consultation_fee ?? fee ?? 0).toLocaleString();

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
      <div style="background-color: #0f766e; color: #ffffff; padding: 18px 24px;">
        <h2 style="margin: 0; font-size: 20px;">City Care Hospital — Appointment Confirmation</h2>
        <p style="margin: 4px 0 0 0; font-size: 12px; color: #99f6e4;">Consultation Booking Reference</p>
      </div>
      <div style="padding: 24px;">
        <p>Dear <b>${displayName}</b>,</p>
        <p>Your doctor consultation appointment has been scheduled successfully.</p>

        <div style="background-color: #f0fdfa; border-left: 4px solid #0f766e; padding: 14px 18px; margin: 16px 0; border-radius: 4px;">
          <p style="margin: 3px 0;"><b>Appointment ID:</b> <span style="font-family: monospace; font-weight: bold; color: #0f766e;">${displayCode}</span></p>
          <p style="margin: 3px 0;"><b>Patient Name:</b> ${displayName}</p>
          <p style="margin: 3px 0;"><b>Patient Email:</b> ${customerEmail}</p>
          <p style="margin: 3px 0;"><b>Doctor:</b> ${displayDocName}</p>
          <p style="margin: 3px 0;"><b>Specialty / Department:</b> ${displayDept}</p>
          <p style="margin: 3px 0;"><b>Scheduled Date:</b> ${displayDate}</p>
          <p style="margin: 3px 0;"><b>OPD Shift Time:</b> ${displayTime}</p>
          <p style="margin: 3px 0;"><b>Appointment Status:</b> <span style="text-transform: uppercase; font-weight: bold; color: #047857;">${status}</span></p>
          <p style="margin: 3px 0;"><b>OPD Consultation Fee:</b> Rs. ${displayFee} (Pay physically at Reception)</p>
        </div>

        <p style="font-size: 13px; color: #475569;">
          <b>Hospital Instructions:</b> Please arrive at the Front Desk Reception 15 minutes before your shift start time. Bring your Appointment ID <b>${displayCode}</b> to receive your consultation token.
        </p>

        <div style="border-top: 1px solid #e2e8f0; margin-top: 20px; padding-top: 14px; font-size: 12px; color: #64748b;">
          <p style="margin: 2px 0;"><b>${HOSPITAL_INFO.name}</b></p>
          <p style="margin: 2px 0;">${HOSPITAL_INFO.address} | Phone: ${HOSPITAL_INFO.phone}</p>
          <p style="margin: 2px 0;">24/7 Emergency Helpline: ${HOSPITAL_INFO.emergency}</p>
        </div>
      </div>
    </div>
  `;

  return dispatchEmail({
    to: customerEmail,
    subject: `Appointment Confirmed [${displayCode}] — ${displayDocName}`,
    html,
  });
}

// ============================================================
// 2. ONLINE PHARMACY ORDER CONFIRMATION
// ============================================================
async function sendOnlinePharmacyOrderEmail(payload = {}) {
  const order = payload.order || payload;
  const items = payload.items || [];
  const toEmail = String(
    payload.customerEmail ||
    payload.customer_email ||
    payload.email ||
    order?.customer_email ||
    order?.customerEmail ||
    payload.to ||
    ""
  ).trim();
  if (!toEmail) return { status: "not_sent", reason: "no_customer_email" };

  const name = payload.customerName || order?.customer_name || "Valued Customer";
  const orderCode = order?.order_code || payload.orderCode || "N/A";
  const customerPhone = order?.customer_phone || payload.customerPhone || "N/A";
  const deliveryAddress = order?.delivery_address || payload.deliveryAddress || "N/A";
  const status = order?.status || payload.status || "pending";
  const totalAmount = order?.total_amount || payload.totalAmount || 0;

  const rows = (items || [])
    .map(
      (i) =>
        `<tr>
          <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${i.medicine_name || i.name}</td>
          <td style="padding: 8px; text-align: center; border-bottom: 1px solid #e2e8f0;">${i.quantity}</td>
          <td style="padding: 8px; text-align: right; border-bottom: 1px solid #e2e8f0;">Rs. ${Number(i.unit_price || i.price || 0).toLocaleString()}</td>
          <td style="padding: 8px; text-align: right; border-bottom: 1px solid #e2e8f0;">Rs. ${Number(i.line_total || ((i.price || 0) * (i.quantity || 1))).toLocaleString()}</td>
        </tr>`
    )
    .join("");

  const orderTime = order?.created_at ? new Date(order.created_at).toLocaleString() : new Date().toLocaleString();

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
      <div style="background-color: #0f766e; color: #ffffff; padding: 18px 24px;">
        <h2 style="margin: 0; font-size: 20px;">City Care Hospital — Online Pharmacy Order</h2>
        <p style="margin: 4px 0 0 0; font-size: 12px; color: #99f6e4;">Order Confirmation & Dispatch Notice</p>
      </div>
      <div style="padding: 24px;">
        <p>Dear <b>${name}</b>,</p>
        <p>Thank you for ordering with City Care Hospital Online Pharmacy. Your order has been placed and is being prepared from our central pharmacy inventory.</p>

        <div style="background-color: #f8fafc; border-left: 4px solid #0f766e; padding: 14px 18px; margin: 16px 0; border-radius: 4px;">
          <p style="margin: 3px 0;"><b>Order Tracking Code:</b> <span style="font-family: monospace; font-weight: bold; color: #0f766e;">${orderCode}</span></p>
          <p style="margin: 3px 0;"><b>Customer Name:</b> ${name}</p>
          <p style="margin: 3px 0;"><b>Customer Email:</b> ${toEmail}</p>
          <p style="margin: 3px 0;"><b>Contact Phone:</b> ${customerPhone}</p>
          <p style="margin: 3px 0;"><b>Delivery Address:</b> ${deliveryAddress}</p>
          <p style="margin: 3px 0;"><b>Payment Mode:</b> Cash on Delivery (COD)</p>
          <p style="margin: 3px 0;"><b>Order Status:</b> <span style="text-transform: uppercase; font-weight: bold; color: #0f766e;">${status}</span></p>
          <p style="margin: 3px 0;"><b>Order Date/Time:</b> ${orderTime}</p>
        </div>

        <h3 style="font-size: 14px; margin: 16px 0 8px 0; color: #0f766e;">Order Summary</h3>
        <table border="0" cellpadding="0" cellspacing="0" style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <thead>
            <tr style="background-color: #f1f5f9; text-align: left;">
              <th style="padding: 8px;">Medicine</th>
              <th style="padding: 8px; text-align: center;">Qty</th>
              <th style="padding: 8px; text-align: right;">Unit Price</th>
              <th style="padding: 8px; text-align: right;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>

        <p style="font-size: 15px; margin-top: 14px; text-align: right;">
          <b>Total Payable on Delivery: Rs. ${Number(totalAmount).toLocaleString()}</b>
        </p>

        <p style="color: #64748b; font-size: 13px;">
          You can track this delivery on our website or AI Assistant using your order code <b>${orderCode}</b>. Our delivery rider will collect cash at your doorstep.
        </p>

        <div style="border-top: 1px solid #e2e8f0; margin-top: 20px; padding-top: 14px; font-size: 12px; color: #64748b;">
          <p style="margin: 2px 0;"><b>${HOSPITAL_INFO.name} — 24/7 Central Pharmacy</b></p>
          <p style="margin: 2px 0;">Ground Floor OPD Counter | Phone: ${HOSPITAL_INFO.phone}</p>
        </div>
      </div>
    </div>
  `;

  return dispatchEmail({
    to: toEmail,
    subject: `Order Confirmed [${orderCode}] — City Care Online Pharmacy`,
    html,
  });
}

// ============================================================
// 3. PHYSICAL PHARMACY SALE RECEIPT
// ============================================================
async function sendReceiptEmail(payload = {}) {
  const customer = payload.customer || {};
  const sale = payload.sale || {};
  const customerEmail = String(
    payload.customerEmail ||
    payload.customer_email ||
    payload.email ||
    customer?.email ||
    customer?.customer_email ||
    payload.to ||
    ""
  ).trim();
  if (!customerEmail) return { status: "not_sent", reason: "no_customer_email" };

  const name = customer?.full_name || payload.customerName || payload.patientName || "Valued Customer";
  const displayReceipt = payload.receiptCode || payload.receiptNumber || "N/A";
  const saleCode = sale?.sale_code || payload.saleCode || displayReceipt;
  const saleType = (sale?.sale_type || payload.saleType) === "prescription" ? "Doctor Prescription Dispensing" : "Walk-in OTC";
  const totalAmount = Number(sale?.total_amount ?? payload.amount ?? payload.totalAmount ?? 0);
  const discountAmount = Number(sale?.discount_amount ?? payload.discountAmount ?? 0);
  const items = payload.items || [];

  const rows = items.length > 0
    ? items
        .map(
          (i) =>
            `<tr>
              <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${i.medicine_name || i.name}</td>
              <td style="padding: 6px 8px; text-align: center; border-bottom: 1px solid #e2e8f0;">${i.quantity || 1}</td>
              <td style="padding: 6px 8px; text-align: right; border-bottom: 1px solid #e2e8f0;">Rs. ${Number(i.unit_price || i.price || totalAmount).toLocaleString()}</td>
              <td style="padding: 6px 8px; text-align: right; border-bottom: 1px solid #e2e8f0;">Rs. ${Number(i.line_total || totalAmount).toLocaleString()}</td>
            </tr>`
        )
        .join("")
    : `<tr>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${payload.description || "Hospital Pharmacy Dispensing"}</td>
        <td style="padding: 6px 8px; text-align: center; border-bottom: 1px solid #e2e8f0;">1</td>
        <td style="padding: 6px 8px; text-align: right; border-bottom: 1px solid #e2e8f0;">Rs. ${totalAmount.toLocaleString()}</td>
        <td style="padding: 6px 8px; text-align: right; border-bottom: 1px solid #e2e8f0;">Rs. ${totalAmount.toLocaleString()}</td>
      </tr>`;

  const saleTime = sale?.created_at ? new Date(sale.created_at).toLocaleString() : new Date().toLocaleString();

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
      <div style="background-color: #0f766e; color: #ffffff; padding: 18px 24px;">
        <h2 style="margin: 0; font-size: 20px;">City Care Hospital — Pharmacy Counter Receipt</h2>
        <p style="margin: 4px 0 0 0; font-size: 12px; color: #99f6e4;">Physical OPD Counter Purchase</p>
      </div>
      <div style="padding: 24px;">
        <p>Dear <b>${name}</b>,</p>
        <p>Thank you for purchasing at City Care Hospital 24/7 OPD Pharmacy Counter. Here is your digital receipt.</p>

        <div style="background-color: #f8fafc; border-left: 4px solid #0f766e; padding: 12px 16px; margin: 16px 0; border-radius: 4px;">
          <p style="margin: 3px 0;"><b>Receipt Number:</b> <span style="font-family: monospace; font-weight: bold; color: #0f766e;">${displayReceipt}</span></p>
          <p style="margin: 3px 0;"><b>Sale Reference:</b> ${saleCode}</p>
          <p style="margin: 3px 0;"><b>Customer Name:</b> ${name}</p>
          <p style="margin: 3px 0;"><b>Customer Email:</b> ${customerEmail}</p>
          <p style="margin: 3px 0;"><b>Sale Type:</b> ${saleType}</p>
          <p style="margin: 3px 0;"><b>Transaction Date:</b> ${saleTime}</p>
        </div>

        <table border="0" cellpadding="0" cellspacing="0" style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <thead>
            <tr style="background-color: #f1f5f9; text-align: left;">
              <th style="padding: 6px 8px;">Medicine</th>
              <th style="padding: 6px 8px; text-align: center;">Qty</th>
              <th style="padding: 6px 8px; text-align: right;">Unit Price</th>
              <th style="padding: 6px 8px; text-align: right;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>

        <div style="margin-top: 14px; text-align: right; font-size: 14px;">
          ${discountAmount > 0 ? `<p style="margin: 2px 0; color: #047857;">Discount: - Rs. ${Number(discountAmount).toLocaleString()}</p>` : ""}
          <p style="margin: 4px 0; font-size: 16px; font-weight: bold; color: #0f766e;">Total Paid: Rs. ${Number(totalAmount).toLocaleString()}</p>
        </div>

        <div style="border-top: 1px solid #e2e8f0; margin-top: 20px; padding-top: 14px; font-size: 12px; color: #64748b;">
          <p style="margin: 2px 0;"><b>${HOSPITAL_INFO.name} — 24/7 Central Pharmacy</b></p>
          <p style="margin: 2px 0;">Ground Floor OPD Counter | Helpline: ${HOSPITAL_INFO.phone}</p>
        </div>
      </div>
    </div>
  `;

  return dispatchEmail({
    to: customerEmail,
    subject: `Pharmacy Receipt [${displayReceipt}] — City Care Hospital`,
    html,
  });
}

// ============================================================
// 4. LABORATORY TEST BOOKING CONFIRMATION
// ============================================================
async function sendLabBookingEmail(payload = {}) {
  const booking = payload.booking || payload;
  const tests = payload.tests || [];
  const toEmail = String(
    payload.patientEmail ||
    payload.patient_email ||
    payload.email ||
    booking?.patient_email ||
    booking?.patientEmail ||
    payload.to ||
    ""
  ).trim();
  if (!toEmail) return { status: "not_sent", reason: "no_customer_email" };

  const name = payload.patientName || booking?.patient_name || "Valued Patient";
  const trackingId = booking?.tracking_id || payload.trackingId || "N/A";
  const bookingCode = booking?.booking_code || payload.bookingCode || "N/A";
  const serviceType = booking?.service_type || payload.serviceType;
  const serviceLabel = serviceType === "home_service" ? "Home Sample Collection" : "In-Clinic Diagnostic Laboratory";
  const bookingDate = booking?.booking_date || payload.bookingDate || "";
  const bookingTime = booking?.booking_time || payload.bookingTime || "";
  const homeAddress = booking?.home_address || payload.homeAddress || "";
  const status = booking?.status || payload.status || "pending";

  const rows = (tests || [])
    .map(
      (t) =>
        `<tr>
          <td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${t.name || t.test_name}</td>
          <td style="padding: 8px; text-align: right; border-bottom: 1px solid #e2e8f0;">Rs. ${Number(t.price || 0).toLocaleString()}</td>
          <td style="padding: 8px; text-align: center; border-bottom: 1px solid #e2e8f0;">${t.is_home_collection_available ? "Home / In-Clinic" : "In-Clinic Only"}</td>
        </tr>`
    )
    .join("");

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
      <div style="background-color: #0f766e; color: #ffffff; padding: 18px 24px;">
        <h2 style="margin: 0; font-size: 20px;">City Care Hospital — Pathology Laboratory Booking</h2>
        <p style="margin: 4px 0 0 0; font-size: 12px; color: #99f6e4;">Diagnostic Laboratory & Home Collection</p>
      </div>
      <div style="padding: 24px;">
        <p>Dear <b>${name}</b>,</p>
        <p>Your clinical laboratory test appointment has been confirmed with City Care Pathology Laboratory.</p>

        <div style="background-color: #f0fdfa; border: 1px solid #ccfbf1; border-left: 4px solid #0d9488; padding: 14px 18px; margin: 16px 0; border-radius: 4px;">
          <p style="margin: 4px 0;"><b>Laboratory Tracking ID:</b> <span style="font-size: 18px; font-family: monospace; font-weight: bold; color: #0f766e;">${trackingId}</span></p>
          <p style="margin: 3px 0;"><b>Booking Code:</b> ${bookingCode}</p>
          <p style="margin: 3px 0;"><b>Patient Name:</b> ${name}</p>
          <p style="margin: 3px 0;"><b>Patient Email:</b> ${toEmail}</p>
          <p style="margin: 3px 0;"><b>Service Mode:</b> <b>${serviceLabel}</b></p>
          <p style="margin: 3px 0;"><b>Scheduled Date:</b> ${bookingDate} ${bookingTime ? "at " + bookingTime : ""}</p>
          ${homeAddress ? `<p style="margin: 3px 0;"><b>Collection Address:</b> ${homeAddress}</p>` : ""}
          <p style="margin: 3px 0;"><b>Current Status:</b> <span style="text-transform: uppercase; font-weight: bold; color: #0f766e;">${status}</span></p>
        </div>

        <h3 style="font-size: 14px; margin: 16px 0 8px 0; color: #0f766e;">Booked Diagnostic Tests</h3>
        <table border="0" cellpadding="0" cellspacing="0" style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <thead>
            <tr style="background-color: #f1f5f9; text-align: left;">
              <th style="padding: 8px;">Test Name</th>
              <th style="padding: 8px; text-align: right;">Price</th>
              <th style="padding: 8px; text-align: center;">Collection Mode</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>

        <p style="font-size: 15px; margin-top: 14px; text-align: right;">
          <b>Total Diagnostic Fee: Rs. ${Number(booking.total_amount).toLocaleString()}</b>
        </p>

        <p style="color: #64748b; font-size: 13px;">
          You can monitor real-time sample processing and download verified pathology reports on our Laboratory portal using your tracking code <b>${booking.tracking_id}</b>.
          ${booking.service_type === "home_service" ? "Our certified phlebotomist will arrive with sterile collection equipment at your specified address." : "Please arrive 15 minutes before your scheduled appointment time at the hospital Diagnostic Laboratory reception."}
        </p>

        <div style="border-top: 1px solid #e2e8f0; margin-top: 20px; padding-top: 14px; font-size: 12px; color: #64748b;">
          <p style="margin: 2px 0;"><b>${HOSPITAL_INFO.name} — Pathology Diagnostics</b></p>
          <p style="margin: 2px 0;">${HOSPITAL_INFO.address} | Laboratory Desk: ${HOSPITAL_INFO.phone}</p>
        </div>
      </div>
    </div>
  `;

  return dispatchEmail({
    to: toEmail,
    subject: `Lab Booking Confirmed [${booking.booking_code}] — Tracking ID: ${booking.tracking_id}`,
    html,
  });
}

module.exports = {
  sendAppointmentEmail,
  sendReceiptEmail,
  sendOnlinePharmacyOrderEmail,
  sendLabBookingEmail,
  setTestEmailHook,
};
