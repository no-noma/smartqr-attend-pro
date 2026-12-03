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

// Қазақстан уақыты (Asia/Almaty, UTC+5)
function getAlmatyNow() {
  const now = new Date();
  const formatted = now.toLocaleString("en-CA", {
    timeZone: "Asia/Almaty",
    hour12: false
  });
  // Формат: "YYYY-MM-DD, HH:MM:SS"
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

// Кесте: 08:00 - 13:15
// Әр пар 90 мин (45 мин + 5 мин үзіліс + 45 мин)
// 1-пардан кейін 10 мин үзіліс, 2-пардан кейін 20 мин үзіліс
const TIMELINE = [
  { id: "P1A", type: "pair", pairNo: 1, title: "1-пар (1-бөлім, 45 мин)", start: 8 * 60, end: 8 * 60 + 45, pairStart: 8 * 60, graceMin: 10 },
  { id: "B1A", type: "break", pairNo: 1, title: "Пар ішіндегі үзіліс (5 мин)", start: 8 * 60 + 45, end: 8 * 60 + 50 },
  { id: "P1B", type: "pair", pairNo: 1, title: "1-пар (2-бөлім, 45 мин)", start: 8 * 60 + 50, end: 9 * 60 + 35, pairStart: 8 * 60, graceMin: 10 },
  { id: "BR1", type: "break", pairNo: 1, title: "1-пардан кейінгі үзіліс (10 мин)", start: 9 * 60 + 35, end: 9 * 60 + 45 },

  { id: "P2A", type: "pair", pairNo: 2, title: "2-пар (1-бөлім, 45 мин)", start: 9 * 60 + 45, end: 10 * 60 + 30, pairStart: 9 * 60 + 45, graceMin: 10 },
  { id: "B2A", type: "break", pairNo: 2, title: "Пар ішіндегі үзіліс (5 мин)", start: 10 * 60 + 30, end: 10 * 60 + 35 },
  { id: "P2B", type: "pair", pairNo: 2, title: "2-пар (2-бөлім, 45 мин)", start: 10 * 60 + 35, end: 11 * 60 + 20, pairStart: 9 * 60 + 45, graceMin: 10 },
  { id: "BR2", type: "break", pairNo: 2, title: "2-пардан кейінгі үзіліс (20 мин)", start: 11 * 60 + 20, end: 11 * 60 + 40 },

  { id: "P3A", type: "pair", pairNo: 3, title: "3-пар (1-бөлім, 45 мин)", start: 11 * 60 + 40, end: 12 * 60 + 25, pairStart: 11 * 60 + 40, graceMin: 10 },
  { id: "B3A", type: "break", pairNo: 3, title: "Пар ішіндегі үзіліс (5 мин)", start: 12 * 60 + 25, end: 12 * 60 + 30 },
  { id: "P3B", type: "pair", pairNo: 3, title: "3-пар (2-бөлім, 45 мин)", start: 12 * 60 + 30, end: 13 * 60 + 15, pairStart: 11 * 60 + 40, graceMin: 10 }
];

function evaluateSchedule(minutes) {
  const dayStart = 8 * 60;      // 08:00
  const dayEnd = 13 * 60 + 15;   // 13:15

  if (minutes < dayStart) {
    return {
      canMark: false,
      status: "BEFORE_CLASS",
      message: "Сабақ әлі басталған жоқ (08:00)",
      detail: "Белгілеу 08:00-де ашылады."
    };
  }

  if (minutes > dayEnd) {
    return {
      canMark: false,
      status: "ENDED",
      message: "Сабақ уақытысы бітті",
      detail: "Бүгінгі сабақ уақыты (08:00–13:15) аяқталды."
    };
  }

  for (const slot of TIMELINE) {
    if (minutes >= slot.start && minutes < slot.end) {
      if (slot.type === "break") {
        return {
          canMark: false,
          status: "BREAK",
          pairNo: slot.pairNo,
          message: "Үзіліс уақыты",
          detail: `${slot.title} (${fmtMin(slot.start)}–${fmtMin(slot.end)}).`
        };
      }

      const elapsedFromPairStart = minutes - slot.pairStart;
      const isLate = elapsedFromPairStart > slot.graceMin;
      return {
        canMark: true,
        status: isLate ? "LATE" : "PRESENT",
        pairNo: slot.pairNo,
        pairLabel: `${slot.pairNo}-пар`,
        message: isLate ? "Кешіккені" : "Келгені",
        detail: `${slot.pairNo}-пар • ${isLate ? "10 минуттан асты" : "Алғашқы 10 минут ішінде"}`
      };
    }
  }

  return {
    canMark: false,
    status: "ENDED",
    message: "Сабақ уақытысы бітті",
    detail: "Бүгінгі сабақ уақыты аяқталды."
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

let activeQrToken = "SMARTQR-PERSISTENT-2026";

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "SmartQR Attend Pro" });
});

app.get("/api/schedule", (req, res) => {
  const now = getAlmatyNow();
  const statusInfo = evaluateSchedule(now.minutes);
  res.json({
    date: now.date,
    serverTime: now.timeString,
    currentStatus: statusInfo,
    slots: TIMELINE.map((s) => ({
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
      errorCorrectionLevel: "M",
      color: {
        dark: "#090d16",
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
  } catch (err) {
    res.status(500).json({ error: "QR-код генерациялау кезінде қате шықты." });
  }
});

app.post("/api/qr/rotate", (req, res) => {
  activeQrToken = `SMARTQR-${Date.now().toString(36).toUpperCase()}`;
  res.json({ ok: true, token: activeQrToken });
});

app.post("/api/attendance", async (req, res) => {
  const { studentId, token } = req.body || {};

  if (!studentId) {
    return res.status(400).json({ error: "Алдымен студентті таңдаңыз." });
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
          r.pairNo === statusInfo.pairNo
      );

      if (duplicate) {
        return {
          nextRecords: records,
          payload: { httpStatus: 409, duplicate }
        };
      }

      const record = {
        id: `REC-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        studentId: student.id,
        studentName: student.name,
        group: student.group,
        pairNo: statusInfo.pairNo,
        pairLabel: statusInfo.pairLabel,
        status: statusInfo.status,
        statusText: statusInfo.message,
        time: now.timeString,
        date: now.date
      };

      return {
        nextRecords: [record, ...records],
        payload: { httpStatus: 201, record }
      };
    });

    if (outcome.duplicate) {
      return res.status(409).json({
        error: `${student.name} (${student.id}) ${statusInfo.pairLabel} үшін тіркеліп қойған (${outcome.duplicate.statusText} • ${outcome.duplicate.time}).`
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

app.get("/api/attendance", (req, res) => {
  const now = getAlmatyNow();
  const { group = "ALL", date = now.date } = req.query;

  const dayRecords = readRecords().filter((r) => r.date === date);
  const filtered = group === "ALL" ? dayRecords : dayRecords.filter((r) => r.group === group);

  const totalStudents = group === "ALL" ? students.length : 25;
  const presentCount = filtered.filter((r) => r.status === "PRESENT").length;
  const lateCount = filtered.filter((r) => r.status === "LATE").length;
  const uniqueMarked = new Set(filtered.map((r) => r.studentId)).size;
  const attendanceRate = totalStudents > 0 ? Math.round((uniqueMarked / totalStudents) * 100) : 0;

  res.json({
    date,
    serverTime: now.timeString,
    currentStatus: evaluateSchedule(now.minutes),
    stats: {
      totalStudents,
      presentCount,
      lateCount,
      totalRecords: filtered.length,
      attendanceRate
    },
    records: filtered
  });
});

app.get("/api/attendance/export.csv", (req, res) => {
  const now = getAlmatyNow();
  const { group = "ALL", date = now.date } = req.query;

  const dayRecords = readRecords().filter((r) => r.date === date);
  const filtered = group === "ALL" ? dayRecords : dayRecords.filter((r) => r.group === group);

  const headers = ["Күні", "Уақыты", "Персональный ID", "Аты-жөні", "Топ", "Пар", "Күйі"];
  const rows = filtered.map((r) => [
    r.date,
    r.time,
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
  console.log(`SmartQR Attend Pro running on port ${PORT}`);
});
