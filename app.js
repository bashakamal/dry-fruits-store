// ========= CONFIGURATION =========
// IMPORTANT: Paste your Google Apps Script Web App URL here.
// Example: const GOOGLE_SCRIPT_URL = "PASTE_WEB_APP_URL_HERE";
const GOOGLE_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbwrPaUhfIsULrB8CJ35IADdFSI-3ZrrWz5uULt1_0-IsXMbAQUmvLYOmlhVR1QeSQE/exec";

// Product catalog in 250g units. Add future products here.
const PRODUCTS = [
  { id: "cashew", name: "Cashew", price: 270 },
  { id: "almond", name: "Almond", price: 260 },
  { id: "pista", name: "Pista", price: 315 },
  { id: "dates", name: "Dates", price: 270 },
  { id: "black_raisins", name: "Black Raisins", price: 130 },
  { id: "fig", name: "Fig", price: 0 }, // no price defined in brief; you may update
];

// Low stock threshold (in 250g packs)
const LOW_STOCK_THRESHOLD = 5;

// LocalStorage keys
const LS_KEYS = {
  SALES: "nuts_sales",
  EXPENSES: "nuts_expenses",
  STOCK: "nuts_stock",
  SETTINGS: "nuts_settings",
  QUEUE_SALES: "nuts_queue_sales",
  QUEUE_EXPENSES: "nuts_queue_expenses",
};

// ========= APP STATE =========
const state = {
  sales: [],
  expenses: [],
  stock: {}, // { productId: quantity }
  settings: {
    upiId: "",
    qrUrl: "",
  },
  queue: {
    sales: [],
    expenses: [],
  },
};

// ========= UTILITIES =========
function loadFromStorage() {
  try {
    state.sales = JSON.parse(localStorage.getItem(LS_KEYS.SALES) || "[]");
    state.expenses = JSON.parse(localStorage.getItem(LS_KEYS.EXPENSES) || "[]");
    state.stock = JSON.parse(localStorage.getItem(LS_KEYS.STOCK) || "{}");
    state.settings = Object.assign(
      {},
      state.settings,
      JSON.parse(localStorage.getItem(LS_KEYS.SETTINGS) || "{}")
    );
    state.queue.sales = JSON.parse(
      localStorage.getItem(LS_KEYS.QUEUE_SALES) || "[]"
    );
    state.queue.expenses = JSON.parse(
      localStorage.getItem(LS_KEYS.QUEUE_EXPENSES) || "[]"
    );
  } catch (e) {
    console.error("Failed loading from localStorage", e);
  }

  // Ensure every product has a stock entry
  PRODUCTS.forEach((p) => {
    if (typeof state.stock[p.id] !== "number") {
      state.stock[p.id] = 0;
    }
  });
}

function saveToStorage() {
  localStorage.setItem(LS_KEYS.SALES, JSON.stringify(state.sales));
  localStorage.setItem(LS_KEYS.EXPENSES, JSON.stringify(state.expenses));
  localStorage.setItem(LS_KEYS.STOCK, JSON.stringify(state.stock));
  localStorage.setItem(LS_KEYS.SETTINGS, JSON.stringify(state.settings));
  localStorage.setItem(
    LS_KEYS.QUEUE_SALES,
    JSON.stringify(state.queue.sales)
  );
  localStorage.setItem(
    LS_KEYS.QUEUE_EXPENSES,
    JSON.stringify(state.queue.expenses)
  );
}

function formatCurrency(amount) {
  const num = Number(amount) || 0;
  return "₹" + num.toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function showToast(message, type = "info") {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.className = "toast " + type + " visible";
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.classList.remove("visible");
  }, 2500);
}

function updateConnectionStatus() {
  const el = document.getElementById("connection-status");
  if (!el) return;
  if (navigator.onLine) {
    el.textContent = "Online – syncing to cloud";
    el.classList.remove("status-offline");
    el.classList.add("status-online");
  } else {
    el.textContent = "Offline – data stored on this device";
    el.classList.remove("status-online");
    el.classList.add("status-offline");
  }
}

// ========= TAB NAVIGATION =========
function setupTabs() {
  const buttons = document.querySelectorAll(".tab-button");
  const panels = document.querySelectorAll(".tab-panel");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.target;
      buttons.forEach((b) => b.classList.remove("active"));
      panels.forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      const panel = document.getElementById(targetId);
      if (panel) panel.classList.add("active");
    });
  });
}

// ========= PRODUCTS & SALES =========
function renderProducts() {
  const grid = document.getElementById("products-grid");
  grid.innerHTML = "";

  PRODUCTS.forEach((product) => {
    const stockQty = state.stock[product.id] || 0;
    const low = stockQty <= LOW_STOCK_THRESHOLD;

    const card = document.createElement("div");
    card.className = "product-card";

    card.innerHTML = `
      <div class="product-header">
        <div class="product-avatar">${product.name
          .split(" ")
          .map((s) => s[0])
          .join("")
          .slice(0, 2)
          .toUpperCase()}</div>
        <div>
          <div class="product-name">${product.name}</div>
          <div class="product-price">${formatCurrency(
            product.price
          )} / 250g</div>
          <div class="product-meta">
            <span class="badge ${
              low ? "low-stock" : "in-stock"
            }">${stockQty} in stock</span>
          </div>
        </div>
      </div>
      <div class="product-footer">
        <input type="number" min="1" step="1" value="1" class="qty-input" />
        <button class="btn-primary">Add Sale</button>
      </div>
    `;

    const qtyInput = card.querySelector(".qty-input");
    const addBtn = card.querySelector("button");

    addBtn.addEventListener("click", () => {
      const qty = parseInt(qtyInput.value, 10) || 0;
      if (qty <= 0) {
        showToast("Quantity must be at least 1.", "error");
        return;
      }
      if (qty > stockQty) {
        showToast("Not enough stock for this product.", "error");
        return;
      }
      addSale(product, qty);
    });

    grid.appendChild(card);
  });
}

function addSale(product, quantity) {
  const date = todayISO();
  const total = product.price * quantity;
  const saleRecord = {
    id: `sale_${Date.now()}`,
    date,
    productId: product.id,
    productName: product.name,
    quantity,
    pricePerUnit: product.price,
    total,
  };

  state.sales.push(saleRecord);
  state.stock[product.id] = (state.stock[product.id] || 0) - quantity;

  // Add to local queue for cloud sync
  state.queue.sales.push({
    ...saleRecord,
    synced: false,
  });

  saveToStorage();
  renderProducts();
  renderDashboard();
  renderLowStock();
  updateLastSale(saleRecord);

  showToast("Sale added.", "success");
  trySyncQueues(); // Try immediate cloud sync if online
}

function updateLastSale(sale) {
  const el = document.getElementById("last-sale-details");
  if (!el) return;
  el.innerHTML = `
    <div><strong>${sale.productName}</strong> – ${sale.quantity} x ${formatCurrency(
    sale.pricePerUnit
  )}</div>
    <div class="muted">${sale.date}</div>
    <div><strong>Total:</strong> ${formatCurrency(sale.total)}</div>
  `;
}

// ========= EXPENSES =========
function setupExpenseForm() {
  const form = document.getElementById("expense-form");
  const dateInput = document.getElementById("expense-date");
  if (dateInput) {
    dateInput.value = todayISO();
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const description = document.getElementById("expense-description").value;
    const amountValue = document.getElementById("expense-amount").value;
    const amount = parseFloat(amountValue);
    const date =
      document.getElementById("expense-date").value || todayISO();

    if (!description || isNaN(amount) || amount <= 0) {
      showToast("Enter valid description and amount.", "error");
      return;
    }

    const expense = {
      id: `exp_${Date.now()}`,
      date,
      description,
      amount,
    };

    state.expenses.push(expense);
    state.queue.expenses.push({ ...expense, synced: false });
    saveToStorage();
    renderDashboard();
    renderRecentExpenses();

    form.reset();
    if (dateInput) dateInput.value = todayISO();

    showToast("Expense added.", "success");
    trySyncQueues();
  });
}

function renderRecentExpenses() {
  const list = document.getElementById("recent-expenses-list");
  list.innerHTML = "";
  // Show last 10 expenses
  const recent = [...state.expenses].slice(-10).reverse();
  if (!recent.length) {
    list.innerHTML = '<li class="muted">No expenses yet.</li>';
    return;
  }
  recent.forEach((exp) => {
    const li = document.createElement("li");
    li.textContent = `${exp.date} – ${exp.description} – ${formatCurrency(
      exp.amount
    )}`;
    list.appendChild(li);
  });
}

// ========= STOCK MANAGEMENT =========
function renderStockInputs() {
  const container = document.getElementById("stock-inputs");
  container.innerHTML = "";

  PRODUCTS.forEach((product) => {
    const qty = state.stock[product.id] || 0;
    const wrapper = document.createElement("div");
    wrapper.className = "stock-item";
    wrapper.innerHTML = `
      <span>${product.name}</span>
      <input type="number" min="0" step="1" class="stock-input" data-product="${product.id}" value="${qty}" />
    `;
    container.appendChild(wrapper);
  });
}

function setupStockForm() {
  const form = document.getElementById("stock-form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const inputs = form.querySelectorAll(".stock-input");
    inputs.forEach((input) => {
      const productId = input.dataset.product;
      const qty = parseInt(input.value, 10);
      state.stock[productId] = isNaN(qty) || qty < 0 ? 0 : qty;
    });
    saveToStorage();
    renderProducts();
    renderLowStock();
    renderDashboard();
    showToast("Stock updated.", "success");
  });
}

function renderLowStock() {
  const list = document.getElementById("low-stock-list");
  list.innerHTML = "";
  const lowItems = PRODUCTS.filter(
    (p) => (state.stock[p.id] || 0) <= LOW_STOCK_THRESHOLD
  );
  if (!lowItems.length) {
    list.innerHTML = '<li class="muted">All items have enough stock.</li>';
    return;
  }
  lowItems.forEach((p) => {
    const qty = state.stock[p.id] || 0;
    const li = document.createElement("li");
    li.textContent = `${p.name}: ${qty} packs left`;
    list.appendChild(li);
  });
}

// ========= DASHBOARD =========
function renderDashboard() {
  const today = todayISO();
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}`;

  const todaysSales = state.sales.filter((s) => s.date === today);
  const todaysSalesTotal = todaysSales.reduce((sum, s) => sum + s.total, 0);
  const todaysExpenses = state.expenses.filter((e) => e.date === today);
  const todaysExpensesTotal = todaysExpenses.reduce(
    (sum, e) => sum + e.amount,
    0
  );

  const monthSales = state.sales.filter((s) => s.date.startsWith(ym));
  const monthSalesTotal = monthSales.reduce((sum, s) => sum + s.total, 0);
  const monthExpenses = state.expenses.filter((e) => e.date.startsWith(ym));
  const monthExpensesTotal = monthExpenses.reduce(
    (sum, e) => sum + e.amount,
    0
  );

  // Update UI
  document.getElementById(
    "today-sales-amount"
  ).textContent = formatCurrency(todaysSalesTotal);
  document.getElementById(
    "today-expenses-amount"
  ).textContent = formatCurrency(todaysExpensesTotal);
  document.getElementById(
    "today-profit-amount"
  ).textContent = formatCurrency(todaysSalesTotal - todaysExpensesTotal);

  document.getElementById(
    "month-sales-amount"
  ).textContent = formatCurrency(monthSalesTotal);
  document.getElementById(
    "month-expenses-amount"
  ).textContent = formatCurrency(monthExpensesTotal);
  document.getElementById(
    "month-profit-amount"
  ).textContent = formatCurrency(monthSalesTotal - monthExpensesTotal);

  const stockList = document.getElementById("dashboard-stock-list");
  stockList.innerHTML = "";
  PRODUCTS.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = `${p.name}: ${state.stock[p.id] || 0} packs`;
    stockList.appendChild(li);
  });
}

// ========= PAYMENT SETTINGS =========
function setupPaymentForm() {
  const form = document.getElementById("payment-form");
  const upiInput = document.getElementById("upi-id");
  const qrInput = document.getElementById("qr-url");

  // Load existing settings into form
  upiInput.value = state.settings.upiId || "";
  qrInput.value = state.settings.qrUrl || "";
  renderPaymentDisplay();

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    state.settings.upiId = upiInput.value.trim();
    state.settings.qrUrl = qrInput.value.trim();
    saveToStorage();
    renderPaymentDisplay();
    showToast("Payment details saved.", "success");
  });
}

function renderPaymentDisplay() {
  const upiDisplay = document.getElementById("display-upi-id");
  const qrImg = document.getElementById("qr-preview");
  const wrapper = document.getElementById("qr-preview-wrapper");

  upiDisplay.textContent = state.settings.upiId || "Not set";

  if (state.settings.qrUrl) {
    qrImg.src = state.settings.qrUrl;
    qrImg.style.display = "block";
    if (wrapper) {
      wrapper.querySelector(".muted")?.remove();
    }
  } else {
    qrImg.style.display = "none";
  }
}

// ========= CLOUD SYNC (Google Sheets via Apps Script) =========
/**
 * Cloud sync strategy:
 * - Every new sale/expense is immediately stored locally and also pushed
 *   into a local "queue" (unsynced items).
 * - If the app is online, we try to POST queued items to GOOGLE_SCRIPT_URL.
 * - On success, items are removed from queue.
 * - If offline or request fails, queue is kept in localStorage and retried
 *   whenever the app comes online again.
 *
 * You can change the payload format below to match your Apps Script backend.
 */

async function postToGoogleAppsScript(payload) {
  if (!GOOGLE_SCRIPT_URL) {
    console.warn("GOOGLE_SCRIPT_URL not set.");
    return { ok: false, offline: true };
  }

  try {
    const res = await fetch(GOOGLE_SCRIPT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error("HTTP " + res.status);
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, data };
  } catch (err) {
    console.warn("Cloud sync failed", err);
    return { ok: false, error: err };
  }
}

async function syncSalesQueue() {
  if (!navigator.onLine) return;
  if (!state.queue.sales.length) return;

  // Send one by one to keep it simple and easier to debug in Apps Script
  const remaining = [];
  for (const sale of state.queue.sales) {
    const payload = {
      type: "sale",
      sale,
    };
    const result = await postToGoogleAppsScript(payload);
    if (result.ok) {
      // Sale synced, skip adding to remaining
      continue;
    } else {
      // Keep in queue if failed (maybe temporary network issue)
      remaining.push(sale);
    }
  }
  state.queue.sales = remaining;
  saveToStorage();
}

async function syncExpensesQueue() {
  if (!navigator.onLine) return;
  if (!state.queue.expenses.length) return;

  const remaining = [];
  for (const exp of state.queue.expenses) {
    const payload = {
      type: "expense",
      expense: exp,
    };
    const result = await postToGoogleAppsScript(payload);
    if (result.ok) {
      continue;
    } else {
      remaining.push(exp);
    }
  }
  state.queue.expenses = remaining;
  saveToStorage();
}

async function trySyncQueues() {
  if (!navigator.onLine) return;
  await syncSalesQueue();
  await syncExpensesQueue();
  const queuedCount =
    state.queue.sales.length + state.queue.expenses.length;
  if (queuedCount === 0) {
    showToast("All data synced to cloud.", "success");
  } else {
    showToast(
      `Some items still pending sync (${queuedCount}).`,
      "info"
    );
  }
}

// ========= INITIALIZATION =========
function init() {
  loadFromStorage();
  setupTabs();
  renderProducts();
  renderStockInputs();
  setupStockForm();
  setupExpenseForm();
  renderRecentExpenses();
  renderLowStock();
  renderDashboard();
  setupPaymentForm();
  updateConnectionStatus();

  // If there is at least one sale, show the last one
  if (state.sales.length) {
    updateLastSale(state.sales[state.sales.length - 1]);
  }

  // Online/offline listeners to update status and trigger sync
  window.addEventListener("online", () => {
    updateConnectionStatus();
    showToast("Back online. Syncing…", "info");
    trySyncQueues();
  });

  window.addEventListener("offline", () => {
    updateConnectionStatus();
    showToast("You are offline. Data is saved locally.", "error");
  });

  // Try to sync anything pending when app starts
  if (navigator.onLine) {
    trySyncQueues();
  } else {
    updateConnectionStatus();
  }
}

document.addEventListener("DOMContentLoaded", init);


