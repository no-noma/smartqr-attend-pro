const appState = {
  students: [],
  selected: null,
  token: new URLSearchParams(window.location.search).get("token") || ""
};

const dom = {
  shiftModeSelect: document.getElementById("shiftModeSelect"),
  clockDisplay: document.getElementById("clockDisplay"),
  statusBadge: document.getElementById("statusBadge"),
  statusDetailText: document.getElementById("statusDetailText"),
  scheduleHeading: document.getElementById("scheduleHeading"),
  navBtns: document.querySelectorAll(".nav-btn"),
  views: document.querySelectorAll(".view-section"),
  groupSelect: document.getElementById("groupSelect"),
  searchInput: document.getElementById("searchInput"),
  studentList: document.getElementById("studentList"),
  studentIdentityCard: document.getElementById("studentIdentityCard"),
  idName: document.getElementById("idName"),
  idCode: document.getElementById("idCode"),
  idGroup: document.getElementById("idGroup"),
  submitAttendanceBtn: document.getElementById("submitAttendanceBtn"),
  actionAlert: document.getElementById("actionAlert"),
  qrImg: document.getElementById("qrImg"),
  qrScanUrl: document.getElementById("qrScanUrl"),
  rotateQrBtn: document.getElementById("rotateQrBtn"),
  downloadQrBtn: document.getElementById("downloadQrBtn"),
  directStudentLink: document.getElementById("directStudentLink"),
  journalGroupSelect: document.getElementById("journalGroupSelect"),
  reloadJournalBtn: document.getElementById("reloadJournalBtn"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  kpiStudents: document.getElementById("kpiStudents"),
  kpiPresent: document.getElementById("kpiPresent"),
  kpiLate: document.getElementById("kpiLate"),
  kpiRate: document.getElementById("kpiRate"),
  journalBody: document.getElementById("journalBody"),
  scheduleList: document.getElementById("scheduleList")
};

function openView(viewId) {
  dom.navBtns.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === viewId));
  dom.views.forEach((sec) => sec.classList.toggle("active", sec.id === viewId));

  if (viewId === "qrView") fetchQr();
  if (viewId === "journalView") fetchJournal();
  if (viewId === "scheduleView") fetchSchedule();
}

dom.navBtns.forEach((btn) => {
  btn.addEventListener("click", () => openView(btn.dataset.view));
});

dom.shiftModeSelect.addEventListener("change", async () => {
  await fetch("/api/shift", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ shiftMode: dom.shiftModeSelect.value })
  });
  await refreshLiveStatus();
  if (document.getElementById("scheduleView").classList.contains("active")) {
    await fetchSchedule();
  }
});

function renderIdentityCard() {
  if (!appState.selected) {
    dom.studentIdentityCard.classList.add("hidden");
    dom.submitAttendanceBtn.disabled = true;
    return;
  }

  dom.studentIdentityCard.classList.remove("hidden");
  dom.idName.textContent = appState.selected.name;
  dom.idCode.textContent = `ID: ${appState.selected.id}`;
  dom.idGroup.textContent = `Топ: ${appState.selected.group}`;
  dom.submitAttendanceBtn.disabled = false;
}

function showAlert(kind, text) {
  dom.actionAlert.className = `alert alert-${kind}`;
  dom.actionAlert.textContent = text;
  dom.actionAlert.classList.remove("hidden");
}

async function fetchStudents() {
  const group = dom.groupSelect.value;
  const q = dom.searchInput.value;
  const qs = new URLSearchParams({ group, q });
  const res = await fetch(`/api/students?${qs}`);
  const data = await res.json();
  appState.students = data.students || [];

  dom.studentList.innerHTML = "";
  appState.students.forEach((st) => {
    const option = document.createElement("option");
    option.value = st.id;
    option.textContent = `${st.name} • ${st.id} • ${st.group}`;
    dom.studentList.appendChild(option);
  });

  if (appState.selected) {
    const found = appState.students.find((s) => s.id === appState.selected.id);
    if (!found) {
      appState.selected = null;
      renderIdentityCard();
    }
  }
}

dom.studentList.addEventListener("change", () => {
  const id = dom.studentList.value;
  appState.selected = appState.students.find((s) => s.id === id) || null;
  renderIdentityCard();
  dom.actionAlert.classList.add("hidden");
});

dom.groupSelect.addEventListener("change", fetchStudents);
dom.searchInput.addEventListener("input", fetchStudents);

dom.submitAttendanceBtn.addEventListener("click", async () => {
  if (!appState.selected) return;
  dom.submitAttendanceBtn.disabled = true;

  try {
    const res = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentId: appState.selected.id,
        token: appState.token || undefined
      })
    });
    const data = await res.json();

    if (!res.ok) {
      showAlert("err", data.error || "Белгілеу мүмкін болмады.");
      return;
    }

    const r = data.record;
    const alertKind = r.status === "LATE" ? "warn" : "ok";
    showAlert(
      alertKind,
      `${r.studentName} (${r.studentId}, ${r.group}) — ${r.statusText} • ${r.pairLabel} (${r.time})`
    );
  } catch {
    showAlert("err", "Сервермен байланыс орнатылмады.");
  } finally {
    dom.submitAttendanceBtn.disabled = false;
  }
});

async function fetchQr() {
  const res = await fetch("/api/qr");
  const data = await res.json();
  dom.qrImg.src = data.qrDataUrl;
  dom.downloadQrBtn.href = data.qrDataUrl;
  dom.qrScanUrl.textContent = data.scanUrl;
  dom.directStudentLink.href = data.scanUrl;
}

dom.rotateQrBtn.addEventListener("click", async () => {
  await fetch("/api/qr/rotate", { method: "POST" });
  await fetchQr();
});

function updateCsvHref() {
  const group = dom.journalGroupSelect.value;
  dom.exportCsvBtn.href = `/api/attendance/export.csv?group=${encodeURIComponent(group)}`;
}

async function fetchJournal() {
  updateCsvHref();
  const group = dom.journalGroupSelect.value;
  const res = await fetch(`/api/attendance?group=${encodeURIComponent(group)}`);
  const data = await res.json();

  dom.kpiStudents.textContent = data.stats.totalStudents;
  dom.kpiPresent.textContent = data.stats.presentCount;
  dom.kpiLate.textContent = data.stats.lateCount;
  dom.kpiRate.textContent = `${data.stats.attendanceRate}%`;

  if (!data.records.length) {
    dom.journalBody.innerHTML = `<tr><td colspan="6" class="empty-row">Әзірге жазбалар жоқ</td></tr>`;
    return;
  }

  dom.journalBody.innerHTML = data.records
    .map((r) => {
      const badgeCls = r.status === "LATE" ? "badge-amber" : "badge-green";
      return `
        <tr>
          <td>${r.studentId}</td>
          <td>${r.studentName}</td>
          <td>${r.group}</td>
          <td>${r.pairLabel}</td>
          <td>${r.time}</td>
          <td><span class="status-badge ${badgeCls}">${r.statusText}</span></td>
        </tr>
      `;
    })
    .join("");
}

dom.journalGroupSelect.addEventListener("change", fetchJournal);
dom.reloadJournalBtn.addEventListener("click", fetchJournal);

async function fetchSchedule() {
  const res = await fetch("/api/schedule");
  const data = await res.json();
  if (data.activeShift) {
    dom.scheduleHeading.textContent = `Кесте — ${data.activeShift.label}`;
  }
  dom.scheduleList.innerHTML = data.slots
    .map((slot) => {
      const activeCls = slot.active ? "active-slot" : "";
      const tag = slot.type === "break" ? "Үзіліс" : `${slot.pairNo}-пар`;
      return `
        <div class="slot-card ${activeCls}">
          <div class="slot-time">${slot.start} – ${slot.end} • ${tag}</div>
          <div class="slot-title">${slot.title}</div>
        </div>
      `;
    })
    .join("");
}

async function refreshLiveStatus() {
  try {
    const res = await fetch("/api/schedule");
    const data = await res.json();
    dom.clockDisplay.textContent = data.serverTime;
    if (data.shiftMode !== undefined) {
      dom.shiftModeSelect.value = String(data.shiftMode);
    }

    const st = data.currentStatus;
    dom.statusBadge.textContent = st.message;
    dom.statusBadge.className = "status-badge";
    dom.statusDetailText.textContent = st.detail || "";

    if (st.status === "PRESENT") {
      dom.statusBadge.classList.add("badge-green");
    } else if (st.status === "LATE" || st.status === "BREAK") {
      dom.statusBadge.classList.add("badge-amber");
    } else {
      dom.statusBadge.classList.add("badge-red");
    }
  } catch {
    dom.statusBadge.textContent = "Байланыс жоқ";
    dom.statusBadge.className = "status-badge badge-red";
  }
}

fetchStudents();
fetchQr();
refreshLiveStatus();
setInterval(refreshLiveStatus, 15000);
