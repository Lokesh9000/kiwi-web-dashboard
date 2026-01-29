// web/plot.js

const MAX_POINTS = 100;

// --- Runtime state ---
const plotBuffers = {};              // live ring-buffers per sensor
const initializedSensors = new Set();

let isPaused = false;
let selectedStream = "ALL";          // "ALL" | "Accel" | "Gyro" | "Mag"

// --- Recording state ---
const isRecording = {};              // per sensor
const recordedRows = {};             // per sensor => array of rows

// -------------------------
// Helpers
// -------------------------

// ✅ CHANGE #1 (required): auto-detect timestamp units so plots don't look "empty"
function toSeconds(ts) {
  // Unix epoch seconds ~ 1.7e9
  // ms ~ 1.7e12, us ~ 1.7e15, ns ~ 1.7e18
  if (ts > 1e17) return ts * 1e-9;   // ns -> s
  if (ts > 1e14) return ts * 1e-6;   // us -> s
  if (ts > 1e11) return ts * 1e-3;   // ms -> s
  return ts;                         // already seconds (or small relative time)
}

function safeNumber(x) {
  return typeof x === "number" && Number.isFinite(x);
}

function computeDerived(x, y, z) {
  const mag = Math.sqrt(x * x + y * y + z * z);
  // avoid division by 0
  const theta = mag === 0 ? 0 : (Math.acos(z / mag) * 180) / Math.PI;
  const phi = (Math.atan2(y, x) * 180) / Math.PI;
  const phiNorm = (phi + 360) % 360;
  return { mag, theta, phi: phiNorm };
}

// -------------------------
// Plot setup
// -------------------------
function initPlots(sensorType) {
  plotBuffers[sensorType] = {
    t: [],
    x: [],
    y: [],
    z: [],
    m: [],
    thetaR: [0, 0],
    thetaA: [0, 0],
    phiR: [0, 1],
    phiA: [0, 0],
  };

  // XYZ plot
  Plotly.newPlot(
    `${sensorType}-xyz`,
    [
      { x: [], y: [], mode: "lines", name: "X" },
      { x: [], y: [], mode: "lines", name: "Y" },
      { x: [], y: [], mode: "lines", name: "Z" },
      { x: [], y: [], mode: "lines", name: "Magnitude" },
    ],
    {
      title: `${sensorType} (X, Y, Z + Magnitude)`,
      hovermode: "x unified",
      margin: { t: 40, l: 45, r: 10, b: 40 },
      xaxis: { title: "Time (s)" },
      yaxis: { title: "Value" },
      legend: { orientation: "h" },
    }
  );

  // Theta polar
  Plotly.newPlot(
    `${sensorType}-theta`,
    [
      {
        type: "scatterpolar",
        r: [],
        theta: [],
        mode: "lines+markers",
        name: "Theta",
      },
    ],
    {
      title: "Theta (from Z-axis)",
      margin: { t: 40, l: 20, r: 20, b: 20 },
      polar: { radialaxis: { visible: false }, sector: [0, 180] },
      showlegend: false,
    }
  );

  // Phi polar
  Plotly.newPlot(
    `${sensorType}-phi`,
    [
      {
        type: "scatterpolar",
        r: [],
        theta: [],
        mode: "lines+markers",
        name: "Phi",
      },
    ],
    {
      title: "Phi (in XY-plane)",
      margin: { t: 40, l: 20, r: 20, b: 20 },
      polar: { radialaxis: { visible: false } },
      showlegend: false,
    }
  );

  // init recording store
  isRecording[sensorType] = false;
  recordedRows[sensorType] = [];
}

// -------------------------
// Plot update
// -------------------------
function updatePlots(sensorType, timeSec, x, y, z) {
  const buf = plotBuffers[sensorType];
  if (!buf) return;

  const { mag, theta, phi } = computeDerived(x, y, z);

  // ring buffer
  if (buf.t.length >= MAX_POINTS) {
    buf.t.shift();
    buf.x.shift();
    buf.y.shift();
    buf.z.shift();
    buf.m.shift();
  }

  buf.t.push(timeSec);
  buf.x.push(x);
  buf.y.push(y);
  buf.z.push(z);
  buf.m.push(mag);

  // theta vector
  buf.thetaR[0] = 0;
  buf.thetaA[0] = 0;
  buf.thetaR[1] = mag;
  buf.thetaA[1] = theta;

  // phi vector
  buf.phiR[0] = 0;
  buf.phiA[0] = 0;
  buf.phiR[1] = 1;
  buf.phiA[1] = phi;

  Plotly.update(`${sensorType}-xyz`, {
    x: [buf.t, buf.t, buf.t, buf.t],
    y: [buf.x, buf.y, buf.z, buf.m],
  });

  Plotly.update(`${sensorType}-theta`, {
    r: [buf.thetaR],
    theta: [buf.thetaA],
  });

  Plotly.update(`${sensorType}-phi`, {
    r: [buf.phiR],
    theta: [buf.phiA],
  });

  // recording
  if (isRecording[sensorType]) {
    recordedRows[sensorType].push({
      time: timeSec,
      x,
      y,
      z,
      mag,
      theta,
      phi,
    });
  }
}

// -------------------------
// Parse event payload
// Your SSE is: data: [ { measurement: {Gyro:[...]}, timestamp: ... }, ... ]
// -------------------------
function parseMeasurementItem(item) {
  if (!item || typeof item !== "object") return null;
  const { measurement, timestamp } = item;
  if (!measurement || typeof timestamp !== "number") return null;

  const variantNames = Object.keys(measurement);
  if (variantNames.length !== 1) return null;

  const sensorType = variantNames[0];
  const values = measurement[sensorType];

  if (!Array.isArray(values) || values.length !== 3) return null;
  if (!values.every(safeNumber)) return null;

  return {
    sensorType,
    timeSec: toSeconds(timestamp), // ✅ CHANGE #2 (required): use auto unit detection
    x: values[0],
    y: values[1],
    z: values[2],
  };
}

// -------------------------
// Controls (Pause/Resume, selector, recording, downloads)
// -------------------------
function setPaused(paused) {
  isPaused = paused;
  const badge = document.getElementById("statusBadge");
  if (badge) {
    badge.textContent = paused ? "Paused" : "Live";
    badge.className = paused ? "badge badge-paused" : "badge badge-live";
  }
}

window.startRecording = function (sensorType) {
  recordedRows[sensorType] = [];
  isRecording[sensorType] = true;
};

window.stopRecording = function (sensorType) {
  isRecording[sensorType] = false;
};

window.downloadCSV = function (sensorType) {
  const rows = recordedRows[sensorType] || [];
  if (rows.length === 0) return;

  const header = "time,x,y,z,mag,theta,phi\n";
  const csv =
    header +
    rows
      .map((r) => `${r.time},${r.x},${r.y},${r.z},${r.mag},${r.theta},${r.phi}`)
      .join("\n");

  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = `${sensorType}.csv`;
  a.click();

  URL.revokeObjectURL(url);
};

window.downloadXLSX = function () {
  // requires SheetJS loaded in index.html
  if (typeof XLSX === "undefined") {
    alert("XLSX library not loaded. Check the SheetJS script tag in index.html.");
    return;
  }

  const wb = XLSX.utils.book_new();

  const sensors = Object.keys(recordedRows);
  for (const sensorType of sensors) {
    const rows = recordedRows[sensorType] || [];
    // Even if empty, create a sheet with headers (mentor asked per-sensor page)
    const sheetData = [
      ["time", "x", "y", "z", "mag", "theta", "phi"],
      ...rows.map((r) => [r.time, r.x, r.y, r.z, r.mag, r.theta, r.phi]),
    ];

    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    XLSX.utils.book_append_sheet(wb, ws, sensorType);
  }

  const filename = `kiwi_measurements_${new Date()
    .toISOString()
    .replace(/[:.]/g, "-")}.xlsx`;

  XLSX.writeFile(wb, filename);
};

// trace toggles
function setTraceVisible(sensorType, traceIndex, visible) {
  // Plotly "visible": true | "legendonly"
  Plotly.restyle(`${sensorType}-xyz`, { visible: visible ? true : "legendonly" }, [traceIndex]);
}

// -------------------------
// Boot
// -------------------------
document.addEventListener("DOMContentLoaded", () => {
  // Stream selector
  const streamSelect = document.getElementById("streamSelect");
  if (streamSelect) {
    selectedStream = streamSelect.value || "ALL";
    streamSelect.addEventListener("change", () => {
      selectedStream = streamSelect.value || "ALL";
    });
  }

  // Pause/Resume buttons
  const pauseBtn = document.getElementById("pauseBtn");
  const resumeBtn = document.getElementById("resumeBtn");
  if (pauseBtn) pauseBtn.addEventListener("click", () => setPaused(true));
  if (resumeBtn) resumeBtn.addEventListener("click", () => setPaused(false));
  setPaused(false);

  // Legend toggle checkboxes
  document.querySelectorAll("input[data-sensor][data-trace]").forEach((cb) => {
    cb.addEventListener("change", (e) => {
      const sensorType = e.target.getAttribute("data-sensor");
      const traceIndex = Number(e.target.getAttribute("data-trace"));
      setTraceVisible(sensorType, traceIndex, e.target.checked);
    });
  });

  // Init plots that exist in the HTML
  ["Accel", "Gyro", "Mag"].forEach((sensorType) => {
    const xyz = document.getElementById(`${sensorType}-xyz`);
    if (xyz) {
      initPlots(sensorType);
      initializedSensors.add(sensorType);
    }
  });

  // SSE
  const eventSource = new EventSource("/events");

  eventSource.onmessage = (event) => {
    if (isPaused) return;

    let parsed;
    try {
      parsed = JSON.parse(event.data);
    } catch {
      return;
    }

    const items = Array.isArray(parsed) ? parsed : [parsed];

    for (const item of items) {
      const m = parseMeasurementItem(item);
      if (!m) continue;

      // filter by selected stream (keep your current behavior)
      if (selectedStream !== "ALL" && selectedStream !== m.sensorType) continue;

      // make sure the plot exists for this sensor in DOM
      if (!initializedSensors.has(m.sensorType)) {
        const xyz = document.getElementById(`${m.sensorType}-xyz`);
        if (!xyz) continue;
        initPlots(m.sensorType);
        initializedSensors.add(m.sensorType);
      }

      updatePlots(m.sensorType, m.timeSec, m.x, m.y, m.z);
    }
  };

  eventSource.onerror = () => {
    const badge = document.getElementById("statusBadge");
    if (badge) {
      badge.textContent = "Disconnected";
      badge.className = "badge badge-offline";
    }
  };
});
