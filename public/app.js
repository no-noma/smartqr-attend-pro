const LAST_KEY = "minimal_qr_last_student";

const state = {
  students: [],
  selected: null,
  token: new URLSearchParams(window.location.search).get("token") || ""
};

const ui = {
  shiftSelect: document.getElementById("shiftSelect"),
  clockText: document.getElementById("clockText"),
  statusPill: document.getElementById("statusPill"),
  statusDesc: document.getElementById("statusDesc"),
  scheduleTitle: document.getElementById("scheduleTitle"),
  navBtns: document.querySelectorAll(".nav-btn"),
  tabs: document.querySelectorAll(".tab"),
  lastStudentBar: document.getElementById("lastStudentBar"),
  lastStudentLabel: document.getElementById("lastStudentLabel"),
  useLastStudentBtn: document.getElementById("useLastStudentBtn"),
  groupFilter: document.getElementById("groupFilter"),
  searchInput: document.getElementById("searchInput"),
  studentSelect: document.getElementById("studentSelect"),
  selectedCard: document.getElementById("selectedCard"),
  selName: document.getElementById("selName"),
  selId: document.getElementById("selId"),
  selGroup: document.getElementById("selGroup"),
  markBtn: document.getElementById("markBtn"),
  feedbackBox: document.getElementById("feedbackBox"),
  qrImage: document.getElementById("qrImage"),
  qrUrlText: document.getElementById("qrUrlText"),
  rotateQrBtn: document.getElementById("rotateQrBtn"),
  downloadQrLink: document.getElementById("downloadQrLink"),
  openStudentLink: document.getElementById("openStudentLink"),
  journalGroup: document.getElementById("journalGroup"),
  journalStatus: document.getElementById("journalStatus"),
  refreshJournalBtn: document.getElementById("refreshJournalBtn"),
  csvDownloadBtn: document.getElementById("csvDownloadBtn"),
  stTotal: document.getElementById("stTotal"),
  stPresent: document.getElementById("stPresent"),
  stLate: document.getElementById("stLate"),
  stRate: document.getElementById("stRate"),
  journalTbody: document.getElementById("journalTbody"),
  scheduleGrid: document.getElementById("scheduleGrid")
};

function setTab(tabId) {
  ui.navBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
  ui.tabs.forEach((t) => t.classList.toggle("active", t.id === tabId));

  if (tabId === "qrTab") loadQr();
  if (tabId === "journalTab") loadJournal();
  if (tabId === "scheduleTab") loadSchedule();
}

ui.navBtns.forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));

function renderLastStudentBar() {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || !saved.id) return;
    ui.lastStudentLabel.textContent = `${saved.name} (${saved.id} • ${saved.group})`;
    ui.lastStudentBar.classList.remove("hidden");
  } catch {
    // ignore storage errors
  }
}

ui.useLastStudentBtn.addEventListener("click", () => {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    const match = state.students.find((s) => s.id === saved.id);
    if (match) {
      state.selected = match;
      ui.studentSelect.value = match.id;
      renderSelectedStudent();
    }
  } catch {
    // ignore
  }
});

function renderSelectedStudent() {
  if (!state.selected) {
    ui.selectedCard.classList.add("hidden");
    ui.markBtn.disabled = true;
    return;
  }

  ui.selectedCard.classList.remove("hidden");
  ui.selName.textContent = state.selected.name;
  ui.selId.textContent = `ID: ${state.selected.id}`;
  ui.selGroup.textContent = `Топ: ${state.selected.group}`;
  ui.markBtn.disabled = false;
}

function showFeedback(type, message) {
  ui.feedbackBox.className = `alert alert-${type}`;
  ui.feedbackBox.textContent = message;
  ui.feedbackBox.classList.remove("hidden");
}

async function loadStudents() {
  const group = ui.groupFilter.value;
  const q = ui.searchInput.value;
  const res = await fetch(`/api/students?${new URLSearchParams({ group, q })}`);
  const data = await res.json();
  state.students = data.students || [];

  ui.studentSelect.innerHTML = "";
  state.students.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = `${s.name} • ${s.id} • ${s.group}`;
    ui.studentSelect.appendChild(opt);
  });

  if (state.selected) {
    const stillExists = state.students.find((s) => s.id === state.selected.id);
    if (!stillExists) {
      state.selected = null;
      renderSelectedStudent();
    }
  }
}

ui.studentSelect.addEventListener("change", () => {
  const id = ui.studentSelect.value;
  state.selected = state.students.find((s) => s.id === id) || null;
  renderSelectedStudent();
  ui.feedbackBox.classList.add("hidden");
});

ui.groupFilter.addEventListener("change", loadStudents);
ui.searchInput.addEventListener("input", loadStudents);

ui.markBtn.addEventListener("click", async () => {
  if (!state.selected) return;
  ui.markBtn.disabled = true;

  try {
    const res = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentId: state.selected.id,
        token: state.token || undefined
      })
    });
    const data = await res.json();

    if (!res.ok) {
      showFeedback("err", data.error || "Белгілеу мүмкін болмады.");
      return;
    }

    localStorage.setItem(LAST_KEY, JSON.stringify(state.selected));
    renderLastStudentBar();

    const r = data.record;
    const alertType = r.status === "LATE" ? "warn" : "ok";
    showFeedback(
      alertType,
      `${r.studentName} (${r.studentId}, ${r.group}) — ${r.statusText} • ${r.pairLabel} (${r.time})`
    );
  } catch {
    showFeedback("err", "Сервермен байланыс жоқ.");
  } finally {
    ui.markBtn.disabled = false;
  }
});

async function loadQr() {
  const res = await fetch("/api/qr");
  const data = await res.json();
  ui.qrImage.src = data.qrDataUrl;
  ui.downloadQrLink.href = data.qrDataUrl;
  ui.qrUrlText.textContent = data.scanUrl;
  ui.openStudentLink.href = data.scanUrl;
}

ui.rotateQrBtn.addEventListener("click", async () => {
  await fetch("/api/qr/rotate", { method: "POST" });
  await loadQr();
});

async function deleteRecord(recordId) {
  await fetch(`/api/attendance/${encodeURIComponent(recordId)}`, { method: "DELETE" });
  await loadJournal();
}

window.deleteRecord = deleteRecord;

async function loadJournal() {
  const group = ui.journalGroup.value;
  const status = ui.journalStatus.value;
  ui.csvDownloadBtn.href = `/api/attendance/export.csv?group=${encodeURIComponent(group)}`;

  const res = await fetch(`/api/attendance?${new URLSearchParams({ group, status })}`);
  const data = await res.json();

  ui.stTotal.textContent = data.stats.totalStudents;
  ui.stPresent.textContent = data.stats.presentCount;
  ui.stLate.textContent = data.stats.lateCount;
  ui.stRate.textContent = `${data.stats.attendanceRate}%`;

  if (!data.records.length) {
    ui.journalTbody.innerHTML = `<tr><td colspan="7" class="empty">Әзірге жазбалар жоқ</td></tr>`;
    return;
  }

  ui.journalTbody.innerHTML = data.records
    .map((r) => {
      const pillCls = r.status === "LATE" ? "pill-warn" : "pill-ok";
      return `
        <tr>
          <td>${r.studentId}</td>
          <td>${r.studentName}</td>
          <td>${r.group}</td>
          <td>${r.pairLabel}</td>
          <td>${r.time}</td>
          <td><span class="pill ${pillCls}">${r.statusText}</span></td>
          <td><button type="button" class="del-btn" onclick="deleteRecord('${r.id}')">Өшіру</button></td>
        </tr>
      `;
    })
    .join("");
}

ui.journalGroup.addEventListener("change", loadJournal);
ui.journalStatus.addEventListener("change", loadJournal);
ui.refreshJournalBtn.addEventListener("click", loadJournal);

async function loadSchedule() {
  const res = await fetch("/api/schedule");
  const data = await res.json();
  if (data.activeShift) {
    ui.scheduleTitle.textContent = `Кесте — ${data.activeShift.label}`;
  }

  ui.scheduleGrid.innerHTML = data.slots
    .map((s) => {
      const cur = s.active ? "current" : "";
      const tag = s.type === "break" ? "Үзіліс" : `${s.pairNo}-пар`;
      return `
        <div class="slot-item ${cur}">
          <div class="slot-time">${s.start} – ${s.end} • ${tag}</div>
          <div class="slot-name">${s.title}</div>
        </div>
      `;
    })
    .join("");
}

ui.shiftSelect.addEventListener("change", async () => {
  await fetch("/api/shift", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ shiftMode: ui.shiftSelect.value })
  });
  await syncStatus();
  if (document.getElementById("scheduleTab").classList.contains("active")) {
    await loadSchedule();
  }
});

async function syncStatus() {
  try {
    const res = await fetch("/api/schedule");
    const data = await res.json();
    ui.clockText.textContent = data.serverTime;
    if (data.shiftMode !== undefined) {
      ui.shiftSelect.value = String(data.shiftMode);
    }

    const st = data.currentStatus;
    ui.statusPill.textContent = st.message;
    ui.statusPill.className = "pill";
    ui.statusDesc.textContent = st.detail || "";

    if (st.status === "PRESENT") {
      ui.statusPill.classList.add("pill-ok");
    } else if (st.status === "LATE" || st.status === "BREAK") {
      ui.statusPill.classList.add("pill-warn");
    } else {
      ui.statusPill.classList.add("pill-err");
    }
  } catch {
    ui.statusPill.textContent = "Байланыс жоқ";
    ui.statusPill.className = "pill pill-err";
  }
}

renderLastStudentBar();
loadStudents();
loadQr();
syncStatus();
setInterval(syncStatus, 15000);
