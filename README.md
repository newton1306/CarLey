# CarDash — iPad Air 4 Free & Sustainable Car Dashboard

ระบบ Car Dashboard (PWA) สำหรับ **iPad Air 4** แนวนอนที่ **ฟรี 100% และยั่งยืน** (ไม่เสียค่า Apple Developer, ไม่ใช้ API Key แบบเสียเงิน, ไม่ผูกบัตรเครดิต)

## คุณสมบัติหลัก
- **Fullscreen Map HUD**: แผนที่ OpenStreetMap (`MapLibre GL JS` + `OpenFreeMap`) เต็มจออยู่หลังสุดเสมอ พร้อมการ์ดลอยซ้าย-ขวาที่พับเก็บได้
- **Turn-by-Turn Navigation**: ค้นหาสถานที่ (`Photon`/`Nominatim`), คำนวณเส้นทาง (`OSRM`), เสียงนำทางภาษาไทย (`Web Speech API`), Auto Re-route และปุ่มสำรอง Google/Apple Maps
- **Hybrid Phone GPS Bridge**: แก้ข้อจำกัด iPad Air 4 Wi-Fi Only ที่ไม่มีชิป GPS ในตัว ด้วยการสแกน QR บนมือถือที่แชร์ Hotspot เพื่อส่งพิกัดและความเร็วจริงแบบ Real-time
- **Digital Speedometer & Trip Computer**: แสดงความเร็ว, แจ้งเตือนความเร็วเกินกำหนด, ระยะทาง/เวลาทริป, สภาพอากาศ (`Open-Meteo`), ค้นหาปั๊ม/EV/อาหาร/รพ. (`Overpass API`), และบันทึกจุดจอดรถ
- **Collaborative YouTube Music CarPool**: เล่นเพลงจาก YouTube Embedded Player พร้อม QR Code ให้เพื่อนในรถสแกนเพื่อค้นหาเพลงหรือวางลิงก์ `music.youtube.com` / `youtu.be` เข้าคิวกลางและโหวตเพลงแบบ Real-time

## การรันทดสอบในเครื่อง (Local Development)

```bash
npm install
npm run typecheck
npm run test
```

เปิดใช้งานทั้ง Frontend + Cloudflare Worker พร้อมกัน (2 Terminal):
```bash
# Terminal 1: Worker (port 8787)
npm run dev:worker

# Terminal 2: Web PWA (port 5173)
npm run dev:web
```

## การ Deploy ฟรีตลอดชีพ (Cloudflare Workers + Pages)

1. **Deploy Worker Backend** (ฟรี 100,000 req/วัน, Durable Objects SQLite ฟรี, ไม่ต้องผูกบัตร):
   ```bash
   npx wrangler login
   npm run deploy --workspace=apps/worker
   ```
   จะได้ URL เช่น `https://car-dashboard-worker.<your-name>.workers.dev`

2. **Build & Deploy Frontend PWA บน Cloudflare Pages หรือ GitHub Pages**:
   ตั้งค่า Environment Variable ตอน Build:
   ```bash
   VITE_WORKER_URL=https://car-dashboard-worker.<your-name>.workers.dev npm run build
   ```
   นำโฟลเดอร์ `apps/web/dist` ไป Deploy บน Cloudflare Pages (`npx wrangler pages deploy apps/web/dist`) หรือ GitHub Pages ได้ทันที

3. **ติดตั้งบน iPad Air 4**:
   เปิดลิงก์ใน Safari บน iPad Air 4 -> แตะปุ่ม Share -> **Add to Home Screen** (แนะนำให้เปิด **Guided Access** หรือตั้ง **Auto-Lock = Never** ขณะเสียบชาร์จในรถ)
