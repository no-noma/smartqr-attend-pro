const express = require("express");
const cors = require("cors");
const QRCode = require("qrcode");
const fs = require("fs");
const path = require("path");
const students = require("./data/students");

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_DIR = path.join(__dirname, "data");
const ATTENDANCE_FILE = path.join(DATA_DIR, "attendance.json");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(ATTENDANCE_FILE)) {
  fs.writeFileSync(ATTENDANCE_FILE, JSON.stringify([], null, 2), "utf8");
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function getAlmatyNow() {
  const now = new Date();
  const formatted = now.toLocaleString("en-CA", {
    timeZone: "Asia/Almaty",
    hour12: false
  });
  const [datePart, timePart] = formatted.split(", ");
  const [hh, mm] = timePart.split(":").map(Number);
  return {
    date: datePart,
    timeString: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
    minutes: hh * 60 + mm
  };
}

function fmtMin(totalMin) {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function buildShiftTimeline(shiftStartMin) {
  const p1Start = shiftStartMin;
  const p1BStart = p1Start + 50;
  const br1Start = p1Start + 95;

  const p2Start = br1Start + 10;
  const p2BStart = p2Start + 50;
  const br2Start = p2Start + 95;

  const p3Start = br2Start + 20;
  const p3BStart = p3Start + 50;
  const dayEnd = p3Start + 95;

  return {
    dayStart: shiftStartMin,
    dayEnd,
    slots: [
      { id: "P1A", type: "pair", pairNo: 1, title: "1-пар (1-бөлім, 45 мин)", start: p1Start, end: p1Start + 45, pairStart: p1Start, graceMin: 10 },
      { id: "B1A", type: "break", pairNo: 1, title: "Пар ішіндегі үзіліс (5 мин)", start: p1Start + 45, end: p1BStart },
      { id: "P1B", type: "pair", pairNo: 1, title: "1-пар (2-бөлім, 45 мин)", start: p1BStart, end: br1Start, pairStart: p1Start, graceMin: 10 },
      { id: "BR1", type: "break", pairNo: 1, title: "1-пардан кейінгі үзіліс (10 мин)", start: br1Start, end: p2Start },

      { id: "P2A", type: "pair", pairNo: 2, title: "2-пар (1-бөлім, 45 мин)", start: p2Start, end: p2Start + 45, pairStart: p2Start, graceMin: 10 },
      { id: "B2A", type: "break", pairNo: 2, title: "Пар ішіндегі үзіліс (5 мин)", start: p2Start + 45, end: p2BStart },
      { id: "P2B", type: "pair", pairNo: 2, title: "2-пар (2-бөлім, 45 мин)", start: p2BStart, end: br2Start, pairStart: p2Start, graceMin: 10 },
      { id: "BR2", type: "break", pairNo: 2, title: "2-пардан кейінгі үзіліс (20 мин)", start: br2Start, end: p3Start },

      { id: "P3A", type: "pair", pairNo: 3, title: "3-пар (1-бөлім, 45 мин)", start: p3Start, end: p3Start + 45, pairStart: p3Start, graceMin: 10 },
      { id: "B3A", type: "break", pairNo: 3, title: "Пар ішіндегі үзіліс (5 мин)", start: p3Start + 45, end: p3BStart },
      { id: "P3B", type: "pair", pairNo: 3, title: "3-пар (2-бөлім, 45 мин)", start: p3BStart, end: dayEnd, pairStart: p3Start, graceMin: 10 }
    ]
  };
}

const SHIFTS = {
  1: { key: 1, label: "1-смена (08:00 – 13:15)", ...buildShiftTimeline(8 * 60) },
  2: { key: 2, label: "2-смена (13:30 – 18:45)", ...buildShiftTimeline(13 * 60 + 30) }
};

let selectedShiftMode = "AUTO";

function resolveActiveShift(minutes) {
  if (selectedShiftMode === 1 || selectedShiftMode === 2) {
    return SHIFTS[selectedShiftMode];
  }
  return minutes <= 13 * 60 + 20 ? SHIFTS[1] : SHIFTS[2];
}

function evaluateSchedule(minutes) {
  const shift = resolveActiveShift(minutes);

  if (minutes < shift.dayStart) {
    return {
      canMark: false,
      status: "BEFORE_CLASS",
      shiftKey: shift.key,
      shiftLabel: shift.label,
      message: `Сабақ әлі басталған жоқ (${fmtMin(shift.dayStart)})`,
      detail: `${shift.label} бойынша белгілеу ${fmtMin(shift.dayStart)}-де ашылады.`
    };
  }

  if (minutes > shift.dayEnd) {
    return {
      canMark: false,
      status: "ENDED",
      shiftKey: shift.key,
      shiftLabel: shift.label,
      message: "Сабақ уақытысы бітті",
      detail: `${shift.label} уақыты (${fmtMin(shift.dayStart)}–${fmtMin(shift.dayEnd)}) аяқталды.`
    };
  }

  for (const slot of shift.slots) {
    if (minutes >= slot.start && minutes < slot.end) {
      if (slot.type === "break") {
        return {
          canMark: false,
          status: "BREAK",
          shiftKey: shift.key,
          shiftLabel: shift.label,
          pairNo: slot.pairNo,
          message: "Үзіліс уақыты",
          detail: `${slot.title} (${fmtMin(slot.start)}–${fmtMin(slot.end)}).`
        };
      }

      const elapsed = minutes - slot.pairStart;
      const isLate = elapsed > slot.graceMin;
      return {
        canMark: true,
        status: isLate ? "LATE" : "PRESENT",
        shiftKey: shift.key,
        shiftLabel: shift.label,
        pairNo: slot.pairNo,
        pairLabel: `${slot.pairNo}-пар`,
        message: isLate ? "Кешіккені" : "Келгені",
        detail: `${shift.label} • ${slot.pairNo}-пар • ${isLate ? "10 минуттан асты" : "Алғашқы 10 минут ішінде"}`
      };
    }
  }

  return {
    canMark: false,
    status: "ENDED",
    shiftKey: shift.key,
    shiftLabel: shift.label,
    message: "Сабақ уақытысы бітті",
    detail: `${shift.label} аяқталды.`
  };
}

let writeQueue = Promise.resolve();

function readRecords() {
  try {
    const raw = fs.readFileSync(ATTENDANCE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function enqueueWrite(updaterFn) {
  writeQueue = writeQueue.then(() => {
    const current = readRecords();
    const result = updaterFn(current);
    fs.writeFileSync(ATTENDANCE_FILE, JSON.stringify(result.nextRecords, null, 2), "utf8");
    return result.payload;
  });
  return writeQueue;
}

let activeQrToken = "MINIMAL-QR-PERSISTENT-2026";

app.get("/api/health", (req, res) => {
  res.json({ ok: true, theme: "white-minimal" });
});

app.get("/api/schedule", (req, res) => {
  const now = getAlmatyNow();
  const statusInfo = evaluateSchedule(now.minutes);
  const shift = SHIFTS[statusInfo.shiftKey] || SHIFTS[1];

  res.json({
    date: now.date,
    serverTime: now.timeString,
    shiftMode: selectedShiftMode,
    activeShift: {
      key: shift.key,
      label: shift.label,
      start: fmtMin(shift.dayStart),
      end: fmtMin(shift.dayEnd)
    },
    currentStatus: statusInfo,
    slots: shift.slots.map((s) => ({
      id: s.id,
      type: s.type,
      pairNo: s.pairNo,
      title: s.title,
      start: fmtMin(s.start),
      end: fmtMin(s.end),
      active: now.minutes >= s.start && now.minutes < s.end
    }))
  });
});

app.post("/api/shift", (req, res) => {
  const { shiftMode } = req.body || {};
  if (shiftMode === "AUTO" || shiftMode === 1 || shiftMode === 2 || shiftMode === "1" || shiftMode === "2") {
    selectedShiftMode = shiftMode === "AUTO" ? "AUTO" : Number(shiftMode);
    return res.json({ ok: true, shiftMode: selectedShiftMode });
  }
  return res.status(400).json({ error: "Қате смена таңдауы." });
});

app.get("/api/students", (req, res) => {
  const { group = "ALL", q = "" } = req.query;
  const query = String(q).trim().toLowerCase();

  const filtered = students.filter((s) => {
    const matchGroup = group === "ALL" || s.group === group;
    const matchQuery =
      !query ||
      s.name.toLowerCase().includes(query) ||
      s.id.toLowerCase().includes(query) ||
      s.group.toLowerCase().includes(query);
    return matchGroup && matchQuery;
  });

  res.json({
    total: filtered.length,
    groups: ["CS-26-01", "CS-26-02", "CS-26-03"],
    students: filtered
  });
});

app.get("/api/qr", async (req, res) => {
  try {
    const proto = req.headers["x-forwarded-proto"] || req.protocol || "http";
    const host = req.get("host");
    const scanUrl = `${proto}://${host}/?token=${encodeURIComponent(activeQrToken)}&from=qr`;

    const qrDataUrl = await QRCode.toDataURL(scanUrl, {
      width: 400,
      margin: 2,
      color: {
        dark: "#111827",
        light: "#ffffff"
      }
    });

    const now = getAlmatyNow();
    res.json({
      qrDataUrl,
      scanUrl,
      token: activeQrToken,
      serverTime: now.timeString,
      date: now.date,
      currentStatus: evaluateSchedule(now.minutes)
    });
  } catch {
    res.status(500).json({ error: "QR-код жасау кезінде қате шықты." });
  }
});

app.post("/api/qr/rotate", (req, res) => {
  activeQrToken = `MINIMAL-QR-${Date.now().toString(36).toUpperCase()}`;
  res.json({ ok: true, token: activeQrToken });
});

app.post("/api/attendance", async (req, res) => {
  const { studentId, token } = req.body || {};

  if (!studentId) {
    return res.status(400).json({ error: "Студентті таңдаңыз." });
  }

  if (token && token !== activeQrToken) {
    return res.status(400).json({ error: "QR-код жаңартылған. Жаңа QR-кодты сканерлеңіз." });
  }

  const student = students.find((s) => s.id === studentId);
  if (!student) {
    return res.status(404).json({ error: "Студент табылмады." });
  }

  const now = getAlmatyNow();
  const statusInfo = evaluateSchedule(now.minutes);

  if (!statusInfo.canMark) {
    return res.status(400).json({
      error: statusInfo.message,
      detail: statusInfo.detail,
      status: statusInfo.status
    });
  }

  try {
    const outcome = await enqueueWrite((records) => {
      const duplicate = records.find(
        (r) =>
          r.studentId === student.id &&
          r.date === now.date &&
          r.shiftKey === statusInfo.shiftKey &&
          r.pairNo === statusInfo.pairNo
      );

      if (duplicate) {
        return {
          nextRecords: records,
          payload: { duplicate }
        };
      }

      const record = {
        id: `ATT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        studentId: student.id,
        studentName: student.name,
        group: student.group,
        shiftKey: statusInfo.shiftKey,
        shiftLabel: statusInfo.shiftLabel,
        pairNo: statusInfo.pairNo,
        pairLabel: statusInfo.pairLabel,
        status: statusInfo.status,
        statusText: statusInfo.message,
        time: now.timeString,
        date: now.date
      };

      return {
        nextRecords: [record, ...records],
        payload: { record }
      };
    });

    if (outcome.duplicate) {
      return res.status(409).json({
        error: `${student.name} (${student.id}) ${statusInfo.pairLabel} үшін бұрын тіркелген (${outcome.duplicate.statusText} • ${outcome.duplicate.time}).`
      });
    }

    return res.status(201).json({
      ok: true,
      record: outcome.record
    });
  } catch {
    return res.status(500).json({ error: "Деректі сақтау кезінде қате шықты." });
  }
});

app.delete("/api/attendance/:id", async (req, res) => {
  const { id } = req.params;
  const deleted = await enqueueWrite((records) => {
    const nextRecords = records.filter((r) => r.id !== id);
    return { nextRecords, payload: nextRecords.length !== records.length };
  });

  if (!deleted) {
    return res.status(404).json({ error: "Жазба табылмады." });
  }
  return res.json({ ok: true });
});

app.get("/api/attendance", (req, res) => {
  const now = getAlmatyNow();
  const { group = "ALL", status = "ALL", date = now.date } = req.query;

  let dayRecords = readRecords().filter((r) => r.date === date);
  if (group !== "ALL") {
    dayRecords = dayRecords.filter((r) => r.group === group);
  }
  if (status !== "ALL") {
    dayRecords = dayRecords.filter((r) => r.status === status);
  }

  const totalStudents = group === "ALL" ? students.length : 25;
  const presentCount = dayRecords.filter((r) => r.status === "PRESENT").length;
  const lateCount = dayRecords.filter((r) => r.status === "LATE").length;
  const uniqueMarked = new Set(dayRecords.map((r) => r.studentId)).size;
  const attendanceRate = totalStudents > 0 ? Math.round((uniqueMarked / totalStudents) * 100) : 0;

  res.json({
    date,
    serverTime: now.timeString,
    currentStatus: evaluateSchedule(now.minutes),
    stats: {
      totalStudents,
      presentCount,
      lateCount,
      totalRecords: dayRecords.length,
      attendanceRate
    },
    records: dayRecords
  });
});

app.get("/api/attendance/export.csv", (req, res) => {
  const now = getAlmatyNow();
  const { group = "ALL", date = now.date } = req.query;

  const dayRecords = readRecords().filter((r) => r.date === date);
  const filtered = group === "ALL" ? dayRecords : dayRecords.filter((r) => r.group === group);

  const headers = ["Күні", "Уақыты", "Смена", "Персональный ID", "Аты-жөні", "Топ", "Пар", "Күйі"];
  const rows = filtered.map((r) => [
    r.date,
    r.time,
    r.shiftLabel || "",
    r.studentId,
    r.studentName,
    r.group,
    r.pairLabel,
    r.statusText
  ]);

  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="attendance-${date}-${group}.csv"`);
  res.send(csvContent);
});

app.listen(PORT, () => {
  console.log(`Minimal QR Attendance running on port ${PORT}`);
});
