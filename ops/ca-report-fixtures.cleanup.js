"use strict";

const fs = require("node:fs");

function chunks(values, size = 200) {
  const result = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}
async function deleteIds(runner, table, column, ids) {
  for (const group of chunks(ids || [])) {
    if (group.length)
      await runner.query(`DELETE FROM \`${table}\` WHERE \`${column}\` IN (${group.map(() => "?").join(",")})`, group);
  }
}
async function cleanup(db, config, manifestPath) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.database !== config.database.database || !/^(CAFIX|LOAD)/.test(String(manifest.marker)))
    throw new Error("The cleanup manifest does not match this database.");
  const runner = db.createQueryRunner();
  await runner.connect();
  await runner.startTransaction("SERIALIZABLE");
  try {
    await deleteIds(runner, "invoice_bookings", "invoice_id", manifest.invoices);
    await deleteIds(runner, "issued_invoices", "id", manifest.invoices);
    await deleteIds(runner, "payments", "id", manifest.payments);
    await deleteIds(runner, "booking_nightly_rates", "booking_id", manifest.bookings);
    await deleteIds(runner, "bookings", "id", manifest.bookings);
    await deleteIds(runner, "rooms", "id", manifest.rooms);
    await deleteIds(runner, "guests", "id", manifest.guests);
    for (const [fy, state] of Object.entries(manifest.counters || {})) {
      const current = await runner.query(
        "SELECT last_sequence FROM invoice_fy_counters WHERE financial_year = ? FOR UPDATE",
        [fy],
      );
      const later = await runner.query(
        "SELECT COUNT(*) AS n FROM issued_invoices WHERE financial_year = ? AND sequence_number > ?",
        [fy, state.fixtureSequence],
      );
      if (current[0] && Number(current[0].last_sequence) === state.fixtureSequence && Number(later[0].n) === 0) {
        if (state.existed)
          await runner.query(
            "UPDATE invoice_fy_counters SET last_sequence = ?, updated_at = ? WHERE financial_year = ?",
            [state.previousSequence, state.previousUpdatedAt ? new Date(state.previousUpdatedAt) : new Date(), fy],
          );
        else await runner.query("DELETE FROM invoice_fy_counters WHERE financial_year = ?", [fy]);
      }
    }
    await runner.commitTransaction();
    return manifest.counts;
  } catch (error) {
    await runner.rollbackTransaction();
    throw error;
  } finally {
    await runner.release();
  }
}

module.exports = { cleanup };
