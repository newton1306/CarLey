# CarDash — Tesla-Style iPad Air 4 HUD & Multi-Phone Companion PWA

ระบบ Car Dashboard (PWA) สำหรับ **iPad Air 4** ที่ทำงานบน **GitHub Pages 100%** ฟรีและยั่งยืน (ไม่ต้องใช้ Backend Server, ไม่ต้องเสียค่า Apple Developer)

## สถาปัตยกรรม
- **iPad Hub (`#/`)**: หน้าจอหลักสไตล์ Tesla V12 (แผนที่ OpenStreetMap เต็มจอ + การ์ดซ้าย-ขวาแบบ Grid ไม่ซ้อนทับกัน) ทำหน้าที่เป็นศูนย์กลางรับคำสั่งและแสดงผล
- **Mobile Companion PWA (`#/mobile?room=XXXXXX`)**: หน้าเว็บเดียวสำหรับมือถือทุกเครื่องที่สแกน QR เข้ามา เชื่อมต่อกันผ่าน **WebRTC P2P (`PeerJS`)** ได้พร้อมกันหลายเครื่อง:
  - ส่งพิกัดและความเร็ว GPS จริงจากมือถือให้ iPad รุ่น Wi-Fi Only
  - เพิ่ม/โหวต/ควบคุมคิวเพลง YouTube / YouTube Music
  - ค้นหาสถานที่และส่งจุดหมายปลายทางไปนำทางบน iPad
  - ดูรายชื่อมือถือทั้งหมดที่เชื่อมต่ออยู่บนหน้าจอ iPad และเลือกสลับเครื่องที่ส่ง GPS ได้

## การรันทดสอบในเครื่อง
```bash
npm install
npm run typecheck
npm run test
npm run dev
```

## การ Deploy บน GitHub Pages
Workflow `.github/workflows/deploy-pages.yml` จะ Build และ Deploy อัตโนมัติเมื่อ Push ขึ้น Branch `main`
