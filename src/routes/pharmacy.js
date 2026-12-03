const express = require("express");
const { sql, getPool } = require("../db");
const { verifyToken, requireRole } = require("../middleware/auth");
const { sendReceiptEmail, sendOnlinePharmacyOrderEmail } = require("../utils/notify");

const router = express.Router();

function shortCode(prefix) {
  return `${prefix}-${Math.random()
    .toString(36)
    .slice(2, 10)
    .toUpperCase()}`;
}

async function deductBatchesFEFO(transaction, medicineId, quantity, medicineName = "Medicine") {
  const batchesResult = await new sql.Request(transaction)
    .input("medicine_id", sql.UniqueIdentifier, medicineId)
    .query(`
      SELECT id, quantity, expiry_date
      FROM medicine_batches
      WHERE medicine_id = @medicine_id AND quantity > 0
      ORDER BY expiry_date ASC, id ASC
    `);

  const batches = batchesResult.recordset;
  const totalAvailable = batches.reduce((acc, b) => acc + Number(b.quantity), 0);

  if (totalAvailable < quantity) {
    throw new Error(
      `Insufficient stock for ${medicineName}. Available: ${totalAvailable}, Requested: ${quantity}`
    );
  }

  let remaining = quantity;
  for (const b of batches) {
    if (remaining <= 0) break;
    const toDeduct = Math.min(Number(b.quantity), remaining);

    await new sql.Request(transaction)
      .input("batch_id", sql.UniqueIdentifier, b.id)
      .input("qty", sql.Int, toDeduct)
      .query(`
        UPDATE medicine_batches
        SET quantity = quantity - @qty
        WHERE id = @batch_id
      `);

    remaining -= toDeduct;
  }
}

async function restockBatches(transaction, medicineId, quantity) {
  const batchResult = await new sql.Request(transaction)
    .input("medicine_id", sql.UniqueIdentifier, medicineId)
    .query(`
      SELECT TOP 1 id
      FROM medicine_batches
      WHERE medicine_id = @medicine_id
      ORDER BY expiry_date DESC, id DESC
    `);

  if (batchResult.recordset[0]) {
    await new sql.Request(transaction)
      .input("batch_id", sql.UniqueIdentifier, batchResult.recordset[0].id)
      .input("qty", sql.Int, quantity)
      .query(`
        UPDATE medicine_batches
        SET quantity = quantity + @qty
        WHERE id = @batch_id
      `);
  }
}


// ============================================================
// GET /api/pharmacy/public-medicines
//
// Public pharmacy catalog.
// No staff authentication is required.
//
// Only active medicines with stock greater than zero
// are returned.
// ============================================================

router.get(
  "/public-medicines",
  async (req, res) => {
    try {
      const pool = await getPool();

      const result =
        await pool.request().query(`
          SELECT
            m.id,
            m.name,
            m.category,
            m.unit_price,
            m.reorder_level,
            ISNULL(
              SUM(b.quantity),
              0
            ) AS in_stock
          FROM medicines m
          LEFT JOIN medicine_batches b
            ON b.medicine_id = m.id
          WHERE m.status = 'active'
          GROUP BY
            m.id,
            m.name,
            m.category,
            m.unit_price,
            m.reorder_level
          HAVING
            ISNULL(
              SUM(b.quantity),
              0
            ) > 0
          ORDER BY
            m.name
        `);

      res.json(
        result.recordset
      );
    } catch (err) {
      console.error(err);

      res.status(500).json({
        error:
          "Failed to load public pharmacy medicines.",
      });
    }
  }
);

// ============================================================
// GET /api/pharmacy/medicines
//
// Admin / Pharmacist
// Returns medicine inventory and current stock.
// Includes active / inactive status.
// ============================================================

router.get(
  "/medicines",
  verifyToken,
  requireRole("admin", "pharmacist", "doctor"),
  async (req, res) => {
    try {
      const pool = await getPool();

      const result = await pool.request().query(`
        SELECT
          m.*,
          ISNULL(SUM(b.quantity), 0) AS in_stock
        FROM medicines m
        LEFT JOIN medicine_batches b
          ON b.medicine_id = m.id
        GROUP BY
          m.id,
          m.name,
          m.category,
          m.unit_price,
          m.reorder_level,
          m.status,
          m.created_at
        ORDER BY m.name
      `);

      res.json(result.recordset);
    } catch (err) {
      console.error(err);

      res.status(500).json({
        error: "Failed to load medicines.",
      });
    }
  }
);


// ============================================================
// POST /api/pharmacy/medicines
//
// Admin / Pharmacist
// Creates a new medicine and its initial stock batch.
// New medicines are active by default.
// ============================================================

router.post(
  "/medicines",
  verifyToken,
  requireRole("admin", "pharmacist"),
  async (req, res) => {
    const {
      name,
      category = null,
      unit_price,
      reorder_level = 20,
      batch_no,
      quantity = 0,
      purchase_date = null,
      expiry_date,
    } = req.body;

    if (
      !name ||
      unit_price === undefined ||
      !batch_no ||
      !expiry_date
    ) {
      return res.status(400).json({
        error:
          "Medicine name, unit price, batch number and expiry date are required.",
      });
    }

    if (Number(unit_price) < 0) {
      return res.status(400).json({
        error: "Unit price cannot be negative.",
      });
    }

    if (Number(reorder_level) < 0) {
      return res.status(400).json({
        error: "Reorder level cannot be negative.",
      });
    }

    if (Number(quantity) < 0) {
      return res.status(400).json({
        error: "Stock quantity cannot be negative.",
      });
    }

    const pool = await getPool();
    const transaction = new sql.Transaction(pool);

    try {
      await transaction.begin();

      // --------------------------------------------------------
      // Create medicine
      // --------------------------------------------------------

      const medicineResult =
        await new sql.Request(transaction)
          .input(
            "name",
            sql.NVarChar(150),
            String(name).trim()
          )
          .input(
            "category",
            sql.NVarChar(100),
            category
              ? String(category).trim()
              : null
          )
          .input(
            "unit_price",
            sql.Decimal(10, 2),
            Number(unit_price)
          )
          .input(
            "reorder_level",
            sql.Int,
            Number(reorder_level)
          )
          .query(`
            INSERT INTO medicines
            (
              name,
              category,
              unit_price,
              reorder_level
            )
            OUTPUT INSERTED.*
            VALUES
            (
              @name,
              @category,
              @unit_price,
              @reorder_level
            )
          `);

      const medicine =
        medicineResult.recordset[0];

      // --------------------------------------------------------
      // Create initial stock batch
      // --------------------------------------------------------

      const batchResult =
        await new sql.Request(transaction)
          .input(
            "medicine_id",
            sql.UniqueIdentifier,
            medicine.id
          )
          .input(
            "batch_no",
            sql.NVarChar(50),
            String(batch_no).trim()
          )
          .input(
            "quantity",
            sql.Int,
            Number(quantity)
          )
          .input(
            "purchase_date",
            sql.Date,
            purchase_date || null
          )
          .input(
            "expiry_date",
            sql.Date,
            expiry_date
          )
          .query(`
            INSERT INTO medicine_batches
            (
              medicine_id,
              batch_no,
              quantity,
              purchase_date,
              expiry_date
            )
            OUTPUT INSERTED.*
            VALUES
            (
              @medicine_id,
              @batch_no,
              @quantity,
              COALESCE(
                @purchase_date,
                CAST(GETDATE() AS DATE)
              ),
              @expiry_date
            )
          `);

      await transaction.commit();

      res.status(201).json({
        medicine,
        batch: batchResult.recordset[0],
      });
    } catch (err) {
      try {
        await transaction.rollback();
      } catch {}

      console.error(err);

      res.status(500).json({
        error: "Failed to add medicine.",
      });
    }
  }
);


// ============================================================
// PUT /api/pharmacy/medicines/:id
//
// Admin / Pharmacist
// Updates medicine information or active/inactive status.
// ============================================================

router.put(
  "/medicines/:id",
  verifyToken,
  requireRole("admin", "pharmacist"),
  async (req, res) => {
    const { id } = req.params;

    const allowedFields = [
      "name",
      "category",
      "unit_price",
      "reorder_level",
      "status",
    ];

    const updates = [];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates.push(field);
      }
    }

    if (!updates.length) {
      return res.status(400).json({
        error:
          "No medicine fields were provided for update.",
      });
    }

    // --------------------------------------------------------
    // Validate unit price
    // --------------------------------------------------------

    if (
      req.body.unit_price !== undefined &&
      Number(req.body.unit_price) < 0
    ) {
      return res.status(400).json({
        error: "Unit price cannot be negative.",
      });
    }

    // --------------------------------------------------------
    // Validate reorder level
    // --------------------------------------------------------

    if (
      req.body.reorder_level !== undefined &&
      Number(req.body.reorder_level) < 0
    ) {
      return res.status(400).json({
        error:
          "Reorder level cannot be negative.",
      });
    }

    // --------------------------------------------------------
    // Validate medicine status
    // --------------------------------------------------------

    if (
      req.body.status !== undefined &&
      !["active", "inactive"].includes(
        String(req.body.status)
      )
    ) {
      return res.status(400).json({
        error: "Invalid medicine status.",
      });
    }

    try {
      const pool = await getPool();
      const request = pool.request();

      request.input(
        "id",
        sql.UniqueIdentifier,
        id
      );

      const setParts = [];

      for (const field of updates) {
        let type = sql.NVarChar;

        if (field === "unit_price") {
          type = sql.Decimal(10, 2);
        }

        if (field === "reorder_level") {
          type = sql.Int;
        }

        if (field === "status") {
          type = sql.NVarChar(20);
        }

        let value = req.body[field];

        if (
          field === "name" ||
          field === "category"
        ) {
          value =
            value === null
              ? null
              : String(value).trim();
        }

        if (field === "status") {
          value = String(value);
        }

        request.input(
          field,
          type,
          value
        );

        setParts.push(
          `${field} = @${field}`
        );
      }

      const result = await request.query(`
        UPDATE medicines
        SET ${setParts.join(", ")}
        OUTPUT INSERTED.*
        WHERE id = @id
      `);

      if (!result.recordset[0]) {
        return res.status(404).json({
          error: "Medicine not found.",
        });
      }

      res.json(result.recordset[0]);
    } catch (err) {
      console.error(err);

      res.status(500).json({
        error: "Failed to update medicine.",
      });
    }
  }
);


// ============================================================
// GET /api/pharmacy/customers
//
// Admin / Pharmacist
//
// Returns pharmacy customers together with:
// - total number of purchases
// - total amount spent
// - last purchase date
//
// This does not expose sensitive medical information.
// ============================================================

router.get(
  "/customers",
  verifyToken,
  requireRole("admin", "pharmacist"),
  async (req, res) => {
    try {
      const pool = await getPool();

      const result =
        await pool.request().query(`
          SELECT
            c.id,
            c.customer_code,
            c.full_name,
            c.phone,
            c.email,
            c.created_at,
            'WALK-IN / PHYSICAL' AS channel,
            COUNT(s.id) AS purchase_count,
            ISNULL(
              SUM(s.total_amount),
              0
            ) AS total_spent,
            MAX(s.created_at) AS last_purchase_at
          FROM pharmacy_customers c
          LEFT JOIN pharmacy_sales s
            ON s.customer_id = c.id
          GROUP BY
            c.id,
            c.customer_code,
            c.full_name,
            c.phone,
            c.email,
            c.created_at

          UNION ALL

          SELECT
            o.id,
            o.order_code AS customer_code,
            o.customer_name AS full_name,
            o.customer_phone AS phone,
            o.customer_email AS email,
            o.created_at,
            'ONLINE' AS channel,
            1 AS purchase_count,
            o.total_amount AS total_spent,
            o.created_at AS last_purchase_at
          FROM pharmacy_online_orders o
          WHERE o.status != 'cancelled'
            AND NOT EXISTS (
              SELECT 1 FROM pharmacy_customers pc
              WHERE (pc.phone = o.customer_phone AND o.customer_phone IS NOT NULL AND o.customer_phone != '')
                 OR (pc.email = o.customer_email AND o.customer_email IS NOT NULL AND o.customer_email != '')
            )

          ORDER BY
            full_name
        `);

      res.json(result.recordset);
    } catch (err) {
      console.error(err);

      res.status(500).json({
        error:
          "Failed to load pharmacy customers.",
      });
    }
  }
);

// ============================================================
// GET /api/pharmacy/prescription-patients
//
// Admin / Pharmacist
//
// Returns active hospital patients who have a doctor-issued
// prescription, regardless of which doctor issued it.
//
// Also returns the medicines from the patient's latest
// prescription so the pharmacy POS can auto-fill them.
// ============================================================

router.get(
  "/prescription-patients",
  verifyToken,
  requireRole("admin", "pharmacist"),
  async (req, res) => {
    try {
      const pool = await getPool();

      const result = await pool.request().query(`
        WITH LatestPrescriptions AS (
          SELECT
            pr.id AS prescription_id,
            pr.patient_id,
            pr.doctor_id,
            pr.created_at AS prescription_date,

            ROW_NUMBER() OVER (
              PARTITION BY pr.patient_id
              ORDER BY pr.created_at DESC
            ) AS rn

          FROM prescriptions pr
        )

        SELECT
          p.id,
          p.patient_code,
          p.full_name,
          p.phone,
          p.email,

          lp.prescription_id,
          lp.prescription_date,

          d.id AS doctor_id,
          d.full_name AS doctor_name,
          d.specialization AS doctor_specialization,

          pd.id AS prescription_detail_id,
          pd.medicine_name,
          pd.quantity AS prescribed_quantity,
          pd.dosage,
          pd.duration,

          m.id AS medicine_id,
          m.name AS inventory_medicine_name,
          m.unit_price

        FROM LatestPrescriptions lp

        INNER JOIN patients p
          ON p.id = lp.patient_id

        INNER JOIN doctors d
          ON d.id = lp.doctor_id

        LEFT JOIN prescription_details pd
          ON pd.prescription_id = lp.prescription_id

        LEFT JOIN medicines m
  ON REPLACE(
       REPLACE(
         REPLACE(
           REPLACE(
             LOWER(LTRIM(RTRIM(m.name))),
             ' ',
             ''
           ),
           '-',
           ''
         ),
         '_',
         ''
       ),
       '.',
       ''
     )
     =
     REPLACE(
       REPLACE(
         REPLACE(
           REPLACE(
             LOWER(LTRIM(RTRIM(pd.medicine_name))),
             ' ',
             ''
           ),
           '-',
           ''
         ),
         '_',
         ''
       ),
       '.',
       ''
     )

        WHERE lp.rn = 1
          AND p.status = 'active'
          AND d.status = 'active'

        ORDER BY
          p.full_name,
          pd.id
      `);

      // Group prescription medicines under each patient.
      const patients = new Map();

      for (const row of result.recordset) {
        if (!patients.has(row.id)) {
          patients.set(row.id, {
            id: row.id,
            patient_code: row.patient_code,
            full_name: row.full_name,
            phone: row.phone,
            email: row.email,

            prescription_id: row.prescription_id,
            prescription_date: row.prescription_date,

            doctor_id: row.doctor_id,
            doctor_name: row.doctor_name,
            doctor_specialization:
              row.doctor_specialization,

            medicines: [],
          });
        }

        const patient = patients.get(row.id);

        if (row.prescription_detail_id) {
          patient.medicines.push({
            prescription_detail_id:
              row.prescription_detail_id,

            medicine_name:
              row.medicine_name,

            prescribed_quantity:
              row.prescribed_quantity,

            dosage:
              row.dosage,

            duration:
              row.duration,

            medicine_id:
              row.medicine_id,

            inventory_medicine_name:
              row.inventory_medicine_name,

            unit_price:
              row.unit_price,
          });
        }
      }

      res.json(Array.from(patients.values()));
    } catch (err) {
      console.error(err);

      res.status(500).json({
        error:
          "Failed to load prescription patients.",
      });
    }
  }
);

// ============================================================
// GET /api/pharmacy/sales
//
// Admin / Pharmacist
//
// Returns pharmacy sales history together with:
// - customer
// - pharmacist
// - receipt
// - email status
// ============================================================

router.get(
  "/sales",
  verifyToken,
  requireRole("admin", "pharmacist"),
  async (req, res) => {
    try {
      const pool = await getPool();

      const result =
        await pool.request().query(`
          SELECT
            s.id,
            s.sale_code,
            s.sale_type,
            s.total_amount,
            s.created_at,

            c.full_name AS customer_name,
            c.phone AS customer_phone,
            c.email AS customer_email,

            d.full_name AS referring_doctor,

            u.full_name AS sold_by,

            r.receipt_code,
            r.email_status,
            r.emailed_at

          FROM pharmacy_sales s

          LEFT JOIN pharmacy_customers c
            ON c.id = s.customer_id

            LEFT JOIN doctors d
            ON d.id = s.doctor_id

          LEFT JOIN staff_users u
            ON u.id = s.sold_by

          LEFT JOIN receipts r
            ON r.sale_id = s.id

          ORDER BY
            s.created_at DESC
        `);

      res.json(result.recordset);
    } catch (err) {
      console.error(err);

      res.status(500).json({
        error:
          "Failed to load pharmacy sales.",
      });
    }
  }
);


// ============================================================
// POST /api/pharmacy/sales
//
// Admin / Pharmacist
//
// Records a pharmacy sale, creates/updates the pharmacy
// customer, deducts stock, creates a receipt and sends the
// receipt by email when an email address is available.
// ============================================================

router.post(
  "/sales",
  verifyToken,
  requireRole("admin", "pharmacist"),
  async (req, res) => {
    const {
      customer,
      patient_id = null,
      sale_type = "walk_in",
      items = [],
    } = req.body;

    if (!items.length) {
      return res.status(400).json({
        error:
          "At least one item is required.",
      });
    }

    const pool = await getPool();
    const transaction =
      new sql.Transaction(pool);

    try {
            await transaction.begin();

      // --------------------------------------------------------
      // Find referring doctor for prescription-based sales.
      // Walk-in sales do not have a referring doctor.
      // --------------------------------------------------------

      let doctorId = null;

      if (sale_type === "prescription") {
        if (!patient_id) {
          throw new Error(
            "Patient ID is required for a prescription sale."
          );
        }

        const prescriptionResult =
          await new sql.Request(transaction)
            .input(
              "patient_id",
              sql.UniqueIdentifier,
              patient_id
            )
            .query(`
              SELECT TOP 1
                doctor_id
              FROM prescriptions
              WHERE patient_id = @patient_id
              ORDER BY created_at DESC
            `);

        const prescription =
          prescriptionResult.recordset[0];

        if (!prescription) {
          throw new Error(
            "No hospital prescription was found for this patient."
          );
        }

        doctorId = prescription.doctor_id;
      }

      // --------------------------------------------------------
      // Find existing pharmacy customer or create a new one.
      // --------------------------------------------------------

      let customerId = null;
      if (customer && (customer.full_name || customer.phone || customer.email)) {
        let existingCust = null;
        if (customer.phone && String(customer.phone).trim()) {
          const res = await new sql.Request(transaction)
            .input("phone", sql.NVarChar, String(customer.phone).trim())
            .query("SELECT TOP 1 id FROM pharmacy_customers WHERE phone = @phone");
          existingCust = res.recordset[0];
        }
        if (!existingCust && customer.email && String(customer.email).trim()) {
          const res2 = await new sql.Request(transaction)
            .input("email", sql.NVarChar, String(customer.email).trim())
            .query("SELECT TOP 1 id FROM pharmacy_customers WHERE email = @email");
          existingCust = res2.recordset[0];
        }

        if (existingCust) {
          customerId = existingCust.id;
        } else {
          const newCustRes = await new sql.Request(transaction)
            .input("customer_code", sql.NVarChar, shortCode("C"))
            .input("full_name", sql.NVarChar, String(customer.full_name || "Walk-in Customer").trim())
            .input("phone", sql.NVarChar, customer.phone ? String(customer.phone).trim() : null)
            .input("email", sql.NVarChar, customer.email ? String(customer.email).trim() : null)
            .query(`
              INSERT INTO pharmacy_customers (customer_code, full_name, phone, email)
              OUTPUT INSERTED.id
              VALUES (@customer_code, @full_name, @phone, @email)
            `);
          customerId = newCustRes.recordset[0].id;
        }
      }

      // --------------------------------------------------------
      // Calculate sale total.
      // --------------------------------------------------------

      const totalAmount = items.reduce(
        (sum, item) =>
          sum +
          Number(item.quantity) *
            Number(item.unit_price),
        0
      );

      // --------------------------------------------------------
      // Create sale.
      // --------------------------------------------------------

      const saleResult =
        await new sql.Request(
          transaction
        )
          .input(
            "sale_code",
            sql.NVarChar,
            shortCode("S")
          )
          .input(
            "customer_id",
            sql.UniqueIdentifier,
            customerId
          )
          .input(
            "patient_id",
            sql.UniqueIdentifier,
            patient_id
          )

         .input(
            "doctor_id",
            sql.UniqueIdentifier,
            doctorId
          )
          .input(
            "sale_type",
            sql.NVarChar,
            sale_type
          )
          .input(
            "total_amount",
            sql.Decimal(12, 2),
            totalAmount
          )
          .input(
            "sold_by",
            sql.UniqueIdentifier,
            req.user.staffUserId
          )
          .query(`
            INSERT INTO pharmacy_sales
            (
              sale_code,
              customer_id,
              patient_id,
              doctor_id,
              sale_type,
              total_amount,
              sold_by
            )
            OUTPUT INSERTED.*
            VALUES
            (
              @sale_code,
              @customer_id,
              @patient_id,
              @doctor_id,
              @sale_type,
              @total_amount,
              @sold_by
            )
          `);

      const sale =
        saleResult.recordset[0];

      // --------------------------------------------------------
      // Save sale items and deduct stock.
      // --------------------------------------------------------

      const savedItems = [];

      for (const item of items) {
        // Check medicine status before selling.
        const medicineStatus =
          await new sql.Request(
            transaction
          )
            .input(
              "medicine_id",
              sql.UniqueIdentifier,
              item.medicine_id
            )
            .query(`
              SELECT
                id,
                name,
                status
              FROM medicines
              WHERE id = @medicine_id
            `);

        const medicine =
          medicineStatus.recordset[0];

        if (!medicine) {
          throw new Error(
            "Medicine not found."
          );
        }

        if (medicine.status !== "active") {
          throw new Error(
            `${medicine.name} is inactive and cannot be sold.`
          );
        }

        // ------------------------------------------------------
        // Save sale item.
        // ------------------------------------------------------

        await new sql.Request(
          transaction
        )
          .input(
            "sale_id",
            sql.UniqueIdentifier,
            sale.id
          )
          .input(
            "medicine_id",
            sql.UniqueIdentifier,
            item.medicine_id
          )
          .input(
            "quantity",
            sql.Int,
            item.quantity
          )
          .input(
            "unit_price",
            sql.Decimal(10, 2),
            item.unit_price
          )
          .query(`
            INSERT INTO medicine_issues
            (
              sale_id,
              medicine_id,
              quantity,
              unit_price
            )
            VALUES
            (
              @sale_id,
              @medicine_id,
              @quantity,
              @unit_price
            )
          `);

        // ------------------------------------------------------
        // Decrement the oldest available batch first.
        // ------------------------------------------------------

        // Decrement using FEFO across available batches
        await deductBatchesFEFO(transaction, item.medicine_id, item.quantity, medicine.name);

        savedItems.push({
          medicine_name:
            medicine.name,
          quantity:
            item.quantity,
          unit_price:
            item.unit_price,
          line_total:
            item.quantity *
            item.unit_price,
        });
      }

      // --------------------------------------------------------
      // Create receipt.
      // --------------------------------------------------------

      const receiptCode =
        shortCode("R");

      await new sql.Request(
        transaction
      )
        .input(
          "sale_id",
          sql.UniqueIdentifier,
          sale.id
        )
        .input(
          "receipt_code",
          sql.NVarChar,
          receiptCode
        )
        .query(`
          INSERT INTO receipts
          (
            sale_id,
            receipt_code
          )
          VALUES
          (
            @sale_id,
            @receipt_code
          )
        `);

      await transaction.commit();

      // --------------------------------------------------------
      // Email receipt.
      // --------------------------------------------------------

      // --------------------------------------------------------
      // Email receipt (Decoupled: failure does NOT affect sale)
      // --------------------------------------------------------

      let emailResult = { status: "not_sent" };

      const cleanCustomerEmail = customer?.email ? String(customer.email).trim() : "";
      if (cleanCustomerEmail) {
        try {
          emailResult = await sendReceiptEmail({
            customer: {
              ...customer,
              email: cleanCustomerEmail,
            },
            sale,
            items: savedItems,
            receiptCode,
          });
        } catch (emailErr) {
          console.error("sendReceiptEmail error:", emailErr.message);
          emailResult = { status: "failed", error: emailErr.message };
        }
      }

      const validReceiptStatuses = ["sent", "failed", "not_sent"];
      const finalReceiptStatus = validReceiptStatuses.includes(emailResult?.status)
        ? emailResult.status
        : "not_sent";

      try {
        const pool2 = await getPool();
        await pool2
          .request()
          .input("sale_id", sql.UniqueIdentifier, sale.id)
          .input("status", sql.NVarChar, finalReceiptStatus)
          .query(`
            UPDATE receipts
            SET
              email_status = @status,
              emailed_at =
                CASE
                  WHEN @status = 'sent'
                  THEN SYSUTCDATETIME()
                  ELSE NULL
                END
            WHERE sale_id = @sale_id
          `);
      } catch (receiptDbErr) {
        console.warn("Failed to update receipt email_status in DB:", receiptDbErr.message);
      }

      res.status(201).json({
        sale,
        receiptCode,
        emailStatus: finalReceiptStatus,
      });
    } catch (err) {
      try {
        await transaction.rollback();
      } catch {}

      console.error(err);

      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : "Failed to record sale.",
      });
    }
  }
);

// ============================================================
// PUBLIC: GET /api/pharmacy/catalog
// Browse medicines with stock availability for online pharmacy shop
// ============================================================
router.get("/catalog", async (req, res) => {
  try {
    const pool = await getPool();

    const result = await pool.request().query(`
      SELECT
        m.id,
        m.name,
        m.category,
        m.unit_price,
        m.reorder_level,
        ISNULL(SUM(b.quantity), 0) AS in_stock
      FROM medicines m
      LEFT JOIN medicine_batches b
        ON b.medicine_id = m.id
      WHERE m.status = 'active'
      GROUP BY
        m.id,
        m.name,
        m.category,
        m.unit_price,
        m.reorder_level
      ORDER BY m.name
    `);

    res.json(result.recordset);
  } catch (err) {
    console.error("Failed to load pharmacy catalog:", err);
    res.status(500).json({ error: "Failed to load pharmacy catalog." });
  }
});

// ============================================================
// PUBLIC: POST /api/pharmacy/orders
// Place an online pharmacy customer order (Cash on Delivery)
// ============================================================
router.post("/orders", async (req, res) => {
  const {
    customer_name,
    customer_phone,
    customer_email = null,
    delivery_address,
    notes = null,
    items = [],
  } = req.body;

  if (!customer_name || !customer_phone || !delivery_address) {
    return res.status(400).json({
      error: "Customer name, phone number, and delivery address are required.",
    });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      error: "Please select at least one medicine to place an order.",
    });
  }

  for (const item of items) {
    if (!item.medicine_id || !item.quantity || Number(item.quantity) <= 0) {
      return res.status(400).json({
        error: "All order items must have a valid medicine and positive quantity.",
      });
    }
  }

  const pool = await getPool();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const medicineIds = items.map((i) => i.medicine_id.replace(/'/g, ""));
    const priceRequest = new sql.Request(transaction);
    const medicinesResult = await priceRequest.query(`
      SELECT id, name, unit_price
      FROM medicines
      WHERE id IN ('${medicineIds.join("','")}')
    `);

    const medicineMap = new Map();
    for (const med of medicinesResult.recordset) {
      medicineMap.set(med.id.toLowerCase(), med);
    }

    let totalAmount = 0;
    const validatedItems = [];

    for (const item of items) {
      const med = medicineMap.get(item.medicine_id.toLowerCase());
      if (!med) {
        throw new Error(`Medicine record not found for ID: ${item.medicine_id}`);
      }
      const qty = Number(item.quantity);
      const price = Number(med.unit_price);
      const lineTotal = qty * price;
      totalAmount += lineTotal;

      validatedItems.push({
        medicine_id: med.id,
        medicine_name: med.name,
        quantity: qty,
        unit_price: price,
        line_total: lineTotal,
      });
    }

    const orderCode = shortCode("ORD");
    const orderRequest = new sql.Request(transaction);
    const orderResult = await orderRequest
      .input("order_code", sql.NVarChar, orderCode)
      .input("customer_name", sql.NVarChar, customer_name.trim())
      .input("customer_phone", sql.NVarChar, customer_phone.trim())
      .input("customer_email", sql.NVarChar, customer_email ? customer_email.trim() : null)
      .input("delivery_address", sql.NVarChar, delivery_address.trim())
      .input("notes", sql.NVarChar, notes ? notes.trim() : null)
      .input("total_amount", sql.Decimal(12, 2), totalAmount)
      .query(`
        INSERT INTO pharmacy_online_orders (
          order_code, customer_name, customer_phone, customer_email,
          delivery_address, notes, total_amount, status
        )
        OUTPUT INSERTED.*
        VALUES (
          @order_code, @customer_name, @customer_phone, @customer_email,
          @delivery_address, @notes, @total_amount, 'confirmed'
        )
      `);

    const order = orderResult.recordset[0];

    for (const item of validatedItems) {
      const itemRequest = new sql.Request(transaction);
      await itemRequest
        .input("order_id", sql.UniqueIdentifier, order.id)
        .input("medicine_id", sql.UniqueIdentifier, item.medicine_id)
        .input("medicine_name", sql.NVarChar, item.medicine_name)
        .input("quantity", sql.Int, item.quantity)
        .input("unit_price", sql.Decimal(10, 2), item.unit_price)
        .input("line_total", sql.Decimal(12, 2), item.line_total)
        .query(`
          INSERT INTO pharmacy_online_order_items (
            order_id, medicine_id, medicine_name, quantity, unit_price, line_total
          )
          VALUES (
            @order_id, @medicine_id, @medicine_name, @quantity, @unit_price, @line_total
          )
        `);

      // Deduct online order items from central inventory pool (FEFO)
      await deductBatchesFEFO(transaction, item.medicine_id, item.quantity, item.medicine_name);
    }

    await transaction.commit();

    // Send order confirmation email asynchronously
    sendOnlinePharmacyOrderEmail({
      order,
      items: validatedItems,
      customerEmail: customer_email,
      customerName: customer_name,
    }).catch((err) => console.error("Async online order email failed:", err.message));

    res.status(201).json({
      order: {
        ...order,
        items: validatedItems,
      },
      message: "Order placed successfully! Payment will be collected in cash upon delivery.",
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch {}
    console.error("Failed to place online pharmacy order:", err);
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to place pharmacy order.",
    });
  }
});

// ============================================================
// STAFF: GET /api/pharmacy/orders
// List online customer orders (Admin / Pharmacist)
// ============================================================
router.get(
  "/orders",
  verifyToken,
  requireRole("admin", "pharmacist"),
  async (req, res) => {
    const { status, search } = req.query;

    try {
      const pool = await getPool();
      let query = `
        SELECT
          o.id,
          o.order_code,
          o.customer_name,
          o.customer_phone,
          o.customer_email,
          o.delivery_address,
          o.notes,
          o.total_amount,
          o.status,
          o.created_at,
          o.updated_at,
          COUNT(i.id) AS items_count
        FROM pharmacy_online_orders o
        LEFT JOIN pharmacy_online_order_items i ON i.order_id = o.id
        WHERE 1=1
      `;

      if (status && status !== "all") {
        query += ` AND o.status = '${status.replace(/'/g, "")}'`;
      }
      if (search && search.trim()) {
        const clean = search.trim().replace(/'/g, "");
        query += ` AND (
          o.customer_name LIKE '%${clean}%'
          OR o.customer_phone LIKE '%${clean}%'
          OR o.order_code LIKE '%${clean}%'
        )`;
      }

      query += `
        GROUP BY
          o.id, o.order_code, o.customer_name, o.customer_phone, o.customer_email,
          o.delivery_address, o.notes, o.total_amount, o.status, o.created_at, o.updated_at
        ORDER BY o.created_at DESC
      `;

      const result = await pool.request().query(query);
      res.json(result.recordset);
    } catch (err) {
      console.error("Failed to list online orders:", err);
      res.status(500).json({ error: "Failed to load online orders." });
    }
  }
);

// ============================================================
// STAFF: GET /api/pharmacy/orders/:id
// Get single online order with items (Admin / Pharmacist)
// ============================================================
router.get(
  "/orders/:id",
  verifyToken,
  requireRole("admin", "pharmacist"),
  async (req, res) => {
    try {
      const pool = await getPool();
      const orderResult = await pool
        .request()
        .input("id", sql.UniqueIdentifier, req.params.id)
        .query("SELECT * FROM pharmacy_online_orders WHERE id = @id");

      const order = orderResult.recordset[0];
      if (!order) {
        return res.status(404).json({ error: "Order not found." });
      }

      const itemsResult = await pool
        .request()
        .input("orderId", sql.UniqueIdentifier, order.id)
        .query("SELECT * FROM pharmacy_online_order_items WHERE order_id = @orderId");

      res.json({
        ...order,
        items: itemsResult.recordset,
      });
    } catch (err) {
      console.error("Failed to load order details:", err);
      res.status(500).json({ error: "Failed to load order details." });
    }
  }
);

// ============================================================
// STAFF: PATCH /api/pharmacy/orders/:id/status
// Update order status: pending -> confirmed -> ready -> completed / cancelled
// ============================================================
router.patch(
  "/orders/:id/status",
  verifyToken,
  requireRole("admin", "pharmacist"),
  async (req, res) => {
    const { status } = req.body;
    const allowed = ["pending", "confirmed", "ready", "completed", "cancelled"];

    if (!allowed.includes(status)) {
      return res.status(400).json({ error: "Invalid order status value." });
    }

    const pool = await getPool();
    const transaction = new sql.Transaction(pool);

    try {
      await transaction.begin();

      // Check current status
      const existingReq = new sql.Request(transaction);
      const existingRes = await existingReq
        .input("id", sql.UniqueIdentifier, req.params.id)
        .query(`SELECT id, status FROM pharmacy_online_orders WHERE id = @id`);

      const existingOrder = existingRes.recordset[0];
      if (!existingOrder) {
        await transaction.rollback();
        return res.status(404).json({ error: "Order not found." });
      }

      if (existingOrder.status === "cancelled" && status !== "cancelled") {
        await transaction.rollback();
        return res.status(400).json({ error: "Cannot reopen a cancelled order." });
      }

      // If transitioning to cancelled from non-cancelled, restock all items back to batches
      if (existingOrder.status !== "cancelled" && status === "cancelled") {
        const itemsReq = new sql.Request(transaction);
        const itemsRes = await itemsReq
          .input("order_id", sql.UniqueIdentifier, req.params.id)
          .query(`SELECT medicine_id, quantity FROM pharmacy_online_order_items WHERE order_id = @order_id`);

        for (const it of itemsRes.recordset) {
          await restockBatches(transaction, it.medicine_id, Number(it.quantity));
        }
      }

      const updateReq = new sql.Request(transaction);
      const result = await updateReq
        .input("id", sql.UniqueIdentifier, req.params.id)
        .input("status", sql.NVarChar, status)
        .query(`
          UPDATE pharmacy_online_orders
          SET status = @status, updated_at = SYSUTCDATETIME()
          OUTPUT INSERTED.*
          WHERE id = @id
        `);

      await transaction.commit();
      res.json(result.recordset[0]);
    } catch (err) {
      try {
        await transaction.rollback();
      } catch (_) {}
      console.error("Failed to update order status:", err);
      res.status(500).json({ error: "Failed to update order status." });
    }
  }
);

module.exports = router;