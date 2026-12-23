// ==========================================
// 1. CONFIGURATION & ÉTAT GLOBAL
// ==========================================
const DB_NAME = "TierForgeDB";
const DB_VERSION = 1;
const ACTIVE_LIST_KEY = "tierforge_active_list_id";

const DEFAULT_TIERS = [
  { id: "t1", label: "AOAT", color: "#ff7f7f" },
  { id: "t2", label: "Masterclass", color: "#ffbf7f" },
  { id: "t3", label: "J'aime bcp", color: "#ffdf7f" },
  { id: "t4", label: "J'aime bien ca se laisse regarder", color: "#ffff7f" },
  { id: "t5", label: "mid", color: "#f2ff7f" },
  { id: "t6", label: "claqué au sol", color: "#bfff7f" },
  { id: "t7", label: "pq t'existe?", color: "#7fff7f" }
];

let db = null;
let allLists = [];
let currentList = null;
let draggedItemId = null;
let selectedItemId = null;
const imageUrlCache = new Map();

// Éléments HTML
const tierBoard = document.getElementById("tierBoard");
const imagePool = document.getElementById("imagePool");
const tierTitle = document.getElementById("tierTitle");
const listSelect = document.getElementById("listSelect");
const newListBtn = document.getElementById("newListBtn");
const deleteListBtn = document.getElementById("deleteListBtn");
const formatToggleBtn = document.getElementById("formatToggleBtn");
const exportBtn = document.getElementById("exportBtn");
const addImagesBtn = document.getElementById("addImagesBtn");
const imageInput = document.getElementById("imageInput");
const imageCount = document.getElementById("imageCount");
const storageBadge = document.getElementById("storageBadge");
const backupBtn = document.getElementById("backupBtn");
const restoreBtn = document.getElementById("restoreBtn");
const restoreInput = document.getElementById("restoreInput");

// Notification (toast)
const toastEl = document.createElement("div");
toastEl.className = "toast";
document.body.appendChild(toastEl);
let toastTimer = null;

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

// Bandeau flottant pour le mode "Taper pour déplacer"
const selectionBanner = document.createElement("div");
selectionBanner.className = "selection-banner";
selectionBanner.innerHTML = `
  <span>Tape sur un palier pour placer l'image</span>
  <button type="button" class="selection-cancel">Annuler</button>
`;
document.body.appendChild(selectionBanner);
selectionBanner.querySelector(".selection-cancel").addEventListener("click", () => {
  setSelectedItem(null);
});

function setSelectedItem(itemId) {
  selectedItemId = itemId;
  document.body.classList.toggle("has-selection", Boolean(selectedItemId));
  document.querySelectorAll(".tier-card.selected").forEach((el) => el.classList.remove("selected"));
  if (selectedItemId) {
    const target = document.querySelector(`.tier-card[data-item-id="${selectedItemId}"]`);
    if (target) target.classList.add("selected");
  }
}

function findItemZone(itemId) {
  if (!currentList) return null;
  if (currentList.pool.includes(itemId)) return "pool";
  for (const tier of currentList.tiers) {
    if (tier.items.includes(itemId)) return tier.id;
  }
  return null;
}

// ==========================================
// 2. BASE DE DONNÉES LOCALE (IndexedDB)
// ==========================================
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains("images")) {
        database.createObjectStore("images", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("lists")) {
        database.createObjectStore("lists", { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbPut(storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function dbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function createNewListObject(title = "Ma Tier List", id = null) {
  return {
    id: id || "list_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
    title,
    format: "square",
    createdAt: Date.now(),
    tiers: DEFAULT_TIERS.map((t) => ({ ...t, items: [] })),
    pool: []
  };
}

async function saveCurrentList() {
  await dbPut("lists", currentList);
  const idx = allLists.findIndex((l) => l.id === currentList.id);
  if (idx !== -1) allLists[idx] = currentList;
  else allLists.push(currentList);
}

// ==========================================
// 3. GESTION MULTI-LISTES
// ==========================================
function renderListSelector() {
  listSelect.innerHTML = "";
  allLists.forEach((list) => {
    const option = document.createElement("option");
    option.value = list.id;
    option.textContent = list.title?.trim() || "Sans titre";
    if (currentList && list.id === currentList.id) {
      option.selected = true;
    }
    listSelect.appendChild(option);
  });
}

function switchList(listId) {
  const found = allLists.find((l) => l.id === listId);
  if (!found) return;

  setSelectedItem(null);
  currentList = found;
  localStorage.setItem(ACTIVE_LIST_KEY, currentList.id);

  tierTitle.value = currentList.title || "Ma Tier List";
  const isPoster = currentList.format === "poster";
  document.body.classList.toggle("poster-mode", isPoster);
  formatToggleBtn.textContent = isPoster ? "Format : Poster" : "Format : Carré";

  renderListSelector();
  renderAll();
}

async function createAndSwitchList() {
  const name = prompt("Nom de ta nouvelle Tier List (ex. Animés, Films, Jeux) :");
  if (name === null) return;

  const cleanName = name.trim() || `Tier List #${allLists.length + 1}`;
  const newList = createNewListObject(cleanName);

  await dbPut("lists", newList);
  allLists.push(newList);
  switchList(newList.id);
  showToast(`Liste "${cleanName}" créée !`);
}

async function deleteCurrentList() {
  if (!currentList) return;
  const ok = confirm(`Supprimer définitivement la liste "${currentList.title}" et ses images ?`);
  if (!ok) return;

  setSelectedItem(null);

  const otherImageIds = new Set();
  allLists
    .filter((l) => l.id !== currentList.id)
    .forEach((l) => {
      l.pool.forEach((id) => otherImageIds.add(id));
      l.tiers.forEach((t) => t.items.forEach((id) => otherImageIds.add(id)));
    });

  const idsToRemove = [
    ...currentList.pool,
    ...currentList.tiers.flatMap((t) => t.items)
  ];

  for (const imgId of idsToRemove) {
    if (!otherImageIds.has(imgId)) {
      await dbDelete("images", imgId);
      if (imageUrlCache.has(imgId)) {
        URL.revokeObjectURL(imageUrlCache.get(imgId));
        imageUrlCache.delete(imgId);
      }
    }
  }

  await dbDelete("lists", currentList.id);
  allLists = allLists.filter((l) => l.id !== currentList.id);

  if (allLists.length === 0) {
    const fresh = createNewListObject("Ma Tier List", "default");
    await dbPut("lists", fresh);
    allLists.push(fresh);
  }

  switchList(allLists[0].id);
  await updateStats();
  showToast("Liste supprimée.");
}

// ==========================================
// 4. COMPRESSION AUTOMATIQUE EN WEBP
// ==========================================
function compressImage(file, maxSize = 400, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const tempUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(tempUrl);

      let { width, height } = img;
      if (width > maxSize || height > maxSize) {
        if (width >= height) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            canvas.toBlob((fallback) => resolve(fallback), "image/jpeg", 0.85);
          }
        },
        "image/webp",
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(tempUrl);
      reject(new Error("Impossible de lire cette image."));
    };

    img.src = tempUrl;
  });
}

async function addImageFiles(fileList, targetZone = "pool") {
  const files = Array.from(fileList).filter((f) => f.type && f.type.startsWith("image/"));
  if (files.length === 0) return;

  let addedCount = 0;

  for (const file of files) {
    try {
      const compressedBlob = await compressImage(file);
      const id = "img_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);

      await dbPut("images", {
        id,
        blob: compressedBlob,
        size: compressedBlob.size,
        createdAt: Date.now()
      });

      imageUrlCache.set(id, URL.createObjectURL(compressedBlob));

      if (targetZone === "pool") {
        currentList.pool.push(id);
      } else {
        const tier = currentList.tiers.find((t) => t.id === targetZone);
        if (tier) tier.items.push(id);
        else currentList.pool.push(id);
      }

      addedCount++;
    } catch (err) {
      console.error(err);
    }
  }

  if (addedCount > 0) {
    await saveCurrentList();
    renderAll();
    await updateStats();
    showToast(addedCount === 1 ? "Image ajoutée !" : `${addedCount} images ajoutées !`);
  }
}

async function deleteItem(itemId) {
  if (selectedItemId === itemId) setSelectedItem(null);

  currentList.pool = currentList.pool.filter((id) => id !== itemId);
  currentList.tiers.forEach((tier) => {
    tier.items = tier.items.filter((id) => id !== itemId);
  });

  await dbDelete("images", itemId);
  if (imageUrlCache.has(itemId)) {
    URL.revokeObjectURL(imageUrlCache.get(itemId));
    imageUrlCache.delete(itemId);
  }

  await saveCurrentList();
  renderAll();
  await updateStats();
}

// ==========================================
// 5. DÉPLACEMENT (TAPER & DRAG AND DROP PC)
// ==========================================
async function moveItem(itemId, targetZoneId, beforeItemId = null) {
  if (!itemId || itemId === beforeItemId) return;

  currentList.pool = currentList.pool.filter((id) => id !== itemId);
  currentList.tiers.forEach((tier) => {
    tier.items = tier.items.filter((id) => id !== itemId);
  });

  const targetArray =
    targetZoneId === "pool"
      ? currentList.pool
      : currentList.tiers.find((t) => t.id === targetZoneId)?.items;

  if (!targetArray) return;

  if (beforeItemId) {
    const idx = targetArray.indexOf(beforeItemId);
    if (idx !== -1) targetArray.splice(idx, 0, itemId);
    else targetArray.push(itemId);
  } else {
    targetArray.push(itemId);
  }

  await saveCurrentList();
  renderAll();
}

function getBeforeItemId(event) {
  const card = event.target.closest(".tier-card");
  if (!card) return null;

  const rect = card.getBoundingClientRect();
  const isLeftHalf = event.clientX < rect.left + rect.width / 2;

  if (isLeftHalf) return card.dataset.itemId;

  const nextCard = card.nextElementSibling;
  return nextCard && nextCard.classList.contains("tier-card") ? nextCard.dataset.itemId : null;
}

function attachDropZoneEvents(zoneEl, zoneId) {
  zoneEl.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = draggedItemId ? "move" : "copy";
    zoneEl.classList.add("drag-over");
  });

  zoneEl.addEventListener("dragleave", (e) => {
    if (!zoneEl.contains(e.relatedTarget)) {
      zoneEl.classList.remove("drag-over");
    }
  });

  zoneEl.addEventListener("drop", async (e) => {
    e.preventDefault();
    zoneEl.classList.remove("drag-over");

    if (draggedItemId) {
      const beforeId = getBeforeItemId(e);
      const idToMove = draggedItemId;
      draggedItemId = null;
      await moveItem(idToMove, zoneId, beforeId);
      return;
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await addImageFiles(e.dataTransfer.files, zoneId);
    }
  });
}

// ==========================================
// 6. RENDU DE L'INTERFACE
// ==========================================
function createCardElement(itemId) {
  const card = document.createElement("div");
  card.className = "tier-card";
  if (selectedItemId === itemId) card.classList.add("selected");
  card.draggable = true;
  card.dataset.itemId = itemId;

  const img = document.createElement("img");
  img.src = imageUrlCache.get(itemId) || "";
  img.alt = "Élément Tier List";
  img.draggable = false;

  const delBtn = document.createElement("button");
  delBtn.className = "card-delete";
  delBtn.type = "button";
  delBtn.title = "Supprimer cette image";
  delBtn.textContent = "×";
  delBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    deleteItem(itemId);
  });

  // Mode "Taper pour déplacer"
  card.addEventListener("click", async (e) => {
    e.stopPropagation();

    if (selectedItemId === itemId) {
      setSelectedItem(null);
      return;
    }

    if (selectedItemId) {
      const selectedZone = findItemZone(selectedItemId);
      const clickedZone = findItemZone(itemId);

      // Si on tape une autre image dans la réserve, on change simplement de sélection
      if (selectedZone === "pool" && clickedZone === "pool") {
        setSelectedItem(itemId);
        return;
      }

      // Sinon on déplace l'image sélectionnée juste avant l'image tapée
      const idToMove = selectedItemId;
      setSelectedItem(null);
      await moveItem(idToMove, clickedZone, itemId);
      return;
    }

    setSelectedItem(itemId);
  });

  // Glisser-déposer à la souris sur PC
  card.addEventListener("dragstart", (e) => {
    if (selectedItemId) setSelectedItem(null);
    draggedItemId = itemId;
    card.classList.add("dragging");
    e.dataTransfer.setData("text/plain", itemId);
    e.dataTransfer.effectAllowed = "move";
  });

  card.addEventListener("dragend", () => {
    draggedItemId = null;
    card.classList.remove("dragging");
    document.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
  });

  card.appendChild(img);
  card.appendChild(delBtn);
  return card;
}

function renderAll() {
  tierBoard.innerHTML = "";

  currentList.tiers.forEach((tier) => {
    const row = document.createElement("div");
    row.className = "tier-row";

    const label = document.createElement("div");
    label.className = "tier-label";
    label.style.backgroundColor = tier.color;
    label.textContent = tier.label;
    label.title = "Tape ici pour placer une image sélectionnée, ou double-clique pour renommer";

    // Taper sur le nom du palier place l'image sélectionnée dedans
    label.addEventListener("click", async (e) => {
      if (selectedItemId) {
        e.stopPropagation();
        const idToMove = selectedItemId;
        setSelectedItem(null);
        await moveItem(idToMove, tier.id);
      }
    });

    label.addEventListener("dblclick", async () => {
      if (selectedItemId) return;
      const nextLabel = prompt("Nouveau nom du palier :", tier.label);
      if (nextLabel !== null && nextLabel.trim() !== "") {
        tier.label = nextLabel.trim();
        await saveCurrentList();
        renderAll();
      }
    });

    const itemsZone = document.createElement("div");
    itemsZone.className = "tier-items";
    itemsZone.dataset.zone = tier.id;

    // Taper dans la zone d'un palier place l'image sélectionnée dedans
    itemsZone.addEventListener("click", async (e) => {
      if (selectedItemId && e.target === itemsZone) {
        const idToMove = selectedItemId;
        setSelectedItem(null);
        await moveItem(idToMove, tier.id);
      }
    });

    tier.items.forEach((itemId) => {
      if (imageUrlCache.has(itemId)) {
        itemsZone.appendChild(createCardElement(itemId));
      }
    });

    attachDropZoneEvents(itemsZone, tier.id);
    row.appendChild(label);
    row.appendChild(itemsZone);
    tierBoard.appendChild(row);
  });

  imagePool.innerHTML = "";
  const validPoolItems = currentList.pool.filter((id) => imageUrlCache.has(id));

  if (validPoolItems.length === 0) {
    const msg = document.createElement("p");
    msg.className = "empty-msg";
    msg.textContent = "Ajoute tes screens (+ Ajouter des images) ou fais Ctrl+V sur PC. Tape une image puis tape un palier pour la classer.";
    imagePool.appendChild(msg);
  } else {
    validPoolItems.forEach((itemId) => {
      imagePool.appendChild(createCardElement(itemId));
    });
  }

  const totalInList =
    validPoolItems.length +
    currentList.tiers.reduce((sum, t) => sum + t.items.length, 0);
  imageCount.textContent = totalInList <= 1 ? `${totalInList} image` : `${totalInList} images`;
}

async function updateStats() {
  const allImages = await dbGetAll("images");
  const totalBytes = allImages.reduce((sum, img) => sum + (img.size || 0), 0);

  if (totalBytes < 1024 * 1024) {
    const ko = Math.max(0, Math.round(totalBytes / 1024));
    storageBadge.textContent = `Stockage : ${ko} Ko (IndexedDB)`;
  } else {
    const mo = (totalBytes / (1024 * 1024)).toFixed(2);
    storageBadge.textContent = `Stockage : ${mo} Mo (IndexedDB)`;
  }
}

// ==========================================
// 7. EXPORT EN IMAGE PNG (CANVAS HD)
// ==========================================
function loadImageFromUrl(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function wrapTextLines(ctx, text, maxWidth) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";

  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [text];
}

function drawImageCover(ctx, img, x, y, w, h) {
  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }

  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, 6);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.clip();
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

async function exportToPNG() {
  setSelectedItem(null);
  showToast("Génération de l'image PNG...");

  const isPoster = currentList.format === "poster";
  const itemW = isPoster ? 92 : 104;
  const itemH = isPoster ? 138 : 104;
  const gap = 8;
  const cellPad = 10;
  const labelW = 165;
  const boardW = 1220;
  const itemsAreaW = boardW - labelW;
  const cols = Math.max(1, Math.floor((itemsAreaW - cellPad * 2 + gap) / (itemW + gap)));

  const outerPad = 24;
  const titleText = currentList.title?.trim() || "Ma Tier List";
  const headerH = 56;
  const borderW = 2;

  const loadedImgs = new Map();
  const tierItemIds = currentList.tiers.flatMap((t) => t.items);
  await Promise.all(
    tierItemIds.map(async (id) => {
      const url = imageUrlCache.get(id);
      if (url && !loadedImgs.has(id)) {
        const img = await loadImageFromUrl(url);
        if (img) loadedImgs.set(id, img);
      }
    })
  );

  const rowHeights = currentList.tiers.map((tier) => {
    const validCount = tier.items.filter((id) => loadedImgs.has(id)).length;
    const numRows = Math.max(1, Math.ceil(validCount / cols));
    return numRows * itemH + (numRows - 1) * gap + cellPad * 2;
  });

  const boardH =
    rowHeights.reduce((sum, h) => sum + h, 0) + borderW * (currentList.tiers.length + 1);
  const totalW = boardW + outerPad * 2;
  const totalH = outerPad * 2 + headerH + boardH;

  const scale = totalH > 3800 ? 1 : 2;
  const canvas = document.createElement("canvas");
  canvas.width = totalW * scale;
  canvas.height = totalH * scale;

  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);

  ctx.fillStyle = "#0f1115";
  ctx.fillRect(0, 0, totalW, totalH);

  ctx.fillStyle = "#f3f5f8";
  ctx.font = '700 28px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(titleText, outerPad, outerPad + headerH / 2 - 4);

  ctx.fillStyle = "#6c768a";
  ctx.font = '600 14px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = "right";
  ctx.fillText("TierForge", totalW - outerPad, outerPad + headerH / 2 - 2);

  const boardX = outerPad;
  const boardY = outerPad + headerH;
  ctx.fillStyle = "#090b0e";
  ctx.fillRect(boardX, boardY, boardW, boardH);

  let cursorY = boardY + borderW;
  currentList.tiers.forEach((tier, index) => {
    const rowH = rowHeights[index];

    ctx.fillStyle = tier.color;
    ctx.fillRect(boardX + borderW, cursorY, labelW - borderW, rowH);

    ctx.fillStyle = "#1f1f1f";
    ctx.font = '600 18px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = wrapTextLines(ctx, tier.label, labelW - 24);
    const lineH = 22;
    const textBlockH = lines.length * lineH;
    const startY = cursorY + (rowH - textBlockH) / 2 + lineH / 2;
    lines.forEach((line, i) => {
      ctx.fillText(line, boardX + labelW / 2, startY + i * lineH);
    });

    const itemsStartX = boardX + labelW + borderW;
    ctx.fillStyle = "#1a1e26";
    ctx.fillRect(itemsStartX, cursorY, itemsAreaW - borderW * 2, rowH);

    const validIds = tier.items.filter((id) => loadedImgs.has(id));
    validIds.forEach((id, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = itemsStartX + cellPad + col * (itemW + gap);
      const y = cursorY + cellPad + row * (itemH + gap);
      drawImageCover(ctx, loadedImgs.get(id), x, y, itemW, itemH);
    });

    cursorY += rowH + borderW;
  });

  canvas.toBlob((blob) => {
    if (!blob) {
      showToast("Erreur lors de l'export PNG.");
      return;
    }
    const safeName = titleText
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "tier-list";

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Image PNG téléchargée !");
  }, "image/png");
}

// ==========================================
// 8. SAUVEGARDE / RESTAURATION (.JSON)
// ==========================================
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataURLToBlob(dataURL) {
  const [header, base64] = dataURL.split(",");
  const mimeMatch = header.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : "image/webp";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function exportBackup() {
  showToast("Préparation de la sauvegarde...");
  const lists = await dbGetAll("lists");
  const rawImages = await dbGetAll("images");

  const images = [];
  for (const img of rawImages) {
    if (img.blob) {
      const dataUrl = await blobToDataURL(img.blob);
      images.push({ id: img.id, size: img.size, createdAt: img.createdAt, dataUrl });
    }
  }

  const payload = {
    app: "TierForge",
    version: 1,
    exportedAt: new Date().toISOString(),
    lists,
    images
  };

  const jsonBlob = new Blob([JSON.stringify(payload)], { type: "application/json" });
  const url = URL.createObjectURL(jsonBlob);
  const dateStr = new Date().toISOString().slice(0, 10);
  const link = document.createElement("a");
  link.href = url;
  link.download = `tierforge-sauvegarde-${dateStr}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Sauvegarde téléchargée !");
}

async function importBackup(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);

    if (!Array.isArray(data.lists) || !Array.isArray(data.images)) {
      showToast("Fichier de sauvegarde invalide.");
      return;
    }

    for (const img of data.images) {
      if (img.id && img.dataUrl) {
        const blob = dataURLToBlob(img.dataUrl);
        await dbPut("images", {
          id: img.id,
          blob,
          size: blob.size,
          createdAt: img.createdAt || Date.now()
        });
        if (imageUrlCache.has(img.id)) {
          URL.revokeObjectURL(imageUrlCache.get(img.id));
        }
        imageUrlCache.set(img.id, URL.createObjectURL(blob));
      }
    }

    for (const list of data.lists) {
      if (list.id) {
        await dbPut("lists", list);
      }
    }

    allLists = await dbGetAll("lists");
    if (allLists.length > 0) {
      switchList(data.lists[0]?.id || allLists[0].id);
    }
    await updateStats();
    showToast(`Sauvegarde restaurée (${data.lists.length} liste(s)) !`);
  } catch (err) {
    console.error(err);
    showToast("Erreur lors de la lecture du fichier.");
  }
}

// ==========================================
// 9. ÉVÉNEMENTS
// ==========================================
listSelect.addEventListener("change", () => switchList(listSelect.value));
newListBtn.addEventListener("click", createAndSwitchList);
deleteListBtn.addEventListener("click", deleteCurrentList);
exportBtn.addEventListener("click", exportToPNG);
backupBtn.addEventListener("click", exportBackup);
restoreBtn.addEventListener("click", () => restoreInput.click());

restoreInput.addEventListener("change", async () => {
  if (restoreInput.files[0]) {
    await importBackup(restoreInput.files[0]);
    restoreInput.value = "";
  }
});

addImagesBtn.addEventListener("click", () => imageInput.click());

imageInput.addEventListener("change", async () => {
  if (imageInput.files.length > 0) {
    await addImageFiles(imageInput.files, "pool");
    imageInput.value = "";
  }
});

// Taper dans la réserve replace une image sélectionnée dans la réserve
imagePool.addEventListener("click", async (e) => {
  if (selectedItemId && (e.target === imagePool || e.target.classList.contains("empty-msg"))) {
    const idToMove = selectedItemId;
    setSelectedItem(null);
    await moveItem(idToMove, "pool");
  }
});

// Touche Échap pour annuler la sélection sur PC
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && selectedItemId) {
    setSelectedItem(null);
  }
});

// Collage instantané (Ctrl + V)
window.addEventListener("paste", async (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;

  const pastedImages = [];
  for (const item of items) {
    if (item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) pastedImages.push(file);
    }
  }

  if (pastedImages.length > 0) {
    e.preventDefault();
    await addImageFiles(pastedImages, "pool");
  }
});

window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  if (!e.target.closest(".tier-items") && !e.target.closest("#imagePool")) {
    e.preventDefault();
  }
});

tierTitle.addEventListener("input", async () => {
  currentList.title = tierTitle.value;
  await saveCurrentList();
  renderListSelector();
});

formatToggleBtn.addEventListener("click", async () => {
  const isPoster = document.body.classList.toggle("poster-mode");
  currentList.format = isPoster ? "poster" : "square";
  formatToggleBtn.textContent = isPoster ? "Format : Poster" : "Format : Carré";
  await saveCurrentList();
});

// ==========================================
// 10. DÉMARRAGE
// ==========================================
async function init() {
  db = await openDB();

  const savedImages = await dbGetAll("images");
  savedImages.forEach((record) => {
    if (record.blob) {
      imageUrlCache.set(record.id, URL.createObjectURL(record.blob));
    }
  });

  allLists = await dbGetAll("lists");
  if (allLists.length === 0) {
    const defaultList = createNewListObject("Ma Tier List", "default");
    await dbPut("lists", defaultList);
    allLists.push(defaultList);
  }

  const lastActiveId = localStorage.getItem(ACTIVE_LIST_KEY);
  const initialList = allLists.find((l) => l.id === lastActiveId) || allLists[0];

  attachDropZoneEvents(imagePool, "pool");
  switchList(initialList.id);
  await updateStats();
}

init().catch((err) => {
  console.error("Erreur au démarrage :", err);
  storageBadge.textContent = "Erreur stockage local";
});
