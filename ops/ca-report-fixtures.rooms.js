"use strict";

const { randomUUID } = require("node:crypto");
const { TARGET_ROOM_COUNT } = require("./ca-report-fixtures.constants");
const { money } = require("./ca-report-fixtures.values");

async function seedRooms(runner, manifest) {
  const roomRows = await runner.query(
    "SELECT id, room_number, room_type, capacity, base_nightly_rate FROM rooms " +
      "ORDER BY room_number, id FOR UPDATE",
  );
  if (roomRows.length > TARGET_ROOM_COUNT) {
    throw new Error(
      `The database already has ${roomRows.length} rooms; exactly ${TARGET_ROOM_COUNT} total rooms were requested.`,
    );
  }
  const usedNumbers = new Set(roomRows.map((room) => room.room_number));
  let candidate = 101;
  while (roomRows.length < TARGET_ROOM_COUNT) {
    while (usedNumbers.has(String(candidate))) candidate += 1;
    const room = {
      id: randomUUID(),
      room_number: String(candidate),
      room_type: ["Standard", "Deluxe", "Family"][roomRows.length % 3],
      capacity: 2 + (roomRows.length % 3),
      base_nightly_rate: money((1800 + roomRows.length * 275) * 100),
    };
    const now = new Date();
    await runner.query(
      "INSERT INTO rooms (id, room_number, room_type, capacity, base_nightly_rate, is_active, created_at, " +
        "updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
      [room.id, room.room_number, room.room_type, room.capacity, room.base_nightly_rate, now, now],
    );
    roomRows.push(room);
    manifest.rooms.push(room.id);
    usedNumbers.add(room.room_number);
    candidate += 1;
  }
  return roomRows;
}

module.exports = { seedRooms };
