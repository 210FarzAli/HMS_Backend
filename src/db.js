const sql = require("mssql/msnodesqlv8");
require("dotenv").config();

const config = {
  connectionString:
    "Driver={ODBC Driver 18 for SQL Server};" +
    "Server=DESKTOP-PE7VJ2V\\SQLEXPRESS;" +
    "Database=SmartHospitalDB;" +
    "Trusted_Connection=Yes;" +
    "Encrypt=Yes;" +
    "TrustServerCertificate=Yes;",

  options: {
    useUTC: true,
  },

  connectionTimeout: 10000,
  requestTimeout: 10000,
};

let poolPromise;

function getPool() {
  if (!poolPromise) {
    console.log("\nConnecting to SQL Server...");
    console.log("Server: DESKTOP-PE7VJ2V\\SQLEXPRESS");
    console.log("Database: SmartHospitalDB");
    console.log("Authentication: Windows Authentication");
    console.log("ODBC Driver: ODBC Driver 18 for SQL Server");

    const pool = new sql.ConnectionPool(config);

    pool.on("error", (err) => {
      console.error("\n========== SQL POOL ERROR ==========");
      console.error(err);
      console.error("====================================\n");

      poolPromise = null;
    });

    poolPromise = pool
      .connect()
      .then((connectedPool) => {
        console.log(
          'Connected to SQL Server database "SmartHospitalDB" successfully.'
        );

        return connectedPool;
      })
      .catch((err) => {
        poolPromise = null;

        console.error(
          "\n========== SQL SERVER CONNECTION FAILED =========="
        );
        console.error("Name:", err?.name);
        console.error("Message:", err?.message);
        console.error("Code:", err?.code);
        console.error("Original error:", err?.originalError);
        console.error("Full error:", err);
        console.error("==================================================\n");

        throw err;
      });
  }

  return poolPromise;
}

module.exports = {
  sql,
  getPool,
};