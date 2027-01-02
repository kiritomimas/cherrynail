import hashlib
import hmac
import json
import mimetypes
import os
import secrets
import threading
import uuid
from datetime import datetime
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
DB_PATH = os.path.join(BASE_DIR, "CherryNail_DB.xlsx")

DB_LOCK = threading.Lock()
SESSION_LOCK = threading.Lock()
SESSIONS = {}
ADMIN_USER = os.environ.get("ADMIN_USER", "admin")
ADMIN_PASS = os.environ.get("ADMIN_PASS", "admin123")
GDRIVE_FILE_ID = os.environ.get("GDRIVE_FILE_ID", "").strip()


def _get_drive_token():
    """Return an OAuth2 access token from Service Account JSON or Refresh Token env vars, or None."""
    sa_raw = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip()
    if sa_raw:
        from google.auth.transport.requests import Request
        from google.oauth2 import service_account

        creds = service_account.Credentials.from_service_account_info(
            json.loads(sa_raw),
            scopes=["https://www.googleapis.com/auth/drive"],
        )
        creds.refresh(Request())
        return creds.token

    client_id = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
    client_secret = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    refresh_token = os.environ.get("GOOGLE_REFRESH_TOKEN", "").strip()
    if client_id and client_secret and refresh_token:
        import requests

        resp = requests.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
            timeout=15,
        )
        resp.raise_for_status()
        return resp.json()["access_token"]
    return None


def _gdrive_download():
    if not GDRIVE_FILE_ID:
        return
    token = _get_drive_token()
    if not token:
        return
    import requests

    resp = requests.get(
        f"https://www.googleapis.com/drive/v3/files/{GDRIVE_FILE_ID}?alt=media",
        headers={"Authorization": f"Bearer {token}"},
        timeout=30,
    )
    resp.raise_for_status()
    with open(DB_PATH, "wb") as f:
        f.write(resp.content)


def _gdrive_upload():
    if not GDRIVE_FILE_ID:
        return
    token = _get_drive_token()
    if not token:
        return
    import requests

    with open(DB_PATH, "rb") as f:
        data = f.read()
    resp = requests.patch(
        f"https://www.googleapis.com/upload/drive/v3/files/{GDRIVE_FILE_ID}?uploadType=media",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        },
        data=data,
        timeout=30,
    )
    resp.raise_for_status()


def _save_db(wb):
    wb.save(DB_PATH)
    _gdrive_upload()


def hash_password(password):
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return f"{salt}${dk.hex()}"


def verify_password(password, stored):
    if not stored or "$" not in stored:
        return False
    salt, hex_dk = stored.split("$", 1)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return hmac.compare_digest(dk.hex(), hex_dk)

THIN_SIDE = Side(border_style="thin", color="D5C7BC")
BORDER_ALL = Border(left=THIN_SIDE, right=THIN_SIDE, top=THIN_SIDE, bottom=THIN_SIDE)
HEADER_FILL = PatternFill("solid", fgColor="D9C3B0")
HEADER_FONT = Font(name="Calibri", size=11, bold=True, color="2C1E16")
DATA_FONT = Font(name="Calibri", size=11, color="1F1F1F")

EXTRA_SHEETS = {
    "Khách hàng": ["ID", "Họ tên", "Số điện thoại", "Ghi chú", "Ngày tạo"],
    "Nhân viên": [
        "ID",
        "Họ tên",
        "Số điện thoại",
        "Chuyên môn",
        "Trạng thái",
        "Ghi chú",
        "Tên đăng nhập",
        "Mật khẩu",
    ],
    "Lịch hẹn": [
        "ID",
        "Mã hẹn",
        "Ngày",
        "Giờ",
        "Tên khách",
        "Số điện thoại",
        "Dịch vụ dự kiến",
        "Nhân viên",
        "Trạng thái",
        "Ghi chú",
        "Mã HĐ",
    ],
    "Hóa đơn": [
        "ID",
        "Mã HĐ",
        "Thời gian",
        "Tên khách",
        "Số điện thoại",
        "Chi tiết dịch vụ",
        "Tạm tính (VNĐ)",
        "Giảm giá (VNĐ)",
        "Thành tiền (VNĐ)",
        "Phương thức TT",
        "Ghi chú",
        "Nhân viên",
    ],
    "Thông tin shop": ["Trường", "Giá trị"],
}

DEFAULT_SHOP_INFO = [
    ("Tên shop", "Cherry Nail"),
    ("Dịch vụ chính", "NAIL - GỘI ĐẦU - NỐI MI"),
    ("Slogan", "Giá học sinh - sinh viên | Càng xinh - Càng tiết kiệm"),
    ("Địa chỉ", "37 Hồ Dắc Di, Huế"),
    ("Số điện thoại", "0932518773"),
    ("Facebook", "Cherry nail"),
]


def ensure_db_schema():
    with DB_LOCK:
        try:
            _gdrive_download()
        except Exception as exc:
            print("Warning: Google Drive initial sync skipped:", exc)
        wb = openpyxl.load_workbook(DB_PATH)
        changed = False
        for sheet_name, headers in EXTRA_SHEETS.items():
            if sheet_name not in wb.sheetnames:
                ws = wb.create_sheet(sheet_name)
                ws.row_dimensions[1].height = 24
                for idx, h in enumerate(headers, start=1):
                    cell = ws.cell(row=1, column=idx, value=h)
                    cell.font = HEADER_FONT
                    cell.fill = HEADER_FILL
                    cell.border = BORDER_ALL
                    cell.alignment = Alignment(horizontal="center", vertical="center")
                if sheet_name == "Thông tin shop":
                    for r_idx, (k, v) in enumerate(DEFAULT_SHOP_INFO, start=2):
                        c1 = ws.cell(row=r_idx, column=1, value=k)
                        c2 = ws.cell(row=r_idx, column=2, value=v)
                        c1.font = DATA_FONT
                        c2.font = DATA_FONT
                        c1.border = BORDER_ALL
                        c2.border = BORDER_ALL
                    ws.column_dimensions["A"].width = 20
                    ws.column_dimensions["B"].width = 52
                else:
                    for idx in range(1, len(headers) + 1):
                        col_letter = openpyxl.utils.get_column_letter(idx)
                        ws.column_dimensions[col_letter].width = 20
                changed = True
            elif sheet_name in ("Nhân viên", "Lịch hẹn", "Hóa đơn"):
                ws = wb[sheet_name]
                for idx, h in enumerate(headers, start=1):
                    if ws.cell(1, idx).value != h:
                        cell = ws.cell(1, idx, value=h)
                        cell.font = HEADER_FONT
                        cell.fill = HEADER_FILL
                        cell.border = BORDER_ALL
                        cell.alignment = Alignment(horizontal="center", vertical="center")
                        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = 20
                        changed = True
        if changed:
            _save_db(wb)


def read_all_data():
    with DB_LOCK:
        wb = openpyxl.load_workbook(DB_PATH, data_only=True)

        # 1. Shop info
        shop_info = {}
        if "Thông tin shop" in wb.sheetnames:
            ws_shop = wb["Thông tin shop"]
            for r in range(2, ws_shop.max_row + 1):
                k = ws_shop.cell(r, 1).value
                v = ws_shop.cell(r, 2).value
                if k:
                    shop_info[str(k)] = str(v or "")

        # 2. Services from "Bảng giá dịch vụ" (rows starting at 6)
        services = []
        ws_srv = wb["Bảng giá dịch vụ"]
        for r in range(6, ws_srv.max_row + 1):
            stt = ws_srv.cell(r, 1).value
            category = ws_srv.cell(r, 2).value
            name = ws_srv.cell(r, 3).value
            if not name:
                continue
            raw_price = ws_srv.cell(r, 4).value or ""
            min_price = ws_srv.cell(r, 5).value or 0
            max_price = ws_srv.cell(r, 6).value or 0
            unit = ws_srv.cell(r, 7).value or ""
            services.append(
                {
                    "stt": int(stt) if stt is not None else len(services) + 1,
                    "category": str(category or "").strip(),
                    "name": str(name).strip(),
                    "rawPrice": str(raw_price).strip(),
                    "minPrice": int(min_price),
                    "maxPrice": int(max_price),
                    "unit": str(unit).strip(),
                }
            )

        # 3. Customers
        customers = []
        ws_cust = wb["Khách hàng"]
        for r in range(2, ws_cust.max_row + 1):
            cid = ws_cust.cell(r, 1).value
            if not cid:
                continue
            customers.append(
                {
                    "id": str(cid),
                    "name": str(ws_cust.cell(r, 2).value or ""),
                    "phone": str(ws_cust.cell(r, 3).value or ""),
                    "note": str(ws_cust.cell(r, 4).value or ""),
                    "createdAt": str(ws_cust.cell(r, 5).value or ""),
                }
            )

        # 4. Appointments
        appointments = []
        ws_appt = wb["Lịch hẹn"]
        for r in range(2, ws_appt.max_row + 1):
            aid = ws_appt.cell(r, 1).value
            if not aid:
                continue
            appointments.append(
                {
                    "id": str(aid),
                    "code": str(ws_appt.cell(r, 2).value or ""),
                    "date": str(ws_appt.cell(r, 3).value or ""),
                    "time": str(ws_appt.cell(r, 4).value or ""),
                    "customerName": str(ws_appt.cell(r, 5).value or ""),
                    "phone": str(ws_appt.cell(r, 6).value or ""),
                    "services": str(ws_appt.cell(r, 7).value or ""),
                    "staff": str(ws_appt.cell(r, 8).value or ""),
                    "status": str(ws_appt.cell(r, 9).value or "Chờ xác nhận"),
                    "note": str(ws_appt.cell(r, 10).value or ""),
                    "invoiceCode": str(ws_appt.cell(r, 11).value or "").strip(),
                }
            )

        # 5. Invoices
        invoices = []
        ws_inv = wb["Hóa đơn"]
        for r in range(2, ws_inv.max_row + 1):
            iid = ws_inv.cell(r, 1).value
            if not iid:
                continue
            items_raw = str(ws_inv.cell(r, 6).value or "[]")
            try:
                items = json.loads(items_raw)
            except Exception:
                items = []
            invoices.append(
                {
                    "id": str(iid),
                    "code": str(ws_inv.cell(r, 2).value or ""),
                    "createdAt": str(ws_inv.cell(r, 3).value or ""),
                    "customerName": str(ws_inv.cell(r, 4).value or ""),
                    "phone": str(ws_inv.cell(r, 5).value or ""),
                    "items": items,
                    "subtotal": int(ws_inv.cell(r, 7).value or 0),
                    "discount": int(ws_inv.cell(r, 8).value or 0),
                    "total": int(ws_inv.cell(r, 9).value or 0),
                    "paymentMethod": str(ws_inv.cell(r, 10).value or "Tiền mặt"),
                    "note": str(ws_inv.cell(r, 11).value or ""),
                    "staff": str(ws_inv.cell(r, 12).value or "").strip(),
                }
            )

        # 6. Staff
        staff_list = []
        if "Nhân viên" in wb.sheetnames:
            ws_stf = wb["Nhân viên"]
            for r in range(2, ws_stf.max_row + 1):
                sid = ws_stf.cell(r, 1).value
                if not sid:
                    continue
                staff_list.append(
                    {
                        "id": str(sid),
                        "name": str(ws_stf.cell(r, 2).value or ""),
                        "phone": str(ws_stf.cell(r, 3).value or ""),
                        "specialty": str(ws_stf.cell(r, 4).value or ""),
                        "status": str(ws_stf.cell(r, 5).value or "Đang làm"),
                        "note": str(ws_stf.cell(r, 6).value or ""),
                        "username": str(ws_stf.cell(r, 7).value or ""),
                        "hasPassword": bool(ws_stf.cell(r, 8).value),
                    }
                )

        return {
            "shopInfo": shop_info,
            "services": services,
            "customers": customers,
            "staff": staff_list,
            "appointments": appointments,
            "invoices": list(reversed(invoices)),
        }


def _resequence_services(wb):
    ws = wb["Bảng giá dịch vụ"]
    zebra = PatternFill("solid", fgColor="FAF7F4")
    white = PatternFill("solid", fgColor="FFFFFF")
    rows_data = []
    for r in range(6, ws.max_row + 1):
        name = ws.cell(r, 3).value
        if name:
            rows_data.append([ws.cell(r, c).value for c in range(2, 8)])

    if ws.max_row >= 6:
        ws.delete_rows(6, ws.max_row - 5)

    for idx, row_vals in enumerate(rows_data, start=1):
        r = 5 + idx
        ws.row_dimensions[r].height = 20
        fill = zebra if idx % 2 == 0 else white
        all_vals = [idx] + row_vals
        for c, val in enumerate(all_vals, start=1):
            cell = ws.cell(r, c, value=val)
            cell.font = DATA_FONT
            cell.fill = fill
            cell.border = BORDER_ALL
            if c == 1:
                cell.alignment = Alignment(horizontal="center", vertical="center")
            elif c in (5, 6):
                cell.number_format = "#,##0"
                cell.alignment = Alignment(horizontal="right", vertical="center")
            elif c in (4, 7):
                cell.alignment = Alignment(horizontal="center", vertical="center")
            else:
                cell.alignment = Alignment(horizontal="left", vertical="center")

    last_row = 5 + len(rows_data)
    ws.auto_filter.ref = f"A5:G{max(5, last_row)}"

    if "Thống kê theo nhóm" in wb.sheetnames:
        ws2 = wb["Thống kê theo nhóm"]
        for r in range(4, ws2.max_row):
            cat_val = ws2.cell(r, 2).value
            if cat_val and cat_val != "Tổng cộng":
                ws2.cell(
                    r,
                    3,
                    value=f"=COUNTIF('Bảng giá dịch vụ'!$B$6:$B${max(6, last_row)}, B{r})",
                )


def upsert_service(payload, stt=None):
    with DB_LOCK:
        wb = openpyxl.load_workbook(DB_PATH)
        ws = wb["Bảng giá dịch vụ"]
        category = str(payload.get("category", "")).strip()
        name = str(payload.get("name", "")).strip()
        raw_price = str(payload.get("rawPrice", "")).strip()
        min_price = int(payload.get("minPrice", 0))
        max_price = int(payload.get("maxPrice", min_price))
        unit = str(payload.get("unit", "")).strip()

        if not name or not category:
            raise ValueError("Tên dịch vụ và nhóm dịch vụ không được để trống.")

        if not raw_price:
            if min_price == max_price:
                raw_price = f"{min_price // 1000}k" if min_price >= 1000 else str(min_price)
            else:
                raw_price = f"{min_price // 1000}-{max_price // 1000}k"

        if stt is None:
            target_row = ws.max_row + 1
            ws.cell(target_row, 1, value=target_row - 5)
        else:
            target_row = None
            for r in range(6, ws.max_row + 1):
                if ws.cell(r, 1).value == stt:
                    target_row = r
                    break
            if target_row is None:
                raise KeyError("Không tìm thấy dịch vụ.")

        ws.cell(target_row, 2, value=category)
        ws.cell(target_row, 3, value=name)
        ws.cell(target_row, 4, value=raw_price)
        ws.cell(target_row, 5, value=min_price)
        ws.cell(target_row, 6, value=max_price)
        ws.cell(target_row, 7, value=unit)

        _resequence_services(wb)
        _save_db(wb)


def delete_service(stt):
    with DB_LOCK:
        wb = openpyxl.load_workbook(DB_PATH)
        ws = wb["Bảng giá dịch vụ"]
        found = False
        for r in range(6, ws.max_row + 1):
            if ws.cell(r, 1).value == stt:
                ws.delete_rows(r, 1)
                found = True
                break
        if not found:
            raise KeyError("Không tìm thấy dịch vụ.")
        _resequence_services(wb)
        _save_db(wb)


def _find_row_by_id(ws, item_id):
    for r in range(2, ws.max_row + 1):
        if str(ws.cell(r, 1).value or "") == str(item_id):
            return r
    return None


def _style_row(ws, row_idx, col_count):
    ws.row_dimensions[row_idx].height = 20
    for c in range(1, col_count + 1):
        cell = ws.cell(row_idx, c)
        cell.font = DATA_FONT
        cell.border = BORDER_ALL


def upsert_customer(payload, cid=None):
    with DB_LOCK:
        wb = openpyxl.load_workbook(DB_PATH)
        ws = wb["Khách hàng"]
        name = str(payload.get("name", "")).strip()
        phone = str(payload.get("phone", "")).strip()
        note = str(payload.get("note", "")).strip()
        if not name:
            raise ValueError("Tên khách hàng không được để trống.")

        if cid is None:
            cid = uuid.uuid4().hex[:8].upper()
            r = ws.max_row + 1
            created_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        else:
            r = _find_row_by_id(ws, cid)
            if r is None:
                raise KeyError("Không tìm thấy khách hàng.")
            created_at = str(ws.cell(r, 5).value or datetime.now().strftime("%Y-%m-%d %H:%M"))

        ws.cell(r, 1, value=cid)
        ws.cell(r, 2, value=name)
        ws.cell(r, 3, value=phone)
        ws.cell(r, 4, value=note)
        ws.cell(r, 5, value=created_at)
        _style_row(ws, r, 5)
        _save_db(wb)
        return cid


def delete_row_by_id(sheet_name, item_id):
    with DB_LOCK:
        wb = openpyxl.load_workbook(DB_PATH)
        ws = wb[sheet_name]
        r = _find_row_by_id(ws, item_id)
        if r is None:
            raise KeyError("Không tìm thấy dữ liệu.")
        ws.delete_rows(r, 1)
        _save_db(wb)


def upsert_staff(payload, sid=None):
    with DB_LOCK:
        wb = openpyxl.load_workbook(DB_PATH)
        ws = wb["Nhân viên"]
        name = str(payload.get("name", "")).strip()
        phone = str(payload.get("phone", "")).strip()
        specialty = str(payload.get("specialty", "")).strip()
        status = str(payload.get("status", "Đang làm")).strip() or "Đang làm"
        note = str(payload.get("note", "")).strip()
        username = str(payload.get("username", "")).strip()
        password = str(payload.get("password", "")).strip()
        if not name:
            raise ValueError("Tên nhân viên không được để trống.")
        if username.lower() == ADMIN_USER:
            raise ValueError("Tên đăng nhập không được trùng với admin.")
        if username:
            for r_chk in range(2, ws.max_row + 1):
                existing_id = str(ws.cell(r_chk, 1).value or "")
                existing_user = str(ws.cell(r_chk, 7).value or "").strip().lower()
                if existing_user == username.lower() and existing_id != str(sid or ""):
                    raise ValueError("Tên đăng nhập đã tồn tại.")

        if sid is None:
            sid = uuid.uuid4().hex[:8].upper()
            r = ws.max_row + 1
            if username and not password:
                raise ValueError("Vui lòng nhập mật khẩu cho tài khoản nhân viên mới.")
            pw_hash = hash_password(password) if password else ""
        else:
            r = _find_row_by_id(ws, sid)
            if r is None:
                raise KeyError("Không tìm thấy nhân viên.")
            pw_hash = hash_password(password) if password else str(ws.cell(r, 8).value or "")

        ws.cell(r, 1, value=sid)
        ws.cell(r, 2, value=name)
        ws.cell(r, 3, value=phone)
        ws.cell(r, 4, value=specialty)
        ws.cell(r, 5, value=status)
        ws.cell(r, 6, value=note)
        ws.cell(r, 7, value=username)
        ws.cell(r, 8, value=pw_hash)
        _style_row(ws, r, 8)
        _save_db(wb)
        return sid


def authenticate_user(username, password):
    username = (username or "").strip()
    if username == ADMIN_USER and hmac.compare_digest(password or "", ADMIN_PASS):
        return {"username": ADMIN_USER, "role": "admin", "name": "Quản trị viên"}

    with DB_LOCK:
        wb = openpyxl.load_workbook(DB_PATH, data_only=True)
        if "Nhân viên" not in wb.sheetnames:
            return None
        ws = wb["Nhân viên"]
        for r in range(2, ws.max_row + 1):
            u = str(ws.cell(r, 7).value or "").strip()
            pw_hash = str(ws.cell(r, 8).value or "")
            status = str(ws.cell(r, 5).value or "Đang làm").strip()
            if u and u.lower() == username.lower() and verify_password(password or "", pw_hash):
                if status == "Nghỉ":
                    raise PermissionError("Tài khoản nhân viên này đã ngưng hoạt động.")
                return {
                    "username": u,
                    "role": "staff",
                    "name": str(ws.cell(r, 2).value or u),
                }
    return None


def _ensure_customer_in_sheet(wb, customer_name, phone, source_note, now_str=None):
    """Add customer to 'Khách hàng' if not already present by phone (or name when phone is empty)."""
    if not customer_name or customer_name == "Khách lẻ":
        return
    ws_cust = wb["Khách hàng"]
    name_lower = customer_name.lower()
    for cr in range(2, ws_cust.max_row + 1):
        existing_name = str(ws_cust.cell(cr, 2).value or "").strip().lower()
        existing_phone = str(ws_cust.cell(cr, 3).value or "").strip()
        if phone and existing_phone == phone:
            return
        if not phone and existing_name == name_lower:
            return
    cr = ws_cust.max_row + 1
    ws_cust.cell(cr, 1, value=uuid.uuid4().hex[:8].upper())
    ws_cust.cell(cr, 2, value=customer_name)
    ws_cust.cell(cr, 3, value=phone)
    ws_cust.cell(cr, 4, value=source_note)
    ws_cust.cell(cr, 5, value=now_str or datetime.now().strftime("%Y-%m-%d %H:%M"))
    _style_row(ws_cust, cr, 5)


def upsert_appointment(payload, aid=None):
    with DB_LOCK:
        wb = openpyxl.load_workbook(DB_PATH)
        ws = wb["Lịch hẹn"]
        customer_name = str(payload.get("customerName", "")).strip()
        phone = str(payload.get("phone", "")).strip()
        date = str(payload.get("date", "")).strip()
        time_str = str(payload.get("time", "")).strip()
        services = str(payload.get("services", "")).strip()
        staff = str(payload.get("staff", "")).strip()
        status = str(payload.get("status", "Chờ xác nhận")).strip()
        note = str(payload.get("note", "")).strip()

        if not customer_name or not date or not time_str:
            raise ValueError("Tên khách, ngày và giờ hẹn không được để trống.")

        aid_is_new = aid is None
        if aid_is_new:
            aid = uuid.uuid4().hex[:8].upper()
            r = ws.max_row + 1
            code = f"LH{datetime.now().strftime('%m%d')}-{r - 1:03d}"
        else:
            r = _find_row_by_id(ws, aid)
            if r is None:
                raise KeyError("Không tìm thấy lịch hẹn.")
            if str(ws.cell(r, 11).value or "").strip():
                raise ValueError("Lịch hẹn đã tính tiền, không thể chỉnh sửa.")
            code = str(ws.cell(r, 2).value or f"LH-{aid}")

        ws.cell(r, 1, value=aid)
        ws.cell(r, 2, value=code)
        ws.cell(r, 3, value=date)
        ws.cell(r, 4, value=time_str)
        ws.cell(r, 5, value=customer_name)
        ws.cell(r, 6, value=phone)
        ws.cell(r, 7, value=services)
        ws.cell(r, 8, value=staff)
        ws.cell(r, 9, value=status)
        ws.cell(r, 10, value=note)
        _style_row(ws, r, 11)
        if aid_is_new:
            _ensure_customer_in_sheet(wb, customer_name, phone, "Tự động lưu từ lịch hẹn")
        _save_db(wb)
        return aid


def create_invoice(payload, user=None):
    with DB_LOCK:
        wb = openpyxl.load_workbook(DB_PATH)
        ws_inv = wb["Hóa đơn"]
        items = payload.get("items", [])
        if not items:
            raise ValueError("Hóa đơn phải có ít nhất 1 dịch vụ.")

        customer_name = str(payload.get("customerName", "Khách lẻ")).strip() or "Khách lẻ"
        phone = str(payload.get("phone", "")).strip()
        subtotal = sum(int(i.get("price", 0)) * int(i.get("qty", 1)) for i in items)
        discount = max(0, int(payload.get("discount", 0)))
        total = max(0, subtotal - discount)
        payment_method = str(payload.get("paymentMethod", "Tiền mặt")).strip()
        note = str(payload.get("note", "")).strip()
        if user and user.get("role") != "admin":
            staff = str(user.get("name") or user.get("username") or "").strip()
        else:
            staff = str(payload.get("staff", "")).strip() or ADMIN_USER
            if staff.lower() != ADMIN_USER.lower():
                valid_staff = set()
                if "Nhân viên" in wb.sheetnames:
                    ws_stf = wb["Nhân viên"]
                    for sr in range(2, ws_stf.max_row + 1):
                        sname = str(ws_stf.cell(sr, 2).value or "").strip()
                        sstatus = str(ws_stf.cell(sr, 5).value or "Đang làm").strip()
                        if sname and sstatus != "Nghỉ":
                            valid_staff.add(sname.lower())
                if staff.lower() not in valid_staff:
                    raise ValueError("Nhân viên thực hiện phải thuộc danh sách nhân viên.")

        appointment_id = str(payload.get("appointmentId") or "").strip()
        appt_row = None
        if appointment_id:
            ws_appt = wb["Lịch hẹn"]
            appt_row = _find_row_by_id(ws_appt, appointment_id)
            if appt_row is None:
                raise KeyError("Không tìm thấy lịch hẹn.")
            if str(ws_appt.cell(appt_row, 11).value or "").strip():
                raise ValueError("Lịch hẹn này đã được tính tiền, không thể tính tiền lại.")

        iid = uuid.uuid4().hex[:8].upper()
        r = ws_inv.max_row + 1
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
        code = f"HD{datetime.now().strftime('%y%m%d')}-{r - 1:03d}"

        ws_inv.cell(r, 1, value=iid)
        ws_inv.cell(r, 2, value=code)
        ws_inv.cell(r, 3, value=now_str)
        ws_inv.cell(r, 4, value=customer_name)
        ws_inv.cell(r, 5, value=phone)
        ws_inv.cell(r, 6, value=json.dumps(items, ensure_ascii=False))
        ws_inv.cell(r, 7, value=subtotal)
        ws_inv.cell(r, 8, value=discount)
        ws_inv.cell(r, 9, value=total)
        ws_inv.cell(r, 10, value=payment_method)
        ws_inv.cell(r, 11, value=note)
        ws_inv.cell(r, 12, value=staff)
        _style_row(ws_inv, r, 12)
        for c in (7, 8, 9):
            ws_inv.cell(r, c).number_format = "#,##0"

        if appt_row is not None:
            ws_appt.cell(appt_row, 9, value="Hoàn thành")
            ws_appt.cell(appt_row, 11, value=code)
            _style_row(ws_appt, appt_row, 11)

        # Auto-save customer if phone provided and not yet in Khách hàng
        if phone:
            _ensure_customer_in_sheet(wb, customer_name, phone, "Tự động lưu từ hóa đơn", now_str)

        _save_db(wb)
        return {
            "id": iid,
            "code": code,
            "createdAt": now_str,
            "customerName": customer_name,
            "phone": phone,
            "items": items,
            "subtotal": subtotal,
            "discount": discount,
            "total": total,
            "paymentMethod": payment_method,
            "note": note,
            "staff": staff,
        }


class CherryNailHandler(BaseHTTPRequestHandler):
    def _send_json(self, status, data, headers=None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if headers:
            for k, v in headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _get_session_user(self):
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return None, None
        cookie = SimpleCookie()
        cookie.load(raw_cookie)
        morsel = cookie.get("cn_session")
        if not morsel:
            return None, None
        token = morsel.value
        with SESSION_LOCK:
            return token, SESSIONS.get(token)

    def _scope_data(self, user):
        data = read_all_data()
        if user.get("role") != "admin":
            my_keys = {
                str(user.get("name") or "").strip().lower(),
                str(user.get("username") or "").strip().lower(),
            } - {""}
            data["invoices"] = [
                inv for inv in data.get("invoices", [])
                if str(inv.get("staff") or "").strip().lower() in my_keys
            ]
            data["staff"] = [
                {"id": s["id"], "name": s["name"], "specialty": s["specialty"], "status": s["status"]}
                for s in data.get("staff", [])
            ]
        data["user"] = user
        return data

    def _require_auth(self, admin_only=False):
        _, user = self._get_session_user()
        if not user:
            self._send_json(401, {"error": "Vui lòng đăng nhập."})
            return None
        if admin_only and user.get("role") != "admin":
            self._send_json(403, {"error": "Bạn không có quyền thực hiện thao tác này."})
            return None
        return user

    def _read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def log_message(self, format, *args):
        pass

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/me":
            _, user = self._get_session_user()
            if not user:
                self._send_json(401, {"error": "Chưa đăng nhập"})
                return
            self._send_json(200, {"user": user})
            return

        if path == "/api/bootstrap":
            user = self._require_auth()
            if not user:
                return
            try:
                self._send_json(200, self._scope_data(user))
            except Exception as exc:
                self._send_json(500, {"error": str(exc)})
            return

        if path == "/api/db/download":
            if not self._require_auth(admin_only=True):
                return
            with DB_LOCK:
                with open(DB_PATH, "rb") as f:
                    data = f.read()
            self.send_response(200)
            self.send_header(
                "Content-Type",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
            self.send_header(
                "Content-Disposition", 'attachment; filename="CherryNail_DB.xlsx"'
            )
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        # Serve static files
        rel_path = "index.html" if path == "/" else path.lstrip("/")
        safe_path = os.path.normpath(os.path.join(PUBLIC_DIR, rel_path))
        if not safe_path.startswith(PUBLIC_DIR) or not os.path.isfile(safe_path):
            self.send_error(404, "Not Found")
            return

        ctype, _ = mimetypes.guess_type(safe_path)
        with open(safe_path, "rb") as f:
            content = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            payload = self._read_json()
            if path == "/api/login":
                user = authenticate_user(payload.get("username"), payload.get("password"))
                if not user:
                    self._send_json(401, {"error": "Sai tên đăng nhập hoặc mật khẩu."})
                    return
                token = secrets.token_urlsafe(32)
                with SESSION_LOCK:
                    SESSIONS[token] = user
                self._send_json(
                    200,
                    {"ok": True, "user": user},
                    headers={"Set-Cookie": f"cn_session={token}; HttpOnly; SameSite=Lax; Path=/"},
                )
                return
            if path == "/api/logout":
                token, _ = self._get_session_user()
                if token:
                    with SESSION_LOCK:
                        SESSIONS.pop(token, None)
                self._send_json(
                    200,
                    {"ok": True},
                    headers={"Set-Cookie": "cn_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"},
                )
                return

            if path == "/api/services":
                if not self._require_auth(admin_only=True):
                    return
                upsert_service(payload)
                self._send_json(201, {"ok": True, "data": read_all_data()})
            elif path == "/api/staff":
                if not self._require_auth(admin_only=True):
                    return
                sid = upsert_staff(payload)
                self._send_json(201, {"ok": True, "id": sid, "data": read_all_data()})
            elif path == "/api/customers":
                user = self._require_auth()
                if not user:
                    return
                cid = upsert_customer(payload)
                self._send_json(201, {"ok": True, "id": cid, "data": self._scope_data(user)})
            elif path == "/api/appointments":
                user = self._require_auth()
                if not user:
                    return
                aid = upsert_appointment(payload)
                self._send_json(201, {"ok": True, "id": aid, "data": self._scope_data(user)})
            elif path == "/api/invoices":
                user = self._require_auth()
                if not user:
                    return
                inv = create_invoice(payload, user=user)
                self._send_json(201, {"ok": True, "invoice": inv, "data": self._scope_data(user)})
            else:
                self._send_json(404, {"error": "Endpoint không tồn tại"})
        except PermissionError as exc:
            self._send_json(403, {"error": str(exc)})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def do_PUT(self):
        path = urlparse(self.path).path
        try:
            payload = self._read_json()
            if path.startswith("/api/services/"):
                if not self._require_auth(admin_only=True):
                    return
                stt = int(path.split("/")[-1])
                upsert_service(payload, stt=stt)
                self._send_json(200, {"ok": True, "data": read_all_data()})
            elif path.startswith("/api/staff/"):
                if not self._require_auth(admin_only=True):
                    return
                sid = path.split("/")[-1]
                upsert_staff(payload, sid=sid)
                self._send_json(200, {"ok": True, "data": read_all_data()})
            elif path.startswith("/api/customers/"):
                user = self._require_auth()
                if not user:
                    return
                cid = path.split("/")[-1]
                upsert_customer(payload, cid=cid)
                self._send_json(200, {"ok": True, "data": self._scope_data(user)})
            elif path.startswith("/api/appointments/"):
                user = self._require_auth()
                if not user:
                    return
                aid = path.split("/")[-1]
                upsert_appointment(payload, aid=aid)
                self._send_json(200, {"ok": True, "data": self._scope_data(user)})
            else:
                self._send_json(404, {"error": "Endpoint không tồn tại"})
        except KeyError as exc:
            self._send_json(404, {"error": str(exc)})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def do_DELETE(self):
        # Only admin can delete any record
        if not self._require_auth(admin_only=True):
            return
        path = urlparse(self.path).path
        try:
            if path.startswith("/api/services/"):
                stt = int(path.split("/")[-1])
                delete_service(stt)
                self._send_json(200, {"ok": True, "data": read_all_data()})
            elif path.startswith("/api/customers/"):
                cid = path.split("/")[-1]
                delete_row_by_id("Khách hàng", cid)
                self._send_json(200, {"ok": True, "data": read_all_data()})
            elif path.startswith("/api/staff/"):
                sid = path.split("/")[-1]
                delete_row_by_id("Nhân viên", sid)
                self._send_json(200, {"ok": True, "data": read_all_data()})
            elif path.startswith("/api/appointments/"):
                aid = path.split("/")[-1]
                delete_row_by_id("Lịch hẹn", aid)
                self._send_json(200, {"ok": True, "data": read_all_data()})
            elif path.startswith("/api/invoices/"):
                iid = path.split("/")[-1]
                delete_row_by_id("Hóa đơn", iid)
                self._send_json(200, {"ok": True, "data": read_all_data()})
            else:
                self._send_json(404, {"error": "Endpoint không tồn tại"})
        except KeyError as exc:
            self._send_json(404, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})


if __name__ == "__main__":
    ensure_db_schema()
    port = int(os.environ.get("PORT", "3200"))
    host = "0.0.0.0" if os.environ.get("PORT") else "127.0.0.1"
    server = ThreadingHTTPServer((host, port), CherryNailHandler)
    print(f"Cherry Nail Management Server running at http://{host}:{port}")
    server.serve_forever()
