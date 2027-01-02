const state = {
  user: null,
  shopInfo: {},
  services: [],
  customers: [],
  staff: [],
  appointments: [],
  invoices: [],
  cart: [],
  posCategory: "",
  posAppointmentId: null,
  posAppointmentCode: "",
  activeTab: "dashboard",
  menuTableMode: false,
  revMasked: false,
};

const CATEGORIES = [
  "Gội đầu",
  "Nail cơ bản",
  "Nail Design",
  "Úp móng",
  "Chăm sóc",
  "Khác",
];

const fmtVnd = (n) => `${Number(n || 0).toLocaleString("vi-VN")} đ`;
const todayIso = () => new Date().toISOString().slice(0, 10);

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

async function api(url, method = "GET", body = null) {
  const opts = { method, headers: {} };
  if (body !== null) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Có lỗi xảy ra");
  return data;
}

const isAdmin = () => state.user?.role === "admin";
const defaultPosStaff = () =>
  isAdmin() ? "admin" : state.user?.name || state.user?.username || "";

function applyRolePermissions() {
  const admin = isAdmin();
  document.querySelectorAll("[data-admin-only='true']").forEach((el) => {
    el.hidden = !admin;
  });
  const badge = document.getElementById("userBadge");
  if (state.user && badge) {
    badge.textContent = `${state.user.name} (${admin ? "Admin" : "Nhân viên"})`;
  }
  const posStaffEl = document.getElementById("posStaff");
  if (posStaffEl) {
    posStaffEl.disabled = !admin;
  }
  if (!admin && state.activeTab === "staff") {
    switchTab("dashboard");
  }
}

function applyData(data) {
  if (data.user) state.user = data.user;
  state.shopInfo = data.shopInfo || {};
  state.services = data.services || [];
  state.customers = data.customers || [];
  state.staff = data.staff || [];
  state.appointments = data.appointments || [];
  state.invoices = data.invoices || [];
  applyRolePermissions();
  renderAll();
}

function showLoginScreen() {
  document.getElementById("loginOverlay").hidden = false;
  document.getElementById("appShell").hidden = true;
}

function showAppShell() {
  document.getElementById("loginOverlay").hidden = true;
  document.getElementById("appShell").hidden = false;
}

async function bootstrap() {
  try {
    const res = await fetch("/api/bootstrap");
    if (res.status === 401) {
      showLoginScreen();
      return;
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Có lỗi xảy ra");
    showAppShell();
    applyData(data);
  } catch (err) {
    showToast("Lỗi tải dữ liệu: " + err.message);
  }
}

function switchTab(tabId) {
  state.activeTab = tabId;
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabId);
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabId}`);
  });
  const titles = {
    dashboard: "Tổng quan cửa hàng",
    pos: "Tính tiền & Tạo hóa đơn (POS)",
    appointments: "Quản lý lịch hẹn",
    services: "Menu & Bảng giá dịch vụ",
    customers: "Quản lý khách hàng",
    staff: "Quản lý nhân viên",
    invoices: "Lịch sử hóa đơn",
    revenue: "Báo cáo doanh thu",
  };
  document.getElementById("pageTitle").textContent = titles[tabId] || "Cherry Nail";
}

function renderDashboard() {
  const today = todayIso();
  const todayInvoices = state.invoices.filter((i) => (i.createdAt || "").startsWith(today));
  const todayRev = todayInvoices.reduce((s, i) => s + Number(i.total || 0), 0);
  const totalRev = state.invoices.reduce((s, i) => s + Number(i.total || 0), 0);

  const todayAppts = state.appointments.filter((a) => a.date === today);
  const pendingAppts = state.appointments.filter(
    (a) => a.status === "Chờ xác nhận" || a.status === "Đã xác nhận"
  );

  document.getElementById("kpiTodayRev").textContent = fmtVnd(todayRev);
  document.getElementById("kpiTodayCount").textContent = `${todayInvoices.length} hóa đơn hôm nay`;
  document.getElementById("kpiTotalRev").textContent = fmtVnd(totalRev);
  document.getElementById("kpiTotalInv").textContent = `${state.invoices.length} hóa đơn đã lưu`;
  document.getElementById("kpiTodayAppt").textContent = String(todayAppts.length);
  document.getElementById("kpiPendingAppt").textContent = `${pendingAppts.length} lịch đang chờ`;
  document.getElementById("kpiSrvCust").textContent = `${state.services.length} / ${state.customers.length}`;

  // Mobile native-app home summary
  const [y, m, d] = today.split("-");
  const mDateEl = document.getElementById("mTodayDate");
  if (mDateEl) mDateEl.textContent = `Hôm nay, ${d}/${m}/${y}`;
  const mRevEl = document.getElementById("mKpiTodayRev");
  if (mRevEl) mRevEl.textContent = state.revMasked ? "********" : fmtVnd(todayRev);
  const mCntEl = document.getElementById("mKpiTodayCount");
  if (mCntEl) mCntEl.textContent = `${todayInvoices.length} đơn`;
  const mApptEl = document.getElementById("mKpiTodayAppt");
  if (mApptEl) mApptEl.textContent = `${todayAppts.length} lịch`;

  const apptBody = document.getElementById("dashApptBody");
  const upcoming = state.appointments.slice(0, 6);
  apptBody.innerHTML = upcoming.length
    ? upcoming
        .map(
          (a) => `<tr>
          <td>${a.date} ${a.time}</td>
          <td><strong>${a.customerName}</strong><br><span class="muted">${a.phone || ""}</span></td>
          <td>${a.services || "-"}</td>
          <td><span class="badge">${a.status}</span></td>
        </tr>`
        )
        .join("")
    : `<tr><td colspan="4" class="empty-state">Chưa có lịch hẹn nào</td></tr>`;

  const invBody = document.getElementById("dashInvBody");
  const recentInv = state.invoices.slice(0, 6);
  invBody.innerHTML = recentInv.length
    ? recentInv
        .map(
          (i) => `<tr>
          <td><strong>${i.code}</strong></td>
          <td>${i.customerName}</td>
          <td><strong>${fmtVnd(i.total)}</strong></td>
          <td>${i.paymentMethod}</td>
        </tr>`
        )
        .join("")
    : `<tr><td colspan="4" class="empty-state">Chưa có hóa đơn nào</td></tr>`;
}

function renderPos() {
  const chips = document.getElementById("posCategoryChips");
  const cats = ["", ...new Set([...CATEGORIES, ...state.services.map((s) => s.category)])];
  chips.innerHTML = cats
    .map(
      (c) =>
        `<button class="chip ${state.posCategory === c ? "active" : ""}" data-cat="${c}">${
          c || "Tất cả"
        }</button>`
    )
    .join("");

  chips.querySelectorAll(".chip").forEach((btn) => {
    btn.onclick = () => {
      state.posCategory = btn.dataset.cat;
      renderPos();
    };
  });

  const q = document.getElementById("posSearch").value.trim().toLowerCase();
  const filtered = state.services.filter((s) => {
    const okCat = !state.posCategory || s.category === state.posCategory;
    const okSearch =
      !q || s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q);
    return okCat && okSearch;
  });

  const grid = document.getElementById("posServiceGrid");
  grid.innerHTML = filtered.length
    ? filtered
        .map(
          (s) => `<button class="service-tile" data-stt="${s.stt}">
          <div class="service-tile-cat">${s.category}</div>
          <div class="service-tile-name">${s.name}</div>
          <div class="service-tile-price">${s.rawPrice}</div>
        </button>`
        )
        .join("")
    : `<div class="empty-state">Không tìm thấy dịch vụ phù hợp</div>`;

  grid.querySelectorAll(".service-tile").forEach((tile) => {
    tile.onclick = () => {
      const srv = state.services.find((x) => x.stt === Number(tile.dataset.stt));
      if (srv) addToCart(srv);
    };
  });

  document.getElementById("customerDatalist").innerHTML = state.customers
    .map((c) => `<option value="${c.name}" data-phone="${c.phone}">${c.phone}</option>`)
    .join("");

  const posStaffEl = document.getElementById("posStaff");
  const prevStaff = posStaffEl.value;
  if (isAdmin()) {
    const activeStaff = state.staff.filter((s) => s.status !== "Nghỉ");
    posStaffEl.innerHTML =
      `<option value="admin">admin (Quản trị viên)</option>` +
      activeStaff
        .map((s) => `<option value="${s.name}">${s.name}${s.specialty ? ` (${s.specialty})` : ""}</option>`)
        .join("");
    const valid = ["admin", ...activeStaff.map((s) => s.name)];
    posStaffEl.value = valid.includes(prevStaff) ? prevStaff : "admin";
  } else {
    const me = defaultPosStaff();
    posStaffEl.innerHTML = `<option value="${me}">${me}</option>`;
    posStaffEl.value = me;
  }

  renderCart();
}

function addToCart(srv) {
  const existing = state.cart.find((c) => c.stt === srv.stt && srv.minPrice === srv.maxPrice);
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push({
      uid: `${srv.stt}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      stt: srv.stt,
      name: srv.name,
      unit: srv.unit,
      minPrice: srv.minPrice,
      maxPrice: srv.maxPrice,
      price: srv.minPrice,
      qty: 1,
    });
  }
  renderCart();
}

function renderCart() {
  const box = document.getElementById("posCartItems");
  const apptBanner = state.posAppointmentId
    ? `<div class="badge" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;">
         <span>Lịch hẹn: ${state.posAppointmentCode}</span>
         <button type="button" class="btn btn-ghost btn-sm" onclick="clearPosAppt()" style="min-height:24px;padding:0 6px;">✕</button>
       </div>`
    : "";
  if (!state.cart.length) {
    box.innerHTML = `${apptBanner}<div class="empty-state">Chưa chọn dịch vụ nào. Nhấn vào dịch vụ bên trái để thêm.</div>`;
  } else {
    box.innerHTML = apptBanner + state.cart
      .map(
        (item, idx) => `<div class="cart-item">
        <div class="cart-item-top">
          <span>${item.name} ${
          item.minPrice !== item.maxPrice
            ? `<small class="muted">(${item.minPrice / 1000}-${item.maxPrice / 1000}k)</small>`
            : ""
        }</span>
          <button class="btn btn-ghost btn-sm" aria-label="Xóa ${item.name}" onclick="removeCartItem(${idx})">✕</button>
        </div>
        <div class="cart-item-controls">
          <div class="qty-box">
            <button aria-label="Giảm số lượng" onclick="changeCartQty(${idx}, -1)">-</button>
            <span>${item.qty} ${item.unit || ""}</span>
            <button aria-label="Tăng số lượng" onclick="changeCartQty(${idx}, 1)">+</button>
          </div>
          <div>
            Đơn giá:
            <input type="number" aria-label="Đơn giá ${item.name}" class="input-compact" value="${item.price}" step="5000" min="0"
              onchange="changeCartPrice(${idx}, this.value)" />
          </div>
        </div>
      </div>`
      )
      .join("");
  }

  const subtotal = state.cart.reduce((s, i) => s + Number(i.price) * Number(i.qty), 0);
  const discount = Math.max(0, Number(document.getElementById("posDiscount").value || 0));
  const total = Math.max(0, subtotal - discount);
  document.getElementById("posSubtotal").textContent = fmtVnd(subtotal);
  document.getElementById("posTotal").textContent = fmtVnd(total);
}

window.removeCartItem = (idx) => {
  state.cart.splice(idx, 1);
  renderCart();
};

window.changeCartQty = (idx, delta) => {
  const item = state.cart[idx];
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) state.cart.splice(idx, 1);
  renderCart();
};

window.changeCartPrice = (idx, val) => {
  const item = state.cart[idx];
  if (!item) return;
  item.price = Math.max(0, Number(val || 0));
  renderCart();
};

function renderServices() {
  const catSelect = document.getElementById("srvCatFilter");
  const currentCat = catSelect.value;
  const cats = [...new Set([...CATEGORIES, ...state.services.map((s) => s.category)])];
  catSelect.innerHTML =
    `<option value="">Tất cả nhóm dịch vụ</option>` +
    cats.map((c) => `<option value="${c}">${c}</option>`).join("");
  catSelect.value = currentCat;

  const q = document.getElementById("srvSearch").value.trim().toLowerCase();
  const rows = state.services.filter((s) => {
    const okCat = !currentCat || s.category === currentCat;
    const okQ = !q || s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q);
    return okCat && okQ;
  });

  // 1. Menu Board Layout (grouped like the 2 menu images)
  const board = document.getElementById("srvMenuBoard");
  const grouped = {};
  rows.forEach((s) => {
    if (!grouped[s.category]) grouped[s.category] = [];
    grouped[s.category].push(s);
  });

  const orderedCats = Object.keys(grouped);
  board.innerHTML = orderedCats.length
    ? orderedCats
        .map(
          (cat) => `<div class="menu-section-card">
          <div class="menu-section-head">
            <span class="menu-section-badge">${cat.toUpperCase()}</span>
          </div>
          <div>
            ${grouped[cat]
              .map(
                (s) => `<div class="menu-item-row">
                <span class="menu-item-name">${s.name}</span>
                <div class="menu-item-right">
                  <span class="menu-item-price">${s.rawPrice}</span>
                  ${
                    isAdmin()
                      ? `<button class="btn btn-sm btn-outline" onclick="openServiceModal(${s.stt})">Sửa</button>`
                      : ""
                  }
                </div>
              </div>`
              )
              .join("")}
          </div>
        </div>`
        )
        .join("")
    : `<div class="empty-state">Không có dịch vụ nào phù hợp</div>`;

  // 2. Table Layout
  document.getElementById("srvTableBody").innerHTML = rows.length
    ? rows
        .map(
          (s) => `<tr>
          <td>${s.stt}</td>
          <td><span class="badge">${s.category}</span></td>
          <td><strong>${s.name}</strong></td>
          <td>${s.rawPrice}</td>
          <td>${fmtVnd(s.minPrice)}</td>
          <td>${fmtVnd(s.maxPrice)}</td>
          <td>${s.unit || "-"}</td>
          <td>
            ${
              isAdmin()
                ? `<button class="btn btn-sm btn-outline" onclick="openServiceModal(${s.stt})">Sửa</button>
                   <button class="btn btn-sm btn-danger" onclick="removeService(${s.stt})">Xóa</button>`
                : `<span class="muted">Chỉ xem</span>`
            }
          </td>
        </tr>`
        )
        .join("")
    : `<tr><td colspan="8" class="empty-state">Không có dịch vụ nào</td></tr>`;
}

function renderAppointments() {
  const q = document.getElementById("apptSearch").value.trim().toLowerCase();
  const statusF = document.getElementById("apptStatusFilter").value;
  const rows = state.appointments.filter((a) => {
    const okSt = !statusF || a.status === statusF;
    const okQ =
      !q ||
      a.customerName.toLowerCase().includes(q) ||
      a.phone.toLowerCase().includes(q) ||
      a.services.toLowerCase().includes(q);
    return okSt && okQ;
  });

  const statuses = ["Chờ xác nhận", "Đã xác nhận", "Đang làm", "Hoàn thành", "Đã hủy"];

  document.getElementById("apptTableBody").innerHTML = rows.length
    ? rows
        .map(
          (a) => `<tr>
          <td data-label="Mã hẹn"><strong>${a.code}</strong></td>
          <td data-label="Ngày & Giờ">${a.date} • ${a.time}</td>
          <td data-label="Khách hàng"><strong>${a.customerName}</strong></td>
          <td data-label="SĐT">${a.phone || "-"}</td>
          <td data-label="Dịch vụ">${a.services || "-"}</td>
          <td data-label="Nhân viên">${a.staff || "-"}</td>
          <td data-label="Trạng thái">
            <select aria-label="Trạng thái lịch ${a.code}" ${a.invoiceCode ? "disabled" : ""} onchange="updateApptStatus('${a.id}', this.value)">
              ${statuses
                .map(
                  (st) => `<option value="${st}" ${a.status === st ? "selected" : ""}>${st}</option>`
                )
                .join("")}
            </select>
          </td>
          <td data-label="Thao tác">
            <div class="action-group">
            ${
              a.invoiceCode
                ? `<span class="badge">Đã TT (${a.invoiceCode})</span>`
                : `<button class="btn btn-sm btn-outline" onclick="openApptModal('${a.id}')">Sửa</button>
                   <button class="btn btn-sm btn-outline" onclick="apptToPos('${a.id}')">Tính tiền</button>`
            }
            ${
              isAdmin() && !a.invoiceCode
                ? `<button class="btn btn-sm btn-danger" onclick="removeAppt('${a.id}')">Xóa</button>`
                : ""
            }
            </div>
          </td>
        </tr>`
        )
        .join("")
    : `<tr><td colspan="8" class="empty-state">Chưa có lịch hẹn nào</td></tr>`;
}

function renderCustomers() {
  const q = document.getElementById("custSearch").value.trim().toLowerCase();
  const rows = state.customers.filter(
    (c) => !q || c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)
  );

  document.getElementById("custTableBody").innerHTML = rows.length
    ? rows
        .map((c) => {
          const invs = state.invoices.filter(
            (i) => (c.phone && i.phone === c.phone) || i.customerName === c.name
          );
          const spent = invs.reduce((s, i) => s + Number(i.total || 0), 0);
          return `<tr>
            <td data-label="Họ tên"><strong>${c.name}</strong></td>
            <td data-label="SĐT">${c.phone || "-"}</td>
            <td data-label="Số lần đến">${invs.length}</td>
            <td data-label="Tổng chi tiêu"><strong>${fmtVnd(spent)}</strong></td>
            <td data-label="Ghi chú">${c.note || "-"}</td>
            <td data-label="Ngày tạo">${c.createdAt || "-"}</td>
            <td data-label="Thao tác">
              <div class="action-group">
                <button class="btn btn-sm btn-outline" onclick="openCustomerModal('${c.id}')">Sửa</button>
                ${
                  isAdmin()
                    ? `<button class="btn btn-sm btn-danger" onclick="removeCustomer('${c.id}')">Xóa</button>`
                    : ""
                }
              </div>
            </td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="7" class="empty-state">Chưa có khách hàng nào</td></tr>`;
}

function renderInvoices() {
  const q = document.getElementById("invSearch").value.trim().toLowerCase();
  const invDate = document.getElementById("invDate").value;
  const rows = state.invoices.filter((i) => {
    const okDate = !invDate || (i.createdAt || "").startsWith(invDate);
    const okQ =
      !q ||
      i.code.toLowerCase().includes(q) ||
      i.customerName.toLowerCase().includes(q) ||
      i.phone.toLowerCase().includes(q) ||
      (i.staff || "").toLowerCase().includes(q);
    return okDate && okQ;
  });

  const sum = rows.reduce((s, i) => s + Number(i.total || 0), 0);
  document.getElementById("invSummaryCount").textContent = `${rows.length} hóa đơn • ${fmtVnd(sum)}`;

  document.getElementById("invTableBody").innerHTML = rows.length
    ? rows
        .map((i) => {
          const summary = (i.items || []).map((x) => `${x.name} x${x.qty}`).join(", ");
          return `<tr>
            <td class="nowrap" data-label="Mã HĐ"><strong>${i.code}</strong><br><span class="muted">${i.createdAt}</span></td>
            <td data-label="Khách hàng"><strong>${i.customerName}</strong><br><span class="muted">${i.phone || ""}</span></td>
            <td class="nowrap" data-label="Nhân viên">${i.staff || "-"}</td>
            <td class="inv-services" data-label="Dịch vụ">${summary}</td>
            <td class="num" data-label="Tạm tính">${fmtVnd(i.subtotal)}</td>
            <td class="num" data-label="Giảm giá">${fmtVnd(i.discount)}</td>
            <td class="num" data-label="Thành tiền"><strong>${fmtVnd(i.total)}</strong></td>
            <td class="nowrap" data-label="Thanh toán"><span class="badge">${i.paymentMethod}</span></td>
            <td data-label="Thao tác">
              <div class="action-group">
                <button class="btn btn-sm btn-outline" onclick="showBillModal('${i.id}')">Xem bill</button>
                ${
                  isAdmin()
                    ? `<button class="btn btn-sm btn-danger" onclick="removeInvoice('${i.id}')">Xóa</button>`
                    : ""
                }
              </div>
            </td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="9" class="empty-state">Chưa có hóa đơn nào</td></tr>`;
}

function renderStaff() {
  const q = document.getElementById("staffSearch").value.trim().toLowerCase();
  const rows = state.staff.filter(
    (s) =>
      !q ||
      s.name.toLowerCase().includes(q) ||
      (s.phone || "").toLowerCase().includes(q) ||
      (s.specialty || "").toLowerCase().includes(q)
  );

  document.getElementById("staffTableBody").innerHTML = rows.length
    ? rows
        .map((s) => {
          const appts = state.appointments.filter(
            (a) => (a.staff || "").trim().toLowerCase() === s.name.trim().toLowerCase()
          );
          return `<tr>
            <td data-label="Họ tên"><strong>${s.name}</strong></td>
            <td data-label="Tài khoản"><code>${s.username || "-"}</code></td>
            <td data-label="SĐT">${s.phone || "-"}</td>
            <td data-label="Chuyên môn">${s.specialty || "-"}</td>
            <td data-label="Trạng thái"><span class="badge">${s.status || "Đang làm"}</span></td>
            <td data-label="Số lịch hẹn">${appts.length}</td>
            <td data-label="Ghi chú">${s.note || "-"}</td>
            <td data-label="Thao tác">
              <div class="action-group">
                <button class="btn btn-sm btn-outline" onclick="openStaffModal('${s.id}')">Sửa</button>
                <button class="btn btn-sm btn-danger" onclick="removeStaff('${s.id}')">Xóa</button>
              </div>
            </td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="8" class="empty-state">Chưa có nhân viên nào</td></tr>`;
}

function renderRevenue() {
  const dateEl = document.getElementById("revDate");
  const monthEl = document.getElementById("revMonth");
  if (!dateEl.value) dateEl.value = todayIso();
  if (!monthEl.value) monthEl.value = todayIso().slice(0, 7);

  const selDate = dateEl.value;
  const selMonth = monthEl.value;

  const dayInvs = state.invoices.filter((i) => (i.createdAt || "").startsWith(selDate));
  const monthInvs = state.invoices.filter((i) => (i.createdAt || "").startsWith(selMonth));

  const sumTotal = (arr) => arr.reduce((s, i) => s + Number(i.total || 0), 0);
  const admin = isAdmin();
  const revLabels = document.querySelectorAll("#tab-revenue .kpi-label");
  if (revLabels[0]) revLabels[0].textContent = admin ? "Doanh thu tiệm theo ngày" : "Doanh thu của bạn theo ngày";
  if (revLabels[1]) revLabels[1].textContent = admin ? "Doanh thu tiệm theo tháng" : "Doanh thu của bạn theo tháng";

  document.getElementById("revShopDay").textContent = fmtVnd(sumTotal(dayInvs));
  document.getElementById("revShopDayCount").textContent = `${dayInvs.length} hóa đơn (${selDate})`;
  document.getElementById("revShopMonth").textContent = fmtVnd(sumTotal(monthInvs));
  document.getElementById("revShopMonthCount").textContent = `${monthInvs.length} hóa đơn (${selMonth})`;

  const names = admin
    ? new Set([...state.staff.map((s) => s.name), ...state.invoices.map((i) => i.staff || "Chưa gán nhân viên")])
    : new Set([defaultPosStaff()].filter(Boolean));

  const rows = [...names].map((name) => {
    const match = (inv) => (inv.staff || "Chưa gán nhân viên") === name;
    const dList = dayInvs.filter(match);
    const mList = monthInvs.filter(match);
    return {
      name,
      dayCount: dList.length,
      dayRev: sumTotal(dList),
      monthCount: mList.length,
      monthRev: sumTotal(mList),
    };
  });

  rows.sort((a, b) => b.monthRev - a.monthRev || b.dayRev - a.dayRev);

  const totalRowHtml = admin
    ? `<tr style="background:var(--surface-soft);font-weight:700;">
        <td data-label="Tổng">Tổng cộng tiệm</td>
        <td data-label="Số HĐ (Ngày)">${dayInvs.length}</td>
        <td data-label="Doanh thu ngày">${fmtVnd(sumTotal(dayInvs))}</td>
        <td data-label="Số HĐ (Tháng)">${monthInvs.length}</td>
        <td data-label="Doanh thu tháng">${fmtVnd(sumTotal(monthInvs))}</td>
      </tr>`
    : "";

  const body = document.getElementById("revStaffBody");
  body.innerHTML = rows.length
    ? rows
        .map(
          (r) => `<tr>
            <td data-label="Nhân viên"><strong>${r.name}</strong></td>
            <td data-label="Số HĐ (Ngày)">${r.dayCount}</td>
            <td data-label="Doanh thu ngày"><strong>${fmtVnd(r.dayRev)}</strong></td>
            <td data-label="Số HĐ (Tháng)">${r.monthCount}</td>
            <td data-label="Doanh thu tháng"><strong>${fmtVnd(r.monthRev)}</strong></td>
          </tr>`
        )
        .join("") + totalRowHtml
    : `<tr><td colspan="5" class="empty-state">Chưa có dữ liệu doanh thu</td></tr>`;
}

function renderAll() {
  renderDashboard();
  renderPos();
  renderAppointments();
  renderServices();
  renderCustomers();
  renderStaff();
  renderInvoices();
  renderRevenue();
}

function openModal(title, html) {
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalBody").innerHTML = html;
  document.getElementById("modalBackdrop").hidden = false;
}

function closeModal() {
  document.getElementById("modalBackdrop").hidden = true;
}

window.openServiceModal = (stt = null) => {
  const srv = stt ? state.services.find((s) => s.stt === stt) : null;
  openModal(
    srv ? "Cập nhật dịch vụ" : "Thêm dịch vụ mới",
    `<form id="srvForm">
      <div class="form-group">
        <label>Nhóm dịch vụ</label>
        <select name="category" required>
          ${CATEGORIES.map(
            (c) => `<option value="${c}" ${srv?.category === c ? "selected" : ""}>${c}</option>`
          ).join("")}
        </select>
      </div>
      <div class="form-group">
        <label>Tên dịch vụ</label>
        <input name="name" required value="${srv?.name || ""}" placeholder="VD: Sơn mắt mèo" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>Giá tối thiểu (VNĐ)</label>
          <input name="minPrice" type="number" min="0" step="1000" required value="${srv?.minPrice ?? 50000}" />
        </div>
        <div class="form-group">
          <label>Giá tối đa (VNĐ)</label>
          <input name="maxPrice" type="number" min="0" step="1000" required value="${srv?.maxPrice ?? 50000}" />
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>Giá hiển thị</label>
          <input name="rawPrice" value="${srv?.rawPrice || ""}" placeholder="VD: 50k hoặc 5-20k/ ngón" />
        </div>
        <div class="form-group">
          <label>Đơn vị / Ghi chú</label>
          <input name="unit" value="${srv?.unit || ""}" placeholder="VD: Bộ, Ngón, Lần, 30 phút" />
        </div>
      </div>
      <button class="btn btn-primary btn-full" type="submit">Lưu dịch vụ</button>
    </form>`
  );

  document.getElementById("srvForm").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    try {
      const res = srv
        ? await api(`/api/services/${srv.stt}`, "PUT", payload)
        : await api("/api/services", "POST", payload);
      applyData(res.data);
      closeModal();
      showToast("Đã lưu dịch vụ vào CherryNail_DB.xlsx");
    } catch (err) {
      showToast("Lỗi: " + err.message);
    }
  };
};

window.removeService = async (stt) => {
  if (!confirm("Xóa dịch vụ này khỏi CherryNail_DB.xlsx?")) return;
  try {
    const res = await api(`/api/services/${stt}`, "DELETE");
    applyData(res.data);
    showToast("Đã xóa dịch vụ");
  } catch (err) {
    showToast("Lỗi: " + err.message);
  }
};

window.openCustomerModal = (cid = null) => {
  const c = cid ? state.customers.find((x) => x.id === cid) : null;
  openModal(
    c ? "Cập nhật khách hàng" : "Thêm khách hàng mới",
    `<form id="custForm">
      <div class="form-group">
        <label>Họ tên khách hàng</label>
        <input name="name" required value="${c?.name || ""}" placeholder="VD: Nguyễn Thị Lan" />
      </div>
      <div class="form-group">
        <label>Số điện thoại</label>
        <input name="phone" value="${c?.phone || ""}" placeholder="VD: 0905xxxxxx" />
      </div>
      <div class="form-group">
        <label>Ghi chú</label>
        <textarea name="note" rows="2" placeholder="Sở thích màu sơn, form móng...">${c?.note || ""}</textarea>
      </div>
      <button class="btn btn-primary btn-full" type="submit">Lưu khách hàng</button>
    </form>`
  );

  document.getElementById("custForm").onsubmit = async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      const res = c
        ? await api(`/api/customers/${c.id}`, "PUT", payload)
        : await api("/api/customers", "POST", payload);
      applyData(res.data);
      closeModal();
      showToast("Đã lưu thông tin khách hàng");
    } catch (err) {
      showToast("Lỗi: " + err.message);
    }
  };
};

window.removeCustomer = async (cid) => {
  if (!confirm("Xóa khách hàng này?")) return;
  const res = await api(`/api/customers/${cid}`, "DELETE");
  applyData(res.data);
  showToast("Đã xóa khách hàng");
};

window.openStaffModal = (sid = null) => {
  const s = sid ? state.staff.find((x) => x.id === sid) : null;
  openModal(
    s ? "Cập nhật nhân viên" : "Thêm nhân viên mới",
    `<form id="staffForm">
      <div class="form-group">
        <label>Họ tên nhân viên</label>
        <input name="name" required value="${s?.name || ""}" placeholder="VD: Bé Na" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>Số điện thoại</label>
          <input name="phone" value="${s?.phone || ""}" placeholder="VD: 0905xxxxxx" />
        </div>
        <div class="form-group">
          <label>Trạng thái</label>
          <select name="status">
            <option value="Đang làm" ${s?.status !== "Nghỉ" ? "selected" : ""}>Đang làm</option>
            <option value="Nghỉ" ${s?.status === "Nghỉ" ? "selected" : ""}>Nghỉ</option>
          </select>
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>Tên đăng nhập</label>
          <input name="username" value="${s?.username || ""}" placeholder="VD: bena" />
        </div>
        <div class="form-group">
          <label>Mật khẩu ${s ? "(để trống nếu giữ cũ)" : ""}</label>
          <input name="password" type="password" autocomplete="new-password" placeholder="${s ? "••••••••" : "Nhập mật khẩu"}" />
        </div>
      </div>
      <div class="form-group">
        <label>Chuyên môn</label>
        <input name="specialty" value="${s?.specialty || ""}" placeholder="VD: Nail design, Đắp bột, Gội đầu" />
      </div>
      <div class="form-group">
        <label>Ghi chú</label>
        <input name="note" value="${s?.note || ""}" placeholder="Ca làm, ghi chú..." />
      </div>
      <button class="btn btn-primary btn-full" type="submit">Lưu nhân viên</button>
    </form>`
  );

  document.getElementById("staffForm").onsubmit = async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      const res = s
        ? await api(`/api/staff/${s.id}`, "PUT", payload)
        : await api("/api/staff", "POST", payload);
      applyData(res.data);
      closeModal();
      showToast("Đã lưu nhân viên vào CherryNail_DB.xlsx");
    } catch (err) {
      showToast("Lỗi: " + err.message);
    }
  };
};

window.removeStaff = async (sid) => {
  if (!confirm("Xóa nhân viên này?")) return;
  const res = await api(`/api/staff/${sid}`, "DELETE");
  applyData(res.data);
  showToast("Đã xóa nhân viên");
};

window.openApptModal = (aid = null) => {
  const appt = aid ? state.appointments.find((x) => x.id === aid) : null;
  if (appt?.invoiceCode) {
    showToast("Lịch hẹn đã tính tiền, không thể chỉnh sửa.");
    return;
  }
  const statuses = ["Chờ xác nhận", "Đã xác nhận", "Đang làm", "Hoàn thành", "Đã hủy"];
  openModal(
    appt ? `Cập nhật lịch hẹn ${appt.code}` : "Đặt lịch hẹn mới",
    `<form id="apptForm">
      <div class="form-row-2">
        <div class="form-group">
          <label>Ngày hẹn</label>
          <input name="date" type="date" required value="${appt?.date || todayIso()}" />
        </div>
        <div class="form-group">
          <label>Giờ hẹn</label>
          <input name="time" type="time" required value="${appt?.time || "14:00"}" />
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group autocomplete-wrap">
          <label>Tên khách hàng</label>
          <input id="apptCustName" name="customerName" required autocomplete="off" value="${appt?.customerName || ""}" placeholder="Nhập tên hoặc chọn khách..." />
          <div class="autocomplete-list" id="apptCustSuggest" hidden></div>
        </div>
        <div class="form-group">
          <label>Số điện thoại</label>
          <input id="apptCustPhone" name="phone" autocomplete="off" value="${appt?.phone || ""}" placeholder="SĐT liên hệ" />
        </div>
      </div>
      <p class="muted" style="margin:-4px 0 10px;font-size:12px;">Gõ để tìm khách có sẵn; khách mới sẽ tự động lưu vào sheet Khách hàng.</p>
      <div class="form-group">
        <label>Dịch vụ dự kiến</label>
        <input name="services" value="${appt?.services || ""}" placeholder="VD: Sơn gel + đính đá, Gội đầu" />
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label>Nhân viên phụ trách</label>
          <input name="staff" list="staffDatalist" value="${appt?.staff || ""}" placeholder="Chọn hoặc nhập tên nhân viên" />
          <datalist id="staffDatalist">
            ${state.staff
              .filter((s) => s.status !== "Nghỉ")
              .map((s) => `<option value="${s.name}">${s.specialty || ""}</option>`)
              .join("")}
          </datalist>
        </div>
        <div class="form-group">
          <label>Trạng thái</label>
          <select name="status">
            ${statuses
              .map(
                (st) => `<option value="${st}" ${(appt?.status || "Chờ xác nhận") === st ? "selected" : ""}>${st}</option>`
              )
              .join("")}
          </select>
        </div>
      </div>
      <div class="form-group">
        <label>Ghi chú</label>
        <input name="note" value="${appt?.note || ""}" placeholder="Yêu cầu riêng..." />
      </div>
      <button class="btn btn-primary btn-full" type="submit">Lưu lịch hẹn</button>
    </form>`
  );

  const nameInput = document.getElementById("apptCustName");
  const phoneInput = document.getElementById("apptCustPhone");
  const suggestBox = document.getElementById("apptCustSuggest");
  const noteInput = document.querySelector('#apptForm input[name="note"]');

  const renderSuggest = (query) => {
    const q = query.trim().toLowerCase();
    if (!q) {
      suggestBox.hidden = true;
      return;
    }
    const matches = state.customers
      .filter((c) => c.name.toLowerCase().includes(q) || (c.phone || "").toLowerCase().includes(q))
      .slice(0, 8);
    if (!matches.length) {
      suggestBox.hidden = true;
      return;
    }
    suggestBox.innerHTML = matches
      .map(
        (c) => `<button type="button" class="autocomplete-item" data-id="${c.id}">
          <strong>${c.name}</strong>
          <span class="muted">${c.phone || "Chưa có SĐT"}</span>
        </button>`
      )
      .join("");
    suggestBox.hidden = false;
    suggestBox.querySelectorAll(".autocomplete-item").forEach((btn) => {
      btn.onclick = () => {
        const cust = state.customers.find((x) => x.id === btn.dataset.id);
        if (cust) {
          nameInput.value = cust.name;
          phoneInput.value = cust.phone || "";
          if (cust.note && !noteInput.value) noteInput.value = cust.note;
        }
        suggestBox.hidden = true;
      };
    });
  };

  nameInput.oninput = () => renderSuggest(nameInput.value);
  phoneInput.oninput = () => renderSuggest(phoneInput.value);
  document.addEventListener(
    "click",
    (ev) => {
      if (!suggestBox.contains(ev.target) && ev.target !== nameInput && ev.target !== phoneInput) {
        suggestBox.hidden = true;
      }
    },
    { capture: true }
  );

  document.getElementById("apptForm").onsubmit = async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      const res = appt
        ? await api(`/api/appointments/${appt.id}`, "PUT", payload)
        : await api("/api/appointments", "POST", payload);
      applyData(res.data);
      closeModal();
      showToast(appt ? "Đã cập nhật lịch hẹn" : "Đã đặt lịch hẹn thành công");
    } catch (err) {
      showToast("Lỗi: " + err.message);
    }
  };
};

window.updateApptStatus = async (aid, status) => {
  const appt = state.appointments.find((a) => a.id === aid);
  if (!appt) return;
  const res = await api(`/api/appointments/${aid}`, "PUT", { ...appt, status });
  applyData(res.data);
  showToast(`Đã cập nhật trạng thái: ${status}`);
};

window.clearPosAppt = () => {
  state.posAppointmentId = null;
  state.posAppointmentCode = "";
  renderCart();
};

window.apptToPos = (aid) => {
  const appt = state.appointments.find((a) => a.id === aid);
  if (!appt) return;
  if (appt.invoiceCode) {
    showToast("Lịch hẹn này đã được tính tiền!");
    return;
  }
  state.posAppointmentId = appt.id;
  state.posAppointmentCode = appt.code;
  document.getElementById("posCustomerName").value = appt.customerName;
  document.getElementById("posCustomerPhone").value = appt.phone || "";
  const activeNames = state.staff.filter((s) => s.status !== "Nghỉ").map((s) => s.name);
  document.getElementById("posStaff").value = isAdmin()
    ? activeNames.includes(appt.staff) ? appt.staff : "admin"
    : defaultPosStaff();
  switchTab("pos");
  renderCart();
  showToast(`Đã chuyển lịch ${appt.code} (${appt.customerName}) sang Tính tiền`);
};

window.removeAppt = async (aid) => {
  if (!confirm("Xóa lịch hẹn này?")) return;
  const res = await api(`/api/appointments/${aid}`, "DELETE");
  applyData(res.data);
  showToast("Đã xóa lịch hẹn");
};

window.showBillModal = (iid) => {
  const inv = typeof iid === "string" ? state.invoices.find((i) => i.id === iid) : iid;
  if (!inv) return;
  openModal(
    `Hóa đơn ${inv.code}`,
    `<div class="bill-box">
      <div style="text-align:center;margin-bottom:10px;">
        <img src="/CherryNail_Logo.jpg" alt="Cherry Nail Logo" style="width:56px;height:56px;object-fit:cover;border-radius:12px;margin-bottom:4px;" /><br/>
        <strong style="font-size:18px;font-family:'Playfair Display',serif;font-style:italic;">Cherry nail</strong><br/>
        <small>37 Hồ Dắc Di, Huế • SĐT: 0932518773</small>
      </div>
      <div style="font-size:13px;margin-bottom:10px;">
        <div><strong>Mã HĐ:</strong> ${inv.code}</div>
        <div><strong>Thời gian:</strong> ${inv.createdAt}</div>
        <div><strong>Khách hàng:</strong> ${inv.customerName} ${inv.phone ? `(${inv.phone})` : ""}</div>
        <div><strong>Nhân viên:</strong> ${inv.staff || "-"}</div>
        <div><strong>Thanh toán:</strong> ${inv.paymentMethod}</div>
      </div>
      <table>
        <thead><tr><th>Dịch vụ</th><th>SL</th><th>Thành tiền</th></tr></thead>
        <tbody>
          ${(inv.items || [])
            .map(
              (x) =>
                `<tr><td>${x.name}</td><td>${x.qty}</td><td>${fmtVnd(x.price * x.qty)}</td></tr>`
            )
            .join("")}
        </tbody>
      </table>
      <div style="margin-top:10px;text-align:right;font-size:14px;">
        <div>Tạm tính: <strong>${fmtVnd(inv.subtotal)}</strong></div>
        <div>Giảm giá: <strong>-${fmtVnd(inv.discount)}</strong></div>
        <div style="font-size:16px;color:var(--accent);margin-top:4px;">
          Tổng cộng: <strong>${fmtVnd(inv.total)}</strong>
        </div>
      </div>
    </div>
    <div style="margin-top:12px;display:flex;gap:8px;" class="no-print">
      <button class="btn btn-primary btn-full" onclick="window.print()">In hóa đơn</button>
      <button class="btn btn-outline btn-full" onclick="closeModal()">Đóng</button>
    </div>`
  );
};

window.removeInvoice = async (iid) => {
  if (!confirm("Xóa hóa đơn này?")) return;
  const res = await api(`/api/invoices/${iid}`, "DELETE");
  applyData(res.data);
  showToast("Đã xóa hóa đơn");
};

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

document.querySelectorAll("[data-goto]").forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.goto);
});

document.getElementById("quickPosBtn").onclick = () => switchTab("pos");
document.getElementById("mobileFabBtn").onclick = () => switchTab("pos");
document.getElementById("toggleRevMaskBtn").onclick = () => {
  state.revMasked = !state.revMasked;
  renderDashboard();
};
document.getElementById("modalCloseBtn").onclick = closeModal;
document.getElementById("clearCartBtn").onclick = () => {
  state.cart = [];
  state.posAppointmentId = null;
  state.posAppointmentCode = "";
  renderCart();
};

document.getElementById("toggleMenuModeBtn").onclick = () => {
  state.menuTableMode = !state.menuTableMode;
  document.getElementById("srvMenuBoard").hidden = state.menuTableMode;
  document.getElementById("srvTableWrap").hidden = !state.menuTableMode;
  document.getElementById("toggleMenuModeBtn").textContent = state.menuTableMode
    ? "Xem dạng Menu"
    : "Xem dạng bảng";
};

document.getElementById("posSearch").oninput = renderPos;
document.getElementById("posDiscount").oninput = renderCart;
document.getElementById("posCustomerName").onchange = (e) => {
  const match = state.customers.find((c) => c.name === e.target.value);
  if (match && match.phone) {
    document.getElementById("posCustomerPhone").value = match.phone;
  }
};

document.getElementById("checkoutBtn").onclick = async () => {
  if (!state.cart.length) {
    showToast("Vui lòng chọn ít nhất 1 dịch vụ!");
    return;
  }
  const payload = {
    appointmentId: state.posAppointmentId || "",
    customerName: document.getElementById("posCustomerName").value.trim() || "Khách lẻ",
    phone: document.getElementById("posCustomerPhone").value.trim(),
    staff: isAdmin()
      ? document.getElementById("posStaff").value.trim() || "admin"
      : defaultPosStaff(),
    discount: Number(document.getElementById("posDiscount").value || 0),
    paymentMethod: document.getElementById("posPaymentMethod").value,
    note: document.getElementById("posNote").value.trim(),
    items: state.cart.map((i) => ({
      stt: i.stt,
      name: i.name,
      price: i.price,
      qty: i.qty,
      unit: i.unit,
    })),
  };

  try {
    const res = await api("/api/invoices", "POST", payload);
    state.cart = [];
    state.posAppointmentId = null;
    state.posAppointmentCode = "";
    document.getElementById("posCustomerName").value = "";
    document.getElementById("posCustomerPhone").value = "";
    document.getElementById("posStaff").value = defaultPosStaff();
    document.getElementById("posDiscount").value = "0";
    document.getElementById("posNote").value = "";
    applyData(res.data);
    showToast(`Đã lưu hóa đơn ${res.invoice.code}`);
    showBillModal(res.invoice);
  } catch (err) {
    showToast("Lỗi thanh toán: " + err.message);
  }
};

document.getElementById("newServiceBtn").onclick = () => openServiceModal(null);
document.getElementById("newCustomerBtn").onclick = () => openCustomerModal(null);
document.getElementById("newStaffBtn").onclick = () => openStaffModal(null);
document.getElementById("newApptBtn").onclick = () => openApptModal(null);

document.getElementById("srvSearch").oninput = renderServices;
document.getElementById("srvCatFilter").onchange = renderServices;
document.getElementById("apptSearch").oninput = renderAppointments;
document.getElementById("apptStatusFilter").onchange = renderAppointments;
document.getElementById("custSearch").oninput = renderCustomers;
document.getElementById("staffSearch").oninput = renderStaff;
document.getElementById("invSearch").oninput = renderInvoices;
document.getElementById("invDate").onchange = renderInvoices;
document.getElementById("revDate").onchange = renderRevenue;
document.getElementById("revMonth").onchange = renderRevenue;

async function submitLogin() {
  const errEl = document.getElementById("loginError");
  const uEl = document.getElementById("loginUsername");
  const pEl = document.getElementById("loginPassword");
  errEl.hidden = true;
  if (!uEl.value.trim() || !pEl.value) {
    errEl.textContent = "Vui lòng nhập tên đăng nhập và mật khẩu.";
    errEl.hidden = false;
    return;
  }
  try {
    await api("/api/login", "POST", { username: uEl.value.trim(), password: pEl.value });
    uEl.value = "";
    pEl.value = "";
    await bootstrap();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
}

document.getElementById("loginSubmitBtn").onclick = submitLogin;
["loginUsername", "loginPassword"].forEach((id) => {
  document.getElementById(id).addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitLogin();
    }
  });
});

document.getElementById("logoutBtn").onclick = async () => {
  await api("/api/logout", "POST", {});
  state.user = null;
  showLoginScreen();
};

bootstrap();
