const input = document.getElementById("fileInput");
const dropZone = document.getElementById("dropZone");
const container = document.getElementById("images");
const status = document.getElementById("status");
const errorBox = document.getElementById("error");
const downloadBtn = document.getElementById("downloadAll");

let cleanedImages = [];

// ---------- UI ----------
function setStatus(msg) {
  status.textContent = msg;
}
function setError(msg) {
  errorBox.textContent = msg;
}
function clearMessages() {
  status.textContent = "";
  errorBox.textContent = "";
}

// ---------- Drag & Tap ----------
dropZone.addEventListener("click", () => {
  dropZone.style.transform = "scale(0.98)";
  setTimeout(() => dropZone.style.transform = "scale(1)", 100);
  input.click();
});

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.style.borderColor = "#4c8bf5";
});

dropZone.addEventListener("dragleave", () => {
  dropZone.style.borderColor = "#444";
});

dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.style.borderColor = "#444";
  handleFile(e.dataTransfer.files[0]);
});

input.addEventListener("change", (e) => {
  handleFile(e.target.files[0]);
});

// ---------- Main ----------
async function handleFile(file) {
  clearMessages();
  container.innerHTML = "";
  cleanedImages = [];
  downloadBtn.disabled = true;

  if (!file) return;

  if (!file.name.endsWith(".epub")) {
    setError("❌ Please upload EPUB");
    return;
  }

  if (!window.URL) {
    setError("❌ Browser not supported");
    return;
  }

  try {
    setStatus("📦 Reading EPUB...");
    const zip = await JSZip.loadAsync(file);

    const opfFile = Object.keys(zip.files).find(f => f.endsWith(".opf"));
    if (!opfFile) throw new Error("OPF not found");

    setStatus("📖 Parsing...");
    const opfText = await zip.files[opfFile].async("string");
    const xml = new DOMParser().parseFromString(opfText, "text/xml");

    let items = [...xml.querySelectorAll("manifest > item")];
    let imageItems = items.filter(i =>
      i.getAttribute("media-type")?.startsWith("image")
    );

    if (imageItems.length === 0) {
      throw new Error("No images found");
    }

    imageItems.sort((a, b) =>
      a.getAttribute("href").localeCompare(
        b.getAttribute("href"),
        undefined,
        { numeric: true }
      )
    );

    const basePath = opfFile.substring(0, opfFile.lastIndexOf("/") + 1);

    let count = 0;
    setStatus(`🖼 Processing ${imageItems.length} images...`);

    for (let item of imageItems) {
      const href = item.getAttribute("href");
      const fileObj = zip.file(basePath + href);
      if (!fileObj) continue;

      const blob = await fileObj.async("blob");
      const cleanBlob = await stripMetadata(blob);

      const filename = href.split("/").pop();

      cleanedImages.push({ name: filename, blob: cleanBlob });

      const url = URL.createObjectURL(cleanBlob);
      const img = document.createElement("img");
      img.src = url;

      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.appendChild(img);

      container.appendChild(link);

      count++;
      setStatus(`🖼 ${count}/${imageItems.length}`);

      // prevent freeze on mobile
      if (count % 5 === 0) {
        await new Promise(r => setTimeout(r, 0));
      }
    }

    setStatus("✅ Done");
    downloadBtn.disabled = false;

  } catch (err) {
    console.error(err);
    setError("❌ " + err.message);
    setStatus("");
  }
}

// ---------- Strip metadata ----------
async function stripMetadata(blob) {
  return new Promise((resolve) => {
    const img = new Image();

    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;

      canvas.getContext("2d").drawImage(img, 0, 0);

      const type = blob.type || "image/jpeg";

      canvas.toBlob(
        (newBlob) => resolve(newBlob),
        type,
        0.95
      );
    };

    img.onerror = () => resolve(blob);
    img.src = URL.createObjectURL(blob);
  });
}

// ---------- Tabs ----------
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById("panel-" + tab.dataset.tab).classList.add("active");
  });
});

// ---------- Remove Kobo extension ----------
const koboInput = document.getElementById("koboFileInput");
const koboDropZone = document.getElementById("koboDropZone");
const koboStatus = document.getElementById("koboStatus");
const koboError = document.getElementById("koboError");
const koboDownloadBtn = document.getElementById("koboDownload");

let koboResult = null;

function koboSetStatus(msg) { koboStatus.textContent = msg; }
function koboSetError(msg) { koboError.textContent = msg; }
function koboClearMessages() {
  koboStatus.textContent = "";
  koboError.textContent = "";
}

koboDropZone.addEventListener("click", () => {
  koboDropZone.style.transform = "scale(0.98)";
  setTimeout(() => koboDropZone.style.transform = "scale(1)", 100);
  koboInput.click();
});

koboDropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  koboDropZone.style.borderColor = "#4c8bf5";
});

koboDropZone.addEventListener("dragleave", () => {
  koboDropZone.style.borderColor = "#444";
});

koboDropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  koboDropZone.style.borderColor = "#444";
  handleKoboFile(e.dataTransfer.files[0]);
});

koboInput.addEventListener("change", (e) => {
  handleKoboFile(e.target.files[0]);
});

function isKoboFile(name) {
  const base = name.split("/").pop().toLowerCase();
  return (
    base === "kobo-locked.html" ||
    base === "kobo.js" ||
    /(^|\/)kobo\//i.test(name)
  );
}

function serializeXml(doc) {
  const text = new XMLSerializer().serializeToString(doc);
  return /^\s*<\?xml/.test(text)
    ? text
    : '<?xml version="1.0" encoding="UTF-8"?>\n' + text;
}

function cleanOpf(text) {
  const doc = new DOMParser().parseFromString(text, "text/xml");
  if (doc.getElementsByTagName("parsererror").length) {
    return { text, changed: false };
  }

  const removedIds = new Set();
  let changed = false;

  [...doc.getElementsByTagName("item")].forEach((item) => {
    const id = item.getAttribute("id") || "";
    const href = item.getAttribute("href") || "";
    if (
      isKoboFile(href) ||
      /^js-kobo\.js$/i.test(id) ||
      /^kobo-locked\.html$/i.test(id)
    ) {
      removedIds.add(id);
      item.remove();
      changed = true;
    }
  });

  [...doc.getElementsByTagName("itemref")].forEach((ref) => {
    if (removedIds.has(ref.getAttribute("idref"))) {
      ref.remove();
      changed = true;
    }
  });

  [...doc.getElementsByTagName("reference")].forEach((ref) => {
    if (isKoboFile(ref.getAttribute("href") || "")) {
      ref.remove();
      changed = true;
    }
  });

  return { text: changed ? serializeXml(doc) : text, changed };
}

function cleanKoboXhtml(text) {
  const doc = new DOMParser().parseFromString(text, "application/xhtml+xml");
  if (doc.getElementsByTagName("parsererror").length) return text;

  let changed = false;

  [...doc.getElementsByTagName("script")].forEach((el) => {
    const src = el.getAttribute("src") || "";
    if (/kobo\.js/i.test(src)) {
      el.remove();
      changed = true;
    }
  });

  [...doc.getElementsByTagName("style")].forEach((el) => {
    if (el.getAttribute("id") === "koboSpanStyle") {
      el.remove();
      changed = true;
    }
  });

  const comments = [];
  const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
  while (walker.nextNode()) {
    if (/kobo/i.test(walker.currentNode.data)) comments.push(walker.currentNode);
  }
  comments.forEach((node) => {
    node.remove();
    changed = true;
  });

  [...doc.getElementsByTagName("span")]
    .filter((el) => (el.getAttribute("class") || "").split(/\s+/).includes("koboSpan"))
    .forEach((el) => {
      el.replaceWith(...Array.from(el.childNodes));
      changed = true;
    });

  return changed ? serializeXml(doc) : text;
}

async function handleKoboFile(file) {
  koboClearMessages();
  koboResult = null;
  koboDownloadBtn.disabled = true;

  if (!file) return;

  if (!file.name.toLowerCase().endsWith(".epub")) {
    koboSetError("❌ Please upload EPUB");
    return;
  }

  try {
    koboSetStatus("📦 Reading EPUB...");
    const zip = await JSZip.loadAsync(file);

    const opfFile = Object.keys(zip.files).find(
      (f) => !zip.files[f].dir && f.toLowerCase().endsWith(".opf")
    );
    if (!opfFile) throw new Error("OPF not found");

    koboSetStatus("🧹 Removing Kobo extension...");

    const out = new JSZip();
    const mimeEntry = zip.files["mimetype"];
    if (mimeEntry) {
      out.file("mimetype", await mimeEntry.async("uint8array"), {
        compression: "STORE",
      });
    }

    let removedFiles = 0;
    let changed = false;

    for (const name of Object.keys(zip.files)) {
      const entry = zip.files[name];
      if (name === "mimetype" || entry.dir) continue;

      if (isKoboFile(name)) {
        removedFiles++;
        changed = true;
        continue;
      }

      const lower = name.toLowerCase();
      if (name === opfFile) {
        const res = cleanOpf(await entry.async("string"));
        out.file(name, res.text);
        if (res.changed) changed = true;
      } else if (/\.(xhtml|html|htm)$/.test(lower)) {
        const original = await entry.async("string");
        const cleaned = cleanKoboXhtml(original);
        if (cleaned !== original) {
          changed = true;
          out.file(name, cleaned);
        } else {
          out.file(name, await entry.async("uint8array"));
        }
      } else {
        out.file(name, await entry.async("uint8array"));
      }
    }

    if (!changed) {
      throw new Error("No Kobo extension found");
    }

    const blob = await out.generateAsync({ type: "blob" });
    koboResult = {
      blob,
      name: file.name.replace(/\.epub$/i, "") + "-clean.epub",
    };

    koboSetStatus(
      `✅ Done — removed ${removedFiles} file(s). Ready to download.`
    );
    koboDownloadBtn.disabled = false;
  } catch (err) {
    console.error(err);
    koboSetError("❌ " + err.message);
    koboSetStatus("");
  }
}

koboDownloadBtn.addEventListener("click", () => {
  if (!koboResult) return;
  const url = URL.createObjectURL(koboResult.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = koboResult.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  koboSetStatus("✅ Download ready");
});

// ---------- Download ZIP ----------
downloadBtn.addEventListener("click", async () => {
  try {
    setStatus("📦 Creating ZIP...");
    const zip = new JSZip();

    for (let img of cleanedImages) {
      zip.file(img.name, img.blob);
    }

    const content = await zip.generateAsync({ type: "blob" });

    const a = document.createElement("a");
    a.href = URL.createObjectURL(content);
    a.download = "images.zip";
    a.click();

    setStatus("✅ Download ready");

  } catch {
    setError("❌ ZIP failed");
  }
});