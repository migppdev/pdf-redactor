"use strict";

const $ = (id) => document.getElementById(id);
const pages = $("pages");
const stack = $("stack");
const undo = [];
const redo = [];
let loadingTask = null;
let states = [];
let busy = false;
let gesture = null;
let pan = false;
let preview = false;
let dirty = false;
let zoom = 1;
let current = 0;
pdfjsLib.GlobalWorkerOptions.workerSrc = "./utils/pdf.worker.min.js";

$("btnHelp").onclick = () => $("guide").showModal();
$("drop").onclick = (event) => {
  if (event.target !== $("fileInput")) $("fileInput").click();
};
$("fileInput").onchange = (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) openFile(file);
};
$("drop").ondragover = (event) => {
  event.preventDefault();
  $("drop").classList.add("drag");
};
$("drop").ondragleave = () => $("drop").classList.remove("drag");
$("drop").ondrop = (event) => {
  event.preventDefault();
  $("drop").classList.remove("drag");
  const file = event.dataTransfer.files[0];
  if (file) openFile(file);
};
$("sample").onclick = () => openFile(null);

function samplePdf() {
  const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
  doc.setFont("helvetica", "bold").setFontSize(18).text("Northwind Studio", 48, 62);
  doc.setTextColor("#bb4028").setFontSize(10).text("SAMPLE  /  INVOICE", 547, 60, { align: "right" });
  doc.setDrawColor("#cfcecc").line(48, 82, 547, 82);
  doc.setTextColor("#252527").setFontSize(27).text("Invoice #1042", 48, 139);
  doc.setFontSize(10).setTextColor("#616165").text("BILL TO", 48, 192).text("INVOICE DATE", 386, 192);
  doc.setFont("helvetica", "normal").setFontSize(13).setTextColor("#252527");
  doc.text(["Alex Morgan", "alex.morgan@example.com", "+1 (202) 555-0146"], 48, 218, { lineHeightFactor: 1.65 });
  doc.text("12 March 2026", 386, 218);
  doc.setFillColor("#f2f1ef").rect(48, 312, 499, 36, "F");
  doc.setFont("helvetica", "bold").setFontSize(11).text("DESCRIPTION", 60, 335).text("AMOUNT", 484, 335);
  doc.setFont("helvetica", "normal").setFontSize(13);
  doc.text("Design consultation", 60, 380).text("$500.00", 535, 380, { align: "right" });
  doc.line(48, 405, 547, 405);
  doc.setFont("helvetica", "bold").text("Total due", 60, 437).text("$500.00", 535, 437, { align: "right" });
  return doc.output("arraybuffer");
}

async function openFile(file) {
  if ($("dropPanel").inert || busy || loadingTask) return;
  if (file && file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    $("loadStatus").textContent = "Choose a PDF file.";
    return;
  }
  $("dropPanel").inert = true;
  $("loadStatus").textContent = "Opening PDF…";
  try {
    // Browsers restrict module workers on file URLs. Use the same bundled
    // worker on the main thread in that case, without any remote fallback.
    if (location.protocol === "file:" && !window.pdfjsWorker) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = pdfjsLib.GlobalWorkerOptions.workerSrc;
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }
    const data = file ? await file.arrayBuffer() : samplePdf();
    loadingTask = pdfjsLib.getDocument({
      data, useWasm: false, disableWorkerRendering: true, stopAtErrors: true,
    });
    const doc = await loadingTask.promise;
    // Reserve the correct space for mixed page sizes before enabling navigation.
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 2.5 });
      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);
      if (!(width > 0 && height > 0 && width <= 16384 && height <= 16384 &&
            width * height <= 16777216)) throw new RangeError();
      const box = document.createElement("div");
      box.className = "page-box";
      box.style.aspectRatio = width + " / " + height;
      box.setAttribute("aria-label", "Page " + n);
      box.dataset.index = n - 1;
      stack.append(box);
      states.push({ page, viewport, width, height, box, marks: [], near: false });
    }
    if (!states.length) throw Error("No pages");
    $("loadStatus").textContent = "";
    $("dropPanel").hidden = true;
    document.body.classList.add("editing");
    $("workArea").hidden = false;
    $("pageCount").textContent = $("pageNumber").max = states.length;
    pages.scrollTo(0, 0);
    for (const state of states) observer.observe(state.box);
    setTool(false);
    pages.focus({ preventScroll: true });
  } catch (error) {
    await closeDocument();
    if (error.name === "PasswordException") {
      $("loadStatus").textContent = "Choose a PDF without password protection.";
    } else if (error instanceof RangeError) {
      $("loadStatus").textContent = "A page is too large to export safely.";
    } else {
      $("loadStatus").textContent = "Could not open this PDF. Try another file.";
    }
  } finally {
    $("dropPanel").inert = false;
  }
}

async function closeDocument() {
  observer.disconnect();
  for (const state of states) release(state);
  states = [];
  stack.replaceChildren();
  undo.length = redo.length = 0;
  current = 0;
  zoom = 1;
  stack.style.removeProperty("--zoom");
  gesture = null;
  preview = dirty = false;
  document.body.classList.remove("editing");
  $("workArea").hidden = true;
  $("dropPanel").hidden = false;
  $("choose").focus();
  const task = loadingTask;
  loadingTask = null;
  await task?.destroy().catch(console.error);
}

$("btnForget").onclick = () => {
  if (!dirty || confirm("Remove this document and discard your changes?")) closeDocument();
};

// Preview and export share the same rendering scale, geometry and pixel bounds.
function pixels(state, mark) {
  const left = Math.floor(mark.x0 * state.width);
  const top = Math.floor(mark.y0 * state.height);
  return [left, top, Math.ceil(mark.x1 * state.width) - left, Math.ceil(mark.y1 * state.height) - top];
}

async function render(state, canvas, flatten) {
  const { page, width, height, viewport } = state;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  const transform = [width / viewport.width, 0, 0, height / viewport.height, 0, 0];
  await page.render({ canvasContext: ctx, viewport, transform }).promise;
  if (flatten) {
    ctx.resetTransform();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    for (const mark of state.marks) ctx.fillRect(...pixels(state, mark));
  }
  page.cleanup();
}

// Retain only visible pages and a small scroll margin. Queue one raster at a
// time so jumping across a long document cannot start dozens of large renders.
const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    const state = states[entry.target.dataset.index];
    if (state?.box !== entry.target) continue;
    state.near = entry.isIntersecting;
    if (!state.near && gesture?.state !== state) release(state);
  }
  scheduleRender();
}, { root: pages, rootMargin: "200px 0px" });

function release(state) {
  if (state.failed) return;
  state.box.replaceChildren();
  if (state.canvas) state.canvas.width = state.canvas.height = 0;
  state.canvas = state.overlay = null;
}

let pending = null;
function scheduleRender() {
  if (pending || busy) return;
  const state = states.find((s) => s.near && !s.canvas && !s.failed);
  if (!state) return;
  const canvas = document.createElement("canvas");
  const flatten = preview;
  pending = render(state, canvas, flatten).then(() => {
    if (!state.near || !state.box.isConnected || flatten !== preview) {
      canvas.width = canvas.height = 0;
      return;
    }
    state.canvas = canvas;
    state.overlay = document.createElement("div");
    state.overlay.className = "overlay";
    state.box.append(canvas, state.overlay);
    redraw(state);
  }).catch(() => {
    if (!state.box.isConnected) return;
    state.failed = true;
    state.box.textContent = "Could not display this page.";
    updateControls();
  }).finally(() => {
    pending = null;
    scheduleRender();
  });
}

function drawMark(state, mark, drawing = false) {
  const [x, y, w, h] = pixels(state, mark);
  const block = document.createElement("div");
  if (drawing) block.className = "drawing";
  Object.assign(block.style, {
    left: x / state.width * 100 + "%", top: y / state.height * 100 + "%",
    width: w / state.width * 100 + "%", height: h / state.height * 100 + "%",
  });
  state.overlay.append(block);
}

function redraw(state) {
  if (!state.overlay || preview) return;
  state.overlay.replaceChildren();
  for (const mark of state.marks) drawMark(state, mark);
}

function updateControls(message) {
  const count = states.reduce((sum, s) => sum + s.marks.length, 0);
  const locked = busy || !!gesture;
  const failed = states.some((s) => s.failed);
  $("boxCount").textContent = count + (count === 1 ? " area marked" : " areas marked");
  $("btnUndo").disabled = locked || preview || !undo.length;
  $("btnRedo").disabled = locked || preview || !redo.length;
  $("btnClear").disabled = locked || preview || !count;
  $("btnExport").disabled = locked || !count || failed;
  $("btnForget").disabled = $("btnPreview").disabled = locked;
  $("btnPan").disabled = $("btnMark").disabled = locked || preview;
  $("btnPreview").setAttribute("aria-pressed", preview);
  $("workArea").classList.toggle("preview", preview);
  $("btnPreview").title = preview ? "Back to editing" : "Preview";
  $("btnPreview").querySelector("span").textContent = $("btnPreview").title;
  $("btnPreview").setAttribute("aria-label", $("btnPreview").title);
  pages.inert = busy;
  if (failed) message = "A page could not be rendered. Download disabled. Try reopening the PDF.";
  else if (busy) message = "Generating your PDF. Keep this tab open.";
  else if (!message && preview) message = "Preview only. Check each page before sharing.";
  else if (!message && pan) message = "Drag to pan. Select Redact to mark areas.";
  else if (!message && !count) message = "Mark at least one area to enable download.";
  $("status").textContent = message || "Drag to mark an area. Click a box to remove it.";
  updateNavigation();
}

function setTool(value) {
  pan = value;
  pages.classList.toggle("pan", pan || preview);
  $("btnMark").setAttribute("aria-pressed", !pan && !preview);
  $("btnPan").setAttribute("aria-pressed", pan && !preview);
  updateControls();
}

$("btnMark").onclick = () => setTool(false);
$("btnPan").onclick = () => setTool(true);
$("btnPreview").onclick = () => {
  preview = !preview;
  for (const state of states) release(state);
  setTool(pan);
  scheduleRender();
};

function point(event, overlay) {
  const rect = overlay.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
  };
}

function selection(event) {
  const { start, state } = gesture;
  const end = point(event, state.overlay);
  return {
    x0: Math.min(start.x, end.x), x1: Math.max(start.x, end.x),
    y0: Math.min(start.y, end.y), y1: Math.max(start.y, end.y),
  };
}

stack.onpointerdown = (event) => {
  if (busy || gesture || !event.isPrimary || event.button !== 0) return;
  const overlay = event.target;
  if (!overlay.matches(".overlay")) return;
  const moving = pan || preview;
  if (moving && event.pointerType === "touch") return; // Native scrolling.
  const index = Number(overlay.parentElement.dataset.index);
  const state = states[index];
  if (!moving) current = index;
  overlay.setPointerCapture(event.pointerId);
  gesture = {
    state, moving, id: event.pointerId, start: point(event, overlay),
    x: event.clientX, y: event.clientY, left: pages.scrollLeft, top: pages.scrollTop,
  };
  updateControls();
};
stack.onpointermove = (event) => {
  if (gesture?.id !== event.pointerId) return;
  const { state, moving, x, y, left, top } = gesture;
  if (moving) {
    pages.scrollTo(left + x - event.clientX, top + y - event.clientY);
  } else {
    state.overlay.querySelector(".drawing")?.remove();
    drawMark(state, selection(event), true);
  }
};

function cancelGesture() {
  const { state } = gesture;
  gesture = null;
  if (!state.near) release(state);
  redraw(state);
  updateControls();
}

stack.onlostpointercapture = (event) => {
  if (gesture?.id === event.pointerId) cancelGesture();
};
stack.onpointerup = (event) => {
  if (gesture?.id !== event.pointerId) return;
  const { state, moving, start, x, y } = gesture;
  if (moving || !state.near) return cancelGesture();
  const mark = selection(event);
  const dx = Math.abs(x - event.clientX);
  const dy = Math.abs(y - event.clientY);
  gesture = null;
  if (dx <= 3 && dy <= 3) {
    const hit = state.marks.findLastIndex((b) =>
      start.x >= b.x0 && start.x <= b.x1 && start.y >= b.y0 && start.y <= b.y1);
    if (hit >= 0) return edit([state], (marks) => marks.filter((_, i) => i !== hit));
  } else if (dx > 2 && dy > 2 && mark.x0 < mark.x1 && mark.y0 < mark.y1) {
    return edit([state], (marks) => [...marks, mark]);
  }
  redraw(state);
  updateControls();
};

// History references immutable arrays of normalized coordinates, never bitmaps.
function edit(affected, transform) {
  const changes = affected.map((state) => ({ state, before: state.marks, after: transform(state.marks) }));
  redo.length = 0;
  undo.push(changes);
  if (undo.length > 50) undo.shift();
  apply(changes, "after");
}

function apply(changes, key, message) {
  for (const change of changes) {
    change.state.marks = change[key];
    redraw(change.state);
  }
  dirty = true;
  updateControls(message);
}

$("btnUndo").onclick = () => {
  const changes = undo.pop();
  redo.push(changes);
  apply(changes, "before", "Last change undone.");
};
$("btnRedo").onclick = () => {
  const changes = redo.pop();
  undo.push(changes);
  apply(changes, "after", "Last change restored.");
};

function toggleClear(open) {
  $("clearOptions").hidden = !open;
  $("btnClear").setAttribute("aria-expanded", open);
}
$("btnClear").onclick = () => toggleClear($("clearOptions").hidden);
$("btnClearPage").onclick = () => edit([states[current]], () => []);
$("btnClearAll").onclick = () => edit(states.filter((s) => s.marks.length), () => []);
document.addEventListener("click", (event) => {
  if (!$("btnClear").contains(event.target)) toggleClear(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    toggleClear(false);
    if (gesture) cancelGesture();
    else if (preview && !$("guide").open) $("btnPreview").click();
  }
  if (!states.length || $("guide").open || event.target.matches("input")) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    $(event.shiftKey ? "btnRedo" : "btnUndo").click();
  }
});

// Keep the viewport centered on the same document point across zoom changes.
function setZoom(value) {
  const oldWidth = stack.clientWidth;
  const { scrollLeft, scrollTop, clientWidth, clientHeight } = pages;
  const state = states[current];
  const x = scrollLeft + clientWidth / 2 - stack.offsetLeft;
  const y = scrollTop + clientHeight / 2 - state.box.offsetTop;
  zoom = value;
  stack.style.setProperty("--zoom", zoom);
  const ratio = stack.clientWidth / oldWidth;
  pages.scrollTo(
    stack.offsetLeft + x * ratio - clientWidth / 2,
    state.box.offsetTop + y * ratio - clientHeight / 2,
  );
  updateNavigation();
}

function updateNavigation() {
  if (!states.length) return;
  const locked = busy || !!gesture;
  $("zoomFit").textContent = Math.round(100 * zoom) + "%";
  $("zoomOut").disabled = locked || zoom <= 0.5;
  $("zoomIn").disabled = locked || zoom >= 3;
  $("zoomFit").disabled = $("pageNumber").disabled = locked;
  $("previous").disabled = locked || current === 0;
  $("next").disabled = locked || current === states.length - 1;
  if (document.activeElement !== $("pageNumber")) $("pageNumber").value = current + 1;
  $("btnClearPage").disabled = locked || preview || !states[current].marks.length;
  $("btnClearAll").disabled = $("btnClear").disabled;
  $("btnClearPage").textContent = "Clear page " + (current + 1);
}
function goTo(index) {
  const target = states[index];
  if (target) {
    current = index;
    pages.scrollTop = target.box.offsetTop - 10;
  }
  $("pageNumber").blur();
  updateNavigation();
}

$("pageNumber").onchange = (event) => goTo(event.target.valueAsNumber - 1);
$("pageNumber").onkeydown = (event) => {
  if (event.key === "Enter") event.target.blur();
};
$("previous").onclick = () => goTo(current - 1);
$("next").onclick = () => goTo(current + 1);
$("zoomOut").onclick = () => setZoom(zoom - 0.25);
$("zoomIn").onclick = () => setZoom(zoom + 0.25);
$("zoomFit").onclick = () => setZoom(1);
pages.onscroll = () => {
  if (!states.length) return;
  if (pages.scrollHeight <= pages.clientHeight) return;
  const middle = pages.scrollTop + pages.clientHeight / 2;
  let index = current;
  while (index > 0 && states[index].box.offsetTop > middle) index--;
  while (index + 1 < states.length && states[index + 1].box.offsetTop <= middle) index++;
  if (pages.scrollTop <= 1) index = 0;
  else if (pages.scrollTop + pages.clientHeight >= pages.scrollHeight - 1) index = states.length - 1;
  if (index !== current) {
    current = index;
    updateNavigation();
  }
};

$("btnExport").onclick = async () => {
  if (busy || $("btnExport").disabled) return;
  busy = true;
  updateControls();
  const progress = $("progress");
  progress.max = states.length;
  progress.value = 0;
  progress.hidden = false;
  let message;
  try {
    await pending;
    if (states.some((s) => s.failed)) return;
    const { jsPDF } = window.jspdf;
    let doc;
    const canvas = document.createElement("canvas");
    for (const state of states) {
      await render(state, canvas, true);
      const { width, height } = state.page.getViewport({ scale: 1 });
      const orientation = width > height ? "l" : "p";
      const format = [width, height];
      if (!doc) doc = new jsPDF({ unit: "pt", format, orientation });
      else doc.addPage(format, orientation);
      doc.addImage(canvas, "PNG", 0, 0, width, height, "page-" + state.page.pageNumber, "FAST");
      canvas.width = canvas.height = 0;
      progress.value++;
    }
    const url = URL.createObjectURL(doc.output("blob"));
    const link = document.createElement("a");
    link.href = url;
    link.download = "redacted.pdf";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    dirty = false;
    message = "Download started. Check the saved copy before sharing.";
  } catch {
    message = "Export failed. Your marks are intact. Try again.";
  } finally {
    progress.hidden = true;
    busy = false;
    updateControls(message);
    scheduleRender();
  }
};
