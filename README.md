# E-TAX AWAKE

ระบบจัดเก็บและตรวจจับใบกำกับภาษีมูลค่าเพิ่ม (**VAT Tax Invoices**) อัตโนมัติจาก Gmail → Google Drive (แยกโฟลเดอร์รายเดือน) + Google Sheets + เว็บจัดการไฟล์ **E-TAX AWAKE** (`etax.awake-bakery.com`) ที่ใช้ระบบ Login PIN 6 หลักเดียวกับ `awake-webapp`

## โครงสร้างโปรเจกต์
- `web/` — Next.js 15 standalone Web App (UX/UI สไตล์ Incloud + Shared PIN Auth กับ `awake-postgres`)
- `docker-compose.yml` — Docker Stack แยกอิสระ (`etax-awake-web`, `etax-awake-n8n`, `etax-awake-runners`) พร้อมจำกัด RAM/CPU และ Log Rotation
- `deploy/` — ไฟล์ Nginx vhost สำหรับ `etax.awake-bakery.com` และ `n8n-etax.awake-bakery.com`
- `n8n/` — Workflow JSON พร้อม Import (`etax-awake-vat-workflow.json` และ `etax-error-workflow.json`)

## ขั้นตอน Deploy ขึ้น VPS AWAKE (`66.212.22.82`)

1. **ชี้ DNS A Record** ไปที่ `66.212.22.82`:
   - `etax.awake-bakery.com` (เว็บจัดการไฟล์)
   - `n8n-etax.awake-bakery.com` (หน้า n8n automation)

2. **อัปโหลดโปรเจกต์ไปที่ `/opt/etax-awake`** และเตรียม `.env`:
   ```bash
   mkdir -p /opt/etax-awake/local_files
   chown 1000:1000 /opt/etax-awake/local_files
   cp /opt/etax-awake/.env.example /opt/etax-awake/.env
   chmod 600 /opt/etax-awake/.env
   ```
   - หาเวอร์ชัน n8n 3.x ล่าสุด:
     ```bash
     docker run --rm docker.n8n.io/n8nio/n8n:stable --version
     ```
   - Generate secrets ใหม่บน VPS (`openssl rand -base64 32` สำหรับ `N8N_ENCRYPTION_KEY`, `openssl rand -hex 32` สำหรับที่เหลือ) และคัดลอก `AWAKE_DATABASE_URL` จาก `/opt/awake-ai-chat/.env`
   - **สำรอง `N8N_ENCRYPTION_KEY` ไว้นอกเซิร์ฟเวอร์**

3. **รัน Docker Stack**:
   ```bash
   cd /opt/etax-awake
   docker compose up -d --build
   ```

4. **ตั้งค่า Nginx + SSL (Let's Encrypt)**:
   - คัดลอกไฟล์จาก `deploy/` ไปยัง `/etc/nginx/sites-available/` และ symlink เข้า `/etc/nginx/sites-enabled/`
   - ออก SSL certificate ผ่าน webroot `/var/www/awake-acme` แล้ว `nginx -t && systemctl reload nginx`

5. **Import Workflow ใน n8n (`https://n8n-etax.awake-bakery.com`)**:
   - สร้างบัญชี Owner ทันทีที่เปิดครั้งแรก
   - Import `n8n/etax-awake-vat-workflow.json` และ `n8n/etax-error-workflow.json`
   - เชื่อม Credentials: Gmail OAuth2, Google Drive OAuth2, Google Sheets OAuth2, Gemini API Key (`x-goog-api-key`), และ `ETAX_INGEST_KEY` (`x-api-key`)
   - สร้าง Gmail Label ชื่อ `eTax-Saved` และ `eTax-Ignored` แล้วเลือกในโหนด Gmail
   - ผูก Error Workflow ที่ **Workflow Settings → Error Workflow**
